import type {
  AgeId, BaseRole, DenyReason, PingKind, PlayerCommand, PlayerState, ShopRole, SimState, TechDef, TurretType, UnitDef,
} from './types';
import {
  MINE_BASE_COST, MINE_BASE_INCOME, MINE_COST_GROWTH, MINE_INCOME_GROWTH, MINE_LEVELS_PER_AGE, POP_CAP, QUEUE_MAX,
  ROLE_LEVEL_MAX, SELL_REFUND, TECH_POP, TICK_RATE, TRAP_LEVELS, WALL_CLEAR, WALL_LEVELS, WALL_OFFSET,
} from './constants';
import { AGES } from './data/ages';
import { CHAMPIONS, SHOP_ROLES, getMission, getUnit, unitFor } from './data/index';
import { POWERS } from './data/powers';
import { TECHS, TECH_BY_ID } from './data/techs';
import { TURRETS } from './data/turrets';
import { dirOf } from './layout';

/**
 * Règles de coût et de disponibilité. L'interface, l'IA et l'exécution des commandes passent
 * toutes par ici : un bouton n'affiche jamais un prix différent de celui qui est payé.
 */

/** Puissance entière sans Math.pow (interdit dans la simulation). */
export function powi(base: number, n: number): number {
  let r = 1;
  for (let i = 0; i < n; i++) r *= base;
  return r;
}
const nice = (n: number): number => (n < 100 ? Math.round(n) : n < 1000 ? Math.round(n / 5) * 5 : Math.round(n / 10) * 10);

/* ── Troupes ── */
export const shopUnit = (p: PlayerState, role: ShopRole): UnitDef => (role === 'champion' ? CHAMPIONS[p.race] : unitFor(p.race, p.age, role));

/** Prix de référence d'une troupe, avant rabais. Le champion coûte de plus en plus cher avec l'âge. */
export const basePrice = (d: UnitDef, age: AgeId): number => d.cost * (d.role === 'champion' ? AGES[age]!.costMul : 1);
export const unitCost = (p: PlayerState, role: ShopRole): number => nice(basePrice(shopUnit(p, role), p.age) * p.mods.role[role].cost);
export const trainTicks = (p: PlayerState, role: ShopRole): number =>
  Math.max(6, Math.round(shopUnit(p, role).train * TICK_RATE * p.mods.role[role].train));

export function popUsed(s: SimState, p: PlayerState): number {
  let n = 0;
  // Les renforts de passage (life > 0) ne prennent la place de personne.
  for (const u of s.units) if (u.owner === p.id && u.life === 0) n += getUnit(u.def).pop;
  return n;
}
/** Population imposée par la mission, s'il y en a une : ni l'âge ni la recherche n'y changent rien. */
const popFixed = (s: SimState, p: PlayerState): number | undefined => (p.team === 0 && s.config.missionId ? getMission(s.config.missionId).pop : undefined);
const popByAge = (s: SimState, p: PlayerState): readonly number[] => POP_CAP[Math.min(3, Math.max(1, s.config.players.filter((q) => q.team === p.team).length))]!;
export const popCap = (s: SimState, p: PlayerState): number =>
  (popFixed(s, p) ?? popByAge(s, p)[p.age]! + TECH_POP * p.techs.length) + p.mods.popCap;
/** Places que donnera l'âge suivant ; null si la population est imposée. */
export function popGain(s: SimState, p: PlayerState): number | null {
  if (popFixed(s, p) !== undefined) return null;
  const ages = popByAge(s, p);
  return p.age >= s.config.maxAge ? 0 : ages[p.age + 1]! - ages[p.age]!;
}

/* ── Revenus ── */
/** Revenu par seconde de la mine au niveau donné, avant bonus. */
export function mineIncome(level: number): number {
  let sum = 0;
  let step = MINE_BASE_INCOME;
  for (let i = 0; i < level; i++) {
    sum += step;
    step *= MINE_INCOME_GROWTH;
  }
  return sum;
}
export const incomePerSec = (p: PlayerState): number =>
  (AGES[p.age]!.passive * p.mods.goldPassive + mineIncome(p.mine) * p.mods.goldMine) * (1 + (p.aid ?? 0));
export const mineCost = (p: PlayerState): number => nice(MINE_BASE_COST * powi(MINE_COST_GROWTH, p.mine));
export const mineMax = (p: PlayerState): number => (p.age + 1) * MINE_LEVELS_PER_AGE;

/* ── Améliorations ── */
export const roleUpgradeCost = (p: PlayerState, role: BaseRole): number => nice(120 * powi(2.05, p.roleLevel[role]));
export const roleUpgradeMax = (p: PlayerState): number => Math.min(ROLE_LEVEL_MAX, p.age + 1);
export const wallCost = (p: PlayerState): number => nice((160 + 180 * p.base.wall.level) * AGES[p.age]!.costMul);
export const wallHpAt = (p: PlayerState, level: number): number => Math.round((700 + 800 * level) * AGES[p.age]!.hpMul * p.mods.wallHp);
/** Des ennemis au pied du mur (ou de son emplacement) : les maçons refusent d'y aller. */
export function foesAtWall(s: SimState, p: PlayerState): boolean {
  const dir = dirOf(p.team);
  const line = p.base.gate + dir * WALL_OFFSET;
  return s.units.some((u) => u.team !== p.team && u.hp > 0 && (u.x - line) * dir < WALL_CLEAR);
}
export const trapCost = (p: PlayerState): number => nice((80 + 70 * p.base.trap.level) * AGES[p.age]!.costMul);
export const turretCost = (p: PlayerState, type: TurretType, age: AgeId = p.age): number => TURRETS[type][age]!.cost;
export function turretUpgradeCost(p: PlayerState, socket: number): number {
  const t = p.base.sockets[socket];
  if (!t) return 0;
  return nice(Math.max(turretCost(p, t.type) * 0.45, turretCost(p, t.type) - t.spent * 0.75));
}
export const turretRefund = (p: PlayerState, socket: number): number => nice((p.base.sockets[socket]?.spent ?? 0) * SELL_REFUND);

/* ── Évolution ── */
export function evolveInfo(p: PlayerState): { next: AgeId; xp: number; gold: number; ticks: number } | null {
  const next = AGES[p.age + 1];
  if (!next) return null;
  return { next: next.id, xp: next.xp, gold: next.gold, ticks: next.time * TICK_RATE };
}

/* ── Technologies ── */
export const techCost = (p: PlayerState, t: TechDef): number => nice(t.cost * p.mods.researchCost);
export const techTicks = (p: PlayerState, t: TechDef): number => Math.max(10, Math.round(t.time * TICK_RATE * p.mods.researchTime));

export type TechStatus = 'done' | 'researching' | 'available' | 'excluded' | 'needAge' | 'needPrev';
export function techStatus(p: PlayerState, t: TechDef): TechStatus {
  if (p.techs.includes(t.id)) return 'done';
  if (p.research?.tech === t.id) return 'researching';
  const same = TECHS.filter((q) => q.branch === t.branch && (q.race ?? null) === (t.race ?? null));
  if (t.choice && same.some((q) => q.tier === t.tier && q.id !== t.id && (p.techs.includes(q.id) || p.research?.tech === q.id))) return 'excluded';
  if (t.tier > 1 && !same.some((q) => q.tier === t.tier - 1 && p.techs.includes(q.id))) return 'needPrev';
  if (p.age < t.tier - 1) return 'needAge';
  return 'available';
}

/* ── Pouvoirs ── */
export function powerReady(p: PlayerState, slot: 0 | 1 | 2): DenyReason | null {
  if (!p.alive) return 'dead';
  if (p.age < POWERS[p.race][slot].minAge) return 'age';
  if (p.powers[slot] > 0) return 'cooldown';
  return null;
}

/* ── Vérification complète d'une commande ── */

const PINGS: readonly PingKind[] = ['attack', 'defend', 'gold', 'look'];
const EMOTE_IDS = 100;
export const isIndex = (n: unknown, size: number): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < size;
/** Clé présente dans la table elle-même : « constructor » ou « __proto__ » ne comptent pas. */
export const isKey = (table: object, key: unknown): boolean => typeof key === 'string' && Object.hasOwn(table, key);

/** Les commandes viennent du réseau : rien ne garantit leur forme, quoi qu'en dise le type. */
function wellFormed(s: SimState, p: PlayerState, cmd: PlayerCommand): boolean {
  if (typeof cmd !== 'object' || cmd === null) return false;
  switch (cmd.k) {
    case 'train': return SHOP_ROLES.includes(cmd.role);
    case 'cancel': return isIndex(cmd.index, p.queue.length);
    case 'research': return isKey(TECH_BY_ID, cmd.tech);
    case 'upgradeRole': return isKey(p.roleLevel, cmd.role);
    case 'buildTurret': return isIndex(cmd.socket, p.base.sockets.length) && isKey(TURRETS, cmd.turret);
    case 'upgradeTurret':
    case 'sellTurret': return isIndex(cmd.socket, p.base.sockets.length);
    case 'power': return isIndex(cmd.slot, POWERS[p.race].length) && Number.isFinite(cmd.x);
    case 'giveGold': return isIndex(cmd.to, s.players.length) && Number.isFinite(cmd.amount) && cmd.amount >= 1;
    case 'ping': return Number.isFinite(cmd.x) && PINGS.includes(cmd.kind);
    case 'emote': return isIndex(cmd.id, EMOTE_IDS);
    case 'evolve':
    case 'cancelResearch':
    case 'upgradeWall':
    case 'upgradeTrap':
    case 'upgradeMine':
    case 'surrender': return true;
    default: return false;
  }
}

/** null si la commande est possible maintenant, sinon la raison du refus. */
export function check(s: SimState, p: PlayerState, cmd: PlayerCommand): DenyReason | null {
  if (!wellFormed(s, p, cmd)) return 'invalid';
  if (cmd.k === 'ping' || cmd.k === 'emote') return null;
  if (s.winner !== null || !p.alive) return 'dead';
  const noTurrets = s.config.mutators.includes('noTurrets');
  // Plafond lié à l'âge : provisoire, sauf si la partie interdit d'aller plus loin.
  const capped = p.age >= s.config.maxAge ? 'max' : 'age';
  switch (cmd.k) {
    case 'train': {
      if (p.queue.length >= QUEUE_MAX) return 'queue';
      if (cmd.role === 'champion') {
        if (p.champion.status === 'dead') return 'cooldown';
        if (p.champion.status !== 'ready') return 'busy';
      }
      return p.gold < unitCost(p, cmd.role) ? 'gold' : null;
    }
    case 'cancel':
      return null;
    case 'evolve': {
      const e = evolveInfo(p);
      if (!e || e.next > s.config.maxAge) return 'max';
      if (p.evolving) return 'busy';
      if (p.xp < e.xp) return 'xp';
      return p.gold < e.gold ? 'gold' : null;
    }
    case 'research': {
      const t = TECH_BY_ID[cmd.tech]!;
      if (t.race && t.race !== p.race) return 'invalid';
      if (p.research) return 'busy';
      const st = techStatus(p, t);
      if (st === 'needAge') return 'age';
      if (st !== 'available') return 'locked';
      return p.gold < techCost(p, t) ? 'gold' : null;
    }
    case 'cancelResearch':
      return p.research ? null : 'invalid';
    case 'upgradeRole':
      if (p.roleLevel[cmd.role] >= ROLE_LEVEL_MAX) return 'max';
      if (p.roleLevel[cmd.role] >= roleUpgradeMax(p)) return capped;
      return p.gold < roleUpgradeCost(p, cmd.role) ? 'gold' : null;
    case 'buildTurret':
      if (noTurrets) return 'mutator';
      if (p.base.sockets[cmd.socket]) return 'busy';
      return p.gold < turretCost(p, cmd.turret) ? 'gold' : null;
    case 'upgradeTurret': {
      const t = p.base.sockets[cmd.socket];
      if (!t) return 'invalid';
      if (t.age >= p.age) return 'max';
      return p.gold < turretUpgradeCost(p, cmd.socket) ? 'gold' : null;
    }
    case 'sellTurret':
      return p.base.sockets[cmd.socket] ? null : 'invalid';
    case 'upgradeWall':
      if (noTurrets) return 'mutator';
      // Au niveau maximal, on peut encore payer pour remettre le mur à neuf et à l'âge actuel.
      if (p.base.wall.level >= WALL_LEVELS && p.base.wall.hp > wallHpAt(p, WALL_LEVELS) * 0.8) return 'max';
      if (p.base.wall.work || foesAtWall(s, p)) return 'busy';
      return p.gold < wallCost(p) ? 'gold' : null;
    case 'upgradeTrap':
      if (noTurrets) return 'mutator';
      if (p.base.trap.level >= TRAP_LEVELS) return 'max';
      return p.gold < trapCost(p) ? 'gold' : null;
    case 'upgradeMine':
      if (p.mods.goldMine <= 0) return 'mutator';
      if (p.mine >= mineMax(p)) return capped;
      return p.gold < mineCost(p) ? 'gold' : null;
    case 'power':
      return powerReady(p, cmd.slot);
    case 'giveGold': {
      const q = s.players[cmd.to]!;
      if (q.team !== p.team || !q.alive || q.id === p.id) return 'invalid';
      return p.gold < Math.floor(cmd.amount) ? 'gold' : null;
    }
    case 'surrender':
      return null;
  }
}
