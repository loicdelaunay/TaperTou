/**
 * Hasard des effets : purement visuel, sans aucun lien avec celui de la simulation. On peut le semer, pour comparer
 * deux captures du même instant.
 */
let s = (Math.random() * 4294967296) >>> 0;

export const seedFx = (seed: number): void => {
  s = seed >>> 0;
};
export function rnd(): number {
  s = (s + 0x6d2b79f5) >>> 0;
  let t = Math.imul(s ^ (s >>> 15), s | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const between = (a: number, b: number): number => a + (b - a) * rnd();
/** Dans ±x. */
export const wide = (x: number): number => (rnd() * 2 - 1) * x;
export const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
export const maybe = (p: number): boolean => rnd() < p;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
