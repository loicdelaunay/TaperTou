import { describe, expect, it } from 'vitest';
import { AGES, HEAL_BODY, dirOf, type SimEvent, type SimState, type SkillId, type SkillSpec, type Unit } from '../../src/sim/index';
import { effectP, hasEffect } from '../../src/sim/effects';
import { strikeStruct, strikeUnit } from '../../src/sim/fight';
import { BOW, arena, blow, ctx, def, dummy, mean, mid, pick, place, run, until, waitFor } from './core-harness';

/*
 * Chaque compétence doit se déclencher toute seule dans une situation plausible et faire ce que dit types.ts.
 * Le type `Record<SkillId, ...>` garantit qu'aucune n'est oubliée.
 */

const RIFLE = { ...BOW, dmg: 20 };
const FAR = 1e9;
const fresh = (over: Parameters<typeof dummy>[0] = {}): string => dummy({ hp: 1e6, ...over });
const lost = (u: Unit): number => u.maxHp - u.hp;
/** Attend que l'unité lance la compétence et que son effet soit parti. */
const cast = (s: SimState, id: SkillId, max = 200): SimEvent[] => {
  const ev: SimEvent[] = [];
  until(s, () => ev.some((e) => e.k === 'skill' && e.skill === id), max, ev);
  return ev;
};

/** Une unité de test avec la compétence, face à des ennemis inertes placés à ces distances. */
function scene(k: SkillSpec, gaps: number[], over: Parameters<typeof def>[0] = {}, foe: Parameters<typeof dummy>[0] = {}): { s: SimState; u: Unit; foes: Unit[] } {
  const s = arena();
  const u = place(s, 0, def({ hp: 1e6, weapon: { dmg: 20 }, skills: [k], ...over }), mid(s));
  const id = fresh(foe);
  return { s, u, foes: gaps.map((d, i) => place(s, 1, id, mid(s) + d, { y: 65 + (i % 2) * 20 })) };
}

const CASES: Record<SkillId, () => void> = {
  charge: () => {
    const { s, u, foes: [t] } = scene({ id: 'charge', cd: 5, min: 60, max: 240, speed: 520, dmg: 2, stun: 0.5, knock: 100 }, [230]);
    cast(s, 'charge');
    expect(u.act).toBe('dash');
    const ev = waitFor(s, 'hit', 12); // à la marche, il en faudrait plus de 40
    expect(pick(ev, 'hit')[0]!.dmg).toBeGreaterThan(20 * 2 * 0.9 - 1e-6);
    expect(hasEffect(t!, 'stun')).toBe(true);
    expect(t!.vx).toBeGreaterThan(0);
    expect(u.act).toBe('recover');
    expect(u.vx).toBe(0);
  },
  bash: () => {
    const { s, foes: [t] } = scene({ id: 'bash', cd: 4, dmg: 1.5, stun: 1 }, [50]);
    const ev = cast(s, 'bash');
    expect(pick(ev, 'hit').at(-1)!.dmg).toBeGreaterThan(20 * 1.5 * 0.9 - 1e-6);
    expect(t!.act).toBe('stun');
    run(s, 18);
    expect(t!.act).toBe('stun');
    run(s, 3);
    expect(t!.act).not.toBe('stun');
  },
  cleave: () => {
    const { s, foes } = scene({ id: 'cleave', cd: 4, dmg: 1.2, radius: 80 }, [46, 60, 75]);
    const hits = pick(cast(s, 'cleave'), 'hit');
    expect(new Set(hits.map((e) => e.dst))).toEqual(new Set(foes.map((t) => t.id)));
    expect(hits.every((e) => e.dir === 1)).toBe(true);
  },
  leap: () => {
    const { s, u, foes } = scene({ id: 'leap', cd: 6, min: 80, max: 260, dmg: 1.5, radius: 70, stun: 0.4 }, [220, 250]);
    cast(s, 'leap');
    let top = 0;
    until(s, () => { top = Math.max(top, u.z); return u.act !== 'dash'; }, 20);
    expect(top).toBeGreaterThan(20);
    expect(u.z).toBe(0);
    expect(foes[0]!.x - u.x).toBeLessThan(40);
    expect(foes.every((t) => lost(t) > 0 && hasEffect(t, 'stun'))).toBe(true);
  },
  volley: () => {
    const { s, foes } = scene({ id: 'volley', cd: 5, count: 4, dmg: 0.8 }, [240, 260, 280], { speed: 0, weapon: RIFLE, melee: {} });
    cast(s, 'volley');
    expect(s.projectiles).toHaveLength(4);
    expect(new Set(s.projectiles.map((p) => p.tid))).toEqual(new Set(foes.map((t) => t.id)));
    expect(s.projectiles[0]!.dmg).toBeCloseTo(16, 6);
  },
  aimed: () => {
    const { s, foes: [t] } = scene({ id: 'aimed', cd: 5, dmg: 2.5, pen: 2 }, [250], { speed: 0, weapon: RIFLE, melee: {} }, { armor: 12, ricochet: 0.7 });
    cast(s, 'aimed');
    expect(s.projectiles).toMatchObject([{ crit: 1, pen: 20 + 2 * AGES[0]!.armor, tid: t!.id }]);
    expect(pick(waitFor(s, 'hit', 20), 'hit')).toMatchObject([{ crit: true, dst: t!.id }]);
    // Même chose pour une arme à rayon, sans projectile.
    const b = scene({ id: 'aimed', cd: 5, dmg: 2.5, pen: 20 }, [250], { speed: 0, weapon: { ...RIFLE, kind: 'beam', pen: 0 }, melee: {} }, { armor: 100 });
    const hit = pick(cast(b.s, 'aimed'), 'hit').at(-1)!;
    expect(hit.crit).toBe(true);
    expect(hit.dmg).toBeGreaterThan(20 * 2.5 * 2 * 1.15 * 0.9 - 1e-6);
  },
  grenade: () => {
    const { s, foes } = scene(
      { id: 'grenade', cd: 5, range: 300, dmg: 2, radius: 60, type: 'explosive', fx: 'grenade', effect: 'slow', dur: 2, p: 0.4 }, [120, 250, 265, 280], { speed: 0 },
    );
    cast(s, 'grenade');
    const ev = waitFor(s, 'blast', 40);
    expect(pick(ev, 'blast')).toMatchObject([{ r: 60, fx: 'grenade', type: 'explosive' }]);
    expect(lost(foes[0]!)).toBe(0); // le groupe, pas l'isolé du premier rang
    expect(foes.slice(1).every((t) => lost(t) > 0 && effectP(t, 'slow') === 0.4)).toBe(true);
  },
  heal: () => {
    const s = arena();
    const u = place(s, 0, def({ role: 'special', weapon: BOW, melee: {}, skills: [{ id: 'heal', cd: 5, range: 200, amount: 0.3, count: 2 }] }), mid(s));
    const ally = dummy({ hp: 500 });
    const [worst, bad, light, mech] = [ally, ally, ally, dummy({ hp: 500, tags: ['mech'] })].map((id, i) => place(s, 0, id, mid(s) + 30 * i));
    worst!.hp = 50;
    bad!.hp = 250;
    light!.hp = 450;
    mech!.hp = 50;
    const ev = cast(s, 'heal');
    expect(pick(ev, 'heal').map((e) => e.unit)).toEqual([worst!.id, bad!.id]);
    expect([worst!.hp, bad!.hp, light!.hp, mech!.hp]).toEqual([200, 400, 450, 50]);
    expect(u.act).toBe('recover');
    // Un soin en pourcentage ne compte pas toute la carcasse d'un géant.
    const t = arena();
    place(t, 0, def({ speed: 0, skills: [{ id: 'heal', cd: 5, range: 200, amount: 0.3, count: 2 }] }), mid(t));
    const big = place(t, 0, dummy({ role: 'giant', hp: 9000 }), mid(t) + 60);
    big.hp = 900;
    cast(t, 'heal');
    expect(big.hp).toBeCloseTo(900 + 0.3 * HEAL_BODY, 6);
  },
  repair: () => {
    const k: SkillSpec = { id: 'repair', cd: 3, range: 200, amount: 0.4 };
    const s = arena();
    place(s, 0, def({ role: 'special', weapon: BOW, melee: {}, skills: [k] }), mid(s));
    const mech = place(s, 0, dummy({ hp: 500, tags: ['mech'] }), mid(s) + 40);
    const flesh = place(s, 0, dummy({ hp: 500 }), mid(s) + 60);
    mech.hp = 100;
    flesh.hp = 100;
    cast(s, 'repair');
    expect([mech.hp, flesh.hp]).toEqual([300, 100]);
    // Près de la base : mur et bâtiment, dix fois moins.
    const home = arena();
    const { base } = home.players[0]!;
    base.wall = { level: 1, hp: 200, maxHp: 1000 };
    base.hp = 3000;
    place(home, 0, def({ speed: 0, skills: [k] }), base.gate);
    cast(home, 'repair');
    expect(base.wall.hp).toBeCloseTo(240, 6);
    expect(base.hp).toBeCloseTo(3000 + AGES[0]!.baseHp * 0.04, 6);
  },
  warcry: () => {
    const { s, u } = scene({ id: 'warcry', cd: 9, radius: 150, dmg: 0.2, haste: 0.15, dur: 5 }, [200]);
    const mates = [-30, -60].map((d) => place(s, 0, fresh(), mid(s) + d));
    const far = place(s, 0, fresh(), mid(s) - 400);
    cast(s, 'warcry');
    for (const m of [u, ...mates]) expect([effectP(m, 'might'), effectP(m, 'haste')]).toEqual([0.2, 0.15]);
    expect(far.fx).toEqual([]);
    run(s, 101);
    expect(mates.some((m) => hasEffect(m, 'might'))).toBe(false);
  },
  taunt: () => {
    const s = arena();
    const tank = place(s, 0, def({ hp: 1e6, speed: 0, skills: [{ id: 'taunt', cd: 9, radius: 200, dur: 3, armor: 2 }] }), mid(s));
    const mate = place(s, 0, fresh(), mid(s) + 60);
    const foes = [130, 145].map((d) => place(s, 1, def({ hp: 1e6 }), mid(s) + d));
    tank.scd[0] = 30;
    until(s, () => foes.every((t) => t.tid === mate.id), 25);
    cast(s, 'taunt');
    expect(effectP(tank, 'guard')).toBeGreaterThanOrEqual(2 * AGES[0]!.armor);
    run(s, 25);
    expect(foes.every((t) => t.tid === tank.id)).toBe(true);
    run(s, 70);
    expect(foes.some((t) => hasEffect(t, 'taunted'))).toBe(false);
  },
  stomp: () => {
    const { s, foes } = scene({ id: 'stomp', cd: 6, radius: 100, dmg: 1, stun: 0.6, knock: 120 }, [50, 80, -60]);
    const ev = cast(s, 'stomp');
    expect(pick(ev, 'blast')).toHaveLength(1);
    expect(foes.every((t) => t.act === 'stun')).toBe(true);
    expect(foes.map((t) => Math.sign(t.vx))).toEqual([1, 1, -1]);
  },
  flame: () => {
    const { s, foes } = scene({ id: 'flame', cd: 5, range: 120, dmg: 0.8, dur: 3 }, [90, 110, -100]);
    cast(s, 'flame');
    expect(foes.map((t) => hasEffect(t, 'burn'))).toEqual([true, true, false]);
    expect(effectP(foes[0]!, 'burn')).toBeCloseTo(20 * 0.8 * 0.25, 6);
    // Un bâtiment ne brûle pas : on garde son souffle pour les troupes.
    const siege = arena();
    place(siege, 0, def({ skills: [{ id: 'flame', cd: 5, range: 120, dmg: 0.8, dur: 3 }] }), siege.players[1]!.base.gate - 60);
    expect(pick(run(siege, 60), 'skill')).toHaveLength(0);
  },
  net: () => {
    const { s, foes: [t] } = scene({ id: 'net', cd: 6, range: 220, dur: 2 }, [180], {}, { speed: 60 });
    cast(s, 'net');
    expect(hasEffect(t!, 'root')).toBe(true);
    const x = t!.x;
    run(s, 15);
    expect(t!.x).toBe(x);
  },
  summon: () => {
    const imp = dummy({ role: 'summon', cost: 0, pop: 0, hp: 50 });
    const { s, u } = scene({ id: 'summon', cd: 1, unit: imp, count: 2, max: 3, life: 4 }, [200], { speed: 0 });
    const ev = cast(s, 'summon');
    expect(pick(ev, 'spawn')).toHaveLength(2);
    const count = (): number => s.units.filter((v) => v.def === imp).length;
    let most = 0;
    run(s, 60, () => { most = Math.max(most, count()); });
    expect(most).toBe(3); // max = nombre vivant simultané, même si `count` déborderait
    u.hp = 0;
    run(s, 90);
    expect(count()).toBe(0); // durée de vie écoulée
    expect(s.corpses.some((q) => q.def === imp)).toBe(false);
  },
  barrier: () => {
    const { s, u } = scene({ id: 'barrier', cd: 60, radius: 150, amount: 0.2, dur: 3 }, [200], { hp: 1000 });
    const mate = place(s, 0, dummy({ hp: 500 }), mid(s) - 40);
    cast(s, 'barrier');
    // Selon qui agit en premier ce tick, le bouclier a déjà perdu sa première miette ou non.
    expect(u.shield).toBe(200);
    expect(mate.shield).toBeGreaterThan(98);
    expect(mate.shield).toBeLessThanOrEqual(100);
    run(s, 30);
    expect(mate.shield).toBeGreaterThan(40);
    run(s, 31);
    expect([u.shield, mate.shield]).toEqual([0, 0]);
  },
  emp: () => {
    const { s, foes } = scene({ id: 'emp', cd: 8, range: 250, radius: 90, stun: 2, dmg: 0.5 }, [180, 200], { speed: 0 }, { tags: ['mech'] });
    const flesh = place(s, 1, fresh(), mid(s) + 190);
    foes[0]!.shield = foes[0]!.maxShield = 500;
    cast(s, 'emp');
    expect(foes[0]!.shield).toBe(0);
    const stunned = (t: Unit): number => t.fx.find((e) => e.k === 'stun')!.t;
    expect([39, 40]).toContain(stunned(foes[0]!));
    expect([15, 16]).toContain(stunned(flesh));
  },
  smoke: () => {
    const { s } = scene({ id: 'smoke', cd: 8, radius: 120, dodge: 0.5, dur: 3 }, [200]);
    const mate = place(s, 0, fresh(), mid(s) - 40);
    cast(s, 'smoke');
    const dodged = Array.from({ length: 400 }, () => strikeUnit(ctx(s), mate, blow(null, { owner: 1, team: 1 }))).filter((d) => d === 0).length;
    expect(Math.abs(dodged / 400 - 0.5)).toBeLessThan(0.1);
  },
  execute: () => {
    const { s, u, foes: [t] } = scene({ id: 'execute', cd: 3, threshold: 0.3 }, [46], { weapon: { dmg: 1 } }, { armor: 200, armorType: 'plate' });
    run(s, 40);
    expect(s.units).toHaveLength(2); // cible en pleine forme : rien
    t!.hp = t!.maxHp * 0.29;
    t!.shield = 5000;
    until(s, () => t!.hp <= 0, 40);
    expect(u.kills).toBe(1);
    // Un gros gabarit encaisse un coup double et demi, pas une exécution.
    const big = scene({ id: 'execute', cd: 3, threshold: 0.3 }, [46], {}, { tags: ['organic', 'large'] });
    big.foes[0]!.hp *= 0.2;
    const hit = pick(cast(big.s, 'execute'), 'hit').at(-1)!;
    expect(hit).toMatchObject({ crit: true, lethal: false });
    expect(hit.dmg).toBeGreaterThan(20 * 2.5 * 2 * 0.9 - 1e-6);
  },
  drain: () => {
    const { s, u, foes: [t] } = scene({ id: 'drain', cd: 5, range: 220, dmg: 2, heal: 0.5 }, [200], { hp: 1000, speed: 0 });
    u.hp = 500;
    cast(s, 'drain');
    expect(lost(t!)).toBeGreaterThan(35);
    expect(u.hp - 500).toBeCloseTo(lost(t!) * 0.5, 6);
  },
  raise: () => {
    const imp = dummy({ role: 'summon', cost: 0, pop: 0, hp: 50 });
    const s = arena();
    const u = place(s, 0, def({ speed: 0, skills: [{ id: 'raise', cd: 6, radius: 150, count: 2, unit: imp, life: 5 }] }), mid(s));
    for (const [i, d] of [40, -60, 90, 400].entries()) s.corpses.push({ id: 900 + i, def: imp, owner: i % 2, team: (i % 2) as 0 | 1, x: mid(s) + d, y: 60, t: 300, level: 1 });
    const ev = cast(s, 'raise');
    expect(pick(ev, 'rise')).toHaveLength(2);
    expect(s.corpses.map((q) => q.id)).toEqual([902, 903]); // les deux plus proches, des deux camps
    expect(s.units.filter((v) => v.def === imp).every((v) => v.owner === u.owner && v.life > 0)).toBe(true);
  },
  cloud: () => {
    const { s, u, foes } = scene({ id: 'cloud', cd: 60, range: 250, radius: 80, dps: 0.5, dur: 4, effect: 'poison' }, [180, 200], { speed: 0 });
    const mate = place(s, 0, fresh(), mid(s) + 190);
    cast(s, 'cloud');
    run(s, 130);
    // 0,5 x 20 dégâts par seconde pendant 4 s, plus la dernière dose qui finit de couler
    expect(lost(foes[0]!)).toBeGreaterThan(38);
    expect(lost(foes[0]!)).toBeLessThan(52);
    expect(lost(mate) + lost(u)).toBe(0);
    expect(s.zones).toEqual([]);
  },
  barrage: () => {
    const { s, foes } = scene({ id: 'barrage', cd: 60, range: 320, count: 6, dmg: 0.7, radius: 60, fx: 'shell' }, [240, 260], { speed: 0 });
    cast(s, 'barrage');
    const ev = run(s, 60);
    expect(pick(ev, 'blast')).toHaveLength(6);
    expect(pick(ev, 'blast').every((e) => e.fx === 'shell' && Math.abs(e.x - mid(s) - 250) < 160)).toBe(true);
    expect(foes.some((t) => lost(t) > 0)).toBe(true);
  },
  blink: () => {
    const { s, u } = scene({ id: 'blink', cd: 6, range: 300, dmg: 2 }, [130, 145]);
    const archer = place(s, 1, fresh({ role: 'ranged' }), mid(s) + 230);
    const ev = cast(s, 'blink');
    expect(pick(ev, 'hit').at(-1)).toMatchObject({ dst: archer.id, crit: true });
    expect(u.x).toBeGreaterThan(archer.x);
    expect(u.face).toBe(-1);
  },
  mark: () => {
    const { s, foes: [t] } = scene({ id: 'mark', cd: 6, range: 250, amp: 0.4, dur: 5 }, [200], { speed: 0 });
    cast(s, 'mark');
    expect(effectP(t!, 'mark')).toBe(0.4);
    expect(mean(Array.from({ length: 80 }, () => strikeUnit(ctx(s), t!, blow(null))))).toBeCloseTo(140, -1);
  },
  overcharge: () => {
    const { s, u } = scene({ id: 'overcharge', cd: 10, haste: 0.6, dmg: 0.3, dur: 4, self: 0.15 }, [46], { hp: 1000 });
    cast(s, 'overcharge');
    expect([effectP(u, 'haste'), effectP(u, 'might'), u.hp]).toEqual([0.6, 0.3, 850]);
    expect(pick(run(s, 80), 'attack').length).toBeGreaterThanOrEqual(5);
  },

  // ── Passives ──
  parry: () => {
    const s = arena();
    place(s, 0, def({ hp: 1e6 }), mid(s) - 46);
    const t = place(s, 1, fresh({ skills: [{ id: 'parry', chance: 0.5, counter: 1 }], weapon: { dmg: 30 } }), mid(s));
    const ev = run(s, 1200);
    const parries = pick(ev, 'parry').length;
    expect(parries).toBeGreaterThan(18);
    expect(parries).toBeLessThan(42);
    expect(pick(ev, 'hit').filter((e) => e.src === t.id)).toHaveLength(parries);
  },
  dodge: () => {
    const s = arena();
    place(s, 0, def({ hp: 1e6 }), mid(s) - 46);
    place(s, 1, fresh({ skills: [{ id: 'dodge', chance: 0.4 }] }), mid(s));
    const dodges = pick(run(s, 1200), 'dodge').length;
    expect(dodges).toBeGreaterThan(12);
    expect(dodges).toBeLessThan(36);
  },
  regen: () => {
    const s = arena();
    const u = place(s, 0, dummy({ hp: 500, skills: [{ id: 'regen', rate: 0.02 }] }), mid(s));
    const big = place(s, 0, dummy({ role: 'giant', hp: 9000, skills: [{ id: 'regen', rate: 0.02 }] }), mid(s) + 200);
    u.hp = big.hp = 250;
    run(s, 40);
    expect(u.hp).toBeCloseTo(270, 6);
    expect(big.hp).toBeCloseTo(250 + 2 * 0.02 * HEAL_BODY, 6); // pas 2 % de 9000 PV par seconde
    run(s, 2000);
    expect(u.hp).toBe(500);
  },
  thorns: () => {
    const s = arena();
    const a = place(s, 0, def({ hp: 1e6, weapon: { dmg: 50 } }), mid(s) - 46);
    const archer = place(s, 0, def({ hp: 1e6, speed: 0, weapon: BOW, melee: {} }), mid(s) - 200);
    const t = place(s, 1, fresh({ skills: [{ id: 'thorns', ratio: 0.4 }] }), mid(s));
    const ev = run(s, 100);
    const taken = pick(ev, 'hit').filter((e) => e.src === a.id && e.dst === t.id).reduce((n, e) => n + e.dmg, 0);
    expect(taken).toBeGreaterThan(200);
    expect(lost(a)).toBeCloseTo(taken * 0.4, 6);
    expect(lost(archer)).toBe(0);
  },
  lifesteal: () => {
    for (const kind of ['melee', 'projectile', 'beam', 'lob', 'cone'] as const) {
      const range = kind === 'melee' ? 24 : 150;
      const { s, u, foes: [t] } = scene({ id: 'lifesteal', ratio: 0.5 }, [range + 20], { hp: 1000, speed: 0, weapon: { ...RIFLE, kind, range } });
      u.hp = 100;
      run(s, 60);
      expect(lost(t!), kind).toBeGreaterThan(0);
      expect(u.hp - 100, kind).toBeCloseTo(lost(t!) * 0.5, 6);
      u.hp = 999;
      run(s, 60);
      expect(u.hp, kind).toBe(1000);
    }
  },
  venom: () => onHit({ id: 'venom', dps: 0.3, dur: 4 }, 'poison'),
  ignite: () => onHit({ id: 'ignite', dps: 0.3, dur: 4 }, 'burn'),
  bleed: () => onHit({ id: 'bleed', dps: 0.3, dur: 4 }, 'bleed'),
  sunder: () => {
    const { s, foes: [t] } = scene({ id: 'sunder', armor: 1.5, dur: 5 }, [46], {}, { armor: 60 });
    const before = strikeUnit(ctx(s), t!, blow(null, { how: 'area' }));
    run(s, 40);
    expect(effectP(t!, 'sunder')).toBeCloseTo(1.5 * AGES[0]!.armor, 6);
    expect(mean(Array.from({ length: 80 }, () => strikeUnit(ctx(s), t!, blow(null, { how: 'area' })))) / before).toBeGreaterThan(1);
    // Le champion suit l'âge de son propriétaire : sa corrosion aussi.
    const late = arena({ startAge: 4 });
    place(late, 0, def({ role: 'champion', skills: [{ id: 'sunder', armor: 1.5, dur: 5 }] }), mid(late));
    const plate = place(late, 1, fresh({ armor: 200 }), mid(late) + 46);
    run(late, 40);
    expect(effectP(plate, 'sunder')).toBeCloseTo(1.5 * AGES[4]!.armor, 6);
  },
  rage: () => {
    const k: SkillSpec = { id: 'rage', dmg: 1, haste: 0.5 };
    const power = (hp: number): { dmg: number; attacks: number } => {
      const { s, u } = scene(k, [46]);
      u.hp = u.maxHp * hp;
      const ev = run(s, 400);
      return { dmg: mean(pick(ev, 'hit').map((e) => e.dmg)), attacks: pick(ev, 'attack').length };
    };
    const [calm, angry, mad] = [power(0.9), power(0.45), power(0.1)];
    expect(calm.dmg).toBeCloseTo(20, -0.5);
    expect(angry.dmg).toBeGreaterThan(calm.dmg * 1.25);
    expect(mad.dmg).toBeGreaterThan(calm.dmg * 1.85);
    expect(mad.attacks).toBeGreaterThan(calm.attacks * 1.4);
  },
  deathblast: () => {
    const s = arena();
    const t = place(s, 1, dummy({ hp: 200, skills: [{ id: 'deathblast', radius: 90, dmg: 0.5, type: 'explosive' }] }), mid(s));
    const near = place(s, 0, fresh({ armorType: 'mail' }), mid(s) - 50);
    const mate = place(s, 1, fresh(), mid(s) + 50);
    const c = ctx(s);
    strikeUnit(c, t, blow(near, { dmg: 900 }));
    expect(pick(c.ev, 'blast')).toMatchObject([{ r: 90, type: 'explosive', team: 1 }]);
    expect(lost(near)).toBeGreaterThan(100 * 0.95 * 0.5 * 0.9);
    expect(lost(near)).toBeLessThan(100 * 0.95 * 1.1);
    expect(lost(mate)).toBe(0);
  },
  reanimate: () => {
    const id = dummy({ hp: 400, skills: [{ id: 'reanimate', chance: 1, hp: 0.5 }] });
    const s = arena();
    const t = place(s, 1, id, mid(s), { level: 3 });
    strikeUnit(ctx(s), t, blow(null, { dmg: 1e5 }));
    expect(s.corpses).toEqual([]);
    const ev = waitFor(s, 'rise', 40);
    expect(pick(ev, 'rise')).toHaveLength(1);
    const back = s.units[0]!;
    expect(back).toMatchObject({ def: id, owner: 1, act: 'rise', risen: 1, level: 1, hp: 200 });
    run(s, 20);
    strikeUnit(ctx(s), back, blow(null, { dmg: 1e5 }));
    expect(s.corpses).toHaveLength(1);
    run(s, 60);
    expect(s.units).toHaveLength(0); // une seule fois
    // Une invocation ne revient pas : elle deviendrait permanente et gratuite.
    const imp = place(s, 1, dummy({ role: 'summon', cost: 0, skills: [{ id: 'reanimate', chance: 1, hp: 0.5 }] }), mid(s), { life: 10 });
    strikeUnit(ctx(s), imp, blow(null, { dmg: 1e5 }));
    run(s, 60);
    expect(s.units).toHaveLength(0);
  },
  formation: () => {
    const id = dummy({ race: 'undead', armor: 20, skills: [{ id: 'formation', armor: 0.1, max: 3 }] });
    const guard = (n: number): number => {
      const s = arena();
      const u = place(s, 0, id, mid(s));
      for (let i = 0; i < n; i++) place(s, 0, id, mid(s) + 45 * (i + 1) * (i % 2 ? -1 : 1) / (i > 1 ? 2 : 1), { y: 20 + 22 * i });
      place(s, 0, dummy({ race: 'reptiles' }), mid(s) + 20); // une autre race ne compte pas
      run(s, 12);
      return effectP(u, 'guard');
    };
    expect([0, 1, 2, 3, 5].map(guard).map((g) => Math.round(g * 10) / 10)).toEqual([0, 1, 2, 3, 3]); // en part du blindage de l'âge, pas du sien
  },
  aura: () => {
    const s = arena();
    place(s, 0, dummy({ skills: [{ id: 'aura', radius: 120, dmg: 0.1, armor: 0.5, haste: 0.2, regen: 0.01 }] }), mid(s));
    const mate = place(s, 0, dummy({ race: 'undead', hp: 600, armor: 20 }), mid(s) + 60);
    const foe = place(s, 1, fresh({ race: 'undead' }), mid(s) + 100);
    mate.hp = 300;
    run(s, 25);
    expect(['might', 'guard', 'haste', 'regen'].map((k) => effectP(mate, k as 'might'))).toEqual([0.1, 10, 0.2, 6]);
    expect(mate.hp).toBeGreaterThan(305);
    expect(foe.fx).toEqual([]);
    mate.x += 400;
    run(s, 12);
    expect(mate.fx).toEqual([]);
  },
  siege: () => {
    const dealt = (skills: SkillSpec[]): number => {
      const s = arena();
      const u = place(s, 0, def({ skills }), s.players[1]!.base.gate - 40);
      run(s, 400);
      expect(u.tk).toBe(3);
      return s.players[1]!.base.maxHp - s.players[1]!.base.hp;
    };
    expect(dealt([{ id: 'siege', mul: 3 }]) / dealt([])).toBeCloseTo(3, 0);
  },
  hunter: () => {
    const dealt = (large: boolean): number => {
      const { s, foes: [t] } = scene({ id: 'hunter', mul: 2 }, [46], {}, { tags: large ? ['organic', 'large'] : ['organic'] });
      run(s, 400);
      return lost(t!);
    };
    expect(dealt(true) / dealt(false)).toBeCloseTo(2, 0);
  },
  trample: () => {
    // Un géant au milieu de la piétaille : entre deux coups, il leur roule dessus.
    const s = arena();
    const giant = place(s, 0, def({ role: 'giant', hp: 1e6, radius: 60, speed: 45, tags: ['organic', 'large'], weapon: { dmg: 100, range: 50, cooldown: 2.4, windup: 0.7, fx: 'club' }, skills: [{ id: 'trample', dmg: 0.2, knock: 60 }] }), mid(s));
    for (let i = 0; i < 6; i++) place(s, 1, def({ hp: 1e5, speed: 70 }), mid(s) + 120 + 12 * i, { y: 20 + 16 * i });
    const ev = run(s, 400);
    const weak = pick(ev, 'hit').filter((e) => e.src === giant.id && e.dmg < 30);
    expect(weak.length).toBeGreaterThan(12);
    expect(giant.x).toBeGreaterThan(mid(s) + 30);
  },
  dread: () => {
    const s = arena();
    place(s, 0, dummy({ skills: [{ id: 'dread', radius: 130, weak: 0.25 }] }), mid(s));
    const [near, mech, far] = [place(s, 1, fresh(), mid(s) + 100), place(s, 1, fresh({ tags: ['mech'] }), mid(s) + 80), place(s, 1, fresh(), mid(s) + 300)];
    run(s, 12);
    expect([near, mech, far].map((u) => effectP(u, 'weak'))).toEqual([0.25, 0, 0]);
  },
  frenzy: () => {
    const { s, u } = scene({ id: 'frenzy', haste: 0.4, dur: 3 }, [46], {}, { hp: 30 });
    run(s, 10);
    expect(hasEffect(u, 'haste')).toBe(false);
    waitFor(s, 'death', 100);
    expect(effectP(u, 'haste')).toBe(0.4);
  },
  shell: () => {
    const s = arena();
    const bare = place(s, 1, fresh({ armor: 40 }), mid(s));
    const turtle = place(s, 1, fresh({ armor: 40, skills: [{ id: 'shell', ricochet: 0.2, reduce: 0.5 }] }), mid(s) + 300);
    expect(turtle.stats.ricochet - bare.stats.ricochet).toBeCloseTo(0.2, 6);
    const c = ctx(s);
    const shots = (t: Unit): number[] => Array.from({ length: 1500 }, () => strikeUnit(c, t, blow(null, { how: 'projectile', pen: 25 })));
    const rate = (l: number[]): number => l.filter((d) => d < 0).length / l.length;
    const [a, b] = [shots(bare), shots(turtle)];
    expect(rate(b) - rate(a)).toBeCloseTo(0.2, 1);
    const kept = (l: number[]): number => mean(l.filter((d) => d > 0));
    expect(kept(b) / kept(a)).toBeCloseTo(0.5, 1);
  },
  laststand: () => {
    const s = arena();
    const t = place(s, 1, dummy({ hp: 400, skills: [{ id: 'laststand', hp: 0.25 }] }), mid(s));
    const c = ctx(s);
    strikeUnit(c, t, blow(null, { dmg: 1e5 }));
    expect(t.hp).toBe(100);
    expect(pick(c.ev, 'save')).toMatchObject([{ unit: t.id, why: 'laststand' }]);
    expect(pick(c.ev, 'hit')).toMatchObject([{ lethal: false }]);
    expect(pick(c.ev, 'death')).toEqual([]);
    expect(strikeUnit(c, t, blow(null))).toBe(0); // intouchable un instant
    run(s, 30);
    strikeUnit(ctx(s), t, blow(null, { dmg: 1e5 }));
    expect(t.hp).toBe(0);
  },
};

/** Effet à l'impact, quelle que soit la façon de frapper : lame, tir, cloche, rayon ou souffle. */
function onHit(k: Extract<SkillSpec, { id: 'venom' | 'ignite' | 'bleed' }>, effect: 'poison' | 'burn' | 'bleed'): void {
  for (const kind of ['melee', 'projectile', 'beam', 'lob', 'cone'] as const) {
    const range = kind === 'melee' ? 24 : 150;
    const { s, foes: [t] } = scene(k, [range + 20], { speed: 0, weapon: { ...RIFLE, kind, range, cooldown: FAR / 1e6 } });
    const ev = waitFor(s, 'hit', 80);
    const { dmg } = pick(ev, 'hit')[0]!;
    expect(effectP(t!, effect), `${k.id} / ${kind}`).toBeCloseTo(dmg * 0.3, 6);
    const before = t!.hp;
    run(s, 85);
    expect(before - t!.hp, `${k.id} / ${kind}`).toBeGreaterThan(dmg * 0.3 * 4 * 0.8);
  }
}

describe('compétences', () => {
  it.each(Object.keys(CASES) as SkillId[])('%s', (id) => CASES[id]());

  it('les compétences de zone des deux camps visent de la même façon', () => {
    // À nombre de voisins égal, la grenade tombe sur le groupe le plus proche du lanceur, de gauche comme de droite.
    for (const team of [0, 1] as const) {
      const s = arena();
      const dir = dirOf(team);
      place(s, team, def({ speed: 0, skills: [{ id: 'grenade', cd: 5, range: 400, dmg: 1, radius: 40, type: 'explosive', fx: 'grenade' }] }), mid(s));
      for (const d of [150, 170, 330, 350]) place(s, team === 0 ? 1 : 0, fresh(), mid(s) + dir * d);
      const e = pick(cast(s, 'grenade'), 'skill')[0]!;
      expect((e.tx - mid(s)) * dir).toBeLessThan(200);
    }
  });

  it('une compétence dont la cible disparaît pendant le geste n’est pas gâchée', () => {
    const { s, u, foes: [t] } = scene({ id: 'aimed', cd: 20, dmg: 3, pen: 1 }, [250], { speed: 0, weapon: RIFLE, melee: {} });
    until(s, () => u.act === 'cast');
    t!.hp = 0;
    run(s, 20);
    expect(u.scd[0]).toBeLessThanOrEqual(20);
  });

  it('les effets de siège touchent aussi la base, pas la porte d’un éliminé', () => {
    const s = arena();
    const foe = s.players[1]!;
    foe.alive = false;
    expect(strikeStruct(ctx(s), foe, 3, blow(null))).toBe(0);
  });
});
