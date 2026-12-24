import type { AgeId, LText, MatchConfig, RaceId, ShopRole } from '../types';
import { PACE } from '../constants';
import { AGES } from '../data/ages';
import { CHAMPIONS, unitFor } from '../data/index';
import { RACE_IDS } from '../data/races';
import { chance, randInt } from '../rng';

/**
 * Composition des vagues de survie. Tout est calculé à partir de la configuration de partie et du numéro de
 * vague, sans toucher à l'état : l'interface peut demander un aperçu autant de fois qu'elle veut.
 */

type Troop = Exclude<ShopRole, 'champion'>;

interface Theme {
  name: LText;
  hint: LText;
  /** Part du budget donnée à chaque type de troupe. */
  mix: Partial<Record<Troop, number>>;
  /** Correction de budget des compositions qui valent plus que la somme de leurs prix. */
  tune?: number;
  /** Nombre de groupes, 1 = tout le monde d'un coup. */
  squads: number;
}

const L = (fr: string, en: string): LText => ({ fr, en });

const WARMUP: Theme = {
  name: L('Échauffement', 'Warm-Up'),
  hint: L('Quelques gourdins, histoire de se dérouiller.', 'A few clubs, just to limber up.'),
  mix: { melee: 1 }, squads: 1,
};

/** Vagues que chaque race fait mieux que les autres. */
const SIGNATURE: Record<RaceId, Theme> = {
  humans: {
    name: L('Défilé de la Coalition', 'Coalition Parade'),
    hint: L('Côte à côte, ils sont plus solides. Casse les rangs.', 'Tougher side by side. Break their ranks.'),
    mix: { melee: 0.35, ranged: 0.45, heavy: 0.2 }, squads: 2,
  },
  reptiles: {
    name: L('Sortie scolaire du vivarium', 'Reptile House Field Trip'),
    hint: L('Ça régénère et les tirs ricochent sur leurs écailles. Tape fort, tape vite.', 'They regenerate and shots bounce off their scales. Hit hard, hit fast.'),
    mix: { fast: 0.4, melee: 0.35, special: 0.25 }, squads: 2,
  },
  machines: {
    name: L('Rappel de produits défectueux', 'Product Recall'),
    hint: L('Blindés, et ils explosent en mourant. Marteaux et énergie conseillés.', 'Armored, and they blow up when they die. Hammers and energy advised.'),
    mix: { heavy: 0.45, melee: 0.35, ranged: 0.2 }, squads: 2,
  },
  undead: {
    name: L('Marée refroidie', 'Late Rush Hour'),
    hint: L('Un sur quatre se relève. Tape deux fois.', 'One in four gets back up. Hit twice.'),
    mix: { melee: 0.65, ranged: 0.2, special: 0.15 }, squads: 3,
  },
};

const EARLY: Theme[] = [
  {
    name: L('Ruée des soldes', 'Sale Day Stampede'),
    hint: L('Rapides, et ils visent tes tireurs. Mets du solide devant.', 'Fast, and they want your shooters. Put something sturdy up front.'),
    mix: { fast: 0.75, melee: 0.25 }, squads: 1,
  },
  {
    name: L('Boîtes de conserve', 'Canned Goods'),
    hint: L('Beaucoup de blindage : sors les marteaux et l\'énergie.', 'Lots of armor: bring out hammers and energy.'),
    mix: { heavy: 0.75, melee: 0.25 }, squads: 1,
  },
  {
    name: L('Stand de tir', 'Shooting Gallery'),
    hint: L('Des tireurs en pagaille. Les rapides adorent ça.', 'Shooters galore. Fast units love those.'),
    mix: { ranged: 0.7, melee: 0.3 }, squads: 2,
  },
  {
    name: L('Kermesse de la mandale', 'Village Slapfest'),
    hint: L('Nombreux et serrés : les attaques de zone vont se régaler.', 'Many, and tightly packed: area attacks will feast.'),
    mix: { melee: 1 }, squads: 2,
  },
  {
    name: L('Buffet à volonté', 'All-You-Can-Beat Buffet'),
    hint: L('Un peu de tout. Prévois une armée équilibrée.', 'A bit of everything. Bring a balanced army.'),
    mix: { melee: 0.3, ranged: 0.3, heavy: 0.25, special: 0.15 }, tune: 0.8, squads: 2,
  },
];
const LATE: Theme[] = [
  ...EARLY,
  {
    name: L('Convoi exceptionnel', 'Oversize Load'),
    hint: L('Un géant et ses admirateurs. Il faut de quoi percer le blindage.', 'A giant and its fan club. Bring armor piercers.'),
    mix: { giant: 0.5, melee: 0.3, ranged: 0.2 }, tune: 0.8, squads: 1,
  },
  {
    name: L('Visite médicale', 'House Call'),
    hint: L('Leurs spécialistes sont pénibles mais fragiles. Va les chercher derrière.', 'Their specialists are a pain, but fragile. Reach the back row.'),
    mix: { special: 0.35, heavy: 0.3, melee: 0.35 }, tune: 0.8, squads: 2,
  },
];

const BOSS: Record<RaceId, { name: LText; champion: LText; giant: LText }> = {
  humans: {
    name: L('La direction se déplace', 'Management Drops By'),
    champion: L('J\'ai un plan : toi, par terre.', 'I have a plan: you, on the floor.'),
    giant: L('Attention, véhicule large. Très large.', 'Caution, wide load. Very wide.'),
  },
  reptiles: {
    name: L('Le gros lézard a faim', 'The Big Lizard Is Hungry'),
    champion: L('On m\'a parlé d\'un buffet. C\'est vous, le buffet ?', 'Somebody mentioned a buffet. Are you the buffet?'),
    giant: L('GROAAAR. (Traduction : « Bonjour. »)', 'ROOOAR. (Translation: "Hello.")'),
  },
  machines: {
    name: L('Contrôle technique', 'Safety Inspection'),
    champion: L('Bip. Livraison de mandales. Signez ici.', 'Beep. Knuckle delivery. Please sign here.'),
    giant: L('Bip. Défaut constaté : vous êtes debout.', 'Beep. Fault detected: you are still standing.'),
  },
  undead: {
    name: L('Le patron sort du cercueil', 'The Boss Left His Coffin'),
    champion: L('Vous faites un bruit à réveiller les morts. Résultat : me voilà.', 'You are loud enough to wake the dead. Well, here I am.'),
    giant: L('J\'étais mort. Maintenant, je suis mort de rire.', 'I used to be dead. Now I am dead serious.'),
  },
};
const BOSS_HINT = L('Un boss à la vie énorme et son escorte. Garde tes pouvoirs pour lui.', 'A boss with a huge health bar, plus an escort. Save your powers.');

export const BOSS_EVERY = 5;

/** Première vague de chaque âge, comptée depuis l'âge de départ de la partie. */
const AGE_FROM = [1, 4, 7, 10, 14, 18];

export interface WaveUnit {
  def: string;
  level: number;
  count: number;
}
export interface Wave {
  n: number;
  age: AgeId;
  race: RaceId;
  theme: LText;
  hint: LText;
  units: WaveUnit[];
  squads: number;
  boss: { def: string; level: number; hp: number; dmg: number; size: number; taunt: LText } | null;
  /** Bonus de PV et de dégâts quand la vague serait trop nombreuse pour l'écran : 0.2 = +20 %. */
  fury: number;
  /** Or versé à chaque joueur debout si la vague est repoussée. */
  reward: number;
}

/** Âge fractionnaire de la vague : 1,5 = à mi-chemin entre le deuxième et le troisième âge. */
function ageCurve(config: MatchConfig, n: number): number {
  const at = 1 + (n - 1) * (config.pace === 'fast' ? 1.25 : config.pace === 'epic' ? 0.85 : 1);
  let i = 0;
  while (i < AGE_FROM.length - 1 && at >= AGE_FROM[i + 1]!) i++;
  const from = AGE_FROM[i]!;
  const next = AGE_FROM[i + 1] ?? from + 5;
  return Math.min(config.maxAge, config.startAge + Math.min(i + 0.99, i + (at - from) / (next - from)));
}

/**
 * Force de la vague pour un joueur seul, en « troupes de mêlée de l'âge en cours ». Mesurée en jouant : la courbe
 * suit d'abord l'économie d'un bon joueur, puis dépasse ce que la population maximale permet d'aligner.
 */
function strength(n: number): number {
  let q = 3;
  for (let k = 1; k < n; k++) q *= k < 5 ? 1.27 : k < 10 ? 1.36 : k < 15 ? 1.28 : k < 20 ? 1.15 : 1.075;
  return q;
}

/** Valeur en or de la vague pour un joueur seul. */
function budget(config: MatchConfig, n: number): number {
  const t = ageCurve(config, n);
  const i = Math.floor(t);
  const a = AGES[i]!.costMul;
  const b = AGES[Math.min(5, i + 1)]!.costMul;
  // Une horde qui vient de changer d'âge est mieux équipée que ses adversaires : elle vient moins nombreuse.
  const fresh = i === config.startAge ? 1 : 0.85 + 0.15 * (t - i);
  return 50 * (a + (b - a) * (t - i)) * fresh * strength(n) * PACE[config.pace].economy;
}

/**
 * Face à 2 ou 3 joueurs. Au début, ils ont autant d'économies que de bases ; ensuite, la population par joueur baisse
 * et une équipe ne pèse plus que la moitié en plus. [première vague, vague 18 et suivantes]
 */
const TEAM = [[1, 1], [1, 1], [1.6, 1.25], [2.2, 1.5]] as const;
function teamFactor(allies: number, n: number): number {
  const [early, late] = TEAM[allies]!;
  return early + (late - early) * Math.min(1, (n - 1) / 17);
}
/** Taille maximale d'une vague selon le nombre d'alliés debout : au-delà, la horde gagne en fureur, pas en nombre. */
const CROWD = [40, 40, 56, 70];

function shuffled<T>(list: readonly T[], seed: number): T[] {
  const r = { rng: seed >>> 0 };
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(r, i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Thème de la vague : par groupe de cinq, une spécialité de race, trois thèmes tirés d'un sac, un boss. */
function themeOf(seed: number, n: number, race: RaceId): Theme {
  if (n === 1) return WARMUP;
  const block = Math.floor((n - 1) / BOSS_EVERY);
  const pos = (n - 1) % BOSS_EVERY;
  if (pos === 1) return SIGNATURE[race];
  const g = (block === 0 ? 0 : 2 + (block - 1) * 3) + (pos === 0 ? 0 : pos - (block === 0 ? 2 : 1));
  if (g < EARLY.length) return shuffled(EARLY, seed + 11)[g]!;
  const k = g - EARLY.length;
  return shuffled(LATE, seed + 23 + Math.floor(k / LATE.length))[k % LATE.length]!;
}

/** Vague numéro n (à partir de 1) face à `allies` joueurs encore debout. */
export function buildWave(config: MatchConfig, n: number, allies: number): Wave {
  const team = Math.min(3, Math.max(1, allies));
  const seed = Math.imul(config.seed ^ 0x5bd1e995, 0x01000193) >>> 0;
  const r = { rng: (seed + Math.imul(n, 0x6d2b79f5)) >>> 0 };
  const order = shuffled(RACE_IDS, seed);
  const race = order[(n - 1 + Math.floor((n - 1) / 4)) % 4]!;
  const isBoss = n % BOSS_EVERY === 0;
  const age = Math.floor(ageCurve(config, n)) as AgeId;
  const solo = budget(config, n);
  const level = Math.min(5, 1 + Math.max(0, n - 7) / 6);
  const chief = order[(n / BOSS_EVERY - 1) % 4]!;
  const theme: Theme = isBoss
    ? { name: BOSS[chief].name, hint: BOSS_HINT, mix: { melee: 0.45, ranged: 0.35, heavy: 0.2 }, squads: 1 }
    : themeOf(seed, n, race);

  // Une vague sur trois environ mélange deux peuples, une fois les présentations faites.
  const guest = order[(order.indexOf(race) + 1 + randInt(r, 3)) % 4]!;
  const blend = n > 4 && chance(r, theme === EARLY[4] ? 1 : 0.3);
  const roles = (['giant', 'heavy', 'special', 'fast', 'ranged', 'melee'] as const).filter((q) => theme.mix[q]);
  const cast = roles.map((role, i) => {
    const def = unitFor(blend && i % 2 === 1 ? guest : race, age, role);
    return { def, price: def.cost * (1 + 0.18 * (level - 1)), share: theme.mix[role]! * (isBoss ? 0.45 : 1) };
  });
  // Un géant et ses admirateurs, pas une colonne de géants : ce qui n'est pas dépensé passe au rôle suivant.
  const giants = 1 + Math.floor(n / 25);
  const hire = (sum: number): number[] => {
    let left = 0;
    return cast.map(({ def, price, share }, i) => {
      left += sum * share;
      const want = i === cast.length - 1 ? Math.max(1, Math.round(left / price)) : Math.floor(left / price);
      const count = def.role === 'giant' ? Math.min(giants, want) : want;
      left -= count * price;
      return count;
    });
  };
  let total = solo * (theme.tune ?? 1) * teamFactor(team, n);
  const fury = Math.max(0, hire(total).reduce((a, b) => a + b, 0) / CROWD[team]! - 1);
  total /= 1 + fury;

  const units: WaveUnit[] = [];
  hire(total).forEach((count, i) => {
    const { def } = cast[i]!;
    // Niveau 2,4 = quatre vétérans de niveau 3 pour six de niveau 2.
    const low = Math.floor(level);
    const high = Math.round(count * (level - low));
    if (count > high) units.push({ def: def.id, level: low, count: count - high });
    if (high > 0) units.push({ def: def.id, level: low + 1, count: high });
  });

  let boss: Wave['boss'] = null;
  if (isBoss) {
    const champion = (n / BOSS_EVERY) % 2 === 1;
    const def = champion ? CHAMPIONS[chief] : unitFor(chief, age, 'giant');
    const price = champion ? def.cost * AGES[age]!.costMul : def.cost;
    // Ses PV suivent la force de la vague, donc le nombre de joueurs.
    boss = {
      def: def.id, level: Math.floor(level), hp: Math.max(0.8, Math.min(8, (0.55 * total) / price)), dmg: Math.min(1.5, 0.15 + 0.06 * n),
      size: champion ? 1.45 : 1.25, taunt: champion ? BOSS[chief].champion : BOSS[chief].giant,
    };
  }
  return {
    n, age, race, theme: theme.name, hint: theme.hint, units, squads: Math.min(theme.squads, n < 4 ? 1 : 3), boss, fury,
    reward: Math.round((40 + (0.12 * solo * (isBoss ? 1.7 : 1)) / (1 + fury)) / 5) * 5,
  };
}
