import type { PlayerState, TechBranch, TechDef, TechFlag, TechMod, UnitRole } from '../types';
import { AGES } from '../data/ages';
import { techTree } from '../data/techs';
import { incomePerSec, mineIncome, popCap, techCost, techStatus } from '../queries';
import { foesOf, type Mind } from './mind';
import { armored, shareOf } from './scout';

/**
 * Valeur des technologies, en or équivalent sur l'horizon de l'IA. Lue dans leurs effets, pas dans leur nom :
 * changer un chiffre dans techs.ts suffit pour que l'IA change d'avis.
 */
const TROOPS: readonly UnitRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special', 'giant', 'champion'];

export interface Needs {
  /** Secondes sur lesquelles un investissement doit se rembourser. */
  horizon: number;
  /** Or dépensé en troupes par seconde, et part de chaque rôle. */
  army: number;
  share: Record<UnitRole, number>;
  /** Besoin de défense, 0 = tranquille, 1 = assiégé. */
  siege: number;
}

/**
 * Gain de puissance d'une troupe pour un bonus donné, en fraction de son prix : +10 % de dégâts valent 6 % de troupes en plus.
 * Mesuré dans des centaines de combats (clash, tools/balance/arena.ts, accepte des technologies pour chaque camp).
 */
function troopGain(m: Mind, mod: TechMod): number {
  const v = mod.value;
  const more = v - 1;
  switch (mod.stat) {
    case 'hp': case 'dmg': return more * 0.6;
    case 'haste': return more * 0.42;
    // Une remise réservée à un rôle vaut plus que sa part : l'armée se tourne vers lui.
    case 'cost': return (1 / v - 1) * (mod.roles ? 1.4 : 1);
    case 'armor': return more * 0.2;
    case 'pen': return more * (0.02 + 0.1 * shareOf(foesOf(m), armored));
    case 'range': return more * 0.2;
    case 'speed': return more * 0.1;
    case 'train': return -more * 0.1;
    case 'skillCd': return -more * 0.2;
    case 'crit': return v * 0.5;
    case 'critMult': return v * 0.12;
    case 'dodge': return v * 0.6;
    case 'parry': return v * (0.15 + 0.35 * shareOf(foesOf(m), (f) => !f.distant));
    case 'ricochet': return v * (0.05 + 0.4 * shareOf(foesOf(m), (f) => f.distant));
    case 'lifesteal': return v * 0.45;
    case 'regen': return v * 5;
    default: return 0;
  }
}

/** Or par seconde rapporté par un bonus d'économie. */
function incomeGain(m: Mind, mod: TechMod): number {
  const p = m.p;
  const more = mod.value - 1;
  switch (mod.stat) {
    case 'goldPassive': return more * AGES[p.age]!.passive * p.mods.goldPassive;
    // Les mines vont encore grandir : on compte le niveau suivant.
    case 'goldMine': return more * mineIncome(p.mine + 1) * p.mods.goldMine;
    case 'bounty': return more * Math.max(0, m.income - incomePerSec(p));
    case 'xpGain': return more * m.income * 0.4;
    case 'unitXp': return more * m.income * 0.08;
    case 'researchCost': return -more * m.income * 0.08;
    case 'researchTime': return -more * m.income * 0.03;
    default: return 0;
  }
}

/** Ce qu'a coûté un piège à chaque niveau, en fantassins. */
const TRAP_WORTH = [0, 1.6, 4.6, 9];

/** Valeur immédiate d'un bonus de défense. */
function wallGain(m: Mind, mod: TechMod, need: number): number {
  const p = m.p;
  const more = mod.value - 1;
  let guns = 0;
  for (const t of p.base.sockets) guns += t ? t.spent : m.gold * 1.2;
  const perHp = (0.05 * AGES[p.age]!.costMul) / AGES[p.age]!.hpMul;
  switch (mod.stat) {
    case 'baseHp': return more * p.base.maxHp * perHp * need;
    case 'wallHp': return more * m.gold * 7 * need;
    case 'baseRegen': return mod.value * 70 * p.base.maxHp * perHp * need;
    case 'turretDmg': case 'turretHaste': return more * guns * need;
    case 'turretRange': return more * guns * 0.95 * need;
    case 'turretPen': return more * guns * 0.3 * need;
    case 'sockets': return m.gold * 3 * need;
    case 'trapDmg': return more * m.gold * TRAP_WORTH[p.base.trap.level]! * need;
    case 'trapCd': return (1 / mod.value - 1) * m.gold * TRAP_WORTH[p.base.trap.level]! * need;
    default: return 0;
  }
}

/** Capacités spéciales : fraction de puissance de l'armée. */
function flagGain(m: Mind, f: TechFlag, n: Needs): number {
  const sh = n.share;
  const near = sh.melee + sh.heavy + sh.fast + sh.giant + sh.champion;
  switch (f) {
    case 'startLevel2': return 0.11;
    case 'extraUnit': return 0.12 * (1 - sh.giant - sh.champion);
    case 'twins': return 0.1 * (1 - sh.giant - sh.champion);
    case 'tightFormation': return 0.04;
    case 'bayonet': return 0.12 * sh.ranged;
    case 'doubleShot': return 0.2 * (sh.ranged + sh.special * 0.5);
    case 'lastSquare': return 0.1;
    case 'tailDrop': return 0.05;
    case 'venomAll': return 0.05 * shareOf(foesOf(m), (f) => !f.def.tags.includes('mech'));
    case 'sunderAll': return 0.03 + 0.06 * shareOf(foesOf(m), armored);
    case 'killHeal': return 0.06 * near;
    case 'coreOverload': return 0.06;
    case 'reactiveArmor': return 0.05 + 0.12 * shareOf(foesOf(m), (f) => f.w.kind !== 'melee' && f.w.kind !== 'projectile');
    case 'faraday': return 0.07;
    case 'recycle': return 0.2;
    case 'graveBreath': return 0.07 * near;
    case 'plagueKill': return 0.09 * shareOf(foesOf(m), (f) => !f.def.tags.includes('mech'));
    case 'boneArmor': return 0.03;
    case 'eternalLegion': return 0.07;
    case 'harvest': return 0.3 * POWERS_SHARE;
    default: return 0;
  }
}

/** Les pouvoirs font à peu près un cinquième du travail des troupes. */
const POWERS_SHARE = 0.2;

export function techWorth(m: Mind, t: TechDef, n: Needs): number {
  const p = m.p;
  const need = 0.35 + 1.5 * n.siege;
  let total = 0;
  for (const mod of t.mods) {
    const gain = troopGain(m, mod);
    if (gain !== 0) {
      let share = 0;
      for (const r of mod.roles ?? TROOPS) share += r === 'summon' ? 0 : n.share[r];
      total += gain * share * n.army * n.horizon;
    }
    total += incomeGain(m, mod) * n.horizon + wallGain(m, mod, need);
    if (mod.stat === 'powerCd') total += (1 / mod.value - 1) * POWERS_SHARE * n.army * n.horizon;
    else if (mod.stat === 'reanimate') total += mod.value * 0.3 * n.army * n.horizon;
    else if (mod.stat === 'popCap') total += mod.value * m.gold * (m.sc.popFree < popCap(m.s, p) * 0.3 ? 2.2 : 0.8);
  }
  for (const f of t.flags ?? []) {
    total += flagGain(m, f, n) * n.army * n.horizon;
    if (f === 'outpostPlus') total += AGES[p.age]!.passive * p.mods.goldPassive * 0.28 * 0.55 * n.horizon;
    else if (f === 'goldInterest') total += Math.min(m.gold * 4 * 0.005, incomePerSec(p) * 0.3) * n.horizon;
    else if (f === 'baseShield') total += m.gold * 7 * need;
    else if (f === 'wallThorns') total += m.gold * 3.5 * need;
  }
  return total;
}

/** Prochaine marche de chaque branche : au plus deux technologies, A ou B. */
function* nextSteps(p: PlayerState): Generator<TechDef> {
  const tree = techTree(p.race);
  for (const b of BRANCHES) {
    let tier = 0;
    for (const t of tree[b]) if (t.tier > tier && p.techs.includes(t.id)) tier = t.tier;
    if (tier > p.age) continue;
    for (const t of tree[b]) if (t.tier === tier + 1 && techStatus(p, t) === 'available') yield t;
  }
}
const BRANCHES: readonly TechBranch[] = ['war', 'race', 'economy', 'defense'];

/** Petite préférence propre à la partie, de 0,82 à 1,18 : deux options proches ne se départagent pas toujours pareil. */
function fancy(m: Mind, t: TechDef): number {
  const mix = t.tier * 37 + (t.choice === 'B' ? 53 : 0) + BRANCHES.indexOf(t.branch) * 29 + m.v.pet! * 61 + Math.round(m.v.mood! * 100) * 17;
  return 0.82 + (mix % 100) * 0.0036;
}

/** Meilleure recherche possible maintenant, ou null (labo occupé, tout est fait, âge trop jeune). */
export function bestTech(m: Mind, n: Needs, hunch: () => number): { tech: TechDef; cost: number; roi: number } | null {
  const p = m.p;
  if (p.research) return null;
  let best: { tech: TechDef; cost: number; roi: number } | null = null;
  for (const t of nextSteps(p)) {
    const cost = techCost(p, t);
    const roi = (techWorth(m, t, n) / cost) * m.temper.branch[t.branch] * fancy(m, t) * hunch();
    if (!best || roi > best.roi) best = { tech: t, cost, roi };
  }
  return best;
}
