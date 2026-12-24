import type { Ctx } from '../ctx';
import { execute } from '../commands';
import { chance, pick, randInt } from '../rng';
import { check } from '../queries';
import type { ShopRole } from '../types';

/** IA PROVISOIRE : achète, investit et évolue sans finesse. Remplacée par la vraie IA. */
export function tickAi(c: Ctx): void {
  const s = c.s;
  for (const p of s.players) {
    if (p.controller.kind !== 'ai' || !p.alive) continue;
    if (!p.ai) p.ai = { nextThink: s.tick + 10 + randInt(s, 10), plan: '', save: 0, vars: {} };
    if (s.tick < p.ai.nextThink) continue;
    p.ai.nextThink = s.tick + 14 + randInt(s, 8);
    if (!check(s, p, { k: 'evolve' })) {
      execute(c, p, { k: 'evolve' });
      continue;
    }
    if (chance(s, 0.2) && !check(s, p, { k: 'upgradeMine' })) {
      execute(c, p, { k: 'upgradeMine' });
      continue;
    }
    if (chance(s, 0.1)) {
      const socket = p.base.sockets.findIndex((q) => !q);
      const cmd = { k: 'buildTurret', socket, turret: pick(s, ['gunner', 'mortar', 'breaker', 'control'] as const) } as const;
      if (socket >= 0 && !check(s, p, cmd)) execute(c, p, cmd);
    }
    const foes = s.units.filter((u) => u.team !== p.team);
    for (const slot of [0, 1, 2] as const) {
      if (foes.length > 4 && !check(s, p, { k: 'power', slot, x: 0 })) execute(c, p, { k: 'power', slot, x: pick(s, foes).x });
    }
    const role = pick(s, ['melee', 'melee', 'ranged', 'ranged', 'heavy', 'fast', 'special', 'giant', 'champion'] as ShopRole[]);
    if (!check(s, p, { k: 'train', role })) execute(c, p, { k: 'train', role });
  }
}
