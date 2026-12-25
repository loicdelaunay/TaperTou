import type { AgeDef } from '../types';

/**
 * Les 6 âges. hpMul / dmgMul / costMul multiplient les gabarits de rôle (templates.ts).
 * À or égal, une armée qui a un âge d'avance vaut environ 10 % de troupes en plus (mesuré avec clash, tools/balance/arena.ts).
 */
export const AGES: readonly AgeDef[] = [
  { id: 0, name: { fr: 'Préhistoire', en: 'Stone Age' }, xp: 0, gold: 0, time: 0, hpMul: 1, dmgMul: 1, costMul: 1, armor: 10, passive: 13, baseHp: 18500 },
  { id: 1, name: { fr: 'Antiquité', en: 'Antiquity' }, xp: 1300, gold: 400, time: 6, hpMul: 1.5, dmgMul: 1.48, costMul: 1.65, armor: 14, passive: 21, baseHp: 28500 },
  { id: 2, name: { fr: 'Moyen Âge', en: 'Middle Ages' }, xp: 3000, gold: 950, time: 7, hpMul: 2.25, dmgMul: 2.18, costMul: 2.7, armor: 19, passive: 37, baseHp: 37000 },
  { id: 3, name: { fr: 'Âge de la poudre', en: 'Gunpowder Age' }, xp: 6200, gold: 2000, time: 8, hpMul: 3.35, dmgMul: 3.2, costMul: 4.4, armor: 25, passive: 63, baseHp: 37500 },
  { id: 4, name: { fr: 'Âge moderne', en: 'Modern Age' }, xp: 11500, gold: 4000, time: 9, hpMul: 5, dmgMul: 4.7, costMul: 7.1, armor: 32, passive: 104, baseHp: 39000 },
  { id: 5, name: { fr: 'Âge futuriste', en: 'Future Age' }, xp: 20500, gold: 8000, time: 10, hpMul: 8.3, dmgMul: 7.3, costMul: 13.5, armor: 40, passive: 95, baseHp: 40500 },
];
