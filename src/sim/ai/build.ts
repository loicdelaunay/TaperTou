import type { BaseRole, PlayerCommand, TurretType, UnitRole } from '../types';
import { ROLE_LEVEL_BONUS, TICK_RATE, TRAP_LEVELS, WALL_LEVELS } from '../constants';
import { AGES } from '../data/ages';
import { TURRETS, TURRET_TYPES } from '../data/turrets';
import {
  evolveInfo, mineCost, mineIncome, mineMax, roleUpgradeCost, roleUpgradeMax, trapCost, turretCost, turretUpgradeCost, wallCost, wallHpAt,
} from '../queries';
import { rand } from '../rng';
import { foesOf, hunch, type Mind, timeLeft } from './mind';
import { bestTech, type Needs } from './tech';
import { turretBite } from './value';

/** Un achat envisagé. roi = or rapporté sur l'horizon / or dépensé. */
export interface Offer {
  cmd: PlayerCommand;
  cost: number;
  roi: number;
}

const BASE_ROLES: readonly BaseRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special'];
/** Durée de mémoire des dépenses par rôle, en secondes. */
export const HABIT = 90;

/** Où part l'or de l'armée, et combien de temps il reste pour rentabiliser quelque chose. */
export function needsOf(m: Mind): Needs {
  const share = { melee: 0, ranged: 0, heavy: 0, fast: 0, special: 0, giant: 0, champion: 0, summon: 0 } as Record<UnitRole, number>;
  let sum = 0;
  // Au début, on suppose une armée ordinaire ; les vraies dépenses prennent vite le dessus.
  for (const [r, k] of [['melee', 3], ['ranged', 3], ['heavy', 2], ['fast', 1], ['special', 1], ['giant', 0.5], ['champion', 0.5]] as const) {
    share[r] = k * m.gold * 0.4 + (m.v[`use:${r}`] ?? 0);
    sum += share[r];
  }
  for (const r of Object.keys(share) as UnitRole[]) share[r] /= sum;
  return {
    horizon: Math.min(m.talent.horizon * m.temper.patience, timeLeft(m) + 45),
    army: m.income * 0.6, share, siege: Math.min(1, m.v.siege ?? 0),
  };
}

/** Meilleur investissement de croissance : mine, recherche ou amélioration d'un type de troupe. */
export function bestGrowth(m: Mind, n: Needs): Offer | null {
  const p = m.p;
  let best: Offer | null = null;
  const offer = (cmd: PlayerCommand, cost: number, roi: number): void => {
    if (!best || roi > best.roi) best = { cmd, cost, roi };
  };
  if (p.mine < mineMax(p)) {
    const gain = (mineIncome(p.mine + 1) - mineIncome(p.mine)) * p.mods.goldMine;
    const cost = mineCost(p);
    offer({ k: 'upgradeMine' }, cost, ((gain * n.horizon) / cost) * hunch(m));
  }
  const t = bestTech(m, n, () => hunch(m));
  if (t) offer({ k: 'research', tech: t.tech.id }, t.cost, t.roi);
  for (const role of BASE_ROLES) {
    if (p.roleLevel[role] >= roleUpgradeMax(p)) continue;
    const cost = roleUpgradeCost(p, role);
    // Des PV et des dégâts en plus se multiplient, d'où le double.
    const gain = ROLE_LEVEL_BONUS * 2.2 * n.share[role] * n.army * n.horizon;
    offer({ k: 'upgradeRole', role }, cost, (gain / cost) * hunch(m));
  }
  return best;
}

/** Meilleur investissement de défense, selon ce qui menace vraiment. */
export function bestDefense(m: Mind, n: Needs): Offer | null {
  const p = m.p;
  if (m.s.config.mutators.includes('noTurrets')) return null;
  const front = m.sc.front || !m.sc.target;
  // Une base à l'arrière n'a presque rien à craindre tant que celle de devant tient.
  const need = (front ? 0.55 + 2.2 * n.siege : 0.1) * m.temper.def * m.talent.caution;
  let best: Offer | null = null;
  const offer = (cmd: PlayerCommand, cost: number, roi: number): void => {
    if (!best || roi > best.roi) best = { cmd, cost, roi };
  };
  // Indestructible, la première tourelle passe avant tout, sauf quand les murs cèdent ; les suivantes font double emploi.
  const free = p.base.sockets.findIndex((t) => !t);
  const built = p.base.sockets.filter((t) => t).length;
  if (free >= 0) {
    const pick = bestTurret(m);
    offer({ k: 'buildTurret', socket: free, turret: pick }, turretCost(p, pick), (built ? 1.25 - 0.15 * built : 2) * need * hunch(m));
    if (built === 0 && m.sc.holdout > 60) return best;
  }
  const w = p.base.wall;
  const rested = m.s.tick >= (m.v.mason ?? 0);
  if (rested && (w.level < WALL_LEVELS || w.hp < wallHpAt(p, WALL_LEVELS) * 0.55)) {
    const cost = wallCost(p);
    const bricks = wallHpAt(p, Math.min(WALL_LEVELS, w.level + 1)) - w.hp;
    // Assiégé, un mur achète du temps, et ce temps vaut l'or qu'on gagne pendant qu'il tient.
    const gain = m.sc.front && m.sc.ram > 0
      ? Math.min(50, bricks / m.sc.ram) * m.income * 0.75 * m.talent.caution
      : ((bricks * AGES[p.age]!.costMul) / AGES[p.age]!.hpMul) * 0.055 * need;
    offer({ k: 'upgradeWall' }, cost, (gain / cost) * hunch(m));
  }
  if (p.base.trap.level < TRAP_LEVELS) {
    const cost = trapCost(p);
    offer({ k: 'upgradeTrap' }, cost, ((m.gold * 1.7) / cost) * need * hunch(m));
  }
  p.base.sockets.forEach((t, socket) => {
    if (!t || t.age >= p.age) return;
    const cost = turretUpgradeCost(p, socket);
    const gain = (AGES[p.age]!.dmgMul / AGES[t.age]!.dmgMul - 1) * 1.7 * turretCost(p, t.type);
    offer({ k: 'upgradeTurret', socket }, cost, (gain / cost) * 0.85 * need * hunch(m));
  });
  return best;
}

/** La tourelle qui mord le plus dans l'armée d'en face, en évitant les collections. */
function bestTurret(m: Mind): TurretType {
  const p = m.p;
  let best: TurretType = 'gunner';
  let top = -1;
  for (const type of TURRET_TYPES) {
    const d = TURRETS[type][p.age]!;
    let bite = 0;
    for (const e of foesOf(m)) bite += e.w * turretBite(d, p.mods.turretDmg * p.mods.turretHaste, p.mods.turretPen, e.f.prof, Math.max(0.4, m.sc.crowd));
    // Le contrôle ne tue pas : il garde les ennemis plus longtemps sous le feu des autres.
    const others = p.base.sockets.filter((t) => t && t.type !== 'control').length;
    const same = p.base.sockets.filter((t) => t?.type === type).length;
    let score = bite / d.cost;
    if (type === 'control') score = score * 0.8 + (0.05 + 0.1 * others) * (m.gold / d.cost) * 0.25;
    score *= hunch(m) / (1 + 0.55 * same);
    if (score > top) {
      top = score;
      best = type;
    }
  }
  return best;
}

export interface AgePlan {
  /** Or à réunir, 0 si on n'y pense pas encore. */
  cost: number;
  /** Urgence, en part du revenu (0..0.85). */
  part: number;
  /** L'expérience est là : il ne manque plus que l'or. */
  ready: boolean;
}
const LATER: AgePlan = { cost: 0, part: 0, ready: false };

/** Prépare l'âge suivant : l'or doit être là en même temps que l'expérience. */
export function agePlan(m: Mind): AgePlan {
  const { p, v, talent } = m;
  const e = evolveInfo(p);
  if (!e || e.next > m.s.config.maxAge || p.evolving || timeLeft(m) < 20) return LATER;
  const ready = p.xp >= e.xp;
  if (talent.dawdle > 0) {
    // Les distraits ne prévoient rien, et mettent un moment à remarquer que le bouton brille.
    if (!ready) {
      delete v.shiny;
      if (talent.dawdle > 20) return LATER;
    } else if (m.s.tick < (v.shiny ??= m.s.tick + Math.round(talent.dawdle * TICK_RATE * (0.5 + rand(m.s))))) return LATER;
  }
  const eta = ready ? 0 : (e.xp - p.xp) / Math.max(0.5, v.xpRate ?? 1);
  if (eta > 90) return LATER;
  const missing = Math.max(0, e.gold - (v.age ?? 0));
  return { cost: e.gold, part: Math.min(ready ? 0.85 : 0.6, missing / (Math.max(7, eta) * m.income)), ready };
}
