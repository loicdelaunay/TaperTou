import type { PlayerState, SimState, TechMod } from '../types';
import { POP_CAP } from '../constants';
import { type MissionFoe, getMission } from '../data/missions';
import { RACE_FIT } from '../data/races';

/** Ce que pèse l'opposition face à 1, 2 ou 3 joueurs, dans les scénarios. */
export const CROWD = [1, 1, 2.1, 3.2] as const;

/**
 * En survie, la horde meurt par paquets : à plein tarif, ses primes doubleraient l'économie et l'évolution, et
 * plus une vague serait grosse, plus elle rendrait riche.
 */
const SURVIVOR: readonly TechMod[] = [{ stat: 'bounty', op: 'mul', value: 0.5 }, { stat: 'xpGain', op: 'mul', value: 0.55 }];

/** « Ruée vers l'or » double aussi les sommes fixes : primes de siège, de vague et cadeaux de mission. */
export const windfall = (s: SimState): number => (s.config.mutators.includes('goldRush') ? 2 : 1);

/** Modificateurs imposés par le mode de jeu, ajoutés par computeMods à ceux de la race et des technologies. */
export function modeMods(s: SimState, p: PlayerState): readonly TechMod[] {
  if (s.config.mode === 'survival') {
    if (p.team === 0) return SURVIVOR;
    const fury = 1 + (s.survival?.fury ?? 0);
    return [{ stat: 'hp', op: 'mul', value: fury }, { stat: 'dmg', op: 'mul', value: fury }];
  }
  if (s.config.mode === 'skirmish') {
    const k = [s.config.pace, ...s.config.mutators].reduce((n, id) => n * (RACE_FIT[id]?.[p.race] ?? 1), 1);
    return k === 1 ? [] : [{ stat: 'hp', op: 'mul', value: k }, { stat: 'dmg', op: 'mul', value: k }];
  }
  if (!s.config.missionId) return [];
  const m = getMission(s.config.missionId);
  const team = Math.min(3, s.config.players.filter((q) => q.team === 0).length);
  if (p.team === 0) {
    return [...(m.mods ?? []), ...(m.pop === undefined ? [] : [{ stat: 'popCap', op: 'add', value: m.pop - POP_CAP[team]! } as const])];
  }
  const foe = foesFor(m.foes, team)[s.players.filter((q) => q.team === 1).indexOf(p)];
  if (!foe) return [];
  // Une base sans IA ne se renforce pas toute seule : elle est simplement plus solide face à plusieurs joueurs.
  return [...(foe.mods ?? []), ...(foe.brain === 'script' ? [{ stat: 'baseHp', op: 'mul', value: CROWD[team]! } as const] : [])];
}

/** Camps ennemis présents selon le nombre de joueurs, dans l'ordre des bases (la première est devant). */
export const foesFor = (foes: readonly MissionFoe[], team: number): MissionFoe[] => foes.filter((f) => (f.from ?? 1) <= team);
