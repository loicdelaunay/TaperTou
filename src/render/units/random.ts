/** Hasard reproductible : une même graine donne toujours le même pantin, le même pli, la même déchirure. Renvoie 0..1. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Rampe douce de 0 à 1 entre a et b. */
export const ramp = (v: number, a: number, b: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Arrivée avec dépassement, comme un pli qui claque : 0 -> 1, avec un pic au-dessus de 1. */
export const overshoot = (t: number, s = 1.7): number => {
  const u = clamp(t) - 1;
  return 1 + u * u * ((s + 1) * u + s);
};
