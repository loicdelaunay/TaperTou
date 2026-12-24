import { Container, Sprite } from 'pixi.js';
import { rand, type Bits } from './bits';
import { clamp01, phase, pop, smooth } from './motion';
import type { PropName, Stock } from './stock';

/** Secondes d'un aller-retour du wagonnet. */
const TRIP = 7;

/**
 * La mine, à l'arrière du bâtiment. Elle raconte le niveau : entrée condamnée, wagonnet, tas d'or qui monte, chevalement et
 * sa roue, coffre, reflets.
 */
export class Mine {
  readonly node = new Container({ label: 'mine' });
  private readonly parts: Partial<Record<PropName | 'cart' | 'chest', Sprite>> = {};
  private readonly glints: Sprite[] = [];
  private readonly rolling = new Container();
  private level = -1;
  private clock = 9;
  private time = rand(0, TRIP);
  private size = 1;

  constructor(private readonly stock: Stock, private readonly bits: Bits, x: number, y: number) {
    this.node.position.set(x, y);
    const put = (name: PropName, px: number, py: number, scale = 1): Sprite => {
      const s = new Sprite(stock.prop(name));
      s.position.set(px, py);
      s.scale.set(scale);
      this.node.addChild(s);
      this.parts[name] = s;
      return s;
    };
    put('shadow', 0, 1, 1).alpha = 0.32;
    put('gantry', -34, -34, 0.86);
    put('wheel', -34, -158, 0.94);
    put('mound', 0, 0);
    put('boards', 0, -30);
    put('lamp', 40, -58, 0.8);
    put('rails', 58, 7);
    const cart = new Sprite(stock.cart ?? stock.prop('heap0'));
    this.rolling.addChild(cart);
    this.rolling.position.y = 3;
    this.parts.cart = cart;
    this.node.addChild(this.rolling);
    put('heap0', -58, 9);
    put('heap1', -60, 10);
    put('heap2', -58, 12);
    if (stock.chest) {
      const chest = new Sprite(stock.chest);
      chest.position.set(-8, 13);
      this.node.addChild(chest);
      this.parts.chest = chest;
    }
    for (let i = 0; i < 3; i++) {
      const g = new Sprite(stock.prop('glint'));
      g.position.set([-72, -36, 6][i]!, [-24, -40, -22][i]!);
      this.node.addChild(g);
      this.glints.push(g);
    }
  }

  set(level: number, instant: boolean): void {
    if (level === this.level) return;
    const grew = this.level >= 0 && level > this.level;
    this.level = level;
    const on = (name: keyof Mine['parts'], v: boolean): void => {
      const s = this.parts[name];
      if (s) s.visible = v;
    };
    on('boards', level === 0);
    on('lamp', level >= 1);
    on('rails', level >= 1);
    on('cart', level >= 1);
    on('heap0', level >= 2 && level < 4);
    on('heap1', level >= 4 && level < 8);
    on('heap2', level >= 8);
    on('gantry', level >= 6);
    on('wheel', level >= 6);
    on('chest', level >= 10);
    this.size = 0.74 + 0.026 * Math.min(12, level);
    if (instant || !grew) return;
    this.clock = 0;
    for (let i = 0; i < 9; i++) {
      this.bits.add(this.stock.prop('coin'), {
        x: this.node.x + rand(-40, 40), z: rand(20, 70) - this.node.y, vx: rand(-90, 90), vz: rand(170, 380), gravity: 820, spin: rand(-5, 5), flip: rand(8, 16),
        life: rand(0.8, 1.3), size: rand(0.7, 1.05), floor: -this.node.y - 6,
      });
    }
  }

  animate(dt: number): void {
    if (this.level < 0) return;
    this.clock += dt;
    this.time += dt;
    const p = pop(phase(this.clock, 0, 0.5), 2.6);
    this.node.scale.set(this.size * (0.9 + 0.1 * p), this.size * (0.72 + 0.28 * p));
    if (this.parts.wheel?.visible) this.parts.wheel.rotation = -this.time * 0.9;
    // Le wagonnet sort plein, s'arrête un instant, puis rentre se servir.
    const t = (this.time % TRIP) / TRIP;
    const out = smooth(clamp01(t / 0.24)) - smooth(clamp01((t - 0.74) / 0.22));
    this.rolling.x = -4 + 88 * out;
    this.rolling.y = 3 + Math.abs(Math.sin(this.rolling.x * 0.42)) * -1.1;
    this.rolling.scale.set(0.62 + 0.24 * Math.min(1, out * 2.4));
    this.rolling.alpha = clamp01(out * 6);
    this.glints.forEach((g, i) => {
      const on = this.level >= 6 + i * 2;
      g.visible = on;
      if (!on) return;
      const s = Math.max(0, Math.sin(this.time * 1.9 + i * 2.3)) ** 6;
      g.scale.set(s);
      g.rotation = this.time * 0.8 + i;
    });
  }
}
