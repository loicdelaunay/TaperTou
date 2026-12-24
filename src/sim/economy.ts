import type { PlayerState, SimState, Team } from './types';
import { AID, TICK_RATE, TRICKLE_XP } from './constants';
import { type Ctx, byTurn } from './ctx';
import { AGES } from './data/ages';
import { getUnit } from './data/index';
import { grantXp } from './fight';
import { hasFlag } from './mods';
import { incomePerSec, popCap, popUsed } from './queries';
import { chance } from './rng';
import { bringIn, refreshPlayer } from './state';

/** Santé moyenne des vraies bases d'une équipe, ou -1 si elle n'en a pas (portails, hordes). */
function health(s: SimState, team: Team): number {
  const list = s.players.filter((p) => p.team === team && !p.base.portal && p.controller.kind !== 'horde');
  return list.length ? list.reduce((n, p) => n + p.base.hp / p.base.maxHp, 0) / list.length : -1;
}

export function tickEconomy(c: Ctx): void {
  const s = c.s;
  if (s.tick % TICK_RATE === 0) {
    const h = [health(s, 0), health(s, 1)] as const;
    for (const p of s.players) p.aid = h[0] < 0 || h[1] < 0 ? 0 : AID * Math.max(0, h[p.team === 0 ? 1 : 0] - h[p.team]);
  }
  for (const p of byTurn(c, s.players)) {
    if (p.controller.kind === 'horde') continue;
    for (let i = 0; i < 3; i++) if (p.powers[i]! > 0) p.powers[i]!--;
    if (p.champion.status === 'dead' && --p.champion.t <= 0) p.champion.status = 'ready';
    if (!p.alive) continue;

    const inc = incomePerSec(p) / TICK_RATE;
    p.gold += inc;
    p.stats.goldEarned += inc;
    if (hasFlag(p, 'goldInterest') && s.tick % (5 * TICK_RATE) === 0) {
      const g = Math.min(p.gold * 0.025, incomePerSec(p) * 1.5);
      p.gold += g;
      p.stats.goldEarned += g;
    }
    grantXp(c, p, (TRICKLE_XP * AGES[p.age]!.costMul) / TICK_RATE);

    if (p.evolving && --p.evolving.t <= 0) evolveNow(c, p);
    if (p.research && --p.research.t <= 0) {
      const id = p.research.tech;
      p.research = null;
      p.techs.push(id);
      p.stats.techs++;
      refreshPlayer(s, p);
      c.ev.push({ k: 'research', player: p.id, tech: id, done: true });
    }
    tickQueue(c, p);
  }
}

function evolveNow(c: Ctx, p: PlayerState): void {
  p.evolving = null;
  p.age = Math.min(5, p.age + 1) as PlayerState['age'];
  p.stats.ageAt[p.age] = c.s.tick;
  refreshPlayer(c.s, p);
  // L'évolution remet aussi la base d'aplomb.
  p.base.hp = Math.min(p.base.maxHp, p.base.hp + p.base.maxHp * 0.12);
  c.ev.push({ k: 'evolve', player: p.id, age: p.age });
}

function tickQueue(c: Ctx, p: PlayerState): void {
  const q = p.queue[0];
  if (!q) return;
  if (q.t > 0) q.t--;
  if (q.t > 0) return;
  // Prête, mais elle attend à la porte tant que la population est au maximum.
  const def = getUnit(q.def);
  if (popUsed(c.s, p) + def.pop > popCap(c.s, p)) return;
  p.queue.shift();
  release(c, p, q.def, q.role === 'champion');
  p.stats.trained++;
  // Un jumeau est un cadeau : il peut dépasser la population maximale d'une unité.
  const lucky = q.role !== 'champion' && q.role !== 'giant';
  if (lucky && ((hasFlag(p, 'twins') && chance(c.s, 0.1)) || (hasFlag(p, 'extraUnit') && chance(c.s, 0.12)))) release(c, p, q.def, false);
}

function release(c: Ctx, p: PlayerState, defId: string, champion: boolean): void {
  const u = bringIn(c, p, defId, { muster: true, ...(champion ? { level: p.champion.level } : {}) });
  if (!champion) return;
  u.xp = Math.max(u.xp, p.champion.xp);
  p.champion.status = 'alive';
  p.champion.unit = u.id;
}
