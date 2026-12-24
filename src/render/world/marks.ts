import { LANE_DEPTH } from '../../sim/constants';
import { groundY, type Pick } from '../contracts';
import type { Actor } from './actors';
import { QuadBatch, rgb, tint } from './quads';
import type { TagAtlas } from './tag-atlas';

const GOLD = 0xffcf33;
const PAPER = 0xfbfaf4;

/** Où poser le cercle d'un élément désigné : point du monde affiché, et rayon. */
export interface Spot {
  x: number;
  y: number;
  r: number;
}

const idOf = (p: NonNullable<Pick>): number => (p.k === 'unit' ? p.id : p.k === 'outpost' ? p.index : p.k === 'base' ? p.player : p.player * 10 + p.socket);
export const samePick = (a: Pick, b: Pick): boolean => a === b || (a !== null && b !== null && a.k === b.k && idOf(a) === idOf(b));

/** Cercles de papier au sol, sous les troupes : ce qu'on désigne, et ce que toucherait le pouvoir visé. En px-monde. */
export class Marks {
  readonly batch: QuadBatch;
  private time = 0;
  /** Le cercle arrive un peu grand, puis se serre autour des pieds. */
  private grip = 0;
  private last: Pick = null;

  constructor(private readonly atlas: TagAtlas) {
    this.batch = new QuadBatch(atlas.texture, 260);
  }

  update(dt: number, still: boolean, actors: readonly Actor[], aim: { x: number; radius: number; color: string } | null, team: number, focus: Pick, spot: Spot | null): void {
    if (!still) this.time += dt;
    if (!samePick(focus, this.last)) this.grip = 0;
    this.last = focus;
    this.grip = Math.min(1, this.grip + dt / 0.16);
    this.batch.begin();
    if (aim) {
      const foe = tint(rgb(aim.color), 1);
      const friend = tint(PAPER, 0.75);
      for (const a of actors) {
        if (!a.onScreen || a.dying) continue;
        const dx = a.sx - aim.x;
        const dy = a.sy - LANE_DEPTH / 2;
        const reach = aim.radius + a.def.radius;
        if (dx * dx + dy * dy <= reach * reach) this.ring(a.sx + a.push, groundY(a.sy), a.def.radius * a.size * 1.35, a.team === team ? friend : foe);
      }
    }
    if (spot) {
      const pulse = 1 + 0.05 * Math.sin(this.time * 5) + 0.35 * (1 - this.grip) ** 2;
      this.ring(spot.x, spot.y, spot.r * pulse, tint(GOLD, this.grip));
    }
    this.batch.end();
  }

  private ring(x: number, y: number, r: number, color: number): void {
    // Dans l'atlas, l'image du cercle fait 1,22 fois son rayon en largeur et 0,45 fois en hauteur.
    this.batch.frame(x, y);
    this.batch.quad(-1.22 * r, -0.45 * r, 1.22 * r, 0.45 * r, this.atlas.ring, color);
  }

  destroy(): void {
    this.batch.destroy();
  }
}
