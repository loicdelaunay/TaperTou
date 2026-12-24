import { Container, Sprite, type Texture } from 'pixi.js';
import { clamp01 } from './motion';

/**
 * Ce qui vole autour d'une base : bouts de carton, confettis, poussière, fumée, pièces. Une réserve fixe de sprites, tous
 * tirés de la texture d'accessoires. Repère de la base, z vers le haut.
 */
export interface Throw {
  x: number;
  z: number;
  vx?: number;
  vz?: number;
  gravity?: number;
  /** Frottement de l'air, par seconde. */
  drag?: number;
  spin?: number;
  /** Vitesse de culbute : la feuille montre sa tranche à chaque demi-tour. */
  flip?: number;
  life: number;
  size?: number;
  /** Taille en fin de vie, en proportion de la taille de départ. */
  grow?: number;
  alpha?: number;
  tint?: number;
  turn?: number;
  /** Hauteur du sol ; absente, la pièce traverse. */
  floor?: number;
  delay?: number;
}

interface Bit extends Required<Omit<Throw, 'floor'>> {
  sprite: Sprite;
  floor: number;
  age: number;
  phase: number;
  live: boolean;
}

export class Bits {
  readonly node = new Container();
  private readonly pool: Bit[] = [];
  private count = 0;

  constructor(private readonly cap: number) {}

  add(texture: Texture, o: Throw): void {
    let b = this.pool.find((p) => !p.live);
    if (!b) {
      if (this.pool.length >= this.cap) return;
      const sprite = new Sprite(texture);
      this.node.addChild(sprite);
      b = { sprite } as Bit;
      this.pool.push(b);
    }
    b.sprite.texture = texture;
    b.sprite.tint = o.tint ?? 0xffffff;
    b.sprite.visible = false;
    Object.assign(b, {
      vx: 0, vz: 0, gravity: 0, drag: 0, spin: 0, flip: 0, size: 1, grow: 1, alpha: 1, tint: 0xffffff, turn: 0, delay: 0, ...o,
      floor: o.floor ?? -1e9, age: 0, phase: Math.random() * 6, live: true,
    });
    this.count++;
  }

  /**
   * Ces images vont être détruites : les morceaux qui les portent finissent leur vol en carton ordinaire. Dessiner une image
   * détruite arrête tout l'affichage, et une base change souvent d'âge pendant qu'on la frappe.
   */
  swap(gone: readonly Texture[], scrap: Texture, size: number): void {
    for (const b of this.pool) {
      if (!gone.includes(b.sprite.texture)) continue;
      b.sprite.texture = scrap;
      b.size = size;
    }
  }

  update(dt: number): void {
    if (!this.count) return;
    for (const b of this.pool) {
      if (!b.live) continue;
      if (b.delay > 0) {
        b.delay -= dt;
        continue;
      }
      b.age += dt;
      const t = b.age / b.life;
      if (t >= 1) {
        b.live = b.sprite.visible = false;
        this.count--;
        continue;
      }
      const slow = Math.exp(-b.drag * dt);
      b.vx *= slow;
      b.vz = b.vz * slow - b.gravity * dt;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      if (b.z < b.floor && b.vz < 0) {
        b.z = b.floor;
        // Un rebond mou, puis le papier s'arrête à plat.
        b.vz = b.vz < -140 ? -b.vz * 0.32 : 0;
        b.vx *= 0.5;
        b.spin *= 0.35;
        if (b.vz === 0) b.flip = b.gravity = 0;
      }
      b.turn += b.spin * dt;
      b.phase += b.flip * dt;
      const s = b.size * (1 + (b.grow - 1) * (1 - (1 - t) * (1 - t)));
      const { sprite } = b;
      sprite.visible = true;
      sprite.position.set(b.x, -b.z);
      sprite.rotation = b.turn;
      sprite.scale.set(s, b.flip === 0 ? s : s * (0.25 + 0.75 * Math.abs(Math.cos(b.phase))));
      sprite.alpha = b.alpha * Math.min(1, clamp01(b.age * 14), (1 - t) * 3.2);
    }
  }

  clear(): void {
    for (const b of this.pool) b.live = b.sprite.visible = false;
    this.count = 0;
  }
}

/** Hasard d'affichage : deux joueurs n'ont pas besoin de voir voler les mêmes confettis. */
export const rand = (a: number, b: number): number => a + Math.random() * (b - a);
export const oneOf = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
