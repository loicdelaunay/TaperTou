import type { Container } from 'pixi.js';

const out = { x: 0, k: 1 };

/**
 * Abscisse à l'écran d'un point du monde et échelle, en remontant les parents. Contrairement à worldTransform, le résultat
 * est juste même si rien n'a encore été dessiné. L'objet renvoyé est réutilisé.
 */
export function toScreen(from: Container, x: number): Readonly<typeof out> {
  out.x = x;
  out.k = 1;
  for (let c: Container | null = from; c; c = c.parent) {
    out.x = out.x * c.scale.x + c.position.x;
    out.k *= c.scale.x;
  }
  return out;
}
