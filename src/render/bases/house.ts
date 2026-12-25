import { Buffer, BufferUsage, Geometry, Mesh, type Shader } from 'pixi.js';
import { chance } from './paper';
import { Accordion, BANDS, Beat, clamp01, Spring } from './motion';
import { PAD, type FlagPiece, type Plate } from './plate';
import { FIXED, MARKS, PaperShader, STRIDE } from './shader';

/** Lames verticales, colonnes et rangs de la grille. Deux rangs par bande de l'accordéon. */
const STRIPS = 3;
const COLS = 9;
const ROWS = BANDS * 2;
const FLAG_COLS = 9;
const FLAG_ROWS = 3;
const WHEEL_SIDES = 16;
/** Une réparation pour une blessure sur deux. */
const DECALS = MARKS / 2;
const FAR = 999;

/** Ombre portée du bâtiment sur le décor, en px-monde. */
const SHADOW = { x: 7, y: 8, alpha: 0.3 };

export interface Placed {
  x: number;
  y: number;
  /** Rotation du carton à cet endroit, en radians. */
  turn: number;
}

interface Wound {
  x: number;
  z: number;
  r: number;
  hole: number;
  /** Ouverture affichée, 0..1. */
  shown: number;
  want: number;
  tape: number;
  tapeWant: number;
}

/** Au-dessous de ces parts de PV, une blessure de plus. */
const woundAt = (i: number): number => 0.95 - (i * 0.86) / MARKS;

/**
 * Un bâtiment vivant : une seule maille pour le carton, les roues, la porte, les réparations et les drapeaux. Le corps du
 * bâtiment et tout ce qui y est accroché passent par la même déformation (`place`).
 */
export class House {
  readonly mesh: Mesh<Geometry, Shader>;
  readonly strips: readonly Accordion[] = Array.from({ length: STRIPS }, () => new Accordion());
  /** Recul du sommet, écrasement, bosse près de la porte. */
  readonly lean = new Spring(420, 11, 90);
  readonly squash = new Spring(620, 15, 0.22);
  readonly kick = new Spring(900, 20, 0.34);
  readonly dent = new Spring(700, 17, 26);
  dentZ = 80;
  /** Tremblement, en px-monde. */
  shakeX = 0;
  shakeZ = 0;
  /** Sursaut : torse bombé (0..1, un peu plus au passage) et hauteur du bond, en px-monde. */
  puff = 0;
  hop = 0;
  /** Penché par les dégâts, en radians. */
  tilt = 0;
  /** Affaissement du carton, 0..1. */
  sag = 0;
  /** Ouverture de la porte 0..1, drapeaux 0..1, vent 0..1, vitesse des roues. */
  door = 0;
  flagsOut = 1;
  wind = 0.6;
  private readonly breeze = new Beat();
  spin = 1;
  breath = 0;
  private readonly look: PaperShader;
  private readonly live: Float32Array;
  private readonly liveBuffer: Buffer;
  private readonly rest: Float32Array;
  private readonly geometry: Geometry;
  private readonly wounds: Wound[];
  private readonly spans = { back: 0, body: 0, wheels: 0, door: 0, decals: 0, flags: 0, end: 0 };
  private time: number;
  private wheelTurn = 0;
  private dirty = true;
  private wasMoving = true;
  private readonly band: number;
  private readonly cuts: number[] = [];
  /** Gonds des battants : les bords extrêmes de la porte. */
  private readonly hinges: readonly [number, number];
  /** Résultat de warp() : évite une allocation par sommet. */
  private wx = 0;
  private wy = 0;
  private wl = 1;

  constructor(readonly plate: Plate, seed: number, dir: 1 | -1) {
    this.time = chance(seed, 1) * 40;
    // Les drapeaux de deux bases ne battent pas ensemble.
    this.breeze.at = this.time * 6;
    this.band = plate.top / BANDS;
    const { left, right, top } = plate;
    this.hinges = [Math.min(...plate.site.door.rows.map((r) => r[1])), Math.max(...plate.site.door.rows.map((r) => r[2]))];
    for (let i = 0; i <= COLS; i++) this.cuts.push(left + ((right - left) * i) / COLS);
    this.look = new PaperShader(
      plate.source, [plate.width, plate.height], [left, 0, right - left, top], [plate.light.x, plate.light.y, plate.light.w, plate.light.h], plate.site.lamp,
    );
    const s = this.look.shade;
    s[0] = (SHADOW.x * dir * plate.k) / plate.width;
    s[1] = (SHADOW.y * plate.k) / plate.height;
    s[2] = SHADOW.alpha;
    this.wounds = this.pickWounds(seed);
    for (let i = 0; i < MARKS; i++) {
      const a = chance(seed + 400, i) * Math.PI;
      this.look.turns.set([Math.cos(a), Math.sin(a), 1.25 + chance(seed + 500, i) * 0.8, 0], i * 4);
    }

    const { fixed, index } = this.build();
    const count = fixed.length / FIXED;
    this.live = new Float32Array(count * STRIDE);
    this.rest = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      this.rest[i * 2] = fixed[i * FIXED + 2]!;
      this.rest[i * 2 + 1] = fixed[i * FIXED + 3]!;
    }
    const fixedBuffer = new Buffer({ data: fixed, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.liveBuffer = new Buffer({ data: this.live, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    this.geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.liveBuffer, format: 'float32x2', stride: STRIDE * 4, offset: 0 },
        aTone: { buffer: this.liveBuffer, format: 'float32x2', stride: STRIDE * 4, offset: 8 },
        aUV: { buffer: fixedBuffer, format: 'float32x2', stride: FIXED * 4, offset: 0 },
        aLocal: { buffer: fixedBuffer, format: 'float32x2', stride: FIXED * 4, offset: 8 },
        aEdge: { buffer: fixedBuffer, format: 'float32x4', stride: FIXED * 4, offset: 16 },
      },
      indexBuffer: index,
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.look.shader });
    this.update(0);
  }

  /* ───────────────────────── Construction ───────────────────────── */

  private build(): { fixed: Float32Array; index: Uint16Array } {
    const { plate } = this;
    const { k, left, right, top, width: W, height: H } = plate;
    const v: number[] = [];
    const idx: number[] = [];
    const U = (x: number): number => (plate.body.x + (x - left) * k) / W;
    const V = (z: number): number => (plate.body.y + (top - z) * k) / H;
    let n = 0;
    const put = (u: number, w: number, x: number, z: number, e: readonly [number, number, number, number] = [FAR, FAR, FAR, FAR]): number => {
      v.push(u, w, x, z, ...e);
      return n++;
    };
    const quad = (a: number, b: number, c: number, d: number): void => {
      idx.push(a, b, c, a, c, d);
    };
    const mark = (key: keyof House['spans']): void => {
      this.spans[key] = n;
    };
    /** Un morceau de l'atlas étiré entre deux rangs de la porte. */
    const { rows } = plate.site.door;
    const io = plate.inside;
    const doorFrame = (x: number): number => (io.x + io.w * clamp01((x - rows[0]![1]) / Math.max(1, rows[0]![2] - rows[0]![1]))) / W;
    const doorHeight = (z: number): number => (io.y + io.h * (1 - (z - rows[0]![0]) / (rows[rows.length - 1]![0] - rows[0]![0]))) / H;
    const room = (): void => {
      for (let i = 0; i + 1 < rows.length; i++) {
        const [z0, l0, r0] = rows[i]!;
        const [z1, l1, r1] = rows[i + 1]!;
        quad(
          put(doorFrame(l0), doorHeight(z0), l0, z0), put(doorFrame(r0), doorHeight(z0), r0, z0),
          put(doorFrame(r1), doorHeight(z1), r1, z1), put(doorFrame(l1), doorHeight(z1), l1, z1),
        );
      }
    };

    // Le noir des coulisses, visible à travers les portes ajourées.
    mark('back');
    if (!plate.ruin) room();

    mark('body');
    const pad = PAD / k - 1;
    for (let c = 0; c < COLS; c++) {
      const strip = Math.floor((c * STRIPS) / COLS);
      const x0 = c === 0 ? left - pad : this.cuts[c]!;
      const x1 = c === COLS - 1 ? right + pad : this.cuts[c + 1]!;
      const a = this.cuts[Math.round((strip * COLS) / STRIPS)]!;
      const b = this.cuts[Math.round(((strip + 1) * COLS) / STRIPS)]!;
      for (let r = 0; r < ROWS; r++) {
        const z0 = r === 0 ? -pad : (top * r) / ROWS;
        const z1 = r === ROWS - 1 ? top + pad : (top * (r + 1)) / ROWS;
        const e = (x: number): [number, number, number, number] => [strip === 0 ? FAR : x - a, strip === STRIPS - 1 ? FAR : b - x, FAR, FAR];
        quad(put(U(x0), V(z0), x0, z0, e(x0)), put(U(x1), V(z0), x1, z0, e(x1)), put(U(x1), V(z1), x1, z1, e(x1)), put(U(x0), V(z1), x0, z1, e(x0)));
      }
    }

    mark('wheels');
    for (const [x, z, r] of plate.site.wheels ?? []) {
      const hub = put(U(x), V(z), x, z);
      for (let i = 0; i <= WHEEL_SIDES; i++) {
        const a = (i / WHEEL_SIDES) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        put(U(px), V(pz), px, pz);
        if (i) idx.push(hub, hub + i, hub + i + 1);
      }
    }

    mark('door');
    if (plate.site.door.open !== 'gap') {
      room();
      for (const s of plate.site.door.open === 'leaves' ? [-1, 1] : [0]) for (let i = 0; i + 1 < rows.length; i++) {
        const side = ([, l, r]: (typeof rows)[number], hinge: boolean): number => {
          if (s === 0) return hinge ? l : r;
          return hinge ? (s < 0 ? l : r) : (l + r) / 2;
        };
        const p = [[rows[i]!, true], [rows[i]!, false], [rows[i + 1]!, false], [rows[i + 1]!, true]] as const;
        const [q0, q1, q2, q3] = p.map(([row, hinge]) => put(U(side(row, hinge)), V(row[0]), side(row, hinge), row[0]));
        quad(q0!, q1!, q2!, q3!);
      }
    }

    mark('decals');
    for (let i = 0; i < DECALS; i++) {
      const d = plate.decals[Math.floor(chance(31, i + this.wounds.length) * plate.decals.length)] ?? plate.decals[0]!;
      const w = this.wounds[i * 2]!;
      const turn = (chance(37, i) - 0.5) * 1.5;
      const hw = d.w / k / 2;
      const hh = d.h / k / 2;
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
        const x = sx! * hw;
        const z = sz! * hh;
        return put(
          (d.x + d.w * (sx! * 0.5 + 0.5)) / W, (d.y + d.h * (0.5 - sz! * 0.5)) / H,
          w.x + x * Math.cos(turn) - z * Math.sin(turn), w.z + x * Math.sin(turn) + z * Math.cos(turn), [-FAR, FAR, FAR, FAR],
        );
      });
      quad(q[0]!, q[1]!, q[2]!, q[3]!);
    }

    mark('flags');
    for (const f of plate.flags) {
      const first = n;
      for (let r = 0; r <= FLAG_ROWS; r++) for (let c = 0; c <= FLAG_COLS; c++) {
        const [a, b] = f.kind === 'flag' ? [c / FLAG_COLS, r / FLAG_ROWS] : [r / FLAG_ROWS, c / FLAG_COLS];
        put((f.slot.x + f.slot.w * a) / W, (f.slot.y + f.slot.h * b) / H, f.left + (f.right - f.left) * a, f.top + (f.bottom - f.top) * b, [-FAR, FAR, FAR, FAR]);
      }
      const row = FLAG_COLS + 1;
      for (let r = 0; r < FLAG_ROWS; r++) for (let c = 0; c < FLAG_COLS; c++) {
        const a = first + r * row + c;
        quad(a, a + 1, a + row + 1, a + row);
      }
    }
    mark('end');
    return { fixed: new Float32Array(v), index: new Uint16Array(idx) };
  }

  /** Endroits qui céderont : sur du carton plein, d'abord côté ennemi, jamais en plein milieu de la porte. */
  private pickWounds(seed: number): Wound[] {
    const { plate } = this;
    const { left, right, top, site } = plate;
    const rows = site.door.rows;
    const inDoor = (x: number, z: number): boolean => x > rows[0]![1] - 20 && x < rows[0]![2] + 20 && z < rows[rows.length - 1]![0] + 10;
    const out: Wound[] = [];
    for (let i = 0; i < MARKS; i++) {
      let best = { x: right - 90, z: 200, score: -1 };
      for (let j = 0; j < 14; j++) {
        const a = chance(seed + 100, i * 20 + j);
        const b = chance(seed + 200, i * 20 + j);
        const x = left + (right - left) * (0.1 + 0.8 * (i < 4 ? 1 - a * a * 0.75 : a));
        const z = 40 + (top * 0.8 - 40) * b;
        if (inDoor(x, z) || !plate.solid(x, z)) continue;
        const near = Math.min(FAR, ...out.map((w) => Math.hypot(w.x - x, w.z - z)));
        const score = Math.min(140, near) + (plate.solid(x + 22, z) && plate.solid(x - 22, z) ? 30 : 0);
        if (score > best.score) best = { x, z, score };
      }
      const big = chance(seed + 300, i);
      out.push({ x: best.x, z: best.z, r: 30 + 26 * big + i * 1.5, hole: plate.ruin || i % 3 === 2 ? 0 : 0.55 + 0.25 * big, shown: 0, want: 0, tape: 0, tapeWant: 0 });
    }
    return out;
  }

  /* ───────────────────────── Dégâts ───────────────────────── */

  /**
   * Part de PV restante. Les blessures s'ouvrent une à une ; les plus anciennes finissent couvertes de scotch. Une base
   * réparée garde ses rustines, des ruines n'ont que des brûlures. instant : reprise d'une partie, tout est déjà là.
   */
  setHealth(ratio: number, instant = false): void {
    this.wounds.forEach((w, i) => {
      w.want = ratio < woundAt(i) ? 1 : w.want > 0 ? 0.3 : 0;
      if (!this.plate.ruin && i % 2 === 0 && (ratio < woundAt(i + 2) || (w.want === 0.3 && w.shown > 0))) w.tapeWant = 1;
      if (instant) {
        w.shown = w.want;
        w.tape = w.tapeWant;
      }
    });
    const lost = 1 - ratio;
    this.sag = lost * lost;
    this.tilt = -0.05 * lost * lost;
    this.look.mood[2] = clamp01((lost - 0.45) * 1.8);
    this.dirty = true;
  }

  /** Coup reçu : force 0..1, hauteur de l'impact. */
  hit(force: number, z: number): void {
    this.lean.kick(-(150 + 900 * force));
    this.squash.kick(0.5 + 2.4 * force);
    this.dentZ = z;
    this.dent.kick(-(260 + 520 * force));
    // Presque rien pour un petit coup : sous un siège, le bâtiment resterait blanc.
    this.flash = Math.max(this.flash, 0.03 + 0.36 * force);
  }
  flash = 0;

  /* ───────────────────────── Déformation ───────────────────────── */

  /** Point du bâtiment → position affichée (wx, wy) et éclairage (wl). La lame est imposée pour que ses bords restent droits. */
  private warp(x: number, z: number, strip: number): void {
    const { plate } = this;
    const a = this.strips[strip]!;
    let light = 1;
    let py = z;
    let px = x;
    if (this.kick.x !== 0) {
      const rows = plate.site.door.rows;
      const cx = (rows[0]![1] + rows[0]![2]) / 2;
      const cz = rows[rows.length - 1]![0] * 0.45;
      const d = Math.hypot(x - cx, z - cz) / 125;
      if (d < 1) {
        const f = this.kick.x * (1 - d) * (1 - d) * 1.5;
        px += (x - cx) * f;
        py += (z - cz) * f;
        light += f * 0.5;
      }
    }
    if (this.dent.x !== 0) {
      const g = Math.exp(-(((z - this.dentZ) / 70) ** 2)) * clamp01((x - (plate.right - 220)) / 220);
      px += this.dent.x * g;
      light += this.dent.x * g * 0.006;
    }
    if (this.sag > 0) {
      // Bosses fixes : chaque coin du carton s'affaisse à sa façon, le pied reste au sol.
      const h = clamp01(z / 120) * this.sag;
      px += Math.sin(x * 0.043 + z * 0.021) * 9 * h;
      py -= (6 + 9 * Math.sin(x * 0.027 + 1.7)) * h * (z / plate.top) * 1.6;
    }
    if (a.flat) {
      const t = Math.min(BANDS - 0.0001, Math.max(0, py) / this.band);
      const b = Math.floor(t);
      const f = t - b;
      const depth = a.depth[b]! + (a.depth[b + 1]! - a.depth[b]!) * f;
      const cx = (plate.left + plate.right) / 2;
      px = cx + (px - cx) * (1 + depth * 0.0011);
      py = (py < 0 ? py : a.height[b]! + (a.height[b + 1]! - a.height[b]!) * f) - depth * 0.3;
      light *= a.light[b]!;
    }
    const up = Math.max(0, py) / 600;
    const swell = this.squash.x + this.breath;
    px = -30 + (px + 30) * (1 + swell * 0.55 * (1 - up * 0.5));
    py *= 1 - swell;
    if (this.puff !== 0) {
      const belly = Math.sin(Math.PI * clamp01(0.14 + (0.8 * z) / plate.top));
      px = -30 + (px + 30) * (1 + this.puff * (0.05 + 0.13 * belly));
      py *= 1 + 0.07 * this.puff;
      light += 0.14 * this.puff * belly;
    }
    // Le bâtiment pivote sur son pied arrière et se couche un peu : le haut du carton recule plus que le bas.
    px += this.lean.x * up ** 1.35 + this.tilt * py;
    py -= Math.abs(this.lean.x) * up * 0.12 + this.tilt * (px - plate.left) * 0.6;
    this.wx = px + this.shakeX * (0.3 + up);
    this.wy = -(py + this.hop + this.shakeZ * up);
    this.wl = light;
  }

  private stripOf(x: number): number {
    const { left, right } = this.plate;
    return Math.max(0, Math.min(STRIPS - 1, Math.floor(((x - left) / (right - left)) * STRIPS)));
  }

  /** Position affichée d'un point accroché au bâtiment. Repère de la base : y vers le bas. */
  place(x: number, z: number, out: Placed): Placed {
    const s = this.stripOf(x);
    this.warp(x, z + 24, s);
    const ax = this.wx;
    const ay = this.wy;
    this.warp(x, z, s);
    out.x = this.wx;
    out.y = this.wy;
    out.turn = Math.atan2(ax - this.wx, this.wy - ay);
    return out;
  }

  /** 0 : plié à plat ; 1 : debout. Ce qui est accroché à cet endroit suit. */
  upright(x: number): number {
    const a = this.strips[this.stripOf(x)]!;
    return clamp01(a.height[BANDS]! / this.plate.top);
  }

  /* ───────────────────────── Une image ───────────────────────── */

  update(dt: number): void {
    this.time += dt;
    this.breeze.step(dt, 3.4 + this.wind * 4.6);
    this.wheelTurn += dt * this.spin;
    for (const s of [this.lean, this.squash, this.kick, this.dent]) s.step(dt);
    this.heal(dt);
    this.flash = Math.max(0, this.flash - dt * 4.5);
    const { mood, shade } = this.look;
    mood[1] = this.time % 1000;
    shade[3] = this.flash;

    let folded = false;
    for (const a of this.strips) {
      a.update(this.band);
      folded ||= a.flat;
    }
    const moving = folded || !this.lean.still || !this.squash.still || !this.kick.still || !this.dent.still || this.breath !== 0 || this.shakeX !== 0 || this.shakeZ !== 0
      || this.puff !== 0 || this.hop !== 0;
    // Au repos, seuls les drapeaux et les roues bougent : le corps n'est pas recalculé.
    const all = moving || this.wasMoving || this.dirty;
    this.wasMoving = moving;
    this.dirty = false;
    mood[3] = folded ? 1 : 0;
    if (all) this.bend();
    this.turnWheels();
    this.moveDoor();
    this.wave();
    this.liveBuffer.update();
  }

  set lights(v: number) {
    this.look.mood[0] = v;
  }

  private write(i: number, light: number, alpha: number): void {
    const o = i * STRIDE;
    this.live[o] = this.wx;
    this.live[o + 1] = this.wy;
    this.live[o + 2] = light;
    this.live[o + 3] = alpha;
  }

  private bend(): void {
    const { rest, spans } = this;
    for (let i = spans.back; i < spans.body; i++) {
      this.warp(rest[i * 2]!, rest[i * 2 + 1]!, STRIPS - 1);
      this.write(i, this.wl, 1);
    }
    const perStrip = ((spans.wheels - spans.body) / STRIPS) | 0;
    for (let i = spans.body; i < spans.wheels; i++) {
      this.warp(rest[i * 2]!, rest[i * 2 + 1]!, ((i - spans.body) / perStrip) | 0);
      this.write(i, this.wl, 1);
    }
    for (let i = spans.decals, d = 0; i < spans.flags; i += 4, d++) {
      const w = this.wounds[d * 2]!;
      const s = this.stripOf(w.x);
      for (let j = i; j < i + 4; j++) {
        this.warp(w.x + (rest[j * 2]! - w.x) * w.tape, w.z + (rest[j * 2 + 1]! - w.z) * w.tape, s);
        this.write(j, this.wl, w.tape > 0 ? 1 : 0);
      }
    }
  }

  private turnWheels(): void {
    const { spans, rest } = this;
    let i = spans.wheels;
    for (const [x, z, , speed] of this.plate.site.wheels ?? []) {
      const s = this.stripOf(x);
      const c = Math.cos(this.wheelTurn * speed);
      const n = Math.sin(this.wheelTurn * speed);
      for (let j = 0; j < WHEEL_SIDES + 2; j++, i++) {
        const dx = rest[i * 2]! - x;
        const dz = rest[i * 2 + 1]! - z;
        this.warp(x + dx * c - dz * n, z + dx * n + dz * c, s);
        this.write(i, this.wl, 1);
      }
    }
  }

  private moveDoor(): void {
    const { spans, rest, door: o } = this;
    const { door } = this.plate.site;
    if (door.open === 'gap') return;
    const top = door.rows[door.rows.length - 1]![0];
    const floor = door.rows[0]![0];
    const leaves = spans.door + (door.rows.length - 1) * 4;
    for (let i = spans.door; i < spans.decals; i++) {
      const x = rest[i * 2]!;
      const z = rest[i * 2 + 1]!;
      let light = 1;
      if (i < leaves) this.warp(x, z, STRIPS - 1);
      else if (door.open === 'up') {
        this.warp(x, top - (top - z) * (1 - 0.86 * o), STRIPS - 1);
        light = 1 - 0.3 * o;
      } else {
        // Le battant pivote vers le spectateur : son bord libre grandit un peu.
        const row = (i - leaves) % 4;
        const free = row === 1 || row === 2;
        const hinge = door.open === 'single' || i - leaves < (spans.decals - leaves) / 2 ? this.hinges[0] : this.hinges[1];
        const mid = (floor + top) / 2;
        this.warp(hinge + (x - hinge) * (1 - 0.82 * o), free ? mid + (z - mid) * (1 + 0.13 * o) : z, STRIPS - 1);
        light = 1 - 0.4 * o;
      }
      this.write(i, this.wl * light, o > 0.004 ? 1 : 0);
    }
  }

  private wave(): void {
    let i = this.spans.flags;
    this.plate.flags.forEach((f, n) => {
      const { rest } = this;
      const s = this.stripOf((f.left + f.right) / 2);
      const w = f.right - f.left;
      const h = f.top - f.bottom;
      const beat = this.breeze.at + n * 2.1;
      const out = f.kind === 'flag' ? this.flagsOut : Math.min(1, this.flagsOut);
      for (let j = 0; j < (FLAG_COLS + 1) * (FLAG_ROWS + 1); j++, i++) {
        const x = rest[i * 2]!;
        const z = rest[i * 2 + 1]!;
        if (f.kind === 'flag') this.blow(f, x, z, w, h, beat, out, s);
        else {
          const t = (f.top - z) / h;
          const sway = Math.sin(beat * 0.55 - t * 2.6);
          this.warp(x + sway * t * t * (3 + 9 * this.wind), z + Math.abs(sway) * t * t * 3 * this.wind, s);
          this.wl *= 1 + 0.12 * Math.cos(beat * 0.55 - t * 2.6 + (x - f.left) / w) * t;
        }
        this.write(i, this.wl, out > 0.02 ? 1 : 0);
      }
    });
  }

  /** Une ondulation court de la hampe vers la pointe et fronce le tissu. */
  private blow(f: FlagPiece, x: number, z: number, w: number, h: number, beat: number, out: number, strip: number): void {
    const t = f.side === 1 ? (x - f.left) / w : (f.right - x) / w;
    const pole = f.side === 1 ? f.left : f.right;
    const a = t * 5.6 - beat;
    const lift = Math.sin(a) * t ** 0.9 * (3 + 8.5 * this.wind);
    const droop = t * t * h * 0.32 * (1 - this.wind);
    const pull = 1 - 0.05 * t * (1 - Math.cos(a * 2)) - 0.12 * (1 - this.wind) * t;
    this.warp(pole + (x - pole) * pull * out, f.top + (z - f.top) * (0.35 + 0.65 * out) + lift - droop, strip);
    this.wl *= 1 + 0.17 * Math.cos(a) * Math.min(1, t * 3);
  }

  /** Blessures qui s'ouvrent d'un coup sec, scotch qui se colle avec un petit rebond. */
  private heal(dt: number): void {
    const { marks } = this.look;
    this.wounds.forEach((w, i) => {
      if (w.shown !== w.want) {
        w.shown += (w.want - w.shown) * Math.min(1, dt * 16);
        if (Math.abs(w.shown - w.want) < 0.01) w.shown = w.want;
      }
      if (w.tape < w.tapeWant) {
        w.tape = Math.min(1, w.tape + dt * 5);
        this.dirty = true;
      }
      marks[i * 4] = w.x;
      marks[i * 4 + 1] = w.z;
      marks[i * 4 + 2] = w.r * w.shown;
      marks[i * 4 + 3] = w.hole;
    });
  }

  /** Points noircis où le feu peut prendre : les blessures les plus récentes. */
  burning(n: number): { x: number; z: number }[] {
    return this.wounds.filter((w) => w.want === 1).slice(-n);
  }

  destroy(): void {
    this.mesh.destroy();
    this.geometry.destroy(true);
    this.look.destroy();
  }
}
