import type { PlayerState, Unit, UnitDef, WeaponDef } from './types';
import {
  AGGRO, DAMAGE_TABLE, LANE_DEPTH, MELEE_SWITCH, MUSTER_AT, MUSTER_GROWTH, MUSTER_SIZE, MUSTER_TIME, PACK_GAP, PACK_REACH, PACK_SLOW, RAID, SIEGE_ODDS,
  SIEGE_SIGHT, SPLASH_SHARE, TICK_RATE,
} from './constants';
import {
  type Ctx, ageOf, byTurn, defOf, eachNear, frontBase, gap, healing, lowerBound, ownerOf, reindex, skillOf, skillsOf, sortLane, span, touchable,
} from './ctx';
import { addEffect, effectP, hasEffect } from './effects';
import { type Blow, rawDamage, splashUnits, strikeStruct, strikeUnit } from './fight';
import { fireProjectile } from './projectiles';
import { barrierX, dirOf } from './layout';
import { hasFlag } from './mods';
import { landCast, tickDash, trySkill } from './skills';

/* ───────────────────────── Outils ───────────────────────── */

export const activeWeapon = (u: Unit, def: UnitDef): WeaponDef => (u.weapon === 1 && def.melee ? def.melee : def.weapon);
/** Portée réelle : les bonus de portée ne concernent pas le corps à corps. */
export const rangeOf = (u: Unit, w: WeaponDef): number => w.range * (w.kind === 'melee' ? 1 : u.stats.range);

/** Défi « À mains nues » : les tireurs utilisent leur arme de secours. */
const meleeOnly = (c: Ctx): boolean => c.s.config.mutators.includes('meleeOnly');

/** Sous la moitié des PV, la rage monte de 30 % à 100 % de ses bonus. */
function rageOf(u: Unit): number {
  const lost = 1 - u.hp / u.maxHp;
  return lost > 0.5 ? Math.min(1, (lost - 0.5) * 2 + 0.3) : 0;
}

export function blowOf(c: Ctx, u: Unit, w: WeaponDef, how: Blow['how'], dmgMul = 1): Blow {
  let dmg = w.dmg * u.stats.dmg * dmgMul;
  if (w === defOf(u).melee) dmg *= u.stats.meleeDmg;
  dmg *= 1 + (skillOf(u, 'rage')?.dmg ?? 0) * rageOf(u);
  return {
    owner: u.owner, team: u.team, src: u, dmg, type: w.type, pen: w.pen * u.stats.pen, crit: u.stats.crit, critMult: u.stats.critMult,
    how, fx: w.fx, dir: u.face, knock: w.knock ?? 0, structMul: (w.structMul ?? 1) * u.stats.structMul, hunter: skillOf(u, 'hunter')?.mul ?? 1,
  };
}

/** Coup porté avec le corps (charge, bond, piétinement, onde de choc) : un canon n'écrase personne avec ses obus. */
export function bodyBlow(c: Ctx, u: Unit, def: UnitDef, mul: number): Blow {
  const b = blowOf(c, u, def.weapon, 'area', mul);
  return def.weapon.kind === 'melee' ? b : { ...b, type: 'blunt', fx: 'stomp', structMul: 1 };
}

const hasteOf = (u: Unit): number =>
  u.stats.haste * (1 + effectP(u, 'haste')) * (1 - 0.5 * effectP(u, 'slow')) * (1 + (skillOf(u, 'rage')?.haste ?? 0) * rageOf(u));

/* ───────────────────────── Ciblage ───────────────────────── */

function retarget(c: Ctx, u: Unit, def: UnitDef, foe: PlayerState | null): void {
  const dir = dirOf(u.team);
  const w = meleeOnly(c) && def.melee ? def.melee : def.weapon;
  const range = rangeOf(u, w);
  // Un ennemi à l'abri derrière son mur ou sa porte n'est une cible que si on peut l'atteindre depuis le pied de l'obstacle.
  const shelter = foe ? barrierX(foe) : dir * 1e9;
  const sheltered = (t: Unit, td: UnitDef): boolean => (t.x - shelter) * dir - td.radius > range - 6;
  for (const e of u.fx) {
    if (e.k !== 'taunted') continue;
    const t = c.byId.get(e.sid);
    if (t && touchable(t) && !sheltered(t, defOf(t))) {
      u.tk = 1;
      u.tid = t.id;
      return;
    }
  }
  const raider = def.role === 'fast';
  const reach = Math.max(raider ? RAID : AGGRO, range + 40);
  let best: Unit | null = null;
  let bestScore = 1e9;
  let bestGap = 1e9;
  const [start, end] = span(c, u.x, reach + def.radius);
  for (let i = start; i < end; i++) {
    const t = c.sorted[i]!;
    if (t.team === u.team || !touchable(t)) continue;
    const td = c.defs[i]!;
    const g = gap(u, t, def, td);
    if (g > reach || sheltered(t, td)) continue;
    const eff = DAMAGE_TABLE[w.type][td.armorType];
    // Le plus proche d'abord, avec une préférence pour les cibles sensibles à notre type de dégâts.
    let score = Math.max(0, g) * (eff >= 1.12 ? 0.8 : eff <= 0.76 ? 1.25 : 1) + (t.id === u.tid && u.tk === 1 ? -25 : 0);
    // Les rapides vont chercher les tireurs et les soutiens derrière la mêlée.
    if (raider) score = td.role === 'ranged' || td.role === 'special' ? score * 0.5 : score + 70;
    if (score < bestScore || (score === bestScore && t.id < best!.id)) {
      bestScore = score;
      bestGap = g;
      best = t;
    }
  }
  if (foe && !foe.base.portal) {
    // Une cloche passe par-dessus le mur.
    const wall = foe.base.wall.hp > 0 && w.kind !== 'lob';
    const g = Math.abs((wall ? barrierX(foe) : foe.base.gate) - u.x) - def.radius;
    // Bâtiment à portée : les troupes de siège ne voient que lui, les autres le préfèrent à un ennemi qu'il faudrait aller chercher.
    if (g <= range + 4 && (def.tags.includes('siege') || bestGap > Math.max(range, 120))) {
      u.tk = wall ? 2 : 3;
      u.tid = foe.id;
      return;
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

/** Distance de bord à bord et position de la cible. */
export interface Aim {
  g: number;
  x: number;
  y: number;
}

/** La cible est-elle encore valable, et où ? null = perdue. */
function targetGap(c: Ctx, u: Unit, def: UnitDef): Aim | null {
  if (u.tk === 1) {
    const t = c.byId.get(u.tid);
    if (!t || !touchable(t)) return null;
    return { g: gap(u, t, def), x: t.x, y: t.y };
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

/* ───────────────────────── Marche en groupe ───────────────────────── */

/** Place qu'une troupe tient dans une bataille : sa population, au prorata de sa vie. Un renfort de passage compte pour une demi-troupe. */
const weightOf = (u: Unit, def: UnitDef): number => ((def.pop || 0.5) * (u.hp + u.shield)) / u.maxHp;

/** Rassemblement d'une équipe : `go` = tout le monde part ce tick ; `inside` = l'ennemi est trop fort dehors, on reste à l'abri. */
interface Muster {
  go: boolean;
  inside: boolean;
}

/** Fait le point une fois par tick, avant que quiconque ait bougé : l'ordre de passage n'y change rien. */
function musterOf(c: Ctx, home: PlayerState | null): Muster {
  if (!home) return { go: true, inside: false };
  const dir = dirOf(home.team);
  const { gate } = home.base;
  let band = 0;
  let us = 0;
  let them = 0;
  let oldest = 0;
  c.sorted.forEach((u, i) => {
    if (u.hp <= 0) return;
    const out = (c.xs[i]! - gate) * dir;
    if (u.team !== home.team) {
      if (out < SIEGE_SIGHT) them += weightOf(u, c.defs[i]!);
      return;
    }
    if (out > -400 && out < SIEGE_SIGHT) us += weightOf(u, c.defs[i]!);
    if (!u.muster || u.act !== 'idle') return;
    band += weightOf(u, c.defs[i]!);
    oldest = Math.max(oldest, u.actT);
  });
  const besieged = them > 0;
  const mates = c.s.players.filter((p) => p.team === home.team && p.alive).length;
  const strong = besieged ? us * SIEGE_ODDS >= them : band >= (MUSTER_SIZE + MUSTER_GROWTH * home.age) * mates;
  return { go: strong || oldest >= MUSTER_TIME * TICK_RATE, inside: besieged };
}

/**
 * Place d'une troupe au rassemblement : devant la porte ou, assiégée, derrière le mur. Sans mur, elle tient le pas de la porte, à portée
 * de coups : plus loin, assaillants et défenseurs resteraient face à face à s'ignorer.
 */
function musterPoint(u: Unit, home: PlayerState, inside: boolean, dir: 1 | -1): number {
  const rank = (u.id * 37) % 5;
  const depth = !inside ? MUSTER_AT + rank * 32 : home.base.wall.hp > 0 ? 6 + rank * 11 : -4 - rank * 4;
  return home.base.gate + dir * depth;
}

/** Allure d'une troupe en marche, en fraction de sa vitesse : la tête ralentit pour que le groupe se resserre. */
function pace(c: Ctx, u: Unit, dir: 1 | -1): number {
  for (let i = dir > 0 ? lowerBound(c, u.x + 1e-6) - 1 : lowerBound(c, u.x); i >= 0 && i < c.sorted.length; i -= dir) {
    const v = c.sorted[i]!;
    if (v.team !== u.team || v.id === u.id || v.hp <= 0) continue;
    const gap = (u.x - v.x) * dir;
    if (gap > PACK_REACH) break;
    return 1 - PACK_SLOW * Math.min(1, Math.max(0, (gap - PACK_GAP) / (2 * PACK_GAP)));
  }
  return 1;
}

/* ───────────────────────── Un tick d'unité ───────────────────────── */

export function tickUnits(c: Ctx): void {
  const s = c.s;
  const front: [PlayerState | null, PlayerState | null] = [frontBase(s, 0), frontBase(s, 1)];
  if (s.tick % 5 === 0) tickAuras(c);
  const musters: [Muster, Muster] = [musterOf(c, front[0]), musterOf(c, front[1])];
  for (const u of byTurn(c, s.units)) {
    if (u.hp <= 0) continue;
    if (musters[u.team].go) delete u.muster;
    tickEffects(c, u);
    if (u.hp > 0) tickOne(c, u, front[u.team === 0 ? 1 : 0], front[u.team], musters[u.team]);
  }
  s.units = s.units.filter((u) => u.hp > 0);
  reindex(c);
  separate(c);
  // Barrières et limites du terrain
  for (const u of s.units) {
    const foe = front[u.team === 0 ? 1 : 0];
    const dir = dirOf(u.team);
    if (foe?.alive) {
      const lim = barrierX(foe) - dir * defOf(u).radius;
      if ((u.x - lim) * dir > 0) u.x = lim;
    }
    // Un portail ne sert pas d'abri : une fois sorties, ses troupes ne reculent plus dans la brume.
    const home = front[u.team];
    if (home?.base.portal && u.act !== 'spawn' && (u.x - home.base.gate) * dir < 0) u.x = home.base.gate;
    u.x = Math.min(s.width - 30, Math.max(30, u.x));
    u.y = Math.min(LANE_DEPTH - 4, Math.max(4, u.y));
  }
  sortLane(c);
}

function tickEffects(c: Ctx, u: Unit): void {
  u.calm++;
  if (u.life > 0 && --u.life === 0) {
    u.hp = 0;
    c.ev.push({
      k: 'death', unit: u.id, def: u.def, owner: u.owner, team: u.team, x: u.x, y: u.y, z: u.z, level: u.level, type: 'energy', fx: 'soul',
      dir: u.face, face: u.face, power: 0, crit: false, killer: -1,
    });
    return;
  }
  if (u.stats.regen > 0 && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + u.stats.regen);
  if (u.calm > 4 * TICK_RATE && u.shield < u.maxShield) u.shield = Math.min(u.maxShield, u.shield + u.maxShield / (3 * TICK_RATE));
  // Un bouclier reçu d'un allié (au-delà du sien) s'effiloche jusqu'à la fin prévue.
  if (u.shield > u.maxShield) u.shield = Math.max(u.maxShield, u.shield - (u.wane ?? 0));
  if (u.fx.length === 0) return;
  for (const e of u.fx.slice()) {
    e.t--;
    if (e.k === 'regen') u.hp = Math.min(u.maxHp, u.hp + e.p / TICK_RATE);
    // Dégâts sur la durée : un paquet toutes les demi-secondes, pour des chiffres lisibles.
    if ((e.k !== 'poison' && e.k !== 'burn' && e.k !== 'bleed') || (c.s.tick + u.id) % 10 !== 0) continue;
    const team = e.src >= 0 ? c.s.players[e.src]!.team : u.team === 0 ? 1 : 0;
    rawDamage(c, u, e.p * 0.5, e.src, team, e.k === 'burn' ? 'energy' : 'pierce', e.k === 'burn' ? 'flame' : e.k === 'poison' ? 'poison' : 'claw', u.face);
    if (u.hp <= 0) return;
  }
  u.fx = u.fx.filter((e) => e.t > 0);
}

/** Auras, formations, souffle de tombe : rafraîchies toutes les 5 ticks, elles durent 6 ticks. */
function tickAuras(c: Ctx): void {
  const LAST = 6 / TICK_RATE;
  for (const u of c.sorted) {
    if (u.hp <= 0) continue; // fauchée par un pouvoir au début du tick
    const def = defOf(u);
    const p = ownerOf(c, u);
    for (const k of skillsOf(u)) {
      if (k.id === 'formation') {
        let n = 0;
        eachNear(c, u.x, u.y, 105, (v) => {
          if (v.team === u.team && v.id !== u.id && defOf(v).race === def.race) n++;
        });
        const bonus = Math.min(k.max, n) * k.armor * (hasFlag(p, 'tightFormation') ? 2 : 1);
        if (bonus > 0) addEffect(c, u, 'guard', LAST, bonus * ageOf(c, u).armor, u.owner);
      } else if (k.id === 'aura') {
        eachNear(c, u.x, u.y, k.radius, (v) => {
          if (v.team !== u.team) return;
          if (k.dmg) addEffect(c, v, 'might', LAST, k.dmg, u.owner);
          if (k.haste) addEffect(c, v, 'haste', LAST, k.haste, u.owner);
          if (k.armor) addEffect(c, v, 'guard', LAST, k.armor * Math.max(8, v.stats.armor), u.owner);
          if (k.regen) addEffect(c, v, 'regen', LAST, healing(c, v, k.regen), u.owner);
        });
      } else if (k.id === 'dread') {
        eachNear(c, u.x, u.y, k.radius, (v) => {
          if (v.team !== u.team && !defOf(v).tags.includes('mech')) addEffect(c, v, 'weak', LAST, k.weak, u.owner);
        });
      }
    }
    if (def.role !== 'summon' && hasFlag(p, 'graveBreath')) {
      eachNear(c, u.x, u.y, 95, (v) => {
        if (v.team === u.team) return;
        addEffect(c, v, 'weak', LAST, 0.08, u.owner);
        addEffect(c, v, 'slow', LAST, 0.08, u.owner);
      });
    }
  }
}

/** Recul, bonds, chute. */
function drift(u: Unit): void {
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
}

function tickOne(c: Ctx, u: Unit, foe: PlayerState | null, home: PlayerState | null, muster: Muster): void {
  const def = defOf(u);
  const dir = dirOf(u.team);
  u.actT++;
  if (u.cd > 0) u.cd--;
  for (let i = 0; i < u.scd.length; i++) if (u.scd[i]! > 0) u.scd[i]!--;
  drift(u);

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
      trample(c, u, def);
      tickDash(c, u, def);
      return;
    default:
      break;
  }
  if (u.z > 6) return; // projeté en l'air
  const rooted = hasEffect(u, 'root');
  if (hasEffect(u, 'fear')) {
    u.face = (-dir) as 1 | -1;
    if (!rooted) u.x -= dir * u.stats.speed * 0.9;
    if (u.act !== 'walk') setAct(u, 'walk', 0);
    return;
  }
  if (u.order && !u.order.fight) {
    if (!rooted) goTo(u, u.order.to, moveSpeed(u, home, dir), dir);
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
  // Une cible perdue se remplace tout de suite ; sinon on regarde autour de soi tous les 4 ticks.
  if ((u.tk !== 0 && !tg) || (c.s.tick + u.id) % 4 === 0) {
    if (!tg) {
      u.tk = 0;
      u.tid = -1;
    }
    retarget(c, u, def, foe);
    tg = targetGap(c, u, def);
  }
  u.weapon = tg && drawsBlade(c, u, def, foe, tg) ? 1 : 0;
  if (trySkill(c, u, def, tg)) return;

  if (tg) {
    const w = activeWeapon(u, def);
    const min = w.minRange ?? 0;
    if (Math.abs(tg.x - u.x) > 2) u.face = tg.x > u.x ? 1 : -1;
    if (tg.g <= rangeOf(u, w) && tg.g >= min - 4) {
      if (u.cd <= 0) {
        const h = hasteOf(u);
        const dur = Math.max(2, Math.round((w.windup * TICK_RATE) / h));
        u.cd = Math.max(dur + 2, Math.round((w.cooldown * TICK_RATE) / h));
        setAct(u, 'windup', dur);
        c.ev.push({ k: 'attack', unit: u.id, weapon: u.weapon, dur });
        return;
      }
      if (!rolling(c, u, tg)) {
        if (u.act !== 'idle') setAct(u, 'idle', 0);
        return;
      }
    }
    if (rooted) {
      if (u.act !== 'idle') setAct(u, 'idle', 0);
      return;
    }
    const sp = moveSpeed(u, home, dir);
    // À l'abri, on tire sur ce qu'on atteint, mais on ne sort pas en sous-nombre.
    if (u.muster && muster.inside && home) {
      // Sur le pas de la porte, on reprend sa place à chaque bousculade : trois pas en arrière et on n'atteint plus personne.
      const door = home.base.wall.hp <= 0;
      goTo(u, musterPoint(u, home, true, dir), sp, dir, door ? 4 : 14, door ? 14 : 70);
      return;
    }
    delete u.muster;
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

  // Rien à frapper : on avance vers la base ennemie, ou vers le poste à tenir
  if (rooted || (!foe && !u.order)) {
    if (u.act !== 'idle') setAct(u, 'idle', 0);
    return;
  }
  const sp = moveSpeed(u, home, dir);
  const line = foe?.base.portal?.line;
  if (u.order || line !== undefined) {
    goTo(u, u.order ? u.order.to : holdPoint(c, u, def, line!, dir), sp, dir);
    return;
  }
  if (u.muster && home) {
    goTo(u, musterPoint(u, home, muster.inside, dir), sp, dir, 14);
    return;
  }
  u.face = dir;
  u.x += dir * sp * pace(c, u, dir);
  keepRow(u, sp);
  if (u.act !== 'walk') setAct(u, 'walk', 0);
  trample(c, u, def);
}

/** Corps à corps de secours quand l'ennemi est trop près (ou si le défi l'impose). À travers un mur, on continue de tirer. */
function drawsBlade(c: Ctx, u: Unit, def: UnitDef, foe: PlayerState | null, tg: Aim): boolean {
  if (!def.melee) return false;
  if (meleeOnly(c)) return true;
  if (u.tk !== 1 || tg.g >= MELEE_SWITCH) return false;
  return tg.g <= def.melee.range || !foe || (tg.x - barrierX(foe)) * dirOf(u.team) < 0;
}

/** Regagne peu à peu son couloir de profondeur. */
function keepRow(u: Unit, sp: number): void {
  const dy = u.row - u.y;
  if (Math.abs(dy) > 1) u.y += Math.max(-sp * 0.35, Math.min(sp * 0.35, dy));
}

/** Marche vers x, puis attend face à l'ennemi. Une fois en place, on ne bouge que si on a été bousculé de plus de `give`. */
function goTo(u: Unit, x: number, sp: number, dir: 1 | -1, slack = 0, give = 70): void {
  const dx = x - u.x;
  if (Math.abs(dx) <= (u.act === 'idle' ? give : sp + slack)) {
    u.face = dir;
    if (u.act !== 'idle') setAct(u, 'idle', 0);
    return;
  }
  u.face = dx > 0 ? 1 : -1;
  u.x += u.face * sp;
  keepRow(u, sp);
  if (u.act !== 'walk') setAct(u, 'walk', 0);
}

/** Distance à laquelle les troupes qui tiennent la ligne partent à la rencontre de l'ennemi. */
const ENGAGE = 700;

/**
 * Face à un portail, on ne campe pas sur sa sortie : on tient la ligne, et on ne la quitte que pour un ennemi
 * qui approche ou qui est passé derrière. Renvoie l'abscisse à rejoindre.
 */
function holdPoint(c: Ctx, u: Unit, def: UnitDef, line: number, dir: 1 | -1): number {
  const from = lowerBound(c, u.x);
  let near: Unit | null = null;
  for (const way of [1, -1]) {
    for (let i = way > 0 ? from : from - 1; i >= 0 && i < c.sorted.length; i += way) {
      const v = c.sorted[i]!;
      if (v.team === u.team || !touchable(v)) continue;
      if (!near || Math.abs(v.x - u.x) < Math.abs(near.x - u.x)) near = v;
      break;
    }
  }
  if (near && (Math.abs(near.x - u.x) < ENGAGE || (near.x - line) * dir < 0)) return near.x;
  // Les tireurs se placent derrière, et chacun a sa place pour éviter la bousculade.
  const back = def.weapon.kind === 'melee' || def.weapon.kind === 'cone' ? 0 : 120;
  return line - dir * (back + ((u.id * 37) % 5) * 36);
}

export function setAct(u: Unit, act: Unit['act'], dur: number): void {
  u.act = act;
  u.actT = 0;
  u.actDur = dur;
  if (act !== 'cast' && act !== 'dash') u.skill = -1;
}

function moveSpeed(u: Unit, home: PlayerState | null, dir: 1 | -1): number {
  const sp = u.stats.speed * (1 + 0.6 * effectP(u, 'haste')) * (1 - Math.min(0.8, effectP(u, 'slow')));
  // Renforts : on court tant qu'on est encore derrière la première base alliée
  return home && (u.x - home.base.gate) * dir < 0 ? sp * 1.7 : sp;
}

/** Entre deux coups, un piétineur au contact continue de rouler sur les troupes légères au lieu d'attendre. */
function rolling(c: Ctx, u: Unit, tg: Aim): boolean {
  if (u.tk !== 1 || tg.g > MELEE_SWITCH || !skillOf(u, 'trample')) return false;
  return !defOf(c.byId.get(u.tid)!).tags.includes('large');
}

/** Blesse ce que l'unité touche en avançant. */
function trample(c: Ctx, u: Unit, def: UnitDef): void {
  const k = skillOf(u, 'trample');
  if (!k || u.z > 0 || (c.s.tick + u.id) % 8 !== 0) return;
  const b = { ...bodyBlow(c, u, def, k.dmg), knock: k.knock, crit: 0 };
  eachNear(c, u.x, u.y, def.radius + 6, (v) => {
    if (v.team !== u.team) strikeUnit(c, v, b);
  });
}

/* ───────────────────────── Attaques ───────────────────────── */

/** Marge accordée au coup qui part : la cible a pu bouger un peu pendant le geste. */
const SLIP = 26;

/** Le coup part, puis les suivants de la rafale. */
function release(c: Ctx, u: Unit, def: UnitDef): void {
  const w = activeWeapon(u, def);
  discharge(c, u, def, w, 1);
  const shooter = w.kind !== 'melee' && w.kind !== 'cone';
  const twice = shooter && hasFlag(ownerOf(c, u), 'doubleShot') && ++u.n % 5 === 0;
  const shots = (w.burst ?? 1) + (twice ? 1 : 0);
  for (let i = 1; i < shots; i++) {
    c.s.scheduled.push({
      at: c.s.tick + Math.max(1, Math.round(i * (w.burstDelay ?? 0.1) * TICK_RATE)), k: 'shot', owner: u.owner, team: u.team,
      x: 0, y: 0, r: u.weapon, p: 1, age: def.age, a: u.id, b: '',
    });
  }
}

/** Un coup de l'arme donnée : frappe, souffle, rayon ou projectile. */
export function discharge(c: Ctx, u: Unit, def: UnitDef, w: WeaponDef, mul: number): void {
  if (w.kind === 'cone') breathe(c, u, def, w, mul);
  else if (!aim(c, u, def, w)) return; // plus personne à portée : coup dans le vide
  else if (w.kind === 'melee') swing(c, u, def, w, mul);
  else if (w.kind === 'beam') beam(c, u, def, w, mul);
  else fireProjectile(c, u, w, mul);
}

/** Vérifie la cible du coup qui part. Si elle est tombée ou s'est éloignée pendant le geste, on frappe ce qui a pris sa place. */
function aim(c: Ctx, u: Unit, def: UnitDef, w: WeaponDef): boolean {
  const reach = rangeOf(u, w) + SLIP;
  const tg = targetGap(c, u, def);
  if (tg && (tg.g <= reach || w.kind !== 'melee')) return true;
  const v = nearestFoe(c, u, reach, w.minRange);
  if (!v) return false;
  u.tk = 1;
  u.tid = v.id;
  return true;
}

/** Ennemi le plus proche devant l'unité, entre `min` et `reach` de bord à bord. */
export function nearestFoe(c: Ctx, u: Unit, reach: number, min = -1e9): Unit | null {
  const { radius } = defOf(u);
  let best: Unit | null = null;
  let near = 1e9;
  eachNear(c, u.x, u.y, reach + radius, (v) => {
    if (v.team === u.team || !touchable(v) || (v.x - u.x) * u.face < -radius) return;
    const g = gap(u, v);
    if (g > reach || g < min || g >= near) return;
    near = g;
    best = v;
  });
  return best;
}

function swing(c: Ctx, u: Unit, def: UnitDef, w: WeaponDef, mul: number): void {
  const b = blowOf(c, u, w, 'melee', mul);
  // Les voisins prennent l'éclaboussure, pas le choc : bousculée en entier, une ligne passerait son temps à revenir au contact.
  const side = { ...b, dmg: b.dmg * SPLASH_SHARE, knock: b.knock * 0.5 };
  if (u.tk === 1) {
    const t = c.byId.get(u.tid)!;
    strikeUnit(c, t, b);
    if (w.splash) splashUnits(c, t.x, t.y, w.splash, side, t.id, u.face);
  } else {
    strikeStruct(c, c.s.players[u.tid]!, u.tk as 2 | 3, b);
    if (w.splash) splashUnits(c, u.x + u.face * (def.radius + w.range), u.y, w.splash, side, -1, u.face);
  }
}

/** Applique fn aux ennemis pris dans un souffle de longueur `reach` devant l'unité. */
export function inBreath(c: Ctx, u: Unit, reach: number, fn: (v: Unit) => void): void {
  eachNear(c, u.x + u.face * reach * 0.55, u.y, reach * 0.6, (v) => {
    if (v.team !== u.team && touchable(v) && (v.x - u.x) * u.face >= -10) fn(v);
  });
}

function breathe(c: Ctx, u: Unit, def: UnitDef, w: WeaponDef, mul: number): void {
  const b = blowOf(c, u, w, 'area', mul);
  const range = rangeOf(u, w);
  const reach = range + def.radius;
  c.ev.push({ k: 'beam', src: u.id, player: u.owner, socket: -1, fx: w.fx, x: u.x + u.face * def.radius, y: u.y, z: 40, tx: u.x + u.face * reach, ty: u.y, tz: 20 });
  const tg = targetGap(c, u, def);
  inBreath(c, u, reach, (v) => void strikeUnit(c, v, b));
  if (u.tk >= 2 && tg && tg.g <= range + 10) strikeStruct(c, c.s.players[u.tid]!, u.tk as 2 | 3, b);
}

function beam(c: Ctx, u: Unit, def: UnitDef, w: WeaponDef, mul: number): void {
  const b = blowOf(c, u, w, 'area', mul);
  const tg = targetGap(c, u, def)!;
  const t = u.tk === 1 ? c.byId.get(u.tid)! : null;
  const line = t && w.pierce ? behind(c, u, t, rangeOf(u, w) + def.radius).slice(0, w.pierce) : [];
  const end = line.at(-1) ?? tg;
  c.ev.push({ k: 'beam', src: u.id, player: u.owner, socket: -1, fx: w.fx, x: u.x + u.face * def.radius, y: u.y, z: 46 * def.look.scale, tx: end.x, ty: end.y, tz: 40 });
  if (!t) {
    strikeStruct(c, c.s.players[u.tid]!, u.tk as 2 | 3, b);
    return;
  }
  strikeUnit(c, t, b);
  if (w.splash) splashUnits(c, t.x, t.y, w.splash, { ...b, dmg: b.dmg * SPLASH_SHARE }, t.id);
  for (const v of line) strikeUnit(c, v, b);
}

/** Ennemis alignés derrière `t`, du plus proche au plus loin, dans la limite de portée. */
function behind(c: Ctx, u: Unit, t: Unit, reach: number): Unit[] {
  const out: Unit[] = [];
  const slope = (t.y - u.y) / (Math.abs(t.x - u.x) || 1);
  eachNear(c, t.x + u.face * reach * 0.5, t.y, reach * 0.5, (v) => {
    const far = (v.x - u.x) * u.face;
    if (v.team === u.team || v.id === t.id || !touchable(v) || far > reach || (v.x - t.x) * u.face < 0) return;
    if (Math.abs(v.y - (u.y + slope * far)) <= defOf(v).radius + 8) out.push(v);
  });
  return out.sort((a, b) => (a.x - b.x) * u.face || a.id - b.id);
}

/* ───────────────────────── Écartement ───────────────────────── */

/**
 * Personne ne se marche dessus, les lignes de front se forment toutes seules. Les paires sont traitées dans le
 * sens de lecture du tick : chaque poussée change la suivante, un sens fixe avantagerait un camp.
 */
function separate(c: Ctx): void {
  const way = dirOf(c.first);
  const list = way > 0 ? c.sorted : c.sorted.toReversed();
  const defs = way > 0 ? c.defs : c.defs.toReversed();
  const radius = defs.map((d) => d.radius);
  // Un rapide en marche se faufile entre les ennemis.
  const slips = defs.map((d, i) => d.role === 'fast' && list[i]!.act === 'walk');
  const widest = Math.max(0, ...radius);
  for (let i = 0; i < list.length; i++) {
    const a = list[i]!;
    const ra = radius[i]!;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j]!;
      const dx = b.x - a.x;
      if (dx * way > (ra + widest) * 0.9) break;
      const rb = radius[j]!;
      const min = (ra + rb) * (a.team === b.team ? 0.72 : 0.9);
      if (Math.abs(dx) >= min || a.act === 'dash' || b.act === 'dash') continue;
      const dy = (b.y - a.y) * 1.7;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const push = Math.min(2.4, (min - d) * 0.3) * (a.team !== b.team && (slips[i]! || slips[j]!) ? 0.3 : 1);
      // Direction stable même quand deux unités sont superposées
      const ux = d > 0.01 ? dx / d : 0.4 * way;
      const uy = d > 0.01 ? dy / d : 0.9;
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
