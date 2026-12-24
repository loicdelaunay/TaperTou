import type { PlayerState, Unit } from '../types';
import { type Ctx, frontBase } from '../ctx';
import { getUnit } from '../data/index';
import { randRange } from '../rng';
import { type SpawnOptions, bringIn } from '../state';

/** Troupes ennemies en jeu en même temps ; les suivantes attendent leur tour. */
export const MAX_ALIVE = 80;

/**
 * Sort une unité par la porte de sa base. À travers un portail, elle court dans la brume, où rien ne peut la toucher
 * et où elle ne tape personne, jusqu'à la lisière.
 */
export function emerge(c: Ctx, p: PlayerState, def: string, o: SpawnOptions): Unit {
  if (!p.base.portal) return bringIn(c, p, def, o);
  const u = bringIn(c, p, def, { ...o, x: p.base.x + randRange(c.s, -30, 30) });
  u.actDur = Math.max(8, Math.ceil(Math.abs(u.x - p.base.gate) / (u.stats.speed * 1.6)));
  return u;
}

/** La base de devant vient de tomber : on se replie, pour tenir la ligne à la même distance de la suivante. */
export function fallBack(c: Ctx): void {
  const s = c.s;
  const front = frontBase(s, 0)?.base.gate;
  if (front === undefined) return;
  let lost = front;
  for (const e of c.ev) if (e.k === 'baseDown' && s.players[e.player]!.team === 0) lost = Math.max(lost, s.players[e.player]!.base.gate);
  for (const p of s.players) if (p.base.portal) p.base.portal.line -= lost - front;
}

/** Retards au départ, en secondes, pour que lents et rapides arrivent ensemble après `distance` px. */
export function stagger(defs: readonly string[], distance: number, gap: number): number[] {
  const travel = defs.map((d) => distance / getUnit(d).speed);
  const far = Math.max(0, ...travel);
  return travel.map((t, i) => far - t + i * gap);
}
