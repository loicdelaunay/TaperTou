import type { Team } from './types';
import { OUTPOST_RADIUS, TICK_RATE } from './constants';
import { type Ctx, eachNear, touchable } from './ctx';
import { strikeUnit } from './fight';
import { hasFlag } from './mods';
import { AGES } from './data/ages';

/** Secondes pour capturer un avant-poste neutre avec une seule unité. */
const CAPTURE = 7;

export function tickOutposts(c: Ctx): void {
  const s = c.s;
  s.outposts.forEach((o, index) => {
    const n: [number, number] = [0, 0];
    let prey = -1;
    let near = 1e9;
    eachNear(c, o.x, 65, OUTPOST_RADIUS, (u, d) => {
      if (!touchable(u)) return;
      n[u.team]++;
      if (o.owner >= 0 && u.team !== o.owner && d < near) {
        near = d;
        prey = u.id;
      }
    });
    if ((n[0] > 0) !== (n[1] > 0)) {
      const team: Team = n[0] > 0 ? 0 : 1;
      const step = (1 + 0.15 * Math.min(6, n[team] - 1)) / (CAPTURE * TICK_RATE);
      o.prog = Math.max(-1, Math.min(1, o.prog + (team === 0 ? -step : step)));
      if (o.owner >= 0 && o.owner !== team && (team === 0 ? o.prog <= 0 : o.prog >= 0)) {
        o.owner = -1;
        c.ev.push({ k: 'outpost', index, team: -1, x: o.x });
      }
      if (o.owner !== team && Math.abs(o.prog) >= 1) {
        o.owner = team;
        c.ev.push({ k: 'outpost', index, team, x: o.x });
      }
    }
    if (o.owner < 0) return;
    const owner = o.owner as Team;
    // Revenu, versé en une fois toutes les 5 secondes pour être visible
    if (s.tick % (5 * TICK_RATE) === 0) {
      for (const p of s.players) {
        if (p.team !== owner || !p.alive) continue;
        const g = AGES[p.age]!.passive * p.mods.goldPassive * 0.28 * 5 * (hasFlag(p, 'outpostPlus') ? 2 : 1);
        if (g <= 0) continue;
        p.gold += g;
        p.stats.goldEarned += g;
        c.ev.push({ k: 'gold', player: p.id, amount: Math.round(g), x: o.x, y: 65, why: 'outpost' });
      }
    }
    // Petite garnison qui tire sur les intrus
    if (o.cd > 0) o.cd--;
    if (o.cd <= 0 && prey >= 0) {
      const t = c.byId.get(prey);
      if (t) {
        let age = 0;
        for (const p of s.players) if (p.team === owner) age = Math.max(age, p.age);
        const a = AGES[age]!;
        o.cd = TICK_RATE;
        c.ev.push({ k: 'beam', src: -1, player: -1, socket: index, fx: age >= 4 ? 'laser' : age >= 3 ? 'musket' : 'arrow', x: o.x, y: 65, z: 150, tx: t.x, ty: t.y, tz: 40 });
        strikeUnit(c, t, {
          owner: -1, team: owner, src: null, dmg: 11 * a.dmgMul, type: 'pierce', pen: a.armor * 0.5, crit: 0, critMult: 1, how: 'area',
          fx: age >= 4 ? 'laser' : age >= 3 ? 'musket' : 'arrow', dir: t.x >= o.x ? 1 : -1, knock: 0, structMul: 1, hunter: 1, by: 'outpost',
        });
      }
    }
  });
}
