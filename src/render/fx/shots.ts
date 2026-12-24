import type { Projectile, SimEvent, SimState, WeaponFx } from '../../sim/index';
import { DEPTH_SCALE, groundY } from '../contracts';
import type { Bit } from './bits';
import type { Fx, Point } from './context';
import { LOOKS, type WeaponLook } from './looks';
import { between, clamp, lerp, wide } from './random';
import { FLAT, TINT, clap, dust, pale, ring, sparks, volutes } from './recipes';
import type { Cell } from './sheets';

type ShotEvent = Extract<SimEvent, { k: 'shot' }>;

/** Un tir en vol. */
export interface Shot {
  p: Projectile;
  readonly look: WeaponLook;
  readonly body: Bit;
  readonly tail: Bit | null;
  readonly shade: Bit | null;
  /** Repère au point de chute des gros tirs en cloche. */
  readonly mark: Bit | null;
  /** Écart entre la bouche dessinée et celle de la simulation, résorbé pendant le vol. */
  ox: number;
  oy: number;
  /** Position et direction affichées. */
  x: number;
  y: number;
  angle: number;
  walked: number;
  spun: number;
  tick: number;
}

export const cellFor = (c: Fx, fx: WeaponFx): Cell => {
  const { shot } = LOOKS[fx];
  return typeof shot === 'number' ? c.sheets.sheet.projectiles[shot]! : c.sheets.piece[shot];
};

/** Zone à partir de laquelle un tir en cloche annonce son point de chute. */
const MARKED = 56;
const STUCK_MAX = 14;

/** Les projectiles : dessinés en avance sur le tick, pour toucher à l'instant exact où la simulation le dit. */
export class Shots {
  private readonly live = new Map<number, Shot>();
  /** Tirs arrivés à ce tick : ricochets, esquives et flèches plantées repartent de là. */
  private gone: Shot[] = [];
  private stuck: Bit[] = [];
  private flashed = new Map<number, number>();
  private readonly at: Point = { x: 0, y: 0 };

  constructor(private readonly c: Fx) {}

  get count(): number {
    return this.live.size;
  }

  /** Avant les événements du tick. */
  begin(state: SimState): void {
    for (const p of state.projectiles) {
      const s = this.live.get(p.id) ?? this.create(p);
      s.p = p;
      s.tick = state.tick;
    }
    for (const [id, s] of this.live) {
      if (s.tick === state.tick) continue;
      this.live.delete(id);
      this.gone.push(s);
    }
  }

  /** Après les événements : ce qui n'a servi à rien quitte la scène. */
  finish(): void {
    for (const s of this.gone) this.release(s);
    this.gone.length = 0;
    if (this.flashed.size > 200) this.flashed.clear();
  }

  /** Reprend le tir qui vient d'arriver sur cette cible, s'il y en a un. */
  take(tid: number, fx?: WeaponFx): Shot | null {
    const i = this.gone.findIndex((s) => s.p.tid === tid && (fx === undefined || s.p.fx === fx));
    if (i < 0) return null;
    const [s] = this.gone.splice(i, 1);
    this.release(s!);
    return s!;
  }

  private create(p: Projectile): Shot {
    const { c } = this;
    const look = LOOKS[p.fx];
    const y = groundY(p.y) - p.z;
    const tint = look.tint ?? c.color(p.owner);
    // Le ruban d'abord : il traîne derrière le projectile, il ne le cache pas.
    let tail: Bit | null = null;
    if (look.trail === 'ribbon' && look.tail > 0) {
      tail = c.bits.add('shot', c.sheets.piece.tape, p.x, y, 1);
      tail.owner = this;
      tail.tint = tint;
      tail.sx = 0.01;
      tail.sy = p.fx === 'rail' ? 1.3 : clamp(0.24 + look.size * 0.3, 0.3, 0.8);
    }
    const body = c.bits.add('shot', cellFor(c, p.fx), p.x, y, 1);
    body.owner = this;
    body.size = look.size;
    if (p.fx === 'laser') body.tint = pale(tint, 0.45);
    if (p.fx === 'lightning') body.jig = 0.6;
    let shade: Bit | null = null;
    let mark: Bit | null = null;
    if (p.kind === 'lob') {
      shade = c.bits.add('mark', c.sheets.piece.shade, p.x, groundY(p.y), 1);
      shade.owner = this;
      if (p.splash >= MARKED) {
        const left = p.dur - p.t;
        mark = c.bits.add('mark', c.sheets.piece.ring, p.x + p.vx * left, groundY(p.y + p.vy * left), 1);
        mark.owner = this;
        mark.sy = FLAT;
        mark.tint = c.color(p.owner);
        mark.alpha = 0.6;
      }
    }
    const s: Shot = { p, look, body, tail, shade, mark, ox: 0, oy: 0, x: p.x, y, angle: 0, walked: 0, spun: wide(3), tick: 0 };
    this.live.set(p.id, s);
    return s;
  }

  private release(s: Shot): void {
    s.body.end(0.01, 'cut');
    // Le sillage d'un canon électrique reste un instant dans l'air.
    s.tail?.end(s.p.fx === 'rail' ? 0.24 : 0.08, s.p.fx === 'rail' ? 'fade' : 'shrink');
    s.shade?.end(0.05);
    s.mark?.end(0.06);
  }

  update(dt: number, alpha: number): void {
    for (const s of this.live.values()) this.fly(s, dt, alpha);
    this.stuck = this.stuck.filter((b) => b.age < b.life);
  }

  private fly(s: Shot, dt: number, a: number): void {
    const { p, look, body } = s;
    const lob = p.kind === 'lob';
    const rest = Math.max(0, 1 - ((p.t + a) / p.dur) * 1.5);
    const z = lob ? p.z + (p.vz + 0.45) * a - 0.45 * a * a : p.z + p.vz * a;
    const gy = groundY(p.y + p.vy * a);
    const x = p.x + p.vx * a + s.ox * rest;
    const y = gy - z + s.oy * rest;
    const dy = p.vy * DEPTH_SCALE - (lob ? p.vz + 0.45 - 0.9 * a : p.vz);
    s.angle = Math.atan2(dy, Math.abs(p.vx));
    const moved = Math.hypot(x - s.x, y - s.y);
    s.x = body.x = x;
    s.y = body.y = y;
    body.dir = p.vx >= 0 ? 1 : -1;
    if (look.spin > 0) body.rot = s.spun += look.spin * dt;
    else body.rot = s.angle;
    if (s.tail) {
      s.walked += moved;
      const back = body.cell.w * body.size * 0.28;
      s.tail.x = x - Math.cos(s.angle) * back * body.dir;
      s.tail.y = y - Math.sin(s.angle) * back;
      s.tail.dir = body.dir;
      s.tail.rot = s.angle;
      s.tail.sx = Math.min(look.tail, s.walked * 0.85) / 120;
    } else if (look.trail !== 'ribbon') {
      s.walked += moved;
      this.sow(s);
    }
    if (s.shade) {
      s.shade.x = x;
      s.shade.y = gy;
      s.shade.size = clamp((body.cell.w * body.size) / 90, 0.22, 0.7) * lerp(1, 0.55, clamp(z / 260, 0, 1));
    }
    if (s.mark) s.mark.fit(p.splash * 2 * lerp(1.45, 1, (p.t + a) / p.dur));
  }

  /** Traînes semées : languettes, fumée, gouttes, paillettes. */
  private sow(s: Shot): void {
    const { c } = this;
    const step = (s.look.trail === 'smoke' ? 30 : 24) / Math.max(0.35, c.tier.density * (1 - 0.6 * c.bits.load));
    if (s.walked < step || !c.seen(s.x, 60)) return;
    s.walked = 0;
    const tint = s.look.tint ?? c.color(s.p.owner);
    const back = s.body.cell.w * s.look.size * 0.36;
    const x = s.x - Math.cos(s.angle) * back * s.body.dir;
    const y = s.y - Math.sin(s.angle) * back;
    switch (s.look.trail) {
      case 'smoke': {
        const b = c.bits.add('air', c.sheets.piece.puffB, x, y, between(0.3, 0.5));
        b.tint = s.p.fx === 'rocket' ? 0xf3e6d2 : 0xd9d5d8;
        b.size = between(0.28, 0.44);
        b.grow = 1.4;
        b.vy = -24;
        b.rot = wide(3);
        b.out = b.life * 0.7;
        if (s.p.fx !== 'rocket') return;
        const f = c.bits.add('shot', c.sheets.piece.tongueB, x, y, 0.07);
        f.dir = s.body.dir === 1 ? -1 : 1;
        f.rot = -s.angle;
        f.size = 0.42;
        return;
      }
      case 'drops': {
        const b = c.bits.add('shot', c.sheets.piece.dot, x, y, 0.4);
        b.vx = wide(50);
        b.vy = wide(40);
        b.g = 900;
        b.size = between(0.6, 1.3);
        b.tint = tint;
        return;
      }
      case 'glitter': {
        const b = c.bits.add('shot', s.p.fx === 'flame' ? c.sheets.piece.scrapA : c.sheets.piece.star4, x, y, between(0.18, 0.32));
        b.vx = wide(50);
        b.vy = wide(50) - 30;
        b.size = s.p.fx === 'flame' ? between(0.5, 1) : between(0.25, 0.5);
        b.spin = wide(8);
        b.tint = tint;
        b.out = 0.14;
        return;
      }
      default: {
        const b = c.bits.add('shot', c.sheets.piece.strip, x, y, 0.24);
        b.dir = s.body.dir;
        b.rot = s.angle;
        b.size = 0.62;
        b.tint = tint;
        b.out = 0.18;
      }
    }
  }

  /* ───────── Départ du coup ───────── */

  /** Bouche affichée de celui qui tire. */
  mouth(e: { src: number; player: number; socket: number; x: number; y: number; z: number }, out: Point): void {
    const { host } = this.c;
    const view = e.src >= 0 ? host.unitView(e.src) : null;
    if (view) {
      const m = view.muzzle();
      out.x = view.root.x + m.x * view.root.scale.x;
      out.y = view.root.y + m.y * view.root.scale.y;
      return;
    }
    const t = e.src < 0 && e.player >= 0 && e.socket >= 0 ? host.turretMuzzle?.(e.player, e.socket) : null;
    out.x = t?.x ?? e.x;
    out.y = groundY(e.y) - (t?.z ?? e.z);
  }

  launch(e: ShotEvent): void {
    const { c, at } = this;
    this.mouth(e, at);
    const s = this.live.get(e.proj);
    let angle = 0;
    if (s) {
      s.ox = at.x - e.x;
      s.oy = at.y - (groundY(e.y) - e.z);
      angle = Math.atan2(s.p.vy * DEPTH_SCALE - s.p.vz, Math.abs(s.p.vx));
    }
    // Une rafale tirée d'un coup ne fait qu'une flamme.
    const who = e.src >= 0 ? e.src : -1 - (e.player * 8 + e.socket);
    if (this.flashed.get(who) === c.state.tick || !c.seen(at.x, 80)) return;
    this.flashed.set(who, c.state.tick);
    this.flash(e.fx, at.x, at.y, e.dir, angle, clamp((c.tracks.get(e.src)?.height ?? 130) / 120, 0.8, 2), groundY(e.y));
  }

  /** Flamme, fumée et douille à la bouche de l'arme. */
  flash(fx: WeaponFx, x: number, y: number, dir: 1 | -1, angle: number, scale: number, floor: number): void {
    const { c } = this;
    const look = LOOKS[fx];
    if (look.flash >= 0) {
      const b = c.bits.add('pop', c.sheets.sheet.fx_muzzle[look.flash]!, x, y, 0.085);
      b.dir = dir;
      b.rot = angle;
      b.size = Math.sqrt(scale) * between(0.9, 1.12);
      b.sy = between(0.85, 1.15);
      b.pop = 0.035;
      b.out = 0.035;
    } else if (look.blast === 'plasma' || look.blast === 'zap' || look.blast === 'soul' || look.blast === 'holy') {
      const cell = c.sheets.piece[look.blast === 'soul' ? 'popSoul' : look.blast === 'holy' ? 'popGold' : 'popCyan'];
      clap(c, cell, x, y, 40 * Math.sqrt(scale), 0.11);
    }
    if (look.smoke) volutes(c, c.few(2), x + dir * 18, y, 17 * scale, { from: 4, up: 26, push: 1.2 });
    if (look.casing && c.few(2) > 0) {
      const b = c.bits.add('pop', c.sheets.piece.casing, x - dir * 34 * scale, y + 2, 2);
      b.vx = -dir * between(60, 170);
      b.vy = -between(200, 330);
      b.g = 1500;
      b.floor = floor + wide(8);
      b.bounce = 0.42;
      b.rest = 1.6 * c.tier.stay;
      b.spin = wide(20);
      b.size = fx === 'shell' ? 1.9 : 0.95;
    }
  }

  /* ───────── Arrivées particulières ───────── */

  /** Le tir reste fiché dans sa cible, le temps qu'on comprenne d'où il venait. */
  stick(s: Shot, dst: number): void {
    const { c } = this;
    if (!s.look.sticks || this.stuck.length >= STUCK_MAX * c.tier.density) return;
    const p = c.locate(dst);
    const b = c.bits.add('shot', s.body.cell, s.x, s.y, 1.3);
    b.size = s.look.size * 0.92;
    b.dir = s.body.dir;
    b.rot = s.angle + wide(0.12);
    if (p) {
      b.follow = dst;
      b.ox = s.x - p.x + s.body.dir * 6;
      b.oy = s.y - p.y;
    }
    b.out = 0.14;
    this.stuck.push(b);
  }

  /** Planté dans le sol, au bout d'une cloche. */
  plant(fx: WeaponFx, x: number, floor: number, dir: 1 | -1): void {
    const { c } = this;
    const b = c.bits.add('behind', cellFor(c, fx), x, floor - 13, 2.6 * c.tier.stay);
    b.dir = dir;
    b.rot = between(0.85, 1.2);
    b.size = LOOKS[fx].size;
    b.out = 0.25;
  }

  /**
   * Ricochet, la signature du jeu : « CLANG ! », une gerbe d'étincelles, et le tir repart en tournoyant dans une autre
   * direction avant de retomber et de rebondir par terre.
   */
  ricochet(e: Extract<SimEvent, { k: 'ricochet' }>): void {
    const { c, at } = this;
    const s = this.take(e.dst, e.fx);
    if (!c.seen(e.x)) return;
    if (e.dstKind !== 1 || !c.spot(e.dst, 0.55 + wide(0.1), at)) {
      at.x = e.x;
      at.y = groundY(e.y) - e.z;
    } else at.x -= e.dir * (c.tracks.get(e.dst)?.def.radius ?? 20) * 0.7;
    const floor = groundY(e.y);
    const look = LOOKS[e.fx];
    const heavy = clamp(look.size * 0.8 + (look.impact === 'blast' || look.impact === 'smash' ? 0.5 : 0), 0.7, 1.4);

    clap(c, c.sheets.piece.rays, at.x, at.y, 150 * heavy, 0.13, 'air').tint = 0xffffff;
    clap(c, c.sheets.sheet.fx_impact[5]!, at.x, at.y, 84 * heavy, 0.2);
    ring(c, at.x, at.y, 14, 58 * heavy, 0.17, TINT.cream, { layer: 'pop' });
    sparks(c, 2 + c.few(5), at.x, at.y, floor, -e.dir as 1 | -1, TINT.gold, 640);
    // Le mot s'écarte du côté de la cible : la trajectoire du rebond reste dégagée.
    c.words.say('clang', at.x + e.dir * 34, at.y - 62, 1.9, e.dir);

    const cold = look.blast === 'plasma' || look.blast === 'soul' || look.blast === 'holy' || look.blast === 'zap';
    const b = c.bits.add('shot', cellFor(c, e.fx), at.x, at.y, cold ? 0.55 : 3);
    // Un peu plus gros qu'en vol : c'est lui que l'œil doit suivre.
    b.size = look.size * 1.25;
    b.dir = -e.dir as 1 | -1;
    b.vx = -e.dir * between(190, 420);
    b.vy = -between(430, 640);
    b.g = 1550;
    b.spin = between(13, 23);
    b.rot = s?.angle ?? 0;
    b.floor = floor + wide(10);
    b.bounce = 0.46;
    b.rest = 1.9 * c.tier.stay;
    b.out = 0.2;
    b.trail = e.fx === 'laser' ? c.color(s?.p.owner ?? -1) : TINT.cream;
    if (e.fx === 'laser' && s) b.tint = c.color(s.p.owner);
  }

  /** Esquivé : le tir passe à côté et va se perdre dans le décor. */
  overshoot(dst: number): void {
    const s = this.take(dst);
    if (!s || s.p.kind === 'lob') return;
    const { c } = this;
    const b = c.bits.add('shot', s.body.cell, s.x, s.y, 2);
    b.size = s.look.size;
    b.dir = s.body.dir;
    b.rot = s.angle;
    b.vx = s.p.vx * 20 * 0.8;
    b.vy = 40;
    b.g = 900;
    b.spin = s.look.spin > 0 ? s.look.spin : 0.9;
    b.floor = groundY(s.p.y) + wide(10);
    b.rest = 1.2 * c.tier.stay;
    b.out = 0.2;
    b.trail = TINT.cream;
    if (s.p.fx === 'laser') b.tint = c.color(s.p.owner);
    dust(c, c.few(1), s.x, groundY(s.p.y), { size: 0.3 });
  }

  clear(): void {
    this.live.clear();
    this.gone.length = 0;
    this.stuck = [];
    this.flashed.clear();
  }
}
