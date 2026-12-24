/**
 * Socle de la synthèse : tampons, hasard, courbes. Tout est mono et en flottants ; aucun accès au DOM,
 * donc utilisable dans la page, dans un Worker et dans Node.
 */

/** Fréquence unique du jeu : bruitages, musique et contexte audio. Rien n'est rééchantillonné. */
export const SR = 44100;

export type Buf = Float32Array<ArrayBuffer>;
/** Un canal, ou deux pour un son large. */
export type Pcm = Buf | [Buf, Buf];

/** Valeur fixe, ou fonction du temps (s) relevée tous les STEP échantillons puis interpolée. */
export type Curve = number | ((t: number) => number);
export const STEP = 16;

export type Rng = () => number;

export const len = (seconds: number): number => Math.max(1, Math.round(seconds * SR));
export const silence = (seconds: number): Buf => new Float32Array(len(seconds));
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Décibels vers facteur de volume. */
export const db = (d: number): number => 10 ** (d / 20);
export const mtof = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Hasard reproductible (mulberry32) : un même son est identique à chaque lancement. */
export function rngOf(seed: number | string): Rng {
  let s = 0;
  if (typeof seed === 'string') for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  else s = seed >>> 0;
  s = Math.imul(s ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (r: Rng, a: number, b: number): number => a + (b - a) * r();
/** Variation autour de 1, en proportion : vary(r, 0.1) donne 0,9 à 1,1. */
export const vary = (r: Rng, amount: number): number => 1 + (r() * 2 - 1) * amount;
export const pickOf = <T>(r: Rng, list: readonly T[]): T => list[Math.floor(r() * list.length)] as T;

/* ───────────────────────── Courbes ───────────────────────── */

/** Chute (ou montée) exponentielle de a vers b ; `t60` = temps pour parcourir 99,9 % du chemin. */
export const drop = (a: number, b: number, t60: number) => (t: number): number => b + (a - b) * Math.exp((-6.9 * t) / t60);

/** Glissement géométrique de a à b en `dur` secondes : régulier à l'oreille pour une hauteur. */
export const glide = (a: number, b: number, dur: number) => (t: number): number => a * (b / a) ** clamp(t / dur, 0, 1);

/** Ligne brisée : [temps, valeur], ... Valeurs constantes avant le premier point et après le dernier. */
export function points(...p: readonly (readonly [number, number])[]): (t: number) => number {
  return (t) => {
    if (t <= p[0]![0]) return p[0]![1];
    for (let i = 1; i < p.length; i++) {
      const b = p[i]!;
      if (t > b[0]) continue;
      const a = p[i - 1]!;
      return lerp(a[1], b[1], (t - a[0]) / Math.max(1e-6, b[0] - a[0]));
    }
    return p[p.length - 1]![1];
  };
}

/** Cloche asymétrique, 0 aux bords et 1 à `peak` (s). C'est la forme d'un geste : élan, passage, fin. */
export const bell = (dur: number, peak: number, sharp = 2) => (t: number): number => {
  if (t <= 0 || t >= dur) return 0;
  const x = t < peak ? t / peak : (dur - t) / (dur - peak);
  return (0.5 - 0.5 * Math.cos(Math.PI * x)) ** sharp;
};

/** Relevé d'une courbe, échantillon par échantillon. */
export function trace(c: Curve, n: number): Buf {
  const out = new Float32Array(n);
  if (typeof c === 'number') return out.fill(c);
  let a = c(0);
  for (let i = 0; i < n; i += STEP) {
    const b = c((i + STEP) / SR);
    const k = (b - a) / STEP;
    const end = Math.min(n, i + STEP);
    for (let j = i; j < end; j++) out[j] = a + k * (j - i);
    a = b;
  }
  return out;
}

/* ───────────────────────── Assemblage ───────────────────────── */

/** Ajoute `src` dans `dst` à partir de `at` secondes. Ce qui dépasse est ignoré. */
export function mix(dst: Buf, src: Buf, at = 0, gain = 1): Buf {
  const o = Math.round(at * SR);
  const from = Math.max(0, -o);
  const to = Math.min(src.length, dst.length - o);
  for (let i = from; i < to; i++) dst[i + o]! += src[i]! * gain;
  return dst;
}

/** Superpose des couches [son, départ (s), gain] dans un tampon de `dur` secondes. */
export function stack(dur: number, ...layers: readonly (readonly [Buf, number, number])[]): Buf {
  const out = silence(dur);
  for (const [b, at, g] of layers) mix(out, b, at, g);
  return out;
}

export function gain(b: Buf, c: Curve): Buf {
  if (typeof c === 'number') for (let i = 0; i < b.length; i++) b[i]! *= c;
  else {
    const g = trace(c, b.length);
    for (let i = 0; i < b.length; i++) b[i]! *= g[i]!;
  }
  return b;
}

export const reversed = (b: Buf): Buf => b.slice().reverse();

/**
 * Sème `count` petits sons entre `from` et `to` secondes : gravats, maillons, osselets, pièces.
 * `make` reçoit la position 0..1 dans la chute ; `bias` > 1 regroupe les grains au début.
 */
export function scatter(
  dst: Buf, r: Rng, count: number, from: number, to: number, make: (u: number, i: number) => Buf, level: (u: number) => number, bias = 1,
): Buf {
  const n = Math.round(count);
  for (let i = 0; i < n; i++) {
    const u = ((i + r()) / n) ** bias;
    mix(dst, make(u, i), lerp(from, to, u), level(u) * between(r, 0.6, 1));
  }
  return dst;
}
