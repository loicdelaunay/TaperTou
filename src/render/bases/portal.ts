import { Container, Sprite } from 'pixi.js';
import { GATE_OFFSET, LANE_DEPTH } from '../../sim/index';
import { groundY } from '../contracts';
import { oneOf, rand, type Bits } from './bits';
import { Beat, lerp, phase, pop, toward } from './motion';
import type { Stock } from './stock';

interface Puff {
  sprite: Sprite;
  x: number;
  y: number;
  drift: number;
  beat: number;
  size: number;
}

/** Vitesse de chaque anneau. Les lambeaux du bord ne bougent pas. */
const SPIN = [0, -0.16, 0.3, -0.55] as const;
const X = -30;
const Z = 252;

/**
 * Portail de la horde : le décor est crevé, et des anneaux de papier noir y tournent les uns dans les autres. Un tapis de
 * coton couvre le sol jusqu'à la porte ; les troupes en sortent à la lisière.
 */
export class Portal {
  readonly back = new Container({ label: 'portail' });
  readonly front = new Container({ label: 'brume' });
  private readonly rings: Sprite[];
  private readonly eyes: { sprite: Sprite; beat: number }[] = [];
  private readonly puffs: Puff[] = [];
  private time = rand(0, 60);
  private readonly pulse = new Beat();
  private surge = 0;
  private draw = 0;

  constructor(private readonly stock: Stock, private readonly bits: Bits) {
    const shadow = new Sprite(stock.prop('shadow'));
    shadow.position.set(X, 4);
    shadow.scale.set(2.6, 1.2);
    shadow.alpha = 0.4;
    this.back.addChild(shadow);
    this.rings = (['vortex0', 'vortex1', 'vortex2', 'vortex3'] as const).map((n) => {
      const s = new Sprite(stock.prop(n));
      s.position.set(X, -Z);
      this.back.addChild(s);
      return s;
    });
    for (const [x, z, k] of [[-34, 262, 1.5], [-96, 318, 0.9], [38, 322, 1], [-84, 196, 1.05], [44, 200, 0.85]] as const) {
      const sprite = new Sprite(stock.prop('eyes'));
      sprite.position.set(x, -z);
      sprite.scale.set(k);
      this.back.addChild(sprite);
      this.eyes.push({ sprite, beat: rand(0, 9) });
    }
    for (let i = 0; i < 22; i++) {
      const front = i % 3 !== 0;
      const sprite = new Sprite(stock.puffs[i % stock.puffs.length]!);
      sprite.tint = [0xd9ccf2, 0xb9a5e0, 0xe9e2f7][i % 3]!;
      const y = front ? rand(LANE_DEPTH * 0.2, LANE_DEPTH + 6) : rand(-6, 26);
      const p = { sprite, x: lerp(-230, GATE_OFFSET - 6, (i + rand(0, 0.8)) / 22), y, drift: rand(14, 34), beat: rand(0, 9), size: rand(1.15, 1.9) };
      this.puffs.push(p);
      (front ? this.front : this.back).addChild(sprite);
    }
  }

  /** Une vague arrive, ou une troupe sort. */
  stir(power: number): void {
    this.surge = Math.min(1, this.surge + power);
    if (power < 0.5) return;
    for (let i = 0; i < 24; i++) {
      const a = rand(0, Math.PI * 2);
      this.bits.add(oneOf(this.stock.confetti), {
        x: X + Math.cos(a) * 120, z: Z + Math.sin(a) * 120, vx: Math.cos(a) * rand(120, 420), vz: Math.sin(a) * rand(120, 380), gravity: 320, drag: 1.2, spin: rand(-7, 7), flip: rand(5, 13),
        life: rand(0.9, 1.7), size: rand(0.8, 1.5), tint: oneOf([0x7a3ff2, 0xc9a6ff, 0x2b1a3f]),
      });
    }
  }

  animate(dt: number): void {
    this.surge = toward(this.surge, 0, dt * 0.45);
    const pace = 1 + 5 * this.surge;
    this.time += dt;
    const pulse = this.pulse.step(dt, 1.3 + this.surge * 5);
    this.rings.forEach((r, i) => {
      r.rotation += SPIN[i]! * pace * dt;
      const beat = 1 + Math.sin(pulse - i * 0.9) * (0.018 + 0.03 * this.surge);
      r.scale.set(2 * (i ? beat : 1) * (1 + this.surge * 0.05 * i));
    });
    // Des bouts de papier sont aspirés en tournant.
    this.draw -= dt * pace;
    if (this.draw <= 0) {
      this.draw = 0.22;
      const a = rand(0, Math.PI * 2);
      const v = rand(150, 210);
      this.bits.add(oneOf(this.stock.confetti), {
        x: X + Math.cos(a) * 250, z: Z + Math.sin(a) * 250, vx: -Math.cos(a) * v + Math.sin(a) * v * 0.7, vz: -Math.sin(a) * v - Math.cos(a) * v * 0.7, spin: rand(-6, 6), flip: rand(4, 10),
        life: 1.15, size: rand(1, 1.7), grow: 0.25, tint: oneOf([0xf3ecdc, 0xc79b62, 0x8a4dff]),
      });
    }
    for (const e of this.eyes) {
      const t = (this.time + e.beat) % 6.5;
      // Un clignement, puis elles disparaissent un moment.
      const open = t < 3.6 ? pop(phase(t, 0, 0.25)) * (1 - Math.sin(Math.PI * phase(t, 1.7, 0.18))) : 0;
      e.sprite.scale.y = e.sprite.scale.x * Math.max(0, open);
      e.sprite.visible = open > 0.02;
    }
    for (const p of this.puffs) {
      p.x += p.drift * dt * (1 + this.surge);
      if (p.x > GATE_OFFSET + 10) p.x = -230;
      const edge = Math.min(1, (p.x + 230) / 90, (GATE_OFFSET + 12 - p.x) / 70);
      p.sprite.position.set(p.x, groundY(p.y) - 20 + Math.sin(this.time * 0.8 + p.beat) * 6);
      p.sprite.rotation = Math.sin(this.time * 0.3 + p.beat) * 0.2;
      p.sprite.scale.set(p.size * (0.8 + 0.2 * edge), p.size * 0.62);
      p.sprite.alpha = Math.max(0, edge) * 0.86;
    }
  }

  destroy(): void {
    this.back.destroy({ children: true });
    this.front.destroy({ children: true });
  }
}
