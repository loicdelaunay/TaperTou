import { describe, expect, it } from 'vitest';
import { TURRET_TYPES, dirOf, step, type AgeId, type RaceId, type SimState, type Team } from '../../src/sim/index';
import { makeCtx } from '../../src/sim/ctx';
import { castPower } from '../../src/sim/powers';
import { advance } from '../../src/sim/step';
import { arena, command, def, mid, place } from './core-harness';

const RACES: RaceId[] = ['humans', 'reptiles', 'machines', 'undead'];
const ROLES = ['melee', 'melee', 'ranged', 'ranged', 'heavy', 'fast', 'special', 'giant'] as const;

/** Une mêlée devant la base de droite : troupes des deux camps, murs, pièges et tourelles. */
function battle(left: RaceId, right: RaceId, seed: number): SimState {
  const s = arena({ races: [left, right], seed, startAge: (seed % 6) as AgeId });
  const at = mid(s) + ((seed % 3) - 1) * 750;
  for (let i = 0; i < 24; i++) {
    const team = (i % 2) as Team;
    const id = `${team === 0 ? left : right}_${seed % 6}_${ROLES[(i >> 1) % ROLES.length]}`;
    const u = place(s, team, id, at - dirOf(team) * (150 + 14 * i), { y: 10 + ((i * 47) % 110), level: 1 + (i % 4) });
    u.scd = u.scd.map((_, k) => 10 * k + i);
  }
  for (const p of s.players) {
    p.gold = 1e6;
    p.base.sockets = TURRET_TYPES.slice(0, 3).map((type) => ({ type, age: p.age, cd: 0, tid: -1, aim: 0, spent: 0 }));
  }
  step(s, [0, 1].flatMap((id) => [command(id, { k: 'upgradeWall' }), command(id, { k: 'upgradeTrap' })]));
  return s;
}

/** La même position vue dans un miroir : les camps, les sens et les propriétaires sont échangés. */
function mirror(s: SimState, m: SimState): SimState {
  m.rng = s.rng;
  m.nextId = s.nextId;
  m.tick = s.tick;
  m.units = structuredClone(s.units).map((u) => ({
    ...u, x: s.width - u.x, vx: -u.vx, face: -u.face as 1 | -1, team: (1 - u.team) as Team, owner: 1 - u.owner,
  }));
  m.players.forEach((p, i) => {
    const q = structuredClone(s.players[1 - i]!);
    p.base.wall = q.base.wall;
    p.base.trap = q.base.trap;
    p.base.sockets = q.base.sockets;
    p.stats = q.stats;
  });
  return m;
}

/** Les arrondis d'un miroir (largeur - x) grossissent à chaque bousculade ; une vraie préférence de camp se voit tout de suite. */
const DUST = 1e-3;

/** Premier écart entre une bataille et son reflet, ou null. */
function diverges(a: SimState, b: SimState): string | null {
  if (a.units.length !== b.units.length) return `effectifs ${a.units.length} / ${b.units.length}`;
  const other = new Map(b.units.map((u) => [u.id, u]));
  for (const u of a.units) {
    const v = other.get(u.id);
    if (!v) return `unité ${u.id} (${u.def}) absente du reflet`;
    if (u.act !== v.act || u.tk !== v.tk || u.tid !== (u.tk > 1 ? 1 - v.tid : v.tid)) return `unité ${u.id} (${u.def}) : ${u.act}/${u.tid} contre ${v.act}/${v.tid}`;
    if (Math.abs(u.x + v.x - a.width) > DUST || Math.abs(u.y - v.y) > DUST || Math.abs(u.hp - v.hp) > DUST) {
      return `unité ${u.id} (${u.def}) : x ${u.x} contre ${a.width - v.x}, pv ${u.hp} contre ${v.hp}`;
    }
  }
  if (Math.abs(a.outposts[0]!.prog + b.outposts[0]!.prog) > 1e-9) return 'avant-poste';
  for (const k of [0, 1]) {
    const p = a.players[k]!;
    const q = b.players[1 - k]!;
    if (Math.abs(p.base.hp - q.base.hp) > DUST || Math.abs(p.base.wall.hp - q.base.wall.hp) > DUST) return `base du joueur ${k}`;
  }
  return null;
}

describe('équité entre les deux camps', () => {
  /*
   * On joue une bataille et son reflet avec le même hasard, en inversant le tirage « qui commence ». Si une seule
   * règle dépend du côté (sens de parcours, égalité tranchée par la gauche, signe oublié), les deux divergent.
   */
  it.each(RACES.map((r, i) => [r, RACES[(i + 1) % 4]!] as const))('une bataille %s contre %s et son reflet restent identiques', (left, right) => {
    for (let seed = 1; seed <= 4; seed++) {
      const s = battle(left, right, seed);
      const m = mirror(s, arena({ races: [right, left], startAge: (seed % 6) as AgeId }));
      for (let t = 0; t < 480; t++) {
        const first = (Math.imul(t + seed, 2654435761) >>> 31) as Team;
        const c = makeCtx(s, first);
        const cm = makeCtx(m, first === 0 ? 1 : 0);
        if (t % 90 === 30) {
          const slot = ((t / 30) % 3) as 0 | 1 | 2;
          for (const id of [0, 1]) {
            const x = (s.units[id] ?? s.outposts[0]!).x;
            castPower(c, s.players[id]!, slot, x);
            castPower(cm, m.players[1 - id]!, slot, s.width - x);
          }
        }
        advance(c, []);
        advance(cm, []);
        const diff = diverges(s, m);
        if (diff) throw new Error(`graine ${seed}, tick ${t} : ${diff}`);
      }
    }
  });

  /*
   * Deux armées identiques, posées en alternance comme deux joueurs qui produisent au même rythme. C'est l'ordre
   * d'action qui est jugé ici : la moindre priorité donnée au plus petit id fait basculer les duels.
   */
  const fighter = def({ hp: 100, crit: 0.08, dodge: 0.03, weapon: { dmg: 20, knock: 45 } });
  const archer = def({
    hp: 60, speed: 74, radius: 20, crit: 0.1, dodge: 0.04, role: 'ranged', melee: { dmg: 9, type: 'blunt', range: 22 },
    weapon: { kind: 'projectile', type: 'pierce', dmg: 15, range: 310, cooldown: 1.45, windup: 0.4, projSpeed: 640 },
  });
  it.each([
    ['en duel', [fighter], 500],
    ['en groupe', [fighter, fighter, fighter, archer, archer], 200],
  ] as const)('à armes égales, chaque camp gagne une fois sur deux (%s)', (_, army, games) => {
    let left = 0;
    let done = 0;
    for (let seed = 0; seed < games; seed++) {
      const s = arena({ seed: seed * 7919 + 13 });
      s.outposts = [];
      s.nextId = 1 + (seed % 4);
      army.forEach((id, i) => {
        for (const team of [0, 1] as const) place(s, team, id, mid(s) - dirOf(team) * (120 + 60 * i), { y: 20 + 22 * i });
      });
      while (s.tick < 1500 && s.units.some((u) => u.team === 0) && s.units.some((u) => u.team === 1)) step(s);
      const n0 = s.units.filter((u) => u.team === 0).length;
      const n1 = s.units.length - n0;
      if (n0 === n1) continue;
      done++;
      if (n0 > n1) left++;
    }
    expect(done).toBeGreaterThan(games * 0.95);
    // Quatre écarts-types : un tirage honnête ne sort pratiquement jamais de là.
    expect(Math.abs(left / done - 0.5)).toBeLessThan(4 * Math.sqrt(0.25 / done));
  });
});
