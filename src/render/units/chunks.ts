import { ink, type Layer, type Shape } from './paper';
import { showsFace, TILT, tiltLight } from './drape';
import { clamp, mix } from './random';
import type { Figure } from './sheets';
import type { Costume } from './wardrobe';

/** Morceaux découpés dans une figure : chacun tombe à sa façon, montre son dos blanc et finit à plat sur le plancher. */

type Pt = readonly [s: number, t: number];

interface Patch extends Shape {
  /** Position de chaque sommet autour du centre du morceau, y vers le haut. */
  rest: Float32Array;
}

export interface Chunk {
  face: Patch;
  /** Liseré blanc de papier déchiré, sous le dessin. */
  edge: Patch | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  /** Bascule vers l'avant ou l'arrière : à plat quand elle vaut un quart de tour. */
  flip: number;
  vf: number;
  r: number;
  /** 0 = tôle qui rebondit, 1 = papier léger qui plane. */
  paper: number;
  /** Où il se pose : un peu plus loin ou plus près du spectateur. */
  floor: number;
  wait: number;
  bounces: number;
  /** Secondes depuis qu'il est à plat, -1 avant. */
  down: number;
  lie: number;
  /** 0..1 : avalé par le plancher. */
  gone: number;
  phase: number;
}

const SHADE = ink(0x1a1126, 0.2);
const BACK = 0xf1e9d8;

function patch(f: Figure, size: number, way: number, pts: readonly Pt[], tri: readonly number[], cx: number, cy: number): Patch {
  const n = pts.length;
  const st = new Float32Array(n * 2);
  const rest = new Float32Array(n * 2);
  pts.forEach(([s, t], i) => {
    st[i * 2] = clamp(s);
    st[i * 2 + 1] = clamp(t);
    rest[i * 2] = place(f, size, way, clamp(s), 0) - cx;
    rest[i * 2 + 1] = rise(f, size, clamp(t)) - cy;
  });
  return { n, xy: new Float32Array(n * 2), st, light: new Float32Array(n).fill(1), burn: null, tri: Uint16Array.from(tri), rest };
}

const place = (f: Figure, size: number, way: number, s: number, dx: number): number => (f.x0 + (f.x1 - f.x0) * s) * size * way + dx;
const rise = (f: Figure, size: number, t: number): number => (f.y1 - (f.y1 - f.y0) * t) * size;

function body(face: Patch, edge: Patch | null, x: number, y: number): Chunk {
  let r = 0;
  for (let i = 0; i < face.n; i++) r = Math.max(r, Math.hypot(face.rest[i * 2]!, face.rest[i * 2 + 1]!));
  return { face, edge, x, y, vx: 0, vy: 0, rot: 0, vr: 0, flip: 0, vf: 0, r: r * 0.7, paper: 1, floor: 0, wait: 0, bounces: 2, down: -1, lie: -Math.PI / 2, gone: 0, phase: x * 0.13 + y * 0.07 };
}

/** Coupe la figure en deux le long d'une ligne t(s). Renvoie [haut, bas]. */
export function halves(f: Figure, size: number, way: number, line: (s: number) => number, rnd: () => number): [Chunk, Chunk] {
  const n = 11;
  const cut: Pt[] = Array.from({ length: n }, (_, i) => {
    const s = i / (n - 1);
    return [s, clamp(line(s), 0.06, 0.94)];
  });
  const strip = (a: readonly Pt[], b: readonly Pt[]): { pts: Pt[]; tri: number[] } => {
    const tri: number[] = [];
    for (let i = 0; i < n - 1; i++) tri.push(i, i + 1, n + i + 1, i, n + i + 1, n + i);
    return { pts: [...a, ...b], tri };
  };
  const fibre = 5.5 / Math.max(1, (f.y1 - f.y0) * size);
  const frayed = (side: 1 | -1): Pt[] => cut.map(([s, t]) => [s, t + side * fibre * (0.35 + rnd())]);
  const make = (up: boolean): Chunk => {
    const outer: Pt[] = cut.map(([s]) => [s, up ? 0 : 1]);
    const main = up ? strip(outer, cut) : strip(cut, outer);
    const torn = strip(up ? cut : frayed(-1), up ? frayed(1) : cut);
    const cx = place(f, size, way, 0.5, 0);
    const cy = up ? rise(f, size, 0.5 * cut[5]![1]) : rise(f, size, 0.5 + 0.5 * cut[5]![1]);
    return body(patch(f, size, way, main.pts, main.tri, cx, cy), patch(f, size, way, torn.pts, torn.tri, cx, cy), cx, cy);
  };
  return [make(true), make(false)];
}

/** Découpe la figure en morceaux irréguliers. Les cases vides sont écartées. */
export function shred(costume: Costume, f: Figure, size: number, way: number, cols: number, rows: number, rnd: () => number): Chunk[] {
  const node = (c: number, r: number): Pt => nodes[r * (cols + 1) + c]!;
  const nodes: Pt[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const inside = (v: number, n: number): number => (v > 0 && v < n ? (rnd() - 0.5) * 0.62 : 0);
      nodes.push([(c + inside(c, cols)) / cols, (r + inside(r, rows)) / rows]);
    }
  }
  const out: Chunk[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const q: Pt[] = [node(c, r), node(c + 1, r), node(c + 1, r + 1), node(c, r + 1)];
      const ms = (q[0]![0] + q[1]![0] + q[2]![0] + q[3]![0]) / 4;
      const mt = (q[0]![1] + q[1]![1] + q[2]![1] + q[3]![1]) / 4;
      let filled = 0;
      for (const [s, t] of q) for (const k of [0.25, 0.7]) filled += costume.mask.at(f, mix(ms, s, k), mix(mt, t, k)) / 8;
      if (filled < 0.24) continue;
      const cx = place(f, size, way, ms, 0);
      const cy = rise(f, size, mt);
      const grow = 2 / size;
      const wide = f.x1 - f.x0;
      const tall = f.y1 - f.y0;
      const big: Pt[] = q.map(([s, t]) => [s + (Math.sign(s - ms) * grow) / wide, t + (Math.sign(t - mt) * grow) / tall]);
      const tri = [0, 1, 2, 0, 2, 3];
      out.push(body(patch(f, size, way, q, tri, cx, cy), patch(f, size, way, big, tri, cx, cy), cx, cy));
    }
  }
  return out;
}

const GRAVITY = 980;

export function moveChunk(c: Chunk, dt: number): void {
  if (c.wait > 0) {
    c.wait -= dt;
    return;
  }
  c.phase += dt;
  if (c.down >= 0) {
    // À plat : il finit de glisser et de se coucher.
    c.down += dt;
    const k = 1 - Math.exp(-dt * 15);
    c.y += (c.floor - c.y) * k;
    c.flip += (c.lie - c.flip) * k;
    c.x += c.vx * dt;
    c.rot += c.vr * dt;
    const stop = Math.exp(-dt * 9);
    c.vx *= stop;
    c.vr *= stop;
    return;
  }
  c.vy = Math.max(c.vy - GRAVITY * dt, -mix(1100, 360, c.paper));
  c.vx *= Math.exp(-1.7 * c.paper * dt);
  c.x += (c.vx + Math.sin(c.phase * 7) * 46 * c.paper) * dt;
  c.y += c.vy * dt;
  c.rot += c.vr * dt;
  c.flip += c.vf * dt;
  if (c.vy >= 0 || c.y - c.r * Math.max(0.2, Math.abs(Math.cos(c.flip))) > c.floor) return;
  if (c.vy < -230 && c.bounces-- > 0) {
    c.vy *= -mix(0.46, 0.14, c.paper);
    c.vx *= 0.62;
    c.vr *= -0.5;
    c.vf *= 0.6;
    return;
  }
  c.down = 0;
  // Il se couche du côté où il penche déjà : dessin visible, ou dos blanc.
  if (c.vf !== 0) c.lie = Math.round((c.flip - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2;
}

function settle(p: Patch, c: Chunk): void {
  const cr = Math.cos(c.rot);
  const sr = Math.sin(c.rot);
  const up = (Math.cos(c.flip) - TILT * Math.sin(c.flip)) * (1 - c.gone);
  const near = Math.sin(c.flip);
  const light = tiltLight(c.flip);
  for (let i = 0; i < p.n; i++) {
    const rx = p.rest[i * 2]!;
    const ry = p.rest[i * 2 + 1]!;
    const y = rx * sr + ry * cr;
    const q = 1 + (y * near) / 1050;
    p.xy[i * 2] = c.x + (rx * cr - ry * sr) * q * (1 - c.gone * 0.3);
    p.xy[i * 2 + 1] = -(c.y + y * up * q);
    p.light[i] = light;
  }
}

export function drawChunk(c: Chunk, costume: Costume, f: Figure, layer: Layer, rgb: number, cloth: number, flash: number, shadow: boolean): void {
  if (c.gone >= 1) return;
  settle(c.face, c);
  if (shadow) layer.shape(c.face, f.uv, SHADE, 1, 4, 4);
  if (!showsFace(c.flip)) {
    layer.shape(c.face, f.uv, ink(BACK, 1), 0.96);
    return;
  }
  if (c.edge) {
    settle(c.edge, c);
    layer.shape(c.edge, f.uv, 0xffffffff, 0.96);
  }
  layer.shape(c.face, f.uv, ink(rgb, 1), flash);
  if (f.cloth) layer.shape(c.face, f.cloth, ink(cloth, 1), flash);
}
