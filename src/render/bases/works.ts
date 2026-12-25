import { Container, Sprite, type Texture } from 'pixi.js';
import { groundY } from '../contracts';
import { oneOf, rand, type Bits } from './bits';
import { clamp01, easeOut, phase, pop, ring, smooth, toward } from './motion';
import { chance } from './paper';
import type { Stock } from './stock';

/** Assises d'un pan de mur. La première est posée d'emblée : elle barre déjà le passage. */
export const COURSES = 3;
/** Secondes que met une pièce à descendre des cintres ; le maillet la cale à l'arrivée. Le bruitage suit (HAMMER_LAG, dans audio/director.ts). */
export const DROP = 0.4;
/** Hauteur d'où descend une pièce, et longueur des fils qui la portent, en px-monde. */
const HIGH = 430;
const ROPE = 560;
/** Solidité d'un mur au premier coup de pioche (voir upgradeWall, dans la simulation). */
const FIRST = 0.1;

/** Pièces posées au-dessus de la première assise, d'après les PV : un mur en travaux est exactement aussi haut qu'il est solide. */
export const piecesLaid = (ratio: number, panels: number): number =>
  Math.floor(clamp01((ratio - FIRST) / (1 - FIRST)) * panels * (COURSES - 1) + 1e-6);

/** Un pan à monter : où accrocher ses pièces (origine au pied), sa place dans le repère de la base, sa profondeur, son éclairage. */
export interface Plot {
  leaf: Container;
  x: number;
  y: number;
  tint: number;
}

interface Slab {
  readonly sprite: Sprite;
  readonly tape: Sprite;
  /** Hauteur de son pied, en px-monde. */
  readonly rest: number;
  /** En place ou en route, et secondes depuis son départ ; négatif : attend son tour. */
  shown: boolean;
  t: number;
}

interface Stand {
  readonly plot: Plot;
  readonly node: Container;
  readonly threads: readonly Sprite[];
  readonly slabs: readonly Slab[];
}

/**
 * Le chantier d'un mur. Des plaques de carton descendent des cintres une par une ; un maillet les cale, un bout de scotch les
 * tient. Quand l'ennemi est au pied du mur, plus rien ne bouge et le maillet reste par terre.
 */
export class Works {
  private readonly stands: Stand[];
  private readonly hammer: Sprite | null;
  /** Hauteur d'une pièce. */
  private readonly tall: number;
  /** Pièces en place ou en route au-dessus de la première assise. */
  private sent: number;
  /** Secondes depuis le début du dernier coup de maillet, pan où il tombe et hauteur visée. */
  private beat = 9;
  private at = 0;
  private aim: number;
  private busy = true;
  /** 1 : maillet en main ; 0 : posé par terre. */
  private grip = 1;

  /** plots : du fond vers l'avant. laid : pièces déjà posées. instant : chantier pris en route, rien ne s'anime. */
  constructor(
    private readonly stock: Stock, private readonly bits: Bits, slabs: readonly Texture[], size: { w: number; h: number; pad: number },
    plots: readonly Plot[], laid: number, instant: boolean,
  ) {
    this.tall = this.aim = size.h / COURSES;
    this.sent = laid;
    this.stands = plots.map((plot, i) => {
      const node = new Container({ label: 'chantier' });
      const put = (texture: Texture): Sprite => node.addChild(new Sprite(texture));
      const threads = [put(stock.prop('thread')), put(stock.prop('thread'))];
      for (const t of threads) t.scale.y = ROPE / 100;
      const list = slabs.map((texture, c): Slab => {
        const sprite = put(texture);
        sprite.anchor.set(0.5, 1 - size.pad / (this.tall + size.pad * 2));
        sprite.tint = plot.tint;
        const shown = c === 0 || (c - 1) * plots.length + i < laid;
        // Ce qui est déjà là se déplie vite, pan après pan.
        return { sprite, tape: put(stock.prop('tape')), rest: c * this.tall, shown, t: shown && !instant ? DROP * 0.6 - (i + c) * 0.08 : 9 };
      });
      list.forEach(({ tape, rest }, c) => {
        tape.position.set((chance(i, c) - 0.5) * size.w * 0.5, -rest);
        tape.rotation = Math.PI / 2 + (chance(i + 5, c) - 0.5) * 0.9;
        tape.tint = plot.tint;
      });
      plot.leaf.addChild(node);
      return { plot, node, threads, slabs: list };
    });
    this.hammer = stock.hammer ? new Sprite(stock.hammer) : null;
    // Le bout du manche est en bas à gauche du dessin : il tourne autour du poignet.
    this.hammer?.anchor.set(0.16, 0.9);
    if (!instant) this.next(laid);
    this.pose(0);
  }

  private piece(k: number): Slab {
    const n = this.stands.length;
    return this.stands[k % n]!.slabs[1 + Math.floor(k / n)]!;
  }

  /** Un coup de maillet : sur une nouvelle pièce s'il en faut une, sinon sur la dernière, pour la forme. */
  private next(laid: number): void {
    this.beat = 0;
    if (this.sent > laid || this.sent >= this.stands.length * (COURSES - 1)) return;
    const q = this.piece(this.sent);
    q.shown = true;
    q.t = 0;
    this.at = this.sent++ % this.stands.length;
    this.aim = q.rest + this.tall;
  }

  /** Après chaque tick. laid : pièces que valent les PV ; beat : un coup de maillet commence ; busy : les travaux avancent. */
  sync(laid: number, beat: boolean, busy: boolean): void {
    this.busy = busy;
    // Le mur encaisse pendant les travaux : les dernières pièces posées sautent.
    while (this.sent > laid + 1) {
      const q = this.piece(--this.sent);
      q.shown = false;
      this.crumbs(this.stands[this.sent % this.stands.length]!, q.rest + this.tall * 0.5, 5);
    }
    if (beat) this.next(laid);
  }

  private crumbs({ plot }: Stand, z: number, n: number): void {
    const floor = -groundY(plot.y);
    for (let i = 0; i < n; i++) {
      this.bits.add(oneOf(this.stock.scraps), {
        x: plot.x + rand(-34, 34), z: z + floor, vx: rand(-150, 90), vz: rand(60, 260), gravity: 900, drag: 0.7, spin: rand(-7, 7), flip: rand(4, 12), life: rand(0.7, 1.2),
        size: rand(0.4, 0.75), floor,
      });
    }
  }

  private puff({ plot }: Stand, z: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      this.bits.add(oneOf(this.stock.puffs), {
        x: plot.x + side * rand(16, 46), z: z - groundY(plot.y), vx: side * rand(40, 110), vz: rand(6, 40), drag: 2.6, life: rand(0.4, 0.65), size: rand(0.2, 0.34), grow: 1.9, spin: rand(-1, 1),
        alpha: 0.9,
      });
    }
  }

  animate(dt: number): void {
    const before = this.beat;
    this.beat += dt;
    this.grip = toward(this.grip, this.busy ? 1 : 0, dt * (this.busy ? 5 : 3));
    for (const s of this.stands) for (const q of s.slabs) {
      const was = q.t;
      q.t += dt;
      if (!q.shown || was >= DROP || q.t < DROP) continue;
      this.puff(s, q.rest + 4, 3);
      if (q.rest) this.crumbs(s, q.rest, 2);
    }
    if (before < DROP && this.beat >= DROP) this.puff(this.stands[this.at]!, this.aim, 1);
    this.pose(dt);
  }

  private pose(dt: number): void {
    for (const s of this.stands) {
      let hung: Slab | null = null;
      for (const q of s.slabs) {
        const fall = 1 - phase(q.t, 0, DROP) ** 2;
        // Elle s'écrase un peu sur celle du dessous, puis se cale.
        const jolt = ring(q.t - DROP, 24, 9);
        q.sprite.visible = q.shown && q.t > 0;
        q.sprite.scale.set(1 + 0.05 * jolt, 1 - 0.13 * jolt);
        q.sprite.position.set(Math.sin(q.t * 11) * 9 * fall, -q.rest - HIGH * (q.rest ? 1 : 0.3) * fall);
        q.sprite.rotation = Math.sin(q.t * 9 + q.rest) * 0.12 * fall;
        q.sprite.alpha = clamp01(q.t * 12);
        const stuck = pop(phase(q.t, DROP + 0.12, 0.16), 2.6);
        q.tape.visible = q.shown && q.rest > 0 && stuck > 0;
        q.tape.scale.x = stuck;
        if (q.shown && q.rest && q.t > 0 && q.t < DROP + 0.18) hung = q;
      }
      // Deux fils portent la pièce qui descend, puis remontent d'un coup.
      s.threads.forEach((t, k) => {
        t.visible = hung !== null;
        if (hung) t.position.set(hung.sprite.x + (k ? 26 : -26), hung.sprite.y - this.tall + 5 - HIGH * easeOut(phase(hung.t, DROP, 0.18)));
      });
    }
    if (this.hammer) this.swing(this.hammer, dt);
  }

  /** Il s'arme pendant que la pièce descend, tombe avec elle, puis attend la suivante. */
  private swing(hammer: Sprite, dt: number): void {
    const { node } = this.stands[this.at]!;
    if (hammer.parent !== node) node.addChild(hammer);
    const t = this.beat;
    const strike = phase(t, DROP - 0.07, 0.07);
    const lift = 1.5 * easeOut(phase(t, 0.04, DROP - 0.13)) * (1 - strike) + 0.34 * easeOut(phase(t, DROP + 0.04, 0.24)) * strike;
    const held = smooth(this.grip);
    const ease = dt > 0 ? 1 - Math.exp(-22 * dt) : 1;
    // Posé, il est couché au pied du mur, côté base.
    const turn = (0.42 - lift) * held + 0.94 * (1 - held);
    hammer.x += (-66 - 34 * (1 - held) - hammer.x) * ease;
    hammer.y += (2 * (1 - held) - (this.aim - 14) * held - hammer.y) * ease;
    hammer.rotation = strike > 0 && strike < 1 ? turn : hammer.rotation + (turn - hammer.rotation) * ease;
  }

  /** Mur fini : confettis aux couleurs du joueur et reflets, en mesure avec les deux derniers coups de maillet (« wall.up »). */
  finish(color: number): void {
    for (const s of this.stands) {
      const { x, y } = s.plot;
      this.puff(s, 6, 2);
      for (let i = 0; i < 4; i++) {
        this.bits.add(oneOf(this.stock.confetti), {
          x: x + rand(-26, 26), z: this.tall * COURSES - groundY(y), vx: rand(-170, 170), vz: rand(190, 430), gravity: 620, drag: 1.2, spin: rand(-8, 8), flip: rand(6, 15), life: rand(0.9, 1.5),
          size: rand(0.9, 1.6), tint: oneOf([color, color, 0xffcf33, 0xfbfaf4]), floor: -groundY(y), delay: rand(0.34, 0.46),
        });
      }
      this.bits.add(this.stock.prop('glint'), {
        x: x + rand(-30, 30), z: this.tall * rand(1.4, COURSES) - groundY(y), vz: 26, life: 0.55, size: rand(0.8, 1.2), spin: rand(-3, 3), delay: rand(0.4, 0.6),
      });
    }
  }

  destroy(): void {
    this.hammer?.destroy();
    for (const s of this.stands) s.node.destroy({ children: true });
  }
}
