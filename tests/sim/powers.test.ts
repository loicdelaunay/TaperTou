import { describe, expect, it } from 'vitest';
import { AGES, POWERS, RACE_IDS, dirOf, type AgeId, type SimEvent, type SimState, type Unit } from '../../src/sim/index';
import { effectP, hasEffect } from '../../src/sim/effects';
import { arena, ctx, dummy, mid, order, pick, place, run, waitFor } from './core-harness';
import { strikeUnit } from '../../src/sim/fight';
import { blow } from './core-harness';

const lost = (u: Unit): number => u.maxHp - u.hp;
const tank = (over: Parameters<typeof dummy>[0] = {}): string => dummy({ hp: 1e6, radius: 30, ...over });

/** Lance un pouvoir au milieu du terrain et joue jusqu'à ce que tout soit retombé. */
function unleash(s: SimState, slot: 0 | 1 | 2, x = mid(s), ticks = 120): SimEvent[] {
  s.players[0]!.powers = [0, 0, 0];
  return [...order(s, 0, { k: 'power', slot, x }), ...run(s, ticks)];
}

describe('pouvoirs', () => {
  it('la frappe change à chaque âge, touche la zone annoncée et épargne les alliés', () => {
    const looks = new Set<string>();
    for (const age of [0, 1, 2, 3, 4, 5] as AgeId[]) {
      const s = arena({ startAge: age, seed: 3 });
      const foes = [-120, -60, 0, 60, 120].map((d) => place(s, 1, tank(), mid(s) + d));
      const far = place(s, 1, tank(), mid(s) + 420);
      const mate = place(s, 0, tank(), mid(s));
      const ev = unleash(s, 0);
      const d = POWERS.humans[0];
      expect(pick(ev, 'power')).toMatchObject([{ player: 0, slot: 0, power: d.id, age, x: mid(s), r: d.radius }]);
      const falls = pick(ev, 'powerHit');
      expect(falls.length).toBeGreaterThanOrEqual(7);
      expect(falls.every((e) => Math.abs(e.x - mid(s)) <= d.radius && e.team === 0)).toBe(true);
      expect(foes.filter((t) => lost(t) > 0).length, `âge ${age}`).toBeGreaterThanOrEqual(4);
      expect(lost(far) + lost(mate)).toBe(0);
      looks.add(pick(ev, 'hit')[0]!.fx + pick(ev, 'hit')[0]!.type);
      if (age === 1) expect(pick(ev, 'effect').some((e) => e.effect === 'burn')).toBe(true);
    }
    expect(looks.size).toBeGreaterThanOrEqual(5);
  });

  it('une frappe sur la porte abîme la base, bien moins que des troupes', () => {
    const s = arena();
    const { base } = s.players[1]!;
    unleash(s, 0, base.gate);
    const dealt = base.maxHp - base.hp;
    expect(dealt).toBeGreaterThan(50);
    expect(dealt).toBeLessThan(base.maxHp * 0.06);
  });

  it('recharge et âge minimal : un pouvoir ne part ni trop tôt ni deux fois', () => {
    for (const race of RACE_IDS) {
      const s = arena({ races: [race], startAge: 0 });
      const p = s.players[0]!;
      expect(pick(order(s, 0, { k: 'power', slot: 1, x: 900 }), 'deny')).toMatchObject([{ reason: 'age' }]);
      expect(pick(order(s, 0, { k: 'power', slot: 0, x: 900 }), 'power')).toHaveLength(1);
      expect(p.powers[0]).toBe(POWERS[race][0].cd * 20 - 1);
      expect(pick(order(s, 0, { k: 'power', slot: 0, x: 900 }), 'deny')).toMatchObject([{ reason: 'cooldown' }]);
      run(s, POWERS[race][0].cd * 20);
      expect(p.powers[0]).toBe(0);
      expect(p.stats.powers).toBe(1);
    }
  });

  it('un clic hors du terrain est ramené dedans', () => {
    const s = arena();
    expect(pick(order(s, 0, { k: 'power', slot: 0, x: 1e12 }), 'power')[0]!.x).toBe(s.width - 60);
    expect(pick(order(s, 1, { k: 'power', slot: 0, x: -5 }), 'power')[0]!.x).toBe(60);
  });

  describe('humains', () => {
    it('Ravitaillement : 35 % des PV en 5 s et du blindage, pour les alliés seulement', () => {
      const s = arena({ startAge: 1 });
      const mate = place(s, 0, dummy({ hp: 1000, armor: 40 }), mid(s));
      const foe = place(s, 1, dummy({ hp: 1000 }), mid(s) + 60);
      mate.hp = 200;
      foe.hp = 200;
      unleash(s, 1, mid(s), 60);
      expect(effectP(mate, 'guard')).toBeCloseTo(14, 6);
      run(s, 80);
      expect(mate.hp).toBeCloseTo(550, 0);
      expect(foe.hp).toBe(200);
      expect(s.zones).toEqual([]);
    });

    it('Embuscade : cinq volontaires pour 30 s, gratuits pour tout le monde', () => {
      const s = arena({ startAge: 2 });
      const p = s.players[0]!;
      const ev = unleash(s, 2, mid(s), 60);
      expect(pick(ev, 'spawn')).toHaveLength(5);
      expect(s.units).toHaveLength(5);
      expect(s.units.every((u) => u.owner === 0 && Math.abs(u.x - mid(s)) < 300)).toBe(true);
      expect(s.units.map((u) => u.def)).toEqual([...Array(3).fill('humans_2_melee'), ...Array(2).fill('humans_2_ranged')]);
      const foe = s.players[1]!;
      const before = foe.gold;
      strikeUnit(ctx(s), s.units[0]!, blow(null, { owner: 1, team: 1, dmg: 1e6 }));
      expect(foe.gold).toBe(before);
      expect(p.stats.losses).toBe(1);
      run(s, 600);
      expect(s.units).toHaveLength(0);
      expect(s.corpses).toEqual([]);
    });
  });

  describe('reptiliens', () => {
    it('Marais toxique : poison constant et ralentissement pendant 8 s', () => {
      const s = arena({ races: ['reptiles', 'humans'], startAge: 1 });
      const foe = place(s, 1, tank(), mid(s) + 40);
      const mate = place(s, 0, tank({ race: 'humans' }), mid(s));
      unleash(s, 1, mid(s), 50);
      expect(effectP(foe, 'slow')).toBe(0.4);
      run(s, 200);
      const dps = 11 * AGES[1]!.dmgMul;
      expect(lost(foe)).toBeGreaterThan(dps * 7);
      expect(lost(foe)).toBeLessThan(dps * 9.6);
      expect(lost(mate)).toBe(0);
    });

    it('Ruée : le troupeau traverse la zone dans le sens de l’attaque et balaie tout', () => {
      const s = arena({ races: ['reptiles', 'humans'], startAge: 2 });
      const foes = [-300, 0, 300].map((d) => place(s, 1, tank(), mid(s) + d));
      const ev = unleash(s, 2, mid(s), 120);
      const xs = pick(ev, 'powerHit').map((e) => e.x);
      expect(xs).toHaveLength(16);
      expect(xs.every((x, i) => i === 0 || x > xs[i - 1]!)).toBe(true);
      expect(foes.every((t) => lost(t) > 30 * AGES[2]!.dmgMul * 1.2)).toBe(true);
    });
  });

  describe('machines', () => {
    it('Surtension : grille les boucliers, étourdit, et accélère les machines alliées', () => {
      const s = arena({ races: ['machines', 'humans'], startAge: 1 });
      const [flesh, mech] = [place(s, 1, tank(), mid(s) + 30), place(s, 1, tank({ tags: ['mech'] }), mid(s) - 30)];
      const mate = place(s, 0, tank({ tags: ['mech'], race: 'humans' }), mid(s));
      flesh.shield = flesh.maxShield = 400;
      s.players[0]!.powers = [0, 0, 0];
      order(s, 0, { k: 'power', slot: 1, x: mid(s) });
      waitFor(s, 'powerHit', 30);
      expect(flesh.shield).toBe(0);
      const stun = (u: Unit): number => u.fx.find((e) => e.k === 'stun')?.t ?? 0;
      expect(stun(mech)).toBeGreaterThan(45);
      expect(stun(flesh)).toBeGreaterThan(15);
      expect(stun(flesh)).toBeLessThan(25);
      expect(effectP(mate, 'haste')).toBe(0.35);
    });

    it('Livraison Colosse : écrase la zone, tire, puis repart au bout de 24 s', () => {
      const s = arena({ races: ['machines', 'humans'], startAge: 2 });
      const foe = place(s, 1, tank(), mid(s) + 90);
      const ev = unleash(s, 2, mid(s), 200);
      expect(pick(ev, 'spawn')).toMatchObject([{ def: 'machines_sentinel', owner: 0 }]);
      expect(pick(ev, 'hit').filter((e) => e.dst === foe.id).length).toBeGreaterThan(8);
      expect(pick(ev, 'shot').length).toBeGreaterThan(5);
      run(s, 320);
      expect(s.units.map((u) => u.id)).toEqual([foe.id]);
    });
  });

  describe('morts-vivants', () => {
    it('Réveil des troupes : relève les cadavres des deux camps, huit au plus, trois au moins', () => {
      const s = arena({ races: ['undead', 'humans'], startAge: 1 });
      const id = dummy();
      for (let i = 0; i < 11; i++) s.corpses.push({ id: 500 + i, def: id, owner: i % 2, team: (i % 2) as 0 | 1, x: mid(s) + 10 * i, y: 50, t: 400, level: 1 });
      const ev = unleash(s, 1, mid(s), 30);
      expect(pick(ev, 'rise')).toHaveLength(8);
      expect(s.corpses.map((q) => q.id)).toEqual([508, 509, 510]);
      expect(s.units.every((u) => u.def === 'undead_risen' && u.life > 0)).toBe(true);
      const clean = arena({ races: ['undead', 'humans'], startAge: 1 });
      expect(pick(unleash(clean, 1, mid(clean), 30), 'rise')).toHaveLength(3);
      run(clean, 520);
      expect(clean.units).toHaveLength(0);
    });

    it('La Faucheuse : achève sous 35 %, blesse les autres, soigne son camp selon les âmes', () => {
      const s = arena({ races: ['undead', 'humans'], startAge: 2 });
      const [weak, strong, giant] = [dummy({ hp: 1000, race: 'humans' }), dummy({ hp: 1000 }), dummy({ hp: 1000, role: 'giant', tags: ['organic', 'large'] })].map((id, i) => place(s, 1, id, mid(s) - 60 + 60 * i));
      weak!.hp = 340;
      weak!.shield = 900;
      giant!.hp = 340;
      const mate = place(s, 0, dummy({ hp: 1000 }), mid(s) + 100);
      mate.hp = 100;
      unleash(s, 2, mid(s), 30);
      expect(weak!.hp).toBe(0);
      expect(giant!.hp).toBeGreaterThan(0);
      expect(lost(strong!)).toBeGreaterThan(30);
      expect(strong!.hp).toBeGreaterThan(500);
      expect(mate.hp).toBeCloseTo(250, 6); // 10 % + 5 % par âme
    });
  });

  it('un joueur éliminé ne reçoit plus ni largage ni relevés', () => {
    for (const [race, slot] of [['humans', 2], ['machines', 2], ['undead', 1]] as const) {
      const s = arena({ races: [race], size: 2, startAge: 2 });
      order(s, 0, { k: 'power', slot, x: mid(s) });
      order(s, 0, { k: 'surrender' });
      run(s, 60);
      expect(s.units, race).toHaveLength(0);
    }
  });

  it('Ciel capricieux : la foudre ne choisit pas son camp', () => {
    const s = arena({ mutators: ['storm'], seed: 11 });
    const row = Array.from({ length: 40 }, (_, i) => place(s, (i % 2) as 0 | 1, tank(), 950 + 50 * i));
    const ev = run(s, 900);
    expect(pick(ev, 'power').every((e) => e.power === 'storm')).toBe(true);
    const falls = pick(ev, 'powerHit');
    expect(falls.length).toBe(21);
    for (const team of [0, 1]) expect(row.some((u) => u.team === team && lost(u) > 0)).toBe(true);
    expect(pick(ev, 'gold').filter((e) => e.why === 'kill')).toEqual([]);
    for (const p of s.players) expect(p.base.hp).toBe(p.base.maxHp);
  });

  it('les zones marchent pareil dans les deux sens', () => {
    const swept = [0, 1].map((id) => {
      const s = arena({ races: ['reptiles'], startAge: 2 });
      const dir = dirOf(s.players[id]!.team);
      const ev = [...order(s, id, { k: 'power', slot: 2, x: mid(s) }), ...run(s, 100)];
      return pick(ev, 'powerHit').map((e) => (e.x - mid(s)) * dir);
    });
    expect(swept[0]).toEqual(swept[1]);
  });

  it('un étourdissement de pouvoir n’accroche pas une unité invulnérable', () => {
    const s = arena({ races: ['machines', 'humans'], startAge: 1 });
    const u = place(s, 1, dummy({ hp: 60, skills: [{ id: 'laststand', hp: 0.5 }] }), mid(s));
    u.hp = 1;
    unleash(s, 1, mid(s), 25);
    expect(u.stood).toBe(true);
    expect(hasEffect(u, 'stun')).toBe(false);
  });
});
