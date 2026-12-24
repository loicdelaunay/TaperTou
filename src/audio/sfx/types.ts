import type { Pcm, Rng } from '../dsp/core';

/** Recette d'un bruitage. */
export interface Recipe {
  /** Nombre de variantes : la banque ne joue jamais deux fois de suite la même. */
  n: number;
  /** Force ressentie visée, en dB (voir finish). -14 par défaut. */
  loud?: number;
  make: (r: Rng, variant: number) => Pcm;
}

export const recipe = (n: number, make: Recipe['make'], loud?: number): Recipe => (loud === undefined ? { n, make } : { n, make, loud });
