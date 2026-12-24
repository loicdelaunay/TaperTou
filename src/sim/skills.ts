import type { Corpse, EffectKind, SkillSpec, Unit, UnitDef } from './types';
import { MELEE_SWITCH, TICK_RATE } from './constants';
import { type Ctx, TECHNIQUE_LEVEL, ageOf, defOf, eachNear, frontBase, gap, ownerOf, touchable } from './ctx';
import { addEffect, hasEffect } from './effects';
import { type Blow, splashUnits, strikeUnit } from './fight';
import { barrierX, dirOf } from './layout';
import { fireProjectile } from './projectiles';
import { randRange } from './rng';
import { bringIn, spawnUnit } from './state';
import { type Aim, activeWeapon, blowOf, inBreath, nearestFoe, rangeOf, setAct } from './units';

/** Compétences actives d'une unité, indexées comme u.scd ; la technique (dernière) attend le niveau 3. */
function active(u: Unit, def: UnitDef, i: number): SkillSpec | null {
  if (i < def.skills.length) return def.skills[i]!;
  return def.technique && u.level >= TECHNIQUE_LEVEL ? def.technique : null;
}

const foesNear = (c: Ctx, u: Unit, x: number, y: number, r: number): number => {
  let n = 0;
  eachNear(c, x, y, r, (v) => {
    if (v.team !== u.team && touchable(v)) n++;
  });
  return n;
};
const alliesNear = (c: Ctx, u: Unit, r: number): number => {
  let n = 0;
  eachNear(c, u.x, u.y, r, (v) => {
    if (v.team === u.team && v.id !== u.id) n++;
  });
  return n;
};

/** Meilleur point pour une zone : l'ennemi à portée qui a le plus de voisins, le plus proche à égalité. */
function cluster(c: Ctx, u: Unit, range: number, r: number): { x: number; y: number; n: number } | null {
  let best: { x: number; y: number; n: number; d: number } | null = null;
  eachNear(c, u.x, u.y, range + defOf(u).radius, (v, d) => {
    if (v.team === u.team || !touchable(v)) return;
    const n = foesNear(c, u, v.x, v.y, r) + (defOf(v).tags.includes('large') ? 1 : 0);
    if (!best || n > best.n || (n === best.n && d < best.d)) best = { x: v.x, y: v.y, n, d };
  });
  return best;
}

const cast = (u: Unit, i: number, ticks: number, x: number, y: number): true => {
  if (Math.abs(x - u.x) > 4) u.face = x > u.x ? 1 : -1;
  setAct(u, 'cast', ticks);
  u.skill = i;
  u.ax = x;
  u.ay = y;
  return true;
};

/** Compétences qui blessent de loin : interdites par le défi « À mains nues ». */
const FROM_AFAR: ReadonlySet<string> = new Set(['volley', 'aimed', 'grenade', 'barrage', 'cloud', 'drain', 'emp']);

/** Tente de lancer une compétence. Renvoie true si l'unité est occupée par celle-ci. */
export function trySkill(c: Ctx, u: Unit, def: UnitDef, tg: Aim | null): boolean {
  const bare = c.s.config.mutators.includes('meleeOnly');
  for (let i = 0; i < u.scd.length; i++) {
    if (u.scd[i]! > 0) continue;
    const k = active(u, def, i);
    if (!k || !('cd' in k) || (bare && FROM_AFAR.has(k.id)) || !begin(c, u, def, k, i, tg)) continue;
    u.scd[i] = Math.round(k.cd * TICK_RATE * u.stats.skillCd);
    return true;
  }
  return false;
}

function begin(c: Ctx, u: Unit, def: UnitDef, k: SkillSpec, i: number, tg: Aim | null): boolean {
  const s = c.s;
  const t = u.tk === 1 ? c.byId.get(u.tid) : undefined;
  const w = activeWeapon(u, def);
  const reach = rangeOf(u, w);
  switch (k.id) {
    case 'charge': {
      if (!t || !tg || tg.g < k.min || tg.g > k.max || hasEffect(u, 'root')) return false;
      const v = k.speed / TICK_RATE;
      setAct(u, 'dash', Math.ceil(tg.g / v) + 5);
      u.skill = i;
      u.face = t.x > u.x ? 1 : -1;
      u.vx = u.face * v;
      u.vy = ((t.y - u.y) / Math.max(1, tg.g)) * v * 0.8;
      c.ev.push({ k: 'skill', unit: u.id, skill: k.id, x: u.x, y: u.y, tx: t.x, ty: t.y, r: 0 });
      return true;
    }
    case 'leap': {
      if (!t || !tg || tg.g < k.min || tg.g > k.max || hasEffect(u, 'root')) return false;
      const dur = 13;
      setAct(u, 'dash', dur);
      u.skill = i;
      u.face = t.x > u.x ? 1 : -1;
      u.vx = (t.x - u.face * (def.radius * 0.8) - u.x) / dur;
      u.vy = (t.y - u.y) / dur;
      u.vz = 0.45 * dur;
      c.ev.push({ k: 'skill', unit: u.id, skill: k.id, x: u.x, y: u.y, tx: t.x, ty: t.y, r: k.radius });
      return true;
    }
    case 'blink': {
      const v = hasEffect(u, 'root') ? null : farPrey(c, u, k.range);
      if (!v) return false;
      u.tk = 1;
      u.tid = v.id;
      return cast(u, i, 6, v.x, v.y);
    }
    case 'bash':
      return t && tg && tg.g <= MELEE_SWITCH && !hasEffect(t, 'stun') ? cast(u, i, 7, t.x, t.y) : false;
    case 'execute':
      return t && tg && tg.g <= Math.max(MELEE_SWITCH, w.kind === 'melee' ? reach : 0) && t.hp / t.maxHp <= k.threshold ? cast(u, i, 6, t.x, t.y) : false;
    case 'cleave':
      return tg && tg.g < k.radius && foesNear(c, u, u.x + u.face * k.radius * 0.5, u.y, k.radius * 0.7) >= 2 ? cast(u, i, 8, tg.x, tg.y) : false;
    case 'stomp':
      return tg && tg.g < k.radius && foesNear(c, u, u.x, u.y, k.radius) >= 2 ? cast(u, i, 11, u.x, u.y) : false;
    case 'taunt':
      return tg && foesNear(c, u, u.x, u.y, k.radius) >= 2 ? cast(u, i, 6, u.x, u.y) : false;
    case 'volley':
      return tg && u.weapon === 0 && tg.g <= reach && foesNear(c, u, tg.x, tg.y, 130) >= 2 ? cast(u, i, 9, tg.x, tg.y) : false;
    case 'aimed':
      return t && tg && u.weapon === 0 && tg.g <= reach * 1.1 ? cast(u, i, 16, t.x, t.y) : false;
    case 'mark':
      return t && tg && tg.g <= k.range && !hasEffect(t, 'mark') && t.hp > def.hp * 0.6 ? cast(u, i, 7, t.x, t.y) : false;
    case 'net':
      return t && tg && tg.g <= k.range && tg.g > 30 && !hasEffect(t, 'root') && !hasEffect(t, 'stun') ? cast(u, i, 8, t.x, t.y) : false;
    case 'drain':
      return t && tg && tg.g <= k.range && u.hp < u.maxHp * 0.95 ? cast(u, i, 9, t.x, t.y) : false;
    case 'flame':
      return t && tg && tg.g <= k.range * 0.85 ? cast(u, i, 7, t.x, t.y) : false;
    case 'grenade':
    case 'cloud':
    case 'emp': {
      const p = cluster(c, u, k.range, k.radius);
      return p && p.n >= 2 ? cast(u, i, 9, p.x, p.y) : false;
    }
    case 'barrage': {
      const p = cluster(c, u, k.range, 140);
      return p && p.n >= 2 ? cast(u, i, 12, p.x, p.y) : false;
    }
    case 'heal': {
      const v = hurt(c, u, k.range, 0.72, false)[0];
      return v ? cast(u, i, 9, v.x, v.y) : false;
    }
    case 'repair': {
      const v = hurt(c, u, k.range, 0.75, true)[0];
      if (v) return cast(u, i, 9, v.x, v.y);
      const { alive, base } = ownerOf(c, u);
      const worn = base.hp < base.maxHp * 0.92 || (base.wall.hp > 0 && base.wall.hp < base.wall.maxHp * 0.75);
      return alive && worn && Math.abs(base.gate - u.x) < k.range + 120 ? cast(u, i, 9, base.gate, u.y) : false;
    }
    case 'warcry':
      return tg && !hasEffect(u, 'might') && alliesNear(c, u, k.radius) >= 2 ? cast(u, i, 9, u.x, u.y) : false;
    case 'barrier':
      return tg && u.shield <= u.maxShield && alliesNear(c, u, k.radius) >= 1 ? cast(u, i, 9, u.x, u.y) : false;
    case 'smoke':
      return tg && !hasEffect(u, 'evade') && alliesNear(c, u, k.radius) >= 1 ? cast(u, i, 7, u.x, u.y) : false;
    case 'overcharge':
      return tg && u.hp > u.maxHp * 0.45 ? cast(u, i, 5, u.x, u.y) : false;
    case 'summon':
      return alive(c, u, k.unit) < k.max && (tg !== null || u.calm < 60) ? cast(u, i, 10, u.x, u.y) : false;
    case 'raise':
      return s.corpses.some((q) => Math.abs(q.x - u.x) < k.radius) ? cast(u, i, 11, u.x, u.y) : false;
    default:
      return false;
  }
}

/** Nombre d'invocations d'un type déjà en jeu pour ce joueur. */
function alive(c: Ctx, u: Unit, unit: string): number {
  let n = 0;
  for (const v of c.s.units) if (v.owner === u.owner && v.def === unit && v.hp > 0) n++;
  return n;
}

/** Où atterrit une unité qui surgit dans le dos de `v`. */
const behindBack = (u: Unit, v: Unit, face: 1 | -1): number => v.x + face * (defOf(v).radius + defOf(u).radius + 6);

/** Proie d'un assassin : un tireur ou un soutien à l'arrière de préférence, sinon la cible la plus lointaine. */
function farPrey(c: Ctx, u: Unit, range: number): Unit | null {
  const dir = dirOf(u.team);
  const foe = frontBase(c.s, u.team === 0 ? 1 : 0);
  let best: Unit | null = null;
  let top = 0;
  eachNear(c, u.x, u.y, range + defOf(u).radius, (v) => {
    const g = gap(u, v);
    if (v.team === u.team || !touchable(v) || g <= 60 || g >= range) return;
    // On ne surgit pas à l'intérieur d'une base : le mur et la porte arrêtent aussi les assassins.
    if (foe && (behindBack(u, v, v.x > u.x ? 1 : -1) + dir * defOf(u).radius - barrierX(foe)) * dir > 0) return;
    const { role } = defOf(v);
    const score = g + (role === 'ranged' || role === 'special' ? range : 0);
    if (score <= top) return;
    top = score;
    best = v;
  });
  return best;
}

/** Alliés blessés à portée, du plus mal en point au moins atteint. mech : machines à réparer, sinon troupes à soigner. */
function hurt(c: Ctx, u: Unit, range: number, below: number, mech: boolean): Unit[] {
  const list: Unit[] = [];
  eachNear(c, u.x, u.y, range, (v) => {
    if (v.team === u.team && touchable(v) && defOf(v).tags.includes('mech') === mech && v.hp < v.maxHp * below) list.push(v);
  });
  return list.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || a.id - b.id);
}

function mend(c: Ctx, u: Unit, v: Unit, share: number): void {
  const power = 1 + 0.06 * (u.level - 1) + 0.05 * ownerOf(c, u).roleLevel.special;
  const amount = Math.min(v.maxHp - v.hp, v.maxHp * share * power);
  v.hp += amount;
  c.ev.push({ k: 'heal', unit: v.id, amount, x: v.x, y: v.y });
}

/** Charge et bond : suivi du déplacement, puis impact. */
export function tickDash(c: Ctx, u: Unit, def: UnitDef): void {
  const k = u.skill >= 0 ? active(u, def, u.skill) : null;
  const t = u.tk === 1 ? c.byId.get(u.tid) : undefined;
  const touch = k?.id === 'charge' && (!t || (touchable(t) && gap(u, t) < 10));
  if (!touch && u.actT < u.actDur) return;
  u.vx = 0;
  u.vy = 0;
  u.vz = 0;
  u.z = 0;
  const w = activeWeapon(u, def);
  if (k?.id === 'charge') {
    const v = t && touchable(t) && gap(u, t) < 40 ? t : nearestFoe(c, u, 40);
    if (v) {
      const b = blowOf(c, u, w, 'area', k.dmg);
      b.knock += k.knock ?? 90;
      if (k.stun) b.effect = { k: 'stun', dur: k.stun, p: 1 };
      strikeUnit(c, v, b);
    }
  } else if (k?.id === 'leap') {
    c.ev.push({ k: 'blast', x: u.x, y: u.y, r: k.radius, fx: 'stomp', type: 'blunt', team: u.team });
    const b = blowOf(c, u, w, 'area', k.dmg);
    b.knock += 90;
    if (k.stun) b.effect = { k: 'stun', dur: k.stun, p: 1 };
    splashUnits(c, u.x, u.y, k.radius, b);
  }
  setAct(u, 'recover', 5);
}

/** Fin de l'incantation : la compétence prend effet. */
export function landCast(c: Ctx, u: Unit, def: UnitDef): void {
  const s = c.s;
  const k = u.skill >= 0 ? active(u, def, u.skill) : null;
  if (!k) return;
  const w = activeWeapon(u, def);
  const seen = u.tk === 1 ? c.byId.get(u.tid) : undefined;
  const ok = seen && touchable(seen) ? seen : null;
  const say = (x: number, y: number, r: number): void => {
    c.ev.push({ k: 'skill', unit: u.id, skill: k.id, x: u.x, y: u.y, tx: x, ty: y, r });
  };
  // Cible tombée ou partie pendant le geste : la compétence n'est pas gâchée, elle resservira dans une seconde.
  const spare = (): void => {
    u.scd[u.skill] = TICK_RATE;
  };
  switch (k.id) {
    case 'bash':
      if (!ok || gap(u, ok) >= 60) return spare();
      say(ok.x, ok.y, 0);
      strikeUnit(c, ok, { ...blowOf(c, u, w, 'area', k.dmg), knock: 110, effect: { k: 'stun', dur: k.stun, p: 1 } });
      return;
    case 'execute': {
      if (!ok || gap(u, ok) >= Math.max(60, rangeOf(u, w) + 20)) return spare();
      say(ok.x, ok.y, 0);
      const large = defOf(ok).tags.includes('large');
      const b = { ...blowOf(c, u, w, 'area', large ? 2.5 : 1), crit: 1 };
      if (!large) {
        b.dmg = Math.max(b.dmg, (ok.hp + ok.shield) * 12);
        b.pen = 1e6;
      }
      strikeUnit(c, ok, b);
      return;
    }
    case 'cleave': {
      const x = u.x + u.face * k.radius * 0.5;
      say(x, u.y, k.radius);
      splashUnits(c, x, u.y, k.radius, blowOf(c, u, w, 'area', k.dmg), -1, u.face);
      return;
    }
    case 'stomp':
      say(u.x, u.y, k.radius);
      c.ev.push({ k: 'blast', x: u.x, y: u.y, r: k.radius, fx: 'stomp', type: 'blunt', team: u.team });
      splashUnits(c, u.x, u.y, k.radius, { ...blowOf(c, u, w, 'area', k.dmg), knock: k.knock, effect: { k: 'stun', dur: k.stun, p: 1 } });
      return;
    case 'taunt':
      say(u.x, u.y, k.radius);
      addEffect(c, u, 'guard', k.dur, k.armor * ageOf(c, u).armor, u.owner);
      eachNear(c, u.x, u.y, k.radius, (v) => {
        if (v.team !== u.team) addEffect(c, v, 'taunted', k.dur, 1, u.owner, u.id);
      });
      return;
    case 'volley': {
      const list: { v: Unit; d: number }[] = [];
      eachNear(c, u.ax, u.ay, 170, (v, d) => {
        if (v.team !== u.team && touchable(v)) list.push({ v, d });
      });
      if (list.length === 0) return spare();
      say(u.ax, u.ay, 0);
      list.sort((a, b) => a.d - b.d || a.v.id - b.v.id);
      for (let i = 0; i < k.count; i++) fireProjectile(c, u, w, k.dmg, { tk: 1, tid: list[i % list.length]!.v.id });
      return;
    }
    case 'aimed': {
      if (!ok) return spare();
      say(ok.x, ok.y, 0);
      const pen = k.pen * ageOf(c, u).armor;
      if (w.kind === 'beam') {
        c.ev.push({ k: 'beam', src: u.id, player: u.owner, socket: -1, fx: w.fx, x: u.x + u.face * def.radius, y: u.y, z: 46, tx: ok.x, ty: ok.y, tz: 40 });
        const b = blowOf(c, u, w, 'area', k.dmg);
        strikeUnit(c, ok, { ...b, crit: 1, pen: b.pen + pen });
      } else fireProjectile(c, u, w, k.dmg, { tk: 1, tid: ok.id, crit: 1, penAdd: pen });
      return;
    }
    case 'mark':
      if (!ok) return spare();
      say(ok.x, ok.y, 0);
      addEffect(c, ok, 'mark', k.dur, k.amp, u.owner);
      return;
    case 'net':
      if (!ok) return spare();
      say(ok.x, ok.y, 0);
      addEffect(c, ok, 'root', k.dur, 1, u.owner);
      return;
    case 'drain': {
      if (!ok) return spare();
      say(ok.x, ok.y, 0);
      const dealt = strikeUnit(c, ok, blowOf(c, u, w, 'area', k.dmg));
      if (u.hp <= 0) return; // emportée par l'explosion de sa victime
      const amount = Math.min(u.maxHp - u.hp, dealt * k.heal);
      u.hp += amount;
      c.ev.push({ k: 'heal', unit: u.id, amount, x: u.x, y: u.y });
      return;
    }
    case 'flame': {
      const reach = k.range + def.radius;
      say(u.x + u.face * reach, u.y, reach);
      const b = blowOf(c, u, w, 'area', k.dmg);
      inBreath(c, u, reach, (v) => {
        strikeUnit(c, v, { ...b, type: 'energy', fx: 'flame', knock: 0, effect: { k: 'burn', dur: k.dur, p: b.dmg * 0.25 } });
      });
      return;
    }
    case 'grenade': {
      say(u.ax, u.ay, k.radius);
      const g = { ...w, kind: 'lob' as const, type: k.type, fx: k.fx, projSpeed: 420, splash: k.radius, pierce: 0, knock: 130, structMul: 1 };
      fireProjectile(c, u, g, k.dmg, {
        tk: 0, tid: -1, x: u.ax, y: u.ay, lob: true, splash: k.radius,
        ...(k.effect ? { effect: { k: k.effect, dur: k.dur ?? 2, p: effectPower(c, u, k.effect, k.p ?? 0.2, w.dmg * u.stats.dmg) } } : {}),
      });
      return;
    }
    case 'cloud': {
      say(u.ax, u.ay, k.radius);
      const ticks = Math.round(k.dur * TICK_RATE);
      s.zones.push({
        id: s.nextId++, owner: u.owner, team: u.team, kind: k.effect, x: u.ax, y: u.ay, r: k.radius, t: ticks, dur: ticks, p: w.dmg * u.stats.dmg * k.dps,
      });
      return;
    }
    case 'emp':
      say(u.ax, u.ay, k.radius);
      empAt(c, u.ax, u.ay, k.radius, k.stun, { ...blowOf(c, u, w, 'area', k.dmg), type: 'energy', fx: 'lightning' });
      return;
    case 'barrage':
      say(u.ax, u.ay, 140);
      for (let i = 0; i < k.count; i++) {
        s.scheduled.push({
          at: s.tick + 1 + i * 3, k: 'shot', owner: u.owner, team: u.team, x: u.ax + u.face * randRange(s, -120, 120), y: u.ay + randRange(s, -50, 50),
          r: k.radius, p: k.dmg, age: def.age, a: u.id, b: k.fx,
        });
      }
      return;
    case 'heal': {
      const list = hurt(c, u, k.range + 40, 0.98, false);
      if (list.length === 0) return spare();
      say(u.ax, u.ay, 0);
      for (const v of list.slice(0, k.count)) mend(c, u, v, k.amount);
      return;
    }
    case 'repair': {
      const v = hurt(c, u, k.range + 40, 0.98, true)[0];
      const { alive: up, base } = ownerOf(c, u);
      if (v) mend(c, u, v, k.amount);
      else if (up) {
        base.hp = Math.min(base.maxHp, base.hp + base.maxHp * k.amount * 0.1);
        base.wall.hp = Math.min(base.wall.maxHp, base.wall.hp + base.wall.maxHp * k.amount * 0.1);
      } else return spare();
      say(u.ax, u.ay, 0);
      return;
    }
    case 'warcry':
      say(u.x, u.y, k.radius);
      eachNear(c, u.x, u.y, k.radius, (v) => {
        if (v.team !== u.team) return;
        addEffect(c, v, 'might', k.dur, k.dmg, u.owner);
        if (k.haste > 0) addEffect(c, v, 'haste', k.dur, k.haste, u.owner);
      });
      return;
    case 'barrier':
      say(u.x, u.y, k.radius);
      eachNear(c, u.x, u.y, k.radius, (v) => {
        const extra = v.maxHp * k.amount;
        if (v.team !== u.team || v.shield >= v.maxShield + extra) return;
        v.shield = v.maxShield + extra;
        v.wane = extra / (k.dur * TICK_RATE);
      });
      return;
    case 'smoke':
      say(u.x, u.y, k.radius);
      eachNear(c, u.x, u.y, k.radius, (v) => {
        if (v.team === u.team) addEffect(c, v, 'evade', k.dur, k.dodge, u.owner);
      });
      return;
    case 'overcharge':
      say(u.x, u.y, 0);
      addEffect(c, u, 'haste', k.dur, k.haste, u.owner);
      addEffect(c, u, 'might', k.dur, k.dmg, u.owner);
      u.hp = Math.max(1, u.hp - u.maxHp * k.self);
      return;
    case 'summon': {
      say(u.x, u.y, 60);
      const n = Math.min(k.count, k.max - alive(c, u, k.unit));
      for (let i = 0; i < n; i++) {
        bringIn(c, ownerOf(c, u), k.unit, {
          x: u.x + u.face * randRange(s, 20, 60), y: Math.max(8, Math.min(122, u.y + randRange(s, -40, 40))), life: k.life, act: 'rise',
        });
      }
      return;
    }
    case 'raise':
      say(u.x, u.y, k.radius);
      raiseCorpses(c, u.owner, u.x, k.radius, k.count, k.unit, k.life);
      return;
    case 'blink': {
      if (!ok) return spare();
      const from = { x: u.x, y: u.y };
      u.x = behindBack(u, ok, u.face);
      u.y = ok.y;
      u.face = (-u.face) as 1 | -1;
      c.ev.push({ k: 'skill', unit: u.id, skill: k.id, x: from.x, y: from.y, tx: u.x, ty: u.y, r: 0 });
      strikeUnit(c, ok, { ...blowOf(c, u, w, 'area', k.dmg), crit: 1 });
      return;
    }
    default:
      return;
  }
}

/** Puissance d'un effet posé par une grenade : dégâts par seconde, blindage ou fraction selon sa nature. */
function effectPower(c: Ctx, u: Unit, k: EffectKind, p: number, dmg: number): number {
  if (k === 'poison' || k === 'burn' || k === 'bleed') return dmg * p;
  if (k === 'sunder') return ageOf(c, u).armor * p;
  return p;
}

export function empAt(c: Ctx, x: number, y: number, r: number, stun: number, b: Blow): void {
  c.ev.push({ k: 'blast', x, y, r, fx: 'lightning', type: 'energy', team: b.team });
  eachNear(c, x, y, r, (v) => {
    if (v.team === b.team || !touchable(v)) return;
    v.shield = 0;
    if (b.dmg > 0) strikeUnit(c, v, b);
    if (touchable(v)) addEffect(c, v, 'stun', stun * (defOf(v).tags.includes('mech') ? 1 : 0.4), 1, b.owner);
  });
}

/** Relève les cadavres les plus proches de x. Renvoie le nombre d'unités créées. */
export function raiseCorpses(c: Ctx, owner: number, x: number, r: number, count: number, unit: string, life: number): number {
  const s = c.s;
  const near: Corpse[] = s.corpses
    .filter((q) => Math.abs(q.x - x) < r)
    .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x) || a.id - b.id)
    .slice(0, count);
  for (const q of near) {
    const u = spawnUnit(s, s.players[owner]!, unit, { x: q.x, y: q.y, life, act: 'rise' });
    c.ev.push({ k: 'rise', unit: u.id, x: u.x, y: u.y });
  }
  s.corpses = s.corpses.filter((q) => !near.includes(q));
  return near.length;
}
