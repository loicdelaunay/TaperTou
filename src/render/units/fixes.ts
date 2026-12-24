/**
 * Poses dessinées tournées vers la gauche alors que toute la planche regarde à droite. On les retourne au chargement.
 * Clé = unité, valeurs = index de pose (voir POSE dans src/app/assets.ts).
 */
export const MIRRORED: Readonly<Record<string, readonly number[]>> = {
  humans_2_fast: [8],
};
