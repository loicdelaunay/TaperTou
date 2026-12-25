import type { Difficulty, Personality, ShopRole, TechBranch } from '../types';

/**
 * Ce que change la difficulté : l'attention, la justesse et les oublis. Personne ne triche ici ;
 * le bonus d'or de Brutal est dans mods.ts.
 */
export interface Talent {
  /** Ticks entre deux réflexions (tirés au sort entre les deux). */
  think: readonly [number, number];
  /** Commandes possibles à chaque réflexion, comme autant de clics. */
  clicks: number;
  /** Exposant du contre : 0 = achète au goût, 6 = colle à l'armée d'en face. */
  counter: number;
  /** Attirance des débutants pour les troupes bon marché (0 = achète selon la valeur, 1 = selon l'étiquette). */
  cheap: number;
  /** Erreur de jugement sur chaque achat (0..1). */
  noise: number;
  /** Chance d'oublier une bonne idée à chaque fois qu'elle se présente. */
  slip: number;
  /** Part des revenus oubliée au fond d'un tiroir, l'erreur la plus courante des débutants. */
  drawer: number;
  /** Horizon de rentabilité des investissements, en secondes. */
  horizon: number;
  /** Secondes de rêverie avant de cliquer sur « évoluer ». */
  dawdle: number;
  /** Goût de la bagarre : poids de l'armée face aux investissements. Les débutants préfèrent taper que compter. */
  brawl: number;
  /** Taille des vagues (x celle du tempérament). */
  wave: number;
  /** Secondes de répit laissées à un adversaire dominé, armée à sa porte, avant la vague suivante. */
  mercy: number;
  /** Importance donnée à la défense : 1 = tout ce qu'il faut, moins = « bah, ça ira ». */
  caution: number;
  /** Secondes entre deux murs : laisse aux assiégeants le plaisir d'en avoir cassé un. */
  mason: number;
  /** Danger à partir duquel elle réagit (plus haut = plus tard). */
  alarm: number;
  /**
   * Pouvoirs : exigence sur la cible, erreur de visée en px, part de l'anticipation, secondes avant de se
   * contenter d'une cible moyenne, et secondes avant de remarquer que le pouvoir est prêt.
   */
  power: { need: number; miss: number; lead: number; patience: number; nap: number };
  /** Aide ses alliés avec de l'or. */
  generous: boolean;
}

/**
 * Étalonné sur les joueurs scriptés de tools/balance/bots.ts (`bench.ts duel`) : un enfant bat Facile un peu plus d'une fois sur deux,
 * un débutant ou un joueur moyen bat Normal deux ou trois fois sur quatre, un bon joueur Difficile une fois sur deux. Brutal joue à
 * peine mieux que Difficile, mais son or en plus (mods.ts) vaut à lui seul un niveau.
 */
export const TALENTS: Record<Difficulty, Talent> = {
  easy: {
    think: [68, 92], clicks: 1, counter: 0, cheap: 1, noise: 1, slip: 0.46, drawer: 0.48, horizon: 40, dawdle: 90, brawl: 3.2, wave: 0.32,
    mercy: 90, caution: 0.3, mason: 140, alarm: 1.8,
    power: { need: 0.55, miss: 220, lead: 0, patience: 30, nap: 55 }, generous: false,
  },
  normal: {
    think: [40, 54], clicks: 2, counter: 0.8, cheap: 0.95, noise: 0.65, slip: 0.25, drawer: 0.28, horizon: 78, dawdle: 40, brawl: 2.4, wave: 0.6,
    mercy: 45, caution: 0.52, mason: 75, alarm: 1.5,
    power: { need: 0.8, miss: 110, lead: 0.35, patience: 27, nap: 25 }, generous: true,
  },
  hard: {
    think: [24, 34], clicks: 2, counter: 1.5, cheap: 0.9, noise: 0.4, slip: 0.12, drawer: 0.17, horizon: 100, dawdle: 12, brawl: 1.9, wave: 0.75,
    mercy: 20, caution: 0.65, mason: 40, alarm: 1.3,
    power: { need: 1, miss: 45, lead: 0.6, patience: 25, nap: 8 }, generous: true,
  },
  brutal: {
    think: [20, 28], clicks: 2, counter: 2.6, cheap: 0.6, noise: 0.29, slip: 0.08, drawer: 0.11, horizon: 175, dawdle: 8, brawl: 1.6, wave: 0.77,
    mercy: 14, caution: 0.68, mason: 41, alarm: 1.7,
    power: { need: 1, miss: 33, lead: 0.72, patience: 26, nap: 5 }, generous: true,
  },
};

/** Ce que change la personnalité : où va l'argent, et quand l'armée part. */
export interface Temper {
  /** Poids des quatre bourses : armée, croissance, défense, âge suivant. */
  army: number;
  grow: number;
  def: number;
  age: number;
  /** Taille d'une vague, en fantassins. */
  wave: number;
  /** Place laissée à l'économie avant la première vague : 1 = les mines d'abord, 0 = la bagarre d'abord. */
  opening: number;
  /** Patience envers les investissements (x l'horizon). */
  patience: number;
  /** Part de l'or de l'armée mise de côté pour le champion et les géants. */
  star: number;
  taste: Partial<Record<ShopRole, number>>;
  branch: Record<TechBranch, number>;
}

/** Réglés pour se valoir : investir davantage paie, un Radin trop radin battait les trois autres deux fois sur trois. */
export const TEMPERS: Record<Personality, Temper> = {
  rusher: {
    army: 1.12, grow: 1.1, def: 0.65, age: 1.1, wave: 6.5, opening: 0.2, patience: 1, star: 0.24,
    taste: { heavy: 1.1, fast: 1.1 },
    branch: { war: 1.3, defense: 0.7, economy: 1, race: 1.1 },
  },
  turtle: {
    army: 0.95, grow: 1.25, def: 0.85, age: 1.1, wave: 7.5, opening: 1, patience: 1.2, star: 0.36,
    taste: { heavy: 1.2, ranged: 1.15, fast: 0.7 },
    branch: { war: 0.9, defense: 1.5, economy: 1, race: 1 },
  },
  economist: {
    army: 0.95, grow: 1.2, def: 0.6, age: 1.05, wave: 7, opening: 1, patience: 1.05, star: 0.33,
    taste: { special: 1.15, heavy: 1.1 },
    branch: { war: 0.9, defense: 0.7, economy: 1.4, race: 1 },
  },
  balanced: {
    army: 1, grow: 1.15, def: 0.65, age: 1.05, wave: 7, opening: 0.9, patience: 1.05, star: 0.32,
    taste: {},
    branch: { war: 1.1, defense: 0.8, economy: 1, race: 1.1 },
  },
};
