import type { AgeId, ArmorType, DamageType, Pace } from './types';

/* Temps */
export const TICK_RATE = 20;
export const DT = 1 / TICK_RATE;
export const sec = (s: number): number => Math.max(1, Math.round(s * TICK_RATE));

/* Terrain */
export const LANE_DEPTH = 130;
export const BASE_MARGIN = 430;
export const BASE_SPACING = 800;
export const GATE_OFFSET = 250;
export const MIDFIELD = 2500;
/** Distance du mur et du piège devant la porte. */
export const WALL_OFFSET = 78;
export const TRAP_OFFSET = 210;
export const TRAP_RADIUS = 110;
export const OUTPOST_RADIUS = 170;

/* Production */
export const QUEUE_MAX = 8;
/** Population maximale par joueur selon la taille de son équipe (index = taille). */
export const POP_CAP = [0, 40, 30, 24];

/* Combat */
export const MAX_LEVEL = 5;
/** Points d'expérience d'unité pour atteindre les niveaux 2..5, en multiples de son propre coût. */
export const LEVEL_XP = [0.9, 2.2, 4.2, 7.0];
export const LEVEL_HP = 0.1;
export const LEVEL_DMG = 0.08;
export const LEVEL_CRIT = 0.015;
/** Amélioration payante d'un type de troupe, par niveau (0..5). */
export const ROLE_LEVEL_BONUS = 0.07;
export const ROLE_LEVEL_MAX = 5;
/** Distance à laquelle un tireur passe au corps à corps. */
export const MELEE_SWITCH = 34;
export const AGGRO = 260;
export const CORPSE_TICKS = 20 * TICK_RATE;
export const MAX_CORPSES = 48;
export const DAMAGE_VARIANCE = 0.1;
export const MIN_DAMAGE_RATIO = 0.08;
/** Réduction = blindage effectif / (blindage effectif + ARMOR_K). */
export const ARMOR_K = 60;
export const CRIT_ARMOR_IGNORE = 0.5;
export const RICOCHET_BASE = 0.08;
export const RICOCHET_SCALE = 0.62;
export const RICOCHET_MAX = 0.72;

/** Table des dégâts : ligne = attaque, colonne = armure. */
export const DAMAGE_TABLE: Record<DamageType, Record<ArmorType, number>> = {
  slash: { flesh: 1.3, leather: 1.0, mail: 0.75, plate: 0.55, shield: 0.9, structure: 0.45 },
  pierce: { flesh: 1.05, leather: 1.15, mail: 1.0, plate: 0.7, shield: 0.75, structure: 0.3 },
  blunt: { flesh: 0.9, leather: 0.95, mail: 1.15, plate: 1.35, shield: 1.0, structure: 0.85 },
  explosive: { flesh: 1.15, leather: 1.05, mail: 0.95, plate: 0.9, shield: 0.7, structure: 1.6 },
  energy: { flesh: 1.0, leather: 1.0, mail: 1.1, plate: 1.15, shield: 1.5, structure: 0.9 },
};

/* Économie */
export const START_GOLD = 220;
export const MINE_BASE_COST = 100;
export const MINE_COST_GROWTH = 1.5;
export const MINE_BASE_INCOME = 2.0;
export const MINE_INCOME_GROWTH = 1.32;
/** Niveaux de mine disponibles par âge. */
export const MINE_LEVELS_PER_AGE = 2;
export const BOUNTY = 0.32;
export const KILL_XP = 0.5;
export const DEATH_XP = 0.3;
/** Part de l'XP de combat versée aux alliés vivants. */
export const TEAM_XP_SHARE = 0.25;
/** Bonus d'XP par âge de retard sur l'ennemi le plus avancé. */
export const CATCHUP_XP = 0.3;
export const TRICKLE_XP = 1.1;
export const SELL_REFUND = 0.6;

/* Structures */
export const TURRET_SOCKETS_BY_AGE: Record<AgeId, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 3, 5: 3 };
export const MAX_SOCKETS = 4;
export const WALL_LEVELS = 3;
export const TRAP_LEVELS = 3;
/** Position des socles autour du centre de la base : [avant, hauteur]. */
export const SOCKET_OFFSETS: readonly (readonly [number, number])[] = [
  [150, 170],
  [40, 260],
  [-90, 320],
  [205, 92],
];

/* Rythme de partie */
export const PACE: Record<Pace, { economy: number; xp: number; research: number; suddenDeath: number }> = {
  fast: { economy: 1.5, xp: 1.75, research: 0.6, suddenDeath: 13 * 60 },
  normal: { economy: 1, xp: 1, research: 1, suddenDeath: 22 * 60 },
  epic: { economy: 0.8, xp: 0.6, research: 1.35, suddenDeath: 38 * 60 },
};

/** Couleurs des joueurs (équipe gauche : 0-2 et 6-8, équipe droite : 3-5 et 9-11 par défaut). */
export const PLAYER_COLORS = [
  '#22b8ff', '#2ee6a8', '#6f7bff', '#ff4b2e', '#ffb300', '#ff3d9a',
  '#b6ff3c', '#d9f4ff', '#a45bff', '#ff7b1c', '#ffe94a', '#e03131',
] as const;
