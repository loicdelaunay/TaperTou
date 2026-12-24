import { Container, Sprite, type Texture } from 'pixi.js';
import { oneOf, rand, type Bits } from './bits';
import { phase, pop } from './motion';
import { chance } from './paper';
import type { PropName, Stock } from './stock';

interface Stick {
  sprite: Sprite;
  name: PropName;
  x: number;
  z: number;
  turn: number;
  at: number;
}

const POLES = [-284, -112, 60, 232] as const;
const FLOORS = [152, 304, 456] as const;

/** L'échafaudage qui grimpe sur la façade pendant une évolution, et qui vole en éclats quand le nouveau bâtiment se déplie. */
export class Scaffold {
  readonly node = new Container({ label: 'échafaudage' });
  private readonly sticks: Stick[] = [];
  private clock = 0;
  private time = 0;
  private up = false;
  private beat = 0;

  constructor(private readonly stock: Stock, private readonly bits: Bits, seed: number) {
    this.node.visible = false;
    const put = (name: PropName, x: number, z: number, turn: number, at: number, sx = 1, sy = 1): void => {
      const sprite = new Sprite(stock.prop(name));
      sprite.scale.set(sx, sy);
      this.node.addChild(sprite);
      this.sticks.push({ sprite, name, x, z, turn: turn + (chance(seed, this.sticks.length) - 0.5) * 0.035, at });
    };
    // Du bas vers le haut ; rien devant la porte, les troupes continuent de sortir.
    FLOORS.forEach((_, f) => {
      const mid = 76 + f * 152;
      POLES.forEach((x, i) => put('pole', x, mid, 0, f * 0.26 + i * 0.04));
      if (f !== 1) put('brace', -198, mid, 0.85, f * 0.26 + 0.12, 1, 1.12);
      if (f > 0) put('brace', 146, mid, f === 1 ? -0.85 : 0.85, f * 0.26 + 0.14, 1, 1.12);
      else put('ladder', -26, 82, 0.05, 0.18);
      if (f === 1) put('ladder', -204, mid + 6, -0.06, 0.4);
    });
    FLOORS.forEach((z, f) => {
      for (let i = 0; i < 3; i++) if (f < 2 || i !== 1) put('deck', (POLES[i]! + POLES[i + 1]!) / 2, z, 0, f * 0.26 + 0.2 + i * 0.05);
    });
    put('cord', -26, 432, 0, 0.8, 1.15);
    put('cord', 146, 128, 0, 0.7, 1.1);
  }

  show(instant: boolean): void {
    if (this.up) return;
    this.up = true;
    this.clock = instant ? 9 : 0;
    this.node.visible = true;
  }

  get standing(): boolean {
    return this.up;
  }

  /** burst : les planches s'envolent ; sinon il disparaît simplement. */
  hide(burst: boolean): void {
    if (!this.up) return;
    this.up = false;
    this.node.visible = false;
    if (!burst) return;
    for (const s of this.sticks) {
      if (s.name === 'cord') continue;
      this.bits.add(s.sprite.texture as Texture, {
        x: s.x, z: s.z, vx: (s.x + 26) * rand(0.9, 1.7) + rand(-60, 60), vz: rand(120, 420) + s.z * 0.35, gravity: 1150, drag: 0.35, spin: rand(-5, 5), life: rand(0.9, 1.35), turn: s.turn, floor: -6,
      });
    }
  }

  /** hurry : 0 au début de la transition, 1 juste avant le changement. Les coups de marteau s'accélèrent. */
  animate(dt: number, hurry: number): void {
    if (!this.up) return;
    this.clock += dt;
    this.time += dt;
    const jolt = 0.012 + 0.05 * hurry * hurry;
    this.sticks.forEach((s, i) => {
      const p = pop(phase(this.clock, s.at, 0.24), 2.2);
      s.sprite.visible = p > 0;
      s.sprite.position.set(s.x + Math.sin(this.time * 31 + i * 2.3) * jolt * 34, -s.z + (1 - p) * 60 + Math.sin(this.time * 37 + i) * jolt * 22);
      s.sprite.rotation = s.turn + (1 - p) * 0.5 + Math.sin(this.time * 26 + i * 1.7) * jolt;
      s.sprite.alpha = Math.min(1, p * 2);
    });
    this.beat -= dt;
    if (this.beat > 0) return;
    // Roulement : de la poussière à chaque coup, de plus en plus vite.
    this.beat = 0.3 - 0.2 * hurry;
    const s = oneOf(this.sticks);
    this.bits.add(oneOf(this.stock.puffs), {
      x: s.x + rand(-30, 30), z: s.z + rand(-20, 20), vz: 26, life: 0.55, size: 0.22 + 0.2 * hurry, grow: 1.8, alpha: 0.85, spin: rand(-1, 1),
    });
    this.bits.add(oneOf(this.stock.puffs), {
      x: rand(-330, 270), z: rand(-6, 8), vx: rand(-40, 40), vz: rand(14, 40), drag: 1.2, life: rand(0.6, 0.9), size: 0.3 + 0.34 * hurry, grow: 1.9, alpha: 0.8, spin: rand(-0.8, 0.8),
    });
  }
}
