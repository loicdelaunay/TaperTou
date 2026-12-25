import { describe, expect, it } from 'vitest';
import {
  AGES, MINE_BASE_INCOME, QUEUE_MAX, TECH_BY_ID, WALL_TIME, check, createMatch, evolveInfo, incomePerSec, mineCost, popCap, popGain, popUsed, roleUpgradeCost, techCost, techTicks,
  trainTicks, trapCost, turretCost, turretRefund, turretUpgradeCost, unitCost, wallCost, wallHpAt,
  type PlayerState, type SimState,
} from '../../src/sim/index';
import { RACE_FIT } from '../../src/sim/data/races';
import { grantXp, strikeUnit } from '../../src/sim/fight';
import { arena, blow, config, ctx, dummy, mean, mid, order, pick, place, run, until, waitFor } from './core-harness';

const rich = (s: SimState, id = 0, gold = 1e6): PlayerState => {
  const p = s.players[id]!;
  p.gold = gold;
  return p;
};
/** Or dépensé par une commande, sans le revenu du tick. */
const spent = (s: SimState, p: PlayerState, run_: () => void): number => {
  const before = p.gold;
  const earned = p.stats.goldEarned;
  run_();
  return before + (p.stats.goldEarned - earned) - p.gold;
};

describe('revenus', () => {
  it('revenu régulier et mine, au centime près', () => {
    const s = arena();
    const p = rich(s, 0, 200);
    order(s, 0, { k: 'upgradeMine' });
    expect(p.mine).toBe(1);
    const { gold } = p;
    run(s, 100);
    expect(p.gold - gold).toBeCloseTo(incomePerSec(p) * 5, 6);
    expect(incomePerSec(p)).toBeCloseTo((AGES[0]!.passive + MINE_BASE_INCOME) * 1.12, 6);
  });

  it('l’expérience goutte, et plus vite pour celui qui a pris du retard', () => {
    const s = arena();
    const [p, q] = s.players as [PlayerState, PlayerState];
    grantXp(ctx(s), p, 100);
    expect(p.xp).toBe(100);
    q.age = 2;
    grantXp(ctx(s), p, 100);
    expect(p.xp).toBeCloseTo(260, 6);
    grantXp(ctx(s), q, 100);
    expect(q.xp).toBe(100);
    grantXp(ctx(s), p, -5);
    expect(p.xp).toBeCloseTo(260, 6);
  });

  it('en équipe, les alliés vivants touchent un quart de l’expérience de combat', () => {
    const s = arena({ size: 3 });
    const kill = (): void => void strikeUnit(ctx(s), place(s, 3, dummy(), mid(s)), blow(null, { dmg: 1e6 }));
    kill();
    expect(s.players.slice(0, 3).map((p) => p.xp)).toEqual([37.5, 6.25, 6.25]);
    s.players[1]!.alive = false;
    kill();
    expect(s.players.slice(0, 3).map((p) => p.xp)).toEqual([75, 6.25, 18.75]);
  });

  it('les troupes d’un éliminé rapportent à ses alliés encore debout', () => {
    const s = arena({ size: 3 });
    const [, gone] = s.players as [PlayerState, PlayerState];
    gone.alive = false;
    const orphan = place(s, 1, dummy(), mid(s) - 60);
    const before = s.players.map((p) => ({ gold: p.gold, xp: p.xp }));
    strikeUnit(ctx(s), place(s, 3, dummy(), mid(s)), blow(orphan, { dmg: 1e6 }));
    const [a, b, c] = [0, 1, 2].map((i) => ({ gold: s.players[i]!.gold - before[i]!.gold, xp: s.players[i]!.xp - before[i]!.xp }));
    expect(b).toEqual({ gold: 0, xp: 0 });
    expect(a!.gold).toBeGreaterThan(5);
    expect(a).toEqual(c);
    expect(a!.xp * 2).toBeCloseTo(50, 6);
    // Sa propre mort instruit aussi les survivants.
    const { xp } = s.players[0]!;
    strikeUnit(ctx(s), orphan, blow(null, { owner: 3, team: 1, dmg: 1e6 }));
    expect(s.players[0]!.xp - xp).toBeCloseTo(15, 6);
  });
});

describe('rythmes', () => {
  it('les correctifs des races restent petits, n’avantagent personne en moyenne et ne servent qu’en escarmouche', () => {
    for (const [name, fit] of Object.entries(RACE_FIT)) {
      expect(mean(Object.values(fit)), name).toBeCloseTo(1, 1.7);
      for (const k of Object.values(fit)) expect(Math.abs(k - 1), name).toBeLessThan(0.1);
    }
    for (const p of arena({ races: ['machines', 'undead'], pace: 'fast', mutators: ['goldRush'] }).players) {
      const k = RACE_FIT.fast![p.race] * RACE_FIT.goldRush![p.race];
      expect(p.mods.role.melee.hp).toBeCloseTo(k, 9);
      expect(p.mods.role.giant.dmg).toBeCloseTo(k, 9);
    }
    expect(arena({ races: ['machines'] }).players[0]!.mods.role.melee.hp).toBe(1);
    const solo = config({ races: ['undead'], pace: 'epic' });
    solo.players.pop();
    expect(createMatch({ ...solo, mode: 'survival' }).players[0]!.mods.role.melee.hp).toBe(1);
  });
});

describe('production', () => {
  it('un clic, une unité : payée tout de suite, produite dans l’ordre, au bon moment', () => {
    const s = arena();
    const p = rich(s);
    const cost = unitCost(p, 'melee') + unitCost(p, 'heavy');
    expect(spent(s, p, () => order(s, 0, { k: 'train', role: 'melee' }, { k: 'train', role: 'heavy' }))).toBeCloseTo(cost, 6);
    expect(p.queue.map((q) => q.role)).toEqual(['melee', 'heavy']);
    const [a, b] = [trainTicks(p, 'melee'), trainTicks(p, 'heavy')];
    expect(pick(waitFor(s, 'spawn'), 'spawn')).toMatchObject([{ def: 'humans_0_melee', owner: 0 }]);
    expect(s.tick).toBe(a);
    waitFor(s, 'spawn');
    expect(s.tick).toBe(a + b);
    expect(p.stats.trained).toBe(2);
    expect(p.stats.goldSpent).toBe(cost);
  });

  it('la file est limitée, et annuler rend exactement ce qui a été payé', () => {
    const s = arena();
    const p = rich(s);
    const ev = order(s, 0, ...Array.from({ length: QUEUE_MAX + 2 }, () => ({ k: 'train', role: 'melee' }) as const));
    expect(p.queue).toHaveLength(QUEUE_MAX);
    expect(pick(ev, 'deny').map((e) => e.reason)).toEqual(['queue', 'queue']);
    const paid = p.queue[3]!.paid;
    p.mods.role.melee.cost = 9; // le prix a changé entre-temps : on rend l'ancien
    expect(spent(s, p, () => order(s, 0, { k: 'cancel', index: 3 }))).toBeCloseTo(-paid, 6);
    expect(p.queue).toHaveLength(QUEUE_MAX - 1);
    expect(p.stats.goldSpent).toBeCloseTo(paid * (QUEUE_MAX - 1), 6);
  });

  it('à la population maximale, l’unité prête attend à la porte et sort dès qu’une place se libère', () => {
    const s = arena();
    const p = rich(s);
    const pack = Array.from({ length: 5 }, () => place(s, 0, dummy({ pop: 2 }), mid(s)));
    expect([popUsed(s, p), popCap(s, p)]).toEqual([10, 10]);
    place(s, 0, dummy({ pop: 10 }), mid(s), { life: 60 }); // un renfort de passage ne compte pas
    expect(popUsed(s, p)).toBe(10);
    order(s, 0, { k: 'train', role: 'melee' });
    expect(pick(run(s, 200), 'spawn')).toHaveLength(0);
    expect(p.queue).toMatchObject([{ t: 0 }]);
    s.units = s.units.filter((u) => u.id !== pack[0]!.id);
    expect(pick(run(s, 1), 'spawn')).toHaveLength(1);
  });

  it('dix places pour tout le monde au début, davantage à chaque âge et à chaque recherche', () => {
    for (const size of [1, 2, 3] as const) {
      const s = arena({ size });
      const p = s.players[0]!;
      let before = popCap(s, p);
      expect(before).toBe(10);
      while (p.age < 5) {
        const gain = popGain(s, p)!;
        p.age++;
        expect(popCap(s, p) - before).toBe(gain);
        expect(gain).toBeGreaterThan(0);
        before = popCap(s, p);
      }
      expect(popGain(s, p)).toBe(0);
      p.techs.push('war_1', 'economy_1');
      expect(popCap(s, p)).toBe(before + 2);
    }
  });

  it('champion : unique, revient après un délai, garde ses étoiles et coûte plus cher à chaque âge', () => {
    const s = arena();
    const p = rich(s);
    const cost = unitCost(p, 'champion');
    order(s, 0, { k: 'train', role: 'champion' });
    expect(p.champion.status).toBe('queued');
    expect(check(s, p, { k: 'train', role: 'champion' })).toBe('busy');
    order(s, 0, { k: 'cancel', index: 0 });
    expect(p.champion.status).toBe('ready');
    order(s, 0, { k: 'train', role: 'champion' });
    until(s, () => p.champion.status === 'alive');
    const hero = s.units.find((u) => u.id === p.champion.unit)!;
    expect(check(s, p, { k: 'train', role: 'champion' })).toBe('busy');
    until(s, () => hero.act === 'walk');
    Object.assign(hero, { level: 3, xp: 3, stood: true });
    strikeUnit(ctx(s), hero, blow(null, { owner: 1, team: 1, dmg: 1e7, pen: 1e6 }));
    expect(p.champion).toMatchObject({ status: 'dead', level: 3, xp: 3, unit: -1, t: 38 * 20 });
    expect(check(s, p, { k: 'train', role: 'champion' })).toBe('cooldown');
    until(s, () => p.champion.status === 'ready', 38 * 20 + 1);
    order(s, 0, { k: 'train', role: 'champion' });
    until(s, () => p.champion.status === 'alive');
    expect(s.units.find((u) => u.id === p.champion.unit)).toMatchObject({ level: 3, xp: 3 });
    p.age = 3;
    expect(unitCost(p, 'champion') / cost).toBeCloseTo(AGES[3]!.costMul, 1);
  });
});

describe('évolution et recherche', () => {
  it('évoluer coûte XP et or, prend du temps, renforce la base et ouvre des socles', () => {
    const s = arena({ startAge: 1 });
    const p = rich(s);
    const e = evolveInfo(p)!;
    expect(check(s, p, { k: 'evolve' })).toBe('xp');
    p.xp = e.xp + 50;
    p.base.hp = 1000;
    const { maxHp } = p.base;
    expect(spent(s, p, () => order(s, 0, { k: 'evolve' }))).toBeCloseTo(e.gold, 6);
    expect(p.xp).toBeLessThan(60);
    expect(check(s, p, { k: 'evolve' })).toBe('busy');
    const ev = waitFor(s, 'evolve');
    expect(pick(ev, 'evolve')).toMatchObject([{ player: 0, age: 2 }]);
    expect(s.tick).toBe(e.ticks);
    expect(p).toMatchObject({ age: 2, evolving: null });
    expect(p.stats.ageAt[2]).toBe(s.tick);
    expect(p.base.maxHp).toBe(AGES[2]!.baseHp);
    expect(p.base.hp).toBeCloseTo(1000 + (AGES[2]!.baseHp - maxHp) + AGES[2]!.baseHp * 0.12, 6);
    expect(p.base.sockets).toHaveLength(2);
    order(s, 0, { k: 'train', role: 'melee' });
    expect(p.queue[0]!.def).toBe('humans_2_melee');
  });

  it('impossible de dépasser l’âge verrouillé, et l’interface sait que c’est définitif', () => {
    const s = arena({ startAge: 2, maxAge: 2 });
    const p = rich(s);
    p.xp = 1e6;
    p.mine = 6;
    p.roleLevel.melee = 3;
    expect(check(s, p, { k: 'evolve' })).toBe('max');
    expect(check(s, p, { k: 'upgradeMine' })).toBe('max');
    expect(check(s, p, { k: 'upgradeRole', role: 'melee' })).toBe('max');
  });

  it('recherche : une à la fois, choix exclusif, paliers dans l’ordre, annulation remboursée', () => {
    const s = arena({ startAge: 1 });
    const p = rich(s);
    const go = (tech: string): string | null => check(s, p, { k: 'research', tech });
    expect([go('war_2A'), go('war_3'), go('machines_1'), go('nope')]).toEqual(['locked', 'locked', 'invalid', 'invalid']);
    const t = TECH_BY_ID.war_1!;
    expect(spent(s, p, () => order(s, 0, { k: 'research', tech: 'war_1' }))).toBeCloseTo(techCost(p, t), 6);
    expect(go('economy_1')).toBe('busy');
    expect(spent(s, p, () => order(s, 0, { k: 'cancelResearch' }))).toBeCloseTo(-techCost(p, t), 6);
    expect(p.stats.goldSpent).toBe(0);
    expect(check(s, p, { k: 'cancelResearch' })).toBe('invalid');
    const start = s.tick;
    order(s, 0, { k: 'research', tech: 'war_1' });
    until(s, () => p.research === null);
    expect(s.tick - start).toBe(techTicks(p, t));
    expect(go('war_1')).toBe('locked');
    order(s, 0, { k: 'research', tech: 'war_2A' });
    until(s, () => p.research === null);
    expect(go('war_2B')).toBe('locked');
    expect(go('war_3')).toBe('age');
    p.age = 2;
    expect(go('war_3')).toBeNull();
  });
});

describe('constructions', () => {
  it('tourelle : construire, améliorer à l’âge suivant, revendre à perte', () => {
    const s = arena({ startAge: 1 });
    const p = rich(s);
    expect(spent(s, p, () => order(s, 0, { k: 'buildTurret', socket: 0, turret: 'gunner' }))).toBeCloseTo(turretCost(p, 'gunner'), 6);
    expect(check(s, p, { k: 'buildTurret', socket: 0, turret: 'mortar' })).toBe('busy');
    expect(check(s, p, { k: 'buildTurret', socket: 1, turret: 'mortar' })).toBe('invalid');
    expect(check(s, p, { k: 'upgradeTurret', socket: 0 })).toBe('max');
    p.age = 2;
    const price = turretUpgradeCost(p, 0);
    expect(price).toBeLessThan(turretCost(p, 'gunner'));
    order(s, 0, { k: 'upgradeTurret', socket: 0 });
    const total = turretCost(p, 'gunner', 1) + price;
    expect(p.base.sockets[0]).toMatchObject({ age: 2, spent: total });
    const back = turretRefund(p, 0);
    expect(back / total).toBeCloseTo(0.6, 1);
    const ev = order(s, 0, { k: 'sellTurret', socket: 0 });
    expect(pick(ev, 'gold')).toMatchObject([{ why: 'sell', amount: back }]);
    expect(p.base.sockets[0]).toBeNull();
    expect(check(s, p, { k: 'sellTurret', socket: 0 })).toBe('invalid');
  });

  it('mur, piège, mine et améliorations de troupe : prix payé, niveaux bornés', () => {
    const s = arena({ startAge: 5 });
    const p = rich(s);
    const buy = (cmd: Parameters<typeof order>[2], cost: () => number): void => {
      const want = cost();
      expect(spent(s, p, () => order(s, 0, cmd)), cmd.k).toBeCloseTo(want, 6);
    };
    for (let i = 1; i <= 3; i++) {
      buy({ k: 'upgradeWall' }, () => wallCost(p));
      expect(check(s, p, { k: 'upgradeWall' })).toBe('busy'); // un chantier à la fois
      run(s, WALL_TIME * 20);
      expect(p.base.wall).toEqual({ level: i, hp: wallHpAt(p, i), maxHp: wallHpAt(p, i) });
      buy({ k: 'upgradeTrap' }, () => trapCost(p));
    }
    expect(check(s, p, { k: 'upgradeWall' })).toBe('max');
    expect(check(s, p, { k: 'upgradeTrap' })).toBe('max');
    p.base.wall.hp *= 0.5;
    buy({ k: 'upgradeWall' }, () => wallCost(p)); // remise à neuf
    run(s, WALL_TIME * 20);
    expect(p.base.wall).toMatchObject({ level: 3, hp: wallHpAt(p, 3) });
    for (let i = 0; i < 2; i++) buy({ k: 'upgradeMine' }, () => mineCost(p));
    expect(check(s, p, { k: 'upgradeMine' })).toBe('max');
    for (let i = 0; i < 5; i++) buy({ k: 'upgradeRole', role: 'fast' }, () => roleUpgradeCost(p, 'fast'));
    expect(check(s, p, { k: 'upgradeRole', role: 'fast' })).toBe('max');
    p.age = 2;
    p.roleLevel.fast = 3;
    expect(check(s, p, { k: 'upgradeRole', role: 'fast' })).toBe('age');
  });

  it('défi « Sans filet » : ni tourelle, ni mur, ni piège', () => {
    const s = arena({ mutators: ['noTurrets'] });
    const p = rich(s);
    for (const cmd of [{ k: 'buildTurret', socket: 0, turret: 'gunner' }, { k: 'upgradeWall' }, { k: 'upgradeTrap' }] as const) expect(check(s, p, cmd)).toBe('mutator');
  });
});

describe('entre joueurs', () => {
  it('offrir de l’or : à un allié vivant, en pièces entières, jamais plus qu’on n’a', () => {
    const s = arena({ size: 2 });
    const [p, mate] = s.players as [PlayerState, PlayerState];
    p.gold = 100.5;
    const give = (to: number, amount: number): string | null => check(s, p, { k: 'giveGold', to, amount });
    expect([give(1, 50), give(0, 50), give(2, 50), give(1, 101), give(1, 0.9)]).toEqual([null, 'invalid', 'invalid', 'gold', 'invalid']);
    const total = p.gold + mate.gold;
    const earned = p.stats.goldEarned + mate.stats.goldEarned;
    const ev = order(s, 0, { k: 'giveGold', to: 1, amount: 60.7 });
    expect(pick(ev, 'gold')).toMatchObject([{ player: 1, amount: 60, why: 'gift' }]);
    expect(p.gold + mate.gold - total).toBeCloseTo(p.stats.goldEarned + mate.stats.goldEarned - earned, 6);
    order(s, 1, { k: 'surrender' });
    expect(give(1, 10)).toBe('invalid');
  });

  it('abandonner : base perdue, plus aucune commande sauf parler', () => {
    const s = arena({ size: 2 });
    const p = rich(s);
    expect(pick(order(s, 0, { k: 'surrender' }), 'baseDown')).toMatchObject([{ player: 0, by: -1 }]);
    expect(p.alive).toBe(false);
    expect(s.winner).toBeNull();
    const { gold } = p;
    run(s, 40);
    expect(p.gold).toBe(gold);
    for (const cmd of [{ k: 'train', role: 'melee' }, { k: 'evolve' }, { k: 'power', slot: 0, x: 500 }, { k: 'surrender' }] as const) expect(check(s, p, cmd)).toBe('dead');
    expect(check(s, p, { k: 'emote', id: 2 })).toBeNull();
    order(s, 1, { k: 'surrender' });
    expect(s.winner).toBe(1);
  });
});
