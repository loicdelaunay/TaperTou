import type { SimEvent } from '../../sim/index';
import { groundY } from '../contracts';
import type { Bit } from './bits';
import type { Fx, Point } from './context';
import { between, clamp, pick, wide } from './random';
import { TINT, clap, crackle, lay, scraps, sparkle, star } from './recipes';
import { cellFor, type Shots } from './shots';

type BeamEvent = Extract<SimEvent, { k: 'beam' }>;

/** Rayons et souffles : rubans d'aluminium, éclairs découpés, lumière dorée, flammes en papier. */
export class Beams {
  private readonly from: Point = { x: 0, y: 0 };

  constructor(private readonly c: Fx, private readonly shots: Shots) {}

  beam(e: BeamEvent): void {
    const { c, from } = this;
    if (!c.seen(e.x) && !c.seen(e.tx)) return;
    this.shots.mouth(e, from);
    const x = e.tx;
    const y = groundY(e.ty) - e.tz;
    const floor = groundY(e.ty);
    const dir = x >= from.x ? 1 : -1;
    switch (e.fx) {
      case 'flame':
        this.breath(from.x, from.y, x, floor - 34, floor);
        return;
      case 'soul':
        this.wail(from.x, from.y, x, y);
        return;
      case 'shotgun':
        this.pellets(from.x, from.y, x, floor - 40, dir, floor);
        return;
      case 'lightning':
        this.lightning(from.x, from.y, x, y);
        return;
      case 'holy':
        this.ribbon(from.x, from.y, x, y, TINT.gold, 15, 0.24);
        this.light(x, floor, 0.9);
        return;
      case 'laser':
      case 'plasma':
      case 'rail':
        this.ribbon(from.x, from.y, x, y, e.player >= 0 ? c.color(e.player) : TINT.cyan, 17, 0.2);
        clap(c, c.sheets.piece.popCyan2, from.x + dir * 6, from.y, 46, 0.12);
        this.peel(from.x, from.y, x, y, floor, e.player >= 0 ? c.color(e.player) : TINT.cyan);
        return;
      default:
        this.dash(e, from.x, from.y, x, y, dir);
    }
  }

  /** Ruban tendu entre deux points : large, puis pincé jusqu'à disparaître. */
  ribbon(x0: number, y0: number, x1: number, y1: number, tint: number, thick: number, life: number): void {
    const { c } = this;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const rot = Math.atan2(y1 - y0, x1 - x0);
    const stretch = (cell: 'foil' | 'core', w: number, color: number): Bit => {
      const b = c.bits.add('shot', c.sheets.piece[cell], x0, y0, life);
      b.sx = len / 128;
      b.sy = w / 20;
      b.rot = rot;
      b.tint = color;
      b.jig = 0.006;
      b.out = life * 0.5;
      b.exit = 'fade';
      return b;
    };
    stretch('foil', thick, tint);
    stretch('core', thick * 0.55, 0xffffff).life = life * 0.7;
  }

  /** Le ruban se défait : quelques lambeaux d'aluminium retombent. */
  private peel(x0: number, y0: number, x1: number, y1: number, floor: number, tint: number): void {
    const { c } = this;
    const n = c.few(4);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      scraps(c, 1, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, floor, { tints: [tint, 0xdfe6ee], speed: 90, size: 0.7, rest: 1.5, shapes: ['strip', 'scrapD'] });
    }
  }

  /** Éclair en papier : le même zigzag, posé trois fois de suite de travers. */
  lightning(x0: number, y0: number, x1: number, y1: number, thick = 1): void {
    const { c } = this;
    const len = Math.max(20, Math.hypot(x1 - x0, y1 - y0));
    const n = Math.max(1, Math.round(len / 150));
    const rot = Math.atan2(y1 - y0, x1 - x0);
    for (let pose = 0; pose < 3; pose++) {
      for (let i = 0; i < n; i++) {
        const b = c.bits.add('shot', c.sheets.piece[pick(['bolt0', 'bolt1', 'bolt2'] as const)], x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, 0.06);
        b.delay = pose * 0.055;
        b.rot = rot + wide(0.05);
        b.sx = len / n / 160;
        b.sy = (pose % 2 ? -1 : 1) * between(0.7, 1.15) * thick;
        b.exit = 'cut';
      }
    }
    crackle(c, 1 + c.few(2), x1, y1, 26);
  }

  /** Souffle de flammes : des langues de papier qui grandissent en s'éloignant. */
  breath(x0: number, y0: number, x1: number, y1: number, floor: number): void {
    const { c } = this;
    const n = 5 + c.few(9);
    const len = Math.abs(x1 - x0);
    const dir = x1 >= x0 ? 1 : -1;
    const aim = Math.atan2(y1 - y0, len);
    for (let i = 0; i < n; i++) {
      const life = between(0.2, 0.32);
      const b = c.bits.add('pop', c.sheets.piece[i % 2 ? 'tongueA' : 'tongueB'], x0, y0 + wide(4), life);
      const a = aim + wide(0.24);
      b.dir = dir;
      b.rot = a;
      b.delay = (i / n) * 0.17;
      b.vx = (Math.cos(a) * len * dir * 0.82) / life;
      b.vy = (Math.sin(a) * len * 0.82) / life;
      b.size = between(0.5, 0.75);
      b.grow = 3.4;
      b.jig = 0.12;
      b.out = life * 0.4;
    }
    for (let i = 0; i < c.few(3); i++) {
      const b = c.bits.add('air', c.sheets.piece.puffA, x0 + dir * len * between(0.5, 1), y1 - 10, between(0.4, 0.6));
      b.delay = 0.16;
      b.tint = 0x8a7f86;
      b.vy = -70;
      b.size = between(0.4, 0.7);
      b.grow = 1;
      b.out = b.life * 0.7;
    }
    sparkle(c, c.few(3), x1, floor - 20, 30, TINT.orange, { up: 80 });
  }

  /** Cri des âmes : des fantômes lancés en éventail. */
  private wail(x0: number, y0: number, x1: number, y1: number): void {
    const { c } = this;
    const n = 4 + c.few(4);
    const dir = x1 >= x0 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const life = between(0.26, 0.38);
      const a = Math.atan2(y1 - y0, Math.abs(x1 - x0)) + ((i / (n - 1)) * 2 - 1) * 0.42;
      const v = (Math.abs(x1 - x0) * between(0.8, 1.2)) / life;
      const b = c.bits.add('pop', c.sheets.sheet.projectiles[15]!, x0, y0, life);
      b.dir = dir;
      b.rot = a;
      b.vx = Math.cos(a) * v * dir;
      b.vy = Math.sin(a) * v;
      b.size = 0.6;
      b.grow = 1.5;
      b.delay = (i % 3) * 0.04;
      b.jig = 0.1;
      b.out = life * 0.5;
      b.exit = 'fade';
    }
    clap(c, c.sheets.piece.popSoul, x0, y0, 80, 0.16);
  }

  private pellets(x0: number, y0: number, x1: number, y1: number, dir: 1 | -1, floor: number): void {
    const { c } = this;
    const len = Math.abs(x1 - x0);
    for (let i = 0; i < 6; i++) {
      const a = Math.atan2(y1 - y0, len) + (i / 5 - 0.5) * 0.42;
      const b = c.bits.add('shot', c.sheets.piece.strip, x0, y0, 0.13);
      b.dir = dir;
      b.rot = a;
      b.sx = 1.3;
      b.tint = TINT.gold;
      b.vx = (Math.cos(a) * len * dir) / 0.13;
      b.vy = (Math.sin(a) * len) / 0.13;
      b.exit = 'cut';
    }
    this.shots.flash('shotgun', x0, y0, dir, 0, 1.2, floor);
  }

  /** Halo doré au pied d'un allié béni ou d'un ennemi puni. */
  light(x: number, floor: number, size: number): void {
    const { c } = this;
    const b = lay(c.bits.add('mark', c.sheets.sheet.fx_ground[5]!, x, floor, 0.5).fit(130 * size));
    b.pop = 0.1;
    b.out = 0.25;
    b.exit = 'fade';
    sparkle(c, 2 + c.few(4), x, floor - 40, 34 * size, TINT.gold, { up: 130, size: 0.6 });
  }

  /** Tir si rapide que la simulation n'en suit pas le vol : la garnison de l'avant-poste. */
  private dash(e: BeamEvent, x0: number, y0: number, x1: number, y1: number, dir: 1 | -1): void {
    const { c } = this;
    const life = clamp(Math.hypot(x1 - x0, y1 - y0) / 2600, 0.05, 0.12);
    const b = c.bits.add('shot', cellFor(c, e.fx), x0, y0, life);
    b.dir = dir;
    b.rot = Math.atan2(y1 - y0, Math.abs(x1 - x0));
    b.vx = (x1 - x0) / life;
    b.vy = (y1 - y0) / life;
    b.exit = 'cut';
    b.trail = TINT.cream;
    if (e.fx === 'musket') this.shots.flash(e.fx, x0, y0, dir, b.rot, 1, groundY(e.y));
    clap(c, star(c, 'plain'), x1, y1, 44, 0.14).delay = life;
  }
}
