import type { MusicScene } from '../contracts';
import { SR, clamp } from '../dsp/core';
import type { Forge } from '../forge';
import { type Fetcher, type Manifest, type Track, loadManifest, seamless, tracksFor } from './manifest';
import type { ThemeId } from './score';
import { THEMES } from './themes';

/** Une couche en boucle : son volume dépend de l'intensité. */
interface Layer {
  gain: GainNode;
  source: AudioBufferSourceNode;
  volume: (intensity: number) => number;
}
/** Un morceau en cours : toutes ses couches démarrent ensemble et restent synchrones. */
interface Deck {
  key: string;
  gain: GainNode;
  layers: Layer[];
}
interface Part {
  buffer: AudioBuffer;
  volume: (intensity: number) => number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / Math.max(1e-6, b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Volume des boucles de synthèse face aux fichiers. */
const SYNTH_LEVEL = 0.95;
/** Le salon garde la musique du menu, tambours et cuivres en plus. */
const LOBBY_HEAT = 0.72;

/** Musique : fichiers enregistrés s'ils existent, synthèse sinon, toujours en fondu enchaîné. */
export class MusicPlayer {
  private deck: Deck | null = null;
  private scene: MusicScene = { k: 'silence' };
  private wanted = '';
  private readonly manifest: Promise<Manifest>;
  /** Pistes annoncées mais absentes, illisibles ou hors d'atteinte : on n'y revient que si le réseau s'était coupé. */
  private readonly broken = new Set<string>();
  /** Ce navigateur ne lit pas l'Ogg (Safari un peu ancien) : on prend d'office la copie en MP3. */
  private mp3 = false;
  private readonly ready = new Map<ThemeId, Promise<Part[]>>();
  private target = 0;
  private level = 0;
  private applied = -1;

  constructor(
    private readonly ctx: BaseAudioContext, private readonly out: AudioNode, private readonly forge: Forge, private readonly base: string, private readonly get: Fetcher,
  ) {
    this.manifest = loadManifest(base, get);
    globalThis.addEventListener?.('online', () => {
      this.broken.clear();
      void this.follow(this.scene);
    });
  }

  play(scene: MusicScene): void {
    this.scene = scene;
    void this.follow(scene);
  }

  intensity(x: number): void {
    this.target = clamp(x, 0, 1);
  }

  /** Prépare un thème de synthèse à l'avance (évolution en cours). */
  async prepare(scene: MusicScene): Promise<void> {
    if (tracksFor(scene, await this.manifest).length === 0) void this.synth(themeOf(scene));
  }

  update(dtMs: number): void {
    const want = this.scene.k === 'lobby' ? LOBBY_HEAT : this.scene.k === 'battle' ? this.target : this.scene.k === 'boss' ? 1 : 0;
    // La tension monte vite et retombe lentement
    const tau = want > this.level ? 900 : 3200;
    this.level += (want - this.level) * (1 - Math.exp(-dtMs / tau));
    if (Math.abs(this.level - this.applied) > 0.004) this.balance(0.12);
  }

  private balance(tau: number): void {
    this.applied = this.level;
    for (const l of this.deck?.layers ?? []) l.gain.gain.setTargetAtTime(l.volume(this.level), this.ctx.currentTime, tau);
  }

  private async follow(scene: MusicScene): Promise<void> {
    const tracks = tracksFor(scene, await this.manifest).filter((t) => !this.broken.has(t.id));
    if (this.scene !== scene) return;
    const key = scene.k === 'silence' ? '' : tracks.length > 0 ? tracks.map((t) => t.id).join('+') : `synth:${themeOf(scene)}`;
    if (key === this.wanted) return;
    this.wanted = key;
    if (key === '') {
      this.swap(null, 0.8);
      return;
    }
    const parts = tracks.length > 0 ? await this.files(tracks) : await this.synth(themeOf(scene));
    if (!parts) {
      // Une piste manque : on recommence sans elle, jusqu'à la synthèse s'il ne reste rien
      if (this.wanted === key) this.wanted = '?';
      if (this.scene === scene) await this.follow(scene);
      return;
    }
    if (this.wanted === key) this.swap({ key, parts }, scene.k === 'victory' || scene.k === 'defeat' ? 0.7 : 2.2);
  }

  /** Fondu enchaîné vers un nouveau morceau. */
  private swap(next: { key: string; parts: Part[] } | null, seconds: number): void {
    const t = this.ctx.currentTime;
    const old = this.deck;
    if (old) {
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, seconds / 3.5);
      for (const l of old.layers) l.source.stop(t + seconds * 1.6);
      const last = old.layers[0];
      if (last) last.source.onended = () => old.gain.disconnect();
    }
    this.deck = null;
    if (!next) return;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.setTargetAtTime(1, t + (old ? seconds * 0.12 : 0), seconds / 4);
    gain.connect(this.out);
    const start = t + 0.05;
    const layers = next.parts.map((p): Layer => {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(p.volume(this.level), t);
      g.connect(gain);
      const source = this.ctx.createBufferSource();
      source.buffer = p.buffer;
      source.loop = true;
      source.connect(g);
      source.start(start);
      return { gain: g, source, volume: p.volume };
    });
    this.deck = { key: next.key, gain, layers };
    this.applied = this.level;
  }

  /** Une piste : volume constant. Deux pistes : fondu à puissance constante du calme vers la bataille. null si l'une manque. */
  private async files(tracks: readonly Track[]): Promise<Part[] | null> {
    const buffers = await Promise.all(tracks.map((t) => this.load(t).catch(() => void this.broken.add(t.id))));
    const parts: Part[] = [];
    buffers.forEach((buffer, i) => {
      if (!buffer) return;
      const g = tracks[i]!.gain;
      const mix = (x: number): number => smooth(0.22, 0.72, x) * (Math.PI / 2);
      parts.push({ buffer, volume: tracks.length === 1 ? () => g : i === 0 ? (x) => g * Math.cos(mix(x)) : (x) => g * Math.sin(mix(x)) });
    });
    return parts.length === tracks.length ? parts : null;
  }

  private async download(file: string): Promise<ArrayBuffer> {
    const r = await this.get(this.base + file);
    if (!r.ok) throw new Error(file);
    return r.arrayBuffer();
  }

  /** La version web livre chaque .ogg avec sa copie en .mp3, de même nom. Le jeu installé n'en a pas, et n'en a pas besoin. */
  private async decode(file: string): Promise<AudioBuffer> {
    const twin = file.replace(/\.ogg$/, '.mp3');
    if (this.mp3 || twin === file) return this.ctx.decodeAudioData(await this.download(twin));
    const ogg = await this.download(file);
    try {
      return await this.ctx.decodeAudioData(ogg);
    } catch {
      const buffer = await this.ctx.decodeAudioData(await this.download(twin));
      this.mp3 = true;
      return buffer;
    }
  }

  private async load(t: Track): Promise<AudioBuffer> {
    const raw = await this.decode(t.file);
    if (t.fade <= 0) return raw;
    const chans = Array.from({ length: raw.numberOfChannels }, (_, c) => seamless(raw.getChannelData(c), t.fade * raw.sampleRate));
    const loop = new AudioBuffer({ length: chans[0]!.length, numberOfChannels: chans.length, sampleRate: raw.sampleRate });
    chans.forEach((c, i) => loop.copyToChannel(c, i));
    return loop;
  }

  private synth(id: ThemeId): Promise<Part[]> {
    let p = this.ready.get(id);
    if (!p) {
      const stems = THEMES[id].stems;
      p = Promise.all(stems.map((s, index) => new Promise<Part>((done) => {
        this.forge.add({ k: 'stem', theme: id, index }, (r) => {
          const buffer = new AudioBuffer({ length: r.channels[0]!.length, numberOfChannels: 2, sampleRate: SR });
          r.channels.forEach((c, i) => buffer.copyToChannel(c, i));
          done({ buffer, volume: s.to <= s.from ? () => s.gain * SYNTH_LEVEL : (x) => s.gain * SYNTH_LEVEL * smooth(s.from, s.to, x) });
        }, true);
      })));
      this.ready.set(id, p);
      // Une boucle pèse une quarantaine de Mo : on ne garde que les deux derniers thèmes
      for (const old of [...this.ready.keys()].slice(0, -2)) this.ready.delete(old);
    }
    return p;
  }
}

const themeOf = (scene: MusicScene): ThemeId => (scene.k === 'battle' || scene.k === 'boss' ? `age${scene.age}` : scene.k === 'victory' || scene.k === 'defeat' ? scene.k : 'menu');
