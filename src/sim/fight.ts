import type {
  DamageType, EffectKind, PlayerState, SimEvent, TargetKind, Team, Unit, WeaponFx,
} from './types';
import {
  ARMOR_K, BOUNTY, CATCHUP_XP, CORPSE_TICKS, CRIT_ARMOR_IGNORE, DAMAGE_TABLE, DAMAGE_VARIANCE, DEATH_XP, KILL_XP,
  LEVEL_XP, MAX_CORPSES, MAX_LEVEL, MIN_DAMAGE_RATIO, RICOCHET_BASE, RICOCHET_MAX, RICOCHET_SCALE, TEAM_XP_SHARE, TICK_RATE,
} from './constants';
import { type Ctx, defOf, eachNear, ownerOf, skillOf, skillsOf, touchable } from './ctx';
import { addEffect, effectP, hasEffect } from './effects';
import { hasFlag } from './mods';
import { chance, rand, randRange } from './rng';
import { refreshUnit, scaleOf, spawnUnit } from './state';
import { AGES } from './data/ages';

/** Un coup, quelle que soit son origine. */
export interface Blow {
  /** Joueur responsable, -1 = environnement. */
  owner: number;
  team: Team;
  /** Unité responsable (encore vivante), sinon null. */
  src: Unit | null;
  dmg: number;
  type: DamageType;
  pen: number;
  crit: number;
  critMult: number;
  /**
   * melee : esquive et parade possibles · projectile : esquive et ricochet possibles
   * area : zone, explosion, rayon ; rien ne l'évite
   */
  how: 'melee' | 'projectile' | 'area';
  fx: WeaponFx;
  dir: 1 | -1;
  knock: number;
  structMul: number;
  hunter: number;
  /** Effet appliqué si le coup porte. */
  effect?: { k: EffectKind; dur: number; p: number } | null;
}

const effOf = (mul: number): -1 | 0 | 1 => (mul >= 1.12 ? 1 : mul <= 0.76 ? -1 : 0);

/** Dégâts après blindage. */
export function mitigate(raw: number, armor: number): number {
  return Math.max(raw * MIN_DAMAGE_RATIO, (raw * ARMOR_K) / (ARMOR_K + Math.max(0, armor)));
}

/** Probabilité qu'un tir ricoche sur ce blindage. Un tir assez pénétrant ne ricoche jamais. */
export function ricochetChance(armor: number, pen: number, bonus: number): number {
  if (armor <= pen) return 0;
  return Math.min(RICOCHET_MAX, RICOCHET_BASE + (RICOCHET_SCALE * (armor - pen)) / armor + bonus);
}

/** Porte un coup à une unité. Renvoie les PV réellement retirés (0 si esquivé, paré ou ricoché). */
export function strikeUnit(c: Ctx, t: Unit, b: Blow): number {
  const s = c.s;
  if (!touchable(t)) return 0;
  const td = defOf(t);
  const tp = ownerOf(c, t);
  const bp = b.owner >= 0 ? s.players[b.owner]! : null;
  const h = 34 * td.look.scale + t.z;

  // Esquive
  if (b.how !== 'area' && !hasEffect(t, 'stun') && !hasEffect(t, 'root')) {
    if (chance(s, Math.min(0.75, t.stats.dodge + effectP(t, 'evade')))) {
      c.ev.push({ k: 'dodge', dst: t.id, x: t.x, y: t.y });
      return 0;
    }
  }
  // Parade et contre-attaque
  if (b.how === 'melee' && t.stats.parry > 0 && t.act !== 'stun' && t.act !== 'dash' && chance(s, t.stats.parry)) {
    c.ev.push({ k: 'parry', dst: t.id, src: b.src?.id ?? -1, x: t.x, y: t.y });
    tp.stats.parries++;
    const counter = skillOf(t, 'parry')?.counter ?? 0.6;
    if (b.src && counter > 0 && b.src.hp > 0) {
      const w = td.weapon.kind === 'melee' ? td.weapon : td.melee ?? td.weapon;
      strikeUnit(c, b.src, {
        owner: t.owner, team: t.team, src: t, dmg: w.dmg * t.stats.dmg * counter, type: w.type, pen: w.pen * t.stats.pen,
        crit: 0, critMult: 1, how: 'area', fx: w.fx, dir: (-b.dir) as 1 | -1, knock: 60, structMul: 1, hunter: 1,
      });
    }
    return 0;
  }

  const crit = chance(s, b.crit);
  let armor = t.stats.armor + effectP(t, 'guard') - effectP(t, 'sunder');
  if (crit) armor *= 1 - CRIT_ARMOR_IGNORE;

  // Ricochet : le tir est perdu
  if (b.how === 'projectile' && !crit && chance(s, ricochetChance(armor, b.pen, t.stats.ricochet))) {
    c.ev.push({ k: 'ricochet', x: t.x, y: t.y, z: h, dst: t.id, dstKind: 1, dir: b.dir, fx: b.fx });
    tp.stats.ricochets++;
    t.calm = 0;
    return 0;
  }

  const mul = DAMAGE_TABLE[b.type][td.armorType];
  let dmg = b.dmg * mul * randRange(s, 1 - DAMAGE_VARIANCE, 1 + DAMAGE_VARIANCE);
  if (crit) dmg *= b.critMult;
  if (td.tags.includes('large')) dmg *= b.hunter;
  if (b.src) {
    dmg *= 1 - Math.min(0.7, effectP(b.src, 'weak'));
    dmg *= 1 + effectP(b.src, 'might');
  }
  dmg *= 1 + effectP(t, 'mark');
  dmg = mitigate(dmg, armor - b.pen);
  if (b.how === 'projectile') {
    const shell = skillOf(t, 'shell');
    if (shell) dmg *= 1 - shell.reduce;
  }
  // Blindage réactif (machines) : le premier coup après 6 s de calme est presque annulé.
  if (hasFlag(tp, 'reactiveArmor') && t.calm > 6 * TICK_RATE) dmg *= 0.3;

  // Bouclier d'énergie d'abord
  let left = dmg;
  if (t.shield > 0) {
    const absorbed = Math.min(t.shield, left);
    t.shield -= absorbed;
    left -= absorbed;
  }
  const before = t.hp;
  t.hp -= left;
  t.calm = 0;
  if (b.src) b.src.calm = 0;
  const dealt = Math.min(before, left) + (dmg - left);

  if (bp) {
    bp.stats.dmgUnits += dealt;
    if (crit) bp.stats.crits++;
  }
  // Recul
  if (b.knock > 0) {
    const mass = (td.radius / 22) * (td.radius / 22);
    const push = (b.knock * (crit ? 1.4 : 1)) / mass;
    t.vx += b.dir * push * 0.09;
    if (push > 110) t.vz = Math.max(t.vz, Math.min(7, push * 0.022));
  }

  const lethal = t.hp <= 0;
  c.ev.push({
    k: 'hit', x: t.x - b.dir * td.radius * 0.5, y: t.y, z: h, src: b.src?.id ?? -1, dst: t.id, dstKind: 1,
    dmg: dealt, type: b.type, fx: b.fx, crit, lethal, dir: b.dir, eff: effOf(mul),
  });

  // Conséquences pour l'attaquant
  if (b.src && b.src.hp > 0) {
    const a = b.src;
    gainUnitXp(c, a, (dealt / t.maxHp) * td.cost);
    if (a.stats.lifesteal > 0 && b.how !== 'area') a.hp = Math.min(a.maxHp, a.hp + dealt * a.stats.lifesteal);
    if (!lethal) onHitEffects(c, a, t, dealt, b.how);
  }
  if (!lethal && b.effect) addEffect(c, t, b.effect.k, b.effect.dur, b.effect.p, b.owner, b.src?.id ?? -1);
  // Épines
  if (b.how === 'melee' && b.src && b.src.hp > 0) {
    const th = skillOf(t, 'thorns');
    if (th) rawDamage(c, b.src, dealt * th.ratio, t.owner, t.team, 'pierce', 'spear', (-b.dir) as 1 | -1);
  }
  if (lethal) die(c, t, b, crit, Math.min(3, -t.hp / t.maxHp + (crit ? 0.6 : 0) + (b.knock > 150 ? 0.7 : 0)));
  return dealt;
}

function onHitEffects(c: Ctx, a: Unit, t: Unit, dealt: number, how: Blow['how']): void {
  if (how === 'area') return;
  for (const k of skillsOf(a)) {
    if (k.id === 'venom') addEffect(c, t, 'poison', k.dur, dealt * k.dps, a.owner);
    else if (k.id === 'ignite') addEffect(c, t, 'burn', k.dur, dealt * k.dps, a.owner);
    else if (k.id === 'bleed') addEffect(c, t, 'bleed', k.dur, dealt * k.dps, a.owner);
    else if (k.id === 'sunder') addEffect(c, t, 'sunder', k.dur, k.armor * AGES[defOf(a).age]!.armor, a.owner);
  }
  const p = ownerOf(c, a);
  if (hasFlag(p, 'venomAll')) addEffect(c, t, 'poison', 3, dealt * 0.12, a.owner);
  if (hasFlag(p, 'sunderAll')) addEffect(c, t, 'sunder', 4, AGES[p.age]!.armor * 0.3, a.owner);
}

/** Dégâts bruts (poison, épines, feu) : ni esquive, ni blindage, ni ricochet. */
export function rawDamage(
  c: Ctx, t: Unit, dmg: number, owner: number, team: Team, type: DamageType, fx: WeaponFx, dir: 1 | -1, silent = false,
): void {
  if (t.hp <= 0 || dmg <= 0 || !touchable(t)) return;
  const taken = dmg * (1 + effectP(t, 'mark'));
  t.hp -= taken;
  if (owner >= 0) c.s.players[owner]!.stats.dmgUnits += Math.min(taken, taken + t.hp);
  const lethal = t.hp <= 0;
  if (!silent || lethal) {
    c.ev.push({
      k: 'hit', x: t.x, y: t.y, z: 34 + t.z, src: -1, dst: t.id, dstKind: 1, dmg: taken, type, fx,
      crit: false, lethal, dir, eff: 0,
    });
  }
  if (lethal) {
    die(c, t, {
      owner, team, src: null, dmg, type, pen: 0, crit: 0, critMult: 1, how: 'area', fx, dir, knock: 0, structMul: 1, hunter: 1,
    }, false, 0);
  }
}

/** Dégâts de zone sur toutes les unités ennemies, dégressifs jusqu'à 50 % au bord. */
export function splashUnits(c: Ctx, x: number, y: number, r: number, b: Blow, except = -1): number {
  let n = 0;
  eachNear(c, x, y, r, (u, d) => {
    if (u.team === b.team || u.id === except || !touchable(u)) return;
    const k = 1 - 0.5 * Math.min(1, d / Math.max(1, r + defOf(u).radius));
    const dir: 1 | -1 = u.x > x ? 1 : u.x < x ? -1 : b.dir;
    strikeUnit(c, u, { ...b, dmg: b.dmg * k, dir, how: 'area' });
    n++;
  });
  return n;
}

/** Coup sur un mur (2) ou une base (3). */
export function strikeStruct(c: Ctx, p: PlayerState, kind: 2 | 3, b: Blow): number {
  const s = c.s;
  if (!p.alive) return 0;
  const base = p.base;
  const crit = chance(s, b.crit);
  const mul = DAMAGE_TABLE[b.type].structure * b.structMul;
  let dmg = b.dmg * mul * randRange(s, 1 - DAMAGE_VARIANCE, 1 + DAMAGE_VARIANCE) * (crit ? b.critMult : 1);
  if (b.src) dmg *= (1 + effectP(b.src, 'might')) * (1 - Math.min(0.7, effectP(b.src, 'weak')));
  if (s.suddenDeath >= 0) dmg *= suddenDeathMul(s.tick - s.suddenDeath);
  const dir = p.team === 0 ? 1 : -1;
  const x = kind === 2 ? base.gate + dir * 78 : base.gate;
  const y = b.src ? b.src.y : 65;
  const z = b.how === 'area' ? 60 : 30 + rand(s) * 70;
  if (kind === 2) {
    if (base.wall.hp <= 0) return 0;
    base.wall.hp -= dmg;
    if (b.how === 'melee' && b.src && b.src.hp > 0 && hasFlag(p, 'wallThorns')) {
      rawDamage(c, b.src, dmg * 0.25, p.id, p.team, 'pierce', 'spear', (-b.dir) as 1 | -1);
    }
    if (base.wall.hp <= 0) {
      base.wall.hp = 0;
      base.wall.level = 0;
      base.wall.maxHp = 0;
      c.ev.push({ k: 'wallDown', player: p.id, x });
    }
  } else {
    let left = dmg;
    if (base.shield > 0) {
      const a = Math.min(base.shield, left);
      base.shield -= a;
      left -= a;
    }
    base.hp -= left;
    base.calm = 0;
  }
  const bp = b.owner >= 0 ? s.players[b.owner]! : null;
  if (bp) {
    bp.stats.dmgStructs += dmg;
    // Frapper la base rapporte de l'XP : assiéger fait progresser.
    if (kind === 3) grantXp(c, bp, (dmg / base.maxHp) * AGES[p.age]!.costMul * 900);
  }
  if (b.src) {
    b.src.calm = 0;
    gainUnitXp(c, b.src, (dmg / Math.max(1, base.maxHp)) * AGES[p.age]!.costMul * 600);
  }
  c.ev.push({
    k: 'hit', x, y, z, src: b.src?.id ?? -1, dst: p.id, dstKind: kind as TargetKind, dmg, type: b.type, fx: b.fx, crit,
    lethal: kind === 3 && base.hp <= 0, dir: b.dir, eff: effOf(mul),
  });
  if (kind === 3 && base.hp <= 0) baseDown(c, p, b.owner);
  return dmg;
}

/** En mort subite, les structures encaissent de plus en plus mal. */
export const suddenDeathMul = (ticks: number): number => 1.5 + Math.max(0, ticks) / (30 * TICK_RATE);

export function baseDown(c: Ctx, p: PlayerState, by: number): void {
  if (!p.alive) return;
  p.alive = false;
  p.base.hp = 0;
  p.base.shield = 0;
  p.base.wall = { level: 0, hp: 0, maxHp: 0 };
  p.queue = [];
  p.research = null;
  p.evolving = null;
  c.ev.push({ k: 'baseDown', player: p.id, x: p.base.x, by });
  // Prime de siège, partagée entre les vainqueurs vivants.
  const foes = c.s.players.filter((q) => q.team !== p.team && q.alive);
  const bonus = Math.round((260 * AGES[p.age]!.costMul) / Math.max(1, foes.length));
  for (const q of foes) {
    q.gold += bonus;
    q.stats.goldEarned += bonus;
    grantXp(c, q, bonus);
  }
}

/* ───────────────────────── Mort ───────────────────────── */

export function die(c: Ctx, t: Unit, b: Blow, crit: boolean, power: number): void {
  const s = c.s;
  const td = defOf(t);
  const tp = ownerOf(c, t);

  // Sauvetages in extremis, une fois par unité
  if (!t.stood) {
    const last = skillOf(t, 'laststand');
    if (last) {
      t.stood = true;
      t.hp = Math.max(1, t.maxHp * last.hp);
      addEffect(c, t, 'invuln', 1.2, 1, t.owner);
      c.ev.push({ k: 'save', unit: t.id, why: 'laststand' });
      return;
    }
    if (hasFlag(tp, 'lastSquare') && td.role !== 'summon' && chance(s, 0.25)) {
      t.stood = true;
      t.hp = 1;
      addEffect(c, t, 'invuln', 1.5, 1, t.owner);
      c.ev.push({ k: 'save', unit: t.id, why: 'lastSquare' });
      return;
    }
    if (hasFlag(tp, 'tailDrop') && td.role !== 'summon' && td.role !== 'giant' && chance(s, 0.2)) {
      t.stood = true;
      t.hp = Math.max(1, t.maxHp * 0.3);
      addEffect(c, t, 'evade', 2, 0.6, t.owner);
      c.ev.push({ k: 'save', unit: t.id, why: 'tailDrop' });
      return;
    }
  }

  t.hp = 0;
  const killer = b.owner >= 0 ? s.players[b.owner]! : null;
  const value = td.role === 'champion' ? td.cost * AGES[tp.age]!.costMul : td.cost;

  c.ev.push({
    k: 'death', unit: t.id, def: t.def, owner: t.owner, team: t.team, x: t.x, y: t.y, z: t.z, level: t.level,
    type: b.type, fx: b.fx, dir: b.dir, face: t.face, power: Math.max(0, power), crit, killer: b.owner,
  });
  tp.stats.losses++;

  if (killer && killer.team !== t.team) {
    killer.stats.kills++;
    if (value > 0) {
      const gold = value * BOUNTY * killer.mods.bounty * (1 + 0.08 * (t.level - 1));
      killer.gold += gold;
      killer.stats.goldEarned += gold;
      c.ev.push({ k: 'gold', player: killer.id, amount: Math.round(gold), x: t.x, y: t.y, why: 'kill' });
      grantTeamXp(c, killer, value * KILL_XP);
    }
    if (hasFlag(killer, 'harvest')) for (let i = 0; i < 3; i++) killer.powers[i]! > 0 && (killer.powers[i] = Math.max(0, killer.powers[i]! - 8));
    if (hasFlag(killer, 'plagueKill')) {
      s.zones.push({
        id: s.nextId++, owner: killer.id, team: killer.team, kind: 'poison', x: t.x, y: t.y, r: 70, t: 3 * TICK_RATE, dur: 3 * TICK_RATE,
        p: td.hp * 0.05,
      });
    }
    if (b.src && b.src.hp > 0) {
      const a = b.src;
      a.kills++;
      gainUnitXp(c, a, td.cost * 0.35);
      if (hasFlag(killer, 'killHeal')) a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.12);
      const fr = skillOf(a, 'frenzy');
      if (fr) addEffect(c, a, 'haste', fr.dur, fr.haste, a.owner);
      const best = killer.stats.bestUnit;
      if (a.kills > best.kills) killer.stats.bestUnit = { def: a.def, kills: a.kills, level: a.level };
    }
  }
  if (value > 0) grantXp(c, tp, value * DEATH_XP);

  if (tp.champion.unit === t.id) {
    tp.champion = {
      status: 'dead', t: Math.round((38 + 9 * tp.age) * TICK_RATE * tp.mods.championRespawn), level: t.level, xp: t.xp, unit: -1,
    };
  }
  if (hasFlag(tp, 'recycle') && td.cost > 0) {
    const back = td.cost * 0.2;
    tp.gold += back;
    c.ev.push({ k: 'gold', player: tp.id, amount: Math.round(back), x: t.x, y: t.y, why: 'recycle' });
  }

  // Explosion de mort
  const blast = skillOf(t, 'deathblast');
  const volatile = s.config.mutators.includes('volatile');
  if (blast || volatile) {
    const over = hasFlag(tp, 'coreOverload') ? 1.6 : 1;
    const r = (blast?.radius ?? 80) * over * (0.75 + 0.25 * td.look.scale);
    const dmg = t.maxHp * ((blast?.dmg ?? 0) + (volatile ? 0.22 : 0)) * over;
    c.ev.push({ k: 'blast', x: t.x, y: t.y, r, fx: 'grenade', type: blast?.type ?? 'explosive', team: t.team });
    splashUnits(c, t.x, t.y, r, {
      owner: t.owner, team: t.team, src: null, dmg, type: blast?.type ?? 'explosive', pen: td.weapon.pen, crit: 0, critMult: 1,
      how: 'area', fx: 'grenade', dir: t.face, knock: 160, structMul: 1, hunter: 1,
    });
  }

  // Réanimation
  const re = skillOf(t, 'reanimate');
  const maxRise = hasFlag(tp, 'eternalLegion') ? 2 : 1;
  if (re && t.risen < maxRise && td.role !== 'giant' && td.role !== 'champion' && tp.alive) {
    if (chance(s, re.chance + tp.mods.reanimate)) {
      s.scheduled.push({
        at: s.tick + 26, k: 'rise', owner: t.owner, team: t.team, x: t.x, y: t.y, r: 0,
        p: hasFlag(tp, 'boneArmor') ? 0.6 : re.hp, age: tp.age, a: t.risen + 1 + (hasFlag(tp, 'eternalLegion') ? t.level * 10 : 10), b: t.def,
      });
      return; // pas de cadavre à relever deux fois
    }
  }
  if (!td.tags.includes('mech') && td.role !== 'giant') {
    s.corpses.push({ id: s.nextId++, def: t.def, owner: t.owner, team: t.team, x: t.x, y: t.y, t: CORPSE_TICKS, level: t.level });
    if (s.corpses.length > MAX_CORPSES) s.corpses.shift();
  }
}

/* ───────────────────────── Expérience ───────────────────────── */

export function grantXp(c: Ctx, p: PlayerState, amount: number): void {
  if (!p.alive || amount <= 0) return;
  let lead = 0;
  for (const q of c.s.players) if (q.team !== p.team && q.alive) lead = Math.max(lead, q.age - p.age);
  p.xp += amount * p.mods.xpGain * (1 + CATCHUP_XP * lead);
}

function grantTeamXp(c: Ctx, p: PlayerState, amount: number): void {
  const mates = c.s.players.filter((q) => q.team === p.team && q.alive && q.id !== p.id);
  if (mates.length === 0) {
    grantXp(c, p, amount);
    return;
  }
  grantXp(c, p, amount * (1 - TEAM_XP_SHARE));
  for (const m of mates) grantXp(c, m, (amount * TEAM_XP_SHARE) / mates.length);
}

/** XP d'unité, exprimée en valeur de cible ; les seuils sont relatifs à son propre coût. */
export function gainUnitXp(c: Ctx, u: Unit, value: number): void {
  if (u.level >= MAX_LEVEL || value <= 0) return;
  const def = defOf(u);
  if (def.role === 'summon') return;
  const p = ownerOf(c, u);
  const own = def.role === 'champion' ? def.cost * scaleOf(def, p.age).hp : def.cost;
  u.xp += (value * p.mods.unitXp) / Math.max(20, own);
  while (u.level < MAX_LEVEL && u.xp >= LEVEL_XP[u.level - 1]!) {
    u.level++;
    refreshUnit(c.s, u);
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.3);
    c.ev.push({ k: 'level', unit: u.id, level: u.level, x: u.x, y: u.y });
  }
}

/** Petit utilitaire pour créer des événements typés depuis d'autres modules. */
export const emit = (c: Ctx, e: SimEvent): void => void c.ev.push(e);
export { spawnUnit };
