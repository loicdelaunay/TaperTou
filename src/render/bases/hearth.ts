import { Container, Sprite, type Texture } from 'pixi.js';
import { oneOf, rand, type Bits } from './bits';
import type { Site } from './data';
import type { House, Placed } from './house';
import { clamp01, toward } from './motion';
import type { Stock } from './stock';

interface Flame {
  sprite: Sprite;
  x: number;
  z: number;
  high: number;
  beat: number;
  /** 0 éteinte, 1 pleine. */
  size: number;
  want: number;
}

/** Images par seconde des flammes : une animation de papier se fait image par image. */
const FLIP = 9;
/** Hauteur d'une flamme de la planche. */
const TALL = 60;

/** Ce qui brûle, fume et clignote sur un bâtiment : torches, cheminées, voyants, incendie. */
export class Hearth {
  readonly node = new Container({ label: 'foyers' });
  private readonly flames: Flame[] = [];
  private readonly blazes: Flame[] = [];
  private readonly beacons: { sprite: Sprite; x: number; z: number; beat: number }[] = [];
  private readonly chimneys: { x: number; z: number; size: number; wait: number }[];
  private readonly frames: readonly Texture[];
  private readonly at: Placed = { x: 0, y: 0, turn: 0 };
  private time = rand(0, 9);
  private readonly smokeTint: number;

  constructor(private readonly stock: Stock, private readonly bits: Bits, site: Pick<Site, 'fires' | 'smoke' | 'beacons' | 'eerie'>, private readonly thrift: number) {
    this.frames = site.eerie && site.fires ? stock.ghosts : stock.flames;
    this.smokeTint = site.eerie ? 0xc9e8b8 : 0xffffff;
    for (const [x, z, high] of site.fires ?? []) this.flames.push(this.light(this.frames, x, z, high, 1));
    for (const [x, z] of site.beacons ?? []) {
      const sprite = new Sprite(stock.prop('halo'));
      sprite.tint = 0xff3a24;
      sprite.blendMode = 'add';
      this.node.addChild(sprite);
      this.beacons.push({ sprite, x, z, beat: this.beacons.length * 0.5 });
    }
    this.chimneys = (site.smoke ?? []).map(([x, z, size]) => ({ x, z, size, wait: rand(0, 1.2) }));
  }

  private light(frames: readonly Texture[], x: number, z: number, high: number, size: number): Flame {
    const sprite = new Sprite(oneOf(frames));
    this.node.addChild(sprite);
    return { sprite, x, z, high, beat: rand(0, 8), size, want: 1 };
  }

  /** Incendie : une flamme par point. Les flammes en trop s'éteignent. */
  setBlaze(points: readonly { x: number; z: number }[]): void {
    points.forEach((p, i) => {
      const f = this.blazes[i];
      if (f) {
        f.want = 1;
        return;
      }
      this.blazes.push(this.light(this.stock.flames, p.x, p.z - 16, rand(56, 88), 0));
    });
    for (let i = points.length; i < this.blazes.length; i++) this.blazes[i]!.want = 0;
  }

  get burning(): number {
    return this.blazes.reduce((n, f) => n + f.size, 0);
  }

  /** work : activité 0..1 (production), qui presse les cheminées. */
  animate(dt: number, house: House, work: number): void {
    this.time += dt;
    this.show(this.flames, this.frames, dt, house);
    this.show(this.blazes, this.stock.flames, dt, house);
    for (const b of this.beacons) {
      house.place(b.x, b.z, this.at);
      b.sprite.position.set(this.at.x, this.at.y);
      const t = (this.time * 0.8 + b.beat) % 1;
      b.sprite.alpha = t < 0.16 ? 1 : Math.max(0, 1 - (t - 0.16) * 5);
      b.sprite.scale.set(0.34 + 0.12 * b.sprite.alpha);
      b.sprite.visible = b.sprite.alpha > 0.02 && house.upright(b.x) > 0.9;
    }
    for (const c of this.chimneys) {
      c.wait -= dt * (0.75 + 1.1 * work) * this.thrift;
      if (c.wait > 0 || house.upright(c.x) < 0.8) continue;
      c.wait = rand(0.7, 1.2);
      house.place(c.x, c.z, this.at);
      this.bits.add(oneOf(this.stock.puffs), {
        x: this.at.x + rand(-4, 4), z: -this.at.y, vx: rand(6, 26), vz: rand(42, 66) * (0.8 + 0.4 * work), drag: 0.32, life: rand(2.1, 3), size: 0.3 * c.size, grow: 2.7, alpha: 0.82,
        spin: rand(-0.5, 0.5), turn: rand(-3, 3), tint: this.smokeTint,
      });
    }
    if (this.burning > 0.5 && Math.random() < dt * 2.2 * this.burning * this.thrift) {
      const f = oneOf(this.blazes);
      house.place(f.x, f.z + f.high * 0.8, this.at);
      this.bits.add(oneOf(this.stock.puffs), {
        x: this.at.x, z: -this.at.y, vx: rand(-8, 26), vz: rand(60, 100), drag: 0.25, life: rand(1.6, 2.4), size: 0.42, grow: 2.6, alpha: 0.8, spin: rand(-0.7, 0.7), tint: 0x6b6270,
      });
    }
  }

  private show(list: readonly Flame[], frames: readonly Texture[], dt: number, house: House): void {
    for (const f of list) {
      f.size = toward(f.size, f.want, dt * 1.8);
      const up = house.upright(f.x);
      const s = f.size * clamp01(up * 6 - 5);
      f.sprite.visible = s > 0.02;
      if (!f.sprite.visible) continue;
      const step = Math.floor(this.time * FLIP + f.beat);
      f.sprite.texture = frames[step % frames.length]!;
      house.place(f.x, f.z, this.at);
      f.sprite.position.set(this.at.x, this.at.y);
      const k = (f.high / TALL) * s;
      f.sprite.scale.set((step % 5 < 2 ? -k : k) * (0.92 + 0.1 * Math.sin(this.time * 7 + f.beat)), k * (0.94 + 0.1 * Math.sin(this.time * 9.3 + f.beat)));
      f.sprite.rotation = this.at.turn * 0.5;
    }
  }
}
