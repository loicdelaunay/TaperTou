import { LANE_DEPTH } from '../../sim/constants';
import { DEPTH_SCALE, groundY } from '../contracts';

/**
 * Caméra de la scène : position et zoom lissés, élan, limites, secousses. Calcul pur, sans PixiJS.
 *
 * On lisse la position ET l'inverse du zoom avec le même pas : la position reste alors une fonction affine de
 * 1 / zoom, et le point sous le curseur ne glisse pas d'un pixel pendant tout le zoom.
 */

export const MAX_ZOOM = 1.7;
/** Hauteur d'écran de référence : au zoom 1, un px-monde y vaut un pixel. */
const REF_H = 1080;
/** En dessous de cette largeur, c'est elle qui limite l'échelle (fenêtre étroite). */
const REF_W = 1150;
/** Une partie à 1 contre 1 tient tout entière à l'écran au zoom minimal. */
const DUEL_WIDTH = 3860;
/** Ce qu'on voit au-delà des bords du terrain. */
const OVERSCAN = 70;
/** Bord avant du couloir, en fraction de la hauteur : juste au-dessus de l'interface, qui prend 21 % en bas. */
const FRONT_NEAR = 0.775;
/** Vu de loin, le couloir remonte : le ciel ne prend pas toute la place. */
const FRONT_FAR = 0.7;

const FOLLOW = 16;
const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const minZoomFor = (worldWidth: number): number => 0.45 * clamp(DUEL_WIDTH / worldWidth, 0.8, 1);

export class Camera {
  private w = 1920;
  private h = 1080;
  private unit = 1;
  private minZoom = 0.45;

  private posX: number;
  private inv = 1;
  /** Cible du lissage. */
  private toX: number;
  private toInv = 1;
  /** Destination d'un voyage (moveTo) ou d'un élan. */
  private goal: number | null = null;
  private goalRate = 7;
  private panned = 0;
  private idle = 1;
  private speed = 0;

  private trauma = 0;
  /** Lassitude : un tremblement continu s'atténue, une explosion isolée garde toute sa force. */
  private fatigue = 0;
  private kickX = 0;
  private kickV = 0;
  private lean = 0;
  private leanV = 0;
  private time = 0;
  /** Décalage de l'image en pixels CSS : balancement, secousse, à-coup. */
  offX = 0;
  offY = 0;
  /** Mouvements de confort coupés (prefers-reduced-motion). */
  still = false;
  /** Recul provisoire, en fraction du zoom : lever et tomber de rideau. */
  dolly = 0;
  /** Descente provisoire de toute la scène, en fraction de la hauteur : son rebord rejoint alors le plancher du théâtre. */
  sink = 0;
  /** Réglage « secousses » du joueur, 0..1,5. */
  shakeGain = 1;

  constructor(private worldWidth: number) {
    this.posX = this.toX = worldWidth / 2;
    this.minZoom = minZoomFor(worldWidth);
  }

  setWorld(width: number): void {
    this.worldWidth = width;
    this.minZoom = minZoomFor(width);
    this.x = width / 2;
  }

  resize(w: number, h: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.unit = Math.min(this.h / REF_H, this.w / REF_W);
    this.toX = this.limit(this.toX);
    this.snap();
  }

  /* ── Lecture ── */

  /** Affectation = saut immédiat. */
  get x(): number {
    return this.posX;
  }
  set x(v: number) {
    this.moveTo(v, true);
  }
  get zoom(): number {
    return 1 / this.inv;
  }
  set zoom(z: number) {
    this.toInv = 1 / clamp(z, this.minZoom, MAX_ZOOM);
    this.toX = this.limit(this.toX);
    this.snap();
  }
  /** Pixels CSS par px-monde. */
  get scale(): number {
    return (this.unit / this.inv) * (1 + this.lean - this.dolly);
  }
  /** Pixels CSS par px-monde au zoom 1. */
  get base(): number {
    return this.unit;
  }
  get span(): number {
    return this.w / this.scale;
  }
  get width(): number {
    return this.w;
  }
  get height(): number {
    return this.h;
  }
  /** Ordonnée écran du fond du couloir (y = 0), sans la secousse. */
  get horizon(): number {
    const far = clamp((1 - this.zoom) / 0.55, 0, 1);
    const front = this.h * (FRONT_NEAR + (FRONT_FAR - FRONT_NEAR) * far * (2 - far));
    return front - LANE_DEPTH * DEPTH_SCALE * this.scale;
  }

  toScreen(x: number, y: number, z: number): { x: number; y: number } {
    const s = this.scale;
    return { x: this.w / 2 + this.offX + (x - this.posX) * s, y: this.horizon + this.offY + (groundY(y) - z) * s };
  }
  toWorld(sx: number, sy: number): { x: number; y: number } {
    const s = this.scale;
    return { x: this.posX + (sx - this.w / 2 - this.offX) / s, y: ((sy - this.horizon - this.offY) / s - groundY(0)) / DEPTH_SCALE };
  }

  /* ── Commandes ── */

  /** Voyage lent, pour montrer quelque chose au joueur plutôt que l'y emmener. */
  travel(x: number): void {
    this.moveTo(x);
    this.goalRate = 2.4;
  }

  moveTo(x: number, instant = false): void {
    this.speed = 0;
    if (instant) {
      this.goal = null;
      this.toX = this.limit(x);
      this.posX = this.toX;
      return;
    }
    this.goal = x;
    this.goalRate = 7;
  }

  pan(dx: number): void {
    // Un geste pendant un voyage ou un élan l'arrête net : le joueur reprend la main là où il est.
    if (this.goal !== null) this.toX = this.posX;
    this.goal = null;
    this.toX = this.limit(this.toX + dx);
    this.panned += dx;
  }

  zoomBy(factor: number, screenX: number): void {
    if (!(factor > 0)) return;
    const z0 = 1 / this.toInv;
    const z1 = clamp(z0 * factor, this.minZoom, MAX_ZOOM);
    const d = (screenX - this.w / 2) / this.unit;
    this.goal = null;
    this.toInv = 1 / z1;
    this.toX = this.limit(this.toX + d / z0 - d / z1);
  }

  /** Les chocs ne s'additionnent presque pas : dix petites explosions ne valent pas une base qui tombe. */
  shake(power: number): void {
    if (this.still) return;
    const p = clamp(power * this.shakeGain, 0, 1);
    this.trauma = Math.min(1, Math.max(this.trauma, p) + 0.2 * Math.min(this.trauma, p));
  }

  /** À-coup d'un gros coup : la caméra suit la poussée et se penche vers la scène, puis revient. */
  kick(dir: number, force: number): void {
    if (this.still) return;
    const f = force * this.shakeGain;
    this.kickV = clamp(this.kickV + dir * f * 260, -420, 420);
    this.leanV = Math.min(0.45, this.leanV + f * 0.3);
  }

  update(dt: number): void {
    this.time += dt;
    this.glide(dt);
    const a = approach(FOLLOW, dt);
    this.posX += (this.toX - this.posX) * a;
    this.inv += (this.toInv - this.inv) * a;
    this.spring(dt);
    this.sway(dt);
  }

  /* ── Cuisine ── */

  private limit(x: number): number {
    const half = (this.w / 2 / this.unit) * this.toInv;
    const lo = half - OVERSCAN;
    const hi = this.worldWidth + OVERSCAN - half;
    return lo > hi ? this.worldWidth / 2 : clamp(x, lo, hi);
  }

  private snap(): void {
    this.posX = this.toX;
    this.inv = this.toInv;
  }

  /** Élan : la vitesse du geste se prolonge un court instant après le dernier déplacement. */
  private glide(dt: number): void {
    if (this.panned !== 0) {
      this.speed += (this.panned / Math.max(dt, 0.004) - this.speed) * 0.4;
      this.panned = 0;
      this.idle = 0;
    } else if (this.idle < 0.045) {
      this.idle += dt;
      if (this.idle >= 0.045 && Math.abs(this.speed) > 80) {
        this.goal = this.toX + this.speed * 0.14;
        this.goalRate = 7;
        this.speed = 0;
      }
    }
    if (this.goal === null) return;
    const end = this.limit(this.goal);
    this.toX += (end - this.toX) * approach(this.goalRate, dt);
    if (Math.abs(end - this.toX) < 0.5) {
      this.toX = end;
      this.goal = null;
    }
  }

  /** Ressorts amortis. Le pas est découpé : une image lente ne doit pas les faire diverger. */
  private spring(dt: number): void {
    if (this.kickX === 0 && this.kickV === 0 && this.lean === 0 && this.leanV === 0) return;
    const n = Math.ceil(dt / 0.012);
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.kickV += (-320 * this.kickX - 22 * this.kickV) * h;
      this.kickX += this.kickV * h;
      this.leanV += (-420 * this.lean - 26 * this.leanV) * h;
      this.lean += this.leanV * h;
    }
    if (Math.abs(this.kickX) + Math.abs(this.kickV) * 0.05 < 0.02) this.kickX = this.kickV = 0;
    if (Math.abs(this.lean) + Math.abs(this.leanV) * 0.05 < 0.0001) this.lean = this.leanV = 0;
  }

  private sway(dt: number): void {
    const t = this.time;
    const u = this.unit;
    let x = this.kickX * u;
    let y = 0;
    if (!this.still) {
      x += (Math.sin(t * 0.31) * 2.2 + Math.sin(t * 0.83 + 1.3) * 0.9) * u;
      y += (Math.sin(t * 0.43 + 0.7) * 1.5 + Math.sin(t * 1.07) * 0.6) * u;
    }
    this.fatigue = Math.max(0, this.fatigue + (this.trauma - 0.18) * dt);
    if (this.trauma > 0) {
      const amp = (24 * u * this.trauma ** 1.5) / (1 + 1.5 * this.fatigue);
      x += amp * (Math.sin(t * 67) * 0.6 + Math.sin(t * 109 + 2) * 0.4);
      y += amp * 0.8 * (Math.sin(t * 79 + 1) * 0.6 + Math.sin(t * 127) * 0.4);
      this.trauma = Math.max(0, this.trauma - dt * 1.9);
    }
    this.offX = x;
    this.offY = y + this.sink * this.h;
  }
}
