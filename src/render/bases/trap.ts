import { Container, Sprite } from 'pixi.js';
import { GATE_OFFSET, TICK_RATE, TRAP_OFFSET, type PlayerState } from '../../sim/index';
import { groundY } from '../contracts';
import { oneOf, rand, type Bits } from './bits';
import { clamp01, phase, pop } from './motion';
import type { Print } from './prints';
import type { Stock } from './stock';

/** Un piège par niveau, étalés en profondeur. */
const SPOTS: readonly (readonly (readonly [dx: number, y: number])[])[] = [[], [[0, 66]], [[-34, 40], [30, 94]], [[-44, 30], [34, 62], [-26, 104]]];
const SIZE = 0.72;

/** Le piège posé au sol devant le mur : armé, il est debout ; après avoir servi, il reste aplati jusqu'au réarmement. */
export class Trap {
  readonly node = new Container({ label: 'piège' });
  private readonly items: { node: Container; body: Sprite; shadow: Sprite; clock: number }[] = [];
  private level = -1;
  private age = -1;
  private spent = false;
  private clock = 9;

  constructor(private readonly stock: Stock, private readonly prints: readonly Print[], private readonly bits: Bits) {
    this.node.x = GATE_OFFSET + TRAP_OFFSET;
  }

  sync(p: PlayerState, sprung: boolean, first: boolean): void {
    const { level, cd } = p.base.trap;
    if (level !== this.level || p.age !== this.age) this.lay(level, p.age, first);
    if (sprung) this.spring();
    else if (first && cd > 0) this.spent = true;
    // Il se redresse juste avant d'être prêt : quand il est debout, il mord.
    if (this.spent && cd < 0.4 * TICK_RATE) {
      this.spent = false;
      this.clock = 0;
    }
  }

  private lay(level: number, age: number, first: boolean): void {
    this.level = level;
    this.age = age;
    this.node.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.items.length = 0;
    const print = this.prints[age] ?? this.prints[0];
    if (!print) return;
    (SPOTS[Math.min(level, SPOTS.length - 1)] ?? []).forEach(([dx, y], i) => {
      const node = new Container();
      node.position.set(dx, groundY(y) + 14);
      const shadow = new Sprite(this.stock.prop('shadow'));
      shadow.alpha = 0.32;
      shadow.scale.set((print.w * SIZE) / 178, 0.62);
      shadow.y = -9;
      const body = new Sprite(print.body);
      body.anchor.set(print.ax / print.w, print.ay / print.h);
      node.addChild(shadow, body);
      this.node.addChild(node);
      this.items.push({ node, body, shadow, clock: first ? 9 : -i * 0.09 });
    });
  }

  private spring(): void {
    this.spent = true;
    this.clock = 0;
    for (const q of this.items) {
      for (let i = 0; i < 5; i++) {
        this.bits.add(oneOf(this.stock.scraps), {
          x: this.node.x + q.node.x + rand(-40, 40), z: rand(6, 24) - q.node.y, vx: rand(-190, 190), vz: rand(180, 460), gravity: 1000, drag: 0.6, spin: rand(-9, 9), flip: rand(5, 14),
          life: rand(0.7, 1.2), size: rand(0.5, 0.9), floor: -q.node.y,
        });
      }
    }
  }

  animate(dt: number): void {
    this.clock += dt;
    this.items.forEach((q, i) => {
      q.clock += dt;
      const up = pop(phase(q.clock, 0, 0.36), 2.2);
      let sx = up;
      let sy = up;
      if (this.spent) {
        // Il se referme d'un coup sec, saute, puis retombe à plat.
        const t = this.clock;
        const snap = Math.sin(Math.PI * phase(t, 0, 0.2));
        const flat = phase(t, 0.16, 0.16);
        sx *= 1 + 0.12 * snap + 0.08 * flat;
        sy *= 1 + 0.7 * snap - 0.55 * flat;
        q.body.y = -26 * snap;
        q.body.rotation = (i % 2 ? 1 : -1) * (0.16 * snap + 0.04 * flat);
      } else {
        const p = pop(phase(this.clock, i * 0.06, 0.34), 2.4);
        sy *= 0.45 + 0.55 * p;
        q.body.y = 0;
        q.body.rotation = 0;
      }
      const k = SIZE / (this.prints[this.age]?.sheet.k ?? 2);
      q.body.scale.set(k * sx, k * sy);
      q.body.tint = this.spent ? 0x9a8f98 : 0xffffff;
      q.shadow.alpha = 0.32 * clamp01(up);
    });
  }

  destroy(): void {
    this.node.destroy({ children: true });
  }
}
