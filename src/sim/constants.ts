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
/**
 * Places par joueur, selon la taille de son équipe (index = taille) puis son âge : quelques troupes choisies une par une au début,
 * l'assaut général à la fin. Chaque recherche terminée ajoute TECH_POP.
 */
export const POP_CAP: readonly (readonly number[])[] = [[], [10, 14, 19, 25, 32, 40], [10, 12, 14, 17, 21, 25], [10, 11, 12, 14, 16, 18]];
export const TECH_POP = 1;

/* Combat */
export const MAX_LEVEL = 5;
/** Points d'expérience d'unité pour atteindre les niveaux 2..5, en multiples de son propre coût. */
export const LEVEL_XP = [0.9, 2.2, 4.2, 7.0];
export const LEVEL_HP = 0.1;
export const LEVEL_DMG = 0.08;
export const LEVEL_CRIT = 0.015;
/** Amélioration payante d'un type de troupe, par niveau (0..5). */
export const ROLE_LEVEL_BONUS = 0.08;
export const ROLE_LEVEL_MAX = 5;
/** Distance à laquelle un tireur passe au corps à corps. */
export const MELEE_SWITCH = 34;
export const AGGRO = 260;
/** Les rapides repèrent leurs proies de plus loin. */
export const RAID = 380;
/**
 * On marche groupé : une troupe ralentit quand l'allié qui la suit traîne à plus de PACK_GAP, sauf s'il est
 * si loin (PACK_REACH) qu'il ne fait plus partie du groupe.
 */
export const PACK_GAP = 70;
export const PACK_REACH = 460;
export const PACK_SLOW = 0.5;
/**
 * Les troupes achetées partent en bande. Elles se rassemblent à MUSTER_AT devant la porte et s'en vont dès qu'elles sont
 * MUSTER_SIZE par joueur debout (+ MUSTER_GROWTH par âge), au plus tard après MUSTER_TIME secondes. Si l'ennemi est à moins de SIEGE_SIGHT de la porte, elles
 * restent à l'abri jusqu'à peser 1 / SIEGE_ODDS de sa force, avec le même délai.
 */
export const MUSTER_AT = 230;
export const MUSTER_SIZE = 3;
export const MUSTER_GROWTH = 2;
export const MUSTER_TIME = 16;
export const SIEGE_SIGHT = 620;
export const SIEGE_ODDS = 1.4;
/** Un soin en pourcentage ne compte que les PV d'un gros lourd (à l'échelle de l'âge) : un géant ne se répare pas comme un genou écorché. */
export const HEAL_BODY = 640;
/** Blindage que perd une machine empoisonnée, en fraction de celui de son âge : elle rouille. */
export const RUST = 0.6;
export const CORPSE_TICKS = 20 * TICK_RATE;
export const MAX_CORPSES = 48;
export const DAMAGE_VARIANCE = 0.1;
export const MIN_DAMAGE_RATIO = 0.08;
/** Part des dégâts d'une arme reçue par les voisins de sa cible. */
export const SPLASH_SHARE = 0.5;
/** Réduction = blindage effectif / (blindage effectif + ARMOR_K). */
export const ARMOR_K = 60;
export const CRIT_ARMOR_IGNORE = 0.5;
/** Ricochet : blindage non percé / (blindage non percé + RICOCHET_K), plus les bonus d'écailles. */
export const RICOCHET_K = 45;
export const RICOCHET_MAX = 0.65;

/** Table des dégâts : ligne = attaque, colonne = armure. */
export const DAMAGE_TABLE: Record<DamageType, Record<ArmorType, number>> = {
  slash: { flesh: 1.25, leather: 1.0, mail: 0.8, plate: 0.65, shield: 0.9, structure: 0.45 },
  pierce: { flesh: 1.05, leather: 1.15, mail: 1.0, plate: 0.75, shield: 0.75, structure: 0.3 },
  blunt: { flesh: 0.9, leather: 0.95, mail: 1.15, plate: 1.35, shield: 1.0, structure: 0.85 },
  explosive: { flesh: 1.15, leather: 1.05, mail: 0.95, plate: 0.9, shield: 0.7, structure: 1.6 },
  energy: { flesh: 1.0, leather: 1.0, mail: 1.1, plate: 1.15, shield: 1.5, structure: 0.9 },
};

/* Économie */
export const START_GOLD = 150;
/** Un niveau de mine se rembourse en 100 s au début, en 90 s à la fin. */
export const MINE_BASE_COST = 110;
export const MINE_COST_GROWTH = 1.345;
export const MINE_BASE_INCOME = 1.1;
export const MINE_INCOME_GROWTH = 1.36;
/** Niveaux de mine disponibles par âge. */
export const MINE_LEVELS_PER_AGE = 2;
export const BOUNTY = 0.25;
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

/** Secondes de travaux pour élever ou réparer un mur, et distance des ennemis qui les interrompt. */
export const WALL_TIME = 6;
export const WALL_CLEAR = 170;

/** Sursaut : parts de PV où la base se rebiffe, portée et dégâts (âge 0) de l'onde de choc, or trouvé (en fantassins). */
export const RALLY_AT: readonly number[] = [0.6, 0.3];
export const RALLY_RADIUS = 420;
export const RALLY_DMG = 90;
export const RALLY_GOLD = 8;

/**
 * Usure : en escarmouche, part des dégâts qu'encaissent les structures au coup d'envoi et à la mort subite. Entre les deux,
 * elle monte comme le carré du temps : une avance prise trop tôt ne finit pas la partie, une partie qui dure se décide.
 */
export const WEAR_START = 0.4;
export const WEAR_END = 11;

/** Coup de pouce : or en plus pour l'équipe dont les bases vont plus mal que celles d'en face (écart de PV, de 0 à 1, × AID). */
export const AID = 0.8;

/** Mort subite : secondes que tient une base intacte, qui s'effrite toute seule et de plus en plus vite. */
export const CRUMBLE_TIME = 210;

/* Rythme de partie */
export const PACE: Record<Pace, { economy: number; xp: number; research: number; suddenDeath: number }> = {
  fast: { economy: 1.5, xp: 1.75, research: 0.6, suddenDeath: 11.5 * 60 },
  normal: { economy: 1, xp: 1, research: 1, suddenDeath: 22 * 60 },
  epic: { economy: 0.8, xp: 0.6, research: 1.35, suddenDeath: 50 * 60 },
};

/** Couleurs des joueurs (équipe gauche : 0-2 et 6-8, équipe droite : 3-5 et 9-11 par défaut). */
export const PLAYER_COLORS = [
  '#22b8ff', '#2ee6a8', '#6f7bff', '#ff4b2e', '#ffb300', '#ff3d9a',
  '#b6ff3c', '#d9f4ff', '#a45bff', '#ff7b1c', '#ffe94a', '#e03131',
] as const;
