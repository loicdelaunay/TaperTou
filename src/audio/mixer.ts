import { battlefieldImpulse } from './dsp/shaping';
import { SR, clamp } from './dsp/core';
import type { Take } from './bank';
import { type Category, VoiceLimiter } from './voices';

/**
 * Table de mixage.
 *
 *   voix ─ gain ─ panoramique ─┬─ FOULE : coups, tirs, élans ─ coupe-bas ─ reculs ┐
 *                              ├─ AVANT : critiques, ricochets, grands moments ───┼─ bruitages ─┐
 *                              └─ envoi ─ écho du champ de bataille ──────────────┘             ├─ ralenti ─┐
 *   musique ─ effacement ─ volume ───────────────────────────────────────────────────────────────┘           ├─ limiteur
 *   interface ────────────────────────────────────────────────────────────────────────────────────────────────┘
 *
 * Quand un son de l'avant parle, la foule recule un instant ; plus elle est dense, moins elle a de
 * graves. C'est ce qui garde une mêlée lisible à des centaines de coups par seconde.
 * Foule et avant ont chacun trois entrées, de plus en plus sourdes avec la distance.
 */

export interface PlayOptions {
  cat: Category;
  /** Plus c'est haut, moins on risque d'être coupé. */
  prio?: number;
  gain?: number;
  /** Vitesse de lecture : hauteur et durée. */
  rate?: number;
  /** -1..1 ; `panTo` fait glisser le son pendant sa durée (ricochet). */
  pan?: number;
  panTo?: number;
  /** 0 = devant la caméra, 1 = très loin : de plus en plus sourd. */
  far?: number;
  /** Envoi vers l'écho du champ de bataille. */
  echo?: number;
  /** Secondes à attendre. */
  delay?: number;
  /** Cale le moment le plus fort du son, et non son début, sur `delay`. */
  onApex?: boolean;
  /** Passe devant la foule. Par défaut selon la famille. */
  front?: boolean;
  /** Écart minimal entre deux départs de ce son, s'il doit être plus grand que celui de sa famille. */
  gap?: number;
  /** Garde sa vitesse pendant un ralenti : le son est calé sur l'image, pas sur le temps du combat. */
  steady?: boolean;
}

/** Tranche de console réutilisée d'un son à l'autre. */
interface Strip {
  gain: GainNode;
  pan: StereoPannerNode;
  send: GainNode;
  bus: AudioNode | null;
  source: AudioBufferSourceNode | null;
  voice: number;
  rate: number;
  steady: boolean;
  until: number;
}

const FADE = 0.006;
const FRONT: ReadonlySet<Category> = new Set<Category>(['star', 'power', 'event', 'voice']);
/** À partir de cette priorité, un son de l'avant fait reculer la foule. */
const PUNCH_PRIO = 28;

/** Entrées d'un bus : près, moyen, loin. */
type Inputs = readonly [AudioNode, AudioNode, AudioNode];
/** Course du potentiomètre : l'oreille n'est pas linéaire. */
const taper = (v: number): number => clamp(v, 0, 1) ** 1.7;

export class Mixer {
  /** Entrée de la musique. */
  readonly music: GainNode;
  private readonly crowd: Inputs;
  private readonly front: Inputs;
  private readonly crowdCut: BiquadFilterNode;
  private readonly crowdGain: GainNode;
  private readonly crowdDuck: GainNode;
  private readonly ui: GainNode;
  private readonly sfxVolume: GainNode;
  private readonly musicVolume: GainNode;
  private readonly duckGain: GainNode;
  private readonly slow: BiquadFilterNode;
  private readonly master: GainNode;
  private readonly echo: ConvolverNode;
  private strips: Strip[] = [];
  private duckUntil = 0;
  private duckDepth = 1;
  private cutAt = 0;
  private slowUntil = 0;
  private slowFactor = 1;
  readonly limiter = new VoiceLimiter();

  constructor(readonly ctx: BaseAudioContext, out: AudioNode = ctx.destination) {
    const g = (v: number): GainNode => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    const lowpass = (f: number): BiquadFilterNode => {
      const n = ctx.createBiquadFilter();
      n.type = 'lowpass';
      n.frequency.value = f;
      n.Q.value = 0.3;
      return n;
    };
    // Sortie : compresseur rapide, puis écrêtage doux qui garantit de ne jamais dépasser 0 dB
    this.master = g(0.8);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -9;
    comp.knee.value = 8;
    comp.ratio.value = 10;
    comp.attack.value = 0.003;
    comp.release.value = 0.16;
    // Le compresseur remonte de lui-même le niveau de 1,45 ; la courbe d'écrêtage couvre -2..2
    const pre = g(0.5 / 1.45);
    const clip = ctx.createWaveShaper();
    clip.curve = softClip();
    this.master.connect(comp).connect(pre).connect(clip).connect(out);

    this.slow = lowpass(SR / 2);
    this.slow.Q.value = 0.7;
    this.slow.connect(this.master);
    this.sfxVolume = g(0.8);
    this.sfxVolume.connect(this.slow);
    const inputs = (to: AudioNode): Inputs => {
      const set = [g(1), lowpass(4600), lowpass(1300)] as const;
      for (const n of set) n.connect(to);
      return set;
    };
    this.crowdDuck = g(1);
    this.crowdDuck.connect(this.sfxVolume);
    this.crowdGain = g(1);
    this.crowdGain.connect(this.crowdDuck);
    this.crowdCut = ctx.createBiquadFilter();
    this.crowdCut.type = 'highpass';
    this.crowdCut.frequency.value = 30;
    this.crowdCut.Q.value = 0.5;
    this.crowdCut.connect(this.crowdGain);
    this.crowd = inputs(this.crowdCut);
    this.front = inputs(this.sfxVolume);
    this.ui = g(0.8);
    this.ui.connect(this.master);

    this.echo = ctx.createConvolver();
    const [l, r] = battlefieldImpulse(1.1);
    const ir = ctx.createBuffer(2, l.length, SR);
    ir.copyToChannel(l, 0);
    ir.copyToChannel(r, 1);
    this.echo.buffer = ir;
    this.echo.connect(this.sfxVolume);

    this.duckGain = g(1);
    this.musicVolume = g(0.5);
    this.music = g(1);
    this.music.connect(this.duckGain).connect(this.musicVolume).connect(this.slow);
  }

  get now(): number {
    return this.ctx.currentTime;
  }

  setVolumes(master: number, music: number, sfx: number): void {
    const t = this.now;
    this.master.gain.setTargetAtTime(taper(master) * 1.15, t, 0.03);
    this.musicVolume.gain.setTargetAtTime(taper(music) * 1.5, t, 0.03);
    this.sfxVolume.gain.setTargetAtTime(taper(sfx), t, 0.03);
    this.ui.gain.setTargetAtTime(taper(sfx), t, 0.03);
  }

  /** Joue un son si la répartition des voix l'accepte. Rend false s'il est ignoré. */
  play(key: string, take: Take, o: PlayOptions): boolean {
    const gain = o.gain ?? 1;
    if (gain < 0.012) return false;
    const now = this.now;
    const slowed = now < this.slowUntil ? this.slowFactor : 1;
    const rate = (o.rate ?? 1) * (o.cat === 'ui' || o.steady ? 1 : slowed);
    let when = now + (o.delay ?? 0);
    let offset = 0;
    if (o.onApex) {
      when -= take.apex / rate;
      // Trop tard pour l'élan complet : on prend le geste en route plutôt que de décaler l'impact
      if (when < now) {
        offset = Math.min(take.buffer.duration * 0.8, (now - when) * rate);
        when = now;
      }
    }
    const dur = (take.buffer.duration - offset) / rate;
    const prio = o.prio ?? 10;
    const slot = this.limiter.request(o.cat, key, prio, now, when - now + dur, o.gap);
    if (!slot) return false;
    if (slot.steal !== null) this.cut(slot.steal);

    const s = this.strip(now);
    const src = this.ctx.createBufferSource();
    src.buffer = take.buffer;
    src.playbackRate.value = rate;
    src.connect(s.gain);
    s.source = src;
    s.voice = slot.id;
    s.rate = rate;
    s.steady = o.steady ?? false;
    s.until = when + dur + 0.03;
    s.gain.gain.cancelScheduledValues(0);
    s.gain.gain.setValueAtTime(offset > 0 ? 0 : gain, now);
    if (offset > 0) s.gain.gain.setTargetAtTime(gain, now, 0.004);
    const pan = clamp(o.pan ?? 0, -0.92, 0.92);
    s.pan.pan.cancelScheduledValues(0);
    s.pan.pan.setValueAtTime(pan, now);
    if (o.panTo !== undefined) s.pan.pan.linearRampToValueAtTime(clamp(o.panTo, -0.92, 0.92), when + Math.min(dur, 0.6));
    const far = o.far ?? 0;
    const front = o.front ?? FRONT.has(o.cat);
    this.route(s, o.cat === 'ui' ? this.ui : (front ? this.front : this.crowd)[far > 0.62 ? 2 : far > 0.22 ? 1 : 0]);
    if (front && prio >= PUNCH_PRIO && gain > 0.3) this.punch(when);
    s.send.gain.cancelScheduledValues(0);
    s.send.gain.setValueAtTime(o.cat === 'ui' ? 0 : (o.echo ?? 0) + far * 0.3, now);
    src.start(when, offset);
    return true;
  }

  /** La foule recule d'un pas pendant qu'un son important s'installe. */
  private punch(when: number): void {
    const p = this.crowdGain.gain;
    p.cancelScheduledValues(when);
    p.setTargetAtTime(0.42, when, 0.008);
    p.setTargetAtTime(1, when + 0.11, 0.09);
  }

  /** Densité de la mêlée, 0..1 : la foule perd ses graves pour ne pas devenir un mur. */
  density(x: number): void {
    const f = 30 + 190 * x * x;
    if (Math.abs(f - this.cutAt) < 4) return;
    this.cutAt = f;
    this.crowdCut.frequency.setTargetAtTime(f, this.now, 0.15);
  }

  /** Efface la musique (jusqu'à `depth`), et un peu la foule, pendant `hold` secondes : un grand moment parle. */
  duck(depth: number, hold: number, release = 0.9): void {
    const t = this.now;
    if (t < this.duckUntil) {
      depth = Math.min(depth, this.duckDepth);
      hold = Math.max(hold, this.duckUntil - t);
    }
    this.duckDepth = depth;
    this.duckUntil = t + hold;
    for (const [p, to] of [[this.duckGain.gain, depth], [this.crowdDuck.gain, 0.45 + 0.55 * depth]] as const) {
      p.cancelScheduledValues(t);
      p.setTargetAtTime(to, t, 0.03);
      p.setTargetAtTime(1, t + hold, release / 3);
    }
  }

  /** Coup final : tout devient sourd, les sons en cours ralentissent, puis l'image sonore se rouvre. */
  slowmo(factor: number, seconds: number): void {
    const t = this.now;
    const k = clamp(factor, 0.2, 1);
    this.slowFactor = k;
    this.slowUntil = t + seconds;
    const f = this.slow.frequency;
    f.cancelScheduledValues(t);
    f.setTargetAtTime(380 + 1500 * k, t, 0.05);
    f.setTargetAtTime(SR / 2, t + seconds, 0.35);
    for (const s of this.strips) {
      if (!s.source || s.until < t || s.steady) continue;
      const p = s.source.playbackRate;
      p.setTargetAtTime(s.rate * k, t, 0.06);
      p.setTargetAtTime(s.rate, t + seconds, 0.2);
      // Un son ralenti dure plus longtemps : sa tranche reste occupée d'autant
      s.until = t + (s.until - t) / k;
    }
  }

  /** Coupe une voix sans clic. */
  private cut(voice: number): void {
    const t = this.now;
    for (const s of this.strips) {
      if (s.voice !== voice || !s.source || s.until < t) continue;
      s.gain.gain.cancelScheduledValues(t);
      s.gain.gain.setTargetAtTime(0, t, FADE);
      s.source.stop(t + FADE * 6);
      s.until = t + FADE * 6;
    }
  }

  private strip(now: number): Strip {
    for (const s of this.strips) if (s.until < now) return s;
    const s: Strip = { gain: this.ctx.createGain(), pan: this.ctx.createStereoPanner(), send: this.ctx.createGain(), bus: null, source: null, voice: -1, rate: 1, steady: false, until: 0 };
    s.gain.connect(s.pan);
    s.pan.connect(s.send).connect(this.echo);
    this.strips.push(s);
    return s;
  }

  private route(s: Strip, bus: AudioNode): void {
    if (s.bus === bus) return;
    if (s.bus) s.pan.disconnect(s.bus);
    s.pan.connect(bus);
    s.bus = bus;
  }
}

/** Droite jusqu'à 0,75, puis courbe jusqu'à 0,985 pour une entrée de 2 ; la courbe couvre -2..2. */
function softClip(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(x);
    c[i] = a <= 0.75 ? x : Math.sign(x) * (0.75 + 0.235 * Math.tanh((a - 0.75) / 0.235));
  }
  return c;
}
