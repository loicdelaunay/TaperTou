import { Buffer, BufferUsage, Geometry, Mesh, type Shader } from 'pixi.js';
import { clamp01, phase } from './motion';
import { chance } from './paper';
import type { Plate } from './plate';
import { FIXED, PaperShader, STRIDE } from './shader';

const COLS = 8;
const ROWS = 9;
const GRAVITY = 1500;

interface Shard {
  first: number;
  /** Centre au repos, puis courant. */
  x0: number;
  z0: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  turn: number;
  spin: number;
  /** Instant où le morceau lâche. */
  at: number;
  /** Hauteur où il s'arrête dans le tas. */
  rest: number;
  down: boolean;
}

/** Étapes de l'effondrement : la tour arrière, le toit, le milieu, puis le pied. */
const STEPS = [0.4, 0.78, 1.16, 1.5] as const;
/** Tout est par terre. */
export const FALL_END = 2.5;

/**
 * Le bâtiment déchiré en morceaux qui s'écroulent par étapes. Les morceaux finissent en tas : si l'image des ruines
 * manque, ce tas reste et en tient lieu.
 */
export class Rubble {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly look: PaperShader;
  private readonly shards: Shard[] = [];
  private readonly live: Float32Array;
  private readonly rest: Float32Array;
  private readonly buffer: Buffer;
  private readonly geometry: Geometry;
  private time = 0;
  private fade = 0;
  private settled = false;

  constructor(plate: Plate, seed: number, tilt: number) {
    const { left, right, top, k, width: W, height: H, body } = plate;
    const v: number[] = [];
    const idx: number[] = [];
    const point = (c: number, r: number): [number, number] => {
      const i = r * (COLS + 1) + c;
      const w = (right - left) / COLS;
      const h = top / ROWS;
      const jx = c === 0 || c === COLS ? 0 : (chance(seed, i) - 0.5) * 0.72;
      const jz = r === 0 || r === ROWS ? 0 : (chance(seed + 1, i) - 0.5) * 0.72;
      return [left + (c + jx) * w, (r + jz) * h];
    };
    const away = (p: [number, number], a: [number, number], b: [number, number]): number => {
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      return Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / Math.max(1, Math.hypot(dx, dz));
    };
    let n = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const q = [point(c, r), point(c + 1, r), point(c + 1, r + 1), point(c, r + 1)];
      const x0 = (q[0]![0] + q[1]![0] + q[2]![0] + q[3]![0]) / 4;
      const z0 = (q[0]![1] + q[1]![1] + q[2]![1] + q[3]![1]) / 4;
      if (!plate.solid(x0, z0) && !q.some(([x, z]) => plate.solid((x + x0) / 2, (z + z0) / 2))) continue;
      for (const p of q) {
        v.push((body.x + (p[0] - left) * k) / W, (body.y + (top - p[1]) * k) / H, p[0], p[1], away(p, q[3]!, q[0]!), away(p, q[1]!, q[2]!), away(p, q[0]!, q[1]!), away(p, q[2]!, q[3]!));
      }
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
      const i = r * COLS + c;
      const high = z0 / top;
      const step = high > 0.58 ? (x0 < -30 ? 0 : 1) : high > 0.27 ? 2 : 3;
      const side = (x0 + 30) / 310;
      this.shards.push({
        first: n, x0, z0, x: x0, z: z0, vx: side * (20 + 90 * chance(seed + 2, i)) + (chance(seed + 3, i) - 0.5) * 110, vz: 60 + 260 * chance(seed + 4, i) * (1 - high * 0.6),
        turn: 0, spin: (chance(seed + 5, i) - 0.5) * 7, at: STEPS[step]! + (chance(seed + 6, i) - 0.5) * 0.2, down: false,
        rest: 16 + 176 * Math.max(0, 1 - side * side * 1.05) * chance(seed + 7, i),
      });
      n += 4;
    }
    const fixed = new Float32Array(v);
    this.live = new Float32Array(n * STRIDE);
    this.rest = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      // Le bâtiment était déjà penché quand il a cédé.
      this.rest[i * 2] = fixed[i * FIXED + 2]! + tilt * fixed[i * FIXED + 3]!;
      this.rest[i * 2 + 1] = fixed[i * FIXED + 3]!;
    }
    for (const s of this.shards) s.x0 = s.x = s.x0 + tilt * s.z0;
    this.look = new PaperShader(plate.source, [W, H], [left, 0, right - left, top], [0, 0, 0, 0], [0, 0, 0]);
    this.look.mood[3] = 1;
    this.look.mood[2] = 0.7;
    const still = new Buffer({ data: fixed, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.buffer = new Buffer({ data: this.live, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.buffer, format: 'float32x2', stride: STRIDE * 4, offset: 0 }, aTone: { buffer: this.buffer, format: 'float32x2', stride: STRIDE * 4, offset: 8 },
        aUV: { buffer: still, format: 'float32x2', stride: FIXED * 4, offset: 0 }, aLocal: { buffer: still, format: 'float32x2', stride: FIXED * 4, offset: 8 },
        aEdge: { buffer: still, format: 'float32x4', stride: FIXED * 4, offset: 16 },
      },
      indexBuffer: new Uint16Array(idx),
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.look.shader });
    this.update(0);
  }

  /** Le tas s'efface sous l'image des ruines. */
  vanish(): void {
    this.fade = Math.max(this.fade, 0.001);
  }
  get gone(): boolean {
    return this.fade >= 1;
  }
  /** Saute à la fin de la chute (reprise d'une partie en cours). */
  finish(): void {
    for (let i = 0; i < 200; i++) this.move(0.02);
    this.write();
  }

  private move(dt: number): void {
    this.time += dt;
    let busy = false;
    for (const s of this.shards) {
      if (s.down) continue;
      busy = true;
      if (this.time < s.at) continue;
      s.vz -= GRAVITY * dt;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.turn += s.spin * dt;
      if (s.z > s.rest || s.vz > 0) continue;
      s.z = s.rest;
      if (s.vz < -260) {
        s.vz *= -0.24;
        s.vx *= 0.45;
        s.spin *= 0.4;
      } else s.down = true;
    }
    this.settled = !busy;
  }

  private write(): void {
    const crack = phase(this.time, 0, 0.35);
    for (const s of this.shards) {
      const held = this.time < s.at;
      // Avant de lâcher, le bâtiment est déjà en morceaux et tremble de plus en plus.
      const j = held ? crack * (1.5 + 3 * phase(this.time, s.at - 0.3, 0.3)) : 0;
      const ox = held ? Math.sin(this.time * 61 + s.x0) * j + (s.x0 + 30) * 0.012 * crack : 0;
      const oz = held ? Math.sin(this.time * 53 + s.z0) * j : 0;
      const c = Math.cos(s.turn);
      const n = Math.sin(s.turn);
      const shade = 1 - 0.3 * Math.abs(n) - 0.18 * clamp01((this.time - s.at) * 2);
      for (let i = s.first; i < s.first + 4; i++) {
        const dx = this.rest[i * 2]! - s.x0;
        const dz = this.rest[i * 2 + 1]! - s.z0;
        const o = i * STRIDE;
        this.live[o] = s.x + ox + dx * c - dz * n;
        this.live[o + 1] = -(s.z + oz + dx * n + dz * c);
        this.live[o + 2] = shade;
        this.live[o + 3] = 1 - this.fade;
      }
    }
    this.buffer.update();
  }

  update(dt: number): void {
    if (this.fade > 0) this.fade = Math.min(1, this.fade + dt * 2.4);
    else if (this.settled) return;
    this.move(dt);
    this.write();
  }

  destroy(): void {
    this.mesh.destroy();
    this.geometry.destroy(true);
    this.look.destroy();
  }
}
