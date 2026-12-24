import type { Corpse, SkillSpec, Unit, UnitDef } from './types';
import { TICK_RATE } from './constants';
import { type Ctx, defOf, eachNear, gap, ownerOf, touchable } from './ctx';
import { addEffect, hasEffect } from './effects';
import { splashUnits, strikeUnit } from './fight';
import { fireProjectile } from './projectiles';
import { randRange } from './rng';
import { spawnUnit } from './state';
import { activeWeapon, blowOf, setAct } from './units';
import { AGES } from './data/ages';

/** Compétences actives d'une unité, indexées comme u.scd ; la technique (dernière) attend le niveau 3. */
function active(u: Unit, def: UnitDef, i: number): SkillSpec | null {
  if (i < def.skills.length) return def.skills[i]!;
  return def.technique && u.level >= 3 ? def.technique : null;
}

type Target = { g: number; x: number; y: number } | null;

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

/** Meilleur point pour une zone : l'ennemi à portée qui a le plus de voisins. */
function cluster(c: Ctx, u: Unit, range: number, r: number): { x: number; y: number; n: number } | null {
  let best: { x: number; y: number; n: number } | null = null;
  const rad = defOf(u).radius;
  eachNear(c, u.x, u.y, range + rad, (v) => {
    if (v.team === u.team || !touchable(v)) return;
    const n = foesNear(c, u, v.x, v.y, r) + (defOf(v).tags.includes('large') ? 1 : 0);
    if (!best || n > best.n) best = { x: v.x, y: v.y, n };
  });
  return best;
}

const cast = (c: Ctx, u: Unit, i: number, ticks: number, x: number, y: number): true => {
  if (Math.abs(x - u.x) > 4) u.face = x > u.x ? 1 : -1;
  setAct(u, 'cast', ticks);
  u.skill = i;
  u.ax = x;
  u.ay = y;
  return true;
};

/** Tente de lancer une compétence. Renvoie true si l'unité est occupée par celle-ci. */
export function trySkill(c: Ctx, u: Unit, def: UnitDef, tg: Target): boolean {
  for (let i = 0; i < u.scd.length; i++) {
    if (u.scd[i]! > 0) continue;
    const k = active(u, def, i);
    if (!k || !('cd' in k)) continue;
    if (!begin(c, u, def, k, i, tg)) continue;
    u.scd[i] = Math.round(k.cd * TICK_RATE * u.stats.skillCd);
    return true;
  }
  return false;
}

function begin(c: Ctx, u: Unit, def: UnitDef, k: SkillSpec, i: number, tg: Target): boolean {
  const s = c.s;
  const t = u.tk === 1 ? c.byId.get(u.tid) : undefined;
  const w = activeWeapon(u, def);
  const reach = w.range * (w.kind === 'melee' ? 1 : u.stats.range);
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
    case 'blink':
      return t && tg && tg.g > 60 && tg.g < k.range ? cast(c, u, i, 6, t.x, t.y) : false;
    case 'bash':
      return t && tg && tg.g <= 34 && !hasEffect(t, 'stun') ? cast(c, u, i, 7, t.x, t.y) : false;
    case 'execute':
      return t && tg && tg.g <= Math.max(34, w.kind === 'melee' ? reach : 34) && t.hp / t.maxHp <= k.threshold ? cast(c, u, i, 6, t.x, t.y) : false;
    case 'cleave':
      return tg && tg.g < k.radius && foesNear(c, u, u.x + u.face * k.radius * 0.5, u.y, k.radius * 0.7) >= 2 ? cast(c, u, i, 8, tg.x, tg.y) : false;
    case 'stomp':
      return tg && tg.g < k.radius && foesNear(c, u, u.x, u.y, k.radius) >= 2 ? cast(c, u, i, 11, u.x, u.y) : false;
    case 'taunt':
      return tg && foesNear(c, u, u.x, u.y, k.radius) >= 2 ? cast(c, u, i, 6, u.x, u.y) : false;
    case 'volley':
      return tg && u.weapon === 0 && tg.g <= reach && foesNear(c, u, tg.x, tg.y, 130) >= 2 ? cast(c, u, i, 9, tg.x, tg.y) : false;
    case 'aimed':
      return t && tg && u.weapon === 0 && tg.g <= reach * 1.1 ? cast(c, u, i, 16, t.x, t.y) : false;
    case 'mark':
      return t && tg && tg.g <= k.range && !hasEffect(t, 'mark') && t.hp > def.hp * 0.6 ? cast(c, u, i, 7, t.x, t.y) : false;
    case 'net':
      return t && tg && tg.g <= k.range && tg.g > 30 && !hasEffect(t, 'root') && !hasEffect(t, 'stun') ? cast(c, u, i, 8, t.x, t.y) : false;
    case 'drain':
      return t && tg && tg.g <= k.range && u.hp < u.maxHp * 0.95 ? cast(c, u, i, 9, t.x, t.y) : false;
    case 'flame':
      return tg && tg.g <= k.range * 0.85 ? cast(c, u, i, 7, tg.x, tg.y) : false;
    case 'grenade':
    case 'cloud':
    case 'emp': {
      const p = cluster(c, u, k.range, k.radius);
      return p && p.n >= 2 ? cast(c, u, i, 9, p.x, p.y) : false;
    }
    case 'barrage': {
      const p = cluster(c, u, k.range, 140);
      return p && p.n >= 2 ? cast(c, u, i, 12, p.x, p.y) : false;
    }
    case 'heal': {
      const w0 = mostHurt(c, u, k.range, 0.72, (d) => !d.tags.includes('mech'));
      return w0 ? cast(c, u, i, 9, w0.x, w0.y) : false;
    }
    case 'repair': {
      const w0 = mostHurt(c, u, k.range, 0.75, (d) => d.tags.includes('mech'));
      if (w0) return cast(c, u, i, 9, w0.x, w0.y);
      const p = ownerOf(c, u);
      return p.alive && p.base.hp < p.base.maxHp * 0.92 && Math.abs(p.base.gate - u.x) < k.range + 120 ? cast(c, u, i, 9, p.base.gate, u.y) : false;
    }
    case 'warcry':
      return tg && !hasEffect(u, 'might') && alliesNear(c, u, k.radius) >= 2 ? cast(c, u, i, 9, u.x, u.y) : false;
    case 'barrier':
      return tg && u.shield <= u.maxShield && alliesNear(c, u, k.radius) >= 1 ? cast(c, u, i, 9, u.x, u.y) : false;
    case 'smoke':
      return tg && !hasEffect(u, 'evade') && alliesNear(c, u, k.radius) >= 1 ? cast(c, u, i, 7, u.x, u.y) : false;
    case 'overcharge':
      return tg && u.hp > u.maxHp * 0.45 ? cast(c, u, i, 5, u.x, u.y) : false;
    case 'summon': {
      let n = 0;
      for (const v of s.units) if (v.owner === u.owner && v.def === k.unit && v.hp > 0) n++;
      return n < k.max && (tg !== null || u.calm < 60) ? cast(c, u, i, 10, u.x, u.y) : false;
    }
    case 'raise':
      return s.corpses.some((q) => Math.abs(q.x - u.x) < k.radius) ? cast(c, u, i, 11, u.x, u.y) : false;
    default:
      return false;
  }
}

function mostHurt(c: Ctx, u: Unit, range: number, below: number, ok: (d: UnitDef) => boolean): Unit | null {
  let best: Unit | null = null;
  let low = below;
  eachNear(c, u.x, u.y, range, (v) => {
    if (v.team !== u.team || !touchable(v) || !ok(defOf(v))) return;
    const r = v.hp / v.maxHp;
    if (r < low) {
      low = r;
      best = v;
    }
  });
  return best;
}

/** Charge et bond : suivi du déplacement, puis impact. */
export function tickDash(c: Ctx, u: Unit, def: UnitDef): void {
  const k = u.skill >= 0 ? active(u, def, u.skill) : null;
  if (k?.id === 'charge') {
    const t = u.tk === 1 ? c.byId.get(u.tid) : undefined;
    const touch = t && touchable(t) && gap(u, t) < 10;
    if (touch || u.actT >= u.actDur || !t) finishDash(c, u, def);
    return;
  }
  if (u.actT >= u.actDur) finishDash(c, u, def);
}

export function finishDash(c: Ctx, u: Unit, def: UnitDef): void {
  const k = u.skill >= 0 ? active(u, def, u.skill) : null;
  u.vx = 0;
  u.vy = 0;
  u.vz = 0;
  u.z = 0;
  const w = activeWeapon(u, def);
  if (k?.id === 'charge') {
    const t = u.tk === 1 ? c.byId.get(u.tid) : undefined;
    if (t && touchable(t) && gap(u, t) < 40) {
      const b = blowOf(c, u, w, 'area', k.dmg);
      b.knock += k.knock ?? 90;
      if (k.stun) b.effect = { k: 'stun', dur: k.stun, p: 1 };
      strikeUnit(c, t, b);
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
  const t = u.tk === 1 ? c.byId.get(u.tid) : undefined;
  const ok = t && touchable(t) ? t : null;
  const say = (x: number, y: number, r: number): void => {
    c.ev.push({ k: 'skill', unit: u.id, skill: k.id, x: u.x, y: u.y, tx: x, ty: y, r });
  };
  switch (k.id) {
    case 'bash':
      say(u.ax, u.ay, 0);
      if (ok && gap(u, ok) < 60) strikeUnit(c, ok, { ...blowOf(c, u, w, 'area', k.dmg), knock: 110, effect: { k: 'stun', dur: k.stun, p: 1 } });
      return;
    case 'execute': {
      say(u.ax, u.ay, 0);
      if (!ok || gap(u, ok) > 60) return;
      const big = defOf(ok).tags.includes('large');
      const b = blowOf(c, u, w, 'area', big ? 2.5 : 1);
      if (!big) {
        b.dmg = Math.max(b.dmg, ok.hp * 12);
        b.pen = 1e6;
      }
      strikeUnit(c, ok, { ...b, crit: 1 });
      return;
    }
    case 'cleave':
      say(u.x + u.face * k.radius * 0.5, u.y, k.radius);
      splashUnits(c, u.x + u.face * k.radius * 0.5, u.y, k.radius, blowOf(c, u, w, 'area', k.dmg));
      return;
    case 'stomp': {
      say(u.x, u.y, k.radius);
      c.ev.push({ k: 'blast', x: u.x, y: u.y, r: k.radius, fx: 'stomp', type: 'blunt', team: u.team });
      splashUnits(c, u.x, u.y, k.radius, { ...blowOf(c, u, w, 'area', k.dmg), knock: k.knock, effect: { k: 'stun', dur: k.stun, p: 1 } });
      return;
    }
    case 'taunt':
      say(u.x, u.y, k.radius);
      addEffect(c, u, 'guard', k.dur, k.armor * AGES[ownerOf(c, u).age]!.armor, u.owner);
      eachNear(c, u.x, u.y, k.radius, (v) => {
        if (v.team !== u.team) addEffect(c, v, 'taunted', k.dur, 1, u.owner, u.id);
      });
      return;
    case 'volley': {
      say(u.ax, u.ay, 0);
      const list: Unit[] = [];
      eachNear(c, u.ax, u.ay, 170, (v) => {
        if (v.team !== u.team && touchable(v)) list.push(v);
      });
      for (let i = 0; i < k.count && list.length > 0; i++) {
        const v = list[i % list.length]!;
        fireProjectile(c, u, w, k.dmg, { tk: 1, tid: v.id });
      }
      return;
    }
    case 'aimed':
      say(u.ax, u.ay, 0);
      if (!ok) return;
      if (w.kind === 'beam') {
        c.ev.push({ k: 'beam', src: u.id, player: u.owner, socket: -1, fx: w.fx, x: u.x + u.face * def.radius, y: u.y, z: 46, tx: ok.x, ty: ok.y, tz: 40 });
        strikeUnit(c, ok, { ...blowOf(c, u, w, 'area', k.dmg), crit: 1 });
      } else fireProjectile(c, u, w, k.dmg, { tk: 1, tid: ok.id, crit: 1, penAdd: k.pen * AGES[def.age]!.armor });
      return;
    case 'mark':
      say(u.ax, u.ay, 0);
      if (ok) addEffect(c, ok, 'mark', k.dur, k.amp, u.owner);
      return;
    case 'net':
      say(u.ax, u.ay, 0);
      if (ok) addEffect(c, ok, 'root', k.dur, 1, u.owner);
      return;
    case 'drain': {
      say(u.ax, u.ay, 0);
      if (!ok) return;
      const d = strikeUnit(c, ok, blowOf(c, u, w, 'area', k.dmg));
      u.hp = Math.min(u.maxHp, u.hp + d * k.heal);
      c.ev.push({ k: 'heal', unit: u.id, amount: d * k.heal, x: u.x, y: u.y });
      return;
    }
    case 'flame': {
      const reach = k.range + def.radius;
      say(u.x + u.face * reach, u.y, reach);
      const b = blowOf(c, u, w, 'area', k.dmg);
      eachNear(c, u.x + u.face * reach * 0.55, u.y, reach * 0.6, (v) => {
        if (v.team === u.team || !touchable(v) || (v.x - u.x) * u.face < -10) return;
        strikeUnit(c, v, { ...b, type: 'energy', fx: 'flame', knock: 0, effect: { k: 'burn', dur: k.dur, p: b.dmg * 0.25 } });
      });
      return;
    }
    case 'grenade': {
      say(u.ax, u.ay, k.radius);
      const g = { ...w, kind: 'lob' as const, type: k.type, fx: k.fx, projSpeed: 420, splash: k.radius, pierce: 0, knock: 130, structMul: 1 };
      fireProjectile(c, u, g, k.dmg, {
        tk: 0, tid: -1, x: u.ax, y: u.ay, lob: true, splash: k.radius,
        ...(k.effect ? { effect: { k: k.effect, dur: k.dur ?? 2, p: effectPower(k.effect, k.p ?? 0.2, w.dmg * u.stats.dmg, def) } } : {}),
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
    case 'barrage': {
      say(u.ax, u.ay, 140);
      for (let i = 0; i < k.count; i++) {
        s.scheduled.push({
          at: s.tick + 1 + i * 3, k: 'shot', owner: u.owner, team: u.team, x: u.ax + randRange(s, -120, 120), y: u.ay + randRange(s, -50, 50),
          r: k.radius, p: k.dmg, age: def.age, a: u.id, b: k.fx,
        });
      }
      return;
    }
    case 'heal': {
      say(u.ax, u.ay, 0);
      for (let i = 0; i < k.count; i++) {
        const v = mostHurt(c, u, k.range + 40, 0.98, (d) => !d.tags.includes('mech'));
        if (!v) break;
        const amount = Math.min(v.maxHp - v.hp, v.maxHp * k.amount * healPower(c, u));
        v.hp += amount;
        c.ev.push({ k: 'heal', unit: v.id, amount, x: v.x, y: v.y });
      }
      return;
    }
    case 'repair': {
      say(u.ax, u.ay, 0);
      const v = mostHurt(c, u, k.range + 40, 0.98, (d) => d.tags.includes('mech'));
      const p = ownerOf(c, u);
      if (v) {
        const amount = Math.min(v.maxHp - v.hp, v.maxHp * k.amount * healPower(c, u));
        v.hp += amount;
        c.ev.push({ k: 'heal', unit: v.id, amount, x: v.x, y: v.y });
      } else if (p.alive) {
        p.base.hp = Math.min(p.base.maxHp, p.base.hp + p.base.maxHp * k.amount * 0.1);
        if (p.base.wall.hp > 0) p.base.wall.hp = Math.min(p.base.wall.maxHp, p.base.wall.hp + p.base.wall.maxHp * k.amount * 0.3);
      }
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
        if (v.team === u.team) v.shield = Math.max(v.shield, v.maxShield + v.maxHp * k.amount);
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
    case 'summon':
      say(u.x, u.y, 60);
      for (let i = 0; i < k.count; i++) {
        spawnUnit(s, ownerOf(c, u), k.unit, {
          x: u.x + u.face * randRange(s, 20, 60), y: Math.max(8, Math.min(122, u.y + randRange(s, -40, 40))), life: k.life, act: 'rise',
        });
      }
      return;
    case 'raise': {
      say(u.x, u.y, k.radius);
      raiseCorpses(c, u.owner, u.x, k.radius, k.count, k.unit, k.life);
      return;
    }
    case 'blink': {
      if (!ok) return;
      const from = { x: u.x, y: u.y };
      u.x = ok.x + u.face * (defOf(ok).radius + def.radius + 6);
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

const healPower = (c: Ctx, u: Unit): number => 1 + 0.06 * (u.level - 1) + 0.05 * ownerOf(c, u).roleLevel.special;

/** Puissance d'un effet posé par une grenade : dégâts par seconde, blindage ou fraction selon sa nature. */
function effectPower(k: string, p: number, dmg: number, def: UnitDef): number {
  if (k === 'poison' || k === 'burn' || k === 'bleed') return dmg * p;
  if (k === 'sunder') return AGES[def.age]!.armor * p;
  return p;
}

export function empAt(c: Ctx, x: number, y: number, r: number, stun: number, b: Parameters<typeof strikeUnit>[2]): void {
  c.ev.push({ k: 'blast', x, y, r, fx: 'lightning', type: 'energy', team: b.team });
  eachNear(c, x, y, r, (v) => {
    if (v.team === b.team || !touchable(v)) return;
    v.shield = 0;
    if (b.dmg > 0) strikeUnit(c, v, b);
    if (v.hp > 0) addEffect(c, v, 'stun', stun * (defOf(v).tags.includes('mech') ? 1 : 0.4), 1, b.owner);
  });
}

/** Relève les cadavres les plus proches de x. Renvoie le nombre d'unités créées. */
export function raiseCorpses(c: Ctx, owner: number, x: number, r: number, count: number, unit: string, life: number): number {
  const s = c.s;
  const p = s.players[owner]!;
  const near: Corpse[] = s.corpses
    .filter((q) => Math.abs(q.x - x) < r)
    .sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x) || a.id - b.id)
    .slice(0, count);
  for (const q of near) spawnUnit(s, p, unit, { x: q.x, y: q.y, life, act: 'rise' });
  const used = new Set(near.map((q) => q.id));
  s.corpses = s.corpses.filter((q) => !used.has(q.id));
  return near.length;
}
