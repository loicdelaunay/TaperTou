import type { PlayerState, Unit, UnitDef, WeaponDef } from './types';
import {
  AGGRO, DAMAGE_TABLE, LANE_DEPTH, MELEE_SWITCH, TICK_RATE, WALL_OFFSET,
} from './constants';
import {
  type Ctx, defOf, eachNear, frontBase, gap, lowerBound, ownerOf, reindex, skillOf, skillsOf, touchable,
} from './ctx';
import { addEffect, effectP, hasEffect } from './effects';
import { type Blow, rawDamage, splashUnits, strikeStruct, strikeUnit } from './fight';
import { fireProjectile } from './projectiles';
import { dirOf } from './layout';
import { hasFlag } from './mods';
import { landCast, tickDash, trySkill } from './skills';

/* ───────────────────────── Outils ───────────────────────── */

export const activeWeapon = (u: Unit, def: UnitDef): WeaponDef => (u.weapon === 1 && def.melee ? def.melee : def.weapon);

/** Multiplicateur « meleeOnly » : les tireurs utilisent leur arme de secours. */
const meleeOnly = (c: Ctx): boolean => c.s.config.mutators.includes('meleeOnly');

export function blowOf(c: Ctx, u: Unit, w: WeaponDef, how: Blow['how'], dmgMul = 1): Blow {
  const h = skillOf(u, 'hunter');
  const rage = skillOf(u, 'rage');
  let dmg = w.dmg * u.stats.dmg * dmgMul * (u.weapon === 1 ? u.stats.meleeDmg : 1);
  if (rage) {
    const lost = 1 - u.hp / u.maxHp;
    if (lost > 0.5) dmg *= 1 + rage.dmg * Math.min(1, (lost - 0.5) * 2 + 0.3);
  }
  return {
    owner: u.owner, team: u.team, src: u, dmg, type: w.type, pen: w.pen * u.stats.pen, crit: u.stats.crit, critMult: u.stats.critMult,
    how, fx: w.fx, dir: u.face, knock: w.knock ?? 0, structMul: (w.structMul ?? 1) * u.stats.structMul, hunter: h ? h.mul : 1,
  };
}

/** Abscisse que les ennemis de `p` ne peuvent pas dépasser tant que mur ou base tiennent. */
export const barrierX = (p: PlayerState): number =>
  p.base.gate + (p.base.wall.hp > 0 ? dirOf(p.team) * WALL_OFFSET : 0);

function hasteOf(u: Unit): number {
  let h = u.stats.haste * (1 + effectP(u, 'haste')) * (1 - 0.5 * effectP(u, 'slow'));
  const rage = skillOf(u, 'rage');
  if (rage) {
    const lost = 1 - u.hp / u.maxHp;
    if (lost > 0.5) h *= 1 + rage.haste * Math.min(1, (lost - 0.5) * 2 + 0.3);
  }
  return h;
}

/* ───────────────────────── Ciblage ───────────────────────── */

function retarget(c: Ctx, u: Unit, def: UnitDef, foe: PlayerState | null): void {
  // Provocation
  for (const e of u.fx) {
    if (e.k !== 'taunted') continue;
    const t = c.byId.get(e.sid);
    if (t && touchable(t)) {
      u.tk = 1;
      u.tid = t.id;
      return;
    }
  }
  const w = def.weapon;
  const reach = meleeOnly(c) ? AGGRO : Math.max(AGGRO, w.range * u.stats.range + 40);
  let best: Unit | null = null;
  let bestScore = 1e9;
  const from = lowerBound(c, u.x - reach - 70);
  for (let i = from; i < c.sorted.length; i++) {
    const t = c.sorted[i]!;
    if (t.x > u.x + reach + 70) break;
    if (t.team === u.team || !touchable(t)) continue;
    const g = gap(u, t);
    if (g > reach) continue;
    const eff = DAMAGE_TABLE[w.type][defOf(t).armorType];
    // Le plus proche d'abord, avec une préférence pour les cibles sensibles à notre type de dégâts.
    const score = Math.max(0, g) * (eff >= 1.12 ? 0.8 : eff <= 0.76 ? 1.25 : 1) + (t.id === u.tid && u.tk === 1 ? -25 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  }
  const siege = def.tags.includes('siege');
  if (foe) {
    const wallUp = foe.base.wall.hp > 0;
    const lob = w.kind === 'lob';
    const sx = wallUp && !lob ? barrierX(foe) : foe.base.gate;
    const ds = Math.abs(sx - u.x) - def.radius;
    const inReach = ds <= w.range * u.stats.range + 4;
    if (inReach && (siege || !best || bestScore > 120)) {
      u.tk = wallUp && !lob ? 2 : 3;
      u.tid = foe.id;
      if (siege || !best) return;
    }
  }
  if (best) {
    u.tk = 1;
    u.tid = best.id;
  } else if (u.tk === 1) {
    u.tk = 0;
    u.tid = -1;
  }
}

/** La cible est-elle encore valable, et à quelle distance de bord à bord ? null = perdue. */
function targetGap(c: Ctx, u: Unit, def: UnitDef): { g: number; x: number; y: number } | null {
  if (u.tk === 1) {
    const t = c.byId.get(u.tid);
    if (!t || !touchable(t)) return null;
    return { g: gap(u, t), x: t.x, y: t.y };
  }
  if (u.tk === 2 || u.tk === 3) {
    const p = c.s.players[u.tid];
    if (!p || !p.alive) return null;
    if (u.tk === 2 && p.base.wall.hp <= 0) return null;
    const x = u.tk === 2 ? barrierX(p) : p.base.gate;
    return { g: Math.abs(x - u.x) - def.radius, x, y: u.y };
  }
  return null;
}

/* ───────────────────────── Un tick d'unité ───────────────────────── */

export function tickUnits(c: Ctx): void {
  const s = c.s;
  const foes: [PlayerState | null, PlayerState | null] = [frontBase(s, 1), frontBase(s, 0)];
  const homes: [PlayerState | null, PlayerState | null] = [frontBase(s, 0), frontBase(s, 1)];
  if (s.tick % 5 === 0) tickAuras(c);
  for (const u of s.units.slice()) {
    if (u.hp <= 0) continue;
    tickEffects(c, u);
    if (u.hp <= 0) continue;
    tickOne(c, u, foes[u.team], homes[u.team]);
  }
  separate(c);
  // Barrières et limites du terrain
  for (const u of s.units) {
    const def = defOf(u);
    const foe = foes[u.team];
    const dir = dirOf(u.team);
    if (foe && foe.alive) {
      const lim = barrierX(foe) - dir * def.radius;
      if ((u.x - lim) * dir > 0) u.x = lim;
    }
    u.x = Math.min(s.width - 30, Math.max(30, u.x));
    u.y = Math.min(LANE_DEPTH - 4, Math.max(4, u.y));
  }
  s.units = s.units.filter((u) => u.hp > 0);
  reindex(c);
}

function tickEffects(c: Ctx, u: Unit): void {
  u.calm++;
  if (u.life > 0) {
    u.life--;
    if (u.life === 0) {
      u.hp = 0;
      c.ev.push({
        k: 'death', unit: u.id, def: u.def, owner: u.owner, team: u.team, x: u.x, y: u.y, z: u.z, level: u.level, type: 'energy', fx: 'soul',
        dir: u.face, face: u.face, power: 0, crit: false, killer: -1,
      });
      return;
    }
  }
  if (u.stats.regen > 0 && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.stats.regen);
  if (u.maxShield > 0 && u.calm > 4 * TICK_RATE && u.shield < u.maxShield) u.shield = Math.min(u.maxShield, u.shield + u.maxShield / (3 * TICK_RATE));
  // Un bouclier reçu d'un allié (au-delà du sien) s'effiloche en quelques secondes.
  if (u.shield > u.maxShield) u.shield = Math.max(u.maxShield, u.shield - (u.maxHp * 0.05) / TICK_RATE);
  if (u.fx.length === 0) return;
  for (const e of u.fx.slice()) {
    e.t--;
    // Dégâts sur la durée : un paquet toutes les demi-secondes, pour des chiffres lisibles.
    if ((e.k === 'poison' || e.k === 'burn' || e.k === 'bleed') && (c.s.tick + u.id) % 10 === 0) {
      const team = e.src >= 0 ? c.s.players[e.src]!.team : u.team === 0 ? 1 : 0;
      rawDamage(c, u, e.p * 0.5, e.src, team, e.k === 'burn' ? 'energy' : 'pierce', e.k === 'burn' ? 'flame' : e.k === 'poison' ? 'poison' : 'claw', u.face);
      if (u.hp <= 0) return;
    } else if (e.k === 'regen') {
      u.hp = Math.min(u.maxHp, u.hp + e.p / TICK_RATE);
    }
  }
  u.fx = u.fx.filter((e) => e.t > 0);
}

/** Auras, formations, souffle de tombe : rafraîchies toutes les 5 ticks, elles durent 6 ticks. */
function tickAuras(c: Ctx): void {
  const LAST = 6 / TICK_RATE;
  for (const u of c.sorted) {
    if (u.hp <= 0) continue;
    const p = ownerOf(c, u);
    for (const k of skillsOf(u)) {
      if (k.id === 'formation') {
        let n = 0;
        eachNear(c, u.x, u.y, 105, (v) => {
          if (v.team === u.team && v.id !== u.id && defOf(v).race === defOf(u).race) n++;
        });
        const bonus = Math.min(k.max, n) * k.armor * (hasFlag(p, 'tightFormation') ? 1.5 : 1);
        if (bonus > 0) addEffect(c, u, 'guard', LAST, bonus * Math.max(6, u.stats.armor), u.owner);
      } else if (k.id === 'aura') {
        eachNear(c, u.x, u.y, k.radius, (v) => {
          if (v.team !== u.team) return;
          if (k.dmg) addEffect(c, v, 'might', LAST, k.dmg, u.owner);
          if (k.haste) addEffect(c, v, 'haste', LAST, k.haste, u.owner);
          if (k.armor) addEffect(c, v, 'guard', LAST, k.armor * Math.max(8, v.stats.armor), u.owner);
          if (k.regen) addEffect(c, v, 'regen', LAST, k.regen * v.maxHp, u.owner);
        });
      } else if (k.id === 'dread') {
        eachNear(c, u.x, u.y, k.radius, (v) => {
          if (v.team !== u.team && !defOf(v).tags.includes('mech')) addEffect(c, v, 'weak', LAST, k.weak, u.owner);
        });
      }
    }
    if (hasFlag(p, 'graveBreath') && defOf(u).role !== 'summon') {
      eachNear(c, u.x, u.y, 95, (v) => {
        if (v.team === u.team) return;
        addEffect(c, v, 'weak', LAST, 0.08, u.owner);
        addEffect(c, v, 'slow', LAST, 0.08, u.owner);
      });
    }
  }
}

function tickOne(c: Ctx, u: Unit, foe: PlayerState | null, home: PlayerState | null): void {
  const def = defOf(u);
  const dir = dirOf(u.team);
  u.actT++;
  if (u.cd > 0) u.cd--;
  for (let i = 0; i < u.scd.length; i++) if (u.scd[i]! > 0) u.scd[i]!--;

  // Physique : recul, bonds, chute
  if (u.vx !== 0 || u.vy !== 0) {
    u.x += u.vx;
    u.y += u.vy;
    if (u.act !== 'dash') {
      u.vx *= 0.78;
      u.vy *= 0.78;
      if (Math.abs(u.vx) < 0.2) u.vx = 0;
      if (Math.abs(u.vy) < 0.2) u.vy = 0;
    }
  }
  if (u.z > 0 || u.vz !== 0) {
    u.z += u.vz;
    u.vz -= 0.9;
    if (u.z <= 0) {
      u.z = 0;
      u.vz = 0;
    }
  }

  switch (u.act) {
    case 'spawn':
      u.x += dir * u.stats.speed * 1.6;
      if (u.actT >= u.actDur) setAct(u, 'walk', 0);
      return;
    case 'rise':
      if (u.actT >= u.actDur) setAct(u, 'walk', 0);
      return;
    case 'stun':
      if (!hasEffect(u, 'stun')) setAct(u, 'idle', 0);
      return;
    case 'dash':
      tickDash(c, u, def);
      return;
    default:
      break;
  }
  if (u.z > 6) return; // projeté en l'air
  if (hasEffect(u, 'fear')) {
    u.face = (-dir) as 1 | -1;
    u.x -= dir * u.stats.speed * 0.9;
    if (u.act !== 'walk') setAct(u, 'walk', 0);
    return;
  }

  if (u.act === 'windup') {
    if (u.actT >= u.actDur) {
      release(c, u, def);
      setAct(u, 'recover', Math.max(3, Math.round(5 / hasteOf(u))));
    }
    return;
  }
  if (u.act === 'cast') {
    if (u.actT >= u.actDur) {
      landCast(c, u, def);
      if (u.act === 'cast') setAct(u, 'recover', 6);
    }
    return;
  }
  if (u.act === 'recover') {
    if (u.actT < u.actDur) return;
    setAct(u, 'idle', 0);
  }

  // Décision
  let tg = targetGap(c, u, def);
  if (!tg || (c.s.tick + u.id) % 4 === 0) {
    if (!tg) {
      u.tk = 0;
      u.tid = -1;
    }
    retarget(c, u, def, foe);
    tg = targetGap(c, u, def);
  }
  if (trySkill(c, u, def, tg)) return;

  if (tg) {
    // Corps à corps de secours quand l'ennemi est trop près (ou si le défi l'impose)
    const ranged = def.weapon.kind !== 'melee' && def.weapon.kind !== 'cone';
    u.weapon = def.melee && ranged && (meleeOnly(c) || (u.tk === 1 && tg.g < MELEE_SWITCH)) ? 1 : 0;
    const w = activeWeapon(u, def);
    const range = w.range * (u.weapon === 1 || w.kind === 'melee' ? 1 : u.stats.range);
    const min = u.weapon === 0 && w.minRange ? w.minRange : 0;
    if (Math.abs(tg.x - u.x) > 2) u.face = tg.x > u.x ? 1 : -1;
    if (tg.g <= range && tg.g >= min - 4) {
      if (u.cd <= 0) {
        const h = hasteOf(u);
        const dur = Math.max(2, Math.round((w.windup * TICK_RATE) / h));
        u.cd = Math.max(dur + 2, Math.round((w.cooldown * TICK_RATE) / h));
        setAct(u, 'windup', dur);
        c.ev.push({ k: 'attack', unit: u.id, weapon: u.weapon, dur });
      } else if (u.act !== 'idle') setAct(u, 'idle', 0);
      return;
    }
    if (hasEffect(u, 'root')) return;
    const sp = moveSpeed(u, home, dir);
    if (tg.g < min) {
      // Trop près pour une arme à distance minimale : on recule un peu
      u.x -= u.face * sp * 0.7;
    } else {
      const dx = tg.x - u.x;
      const dy = tg.y - u.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      u.x += (dx / d) * sp;
      if (w.kind === 'melee' || Math.abs(dy) > 60) u.y += (dy / d) * sp * 0.9;
    }
    if (u.act !== 'walk') setAct(u, 'walk', 0);
    trample(c, u, def);
    return;
  }

  // Rien à frapper : on avance vers la base ennemie
  if (hasEffect(u, 'root') || !foe) {
    if (u.act !== 'idle') setAct(u, 'idle', 0);
    return;
  }
  u.face = dir;
  u.weapon = 0;
  const sp = moveSpeed(u, home, dir);
  u.x += dir * sp;
  const dy = u.row - u.y;
  if (Math.abs(dy) > 1) u.y += Math.max(-sp * 0.35, Math.min(sp * 0.35, dy));
  if (u.act !== 'walk') setAct(u, 'walk', 0);
  trample(c, u, def);
}

export function setAct(u: Unit, act: Unit['act'], dur: number): void {
  u.act = act;
  u.actT = 0;
  u.actDur = dur;
  if (act !== 'cast' && act !== 'dash') u.skill = -1;
}

function moveSpeed(u: Unit, home: PlayerState | null, dir: 1 | -1): number {
  let sp = u.stats.speed * (1 + 0.6 * effectP(u, 'haste')) * (1 - Math.min(0.8, effectP(u, 'slow')));
  // Renforts : on court tant qu'on est encore derrière la première base alliée
  if (home && (u.x - home.base.gate) * dir < 0) sp *= 1.7;
  return sp;
}

function trample(c: Ctx, u: Unit, def: UnitDef): void {
  const k = skillOf(u, 'trample');
  if (!k || (c.s.tick + u.id) % 8 !== 0) return;
  const b = blowOf(c, u, def.weapon, 'area', k.dmg);
  eachNear(c, u.x, u.y, def.radius * 0.6, (v) => {
    if (v.team !== u.team && touchable(v)) strikeUnit(c, v, { ...b, knock: k.knock, crit: 0 });
  });
}

/** Le coup part : frappe, tir, rayon ou souffle. */
function release(c: Ctx, u: Unit, def: UnitDef): void {
  const w = activeWeapon(u, def);
  const tg = targetGap(c, u, def);
  const range = w.range * (w.kind === 'melee' ? 1 : u.stats.range);
  if (w.kind === 'melee') {
    if (!tg || tg.g > range + 26) return; // coup dans le vide
    const b = blowOf(c, u, w, 'melee');
    if (u.tk === 1) {
      const t = c.byId.get(u.tid)!;
      strikeUnit(c, t, b);
      if (w.splash) splashUnits(c, t.x, t.y, w.splash, { ...b, dmg: b.dmg * 0.6 }, t.id);
    } else {
      strikeStruct(c, c.s.players[u.tid]!, u.tk as 2 | 3, b);
      if (w.splash) splashUnits(c, u.x + u.face * (def.radius + w.range), u.y, w.splash, { ...b, dmg: b.dmg * 0.6 });
    }
    return;
  }
  if (w.kind === 'cone') {
    const b = blowOf(c, u, w, 'area');
    const reach = range + def.radius;
    c.ev.push({ k: 'beam', src: u.id, player: u.owner, socket: -1, fx: w.fx, x: u.x + u.face * def.radius, y: u.y, z: 40, tx: u.x + u.face * reach, ty: u.y, tz: 20 });
    eachNear(c, u.x + u.face * reach * 0.55, u.y, reach * 0.6, (v) => {
      if (v.team === u.team || !touchable(v) || (v.x - u.x) * u.face < -10) return;
      strikeUnit(c, v, b);
    });
    if (u.tk >= 2 && tg && tg.g <= range + 10) strikeStruct(c, c.s.players[u.tid]!, u.tk as 2 | 3, b);
    return;
  }
  if (!tg) return;
  const twice = hasFlag(ownerOf(c, u), 'doubleShot') && u.weapon === 0 && ++u.n % 5 === 0;
  if (w.kind === 'beam') {
    beam(c, u, def, w, tg.x, tg.y);
    if (twice) beam(c, u, def, w, tg.x, tg.y);
    return;
  }
  const shots = (w.burst ?? 1) + (twice ? 1 : 0);
  for (let i = 0; i < shots; i++) {
    if (i === 0) fireProjectile(c, u, w, 1);
    else {
      c.s.scheduled.push({
        at: c.s.tick + Math.max(1, Math.round(i * (w.burstDelay ?? 0.1) * TICK_RATE)), k: 'shot', owner: u.owner, team: u.team,
        x: 0, y: 0, r: 0, p: 1, age: def.age, a: u.id, b: '',
      });
    }
  }
}

function beam(c: Ctx, u: Unit, def: UnitDef, w: WeaponDef, x: number, y: number): void {
  const b = blowOf(c, u, w, 'area');
  const z = 46 * def.look.scale;
  c.ev.push({ k: 'beam', src: u.id, player: u.owner, socket: -1, fx: w.fx, x: u.x + u.face * def.radius, y: u.y, z, tx: x, ty: y, tz: 40 });
  if (u.tk === 1) {
    const t = c.byId.get(u.tid);
    if (!t) return;
    strikeUnit(c, t, b);
    if (w.splash) splashUnits(c, t.x, t.y, w.splash, { ...b, dmg: b.dmg * 0.6 }, t.id);
  } else strikeStruct(c, c.s.players[u.tid]!, u.tk as 2 | 3, b);
}

/** Écartement : personne ne se marche dessus, les lignes de front se forment toutes seules. */
function separate(c: Ctx): void {
  const list = c.s.units.filter((u) => u.hp > 0).sort((a, b) => a.x - b.x || a.id - b.id);
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    const ra = defOf(a).radius;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      const dx = b.x - a.x;
      if (dx > ra + 66) break;
      const rb = defOf(b).radius;
      const min = (ra + rb) * (a.team === b.team ? 0.72 : 0.9);
      if (dx >= min || a.act === 'dash' || b.act === 'dash') continue;
      const dy = (b.y - a.y) * 1.7;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const push = Math.min(2.4, (min - d) * 0.3);
      // Direction stable même quand deux unités sont superposées
      const ux = d > 0.01 ? dx / d : a.id < b.id ? 0.4 : -0.4;
      const uy = d > 0.01 ? dy / d : a.id < b.id ? 0.9 : -0.9;
      const ma = ra * ra * (a.act === 'windup' || a.act === 'cast' ? 3 : 1);
      const mb = rb * rb * (b.act === 'windup' || b.act === 'cast' ? 3 : 1);
      const ka = (2 * mb) / (ma + mb);
      const kb = (2 * ma) / (ma + mb);
      a.x -= ux * push * ka * 0.5;
      a.y -= uy * push * ka * 0.6;
      b.x += ux * push * kb * 0.5;
      b.y += uy * push * kb * 0.6;
    }
  }
}
