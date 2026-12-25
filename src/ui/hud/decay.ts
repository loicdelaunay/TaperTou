import { PACE, TICK_RATE, wearOf, type SimState } from '../../sim/index';

/** Usure des bases et mort subite, telles que l'interface les raconte. Hors escarmouche, le temps n'abîme rien. */

/** Part du chemin vers la mort subite à partir de laquelle ça devient sérieux : l'horloge le dit, un avis aussi. */
export const LAST_ACT = 0.75;

export interface Decay {
  /** Par combien sont multipliés en ce moment les dégâts faits aux murs et aux bases. */
  wear: number;
  /** Tick où la mort subite commence, ou a commencé. */
  at: number;
  /** Chemin parcouru jusque-là, de 0 à 1. */
  share: number;
}

export function decayOf(s: SimState): Decay | null {
  if (s.config.mode !== 'skirmish') return null;
  const at = s.suddenDeath >= 0 ? s.suddenDeath : PACE[s.config.pace].suddenDeath * TICK_RATE;
  return { wear: wearOf(s), at, share: Math.min(1, s.tick / at) };
}
