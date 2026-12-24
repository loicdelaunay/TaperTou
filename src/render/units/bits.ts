import { ink, type Layer } from './paper';
import type { PropName, Props } from './props';

/** Petit accessoire en l'air : poussière, attache qui saute, ressort, cendre. Repère de l'unité, y vers le haut. */
export interface Bit {
  prop: PropName;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  /** Taille gagnée par seconde (la poussière gonfle). */
  grow: number;
  age: number;
  life: number;
  gravity: number;
  drag: number;
  /** Balancement latéral, comme une feuille qui tombe. */
  sway: number;
  /** Tournoiement : la largeur passe par zéro. */
  flutter: number;
  /** Rebond sur le sol, 0..1 ; négatif : traverse le sol. */
  bounce: number;
  floor: number;
  rgb: number;
  alpha: number;
}

const BASE: Omit<Bit, 'prop'> = {
  x: 0, y: 0, vx: 0, vy: 0, rot: 0, vr: 0, size: 1, grow: 0, age: 0, life: 1, gravity: 900, drag: 0.4, sway: 0, flutter: 0, bounce: 0.35, floor: 0, rgb: 0xffffff, alpha: 1,
};

export class Bits {
  readonly list: Bit[] = [];

  add(prop: PropName, o: Partial<Omit<Bit, 'prop'>>): void {
    if (this.list.length < 40) this.list.push({ ...BASE, prop, ...o });
  }

  /** `slide` : déplacement de l'unité depuis la dernière image ; ce qui vole reste où il est dans le monde. */
  update(dt: number, slide = 0): void {
    const { list } = this;
    let kept = 0;
    for (const b of list) {
      b.age += dt;
      if (b.age >= b.life) continue;
      list[kept++] = b;
      b.vy -= b.gravity * dt;
      const k = Math.exp(-b.drag * dt);
      b.vx *= k;
      b.vy *= k;
      b.x += b.vx * dt - slide + (b.sway ? Math.sin(b.age * 7 + b.floor) * b.sway * dt : 0);
      b.y += b.vy * dt;
      b.rot += b.vr * dt;
      b.size += b.grow * dt;
      if (b.bounce >= 0 && b.y < b.floor && b.vy < 0) {
        b.y = b.floor;
        b.vy = b.vy < -60 ? -b.vy * b.bounce : 0;
        b.vx *= 0.55;
        b.vr *= 0.45;
        if (b.vy === 0) b.vr = b.flutter = b.sway = 0;
      }
    }
    list.length = kept;
  }

  draw(layer: Layer, props: Props): void {
    for (const b of this.list) {
      const p = props.at[b.prop];
      const left = (b.life - b.age) / b.life;
      // Le papier ne devient pas transparent : il rapetisse et disparaît.
      const s = b.size * Math.min(1, left * 5);
      const turn = b.flutter ? Math.cos(b.age * b.flutter) : 1;
      layer.quad(p, b.x, -b.y, p.hw * s * turn, p.hh * s, b.rot, ink(b.rgb, b.alpha), 0.86 + 0.14 * Math.abs(turn));
    }
  }
}
