import type { AgeId, PlayerState, Scheduled, Team, Unit, WeaponFx } from './types';
import { LANE_DEPTH, TICK_RATE, sec } from './constants';
import { type Ctx, ageOf, byTurn, defOf, eachNear, frontBase, healing, touchable } from './ctx';
import { addEffect } from './effects';
import { type Blow, splashUnits, strikeStruct, strikeUnit } from './fight';
import { dirOf } from './layout';
import { empAt, raiseCorpses } from './skills';
import { fireProjectile } from './projectiles';
import { bringIn, spawnUnit } from './state';
import { discharge } from './units';
import { randRange } from './rng';
import { AGES } from './data/ages';
import { POWERS } from './data/powers';
import { unitFor } from './data/index';

/** Frappe : nombre d'impacts, rayon de chacun, dégâts (âge 0) et durée d'étalement en secondes. */
const STRIKES: Record<AgeId, { n: number; r: number; dmg: number; over: number; fx: WeaponFx; type: Blow['type'] }> = {
  0: { n: 8, r: 74, dmg: 61, over: 1.7, fx: 'boulder', type: 'blunt' },
  1: { n: 20, r: 42, dmg: 28, over: 1.6, fx: 'arrow', type: 'pierce' },
  2: { n: 7, r: 86, dmg: 67, over: 1.7, fx: 'boulder', type: 'blunt' },
  3: { n: 10, r: 72, dmg: 48, over: 1.8, fx: 'cannonball', type: 'explosive' },
  4: { n: 7, r: 98, dmg: 64, over: 1.1, fx: 'rocket', type: 'explosive' },
  5: { n: 14, r: 84, dmg: 33, over: 1.6, fx: 'laser', type: 'energy' },
};

export function castPower(c: Ctx, p: PlayerState, slot: 0 | 1 | 2, x: number): void {
  const s = c.s;
  const d = POWERS[p.race][slot];
  const at = s.tick + Math.round(d.delay * TICK_RATE);
  const base = { owner: p.id, team: p.team, r: d.radius, age: p.age, a: 0, b: d.id };
  const mid = LANE_DEPTH / 2;
  const dir = dirOf(p.team);
  c.ev.push({ k: 'power', player: p.id, slot, power: d.id, age: p.age, x, r: d.radius, delay: d.delay });
  p.powers[slot] = Math.round(d.cd * TICK_RATE * p.mods.powerCd);
  p.stats.powers++;
  switch (d.kind) {
    case 'strike': {
      const k = STRIKES[p.age];
      const laser = p.age === 5;
      for (let i = 0; i < k.n; i++) {
        // Le laser balaie la zone, les bombes tombent en ligne, le reste au hasard.
        const f = (i + 0.5) / k.n;
        const px = x + dir * d.radius * (laser || p.age === 4 ? (f * 2 - 1) * 0.9 : randRange(s, -0.9, 0.9));
        s.scheduled.push({
          ...base, k: 'strike', at: at + Math.round(f * k.over * TICK_RATE), x: px, y: laser || p.age === 4 ? mid : randRange(s, 12, LANE_DEPTH - 12), r: k.r, p: k.dmg,
        });
      }
      return;
    }
    case 'supply':
      s.scheduled.push({ ...base, k: 'zone', at, x, y: mid, p: 0.35, b: 'supply' });
      return;
    case 'swamp':
      s.scheduled.push({ ...base, k: 'zone', at, x, y: mid, p: 11 * AGES[p.age]!.dmgMul, b: 'swamp' });
      return;
    case 'drop':
      for (let i = 0; i < 5; i++) {
        s.scheduled.push({ ...base, k: 'drop', at: at + i * 3, x: x + dir * randRange(s, -90, 90), y: 14 + i * 25, p: 30, b: unitFor(p.race, p.age, i < 3 ? 'melee' : 'ranged').id });
      }
      return;
    case 'colossus':
      s.scheduled.push({ ...base, k: 'drop', at, x, y: mid, p: 24, a: 1, b: 'machines_sentinel' });
      return;
    case 'stampede':
      // Le troupeau part de l'arrière et traverse la zone ; `a` compte les étapes.
      s.scheduled.push({ ...base, k: 'stampede', at, x: x - dir * d.radius, y: mid, r: 95, p: 30 });
      return;
    case 'emp':
      s.scheduled.push({ ...base, k: 'emp', at, x, y: mid, p: 2.6 });
      return;
    case 'raise':
      s.scheduled.push({ ...base, k: 'raise', at, x, y: mid, p: 8 });
      return;
    case 'reap':
      s.scheduled.push({ ...base, k: 'reap', at, x, y: mid, p: 0.35 });
      return;
  }
}

function powerBlow(e: Scheduled, dmg: number, type: Blow['type'], fx: WeaponFx, knock: number): Blow {
  return {
    owner: e.owner, team: e.team, src: null, dmg: dmg * AGES[e.age]!.dmgMul, type, pen: AGES[e.age]!.armor * 1.3, crit: 0.05, critMult: 1.6,
    how: 'area', fx, dir: dirOf(e.team), knock, structMul: 0.35, hunter: 1, by: 'power',
  };
}

/** Exécute les actions prévues pour ce tick. */
export function tickScheduled(c: Ctx): void {
  const s = c.s;
  if (s.scheduled.length === 0) return;
  const due = s.scheduled.filter((e) => e.at <= s.tick);
  if (due.length === 0) return;
  s.scheduled = s.scheduled.filter((e) => e.at > s.tick);
  for (const e of byTurn(c, due)) run(c, e);
}

function run(c: Ctx, e: Scheduled): void {
  const s = c.s;
  const p = s.players[e.owner];
  const hit = (r: number): void => void c.ev.push({ k: 'powerHit', power: e.b, age: e.age, team: e.team, x: e.x, y: e.y, r });
  switch (e.k) {
    case 'strike': {
      const k = STRIKES[e.age];
      hit(e.r);
      const b = powerBlow(e, e.p, k.type, k.fx, 170);
      if (e.age === 1) b.effect = { k: 'burn', dur: 3, p: b.dmg * 0.18 };
      splashUnits(c, e.x, e.y, e.r, b);
      const other: Team = e.team === 0 ? 1 : 0;
      if (!p) {
        // Le ciel capricieux (sans propriétaire) ne choisit pas son camp et épargne les bases.
        splashUnits(c, e.x, e.y, e.r, { ...b, team: other });
        return;
      }
      const foe = frontBase(s, other);
      if (foe && Math.abs(foe.base.gate - e.x) < e.r + 200 && (e.x - foe.base.gate) * dirOf(foe.team) < e.r) strikeStruct(c, foe, 3, b);
      return;
    }
    case 'zone': {
      const supply = e.b === 'supply';
      hit(e.r);
      const dur = sec(supply ? 5 : 8);
      s.zones.push({ id: s.nextId++, owner: e.owner, team: e.team, kind: supply ? 'supply' : 'swamp', x: e.x, y: e.y, r: e.r, t: dur, dur, p: e.p });
      return;
    }
    case 'drop': {
      if (!p?.alive) return;
      const colossus = e.a === 1;
      hit(colossus ? 120 : 40);
      bringIn(c, p, e.b, { x: e.x, y: Math.max(8, Math.min(LANE_DEPTH - 8, e.y)), life: e.p, act: 'rise' });
      if (colossus) splashUnits(c, e.x, e.y, 130, powerBlow(e, 95, 'blunt', 'stomp', 260));
      return;
    }
    case 'stampede': {
      hit(e.r);
      splashUnits(c, e.x, e.y, e.r, powerBlow(e, e.p, 'blunt', 'stomp', 150));
      const total = 15;
      if (e.a < total) s.scheduled.push({ ...e, at: s.tick + 3, a: e.a + 1, x: e.x + dirOf(e.team) * 58 });
      return;
    }
    case 'emp':
      hit(e.r);
      empAt(c, e.x, e.y, e.r, e.p, powerBlow(e, 16, 'energy', 'lightning', 0));
      eachNear(c, e.x, e.y, e.r, (u) => {
        if (u.team === e.team && defOf(u).tags.includes('mech')) addEffect(c, u, 'haste', 6, 0.35, e.owner);
      });
      return;
    case 'raise': {
      if (!p?.alive) return;
      hit(e.r);
      const n = raiseCorpses(c, e.owner, e.x, e.r, e.p, 'undead_risen', 25);
      // Même sur un champ de bataille propre, trois volontaires sortent de terre.
      for (let i = n; i < 3; i++) {
        rise(c, spawnUnit(s, p, 'undead_risen', { x: e.x + dirOf(e.team) * randRange(s, -80, 80), y: randRange(s, 20, 110), life: 25, act: 'rise' }));
      }
      return;
    }
    case 'reap': {
      hit(e.r);
      let souls = 0;
      eachNear(c, e.x, e.y, e.r, (u) => {
        if (u.team === e.team || !touchable(u)) return;
        const b = powerBlow(e, 46, 'energy', 'soul', 40);
        const big = defOf(u).role === 'giant' || defOf(u).role === 'champion';
        if (u.hp / u.maxHp < e.p && !big) {
          b.dmg = (u.hp + u.shield) * 12;
          b.pen = 1e6;
          souls++;
        }
        strikeUnit(c, u, b);
      });
      eachNear(c, e.x, e.y, e.r + 160, (u) => {
        if (u.team === e.team) u.hp = Math.min(u.maxHp, u.hp + healing(c, u, Math.min(0.5, 0.1 + 0.05 * souls)));
      });
      return;
    }
    case 'shot': {
      const u = c.byId.get(e.a);
      if (!u || u.hp <= 0) return;
      const def = defOf(u);
      if (e.b === '') {
        // Suite d'une rafale : r = arme utilisée. Un étourdissement l'interrompt.
        if (u.act !== 'stun') discharge(c, u, def, e.r === 1 && def.melee ? def.melee : def.weapon, e.p);
        return;
      }
      fireProjectile(c, u, { ...def.weapon, kind: 'lob', fx: e.b as WeaponFx, type: 'explosive', projSpeed: 480, splash: e.r, pierce: 0, knock: 120 }, e.p, {
        tk: 0, tid: -1, x: e.x, y: e.y, lob: true, splash: e.r,
      });
      return;
    }
    case 'rise': {
      // a = nombre de réanimations + 10 x niveau gardé
      if (!p?.alive) return;
      const u = spawnUnit(s, p, e.b, { x: e.x, y: e.y, act: 'rise', hp: e.p, level: Math.max(1, Math.floor(e.a / 10)) });
      u.risen = e.a % 10;
      rise(c, u);
      return;
    }
  }
}

const rise = (c: Ctx, u: Unit): void => void c.ev.push({ k: 'rise', unit: u.id, x: u.x, y: u.y });

/** Zones persistantes. */
export function tickZones(c: Ctx): void {
  const s = c.s;
  if (s.zones.length === 0) return;
  for (const z of s.zones) {
    z.t--;
    if ((s.tick + z.id) % 10 !== 0) continue;
    eachNear(c, z.x, z.y, z.r, (u) => {
      if (z.kind === 'supply') {
        if (u.team !== z.team) return;
        // p = fraction totale rendue sur la durée de la zone
        const amount = (healing(c, u, z.p) * 10) / z.dur;
        u.hp = Math.min(u.maxHp, u.hp + amount);
        addEffect(c, u, 'guard', 3, Math.max(6, u.stats.armor * 0.35), z.owner);
        return;
      }
      if (u.team === z.team || !touchable(u)) return;
      // Entretenu, jamais renforcé : rester dans la zone fait exactement p dégâts par seconde.
      addEffect(c, u, z.kind === 'burn' ? 'burn' : 'poison', 1.1, z.p, z.owner, -1, true);
      if (z.kind !== 'swamp') return;
      addEffect(c, u, 'slow', 1.1, 0.4, z.owner);
    });
  }
  s.zones = s.zones.filter((z) => z.t > 0);
}
