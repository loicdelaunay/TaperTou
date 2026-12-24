import type { AgeDef } from '../types';

/**
 * Les 6 âges. hpMul / dmgMul / costMul multiplient les gabarits de rôle (templates.ts).
 * Un âge d'avance rend une unité environ 20 % plus rentable, sans parler du blindage.
 */
export const AGES: readonly AgeDef[] = [
  { id: 0, name: { fr: 'Préhistoire', en: 'Stone Age' }, xp: 0, gold: 0, time: 0, hpMul: 1, dmgMul: 1, costMul: 1, armor: 6, passive: 5, baseHp: 6000 },
  { id: 1, name: { fr: 'Antiquité', en: 'Antiquity' }, xp: 420, gold: 260, time: 6, hpMul: 1.42, dmgMul: 1.4, costMul: 1.65, armor: 14, passive: 7.5, baseHp: 9000 },
  { id: 2, name: { fr: 'Moyen Âge', en: 'Middle Ages' }, xp: 1100, gold: 620, time: 7, hpMul: 2.0, dmgMul: 1.95, costMul: 2.7, armor: 26, passive: 11, baseHp: 13500 },
  { id: 3, name: { fr: 'Âge de la poudre', en: 'Gunpowder Age' }, xp: 2500, gold: 1350, time: 8, hpMul: 2.85, dmgMul: 2.75, costMul: 4.5, armor: 42, passive: 16.5, baseHp: 20000 },
  { id: 4, name: { fr: 'Âge moderne', en: 'Modern Age' }, xp: 5400, gold: 2900, time: 9, hpMul: 4.05, dmgMul: 3.85, costMul: 7.4, armor: 64, passive: 25, baseHp: 30000 },
  { id: 5, name: { fr: 'Âge futuriste', en: 'Future Age' }, xp: 11500, gold: 6200, time: 10, hpMul: 5.75, dmgMul: 5.4, costMul: 12.2, armor: 95, passive: 37, baseHp: 45000 },
];
