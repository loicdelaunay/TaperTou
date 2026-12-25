import type { Backed } from './paper';
import type { Stance } from './puppeteer';
import { clamp } from './random';
import type { Figure } from './sheets';

/**
 * La feuille : une grille de quelques cases que l'on plie, cambre, tourne et étire. La géométrie est calculée ici une seule
 * fois par figure et par image, puis partagée par toutes ses couches (ombre portée, tranche, dessin, tissu).
 */

/** La scène est vue d'un peu plus haut : ce qui est couché au sol garde un tiers de sa longueur. */
export const TILT = 0.42;
/** Perspective : à cette distance (px-monde) devant la figure, une chose paraît deux fois plus grande. */
const DEPTH = 1 / 1050;
/** Ondulation visible sur le haut du corps d'un serpent, en radians sur toute la hauteur. */
const RIPPLE = 4.2;

export class Sheet implements Backed {
  readonly n: number;
  readonly xy: Float32Array;
  readonly st: Float32Array;
  readonly light: Float32Array;
  readonly tri: Uint16Array;
  /** Une colonne sur deux : la feuille plie surtout de haut en bas. */
  readonly rough: Backed['rough'];
  burn: Float32Array | null = null;
  private readonly spare: Float32Array;

  constructor(readonly cols: number, readonly rows: number) {
    this.n = (cols + 1) * (rows + 1);
    this.xy = new Float32Array(this.n * 2);
    this.st = new Float32Array(this.n * 2);
    this.light = new Float32Array(this.n).fill(1);
    this.spare = new Float32Array(this.n);
    this.tri = weave(cols, rows);
    const half = Math.max(1, cols >> 1);
    this.rough = {
      at: Uint16Array.from({ length: (half + 1) * (rows + 1) }, (_, i) => Math.floor(i / (half + 1)) * (cols + 1) + Math.round(((i % (half + 1)) * cols) / half)),
      tri: weave(half, rows),
    };
    this.crop(0);
  }

  /** Place du dessin sur la grille. `low` : part du bas masquée (figure qui descend dans la fente du plancher). */
  crop(low: number): void {
    const { cols, rows, st } = this;
    let i = 0;
    for (let r = 0; r <= rows; r++) {
      const t = (r / rows) * (1 - low);
      for (let c = 0; c <= cols; c++) {
        st[i++] = c / cols;
        st[i++] = t;
      }
    }
  }

  /** Active la brûlure et renvoie son tableau, à remplir pour chaque sommet. */
  kindle(): Float32Array {
    this.burn = this.spare;
    return this.spare;
  }

  /** Point du dessin (0..1 depuis le coin haut gauche) une fois la feuille déformée. Sert à épingler étoiles et accessoires. */
  at(s: number, t: number, out: Pin): Pin {
    const { cols, rows, xy, light } = this;
    const x = clamp(s) * cols;
    const y = clamp(t) * rows;
    const c = Math.min(cols - 1, Math.floor(x));
    const r = Math.min(rows - 1, Math.floor(y));
    const u = x - c;
    const v = y - r;
    const a = r * (cols + 1) + c;
    const d = a + cols + 1;
    const w0 = (1 - u) * (1 - v);
    const w1 = u * (1 - v);
    const w2 = (1 - u) * v;
    const w3 = u * v;
    out.x = xy[a * 2]! * w0 + xy[a * 2 + 2]! * w1 + xy[d * 2]! * w2 + xy[d * 2 + 2]! * w3;
    out.y = xy[a * 2 + 1]! * w0 + xy[a * 2 + 3]! * w1 + xy[d * 2 + 1]! * w2 + xy[d * 2 + 3]! * w3;
    out.light = light[a]! * w0 + light[a + 1]! * w1 + light[d]! * w2 + light[d + 1]! * w3;
    const dx = xy[a * 2 + 2]! - xy[a * 2]!;
    const dy = xy[a * 2 + 3]! - xy[a * 2 + 1]!;
    out.rot = Math.atan2(dy, dx);
    if (out.rot > Math.PI / 2) out.rot -= Math.PI;
    else if (out.rot < -Math.PI / 2) out.rot += Math.PI;
    return out;
  }
}

export interface Pin {
  x: number;
  y: number;
  rot: number;
  light: number;
}

const weaves = new Map<number, Uint16Array>();
/** Triangles d'une grille, partagés par toutes les feuilles de même maille. */
function weave(cols: number, rows: number): Uint16Array {
  const key = cols * 64 + rows;
  let tri = weaves.get(key);
  if (!tri) {
    tri = new Uint16Array(cols * rows * 6);
    let k = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const a = r * (cols + 1) + c;
        const d = a + cols + 1;
        tri[k++] = a;
        tri[k++] = a + 1;
        tri[k++] = d + 1;
        tri[k++] = a;
        tri[k++] = d + 1;
        tri[k++] = d;
      }
    }
    weaves.set(key, tri);
  }
  return tri;
}

/** Éclairage d'une feuille tournée de `a` autour de la verticale : la lampe est en haut à gauche, devant la scène. */
export const sideLight = (a: number): number => {
  const c = Math.cos(a);
  return clamp(0.62 + 0.38 * (Math.abs(c) + 0.61 * Math.sin(a) * (c < 0 ? -1 : 1)), 0.7, 1.14);
};
/** Vrai si on voit le dessin d'une feuille basculée de `b` autour de l'horizontale, faux si on voit son dos. */
export const showsFace = (b: number): boolean => Math.cos(b) - TILT * Math.sin(b) >= 0;
/** Éclairage de la même feuille, côté visible : penchée vers le fond, elle reçoit plus de lumière. */
export const tiltLight = (b: number): number => clamp(0.68 + 0.32 * (Math.cos(b) - 0.68 * Math.sin(b)) * (showsFace(b) ? 1 : -1), 0.6, 1.1);

/** Colonnes et lignes de travail, réutilisées d'une figure à l'autre. */
const colX = new Float32Array(16);
const colZ = new Float32Array(16);
const colL = new Float32Array(16);

/**
 * Déforme la feuille selon la posture. `size` = échelle de la figure ; `sink` = hauteur déjà avalée par la fente, en px-monde.
 * Le résultat est dans le repère de l'unité : origine au sol entre les pieds, y vers le bas.
 */
export function drape(g: Sheet, s: Stance, f: Figure, size: number, sink = 0): void {
  const { cols, rows, xy, st, light } = g;
  const left = f.x0 * size * s.sx;
  const right = f.x1 * size * s.sx;
  const top = f.y1 * size * s.sy;
  const bottom = f.y0 * size * s.sy;
  const half = (right - left) / 2 || 1;
  const cosT = Math.cos(s.turn);
  const sinT = Math.sin(s.turn);
  const curl = Math.abs(s.curl) < 0.002 ? 0 : s.curl;
  // En longueur : la feuille tourne autour de sa baguette, un bord en avance sur l'autre.
  for (let c = 0; c <= cols; c++) {
    const x = left + ((right - left) * c) / cols;
    const a = s.turn + (curl * x) / half;
    if (curl) {
      colX[c] = ((Math.sin(a) - sinT) * half) / curl;
      colZ[c] = ((cosT - Math.cos(a)) * half) / curl;
    } else {
      colX[c] = x * cosT;
      colZ[c] = x * sinT;
    }
    colL[c] = sideLight(a);
  }
  const span = Math.max(1, top);
  const k = s.bow / span;
  const cosF = Math.cos(s.fold);
  const sinF = Math.sin(s.fold);
  // Une figure large ne pivote pas rangée par rangée : ses pattes quitteraient le sol.
  const grip = Math.min(1, (top * 1.1) / (right - left));
  const turn = s.rot * cosT;
  const cr = Math.cos(turn);
  const sr = Math.sin(turn);
  const px = s.px * half * cosT;
  const py = s.py * span;
  const moveX = s.x * cosT;

  // En hauteur : on suit la tige depuis les pieds, rangée par rangée.
  let sx = 0;
  let sy = 0;
  let from = 0;
  for (let r = rows; r >= 0; r--) {
    const t = st[r * (cols + 1) * 2 + 1]!;
    const y = top + (bottom - top) * t;
    const mid = clamp((from + y) / 2 / span);
    const lean = s.lean + s.bend * Math.pow(mid, 1.25);
    sx += (y - from) * Math.sin(lean);
    sy += (y - from) * Math.cos(lean);
    from = y;
    const here = s.lean + s.bend * Math.pow(clamp(y / span), 1.25);
    const cosL = Math.cos(here);
    const sinL = Math.sin(here) * grip;
    const b = s.fold + k * sy;
    let up: number;
    let near: number;
    if (Math.abs(k) > 1e-5) {
      const sinB = Math.sin(b);
      const cosB = Math.cos(b);
      up = (sinB - sinF) / k - (TILT * (cosF - cosB)) / k;
      near = (cosF - cosB) / k;
    } else {
      up = sy * (cosF - TILT * sinF);
      near = sy * sinF;
    }
    const slope = Math.cos(b) - TILT * Math.sin(b);
    let shade = tiltLight(b);
    if (s.pleat > 0) {
      // Accordéon : un pli sur deux avance et prend la lumière, l'autre reste dans l'ombre.
      const crease = r % 2 ? 1 : -1;
      const amt = Math.min(1, s.pleat);
      near += crease * 16 * amt;
      shade *= 1 + crease * 0.3 * amt;
    }
    const ripple = s.wave === 0 ? 0 : s.wave * Math.sin(s.waveAt - (sy / span) * RIPPLE) * clamp(sy / span);
    for (let c = 0; c <= cols; c++) {
      const i = r * (cols + 1) + c;
      const inX = left + ((right - left) * c) / cols;
      const z = colZ[c]! + near;
      const p = clamp(1 + z * DEPTH, 0.6, 1.7);
      let x = ((sx + ripple) * cosT + colX[c]! * cosL) * p;
      let v = (up - inX * sinL * slope) * p;
      if (turn !== 0) {
        const dx = x - px;
        const dy = v - py;
        x = px + dx * cr + dy * sr;
        v = py - dx * sr + dy * cr;
      }
      xy[i * 2] = x + moveX;
      xy[i * 2 + 1] = -(v + s.y - sink);
      light[i] = colL[c]! * shade;
    }
  }
}
