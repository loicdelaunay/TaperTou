/** Courbes et ressorts. Calcul pur. */

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Avancement 0..1 d'une étape qui commence à `from` et dure `span`. */
export const phase = (t: number, from: number, span: number): number => clamp01((t - from) / span);
export const smooth = (t: number): number => t * t * (3 - 2 * t);
export const easeIn = (t: number): number => t * t * t;
export const easeOut = (t: number): number => 1 - (1 - t) ** 3;
/** Dépasse le but puis y revient : le carton qui se déplie. */
export const pop = (t: number, over = 1.9): number => (t <= 0 ? 0 : t >= 1 ? 1 : 1 + (over + 1) * (t - 1) ** 3 + over * (t - 1) ** 2);
/** Vibration amortie : 0 avant le choc. */
export const ring = (t: number, freq: number, decay: number): number => (t <= 0 ? 0 : Math.sin(t * freq) * Math.exp(-t * decay));
/** Se rapproche d'une cible à vitesse constante. */
export const toward = (v: number, goal: number, step: number): number => (Math.abs(goal - v) <= step ? goal : v + Math.sign(goal - v) * step);

/** Ressort amorti qui revient à zéro. Le pas est découpé : une image lente ne le fait pas diverger. */
export class Spring {
  x = 0;
  v = 0;
  constructor(private readonly stiffness: number, private readonly damping: number, private readonly limit: number) {}

  kick(v: number): void {
    this.v += v;
  }
  step(dt: number): number {
    if (this.x === 0 && this.v === 0) return 0;
    const n = Math.max(1, Math.ceil(dt / 0.01));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-this.stiffness * this.x - this.damping * this.v) * h;
      this.x = clamp(this.x + this.v * h, -this.limit, this.limit);
    }
    if (Math.abs(this.x) < this.limit * 0.0008 && Math.abs(this.v) < this.limit * 0.02) this.x = this.v = 0;
    return this.x;
  }
  get still(): boolean {
    return this.x === 0 && this.v === 0;
  }
  rest(): void {
    this.x = this.v = 0;
  }
}

/* ───────── Accordéon ───────── */

/** Un bâtiment se plie en bandes horizontales, comme un livre animé. */
export const BANDS = 6;
const FLAT = (88 * Math.PI) / 180;

/**
 * Une lame verticale du bâtiment, pliée en zigzag. `open[i]` = 1 : bande debout ; 0 : couchée. Donne, pour chaque charnière,
 * sa hauteur et son avancée vers le spectateur.
 */
export class Accordion {
  readonly open = new Float32Array(BANDS).fill(1);
  /** Étirement en hauteur : le ressort dépasse, puis s'écrase. */
  stretch = 1;
  readonly height = new Float32Array(BANDS + 1);
  readonly depth = new Float32Array(BANDS + 1);
  /** Éclairage de chaque bande : elle prend la lumière quand elle regarde vers le haut. */
  readonly light = new Float32Array(BANDS).fill(1);
  flat = false;

  update(band: number): void {
    this.flat = false;
    for (let i = 0; i < BANDS; i++) {
      const a = (1 - this.open[i]!) * FLAT;
      const s = i % 2 ? -1 : 1;
      if (this.open[i] !== 1) this.flat = true;
      this.height[i + 1] = this.height[i]! + band * Math.cos(a) * this.stretch;
      this.depth[i + 1] = this.depth[i]! + s * band * Math.sin(a);
      this.light[i] = 1 - s * Math.sin(a) * 0.36;
    }
    if (this.stretch !== 1) this.flat = true;
  }

  set(v: number): void {
    this.open.fill(v);
    this.stretch = 1;
  }
}

/** Le vieux bâtiment se replie, du toit vers le sol. t : 0..1. */
export function foldAway(strips: readonly Accordion[], t: number): void {
  strips.forEach((a, s) => {
    for (let b = 0; b < BANDS; b++) a.open[b] = 1 - easeIn(phase(t, (BANDS - 1 - b) * 0.06 + s * 0.04, 0.62));
    a.stretch = 1 + 0.05 * Math.sin(Math.PI * phase(t, 0, 0.3));
  });
}

/** Durée complète du dépliage, en secondes. */
export const UNFOLD = 1.05;
const ENTRY = [0.08, 0, 0.16];

/** Le nouveau jaillit du sol, la tour du milieu d'abord, puis les ailes. t en secondes. Renvoie true tant que ça bouge. */
export function springUp(strips: readonly Accordion[], t: number): boolean {
  strips.forEach((a, s) => {
    const at = t - ENTRY[s % ENTRY.length]!;
    for (let b = 0; b < BANDS; b++) a.open[b] = pop(phase(at, b * 0.035, 0.26), 0.9);
    a.stretch = 1 + 0.13 * ring(at - 0.2, 17, 6.5);
  });
  if (t < UNFOLD) return true;
  for (const a of strips) a.set(1);
  return false;
}

/**
 * Un balancement dont la vitesse change. Il avance image par image : multiplier le temps écoulé par la vitesse du moment ferait bondir la
 * position au moindre changement, et d'autant plus loin que la partie dure.
 */
export class Beat {
  constructor(public at = 0) {}
  step(dt: number, speed: number): number {
    return (this.at += dt * speed);
  }
}
