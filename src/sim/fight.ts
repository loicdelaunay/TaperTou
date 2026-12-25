import type {
  DamageType, EffectKind, HitCause, PlayerState, SimEvent, SimState, Team, Unit, UnitDef, WeaponFx,
} from './types';
import {
  ARMOR_K, BOUNTY, CATCHUP_XP, CORPSE_TICKS, CRIT_ARMOR_IGNORE, DAMAGE_TABLE, DAMAGE_VARIANCE, DEATH_XP, KILL_XP,
  LEVEL_XP, MAX_CORPSES, MAX_LEVEL, MIN_DAMAGE_RATIO, PACE, RALLY_AT, RALLY_DMG, RALLY_GOLD, RALLY_RADIUS, RICOCHET_K, RICOCHET_MAX,
  TEAM_XP_SHARE, TICK_RATE, WEAR_END, WEAR_START,
} from './constants';
import { type Ctx, ageOf, defOf, eachNear, healing, ownerOf, skillOf, skillsOf, touchable } from './ctx';
import { addEffect, effectP, hasEffect } from './effects';
import { barrierX, dirOf } from './layout';
import { hasFlag } from './mods';
import { windfall } from './modes/rules';
import { basePrice } from './queries';
import { chance, rand, randRange } from './rng';
import { refreshUnit } from './state';
import { AGES } from './data/ages';

/** Un coup, quelle que soit son origine. */
export interface Blow {
  /** Joueur responsable, -1 = environnement. */
  owner: number;
  team: Team;
  /** Unité responsable, sinon null. */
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
  by?: HitCause;
}

/** Renvoyé par strikeUnit quand le tir ricoche : il est perdu, sans explosion ni cible suivante. */
export const RICOCHET = -1;

const effOf = (mul: number): -1 | 0 | 1 => (mul >= 1.12 ? 1 : mul <= 0.76 ? -1 : 0);

/** Dégâts après blindage. */
export function mitigate(raw: number, armor: number): number {
  return Math.max(raw * MIN_DAMAGE_RATIO, (raw * ARMOR_K) / (ARMOR_K + Math.max(0, armor)));
}

/** Probabilité qu'un tir ricoche : plus il reste de blindage à percer, plus elle monte. Un tir assez pénétrant ne ricoche jamais. */
export function ricochetChance(armor: number, pen: number, bonus: number): number {
  const left = armor - pen;
  return left <= 0 ? 0 : Math.min(RICOCHET_MAX, left / (left + RICOCHET_K) + bonus);
}

/** Porte un coup à une unité. Renvoie les PV et le bouclier retirés (0 si esquivé ou paré, RICOCHET si le tir est perdu). */
export function strikeUnit(c: Ctx, t: Unit, b: Blow): number {
  const s = c.s;
  if (!touchable(t)) return 0;
  const td = defOf(t);
  const tp = ownerOf(c, t);
  const h = 34 * td.look.scale + t.z;

  // Esquive
  if (b.how !== 'area' && !hasEffect(t, 'stun') && !hasEffect(t, 'root')) {
    if (chance(s, Math.min(0.75, t.stats.dodge + effectP(t, 'evade')))) {
      c.ev.push({ k: 'dodge', dst: t.id, x: t.x, y: t.y });
      return 0;
    }
  }
  // Parade et contre-attaque
  if (b.how === 'melee' && t.act !== 'stun' && t.act !== 'dash' && chance(s, t.stats.parry)) {
    c.ev.push({ k: 'parry', dst: t.id, src: b.src?.id ?? -1, x: t.x, y: t.y });
    tp.stats.parries++;
    if (b.src) counter(c, t, td, b.src, (-b.dir) as 1 | -1);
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
    if (b.src) b.src.calm = 0;
    return RICOCHET;
  }

  const mul = DAMAGE_TABLE[b.type][td.armorType];
  let dmg = b.dmg * mul * randRange(s, 1 - DAMAGE_VARIANCE, 1 + DAMAGE_VARIANCE);
  if (crit) dmg *= b.critMult;
  if (td.tags.includes('large')) dmg *= b.hunter;
  if (b.src) dmg *= vigor(b.src);
  dmg *= 1 + effectP(t, 'mark');
  dmg = mitigate(dmg, armor - b.pen);
  if (b.how === 'projectile') dmg *= 1 - (skillOf(t, 'shell')?.reduce ?? 0);
  // Blindage réactif (machines) : tout ce qui n'est ni une lame ni une balle est amorti.
  if (b.how === 'area' && hasFlag(tp, 'reactiveArmor')) dmg *= 0.7;

  // Bouclier d'énergie d'abord
  const absorbed = Math.min(t.shield, dmg);
  const dealt = absorbed + Math.min(t.hp, dmg - absorbed);
  t.shield -= absorbed;
  t.hp -= dmg - absorbed;
  t.calm = 0;
  if (b.src) b.src.calm = 0;

  if (b.owner >= 0) {
    const { stats } = s.players[b.owner]!;
    stats.dmgUnits += dealt;
    if (crit) stats.crits++;
  }
  shove(t, td, b.dir, b.knock * (crit ? 1.4 : 1));

  const lethal = t.hp <= 0;
  const hit: Extract<SimEvent, { k: 'hit' }> = {
    k: 'hit', x: t.x - b.dir * td.radius * 0.5, y: t.y, z: h, src: b.src?.id ?? -1, dst: t.id, dstKind: 1,
    dmg: dealt, type: b.type, fx: b.fx, crit, lethal, dir: b.dir, eff: effOf(mul), ...(b.by ? { by: b.by } : {}),
  };
  c.ev.push(hit);

  // Conséquences pour l'attaquant
  if (b.src && b.src.hp > 0) {
    const a = b.src;
    gainUnitXp(c, a, (dealt / t.maxHp) * worthOf(c, t));
    a.hp = Math.min(a.maxHp, a.hp + dealt * a.stats.lifesteal);
    if (!lethal) onHitEffects(c, a, t, dealt);
  }
  if (!lethal && b.effect) addEffect(c, t, b.effect.k, b.effect.dur, b.effect.p, b.owner, b.src?.id ?? -1);
  // Épines
  if (b.how === 'melee' && b.src) {
    const th = skillOf(t, 'thorns');
    if (th) rawDamage(c, b.src, dealt * th.ratio, t.owner, t.team, 'pierce', 'spear', (-b.dir) as 1 | -1);
  }
  if (lethal) {
    die(c, t, b, crit, Math.min(3, -t.hp / t.maxHp + (crit ? 0.6 : 0) + (b.knock > 150 ? 0.7 : 0)));
    hit.lethal = t.hp <= 0; // sauvée in extremis : le coup n'était pas mortel
  }
  return dealt;
}

/** Bonus et malus temporaires de l'attaquant. */
const vigor = (a: Unit): number => (1 + effectP(a, 'might')) * (1 - Math.min(0.7, effectP(a, 'weak')));

/** Riposte d'une parade : rien ne l'évite, elle ne peut donc pas rebondir à l'infini. */
function counter(c: Ctx, t: Unit, td: UnitDef, foe: Unit, dir: 1 | -1): void {
  const ratio = skillOf(t, 'parry')?.counter ?? 0.6;
  if (ratio <= 0) return;
  const w = td.melee ?? td.weapon;
  strikeUnit(c, foe, {
    owner: t.owner, team: t.team, src: t, dmg: w.dmg * t.stats.dmg * (td.melee ? t.stats.meleeDmg : 1) * ratio, type: w.type, pen: w.pen * t.stats.pen,
    crit: 0, critMult: 1, how: 'area', fx: w.fx, dir, knock: 60, structMul: 1, hunter: 1,
  });
}

/**
 * Recul : les petits volent, les gros bougent à peine. Dans un même sens, la plus forte poussée l'emporte : dix coups
 * de poing n'envoient pas à l'autre bout du terrain. Une unité déjà en l'air n'est pas relancée : on ne jongle pas.
 */
function shove(t: Unit, td: UnitDef, dir: 1 | -1, knock: number): void {
  if (knock <= 0) return;
  const push = knock / ((td.radius / 22) * (td.radius / 22));
  const v = push * 0.09;
  t.vx = t.vx * dir > 0 ? dir * Math.max(v, t.vx * dir) : t.vx + dir * v;
  if (push > 110 && t.z <= 0) t.vz = Math.max(t.vz, Math.min(7, push * 0.022));
}

/** Venin, feu, saignement, corrosion : tout coup porté par une unité les applique, quelle que soit son arme. */
function onHitEffects(c: Ctx, a: Unit, t: Unit, dealt: number): void {
  for (const k of skillsOf(a)) {
    if (k.id === 'venom') addEffect(c, t, 'poison', k.dur, dealt * k.dps, a.owner);
    else if (k.id === 'ignite') addEffect(c, t, 'burn', k.dur, dealt * k.dps, a.owner);
    else if (k.id === 'bleed') addEffect(c, t, 'bleed', k.dur, dealt * k.dps, a.owner);
    else if (k.id === 'sunder') addEffect(c, t, 'sunder', k.dur, k.armor * ageOf(c, a).armor, a.owner);
  }
  const p = ownerOf(c, a);
  if (hasFlag(p, 'venomAll')) addEffect(c, t, 'poison', 3, dealt * 0.12, a.owner);
  if (hasFlag(p, 'sunderAll')) addEffect(c, t, 'sunder', 4, AGES[p.age]!.armor * 0.3, a.owner);
}

/** Dégâts bruts (poison, épines, feu) : ni esquive, ni blindage, ni bouclier, ni ricochet. */
export function rawDamage(
  c: Ctx, t: Unit, dmg: number, owner: number, team: Team, type: DamageType, fx: WeaponFx, dir: 1 | -1,
): void {
  if (dmg <= 0 || !touchable(t)) return;
  const taken = Math.min(t.hp, dmg * (1 + effectP(t, 'mark')));
  t.hp -= taken;
  if (owner >= 0) c.s.players[owner]!.stats.dmgUnits += taken;
  const lethal = t.hp <= 0;
  const hit: Extract<SimEvent, { k: 'hit' }> = {
    k: 'hit', x: t.x, y: t.y, z: 34 + t.z, src: -1, dst: t.id, dstKind: 1, dmg: taken, type, fx, crit: false, lethal, dir, eff: 0, by: 'effect',
  };
  c.ev.push(hit);
  if (!lethal) return;
  die(c, t, {
    owner, team, src: null, dmg, type, pen: 0, crit: 0, critMult: 1, how: 'area', fx, dir, knock: 0, structMul: 1, hunter: 1,
  }, false, 0);
  hit.lethal = t.hp <= 0;
}

/**
 * Dégâts de zone sur toutes les unités ennemies, dégressifs jusqu'à 50 % au bord. La poussée part du centre ;
 * `push` l'impose, pour qu'un coup d'arme ne projette personne vers celui qui frappe.
 */
export function splashUnits(c: Ctx, x: number, y: number, r: number, b: Blow, except = -1, push?: 1 | -1): number {
  let n = 0;
  eachNear(c, x, y, r, (u, d) => {
    if (u.team === b.team || u.id === except || !touchable(u)) return;
    const k = 1 - 0.5 * Math.min(1, d / Math.max(1, r + defOf(u).radius));
    const dir = push ?? (u.x > x ? 1 : u.x < x ? -1 : b.dir);
    strikeUnit(c, u, { ...b, dmg: b.dmg * k, dir, how: 'area' });
    n++;
  });
  return n;
}

/** Coup sur un mur (2) ou une base (3). Renvoie les PV retirés. */
export function strikeStruct(c: Ctx, p: PlayerState, kind: 2 | 3, b: Blow): number {
  const s = c.s;
  const { base } = p;
  // Un portail ne se casse pas et ne rapporte pas d'XP ; une partie gagnée ne se perd plus.
  if (!p.alive || base.portal || s.winner !== null || (kind === 2 && base.wall.hp <= 0)) return 0;
  const crit = chance(s, b.crit);
  const mul = DAMAGE_TABLE[b.type].structure * b.structMul;
  let dmg = b.dmg * mul * randRange(s, 1 - DAMAGE_VARIANCE, 1 + DAMAGE_VARIANCE) * (crit ? b.critMult : 1);
  if (b.src) dmg *= vigor(b.src);
  dmg *= wearOf(s);

  const x = kind === 2 ? barrierX(p) : base.gate;
  let dealt = 0;
  if (kind === 2) {
    dealt = Math.min(base.wall.hp, dmg);
    base.wall.hp -= dealt;
  } else {
    const absorbed = Math.min(base.shield, dmg);
    const taken = Math.min(base.hp, dmg - absorbed);
    dealt = absorbed + taken;
    base.shield -= absorbed;
    base.hp -= taken;
    base.calm = 0;
  }
  if (kind === 3) rally(c, p);
  c.ev.push({
    k: 'hit', x, y: b.src ? b.src.y : 65, z: b.how === 'area' ? 60 : 30 + rand(s) * 70, src: b.src?.id ?? -1, dst: p.id, dstKind: kind,
    dmg: dealt, type: b.type, fx: b.fx, crit, lethal: kind === 3 && base.hp <= 0, dir: b.dir, eff: effOf(mul), ...(b.by ? { by: b.by } : {}),
  });

  const share = (dealt / base.maxHp) * AGES[p.age]!.costMul;
  if (b.owner >= 0) {
    const bp = s.players[b.owner]!;
    bp.stats.dmgStructs += dealt;
    // Frapper la base rapporte de l'XP : assiéger fait progresser.
    if (kind === 3) grantXp(c, bp, share * 900);
  }
  if (b.src) {
    b.src.calm = 0;
    gainUnitXp(c, b.src, share * 600);
  }
  if (kind === 2) {
    if (b.how === 'melee' && b.src && hasFlag(p, 'wallThorns')) {
      rawDamage(c, b.src, dealt * 0.4, p.id, p.team, 'pierce', 'spear', (-b.dir) as 1 | -1);
    }
    if (base.wall.hp <= 0) {
      base.wall = { level: 0, hp: 0, maxHp: 0 };
      c.ev.push({ k: 'wallDown', player: p.id, x });
    }
  } else if (base.hp <= 0) baseDown(c, p, b.owner);
  return dealt;
}

/**
 * Sursaut : à 60 % puis à 30 % de ses PV, la base repousse les assaillants, recharge les pouvoirs et trouve un peu d'or au
 * fond des coffres. Une fois par seuil : un siège se gagne en trois assauts.
 */
function rally(c: Ctx, p: PlayerState): void {
  const { base } = p;
  const at = RALLY_AT[base.rallies ?? 0];
  if (at === undefined || base.hp <= 0 || base.hp > base.maxHp * at) return;
  base.rallies = (base.rallies ?? 0) + 1;
  const a = AGES[p.age]!;
  c.ev.push({ k: 'rally', player: p.id, x: base.gate, r: RALLY_RADIUS });
  c.ev.push({ k: 'blast', x: base.gate, y: 65, r: RALLY_RADIUS, fx: 'stomp', type: 'blunt', team: p.team });
  eachNear(c, base.gate, 65, RALLY_RADIUS, (u) => {
    if (u.team === p.team || !touchable(u)) return;
    strikeUnit(c, u, {
      owner: p.id, team: p.team, src: null, dmg: RALLY_DMG * a.dmgMul, type: 'blunt', pen: a.armor, crit: 0, critMult: 1, how: 'area', fx: 'stomp',
      dir: dirOf(p.team), knock: 320, structMul: 1, hunter: 1, by: 'power',
    });
    if (touchable(u)) addEffect(c, u, 'stun', 1, 1, p.id);
  });
  p.powers = [0, 0, 0];
  const gold = RALLY_GOLD * 50 * a.costMul;
  p.gold += gold;
  p.stats.goldEarned += gold;
}

/** Usure des structures : neuves au coup d'envoi, fragiles à la mort subite, puis de pire en pire. */
export function wearOf(s: SimState): number {
  if (s.config.mode !== 'skirmish') return 1;
  if (s.suddenDeath >= 0) return WEAR_END + (s.tick - s.suddenDeath) / (30 * TICK_RATE);
  const t = s.tick / (PACE[s.config.pace].suddenDeath * TICK_RATE);
  return WEAR_START + (WEAR_END - WEAR_START) * t * t;
}

export function baseDown(c: Ctx, p: PlayerState, by: number): void {
  if (!p.alive) return;
  p.alive = false;
  p.base.hp = 0;
  p.base.shield = 0;
  p.base.wall = { level: 0, hp: 0, maxHp: 0 };
  p.queue = [];
  p.research = null;
  p.evolving = null;
  if (p.champion.status === 'queued') p.champion.status = 'ready';
  c.ev.push({ k: 'baseDown', player: p.id, x: p.base.x, by });
  // Prime de siège, partagée entre les vainqueurs vivants.
  const foes = c.s.players.filter((q) => q.team !== p.team && q.alive);
  const bonus = Math.round((260 * AGES[p.age]!.costMul) / Math.max(1, foes.length));
  for (const q of foes) {
    q.gold += bonus * windfall(c.s);
    q.stats.goldEarned += bonus * windfall(c.s);
    grantXp(c, q, bonus);
  }
}

/* ───────────────────────── Mort ───────────────────────── */

/** Invocation ou renfort de passage : gratuit, donc sans prime, sans cadavre et sans seconde vie. */
const isGuest = (u: Unit): boolean => u.life > 0 || defOf(u).role === 'summon';

/** Ce que vaut une unité pour celui qui l'abat. Un relevé a déjà été payé la première fois. */
export const worthOf = (c: Ctx, u: Unit): number => (isGuest(u) || u.risen > 0 ? 0 : basePrice(defOf(u), ownerOf(c, u).age));

/** Sauvetages in extremis, une fois par unité. */
function saved(c: Ctx, t: Unit): boolean {
  if (t.stood) return false;
  const { role } = defOf(t);
  const p = ownerOf(c, t);
  const last = skillOf(t, 'laststand');
  const save = (why: 'laststand' | 'lastSquare' | 'tailDrop', hp: number): true => {
    t.stood = true;
    t.hp = Math.max(1, t.maxHp * hp);
    c.ev.push({ k: 'save', unit: t.id, why });
    return true;
  };
  if (last) {
    save('laststand', last.hp);
    addEffect(c, t, 'invuln', 1.2, 1, t.owner);
    return true;
  }
  if (hasFlag(p, 'lastSquare') && role !== 'summon' && chance(c.s, 0.5)) {
    save('lastSquare', 0.25);
    addEffect(c, t, 'invuln', 1.5, 1, t.owner);
    return true;
  }
  if (hasFlag(p, 'tailDrop') && role !== 'summon' && role !== 'giant' && chance(c.s, 0.2)) {
    save('tailDrop', 0.3);
    addEffect(c, t, 'evade', 2, 0.6, t.owner);
    return true;
  }
  return false;
}

export function die(c: Ctx, t: Unit, b: Blow, crit: boolean, power: number): void {
  if (saved(c, t)) return;
  const s = c.s;
  const td = defOf(t);
  const tp = ownerOf(c, t);
  const worth = worthOf(c, t);
  t.hp = 0;
  tp.stats.losses++;
  c.ev.push({
    k: 'death', unit: t.id, def: t.def, owner: t.owner, team: t.team, x: t.x, y: t.y, z: t.z, level: t.level,
    type: b.type, fx: b.fx, dir: b.dir, face: t.face, power: Math.max(0, power), crit, killer: b.owner,
  });

  if (b.owner >= 0 && b.team !== t.team) reward(c, s.players[b.owner]!, b.src, t, worth);
  const mourners = heirs(c, tp);
  for (const q of mourners) grantXp(c, q, (worth * DEATH_XP) / mourners.length);

  if (tp.champion.unit === t.id) {
    tp.champion = {
      status: 'dead', t: Math.round((38 + 9 * tp.age) * TICK_RATE * tp.mods.championRespawn), level: t.level, xp: t.xp, unit: -1,
    };
  }
  if (hasFlag(tp, 'recycle') && worth > 0) payOut(c, tp, worth * 0.2, t, 'recycle');

  // Explosion de mort
  const blast = skillOf(t, 'deathblast');
  const volatile = s.config.mutators.includes('volatile');
  if (blast || volatile) {
    const over = hasFlag(tp, 'coreOverload') ? 1.25 : 1;
    const r = (blast?.radius ?? 80) * over * (0.75 + (0.25 * td.radius) / 22);
    const dmg = t.maxHp * ((blast?.dmg ?? 0) + (volatile ? 0.22 : 0)) * over;
    const type = blast?.type ?? 'explosive';
    c.ev.push({ k: 'blast', x: t.x, y: t.y, r, fx: 'grenade', type, team: t.team });
    splashUnits(c, t.x, t.y, r, {
      owner: t.owner, team: t.team, src: null, dmg, type, pen: td.weapon.pen * t.stats.pen, crit: 0, critMult: 1,
      how: 'area', fx: 'grenade', dir: t.face, knock: 160, structMul: 1, hunter: 1, by: 'blast',
    });
  }

  if (isGuest(t) || td.role === 'giant') return;
  // Réanimation, sinon un cadavre à relever
  const re = skillOf(t, 'reanimate');
  const legion = hasFlag(tp, 'eternalLegion');
  if (re && td.role !== 'champion' && tp.alive && t.risen < (legion ? 2 : 1) && chance(s, re.chance + tp.mods.reanimate)) {
    s.scheduled.push({
      at: s.tick + 26, k: 'rise', owner: t.owner, team: t.team, x: t.x, y: t.y, r: 0,
      p: hasFlag(tp, 'boneArmor') ? Math.max(0.6, re.hp) : re.hp, age: tp.age, a: t.risen + 1 + (legion ? t.level : 1) * 10, b: t.def,
    });
  } else if (!td.tags.includes('mech')) {
    s.corpses.push({ id: s.nextId++, def: t.def, owner: t.owner, team: t.team, x: t.x, y: t.y, t: CORPSE_TICKS, level: t.level });
    if (s.corpses.length > MAX_CORPSES) s.corpses.shift();
  }
}

/** Qui touche ce que gagnent les troupes d'un joueur : lui ou, sa base tombée, ses alliés encore debout, à parts égales. */
const heirs = (c: Ctx, p: PlayerState): PlayerState[] => (p.alive ? [p] : c.s.players.filter((q) => q.team === p.team && q.alive));

/** Verse de l'or gagné sur le terrain. */
function payOut(c: Ctx, p: PlayerState, gold: number, t: Unit, why: 'kill' | 'recycle'): void {
  const to = heirs(c, p);
  for (const q of to) {
    const share = gold / to.length;
    q.gold += share;
    q.stats.goldEarned += share;
    c.ev.push({ k: 'gold', player: q.id, amount: Math.round(share), x: t.x, y: t.y, why });
  }
}

/** Prime, expérience et bonus d'élimination pour le joueur et, si elle est encore debout, pour son unité. */
function reward(c: Ctx, p: PlayerState, a: Unit | null, t: Unit, worth: number): void {
  const s = c.s;
  p.stats.kills++;
  if (worth > 0) {
    payOut(c, p, worth * BOUNTY * p.mods.bounty * (1 + 0.08 * (t.level - 1)), t, 'kill');
    grantTeamXp(c, p, worth * KILL_XP);
  }
  if (hasFlag(p, 'harvest')) for (let i = 0; i < 3; i++) p.powers[i] = Math.max(0, p.powers[i]! - 16);
  if (hasFlag(p, 'plagueKill')) {
    const dur = 3 * TICK_RATE;
    s.zones.push({ id: s.nextId++, owner: p.id, team: p.team, kind: 'poison', x: t.x, y: t.y, r: 70, t: dur, dur, p: defOf(t).hp * 0.05 });
  }
  if (!a || a.hp <= 0) return;
  a.kills++;
  gainUnitXp(c, a, worth * 0.35);
  if (hasFlag(p, 'killHeal')) a.hp = Math.min(a.maxHp, a.hp + healing(c, a, 0.12));
  const fr = skillOf(a, 'frenzy');
  if (fr) addEffect(c, a, 'haste', fr.dur, fr.haste, a.owner);
  if (a.kills > p.stats.bestUnit.kills) p.stats.bestUnit = { def: a.def, kills: a.kills, level: a.level };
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
  // Un éliminé lègue tout, un joueur seul garde tout.
  const given = !p.alive ? 1 : mates.length > 0 ? TEAM_XP_SHARE : 0;
  grantXp(c, p, amount * (1 - given));
  for (const m of mates) grantXp(c, m, (amount * given) / mates.length);
}

/** XP d'unité, exprimée en valeur de cible ; les seuils sont relatifs à son propre coût. */
export function gainUnitXp(c: Ctx, u: Unit, value: number): void {
  // Un boss sort déjà au niveau prévu : il ne se soigne pas en montant de niveau au milieu du combat.
  if (u.hp <= 0 || u.level >= MAX_LEVEL || value <= 0 || u.boss) return;
  const def = defOf(u);
  if (def.role === 'summon') return;
  const p = ownerOf(c, u);
  u.xp += (value * p.mods.unitXp) / Math.max(20, basePrice(def, p.age));
  while (u.level < MAX_LEVEL && u.xp >= LEVEL_XP[u.level - 1]!) {
    u.level++;
    refreshUnit(c.s, u);
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.3);
    c.ev.push({ k: 'level', unit: u.id, level: u.level, x: u.x, y: u.y });
  }
}
