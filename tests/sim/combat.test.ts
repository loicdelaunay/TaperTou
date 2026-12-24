import { describe, expect, it } from 'vitest';
import {
  BOUNTY, CORPSE_TICKS, DAMAGE_TABLE, LEVEL_DMG, LEVEL_HP, LEVEL_XP, MAX_CORPSES, RICOCHET_K, RICOCHET_MAX, ROLE_LEVEL_BONUS, TICK_RATE,
  type ArmorType, type DamageType, type EffectKind, type SimEvent, type SimState, type Unit,
} from '../../src/sim/index';
import { addEffect, effectP } from '../../src/sim/effects';
import { RICOCHET, gainUnitXp, mitigate, rawDamage, ricochetChance, splashUnits, strikeStruct, strikeUnit, worthOf } from '../../src/sim/fight';
import { fireProjectile } from '../../src/sim/projectiles';
import { refreshPlayer } from '../../src/sim/state';
import { BOW, alive, arena, blow, ctx, def, dummy, learn, mean, mid, pick, place, run, until, waitFor } from './core-harness';

const TYPES: DamageType[] = ['slash', 'pierce', 'blunt', 'explosive', 'energy'];
const ARMORS: ArmorType[] = ['flesh', 'leather', 'mail', 'plate', 'shield', 'structure'];

/** Frappe n fois une cible remise à neuf et renvoie ce que strikeUnit a rendu. */
function hammer(s: SimState, t: Unit, n: number, over: Parameters<typeof blow>[1]): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    t.hp = t.maxHp;
    out.push(strikeUnit(ctx(s), t, blow(null, over)));
  }
  return out;
}

describe('dégâts', () => {
  it('chaque type de dégâts suit la table contre chaque armure, à ±10 %', () => {
    const s = arena();
    for (const armorType of ARMORS) {
      const t = place(s, 1, dummy({ armorType, hp: 1e6 }), mid(s));
      for (const type of TYPES) {
        const list = hammer(s, t, 60, { type });
        const want = 100 * DAMAGE_TABLE[type][armorType];
        expect(Math.min(...list), `${type}/${armorType}`).toBeGreaterThanOrEqual(want * 0.9 - 1e-9);
        expect(Math.max(...list), `${type}/${armorType}`).toBeLessThanOrEqual(want * 1.1 + 1e-9);
        expect(mean(list) / want, `${type}/${armorType}`).toBeCloseTo(1, 1);
      }
    }
  });

  it('la table garde ses forces et ses faiblesses : contondant contre plaques, énergie contre boucliers, explosif contre bâtiments', () => {
    expect(DAMAGE_TABLE.blunt.plate).toBeGreaterThan(2 * DAMAGE_TABLE.slash.plate);
    expect(Math.max(...TYPES.map((t) => DAMAGE_TABLE[t].shield))).toBe(DAMAGE_TABLE.energy.shield);
    expect(Math.max(...TYPES.map((t) => DAMAGE_TABLE[t].structure))).toBe(DAMAGE_TABLE.explosive.structure);
  });

  it('le blindage réduit, la pénétration l’annule, et il reste toujours 8 % des dégâts', () => {
    expect(mitigate(100, 0)).toBe(100);
    expect(mitigate(100, 60)).toBe(50);
    expect(mitigate(100, -30)).toBe(100);
    expect(mitigate(100, 1e9)).toBe(8);
    const s = arena();
    const t = place(s, 1, dummy({ armor: 60, hp: 1e6 }), mid(s));
    expect(mean(hammer(s, t, 80, { how: 'area' }))).toBeCloseTo(50, -1);
    expect(mean(hammer(s, t, 80, { how: 'area', pen: 60 }))).toBeCloseTo(100, -1);
    expect(mean(hammer(s, t, 80, { how: 'area', pen: 500 }))).toBeCloseTo(100, -1); // trop de pénétration n'ajoute rien
  });

  it('le bouclier encaisse d’abord, puis les PV, et le total est exact', () => {
    const s = arena();
    const t = place(s, 1, dummy({ hp: 1000 }), mid(s));
    t.shield = 40;
    const dealt = strikeUnit(ctx(s), t, blow(null));
    expect(t.shield).toBe(0);
    expect(t.maxHp - t.hp).toBeCloseTo(dealt - 40, 6);
    // Un coup démesuré ne compte que ce qu'il restait à prendre.
    t.hp = 5;
    expect(strikeUnit(ctx(s), t, blow(null, { dmg: 1e5 }))).toBe(5);
    expect(s.players[0]!.stats.dmgUnits).toBeCloseTo(dealt + 5, 6);
  });

  it('dégâts en plus ou en moins : force, faiblesse, marque, chasseur', () => {
    const s = arena();
    const a = place(s, 0, dummy(), mid(s) - 60);
    const t = place(s, 1, dummy({ hp: 1e6 }), mid(s));
    const big = place(s, 1, dummy({ hp: 1e6, tags: ['organic', 'large'] }), mid(s) + 60);
    const hit = (v: Unit, over = {}): number => mean(Array.from({ length: 60 }, () => strikeUnit(ctx(s), v, blow(a, { how: 'area', ...over }))));
    expect(hit(t)).toBeCloseTo(100, -1);
    addEffect(ctx(s), a, 'might', 9, 0.5, 0);
    expect(hit(t)).toBeCloseTo(150, -1);
    addEffect(ctx(s), a, 'weak', 9, 0.4, 1);
    expect(hit(t)).toBeCloseTo(90, -1);
    a.fx = [];
    expect(hit(t, { hunter: 2 })).toBeCloseTo(100, -1);
    expect(hit(big, { hunter: 2 })).toBeCloseTo(200, -1);
    addEffect(ctx(s), t, 'mark', 9, 0.3, 0);
    expect(hit(t)).toBeCloseTo(130, -1);
  });
});

describe('ricochets, critiques, esquives, parades', () => {
  it('la chance de ricochet dépend du blindage qui reste à percer, pas du rapport entre les deux', () => {
    expect(ricochetChance(50, 50, 0.3)).toBe(0);
    expect(ricochetChance(50, 80, 0.3)).toBe(0);
    expect(ricochetChance(-5, 0, 0.3)).toBe(0);
    expect(ricochetChance(100, 100 - RICOCHET_K, 0)).toBeCloseTo(0.5, 6);
    expect(ricochetChance(80, 60, 0)).toBeCloseTo(ricochetChance(20, 0, 0), 6);
    expect(ricochetChance(3, 0, 0)).toBeLessThan(0.08); // une chemise n'arrête pas les balles
    expect(ricochetChance(100, 0, 0.5)).toBe(RICOCHET_MAX);
  });

  it('un ricochet perd le tir : aucun dégât, au bon taux', () => {
    const s = arena();
    const t = place(s, 1, dummy({ armor: 40, hp: 1e6 }), mid(s));
    const list = hammer(s, t, 3000, { how: 'projectile', type: 'pierce', pen: 20 });
    const rate = list.filter((d) => d === RICOCHET).length / list.length;
    expect(Math.abs(rate - ricochetChance(40, 20, 0))).toBeLessThan(0.035);
    expect(list.filter((d) => d !== RICOCHET).every((d) => d > 0)).toBe(true);
    expect(s.players[1]!.stats.ricochets).toBe(list.filter((d) => d === RICOCHET).length);
  });

  it('jamais de ricochet sur un critique, avec assez de pénétration, ou pour autre chose qu’un tir', () => {
    const s = arena();
    const t = place(s, 1, dummy({ armor: 80, hp: 1e6, ricochet: 0.6 }), mid(s));
    for (const over of [{ how: 'projectile', crit: 1 }, { how: 'projectile', pen: 80 }, { how: 'melee' }, { how: 'area' }] as const) {
      expect(hammer(s, t, 300, over).every((d) => d > 0)).toBe(true);
    }
  });

  it('un critique multiplie les dégâts et ignore la moitié du blindage', () => {
    const s = arena();
    const t = place(s, 1, dummy({ armor: 60, hp: 1e6 }), mid(s));
    const crit = mean(hammer(s, t, 200, { how: 'area', crit: 1, critMult: 2 }));
    expect(crit / mitigate(200, 30)).toBeCloseTo(1, 1);
    const rate = (() => {
      s.players[0]!.stats.crits = 0;
      hammer(s, t, 3000, { how: 'area', crit: 0.25 });
      return s.players[0]!.stats.crits / 3000;
    })();
    expect(Math.abs(rate - 0.25)).toBeLessThan(0.035);
  });

  it('on esquive une lame ou un tir, jamais une explosion, jamais étourdi ou enraciné', () => {
    const s = arena();
    const t = place(s, 1, dummy({ dodge: 0.5, hp: 1e6 }), mid(s));
    const misses = (how: 'melee' | 'projectile' | 'area'): number => hammer(s, t, 1200, { how }).filter((d) => d === 0).length / 1200;
    expect(Math.abs(misses('melee') - 0.5)).toBeLessThan(0.06);
    expect(Math.abs(misses('projectile') - 0.5)).toBeLessThan(0.06);
    expect(misses('area')).toBe(0);
    addEffect(ctx(s), t, 'root', 5, 1, 0);
    expect(misses('melee')).toBe(0);
    t.fx = [];
    addEffect(ctx(s), t, 'stun', 5, 1, 0);
    expect(misses('projectile')).toBe(0);
  });

  it('la parade bloque la mêlée et riposte une seule fois, sans boucle de contre-attaques', () => {
    const s = arena();
    const parry = [{ id: 'parry', chance: 0.6, counter: 1.5 }] as const;
    const a = place(s, 0, dummy({ hp: 1e6, skills: [...parry] }), mid(s) - 40);
    const t = place(s, 1, dummy({ hp: 1e6, skills: [...parry], weapon: { dmg: 40 } }), mid(s));
    const c = ctx(s);
    const before = a.hp;
    let parried = 0;
    for (let i = 0; i < 1000; i++) if (strikeUnit(c, t, blow(a)) === 0) parried++;
    expect(Math.abs(parried / 1000 - 0.6)).toBeLessThan(0.06);
    expect(s.players[1]!.stats.parries).toBe(parried);
    expect(s.players[0]!.stats.parries).toBe(0);
    expect((before - a.hp) / parried / (40 * 1.5)).toBeCloseTo(1, 1);
    for (const how of ['projectile', 'area'] as const) expect(hammer(s, t, 200, { how }).every((d) => d > 0)).toBe(true);
    addEffect(c, t, 'stun', 5, 1, 0);
    expect(hammer(s, t, 200, { how: 'melee' }).every((d) => d > 0)).toBe(true);
  });

  it('une unité qui sort, se relève ou est invulnérable ne prend rien', () => {
    const s = arena();
    const t = place(s, 1, dummy(), mid(s));
    for (const act of ['spawn', 'rise'] as const) {
      t.act = act;
      expect(strikeUnit(ctx(s), t, blow(null))).toBe(0);
    }
    t.act = 'idle';
    addEffect(ctx(s), t, 'invuln', 1, 1, 1);
    expect(strikeUnit(ctx(s), t, blow(null))).toBe(0);
    rawDamage(ctx(s), t, 500, 0, 0, 'pierce', 'poison', 1);
    expect(t.hp).toBe(t.maxHp);
  });
});

describe('recul et zones', () => {
  const shove = (radius: number, knock: number): { x: number; z: number } => {
    const s = arena();
    const t = place(s, 1, dummy({ radius, hp: 1e6 }), mid(s));
    strikeUnit(ctx(s), t, blow(null, { knock, dir: 1 }));
    let z = 0;
    run(s, 40, () => { z = Math.max(z, t.z); });
    return { x: t.x - mid(s), z };
  };

  it('le recul pousse loin du frappeur, moins les gros gabarits, et retombe toujours', () => {
    const small = shove(22, 100);
    const big = shove(64, 100);
    expect(small.x).toBeGreaterThan(25);
    expect(small.x).toBeLessThan(60);
    expect(big.x).toBeGreaterThan(0);
    expect(big.x).toBeLessThan(small.x / 6);
    expect(shove(22, 60).z).toBe(0);
    expect(shove(22, 250).z).toBeGreaterThan(10);
  });

  it('des poussées simultanées ne s’additionnent pas, mais deux poussées opposées se compensent', () => {
    const s = arena();
    const t = place(s, 1, dummy({ hp: 1e6 }), mid(s));
    const c = ctx(s);
    for (const knock of [50, 80, 30, 80]) strikeUnit(c, t, blow(null, { knock, dir: 1 }));
    expect(t.vx).toBeCloseTo(80 * 0.09, 6);
    strikeUnit(c, t, blow(null, { knock: 80, dir: -1 }));
    expect(t.vx).toBeCloseTo(0, 6);
  });

  it('une explosion repousse vers l’extérieur, faiblit au bord et épargne son camp', () => {
    const s = arena();
    const at = mid(s);
    const near = place(s, 1, dummy({ hp: 1e6 }), at + 5);
    const left = place(s, 1, dummy({ hp: 1e6 }), at - 80);
    const right = place(s, 1, dummy({ hp: 1e6 }), at + 80);
    const far = place(s, 1, dummy({ hp: 1e6 }), at + 200);
    const friend = place(s, 0, dummy({ hp: 1e6 }), at + 10);
    expect(splashUnits(ctx(s), at, 65, 80, blow(null, { knock: 100 }))).toBe(3);
    const lost = (u: Unit): number => u.maxHp - u.hp;
    expect(lost(near)).toBeGreaterThan(80);
    expect(lost(left)).toBeLessThan(75);
    expect(lost(left)).toBeGreaterThan(45);
    expect(lost(far) + lost(friend)).toBe(0);
    expect(left.vx).toBeLessThan(0);
    expect(right.vx).toBeGreaterThan(0);
  });

  it('l’éclaboussure d’un coup de marteau ne projette personne vers le frappeur', () => {
    const s = arena();
    const id = def({ weapon: { knock: 100, splash: 60, range: 60, dmg: 50 }, radius: 30 });
    const a = place(s, 0, id, mid(s));
    const t = place(s, 1, dummy({ hp: 1e6 }), mid(s) + 100);
    const inside = place(s, 1, dummy({ hp: 1e6 }), mid(s) + 55, { y: 120 });
    a.tk = 1;
    a.tid = t.id;
    a.act = 'windup';
    a.actDur = 1;
    const ev = run(s, 1);
    expect(pick(ev, 'hit').map((e) => e.dst).sort()).toEqual([t.id, inside.id]);
    expect(pick(ev, 'hit').every((e) => e.dir === 1)).toBe(true);
  });
});

describe('effets', () => {
  const target = (over: Parameters<typeof dummy>[0] = {}): { s: SimState; t: Unit } => {
    const s = arena();
    return { s, t: place(s, 1, dummy({ hp: 1e5, ...over }), mid(s)) };
  };

  it('un poison de 20 PV/s pendant 3 s retire 60 PV, à une impulsion près', () => {
    const { s, t } = target();
    addEffect(ctx(s), t, 'poison', 3, 20, 0);
    run(s, 80);
    expect(t.maxHp - t.hp).toBeCloseTo(60, -1);
    expect(t.fx).toEqual([]);
  });

  it('les dégâts sur la durée se renforcent, mais jamais au-delà de trois fois', () => {
    const { s, t } = target();
    const c = ctx(s);
    addEffect(c, t, 'burn', 3, 10, 0);
    addEffect(c, t, 'burn', 3, 10, 0);
    expect(effectP(t, 'burn')).toBeCloseTo(13.5, 6);
    for (let i = 0; i < 100; i++) addEffect(c, t, 'burn', 3, 10, 0);
    expect(effectP(t, 'burn')).toBeCloseTo(30, 6);
    addEffect(c, t, 'burn', 3, 1, 0); // un petit coup de plus n'affaiblit rien
    expect(effectP(t, 'burn')).toBeCloseTo(30, 6);
  });

  it('le plus fort gagne, avec sa propre durée', () => {
    const { s, t } = target();
    const c = ctx(s);
    addEffect(c, t, 'slow', 10, 0.1, 0);
    addEffect(c, t, 'slow', 1, 0.5, 0);
    expect(t.fx.find((e) => e.k === 'slow')).toMatchObject({ p: 0.5, t: 20 });
    addEffect(c, t, 'slow', 10, 0.2, 0);
    expect(t.fx.find((e) => e.k === 'slow')).toMatchObject({ p: 0.5, t: 20 });
    addEffect(c, t, 'slow', 3, 0.5, 0);
    expect(t.fx.find((e) => e.k === 'slow')).toMatchObject({ p: 0.5, t: 60 });
  });

  it('immunités : machines, morts-vivants, géants et champions', () => {
    const lasting = (over: Parameters<typeof dummy>[0], k: EffectKind): number => {
      const { s, t } = target(over);
      addEffect(ctx(s), t, k, 5, 1, 0);
      return t.fx.find((e) => e.k === k)?.t ?? 0;
    };
    const mech = { tags: ['mech'] as ['mech'] };
    const undead = { tags: ['undead'] as ['undead'] };
    expect(lasting({}, 'poison')).toBe(100);
    for (const k of ['poison', 'bleed', 'fear'] as const) expect(lasting(mech, k)).toBe(0);
    expect(lasting(mech, 'burn')).toBe(50);
    expect(lasting(mech, 'stun')).toBe(100);
    for (const k of ['bleed', 'fear'] as const) expect(lasting(undead, k)).toBe(0);
    expect(lasting(undead, 'poison')).toBe(50);
    expect(lasting({ role: 'giant' }, 'stun')).toBe(30);
    expect(lasting({ role: 'champion' }, 'root')).toBe(45);
    expect(lasting({ role: 'giant' }, 'slow')).toBe(100);
  });

  it('étourdie, une unité ne fait rien ; enracinée, elle frappe mais ne bouge pas ; apeurée, elle fuit', () => {
    const s = arena();
    const u = place(s, 0, def(), mid(s) - 200);
    place(s, 1, dummy({ hp: 1e6 }), mid(s));
    addEffect(ctx(s), u, 'stun', 1, 1, 1);
    let x = u.x;
    expect(pick(run(s, 19), 'attack')).toHaveLength(0);
    expect(u.x).toBe(x);
    run(s, 5);
    expect(u.x).toBeGreaterThan(x);
    addEffect(ctx(s), u, 'root', 1, 1, 1);
    x = u.x;
    run(s, 10);
    expect(u.x).toBe(x);
    expect(u.act).toBe('idle');
    u.fx = [];
    addEffect(ctx(s), u, 'fear', 1, 1, 1);
    run(s, 10);
    expect(u.x).toBeLessThan(x - 25);
    expect(u.face).toBe(-1);
    u.fx = [];
    until(s, () => u.act === 'windup');
    addEffect(ctx(s), u, 'root', 5, 1, 1);
    x = u.x;
    expect(pick(run(s, 60), 'attack').length).toBeGreaterThanOrEqual(2);
    expect(u.x).toBe(x);
  });

  it('en l’air, une unité ne fait rien ; à terre, le ralentissement et la hâte changent sa marche', () => {
    const s = arena();
    const u = place(s, 0, def({ hp: 1e6 }), mid(s) - 46);
    place(s, 1, dummy({ hp: 1e6 }), mid(s));
    u.z = 40;
    expect(pick(until(s, () => u.z <= 6), 'attack')).toHaveLength(0);
    expect(s.tick).toBeGreaterThan(6);
    const walk = (k: EffectKind | null, p: number): number => {
      const w = arena();
      const v = place(w, 0, def(), mid(w));
      if (k) addEffect(ctx(w), v, k, 60, p, 0);
      run(w, 20);
      return v.x - mid(w);
    };
    expect(walk(null, 0)).toBeCloseTo(80, 6);
    expect(walk('slow', 0.4)).toBeCloseTo(48, 6);
    expect(walk('slow', 0.95)).toBeCloseTo(16, 6); // jamais tout à fait à l'arrêt
    expect(walk('haste', 0.5)).toBeCloseTo(104, 6);
  });

  it('étourdir pendant une incantation l’annule', () => {
    const s = arena();
    const u = place(s, 0, def({ hp: 1e6, skills: [{ id: 'aimed', cd: 9, dmg: 2, pen: 1 }], weapon: BOW }), mid(s) - 200);
    place(s, 1, dummy({ hp: 1e6 }), mid(s));
    until(s, () => u.act === 'cast');
    addEffect(ctx(s), u, 'stun', 1, 1, 1);
    expect(u.skill).toBe(-1);
    expect(pick(run(s, 22), 'skill')).toHaveLength(0);
  });

  it('un effet appliqué à une unité tombée ne la réveille pas', () => {
    const { s, t } = target();
    t.hp = 0;
    addEffect(ctx(s), t, 'stun', 1, 1, 0);
    expect(t.fx).toEqual([]);
    expect(t.act).toBe('walk');
  });
});

describe('armes', () => {
  const shots = (ev: readonly SimEvent[]): number => pick(ev, 'shot').length;

  it('la cadence et le temps d’armement sont ceux de la fiche, au tick près', () => {
    const s = arena();
    const u = place(s, 0, def({ weapon: { cooldown: 0.8, windup: 0.25 } }), mid(s) - 60);
    place(s, 1, dummy({ hp: 1e6 }), mid(s));
    const at: number[] = [];
    const hits: number[] = [];
    run(s, 200, () => {
      if (u.act === 'windup' && u.actT === 0) at.push(s.tick);
      if (u.act === 'recover' && u.actT === 0) hits.push(s.tick);
    });
    expect(new Set(at.slice(1).map((t, i) => t - at[i]!))).toEqual(new Set([16]));
    expect(new Set(hits.map((t, i) => t - at[i]!))).toEqual(new Set([5]));
  });

  it('la hâte accélère, le ralentissement freine la cadence', () => {
    const rate = (k: EffectKind | null, p: number): number => {
      const s = arena();
      const u = place(s, 0, def(), mid(s) - 40);
      place(s, 1, dummy({ hp: 1e6 }), mid(s));
      if (k) addEffect(ctx(s), u, k, 60, p, 0);
      return pick(run(s, 400), 'attack').length;
    };
    expect(rate(null, 0)).toBe(20);
    expect(rate('haste', 0.5)).toBeGreaterThan(28);
    expect(rate('slow', 0.6)).toBeLessThan(16);
  });

  it('un tir tendu suit sa cible, arrive à l’heure et ne touche qu’elle', () => {
    const s = arena();
    const a = place(s, 0, def({ speed: 0, weapon: BOW, melee: {} }), mid(s) - 280);
    const t = place(s, 1, dummy({ hp: 1e6 }), mid(s));
    until(s, () => s.projectiles.length === 1);
    const p = s.projectiles[0]!;
    const left = p.dur - p.t;
    t.x += 30;
    const ev = run(s, left);
    expect(s.projectiles).toHaveLength(0);
    expect(pick(ev, 'hit')).toMatchObject([{ dst: t.id, src: a.id, dstKind: 1, fx: 'arrow', dir: 1 }]);
  });

  it('si la cible tombe pendant le vol, la flèche touche celui qui se tient au même endroit', () => {
    const s = arena();
    place(s, 0, def({ speed: 0, weapon: BOW, melee: {} }), mid(s) - 280);
    const t = place(s, 1, dummy(), mid(s));
    until(s, () => s.projectiles.length === 1);
    const heir = place(s, 1, dummy({ hp: 1e6 }), mid(s) + 12);
    t.hp = 0;
    const ev = run(s, 15);
    expect(pick(ev, 'hit')[0]).toMatchObject({ dst: heir.id });
  });

  it('rafale : le bon nombre de tirs, au bon rythme, interrompue par un étourdissement', () => {
    const id = def({ speed: 0, weapon: { ...BOW, burst: 4, burstDelay: 0.15, cooldown: 3 }, melee: {} });
    const s = arena();
    const u = place(s, 0, id, mid(s) - 200);
    place(s, 1, dummy({ hp: 1e6 }), mid(s));
    const at: number[] = [];
    for (let i = 0; i < 50; i++) if (shots(run(s, 1)) > 0) at.push(s.tick);
    expect(at.map((t) => t - at[0]!)).toEqual([0, 3, 6, 9]);
    waitFor(s, 'shot', 100);
    addEffect(ctx(s), u, 'stun', 1, 1, 1);
    expect(shots(run(s, 15))).toBe(0);
  });

  it('un ricochet annule aussi l’explosion d’un obus', () => {
    const s = arena();
    place(s, 0, def({ speed: 0, weapon: { ...BOW, splash: 90 }, melee: {} }), mid(s) - 250);
    const t = place(s, 1, dummy({ hp: 1e6, armor: 90, ricochet: 0.6 }), mid(s));
    const beside = place(s, 1, dummy({ hp: 1e6 }), mid(s) + 60);
    let bounced = 0;
    for (let i = 0; i < 40; i++) {
      const ev = until(s, () => s.projectiles.length === 1);
      ev.push(...until(s, () => s.projectiles.length === 0));
      const rico = pick(ev, 'ricochet').length > 0;
      if (rico) bounced++;
      expect(pick(ev, 'blast').length).toBe(rico ? 0 : 1);
      expect(pick(ev, 'hit').some((e) => e.dst === beside.id)).toBe(!rico);
    }
    expect(bounced).toBeGreaterThan(15);
    expect(t.hp).toBeLessThan(t.maxHp);
  });

  it.each([0, 1] as const)('un tir perforant traverse dans l’ordre, du premier au dernier (camp %i)', (team) => {
    const s = arena();
    const dir = team === 0 ? 1 : -1;
    place(s, team, def({ speed: 0, weapon: { ...BOW, pierce: 2, projSpeed: 1600 }, melee: {} }), mid(s) - dir * 250);
    const line = [0, 1, 2, 3].map((i) => place(s, team === 0 ? 1 : 0, dummy({ hp: 1e6, radius: 18 }), mid(s) + dir * i * 30));
    const ev = until(s, () => s.projectiles.length === 1);
    ev.push(...until(s, () => s.projectiles.length === 0));
    expect(pick(ev, 'hit').map((e) => e.dst)).toEqual(line.slice(0, 3).map((u) => u.id));
  });

  it('un tir perforant s’arrête sur le mur, puis sur la porte', () => {
    for (const wall of [true, false]) {
      const s = arena();
      const foe = s.players[1]!;
      if (wall) foe.base.wall = { level: 1, hp: 500, maxHp: 500 };
      place(s, 0, def({ speed: 0, weapon: { ...BOW, pierce: 3, projSpeed: 1600 }, melee: {} }), foe.base.gate - 310);
      const hidden = place(s, 1, dummy({ hp: 1e6 }), foe.base.gate + 60);
      const ev = run(s, 30);
      expect(pick(ev, 'hit')).toMatchObject([{ dst: 1, dstKind: wall ? 2 : 3 }]);
      expect(hidden.hp).toBe(hidden.maxHp);
      expect(wall ? foe.base.wall.hp : foe.base.hp).toBeLessThan(wall ? 500 : foe.base.maxHp);
    }
  });

  it('une cloche retombe au sol à l’heure, frappe toute une zone et passe par-dessus le mur', () => {
    const lob = { ...BOW, kind: 'lob' as const, splash: 60, minRange: 100, projSpeed: 400 };
    const s = arena();
    place(s, 0, def({ speed: 0, weapon: lob, melee: {} }), mid(s) - 280);
    const group = [0, 1, 2].map((i) => place(s, 1, dummy({ hp: 1e6 }), mid(s) - 30 + 30 * i));
    until(s, () => s.projectiles.length === 1);
    const p = s.projectiles[0]!;
    let low = 1e9;
    const ev = until(s, () => { low = Math.min(low, p.z); return s.projectiles.length === 0; });
    expect(p.t).toBe(p.dur);
    expect(p.z).toBeCloseTo(0, 6);
    expect(low).toBeGreaterThan(-1e-6);
    expect(pick(ev, 'blast')).toMatchObject([{ r: 60 }]);
    expect(group.every((u) => u.hp < u.maxHp)).toBe(true);

    const siege = arena();
    const foe = siege.players[1]!;
    foe.base.wall = { level: 1, hp: 500, maxHp: 500 };
    place(siege, 0, def({ speed: 0, weapon: lob, melee: {} }), foe.base.gate - 280);
    run(siege, 60);
    expect(foe.base.wall.hp).toBe(500);
    expect(foe.base.hp).toBeLessThan(foe.base.maxHp);
    // Une bombe qui tombe sur le mur, elle, abîme le mur.
    const { hp } = foe.base;
    siege.projectiles = [];
    fireProjectile(ctx(siege), siege.units[0]!, { ...BOW, ...lob }, 1, { tk: 0, tid: -1, x: foe.base.gate - 80 });
    siege.units = [];
    run(siege, 40);
    expect(foe.base.wall.hp).toBeLessThan(500);
    expect(foe.base.hp).toBe(hp);
  });

  it('une cloche anticipe la marche de sa cible', () => {
    const s = arena();
    place(s, 0, def({ speed: 0, weapon: { ...BOW, kind: 'lob', range: 420, projSpeed: 300, splash: 30 }, melee: {} }), mid(s) - 420);
    const runner = place(s, 1, def({ hp: 1e6, speed: 120, weapon: { range: 1 } }), mid(s) + 20);
    const ev = waitFor(s, 'blast', 80);
    expect(Math.abs(pick(ev, 'blast')[0]!.x - runner.x)).toBeLessThan(70);
    expect(runner.x).toBeLessThan(mid(s) - 120); // elle a beaucoup avancé entre le tir et l'impact
  });

  it('un lanceur à portée minimale recule au lieu de tirer à bout portant', () => {
    const s = arena();
    const u = place(s, 0, def({ weapon: { ...BOW, kind: 'lob', minRange: 200 } }), mid(s));
    place(s, 1, dummy({ hp: 1e6 }), mid(s) + 150);
    const ev = run(s, 14);
    expect(pick(ev, 'attack')).toHaveLength(0);
    expect(u.x).toBeLessThan(mid(s) - 25);
    waitFor(s, 'attack', 200);
    expect(u.x).toBeLessThan(mid(s) - 80);
  });

  it('un rayon touche tout de suite, sans esquive ni ricochet, et transperce si sa fiche le dit', () => {
    const s = arena();
    place(s, 0, def({ speed: 0, weapon: { ...BOW, kind: 'beam', type: 'energy', pierce: 2 }, melee: {} }), mid(s) - 200);
    const line = [0, 1, 2, 3].map((i) => place(s, 1, dummy({ hp: 1e6, dodge: 0.6, ricochet: 0.7, armor: 50 }), mid(s) + 26 * i));
    const aside = place(s, 1, dummy({ hp: 1e6 }), mid(s) + 30, { y: 125 });
    const ev = until(s, () => line[0]!.hp < line[0]!.maxHp);
    expect(pick(ev, 'hit').map((e) => e.dst)).toEqual(line.slice(0, 3).map((u) => u.id));
    expect(pick(ev, 'beam')).toHaveLength(1);
    expect(aside.hp).toBe(aside.maxHp);
    expect(s.projectiles).toHaveLength(0);
  });

  it('un souffle prend tout ce qui est devant, rien derrière, et brûle aussi les bâtiments', () => {
    const cone = { ...BOW, kind: 'cone' as const, range: 110, type: 'energy' as const };
    const s = arena();
    const u = place(s, 0, def({ speed: 0, weapon: cone }), mid(s));
    const front = [60, 90, 120].map((d) => place(s, 1, dummy({ hp: 1e6 }), mid(s) + d));
    const back = place(s, 1, dummy({ hp: 1e6 }), mid(s) - 60);
    u.tk = 1;
    u.tid = front[0]!.id;
    until(s, () => front[0]!.hp < front[0]!.maxHp);
    expect(front.every((v) => v.hp < v.maxHp)).toBe(true);
    expect(back.hp).toBe(back.maxHp);

    const siege = arena();
    const foe = siege.players[1]!;
    place(siege, 0, def({ weapon: cone }), foe.base.gate - 100);
    run(siege, 30);
    expect(foe.base.hp).toBeLessThan(foe.base.maxHp);
  });

  it('un tireur approché sort son arme de secours et la range quand l’ennemi s’éloigne', () => {
    const s = arena();
    const u = place(s, 0, def({ speed: 0, weapon: BOW, melee: { dmg: 7, type: 'blunt', fx: 'fist' } }), mid(s));
    const t = place(s, 1, dummy({ hp: 1e6 }), mid(s) + 50);
    const ev = run(s, 30);
    expect(pick(ev, 'attack')[0]).toMatchObject({ unit: u.id, weapon: 1 });
    expect(pick(ev, 'hit')[0]).toMatchObject({ fx: 'fist', type: 'blunt' });
    t.x = mid(s) + 250;
    expect(pick(run(s, 60), 'attack')[0]).toMatchObject({ weapon: 0 });
  });

  it('si la cible tombe pendant l’élan, le coup part sur l’ennemi d’à côté, jamais dans le dos', () => {
    for (const [dx, hits] of [[48, 1], [-70, 0]] as const) {
      const s = arena();
      const u = place(s, 0, def(), mid(s) - 40);
      const t = place(s, 1, dummy(), mid(s));
      const other = place(s, 1, dummy({ hp: 1e6 }), u.x + dx, { y: 90 });
      until(s, () => u.act === 'windup');
      expect(u.tid).toBe(t.id);
      t.hp = 0;
      const ev = until(s, () => u.act === 'recover');
      expect(pick(ev, 'hit').map((e) => e.dst)).toEqual(Array(hits).fill(other.id));
    }
  });

  it('à distance comparable, on vise d’abord ce que notre arme entame bien', () => {
    for (const [soft, hard] of [[130, 120], [120, 130]] as const) {
      const s = arena();
      const u = place(s, 0, def({ weapon: { type: 'slash' } }), mid(s));
      const flesh = place(s, 1, dummy({ armorType: 'flesh', hp: 1e6 }), mid(s) + soft);
      place(s, 1, dummy({ armorType: 'plate', hp: 1e6 }), mid(s) + hard);
      run(s, 5);
      expect(u.tid).toBe(flesh.id);
    }
  });
});

describe('niveaux et améliorations', () => {
  it('l’expérience fait monter les étoiles aux bons seuils, avec un regain de PV', () => {
    const s = arena();
    const u = place(s, 0, dummy({ cost: 100, hp: 1000, armor: 10, crit: 0.1 }), mid(s));
    const base = { ...u.stats };
    LEVEL_XP.forEach((need, i) => {
      u.hp = u.maxHp * 0.4;
      gainUnitXp(ctx(s), u, need * 100 - u.xp * 100 - 0.01);
      expect(u.level).toBe(i + 1);
      gainUnitXp(ctx(s), u, 0.02);
      expect(u.level).toBe(i + 2);
      expect(u.hp / u.maxHp).toBeCloseTo(0.7, 6);
    });
    expect(u.maxHp).toBe(Math.round(1000 * (1 + LEVEL_HP * 4)));
    expect(u.stats.dmg).toBeCloseTo(base.dmg * (1 + LEVEL_DMG * 4), 6);
    expect(u.stats.crit).toBeCloseTo(0.16, 6);
    expect(u.stats.skillCd).toBe(0.7);
    gainUnitXp(ctx(s), u, 1e9);
    expect(u.level).toBe(5);
  });

  it('le terrain ne garde que les derniers cadavres, et ils finissent par disparaître', () => {
    const s = arena();
    const c = ctx(s);
    const fallen = Array.from({ length: MAX_CORPSES + 10 }, () => place(s, 1, dummy({ hp: 1 }), mid(s)));
    for (const u of fallen) strikeUnit(c, u, blow(null));
    expect(s.corpses).toHaveLength(MAX_CORPSES);
    run(s, CORPSE_TICKS);
    expect(s.corpses).toEqual([]);
    strikeUnit(ctx(s), place(s, 1, dummy({ hp: 1, tags: ['mech'] }), mid(s)), blow(null));
    strikeUnit(ctx(s), place(s, 1, dummy({ hp: 1, role: 'giant' }), mid(s)), blow(null));
    expect(s.corpses).toEqual([]); // ni machine ni géant à relever
  });

  it('une unité déjà tombée ne ressuscite pas en montant de niveau', () => {
    const s = arena();
    const u = place(s, 0, dummy(), mid(s));
    u.hp = -3;
    gainUnitXp(ctx(s), u, 1e6);
    expect(u).toMatchObject({ hp: -3, level: 1 });
  });

  it('la technique n’arrive qu’au niveau 3', () => {
    const id = dummy({ technique: { id: 'thorns', ratio: 0.5 } });
    for (const level of [1, 2, 3, 5]) {
      const s = arena();
      const a = place(s, 0, dummy({ hp: 1e6 }), mid(s) - 40);
      const t = place(s, 1, id, mid(s), { level });
      strikeUnit(ctx(s), t, blow(a));
      expect(a.hp < a.maxHp).toBe(level >= 3);
    }
  });

  it('une amélioration payante renforce le rôle visé, sur le terrain comme à la sortie, et lui seul', () => {
    const s = arena();
    const p = s.players[0]!;
    const m = place(s, 0, dummy({ role: 'melee', armor: 20 }), mid(s));
    const r = place(s, 0, dummy({ role: 'ranged', armor: 20 }), mid(s) + 50);
    m.hp = 500;
    p.roleLevel.melee = 3;
    refreshPlayer(s, p);
    const k = 1 + 3 * ROLE_LEVEL_BONUS;
    expect(m.maxHp).toBe(1000 * k);
    expect(m.hp).toBeCloseTo(500 * k, 6); // la proportion de PV est gardée
    expect(m.stats.dmg).toBeCloseTo(k, 6);
    expect(m.stats.armor).toBeCloseTo(20 * (1 + 1.5 * ROLE_LEVEL_BONUS), 6);
    expect(r.maxHp).toBe(1000);
    expect(place(s, 0, m.def, mid(s)).maxHp).toBe(1000 * k);
  });

  it('sorties au niveau 2 : la suite de la progression reste la même que pour une unité montée au combat', () => {
    const s = arena();
    learn(s, 0, 'war_1', 'war_2A', 'war_3', 'war_4A', 'war_5');
    const u = place(s, 0, dummy(), mid(s));
    expect(u.level).toBe(2);
    expect(u.xp).toBe(LEVEL_XP[0]);
  });
});

describe('mort et récompenses', () => {
  it('une élimination paie une fois : prime au tueur, expérience aux deux camps, un seul événement', () => {
    const s = arena();
    const a = place(s, 0, dummy({ cost: 100 }), mid(s) - 50);
    const t = place(s, 1, dummy({ cost: 200, hp: 50 }), mid(s));
    const [p, q] = s.players as [typeof s.players[0], typeof s.players[0]];
    const gold = p.gold;
    const c = ctx(s);
    strikeUnit(c, t, blow(a));
    strikeUnit(c, t, blow(a));
    rawDamage(c, t, 50, 0, 0, 'pierce', 'poison', 1);
    expect(pick(c.ev, 'death')).toMatchObject([{ unit: t.id, owner: 1, killer: 0, dir: 1 }]);
    expect(pick(c.ev, 'hit')).toMatchObject([{ lethal: true, dst: t.id, src: a.id }]);
    expect(p.gold - gold).toBeCloseTo(200 * BOUNTY, 6);
    expect(p.stats).toMatchObject({ kills: 1, losses: 0, bestUnit: { def: a.def, kills: 1 } });
    expect(q.stats).toMatchObject({ kills: 0, losses: 1 });
    expect(p.xp).toBeCloseTo(100, 6);
    expect(q.xp).toBeCloseTo(60, 6);
    expect(a.kills).toBe(1);
    run(s, 1);
    expect(alive(s, t)).toBe(false);
  });

  it('invocations, renforts de passage et relevés ne rapportent ni or ni expérience', () => {
    const s = arena();
    const c = ctx(s);
    const summon = place(s, 1, dummy({ role: 'summon', cost: 0, hp: 10 }), mid(s));
    const guest = place(s, 1, dummy({ cost: 100, hp: 10 }), mid(s) + 50, { life: 20 });
    const risen = place(s, 1, dummy({ cost: 100, hp: 10 }), mid(s) + 100);
    risen.risen = 1;
    const p = s.players[0]!;
    const before = { gold: p.gold, xp: p.xp };
    for (const u of [summon, guest, risen]) {
      expect(worthOf(c, u)).toBe(0);
      strikeUnit(c, u, blow(null));
      expect(u.hp).toBe(0);
    }
    expect({ gold: p.gold, xp: p.xp }).toEqual(before);
    expect(s.players[1]!.xp).toBe(0);
  });

  it('un mourant dont l’explosion tue son bourreau ne laisse aucun fantôme', () => {
    const s = arena();
    const boom = dummy({ race: 'machines', hp: 100, skills: [{ id: 'deathblast', radius: 100, dmg: 5, type: 'explosive' }] });
    const a = place(s, 0, boom, mid(s));
    const b = place(s, 1, boom, mid(s) + 40);
    const c = ctx(s);
    strikeUnit(c, b, blow(a, { dmg: 500 }));
    expect([a.hp, b.hp]).toEqual([0, 0]);
    expect(pick(c.ev, 'death').map((e) => e.unit)).toEqual([b.id, a.id]);
    run(s, 1);
    expect(s.units).toHaveLength(0);
  });

  it('un coup sur le mur ou la base porte les bonnes données', () => {
    const s = arena();
    const foe = s.players[1]!;
    const a = place(s, 0, dummy(), foe.base.gate - 100);
    foe.base.wall = { level: 1, hp: 30, maxHp: 500 };
    const c = ctx(s);
    const wallX = foe.base.gate - 78;
    expect(strikeStruct(c, foe, 2, blow(a, { type: 'explosive' }))).toBe(30);
    expect(c.ev).toMatchObject([{ k: 'hit', dstKind: 2, dst: 1, dmg: 30, x: wallX, lethal: false }, { k: 'wallDown', player: 1, x: wallX }]);
    expect(foe.base.wall).toEqual({ level: 0, hp: 0, maxHp: 0 });
    expect(strikeStruct(c, foe, 2, blow(a))).toBe(0);
    const [p] = s.players;
    expect(p!.xp).toBe(0); // le mur ne rapporte rien, la base si
    const dealt = strikeStruct(c, foe, 3, blow(a));
    expect(p!.xp).toBeCloseTo((dealt / foe.base.maxHp) * 900, 6);
    expect(foe.base.maxHp - foe.base.hp).toBeCloseTo(dealt, 6);
    expect(s.players[0]!.stats.dmgStructs).toBeCloseTo(30 + dealt, 6);
    expect(c.ev.at(-1)).toMatchObject({ dstKind: 3, lethal: false });
  });

  it('temps en ticks : une seconde fait bien 20 ticks', () => expect(TICK_RATE).toBe(20));
});
