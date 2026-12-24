import { describe, expect, it } from 'vitest';
import {
  AGES, BOUNTY, RACE_IDS, TECHS, TECH_BY_ID, popCap, popUsed, techCost, techStatus, unitCost, wallHpAt,
  type PlayerState, type SimState, type TechDef, type TechFlag, type TechMod, type Unit,
} from '../../src/sim/index';
import { addEffect, effectP, hasEffect } from '../../src/sim/effects';
import { gainUnitXp, strikeStruct, strikeUnit } from '../../src/sim/fight';
import { mineIncome } from '../../src/sim/queries';
import { BOW, arena, blow, ctx, def, dummy, learn, mean, mid, order, pick, place, run, until, waitFor } from './core-harness';

/* Technologies fictives, passées par la vraie filière : p.techs, puis computeMods, puis refreshPlayer. */
let serial = 0;
function fake(over: Partial<TechDef>): string {
  const id = `test_tech_${serial++}`;
  (TECH_BY_ID as Record<string, TechDef>)[id] = {
    id, branch: 'war', tier: 1, name: { fr: id, en: id }, desc: { fr: '', en: '' }, cost: 100, time: 10, mods: [], icon: '', ...over,
  };
  return id;
}
const flag = (f: TechFlag): string => fake({ flags: [f] });

const kill = (s: SimState, t: Unit, src: Unit | null = null): void => void strikeUnit(ctx(s), t, blow(src, { dmg: 1e7, pen: 1e7 }));
const lost = (u: Unit): number => u.maxHp - u.hp;
const income = (s: SimState, p: PlayerState, ticks = 100): number => {
  const before = p.gold;
  run(s, ticks);
  return ((p.gold - before) / ticks) * 20;
};
/** Dégâts moyens d'une unité du joueur 0 sur une cible inerte. */
function hits(s: SimState, id: string, foe: string, ticks = 600): number {
  place(s, 0, id, mid(s) - 46);
  place(s, 1, foe, mid(s));
  return mean(pick(run(s, ticks), 'hit').filter((e) => e.dstKind === 1).map((e) => e.dmg));
}

/** Ce qu'on observe en jeu pour chaque modificateur, avec `value` appliqué au joueur 0. */
const MODS: Record<TechMod['stat'], { op: TechMod['op']; value: number; see: (s: SimState, p: PlayerState) => number; want: (base: number) => number; digits?: number }> = {
  hp: { op: 'mul', value: 1.5, see: (s) => place(s, 0, dummy(), mid(s)).maxHp, want: () => 1500 },
  dmg: { op: 'mul', value: 1.5, see: (s) => hits(s, def(), dummy({ hp: 1e6 })), want: (b) => b * 1.5, digits: -0.5 },
  armor: { op: 'mul', value: 2, see: (s) => { const t = place(s, 0, dummy({ armor: 60, hp: 1e6 }), mid(s)); return mean(Array.from({ length: 300 }, () => strikeUnit(ctx(s), t, blow(null, { owner: 1, team: 1, how: 'area' })))); }, want: () => 100 / 3, digits: -0.5 },
  pen: { op: 'mul', value: 2, see: (s) => hits(s, def({ weapon: { pen: 30, dmg: 100 } }), dummy({ armor: 60, hp: 1e6 }), 1200), want: () => 100, digits: -1 },
  range: {
    op: 'mul', value: 1.5, digits: -1, want: () => 450 + 44,
    see: (s) => { const u = place(s, 0, def({ weapon: BOW, melee: {} }), mid(s) - 700); const t = place(s, 1, dummy(), mid(s)); waitFor(s, 'attack'); return t.x - u.x; },
  },
  speed: { op: 'mul', value: 1.5, see: (s) => { const u = place(s, 0, def(), mid(s)); run(s, 20); return u.x - mid(s); }, want: () => 120 },
  haste: { op: 'mul', value: 1.5, see: (s) => { place(s, 0, def(), mid(s) - 46); place(s, 1, dummy({ hp: 1e6 }), mid(s)); return pick(run(s, 600), 'attack').length; }, want: () => 46, digits: -0.6 },
  cost: { op: 'mul', value: 0.5, see: (_, p) => unitCost(p, 'giant'), want: (b) => b / 2, digits: -1 },
  train: { op: 'mul', value: 0.5, see: (s, p) => { p.gold = 1e6; order(s, 0, { k: 'train', role: 'giant' }); return p.queue[0]!.total; }, want: (b) => b / 2, digits: -0.4 },
  crit: { op: 'add', value: 0.5, see: (s) => { hits(s, def(), dummy({ hp: 1e6 }), 4000); return s.players[0]!.stats.crits / 200; }, want: () => 0.5, digits: 0.4 },
  critMult: { op: 'add', value: 1, see: (s) => hits(s, def({ crit: 0.9, critMult: 2 }), dummy({ hp: 1e6 }), 4000), want: () => 10 * (0.9 * 3 + 0.1), digits: -0.5 },
  dodge: { op: 'add', value: 0.4, see: (s) => { place(s, 1, def({ hp: 1e6 }), mid(s) + 46); place(s, 0, dummy({ hp: 1e6 }), mid(s)); return pick(run(s, 4000), 'dodge').length / 200; }, want: () => 0.4, digits: 0.4 },
  parry: { op: 'add', value: 0.4, see: (s) => { place(s, 1, def({ hp: 1e6 }), mid(s) + 46); place(s, 0, dummy({ hp: 1e6 }), mid(s)); return pick(run(s, 4000), 'parry').length / 200; }, want: () => 0.4, digits: 0.4 },
  ricochet: { op: 'add', value: 0.3, see: (s) => { const t = place(s, 0, dummy({ armor: 40, hp: 1e6 }), mid(s)); const c = ctx(s); return Array.from({ length: 2000 }, () => strikeUnit(c, t, blow(null, { owner: 1, team: 1, how: 'projectile', pen: 36 }))).filter((d) => d < 0).length / 2000; }, want: (b) => b + 0.3, digits: 1 },
  lifesteal: { op: 'add', value: 0.5, see: (s) => { const u = place(s, 0, def({ hp: 1e5 }), mid(s) - 46); u.hp = 1; const t = place(s, 1, dummy({ hp: 1e6 }), mid(s)); run(s, 400); return (u.hp - 1) / lost(t); }, want: () => 0.5, digits: 6 },
  regen: { op: 'add', value: 0.01, see: (s) => { const u = place(s, 0, dummy({ hp: 600 }), mid(s)); u.hp = 500; run(s, 100); return u.hp - 500; }, want: () => 30 },
  skillCd: {
    // Une compétence attend la fin du coup en cours : on mesure à une attaque près.
    op: 'mul', value: 0.5, digits: -1.4, want: (b) => b / 2,
    see: (s) => {
      place(s, 0, def({ skills: [{ id: 'bash', cd: 10, dmg: 1, stun: 0.1 }] }), mid(s) - 46);
      place(s, 1, dummy({ hp: 1e6 }), mid(s));
      const at: number[] = [];
      for (let i = 0; i < 500; i++) if (pick(run(s, 1), 'skill').length > 0) at.push(s.tick);
      return at[1]! - at[0]!;
    },
  },
  goldPassive: { op: 'mul', value: 2, see: (s, p) => income(s, p), want: (b) => b * 2 },
  goldMine: { op: 'mul', value: 2, see: (s, p) => { p.mine = 2; return income(s, p); }, want: (b) => b + mineIncome(2) * 1.12 },
  bounty: { op: 'mul', value: 2, see: (s, p) => { const g = p.gold; kill(s, place(s, 1, dummy(), mid(s))); return p.gold - g; }, want: () => 200 * BOUNTY },
  xpGain: { op: 'mul', value: 2, see: (s, p) => { kill(s, place(s, 1, dummy(), mid(s))); return p.xp; }, want: () => 100 },
  unitXp: { op: 'mul', value: 2, see: (s) => { const u = place(s, 0, dummy(), mid(s)); gainUnitXp(ctx(s), u, 10); return u.xp; }, want: () => 0.2 },
  researchCost: { op: 'mul', value: 0.5, see: (s, p) => { p.gold = 1000; order(s, 0, { k: 'research', tech: 'war_1' }); return p.research!.paid; }, want: () => TECH_BY_ID.war_1!.cost / 2 },
  researchTime: { op: 'mul', value: 0.5, see: (s, p) => { p.gold = 1000; order(s, 0, { k: 'research', tech: 'war_1' }); until(s, () => p.techs.includes('war_1')); return s.tick; }, want: (b) => b / 2, digits: -0.4 },
  baseHp: { op: 'mul', value: 1.5, see: (_, p) => p.base.maxHp, want: (b) => b * 1.5 },
  baseRegen: { op: 'add', value: 0.01, see: (s, p) => { p.base.hp = 1000; run(s, 121); const h = p.base.hp; run(s, 100); return p.base.hp - h; }, want: () => 0.05 * AGES[0]!.baseHp },
  turretDmg: { op: 'mul', value: 2, see: (s, p) => mean(turret(s, p).map((e) => e.dmg)), want: (b) => b * 2, digits: -0.7 },
  turretRange: {
    op: 'mul', value: 1.5, digits: -1, want: (b) => b * 1.5,
    see: (s, p) => { p.base.sockets[0] = { type: 'gunner', age: 0, cd: 0, tid: -1, aim: 0, spent: 0 }; const u = place(s, 1, def({ hp: 1e6, weapon: { range: 5 } }), p.base.gate + 1000); waitFor(s, 'shot'); return u.x - p.base.x - 150; },
  },
  turretHaste: { op: 'mul', value: 2, see: (s, p) => turret(s, p).length, want: (b) => b * 2, digits: -1.4 }, // 7,5 ticks arrondis à 8
  turretPen: { op: 'mul', value: 2, see: (s, p) => { turret(s, p, 2); return s.projectiles[0]!.pen; }, want: (b) => b * 2 },
  wallHp: { op: 'mul', value: 2, see: (s, p) => { p.gold = 1000; order(s, 0, { k: 'upgradeWall' }); return p.base.wall.maxHp; }, want: (b) => b * 2 },
  trapDmg: { op: 'mul', value: 2, see: (s, p) => trap(s, p).dmg, want: (b) => b * 2, digits: -1 },
  trapCd: { op: 'mul', value: 0.5, see: (s, p) => trap(s, p).every, want: (b) => b / 2, digits: -0.4 },
  powerCd: { op: 'mul', value: 0.5, see: (s, p) => { order(s, 0, { k: 'power', slot: 0, x: 900 }); return p.powers[0]; }, want: (b) => b / 2, digits: -0.4 },
  popCap: { op: 'add', value: 6, see: (s, p) => popCap(s, p), want: () => 46 },
  sockets: { op: 'add', value: 1, see: (_, p) => p.base.sockets.length, want: () => 2 },
  championRespawn: {
    op: 'mul', value: 0.5, digits: -0.4, want: (b) => b / 2,
    see: (s, p) => { p.gold = 1e5; order(s, 0, { k: 'train', role: 'champion' }); until(s, () => s.units[0]?.act === 'walk'); Object.assign(s.units[0]!, { stood: true, stats: { ...s.units[0]!.stats, dodge: 0, parry: 0 } }); kill(s, s.units[0]!); const t = s.tick; until(s, () => p.champion.status === 'ready', 2000); return s.tick - t; },
  },
  reanimate: {
    op: 'add', value: 0.5, digits: 0.5, want: () => 0.6,
    see: (s) => { const id = dummy({ race: 'humans', skills: [{ id: 'reanimate', chance: 0.1, hp: 0.5 }] }); for (let i = 0; i < 400; i++) kill(s, place(s, 0, id, mid(s))); return s.scheduled.length / 400; },
  },
};

/** Une tourelle du joueur 0 face à une cible increvable : les coups portés. */
function turret(s: SimState, p: PlayerState, ticks = 900): ReturnType<typeof pick<'hit'>> {
  p.base.sockets[0] = { type: 'gunner', age: 0, cd: 0, tid: -1, aim: 0, spent: 0 };
  place(s, 1, dummy({ hp: 1e7, radius: 90 }), p.base.gate + 150); // assez massif pour ne pas être repoussé hors de portée
  return pick(run(s, ticks), 'hit');
}
function trap(s: SimState, p: PlayerState): { dmg: number; every: number } {
  p.base.trap.level = 1;
  for (const d of [200, 220]) place(s, 1, dummy({ hp: 1e7 }), p.base.gate + d);
  const at: number[] = [];
  const dmg: number[] = [];
  for (let i = 0; i < 700; i++) {
    const ev = run(s, 1);
    if (pick(ev, 'trap').length > 0) at.push(s.tick);
    dmg.push(...pick(ev, 'hit').map((e) => e.dmg));
  }
  return { dmg: mean(dmg), every: at[1]! - at[0]! };
}

describe('modificateurs de technologie', () => {
  it.each(Object.keys(MODS) as TechMod['stat'][])('%s change bien ce qu’on voit en jeu', (stat) => {
    const { op, value, see, want, digits = 1 } = MODS[stat];
    const measure = (techs: string[]): number => {
      const s = arena({ seed: 5 });
      return see(s, learn(s, 0, ...techs));
    };
    const base = measure([]);
    const now = measure([fake({ mods: [{ stat, op, value }] })]);
    expect(now).not.toBeCloseTo(base, 6);
    // `digits` négatif : précision relâchée quand la mesure passe par des tirages au sort.
    expect(Math.abs(now - want(base))).toBeLessThan(0.5 * 10 ** -digits);
  });

  it('un modificateur réservé à des rôles ne touche qu’eux', () => {
    const s = arena();
    learn(s, 0, fake({ mods: [{ stat: 'hp', op: 'mul', value: 2, roles: ['heavy', 'giant'] }] }));
    expect(['melee', 'heavy', 'giant', 'champion'].map((role) => place(s, 0, dummy({ role: role as 'melee' }), mid(s)).maxHp)).toEqual([1000, 2000, 2000, 1000]);
  });
});

const FLAGS: Record<TechFlag, () => void> = {
  startLevel2: () => {
    const s = arena();
    const p = learn(s, 0, flag('startLevel2'));
    p.gold = 1e5;
    order(s, 0, { k: 'train', role: 'melee' }, { k: 'train', role: 'champion' });
    until(s, () => s.units.length === 2);
    expect(s.units.map((u) => u.level)).toEqual([2, 2]);
  },
  wallThorns: () => {
    const thorns = (techs: string[]): { a: Unit; dealt: number } => {
      const s = arena();
      const foe = learn(s, 1, ...techs);
      foe.base.wall = { level: 1, hp: 1e6, maxHp: 1e6 };
      const a = place(s, 0, dummy({ hp: 1e5 }), foe.base.gate - 110);
      return { a, dealt: strikeStruct(ctx(s), foe, 2, blow(a)) };
    };
    const { a, dealt } = thorns([flag('wallThorns')]);
    expect(lost(a)).toBeCloseTo(dealt * 0.4, 6);
    expect(lost(thorns([]).a)).toBe(0);
  },
  baseShield: () => {
    const s = arena();
    const p = learn(s, 0, flag('baseShield'));
    const full = Math.round(0.12 * AGES[0]!.baseHp);
    expect(p.base).toMatchObject({ maxShield: full, shield: 0 });
    run(s, 8 * 20 + 12 * 20 + 5);
    expect(p.base.shield).toBe(full);
    strikeStruct(ctx(s), p, 3, blow(null, { owner: 1, team: 1, dmg: 1000 }));
    expect(p.base.hp).toBe(p.base.maxHp);
    const left = p.base.shield;
    expect(left).toBeLessThan(full);
    run(s, 150);
    expect(p.base.shield).toBe(left); // pas de recharge avant 8 s de calme
  },
  goldInterest: () => {
    const rich = (techs: string[]): number => {
      const s = arena();
      const p = learn(s, 0, ...techs);
      p.gold = 300;
      run(s, 100);
      return p.gold;
    };
    expect(rich([flag('goldInterest')]) - rich([])).toBeCloseTo((300 + 5 * AGES[0]!.passive * 1.12) * 0.025, 1);
  },
  extraUnit: () => expect(doubled('extraUnit')).toBeCloseTo(0.12, 1),
  twins: () => expect(doubled('twins')).toBeCloseTo(0.1, 1),
  tightFormation: () => {
    const guard = (techs: string[]): number => {
      const s = arena();
      learn(s, 0, ...techs);
      const id = dummy({ race: 'undead', armor: 20, skills: [{ id: 'formation', armor: 0.1, max: 4 }] });
      const u = place(s, 0, id, mid(s));
      place(s, 0, id, mid(s) + 40);
      run(s, 6);
      return effectP(u, 'guard');
    };
    expect(guard([flag('tightFormation')]) / guard([])).toBeCloseTo(2, 6);
  },
  bayonet: () => {
    const s = arena();
    learn(s, 0, flag('bayonet'));
    const shooter = def({ hp: 1e6, speed: 0, weapon: BOW, melee: { dmg: 10 } });
    const u = place(s, 0, shooter, mid(s));
    const t = place(s, 1, def({ hp: 1e6, tags: ['organic'] }), mid(s) + 46);
    expect(u.stats.parry).toBeCloseTo(0.15, 6);
    expect(place(s, 0, dummy(), mid(s) - 300).stats.parry).toBe(0); // seulement les tireurs
    const dealt = pick(run(s, 500), 'hit').filter((e) => e.src === u.id && e.dst === t.id).map((e) => e.dmg);
    expect(mean(dealt.filter((d) => d > 17))).toBeCloseTo(20, -0.5);
  },
  doubleShot: () => {
    const count = (techs: string[], weapon: Partial<typeof BOW>): number => {
      const s = arena();
      learn(s, 0, ...techs);
      place(s, 0, def({ speed: 0, weapon: { ...BOW, cooldown: 1, ...weapon }, melee: {} }), mid(s) - 200);
      place(s, 1, dummy({ hp: 1e7 }), mid(s));
      const ev = run(s, 1000);
      return pick(ev, 'shot').length + pick(ev, 'beam').length;
    };
    const id = flag('doubleShot');
    expect([count([], {}), count([id], {})]).toEqual([50, 60]);
    expect([count([], { kind: 'beam' }), count([id], { kind: 'beam' })]).toEqual([50, 60]);
  },
  outpostPlus: () => {
    const gold = (techs: string[]): number => {
      const s = arena();
      learn(s, 0, ...techs);
      Object.assign(s.outposts[0]!, { owner: 0, prog: -1 });
      return pick(run(s, 100), 'gold').filter((e) => e.why === 'outpost').reduce((n, e) => n + e.amount, 0);
    };
    expect(gold([])).toBeGreaterThan(5);
    expect(gold([flag('outpostPlus')]) / gold([])).toBeCloseTo(2, 0);
  },
  lastSquare: () => saves('lastSquare', 0.5, (s, u) => {
    expect(u.hp).toBeCloseTo(u.maxHp * 0.25, 6);
    expect(hasEffect(u, 'invuln')).toBe(true);
    kill(s, u);
    expect(u.hp).toBeCloseTo(u.maxHp * 0.25, 6);
  }),
  tailDrop: () => {
    saves('tailDrop', 0.2, (_, u) => {
      expect(u.hp).toBeCloseTo(u.maxHp * 0.3, 6);
      expect(hasEffect(u, 'evade')).toBe(true);
    });
    const s = arena();
    learn(s, 0, flag('tailDrop'));
    for (let i = 0; i < 40; i++) {
      const giant = place(s, 0, dummy({ role: 'giant' }), mid(s));
      kill(s, giant);
      expect(giant.hp).toBe(0); // un géant n'a pas de queue de rechange
    }
  },
  venomAll: () => everyWeapon('venomAll', (t, dmg) => expect(effectP(t, 'poison')).toBeCloseTo(dmg * 0.12, 6)),
  sunderAll: () => everyWeapon('sunderAll', (t) => expect(effectP(t, 'sunder')).toBeCloseTo(AGES[0]!.armor * 0.3, 6)),
  killHeal: () => {
    const s = arena();
    learn(s, 0, flag('killHeal'));
    const u = place(s, 0, dummy({ hp: 500, cost: 1e6 }), mid(s));
    u.hp = 100;
    kill(s, place(s, 1, dummy(), mid(s) + 40), u);
    expect(u.hp).toBeCloseTo(160, 6);
  },
  coreOverload: () => {
    const boom = (techs: string[]): { r: number; dmg: number } => {
      const s = arena();
      learn(s, 1, ...techs);
      const near = place(s, 0, dummy({ hp: 1e6 }), mid(s));
      const c = ctx(s);
      strikeUnit(c, place(s, 1, dummy({ skills: [{ id: 'deathblast', radius: 100, dmg: 0.2, type: 'explosive' }] }), mid(s) + 1), blow(null, { dmg: 1e6 }));
      return { r: pick(c.ev, 'blast')[0]!.r, dmg: lost(near) };
    };
    const [plain, over] = [boom([]), boom([flag('coreOverload')])];
    expect(over.r / plain.r).toBeCloseTo(1.25, 6);
    expect(over.dmg / plain.dmg).toBeGreaterThan(1.1);
  },
  reactiveArmor: () => {
    const s = arena();
    learn(s, 1, flag('reactiveArmor'));
    const t = place(s, 1, dummy({ hp: 1e6 }), mid(s));
    const hit = (how: 'melee' | 'area'): number => mean(Array.from({ length: 60 }, () => strikeUnit(ctx(s), t, blow(null, { how }))));
    expect(hit('melee')).toBeCloseTo(100, -1);
    expect(hit('area') / 70).toBeCloseTo(1, 1);
  },
  faraday: () => {
    const s = arena();
    const early = place(s, 1, dummy({ hp: 1000 }), mid(s) + 200);
    learn(s, 1, flag('faraday'));
    const t = place(s, 1, dummy({ hp: 1000 }), mid(s));
    expect([early.shield, t.shield, t.maxShield]).toEqual([0, 150, 150]);
    strikeUnit(ctx(s), t, blow(null));
    expect(t.hp).toBe(1000);
    const left = t.shield;
    run(s, 80);
    expect(t.shield).toBe(left);
    run(s, 62);
    expect(t.shield).toBe(150);
  },
  recycle: () => {
    const s = arena({ startAge: 2 });
    const p = learn(s, 1, flag('recycle'));
    const gold = p.gold;
    kill(s, place(s, 1, dummy({ cost: 200 }), mid(s)));
    expect(p.gold - gold).toBeCloseTo(40, 6);
    kill(s, place(s, 1, dummy({ role: 'champion', cost: 100 }), mid(s)));
    expect(p.gold - gold).toBeCloseTo(40 + 20 * AGES[2]!.costMul, 6); // au prix réellement payé à cet âge
    kill(s, place(s, 1, dummy({ role: 'summon', cost: 0 }), mid(s)));
    expect(p.gold - gold).toBeCloseTo(40 + 20 * AGES[2]!.costMul, 6);
  },
  graveBreath: () => {
    const s = arena();
    learn(s, 0, flag('graveBreath'));
    place(s, 0, dummy(), mid(s));
    const [near, far] = [place(s, 1, dummy(), mid(s) + 80), place(s, 1, dummy(), mid(s) + 300)];
    run(s, 12);
    expect([effectP(near, 'weak'), effectP(near, 'slow'), effectP(far, 'weak')]).toEqual([0.08, 0.08, 0]);
  },
  plagueKill: () => {
    const s = arena();
    learn(s, 0, flag('plagueKill'));
    const near = place(s, 1, dummy({ hp: 1e5 }), mid(s) + 40);
    kill(s, place(s, 1, dummy({ hp: 400 }), mid(s)));
    expect(s.zones).toMatchObject([{ kind: 'poison', owner: 0, team: 0, p: 20 }]);
    run(s, 100);
    expect(lost(near)).toBeGreaterThan(50);
    expect(lost(near)).toBeLessThan(90);
    expect(s.zones).toEqual([]);
  },
  boneArmor: () => expect(back([flag('boneArmor')])[0]).toMatchObject({ hp: 600, level: 1, risen: 1 }),
  eternalLegion: () => {
    const lives = back([flag('eternalLegion')]);
    expect(lives).toHaveLength(2);
    expect(lives).toMatchObject([{ level: 4, risen: 1 }, { level: 4, risen: 2 }]);
    expect(back([])).toMatchObject([{ level: 1, risen: 1 }]);
  },
  harvest: () => {
    const s = arena();
    const p = learn(s, 0, flag('harvest'));
    p.powers = [500, 5, 0];
    kill(s, place(s, 1, dummy(), mid(s)));
    expect(p.powers).toEqual([484, 0, 0]);
  },
};

/** Part des unités produites qui sortent en double. */
function doubled(f: TechFlag): number {
  const s = arena({ seed: 9 });
  const p = learn(s, 0, flag(f));
  let made = 0;
  for (let i = 0; i < 500; i++) {
    p.queue = [{ role: 'melee', def: dummy({ pop: 1 }), paid: 0, t: 1, total: 1 }];
    made += pick(run(s, 1), 'spawn').length - 1;
    s.units = [];
  }
  return made / 500;
}

/** Sauvetages : au bon taux, une seule fois, jamais pour une invocation. */
function saves(f: 'lastSquare' | 'tailDrop', rate: number, look: (s: SimState, u: Unit) => void): void {
  const s = arena({ seed: 4 });
  learn(s, 0, flag(f));
  let saved = 0;
  const units = Array.from({ length: 800 }, () => place(s, 0, dummy({ hp: 100 }), mid(s)));
  for (const u of units) {
    kill(s, u);
    if (u.hp <= 0) continue;
    if (saved++ === 0) look(s, u);
    u.fx = [];
    kill(s, u);
    expect(u.hp).toBe(0);
  }
  expect(Math.abs(saved / 800 - rate)).toBeLessThan(0.05);
  for (let i = 0; i < 40; i++) {
    const imp = place(s, 0, dummy({ role: 'summon' }), mid(s));
    kill(s, imp);
    expect(imp.hp).toBe(0);
  }
}

/** « Toutes les attaques » veut bien dire toutes : lame, tir, cloche, rayon et souffle. */
function everyWeapon(f: TechFlag, look: (t: Unit, dmg: number) => void): void {
  for (const kind of ['melee', 'projectile', 'lob', 'beam', 'cone'] as const) {
    const s = arena();
    learn(s, 0, flag(f));
    const range = kind === 'melee' ? 24 : 150;
    place(s, 0, def({ speed: 0, weapon: { ...BOW, kind, range } }), mid(s) - range - 20);
    const t = place(s, 1, dummy({ hp: 1e6 }), mid(s));
    look(t, pick(waitFor(s, 'hit', 80), 'hit')[0]!.dmg);
  }
}

/** Vies successives d'un mort-vivant de niveau 4 qui se relève à coup sûr. */
function back(techs: string[]): Unit[] {
  const s = arena();
  learn(s, 0, ...techs);
  const id = dummy({ hp: 1000, skills: [{ id: 'reanimate', chance: 1, hp: 0.4 }] });
  kill(s, place(s, 0, id, mid(s), { level: 4 }));
  const out: Unit[] = [];
  for (let i = 0; i < 120; i++) {
    run(s, 1);
    const u = s.units[0];
    if (!u) continue;
    if (!out.some((v) => v.id === u.id)) out.push(structuredClone(u));
    kill(s, u);
  }
  return out;
}

describe('capacités de technologie', () => {
  it.each(Object.keys(FLAGS) as TechFlag[])('%s', (f) => FLAGS[f]());
});

describe('arbre complet', () => {
  it('chaque technologie se recherche par la vraie commande et change vraiment quelque chose', () => {
    for (const race of RACE_IDS) {
      const s = arena({ races: [race], startAge: 5 });
      const p = s.players[0]!;
      p.gold = 1e7;
      const mine = TECHS.filter((t) => !t.id.startsWith('test_') && (!t.race || t.race === race) && t.choice !== 'B').sort((a, b) => a.tier - b.tier);
      expect(mine).toHaveLength(24);
      for (const t of mine) {
        expect(techStatus(p, t), t.id).toBe('available');
        const { gold } = p;
        const before = JSON.stringify(p.mods);
        order(s, 0, { k: 'research', tech: t.id });
        expect(gold - p.gold, t.id).toBeGreaterThan(techCost(p, t) - 100); // au revenu du tick près
        p.research!.t = 1;
        expect(pick(run(s, 1), 'research')).toMatchObject([{ player: 0, tech: t.id, done: true }]);
        expect(JSON.stringify(p.mods), t.id).not.toBe(before);
      }
      expect(p.stats.techs).toBe(24);
      expect(p.base.sockets).toHaveLength(4);
      expect(popUsed(s, p)).toBe(0);
      expect(wallHpAt(p, 1)).toBeGreaterThan(wallHpAt(s.players[1]!, 1));
    }
  });

  it('les effets restent en place après un changement d’unité : une unité déjà sortie profite des recherches', () => {
    const s = arena();
    const u = place(s, 0, dummy(), mid(s));
    addEffect(ctx(s), u, 'slow', 5, 0.2, 1);
    learn(s, 0, fake({ mods: [{ stat: 'hp', op: 'mul', value: 1.2 }] }));
    expect(u.maxHp).toBe(1200);
    expect(effectP(u, 'slow')).toBe(0.2);
  });
});
