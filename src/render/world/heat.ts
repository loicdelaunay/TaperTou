/**
 * Carte de chaleur des combats le long du couloir. Elle dit où braquer le projecteur, où effacer le premier plan
 * et où se trouve le combat principal. Calcul pur, sans PixiJS.
 */
const BIN = 90;
/** Demi-largeur d'un combat, en tranches. */
const REACH = 4;
/** Un combat s'oublie en quelques secondes. */
const FADE = 0.75;
/** Chaleur minimale d'un groupe pour parler de combat. */
const QUIET = 0.9;

export interface Hotspot {
  x: number;
  /** Demi-largeur du combat, en px-monde. */
  spread: number;
  /** 0..1 */
  power: number;
}

export class Heat {
  private raw: Float32Array;
  /** Version lissée dans l'espace et le temps, 0..1 : c'est elle qu'on affiche. */
  private shown: Float32Array;
  private sums: Float32Array;

  constructor(private width: number) {
    const n = Math.ceil(width / BIN) + 1;
    this.raw = new Float32Array(n);
    this.shown = new Float32Array(n);
    this.sums = new Float32Array(n);
  }

  add(x: number, amount: number): void {
    const f = Math.max(0, Math.min(this.raw.length - 1.001, x / BIN));
    const i = Math.floor(f);
    this.raw[i]! += amount * (1 - (f - i));
    this.raw[i + 1]! += amount * (f - i);
  }

  update(dt: number): void {
    const { raw, shown, sums } = this;
    const n = raw.length;
    const keep = Math.exp(-FADE * dt);
    const ease = 1 - Math.exp(-5 * dt);
    let sum = 0;
    for (let i = 0; i < REACH && i < n; i++) sum += raw[i]!;
    for (let i = 0; i < n; i++) {
      // Somme glissante sur la largeur d'un combat.
      if (i + REACH < n) sum += raw[i + REACH]!;
      if (i - REACH - 1 >= 0) sum -= raw[i - REACH - 1]!;
      sums[i] = sum;
      const near = raw[i]! + 0.6 * ((raw[i - 1] ?? 0) + (raw[i + 1] ?? 0)) + 0.25 * ((raw[i - 2] ?? 0) + (raw[i + 2] ?? 0));
      shown[i]! += (Math.min(1, near * 0.8) - shown[i]!) * ease;
    }
    for (let i = 0; i < n; i++) raw[i]! *= keep;
  }

  /** Chaleur affichée en x, 0..1. */
  at(x: number): number {
    const f = x / BIN;
    if (f < 0 || f > this.shown.length - 1) return 0;
    const i = Math.min(this.shown.length - 2, Math.floor(f));
    return this.shown[i]! + (this.shown[i + 1]! - this.shown[i]!) * (f - i);
  }

  /**
   * Combat principal. `favor` pèse chaque endroit : celui qu'on suivait déjà et ceux à l'image passent d'abord,
   * sinon le projecteur sauterait d'un combat à l'autre.
   */
  hottest(favor: (x: number) => number = () => 1): Hotspot | null {
    const { raw, sums } = this;
    let best = -1;
    let top = 0;
    for (let i = 0; i < sums.length; i++) {
      const v = sums[i]! * favor(i * BIN);
      if (v > top) {
        top = v;
        best = i;
      }
    }
    if (best < 0 || sums[best]! < QUIET) return null;
    let mass = 0;
    let mean = 0;
    let far = 0;
    const lo = Math.max(0, best - REACH);
    const hi = Math.min(raw.length - 1, best + REACH);
    for (let i = lo; i <= hi; i++) {
      mass += raw[i]!;
      mean += raw[i]! * i;
    }
    if (mass <= 0) return null;
    mean /= mass;
    for (let i = lo; i <= hi; i++) far += raw[i]! * (i - mean) ** 2;
    return { x: Math.min(this.width, mean * BIN), spread: Math.max(150, 1.7 * BIN * Math.sqrt(far / mass)), power: Math.min(1, sums[best]! / 6) };
  }
}
