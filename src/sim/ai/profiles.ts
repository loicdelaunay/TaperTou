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
  /** Secondes d'économies acceptées pour offrir un géant ou le champion à la vague suivante. */
  saving: number;
  /** Secondes de répit laissées à un adversaire dominé, armée à sa porte, avant la vague suivante. */
  mercy: number;
  /** Secondes sans vague avant de renoncer à attendre le champion ou un géant. */
  boredom: number;
  /** Assiégée : part d'une vague à réunir avant d'envoyer des renforts. 1 = garde son calme, 0 = panique. */
  composure: number;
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

export const TALENTS: Record<Difficulty, Talent> = {
  easy: {
    think: [60, 80], clicks: 1, counter: 0, cheap: 1, noise: 1, slip: 0.4, drawer: 0.42, horizon: 50, dawdle: 75, brawl: 3, wave: 0.4,
    saving: 30, mercy: 75, boredom: 25, composure: 0, caution: 0.35, mason: 120, alarm: 1.7,
    power: { need: 0.6, miss: 190, lead: 0, patience: 30, nap: 45 }, generous: false,
  },
  normal: {
    think: [24, 34], clicks: 2, counter: 1.5, cheap: 0.9, noise: 0.4, slip: 0.12, drawer: 0.17, horizon: 100, dawdle: 12, brawl: 1.9, wave: 0.75,
    saving: 45, mercy: 20, boredom: 60, composure: 0.15, caution: 0.65, mason: 40, alarm: 1.3,
    power: { need: 1, miss: 45, lead: 0.6, patience: 25, nap: 8 }, generous: true,
  },
  hard: {
    think: [11, 16], clicks: 2, counter: 5, cheap: 0, noise: 0.06, slip: 0, drawer: 0, horizon: 340, dawdle: 0, brawl: 1, wave: 0.8,
    saving: 40, mercy: 0, boredom: 80, composure: 1, caution: 0.75, mason: 45, alarm: 2.5,
    power: { need: 1, miss: 8, lead: 1, patience: 30, nap: 0 }, generous: true,
  },
  brutal: {
    think: [6, 9], clicks: 3, counter: 6, cheap: 0, noise: 0.03, slip: 0, drawer: 0, horizon: 350, dawdle: 0, brawl: 1, wave: 0.85,
    saving: 45, mercy: 0, boredom: 80, composure: 1, caution: 0.75, mason: 40, alarm: 2.5,
    power: { need: 0.95, miss: 0, lead: 1, patience: 30, nap: 0 }, generous: true,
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
  /** Rapport de force à partir duquel elle ose attaquer. */
  nerve: number;
  /** Patience envers les investissements (x l'horizon). */
  patience: number;
  /** Envie d'une vague avec géant (0..1). */
  giant: number;
  taste: Partial<Record<ShopRole, number>>;
  branch: Record<TechBranch, number>;
}

export const TEMPERS: Record<Personality, Temper> = {
  rusher: {
    army: 1.12, grow: 1.1, def: 0.65, age: 1.1, wave: 6.5, opening: 0.2, nerve: 0.7, patience: 1, giant: 0.45,
    taste: { heavy: 1.1, fast: 1.1 },
    branch: { war: 1.3, defense: 0.7, economy: 1, race: 1.1 },
  },
  turtle: {
    army: 0.95, grow: 1.05, def: 1, age: 1, wave: 7.5, opening: 1, nerve: 1.1, patience: 1.1, giant: 0.7,
    taste: { heavy: 1.2, ranged: 1.15, fast: 0.7, giant: 1.3 },
    branch: { war: 0.9, defense: 1.5, economy: 1, race: 1 },
  },
  economist: {
    army: 0.9, grow: 1.4, def: 0.6, age: 1.2, wave: 7, opening: 1, nerve: 1.05, patience: 1.2, giant: 0.45,
    taste: { special: 1.15, heavy: 1.1 },
    branch: { war: 0.9, defense: 0.7, economy: 1.6, race: 1 },
  },
  balanced: {
    army: 1, grow: 1.1, def: 0.65, age: 1, wave: 7, opening: 0.9, nerve: 0.9, patience: 1, giant: 0.45,
    taste: {},
    branch: { war: 1.1, defense: 0.8, economy: 1, race: 1.1 },
  },
};
