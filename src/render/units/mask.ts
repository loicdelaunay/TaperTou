import { clamp } from './random';
import type { Figure } from './sheets';

/** Un point de masque pour tant de pixels de planche. */
const CELL = 12;

/**
 * Pochoir d'une planche : une vignette qui dit où il y a du papier et où il n'y en a pas. Sert à ne découper que des morceaux
 * qui se voient, à épingler les étoiles sur le corps et à faire partir le feu du bord de la silhouette.
 */
export class Mask {
  static readonly FULL = new Mask(1, 1, new Uint8Array([255]));

  constructor(private readonly w: number, private readonly h: number, private readonly data: Uint8Array) {}

  static of(image: CanvasImageSource, w: number, h: number): Mask {
    const mw = Math.max(1, Math.round(w / CELL));
    const mh = Math.max(1, Math.round(h / CELL));
    const canvas = document.createElement('canvas');
    canvas.width = mw;
    canvas.height = mh;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return Mask.FULL;
    g.imageSmoothingQuality = 'medium';
    g.drawImage(image, 0, 0, mw, mh);
    const rgba = g.getImageData(0, 0, mw, mh).data;
    const data = new Uint8Array(mw * mh);
    for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3]!;
    return new Mask(mw, mh, data);
  }

  /** Présence de papier au point (s, t) d'une pose, 0..1. En dehors du cadre : rien. */
  at(f: Figure, s: number, t: number): number {
    if (s < 0 || s > 1 || t < 0 || t > 1) return 0;
    const x = clamp(Math.floor((f.uv.u + s * f.uv.du) * this.w), 0, this.w - 1);
    const y = clamp(Math.floor((f.uv.v + t * f.uv.dv) * this.h), 0, this.h - 1);
    return this.data[y * this.w + x]! / 255;
  }

  /** Remplissage autour d'un point, dans un carré de rayon `r` px-monde : proche de 1 au cœur du corps, bas près du bord. */
  around(f: Figure, s: number, t: number, r: number): number {
    const ds = r / Math.max(1, f.x1 - f.x0);
    const dt = r / Math.max(1, f.y1 - f.y0);
    let sum = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) sum += this.at(f, s + (i / 2) * ds, t + (j / 2) * dt);
    return sum / 25;
  }

  /** Le point le plus charnu près de l'endroit voulu (px-monde depuis l'ancre, y vers le haut). */
  flesh(f: Figure, x: number, y: number, r: number): [s: number, t: number] {
    const w = f.x1 - f.x0;
    const h = f.y1 - f.y0;
    let best: [number, number] = [(x - f.x0) / w, (f.y1 - y) / h];
    let top = -1e9;
    for (let i = -3; i <= 3; i++) {
      for (let j = -2; j <= 2; j++) {
        const s = (x + i * r * 0.8 - f.x0) / w;
        const t = (f.y1 - (y + j * r * 0.8)) / h;
        const score = this.around(f, s, t, r) - (i * i + j * j) * 0.016;
        if (score > top) {
          top = score;
          best = [clamp(s, 0.02, 0.98), clamp(t, 0.02, 0.98)];
        }
      }
    }
    return best;
  }
}
