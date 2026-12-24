import { POSE } from '../../app/assets';
import type { DamageType, UnitDef, WeaponFx } from '../../sim/types';
import { Bits } from './bits';
import { type Chunk, drawChunk, halves, moveChunk, shred } from './chunks';
import { drape, type Sheet } from './drape';
import { ink, type Layer, type Shape } from './paper';
import { INK, type PropName, type Props } from './props';
import { LYING, rest, Spring, stance, type Stance } from './puppeteer';
import { clamp, mix, ramp } from './random';
import type { Figure } from './sheets';
import type { Traits } from './traits';
import type { Costume } from './wardrobe';

/**
 * Les fins de marionnette. Chaque arme a la sienne : déchirée, aplatie, roulée en boule, mitraillée, en morceaux, brûlée...
 * Puis ce qui reste traîne quelques secondes et disparaît par une fente du plancher.
 */

export interface Cause {
  dir: 1 | -1;
  power: number;
  type: DamageType;
  fx: WeaponFx;
}

export type Ending =
  | 'tear' | 'bite' | 'flatten' | 'crumple' | 'spin' | 'burst' | 'scatter' | 'crumble' | 'burn' | 'sag' | 'collapse' | 'wreck' | 'fold';

/** Choisit la fin selon l'arme, la violence du coup et la matière de la victime. */
export function endingOf(def: UnitDef, c: Cause, rnd: () => number): Ending {
  const mech = def.tags.includes('mech');
  const undead = def.tags.includes('undead');
  // Invocation arrivée au bout de sa durée : elle se replie, sans violence.
  if (def.role === 'summon' && c.fx === 'soul' && c.power === 0) return 'fold';
  if (def.role === 'giant' || def.radius >= 46) return mech ? 'wreck' : 'collapse';
  if (c.fx === 'poison' || c.fx === 'acid') return mech ? 'burn' : 'sag';
  if (c.type === 'energy' || c.fx === 'flame') return mech && rnd() < 0.55 ? 'scatter' : 'burn';
  if (c.fx === 'bite' && !mech) return 'bite';
  if (c.type === 'slash') return 'tear';
  if (mech) return 'scatter';
  if (c.type === 'explosive' || (c.fx === 'shotgun' && c.power > 0.6)) return 'burst';
  if (c.type === 'pierce' || c.fx === 'whip') return 'spin';
  if (undead && rnd() < 0.6) return 'crumble';
  if (c.fx === 'stomp') return 'flatten';
  return c.power > 1 || rnd() < 0.42 ? 'crumple' : 'flatten';
}

export interface Corpse {
  def: UnitDef;
  costume: Costume;
  tr: Traits;
  size: number;
  /** Couleur du joueur. */
  cloth: number;
  /** Posture au moment du coup fatal. */
  from: Stance;
  props: Props;
  sheet: Sheet;
  rnd: () => number;
  /** Beaucoup de monde en scène : on débarrasse plus vite. */
  crowded: boolean;
  shadow: boolean;
  /** Force de l'éclat blanc au moment du coup fatal, 0..1. */
  flash: number;
  ending: Ending;
}

/** Boulette de papier : des facettes découpées au hasard dans le dessin. */
interface Ball {
  shape: Shape;
  rest: Float32Array;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  r: number;
}

const WHITE = 0xffffff;
const SHADE = ink(INK, 0.2);

export class Finale {
  /** Choc au sol à transmettre au voisinage ; lu et remis à zéro par la vue. */
  thud = 0;
  done = false;
  private readonly pose = stance();
  private readonly bits = new Bits();
  private readonly spring: Spring;
  private chunks: Chunk[] = [];
  private ball: Ball | null = null;
  private frame = POSE.hurt as number;
  private whole = true;
  private flash: number;
  private rgb = WHITE;
  private cold = 0;
  private burning = -1;
  private dust = 0;
  private morph = 0;
  private jitter: Float32Array | null = null;
  private t = 0;
  /** Moment où tout est retombé, puis attente avant la fente. */
  private rested = -1;
  private stay: number;
  private slot = 0;
  private sink = 0;
  private shift = 0;
  private shiftV = 0;
  private readonly slowness: number;
  private readonly way: 1 | -1;
  private readonly marks = new Set<number>();

  constructor(private readonly c: Corpse, private readonly why: Cause) {
    const { tr, from, rnd } = c;
    Object.assign(this.pose, from);
    this.way = Math.cos(from.turn) >= 0 ? 1 : -1;
    this.slowness = mix(1, 1.45, tr.heft);
    this.spring = new Spring(560 / this.slowness, 13);
    this.stay = c.crowded ? 0.9 : 2.1 + rnd() * 1.4;
    this.flash = c.flash;
    this.shift = from.x * this.way;
    this.shiftV = why.dir * (60 + 130 * Math.min(2, why.power)) * mix(1, 0.25, tr.heft);
    this.begin();
  }

  /** On a besoin de la place : ce qui traîne s'en va tout de suite. */
  hurry(): void {
    this.stay = 0;
    if (this.rested < 0 && this.t > 0.5) this.rested = this.t;
  }

  /** Le corps part dans le sens du coup, et freine. */
  private slide(dt: number, brake: number): void {
    this.shift += this.shiftV * dt;
    this.shiftV *= Math.exp(-brake * dt);
  }

  /** true une seule fois, quand le temps passe l'instant demandé. */
  private once(when: number): boolean {
    if (this.t < when || this.marks.has(when)) return false;
    this.marks.add(when);
    return true;
  }

  private figure(): Figure {
    return this.c.costume.figures[this.frame] ?? this.c.costume.figures[0]!;
  }

  private spray(prop: PropName, n: number, speed: number, up: number, o: { paper?: boolean; y?: number; size?: number; life?: number; bounce?: number } = {}): void {
    const { rnd, tr, size } = this.c;
    for (let i = 0; i < n; i++) {
      const a = (rnd() - 0.5) * 2;
      this.bits.add(prop, {
        x: this.shift + a * tr.h * 0.18, y: (o.y ?? 0.5) * tr.h * (0.7 + rnd() * 0.6), vx: a * speed + this.why.dir * speed * 0.45, vy: up * (0.5 + rnd() * 0.8),
        rot: rnd() * 6, vr: (rnd() - 0.5) * 18, size: (o.size ?? 1) * mix(1, 1.7, tr.heft) * Math.min(1.15, size), life: (o.life ?? 2.6) * (0.75 + rnd() * 0.5),
        floor: -8 + rnd() * 16, bounce: o.bounce ?? 0.42, flutter: o.paper ? 8 + rnd() * 6 : 0, sway: o.paper ? 40 : 0, drag: o.paper ? 1.6 : 0.4, gravity: o.paper ? 520 : 980,
      });
    }
  }

  private puffs(n: number, size = 1): void {
    const { rnd, tr } = this.c;
    const { half } = this.c.costume.footing;
    for (let i = 0; i < n; i++) {
      // Chassée sur les côtés, jamais en rang : quelques grosses bouffées et beaucoup de petites.
      const side = i % 2 ? 1 : -1;
      const big = rnd() ** 2;
      this.bits.add(rnd() < 0.5 ? 'puffA' : 'puffB', {
        x: this.shift + side * half * (0.55 + 0.6 * rnd()), y: 1 + rnd() * 7, vx: side * (50 + 190 * rnd()), vy: 16 + rnd() * 46, vr: (rnd() - 0.5) * 2.4,
        size: size * (0.22 + 0.62 * big) * mix(1, 2.2, tr.heft), grow: 1.1, life: 0.26 + rnd() * 0.3, gravity: 20, drag: 3.6, bounce: -1,
      });
    }
  }

  /* ───────────────────────── Mise en place ───────────────────────── */

  private begin(): void {
    const { c, why } = this;
    const { rnd, tr } = c;
    const power = Math.min(2.2, why.power);
    const f = this.figure();
    const base = this.pose.y;
    const cut = (): void => {
      this.whole = false;
      for (const k of this.chunks) {
        k.x += this.shift;
        k.y += base;
      }
      // Au fond d'abord : les morceaux les plus proches du spectateur passent devant.
      this.chunks.sort((a, b) => b.floor - a.floor);
    };
    switch (c.ending) {
      case 'tear':
      case 'bite': {
        const at = c.ending === 'bite' ? 0.36 : 0.46 + (rnd() - 0.5) * 0.14;
        const slope = (rnd() < 0.5 ? 1 : -1) * (0.14 + rnd() * 0.16);
        const teeth = Array.from({ length: 12 }, () => (rnd() - 0.5) * 0.035);
        const line = c.ending === 'bite'
          ? (s: number): number => at + 0.13 * Math.abs(Math.sin(s * Math.PI * 3.1 + 0.4)) - 0.08 * Math.sin(Math.PI * s) + 0.1
          : (s: number): number => at + slope * (s - 0.5) + (Math.round(s * 10) % 2 ? 0.03 : -0.03) + teeth[Math.round(s * 10)]!;
        const [top, low] = halves(f, c.size, this.way, line, rnd);
        top.vx = why.dir * (130 + 90 * power);
        top.vy = 170 + 90 * power;
        top.vr = -why.dir * (2.2 + rnd() * 2.4);
        top.vf = (rnd() - 0.5) * 3;
        top.paper = 0.5;
        top.bounces = 0;
        top.floor = -6;
        if (c.ending === 'bite') {
          // Croquée : le haut part dans la gueule de celui qui a mordu.
          top.vx = -why.dir * 260;
          top.vy = 60;
          top.bounces = 0;
        }
        low.wait = 1e9;
        low.paper = 0.3;
        low.bounces = 0;
        this.chunks = [low, top];
        cut();
        this.spray('scrap', 5, 120, 260, { paper: true, y: 0.55, life: 2 });
        if (tr.mech) this.spray('spring', 2, 170, 330, { y: 0.55 });
        break;
      }
      case 'burst':
      case 'scatter':
      case 'crumble': {
        const wide = f.x1 - f.x0 > (f.y1 - f.y0) * 1.15;
        const [cols, rows] = c.ending === 'scatter' ? (wide ? [3, 2] : [2, 3]) : wide ? [4, 3] : [3, 4];
        this.chunks = shred(c.costume, f, c.size, this.way, cols, rows, rnd);
        const ox = -why.dir * tr.h * 0.25;
        const oy = tr.h * 0.22;
        for (const k of this.chunks) {
          k.floor = -9 + rnd() * 20;
          if (c.ending === 'crumble') {
            // Un tas d'os : ça ne vole pas, ça s'écroule, le bas en premier.
            k.wait = 0.05 + (k.y / tr.h) * 0.22 + rnd() * 0.05;
            k.vx = why.dir * (20 + 60 * rnd() + 60 * power) + k.x * 0.5;
            k.vr = (rnd() - 0.5) * 5;
            k.vf = (rnd() - 0.5) * 4;
            k.paper = 0.25;
            continue;
          }
          const dx = k.x - ox;
          const dy = k.y - oy;
          const d = Math.hypot(dx, dy) || 1;
          const speed = (c.ending === 'burst' ? 270 : 175) * (0.65 + rnd() * 0.6) * (1 + 0.3 * power);
          k.vx = (dx / d) * speed + why.dir * 90;
          k.vy = (dy / d) * speed * 0.62 + 170;
          k.vr = (rnd() - 0.5) * 11;
          k.vf = (rnd() - 0.5) * 13;
          k.paper = c.ending === 'burst' ? 0.75 : 0.12;
        }
        cut();
        if (c.ending === 'scatter') {
          this.spray('spring', 2, 180, 380);
          this.spray('gear', 1, 150, 340);
          this.spray('gearSmall', 2, 200, 330);
          this.spray('nut', 3, 230, 360);
          this.spray(rnd() < 0.5 ? 'plateA' : 'plateB', 1, 140, 300);
        } else this.spray(c.ending === 'burst' ? 'pinOpen' : 'pin', 5, 210, c.ending === 'burst' ? 370 : 200);
        if (c.ending === 'burst') this.spray('scrap', 4, 250, 330, { paper: true });
        break;
      }
      case 'crumple': {
        const { n } = c.sheet;
        this.jitter = new Float32Array(n * 2);
        for (let i = 0; i < n * 2; i++) this.jitter[i] = rnd();
        break;
      }
      case 'burn':
        this.burning = 0;
        this.cold = why.fx === 'acid' || why.fx === 'poison' ? 1 : 0;
        break;
      default:
        break;
    }
  }

  /* ───────────────────────── Déroulement ───────────────────────── */

  /** `dt` s'arrête pendant l'arrêt sur impact, `real` non : l'éclat blanc s'éteint quand même. */
  update(dt: number, real = dt): void {
    if (this.done) return;
    this.t += dt;
    this.flash = Math.max(0, this.flash - real * 8.5);
    this.spring.step(dt);
    this.slide(dt, this.c.ending === 'spin' ? 2.6 : 5.5);
    this.bits.update(dt);
    if (this.rested >= 0) this.leave(dt);
    else if (this.act(dt)) this.rested = this.t;
  }

  /** Avance la fin choisie ; true quand plus rien ne bouge. */
  private act(dt: number): boolean {
    const { t, pose: o, why, c } = this;
    const { tr } = c;
    const slow = this.slowness;
    if (this.whole) {
      const { turn, y } = o;
      rest(o);
      o.turn = turn;
      o.y = y;
    }
    switch (c.ending) {
      case 'fold':
        o.frame = this.frame = POSE.idle;
        o.fold = -(Math.PI / 2) * ramp(t, 0.05, 0.34);
        o.sy = 1 + 0.06 * Math.sin(Math.PI * clamp(t / 0.1));
        this.flash = 0;
        return t > 0.36;

      case 'spin': {
        // Toupie : elle tourne sur sa baguette sous l'impact, puis s'abat.
        const len = 0.5 + 0.1 * Math.min(2, why.power);
        const turns = 2 + Math.round(Math.min(2, why.power));
        const u = clamp(t / len);
        if (u < 1) {
          o.turn = c.from.turn + why.dir * Math.PI * 2 * turns * (1 - (1 - u) ** 2);
          o.y = this.fall(c.from.y, dt) + Math.sin(Math.PI * u) * tr.h * 0.12;
          o.lean = 0.12 * this.way * why.dir;
          o.sx = 0.96;
          return false;
        }
        return this.drop(t - len, dt);
      }

      case 'flatten': {
        // Accordéon : écrasée d'un coup, elle rebondit sur ses plis, hésite, puis tombe.
        const flat = c.def.role !== 'summon' && why.fx === 'stomp';
        const press = ramp(t, 0, 0.07);
        const back = ramp(t, 0.2, 0.42);
        const boing = Math.exp(-(t - 0.2) * 5) * Math.cos((t - 0.2) * 24);
        const tall = t < 0.2 ? mix(1, 0.24, press) : 0.24 + back * (0.4 - 0.3 * boing);
        o.sy = Math.max(0.2, tall);
        o.sx = 1 + (1 - o.sy) * 0.5;
        o.pleat = 1;
        o.y = Math.max(0, c.from.y * (1 - press));
        if (this.once(0.05)) this.hitGround(0.45, 4);
        if (flat) {
          // Sous la patte d'un géant : plus une ride, une affiche collée au plancher dont les coins se relèvent.
          const spread = ramp(t, 0.13, 0.24);
          o.pleat = 1 - spread;
          o.fold = -(Math.PI / 2) * spread;
          o.sy = mix(o.sy, 1.02 + 0.07 * boing * back, spread);
          o.sx = mix(o.sx, 1.16 - 0.04 * boing * back, spread);
          o.bow = -0.5 * spread * Math.exp(-(t - 0.2) * 3);
          return t > 0.95;
        }
        o.lean = Math.sin(t * 13) * 0.12 * back;
        if (t < 0.78) return false;
        return this.drop(t - 0.78, dt, 0.09);
      }

      case 'crumple': {
        this.morph = ramp(t, 0, 0.2);
        if (t < 0.2) return false;
        if (!this.ball) this.roll();
        return this.bounceBall(dt);
      }

      case 'sag': {
        // Papier mouillé : tout ramollit.
        const k = ramp(t, 0, 0.75);
        o.bend = why.dir * this.way * 1.25 * k;
        o.bow = 1.05 * k;
        o.sy = 1 - 0.3 * k * k;
        o.sx = 1 + 0.1 * k;
        o.x = Math.sin(t * 9) * 3 * (1 - k);
        this.rgb = mixRgb(WHITE, 0xb9df9a, k * 0.8);
        if (t < 0.8) return false;
        return this.drop(t - 0.8, dt, 0.12);
      }

      case 'burn':
        return this.blaze(dt);

      case 'collapse':
      case 'wreck':
        return this.crash(dt, slow);

      default:
        return this.scatter(dt);
    }
  }

  /** Hauteur d'où elle tombe si elle était en l'air. */
  private fallen = 0;
  private fall(from: number, dt: number): number {
    this.fallen += dt;
    return Math.max(0, from - 490 * this.fallen * this.fallen);
  }

  private hitGround(power: number, dust: number): void {
    this.thud = Math.max(this.thud, power * mix(0.35, 1, this.c.tr.heft));
    this.puffs(dust, mix(0.8, 1.1, this.c.tr.heft));
  }

  /** S'abat dans le sens du coup, puis repose sur le dos : dessin « au tapis », avec un rebond. */
  private drop(t: number, dt: number, fast = 0.15): boolean {
    const { pose: o, why, c } = this;
    const { tr } = c;
    const len = fast * this.slowness;
    if (t < len) {
      const u = (t / len) ** 2;
      const fwd = why.dir * this.way;
      o.y = this.fall(o.y, dt);
      if (tr.wide) {
        // Large comme un cheval : elle s'affaisse sur ses pattes, elle ne fait pas la roue.
        o.rot = fwd * 0.24 * u;
        o.px = fwd * 0.6;
        o.sy = 1 - 0.42 * u;
      } else {
        o.rot = fwd * 1.35 * u;
        o.y += tr.h * LYING * u;
      }
      return false;
    }
    if (this.frame !== POSE.ko) {
      this.frame = POSE.ko;
      this.spring.v = -4.2;
      this.hitGround(0.4, 5);
    }
    o.turn = why.dir > 0 ? 0 : Math.PI;
    const q = clamp(this.spring.x, -0.3, 0.3);
    o.sy = 1 + q;
    o.sx = 1 - q * 0.4;
    o.y = Math.max(0, Math.sin(Math.PI * clamp((t - len) / 0.24))) * tr.h * 0.05;
    return t > len + 0.5;
  }

  private scatter(dt: number): boolean {
    const { chunks, c, why, t } = this;
    if (c.ending === 'tear' || c.ending === 'bite') {
      const low = chunks[0]!.wait > 1e8 ? chunks[0]! : chunks.find((k) => k.wait > 1e8);
      const stand = c.ending === 'bite' ? 0.62 : 0.42;
      if (low) {
        // Les jambes ne savent pas encore : elles restent debout un instant, vacillent, puis tombent à la renverse.
        low.rot = Math.sin(t * 17) * 0.05 * (1 + t * 2);
        low.x += this.shiftV * dt * 0.35;
        if (t > stand) {
          low.wait = 0;
          low.vf = -4.5;
          low.vx = why.dir * 24;
          low.vr = -why.dir * 0.7;
        }
      }
      if (c.ending === 'bite') {
        const head = chunks[1]!;
        head.gone = ramp(t, 0.05, 0.26);
        if (head.gone >= 1) head.down = Math.max(head.down, 0);
      }
    }
    let still = true;
    for (const k of chunks) {
      const flying = k.down < 0;
      moveChunk(k, dt);
      if (flying && k.down >= 0 && k.r > 26 && k.gone < 1) this.hitGround(0.18, 2);
      if (k.down < 0.35) still = false;
    }
    return still || t > 3.2;
  }

  /** Feu : il part des bords, la feuille se recroqueville, les cendres montent. */
  private blaze(dt: number): boolean {
    const { t, pose: o, c, why } = this;
    const { rnd, tr } = c;
    const zap = why.type === 'energy' && why.fx !== 'flame' ? 1 - ramp(t, 0.12, 0.3) : 0;
    const len = mix(1.15, 1.7, tr.heft);
    this.burning = clamp((t - 0.06) / len);
    const k = this.burning;
    o.y = this.fall(c.from.y, dt);
    o.x = Math.sin(t * 90) * 3.2 * zap;
    o.lean = 0.1 * why.dir * this.way * k + Math.sin(t * 8) * 0.03;
    o.bend = 0.5 * why.dir * this.way * k * k;
    o.bow = -0.7 * k;
    o.curl = 0.9 * k * k;
    o.sy = 1 - 0.13 * k * k;
    if (zap > 0.3) this.flash = Math.max(this.flash, Math.sin(t * 74) > 0 ? 0.75 * zap * c.flash : 0);
    this.rgb = mixRgb(WHITE, this.cold ? 0xc9e6a0 : 0xe9c79c, ramp(k, 0.05, 0.6));
    this.dust += dt * (k > 0.08 && k < 0.96 ? 17 : 0);
    while (this.dust > 1) {
      this.dust -= 1;
      this.bits.add(rnd() < 0.45 ? 'ashA' : 'ashB', {
        x: this.shift + (rnd() - 0.5) * tr.h * 0.6, y: tr.h * (0.12 + 0.8 * rnd() * (1 - k * 0.6)), vx: (rnd() - 0.5) * 30, vy: 40 + rnd() * 70, vr: (rnd() - 0.5) * 9,
        size: (0.7 + rnd() * 0.8) * mix(1, 1.6, tr.heft), life: 0.9 + rnd() * 0.8, gravity: -26, drag: 0.8, sway: 40, flutter: 6 + rnd() * 5, bounce: -1,
      });
    }
    if (this.once(len * 0.62)) {
      this.bits.add('pile', { x: this.shift, y: 3, size: 0.35 * mix(1, 2.2, tr.heft), grow: 0.55 * mix(1, 2, tr.heft), life: 60, gravity: 0, bounce: -1 });
    }
    const pile = this.bits.list.find((b) => b.prop === 'pile');
    if (pile) pile.size = Math.min(pile.size, 0.85 * mix(1, 2.2, tr.heft));
    if (k < 1) return false;
    this.whole = false;
    return t > len + 0.5;
  }

  /** Un géant ne tombe pas d'un coup : il chancelle, un genou, l'autre, puis tout s'effondre et le plancher saute. */
  private crash(dt: number, slow: number): boolean {
    const { t, pose: o, c, why } = this;
    const { tr } = c;
    const mech = c.ending === 'wreck';
    const [knee, both, tilt, end] = [0.42, 0.95, 1.35, 1.78];
    const q = clamp(this.spring.x, -0.22, 0.22);
    o.y = this.fall(c.from.y, dt);
    if (t < end) {
      const stage = 1 - 0.1 * ramp(t, knee, knee + 0.07) - 0.13 * ramp(t, both, both + 0.07);
      o.sy = stage + q;
      o.sx = 1 + (1 - stage) * 0.35 - q * 0.5;
      const reel = 1 - ramp(t, knee - 0.1, knee);
      const fwd = why.dir * this.way;
      o.rot = fwd * (0.07 * Math.sin(t * 8.5) * reel + 0.05 * ramp(t, knee, knee + 0.1) - 0.06 * ramp(t, both, both + 0.1) + 0.3 * ramp(t, tilt, end) ** 2);
      o.px = o.rot > 0 ? 0.6 : -0.6;
      o.bow = 0.12 * Math.sin(t * 6) * reel;
      o.x = Math.sin(t * 66) * 1.6 * (t > both ? 1 : 0.4);
      this.frame = t > knee && t < knee + 0.32 ? POSE.idle : POSE.hurt;
      for (const when of [knee, both]) {
        if (!this.once(when)) continue;
        this.spring.v = -2.6;
        this.hitGround(0.6, 6);
        if (mech) {
          this.spray('plateA', 2, 190, 380);
          this.spray('spring', 1, 170, 460);
          this.spray('nut', 3, 240, 420);
        } else this.spray('pin', 2, 160, 300);
      }
      return false;
    }
    if (this.once(end)) {
      this.frame = POSE.ko;
      this.spring.v = -3.6;
      this.flash = 0;
      this.hitGround(1, 11);
      this.spray(mech ? 'gear' : 'pinOpen', mech ? 4 : 5, 230, 460);
      if (mech) {
        this.spray('plateB', 3, 230, 430);
        this.spray('spring', 3, 220, 520);
        this.spray('gearSmall', 3, 260, 440);
      }
      if (why.type === 'explosive') this.spray('scrap', 6, 300, 420, { paper: true, size: 1.4 });
    }
    // Une bête s'effondre sur le ventre, dans son sens ; un colosse sur deux jambes tombe du côté où on le pousse.
    if (!tr.wide) o.turn = why.dir > 0 ? 0 : Math.PI;
    o.sy = 1 + q;
    o.sx = 1 - q * 0.5;
    o.x = (Math.sin((t - end) * 60) * 3 * Math.max(0, 1 - (t - end) * 5));
    return t > end + 0.7 * slow;
  }

  /* ── Boulette ── */

  private roll(): void {
    const { c, why } = this;
    const { rnd, tr } = c;
    const f = this.figure();
    const r = clamp(tr.h * 0.2, 15, 60);
    const facets = crumpled(r, rnd);
    const n = facets.length * 3;
    const shape: Shape = { n, xy: new Float32Array(n * 2), st: new Float32Array(n * 2), light: new Float32Array(n), burn: null, tri: Uint16Array.from({ length: n }, (_, i) => i) };
    const rim = new Float32Array(n * 2);
    const [ms, mt] = c.costume.mask.flesh(f, 0, tr.h * 0.5, tr.h * 0.12);
    const w = f.x1 - f.x0;
    const h = f.y1 - f.y0;
    facets.forEach((pts, i) => {
      const light = 0.66 + 0.44 * rnd() + (0.14 * (pts[0]![1] + pts[1]![1] + pts[2]![1])) / (3 * r);
      // Chaque facette montre un bout du dessin, pris au cœur du corps et tourné au hasard.
      const [os, ot, spin] = [ms + ((rnd() - 0.5) * tr.h * 0.16) / w, mt + ((rnd() - 0.5) * tr.h * 0.34) / h, rnd() * 6];
      pts.forEach(([x, y], j) => {
        const k = i * 3 + j;
        rim[k * 2] = x;
        rim[k * 2 + 1] = y;
        shape.st[k * 2] = clamp(os + ((x * Math.cos(spin) - y * Math.sin(spin)) * 0.8) / w);
        shape.st[k * 2 + 1] = clamp(ot + ((x * Math.sin(spin) + y * Math.cos(spin)) * 0.8) / h);
        shape.light[k] = light;
      });
    });
    const power = Math.min(2.2, why.power);
    this.ball = { shape, rest: rim, x: this.shift, y: tr.h * 0.42, vx: why.dir * (170 + 120 * power), vy: 230 + 70 * power, rot: 0, vr: -why.dir * (9 + 4 * power), r };
    this.whole = false;
    this.spray('scrap', 3, 90, 180, { paper: true });
  }

  private bounceBall(dt: number): boolean {
    const b = this.ball!;
    b.vy -= 1050 * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += b.vr * dt;
    if (b.y < b.r * 0.9) {
      b.y = b.r * 0.9;
      if (b.vy < -110) {
        this.spring.v = b.vy * 0.012;
        b.vy *= -0.5;
        this.puffs(2, 0.7);
      } else b.vy = 0;
      b.vx *= b.vy === 0 ? Math.exp(-dt * 3.2) : 0.72;
      // Sur le sol, elle roule : la rotation suit la vitesse.
      b.vr = -b.vx / b.r;
    }
    return Math.abs(b.vx) < 9 && b.vy === 0;
  }

  /* ── Sortie de scène ── */

  private leave(dt: number): void {
    const wait = this.c.ending === 'fold' ? 0 : this.stay;
    const p = (this.t - this.rested - wait) / (0.5 * this.slowness);
    for (const k of this.chunks) if (k.down >= 0) moveChunk(k, dt);
    if (p < 0) return;
    this.slot = ramp(p, 0, 0.28) * (1 - ramp(p, 0.86, 1.1));
    this.sink = ramp(p, 0.2, 0.88);
    for (const [i, k] of this.chunks.entries()) k.gone = Math.max(k.gone, ramp(p, 0.14 + (i % 4) * 0.1, 0.5 + (i % 4) * 0.12));
    for (const b of this.bits.list) b.life = Math.min(b.life, b.age + 0.35);
    if (p >= 1.12) this.done = true;
  }

  /* ───────────────────────── Dessin ───────────────────────── */

  draw(under: Layer, layer: Layer, over: Layer): void {
    const { c, pose: o } = this;
    const { props, costume } = c;
    const f = this.figure();
    const flash = Math.min(1, this.flash);
    this.floor(under, f);
    if (this.whole && costume.texture) {
      const x = o.x;
      o.frame = this.frame;
      const { sheet } = c;
      const tall = f.y1 * c.size * o.sy * (o.fold ? 0.36 : 1);
      const sink = this.sink * tall;
      const low = this.sink > 0 ? clamp(sink / Math.max(1, (f.y1 - f.y0) * c.size * o.sy)) : 0;
      sheet.crop(low);
      o.x = 0;
      drape(sheet, o, f, c.size, sink);
      o.x = x;
      const dx = this.shift + x * Math.cos(o.turn);
      if (this.morph > 0) this.squeeze(sheet);
      if (this.burning >= 0) this.kindle(sheet);
      else sheet.burn = null;
      if (c.shadow && this.burning < 0.2) layer.shape(sheet, f.uv, SHADE, 1, dx + 5, 4);
      layer.shape(sheet, f.uv, ink(this.rgb, 1), flash, dx, 0, 900 + c.def.radius * 37, this.cold);
      if (f.cloth) layer.shape(sheet, f.cloth, ink(mixRgb(mixRgb(c.cloth, this.rgb, 0.15), WHITE, flash), 1), flash, dx, 0, 900 + c.def.radius * 37, this.cold);
    }
    for (const k of this.chunks) drawChunk(k, costume, f, layer, this.rgb, mixRgb(c.cloth, WHITE, flash), flash, c.shadow);
    if (this.ball) this.drawBall(this.ball, under, layer, f);
    this.bits.draw(over, props);
  }

  private floor(under: Layer, f: Figure): void {
    const { props, tr, size } = this.c;
    const { shadow, slot } = props.at;
    const half = Math.min(tr.h * 0.62, (f.x1 - f.x0) * size * 0.5);
    if (this.whole) {
      const k = (1 - this.sink) * (this.burning >= 0 ? 1 - this.burning : 1);
      const near = 1 - clamp(this.pose.y / (tr.h * 1.2)) * 0.5;
      if (k > 0.02) under.quad(shadow, this.shift, 1, half * (this.frame === POSE.ko ? 1 : 0.72) * near, half * 0.2 * near, 0, ink(INK, 0.27 * k * near));
    }
    if (this.slot <= 0) return;
    if (this.whole || this.ball || this.burning >= 0) {
      const w = this.ball ? this.ball.r * 1.5 : this.burning >= 0 ? tr.h * 0.42 : half * 1.06;
      under.quad(slot, this.ball ? this.ball.x : this.shift, 1, w, Math.max(5, w * 0.15) * this.slot, 0, 0xffffffff);
      return;
    }
    for (const k of this.chunks) if (k.r > 7) under.quad(slot, k.x, -k.floor, k.r * 1.25, Math.max(3.5, k.r * 0.22) * this.slot, 0, 0xffffffff);
  }

  /** Les sommets se ruent vers le centre, chacun à son rythme : la feuille se chiffonne. */
  private squeeze(sheet: Sheet): void {
    const { xy, light, n } = sheet;
    const { tr } = this.c;
    const k = this.morph * this.morph;
    const cy = -tr.h * 0.42;
    const r = clamp(tr.h * 0.2, 15, 60);
    for (let i = 0; i < n; i++) {
      const a = this.jitter![i * 2]!;
      const b = this.jitter![i * 2 + 1]!;
      const dx = xy[i * 2]!;
      const dy = xy[i * 2 + 1]! - cy;
      const d = Math.hypot(dx, dy) || 1;
      const to = r * (0.45 + 0.6 * a);
      const q = clamp(k * (0.75 + 0.6 * b));
      xy[i * 2] = mix(dx, (dx / d) * to, q);
      xy[i * 2 + 1] = cy + mix(dy, (dy / d) * to, q);
      light[i] = light[i]! * mix(1, 0.62 + 0.75 * b, q);
    }
  }

  /** Le feu prend d'abord là où il y a peu de papier autour : le bord de la silhouette. */
  private kindle(sheet: Sheet): void {
    const heart = this.c.costume.heart(this.frame, sheet);
    const burn = sheet.kindle();
    const { st, n } = sheet;
    // Les flammes lèchent d'abord les pieds ; un rayon attaque de partout à la fois.
    const climb = this.why.fx === 'flame' ? 0.3 : 0.08;
    for (let i = 0; i < n; i++) {
      const late = heart[i]! * 0.42 + (1 - st[i * 2 + 1]!) * climb;
      burn[i] = clamp(0.36 + this.burning * 1.3 - late * 1.1, 0.01, 1);
    }
  }

  private drawBall(b: Ball, under: Layer, layer: Layer, f: Figure): void {
    const { props, tr, cloth } = this.c;
    const { shape, rest: rim } = b;
    const sink = this.sink * b.r * 2;
    const q = clamp(this.spring.x, -0.28, 0.28);
    const cr = Math.cos(b.rot);
    const sr = Math.sin(b.rot);
    const lift = Math.max(0, b.y - b.r);
    const fade = clamp(1 - lift / (tr.h * 1.5), 0.35);
    under.quad(props.at.shadow, b.x, 1, b.r * 1.15 * fade, b.r * 0.32 * fade, 0, ink(INK, 0.28 * fade * (1 - this.sink)));
    const by = b.y - sink;
    for (let i = 0; i < shape.n; i++) {
      const x = rim[i * 2]!;
      const y = rim[i * 2 + 1]!;
      shape.xy[i * 2] = b.x + (x * cr - y * sr) * (1 - q * 0.7);
      // La fente avale la boule : ce qui passe sous le plancher est rabattu sur la ligne du sol.
      shape.xy[i * 2 + 1] = -Math.max(this.sink > 0 ? 0 : -1e9, by + (x * sr + y * cr) * (1 + q));
    }
    layer.shape(shape, f.uv, SHADE, 1, 4, 3);
    layer.shape(shape, f.uv, ink(0xf6f1e4, 1), 1);
    layer.shape(shape, f.uv, ink(WHITE, 1), 0.16);
    if (f.cloth) layer.shape(shape, f.cloth, ink(cloth, 1), 0.05);
  }
}

type Facet = readonly (readonly [x: number, y: number])[];

/** Facettes d'une boulette de rayon r : une couronne bosselée, une couronne intérieure de travers et un cœur décentré. */
function crumpled(r: number, rnd: () => number): Facet[] {
  const ring = (n: number, from: number, to: number, turn: number): [number, number][] =>
    Array.from({ length: n }, (_, i) => {
      const a = turn + ((i + (rnd() - 0.5) * 0.5) / n) * Math.PI * 2;
      const d = r * (from + rnd() * (to - from));
      return [Math.cos(a) * d, Math.sin(a) * d];
    });
  const outer = ring(10, 0.84, 1.06, 0);
  const inner = ring(5, 0.36, 0.62, 0.3);
  const heart: [number, number] = [(rnd() - 0.5) * r * 0.3, (rnd() - 0.5) * r * 0.3];
  const out: Facet[] = [];
  for (let i = 0; i < 5; i++) {
    const [a, b, c] = [outer[i * 2]!, outer[i * 2 + 1]!, outer[(i * 2 + 2) % 10]!];
    const [p, q] = [inner[i]!, inner[(i + 1) % 5]!];
    out.push([a, b, p], [b, c, q], [b, q, p], [p, q, heart]);
  }
  return out;
}

/** Mélange deux couleurs 0xRRGGBB. */
export function mixRgb(a: number, b: number, t: number): number {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const m = (s: number): number => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t) << s;
  return m(16) | m(8) | m(0);
}
