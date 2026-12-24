import type { AiMemory, PlayerCommand, PlayerState, SimState } from '../types';
import { PACE, TICK_RATE } from '../constants';
import type { Ctx } from '../ctx';
import { execute } from '../commands';
import { check } from '../queries';
import { rand } from '../rng';
import { type Talent, type Temper, TALENTS, TEMPERS } from './profiles';
import type { Outlook } from './army';
import { type Foe, recall, type Scout } from './scout';

/**
 * Chaque pièce gagnée est promise à une bourse : la prochaine vague, la croissance, la défense ou l'âge
 * suivant. Une bourse assez avancée peut acheter avec l'or des autres et passer en négatif : l'or ne dort
 * pas dans quatre tirelires à moitié pleines. La somme des bourses suit toujours l'or réel.
 */
export const PURSES = ['army', 'grow', 'def', 'age'] as const;
export type Purse = (typeof PURSES)[number];

/** Tout ce dont une réflexion a besoin. Jeté à la fin du tick : la mémoire, elle, est dans `ai`. */
export interface Mind {
  c: Ctx;
  s: SimState;
  p: PlayerState;
  ai: AiMemory;
  /** Raccourci vers ai.vars. */
  v: Record<string, number>;
  talent: Talent;
  temper: Temper;
  sc: Scout;
  /** Commandes encore possibles pendant cette réflexion. */
  clicks: number;
  /** Prix d'un fantassin type à mon âge : l'échelle de toutes les sommes. */
  gold: number;
  /** Revenu moyen récent, primes comprises, par seconde. */
  income: number;
  /** Calculés une seule fois par réflexion, et seulement si on en a besoin (voir foesOf et outlook). */
  foes: Foe[] | null;
  view: Outlook | null;
}

export function makeMind(c: Ctx, p: PlayerState, ai: AiMemory, sc: Scout): Mind {
  const ctl = p.controller;
  const talent = TALENTS[ctl.kind === 'ai' ? ctl.difficulty : 'normal'];
  const temper = TEMPERS[ctl.kind === 'ai' ? ctl.personality : 'balanced'];
  return {
    c, s: c.s, p, ai, v: ai.vars, talent, temper, sc, clicks: talent.clicks, gold: sc.one,
    income: Math.max(1, ai.vars.income ?? 0), foes: null, view: null,
  };
}

/** Armée ennemie attendue, mémoire comprise. */
export const foesOf = (m: Mind): Foe[] => (m.foes ??= recall(m.s, m.p, m.sc, m.v));

export const purse = (m: Mind, k: Purse): number => m.v[k] ?? 0;
/** Or disponible pour un achat ordinaire : ni promis à l'âge suivant ou à la vague en cours, ni oublié dans un tiroir. */
export const spare = (m: Mind): number => m.p.gold - m.ai.save - (m.v.owed ?? 0) - (m.v.drawer ?? 0);

/** Passe la commande si elle est possible. Aucun refus n'est jamais provoqué : on vérifie d'abord. */
export function act(m: Mind, cmd: PlayerCommand): boolean {
  if (m.clicks <= 0 || check(m.s, m.p, cmd)) return false;
  m.clicks--;
  return execute(m.c, m.p, cmd);
}

/** Achète au compte d'une bourse, avec l'or disponible. `priority` : ignore l'or mis de côté. */
export function buy(m: Mind, cmd: PlayerCommand, cost: number, from: Purse, priority = false): boolean {
  if ((priority ? m.p.gold : spare(m)) < cost || !act(m, cmd)) return false;
  m.v[from] = purse(m, from) - cost;
  return true;
}

export interface Goals {
  /** Montant utile dans chaque bourse ; le surplus va ailleurs. */
  cap: Record<Purse, number>;
  weight: Record<Purse, number>;
}

/** Dette maximale d'une bourse, en fantassins : au-delà, on efface. */
const DEBT = 2;

/** Promet aux bourses l'or gagné depuis la dernière réflexion. */
export function settle(m: Mind, g: Goals): void {
  const v = m.v;
  let pool = m.p.gold - (v.drawer ?? 0);
  for (const k of PURSES) pool -= purse(m, k);
  if (pool > 0 && m.talent.drawer > 0) {
    v.drawer = (v.drawer ?? 0) + pool * m.talent.drawer;
    pool *= 1 - m.talent.drawer;
  }
  for (const k of PURSES) {
    if (k === 'army') continue;
    // Le surplus et les grosses dettes retournent au pot commun.
    const kept = Math.min(g.cap[k], Math.max(-DEBT * m.gold, purse(m, k)));
    pool += purse(m, k) - kept;
    v[k] = kept;
  }
  for (let turn = 0; turn < 3 && pool > 0.01; turn++) {
    let sum = 0;
    for (const k of PURSES) if (purse(m, k) < g.cap[k]) sum += g.weight[k];
    if (sum <= 0) break;
    const round = pool;
    for (const k of PURSES) {
      const room = g.cap[k] - purse(m, k);
      if (room <= 0) continue;
      const put = Math.min(room, (round * g.weight[k]) / sum);
      v[k] = purse(m, k) + put;
      pool -= put;
    }
  }
  // Le reste, ou un trou (cadeau, partie reprise en main), est pour l'armée.
  v.army = purse(m, 'army') + pool;
}

/** Une bonne idée oubliée : plus fréquent chez les étourdis. */
export const forgets = (m: Mind): boolean => m.talent.slip > 0 && rand(m.s) < m.talent.slip;
/** Erreur de jugement : multiplie une note par un facteur au hasard. */
export const hunch = (m: Mind): number => 1 + m.talent.noise * (2 * rand(m.s) - 1);

/** Secondes avant la mort subite ; au-delà, investir ne sert plus à rien. */
export function timeLeft(m: Mind): number {
  if (m.s.config.mode !== 'skirmish') return 1e6;
  if (m.s.suddenDeath >= 0) return 0;
  return Math.max(0, PACE[m.s.config.pace].suddenDeath - m.s.tick / TICK_RATE);
}
