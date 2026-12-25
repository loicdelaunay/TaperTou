import {
  RACE_IDS, TICK_RATE, missionStars,
  type Difficulty, type LText, type PlayerState, type RaceId, type SimState,
} from '../sim/index';
import type { Profile } from './contracts';
import { DEFAULT_PROFILE } from './defaults';
import type { MatchResult } from './store';

/**
 * Règles du profil : expérience, niveaux, titres, couleurs et étoiles de campagne. Que des fonctions pures.
 * Rien ici ne donne le moindre avantage en combat : on gagne de quoi frimer, pas de quoi gagner.
 *
 * À la fin d'une partie, l'application fait :
 *   const { profile: next, result: r } = settleMatch(profile.value, session.state, session.me);
 */

/* ───────────────────────── Niveaux ───────────────────────── */

/** XP à gagner pour passer du niveau n au suivant : une partie au début, trois ou quatre vers le niveau 15. */
export const levelCost = (level: number): number => 150 + 50 * level;

export interface LevelInfo {
  level: number;
  /** XP acquise dans ce niveau, et XP qu'il demande. */
  into: number;
  need: number;
}

export function levelInfo(xp: number): LevelInfo {
  let level = 1;
  let into = Math.max(0, Math.floor(xp));
  while (into >= levelCost(level)) into -= levelCost(level++);
  return { level, into, need: levelCost(level) };
}
export const levelOf = (xp: number): number => levelInfo(xp).level;

/**
 * Valeurs d'XP que la jauge affiche l'une après l'autre, de `from` à `to`. À chaque niveau franchi, elle se remplit puis repart
 * de zéro : allée droit au but, elle reculerait sous les yeux d'un joueur qui vient de progresser.
 */
export function xpStops(from: number, to: number): number[] {
  const stops = [from];
  let at = from;
  for (;;) {
    const { into, need } = levelInfo(at);
    const next = at + need - into;
    if (next > to) break;
    stops.push(next - 1, next);
    at = next;
  }
  if (at !== to) stops.push(to);
  return stops;
}

/* ───────────────────────── Couleurs ───────────────────────── */

/** Même ordre que PLAYER_COLORS. `level` : niveau à partir duquel on peut choisir cette couleur. */
export const COLORS: readonly { name: LText; level: number }[] = [
  { name: { fr: 'Bleu piscine', en: 'Pool blue' }, level: 1 },
  { name: { fr: 'Menthe', en: 'Mint' }, level: 1 },
  { name: { fr: 'Lavande', en: 'Lavender' }, level: 1 },
  { name: { fr: 'Rouge rideau', en: 'Curtain red' }, level: 1 },
  { name: { fr: 'Moutarde', en: 'Mustard' }, level: 1 },
  { name: { fr: 'Rose bonbon', en: 'Candy pink' }, level: 1 },
  { name: { fr: 'Citron vert', en: 'Lime' }, level: 3 },
  { name: { fr: 'Glaçon', en: 'Ice cube' }, level: 16 },
  { name: { fr: 'Raisin', en: 'Grape' }, level: 9 },
  { name: { fr: 'Carotte', en: 'Carrot' }, level: 5 },
  { name: { fr: 'Poussin', en: 'Chick yellow' }, level: 7 },
  { name: { fr: 'Tomate', en: 'Tomato' }, level: 12 },
];
export const colorOpen = (color: number, level: number): boolean => level >= (COLORS[color]?.level ?? Infinity);

/** Peuple le plus joué : il pose pour le portrait et ouvre les salons. Les Humains tant qu'on n'a rien joué. */
export const favouriteRace = (p: Profile): RaceId =>
  RACE_IDS.reduce((best, r) => ((p.stats.byRace[r]?.games ?? 0) > (p.stats.byRace[best]?.games ?? 0) ? r : best), RACE_IDS[0]!);

/* ───────────────────────── Ce qui compte dans une partie ───────────────────────── */

export interface Feat {
  mode: SimState['config']['mode'];
  race: RaceId;
  /** true gagné, false perdu, null égalité ou survie (on y tombe toujours, seule la vague compte). */
  won: boolean | null;
  minutes: number;
  kills: number;
  losses: number;
  crits: number;
  ricochets: number;
  parries: number;
  powers: number;
  /** Changements d'âge pendant la partie. */
  ages: number;
  gold: number;
  spent: number;
  /** PV de la base à la fin, 0..1. */
  base: number;
  best: { kills: number; level: number };
  waves: number;
  stars: number;
  mutators: number;
  /** Difficulté moyenne du camp d'en face, 1 = normale. Un humain compte comme une IA difficile. */
  challenge: number;
  /** IA brutales en face. */
  brutes: number;
  /** Humains dans la partie, soi compris. */
  humans: number;
}

const CHALLENGE: Record<Difficulty, number> = { easy: 0.6, normal: 1, hard: 1.3, brutal: 1.6 };

function weigh(p: PlayerState): number {
  return p.controller.kind === 'ai' ? CHALLENGE[p.controller.difficulty] : p.controller.kind === 'human' ? 1.3 : 1;
}

/** Durée de la partie, en secondes. Après le coup final, la simulation tourne encore le temps que le rideau tombe. */
export const played = (s: SimState): number => (s.endTick >= 0 ? s.endTick : s.tick) / TICK_RATE;

/** Bilan du joueur `me`, ou null s'il n'y a rien à compter : spectateur, ou partie quittée en route. */
export function featOf(s: SimState, me: number): Feat | null {
  const p = s.players[me];
  // Éliminé avant ses alliés, on a le droit de partir : la partie compte comme perdue. En survie, on finit toujours par
  // tomber : les vagues repoussées restent acquises à qui s'arrête avant.
  if (!p || (s.winner === null && p.alive && !s.survival?.cleared)) return null;
  const foes = s.players.filter((q) => q.team !== p.team);
  const mode = s.config.mode;
  return {
    mode, race: p.race,
    won: mode === 'survival' || s.winner === -1 ? null : s.winner === p.team,
    minutes: played(s) / 60,
    kills: p.stats.kills, losses: p.stats.losses, crits: p.stats.crits, ricochets: p.stats.ricochets, parries: p.stats.parries,
    powers: p.stats.powers, ages: p.stats.ageAt.filter((t) => t > 0).length,
    gold: p.gold, spent: p.stats.goldSpent,
    base: p.base.maxHp > 0 ? Math.max(0, p.base.hp) / p.base.maxHp : 0,
    best: { kills: p.stats.bestUnit.kills, level: p.stats.bestUnit.level },
    waves: s.survival?.cleared ?? 0,
    stars: missionStars(s),
    mutators: s.config.mutators.length,
    challenge: foes.length ? foes.reduce((n, q) => n + weigh(q), 0) / foes.length : 1,
    brutes: foes.filter((q) => q.controller.kind === 'ai' && q.controller.difficulty === 'brutal').length,
    humans: s.players.filter((q) => q.controller.kind === 'human').length,
  };
}

/* ───────────────────────── XP d'une partie ───────────────────────── */

export type XpWhy = 'time' | 'kills' | 'ages' | 'win' | 'waves' | 'stars';
export interface XpLine {
  why: XpWhy;
  xp: number;
}

/** En dessous, la partie est trop courte pour être honnête : ni XP, ni exploit. Abandonner en boucle ne rapporte rien. */
const SERIOUS_MINUTES = 1;

/** Détail de l'XP gagnée, à afficher ligne par ligne. Une partie de quinze minutes rapporte 200 à 400 XP, selon l'issue. */
export function xpLines(f: Feat | null): XpLine[] {
  if (!f || f.minutes < SERIOUS_MINUTES) return [];
  const lines: XpLine[] = [
    { why: 'time', xp: Math.round(8 * Math.min(30, f.minutes)) },
    { why: 'kills', xp: Math.round(5 * Math.sqrt(f.kills)) },
    { why: 'ages', xp: 12 * f.ages },
    { why: 'waves', xp: 10 * f.waves + 25 * Math.floor(f.waves / 5) },
    { why: 'stars', xp: 50 * f.stars },
    { why: 'win', xp: f.won && f.mode === 'skirmish' ? Math.round(100 * f.challenge) : 0 },
  ];
  return lines.filter((l) => l.xp > 0);
}
export const matchXp = (f: Feat | null): number => xpLines(f).reduce((n, l) => n + l.xp, 0);

/* ───────────────────────── Titres ───────────────────────── */

export interface TitleDef {
  id: string;
  name: LText;
  /** Condition, en clair. */
  how: LText;
  /** Compteur du profil, avec sa cible : on peut montrer la progression. */
  goal?: { of: (p: Profile) => number; to: number };
  /** Exploit d'une seule partie. */
  feat?: (f: Feat) => boolean;
}

const wins = (p: Profile, race: RaceId): number => p.stats.byRace[race]?.wins ?? 0;
const stars = (p: Profile): number => Object.values(p.missions).reduce((n, k) => n + k, 0);

/** L'ordre est celui de l'affichage : des plus accessibles aux plus tordus, par famille. */
export const TITLES: readonly TitleDef[] = [
  { id: 'rookie', name: { fr: 'Figurant', en: 'Background Extra' }, how: { fr: 'Offert avec le costume.', en: 'Comes with the costume.' }, goal: { of: () => 1, to: 1 } },
  // Victoires
  { id: 'firstWin', name: { fr: 'Vedette d\'un soir', en: 'One-Night Star' }, how: { fr: 'Gagne une partie', en: 'Win a match' }, goal: { of: (p) => p.stats.wins, to: 1 } },
  { id: 'slugger', name: { fr: 'Cogneur diplômé', en: 'Certified Slugger' }, how: { fr: 'Gagne 10 parties', en: 'Win 10 matches' }, goal: { of: (p) => p.stats.wins, to: 10 } },
  { id: 'legend', name: { fr: 'Légende en carton', en: 'Cardboard Legend' }, how: { fr: 'Gagne 50 parties', en: 'Win 50 matches' }, goal: { of: (p) => p.stats.wins, to: 50 } },
  { id: 'goodSport', name: { fr: 'Bon perdant', en: 'Good Sport' }, how: { fr: 'Perds une partie', en: 'Lose a match' }, feat: (f) => f.won === false },
  // Niveaux
  { id: 'headliner', name: { fr: 'Tête d\'affiche', en: 'Headliner' }, how: { fr: 'Atteins le niveau 10', en: 'Reach level 10' }, goal: { of: (p) => levelOf(p.xp), to: 10 } },
  { id: 'monster', name: { fr: 'Monstre sacré', en: 'National Treasure' }, how: { fr: 'Atteins le niveau 25', en: 'Reach level 25' }, goal: { of: (p) => levelOf(p.xp), to: 25 } },
  // Cumuls
  { id: 'shredder', name: { fr: 'Broyeur de papier', en: 'Paper Shredder' }, how: { fr: 'Abats 1 000 ennemis', en: 'Take down 1,000 enemies' }, goal: { of: (p) => p.stats.kills, to: 1000 } },
  { id: 'recycler', name: { fr: 'Chef du recyclage', en: 'Head of Recycling' }, how: { fr: 'Abats 10 000 ennemis', en: 'Take down 10,000 enemies' }, goal: { of: (p) => p.stats.kills, to: 10000 } },
  { id: 'confetti', name: { fr: 'Fournisseur de confettis', en: 'Confetti Supplier' }, how: { fr: 'Perds 1 000 troupes', en: 'Lose 1,000 troops' }, goal: { of: (p) => p.stats.losses, to: 1000 } },
  { id: 'critic', name: { fr: 'Critique de théâtre', en: 'Theater Critic' }, how: { fr: 'Place 1 000 coups critiques', en: 'Land 1,000 critical hits' }, goal: { of: (p) => p.stats.crits, to: 1000 } },
  { id: 'billiards', name: { fr: 'As du billard', en: 'Pool Shark' }, how: { fr: 'Fais rebondir 1 000 tirs sur tes troupes', en: 'Bounce 1,000 shots off your troops' }, goal: { of: (p) => p.stats.ricochets, to: 1000 } },
  { id: 'ancient', name: { fr: 'Vieux de la vieille', en: 'Older Than Dirt' }, how: { fr: 'Change d\'âge 50 fois', en: 'Move on to a new age 50 times' }, goal: { of: (p) => p.stats.ages, to: 50 } },
  // Peuples
  { id: 'penGeneral', name: { fr: 'Général de bureau', en: 'Desk General' }, how: { fr: 'Gagne 5 parties avec les Humains', en: 'Win 5 matches as the Humans' }, goal: { of: (p) => wins(p, 'humans'), to: 5 } },
  { id: 'coldBlood', name: { fr: 'Peau de vache en croco', en: 'Thick-Skinned' }, how: { fr: 'Gagne 5 parties avec les Reptiliens', en: 'Win 5 matches as the Reptilians' }, goal: { of: (p) => wins(p, 'reptiles'), to: 5 } },
  { id: 'service', name: { fr: 'Service après-baffe', en: 'Customer Disservice' }, how: { fr: 'Gagne 5 parties avec les Machines', en: 'Win 5 matches as the Machines' }, goal: { of: (p) => wins(p, 'machines'), to: 5 } },
  { id: 'nightOwl', name: { fr: 'Lève-tard professionnel', en: 'Late Riser' }, how: { fr: 'Gagne 5 parties avec les Morts-vivants', en: 'Win 5 matches as the Undead' }, goal: { of: (p) => wins(p, 'undead'), to: 5 } },
  { id: 'polyglot', name: { fr: 'Polyglotte de la mandale', en: 'Fluent in Fist' }, how: { fr: 'Gagne avec les quatre peuples', en: 'Win with all four peoples' }, goal: { of: (p) => RACE_IDS.filter((r) => wins(p, r) > 0).length, to: 4 } },
  // Survie
  { id: 'bouncer', name: { fr: 'Videur en chef', en: 'Head Bouncer' }, how: { fr: 'Repousse 10 vagues en Survie', en: 'Repel 10 waves in Survival' }, goal: { of: (p) => p.stats.bestWave, to: 10 } },
  { id: 'loadBearing', name: { fr: 'Mur porteur', en: 'Load-Bearing Wall' }, how: { fr: 'Repousse 20 vagues en Survie', en: 'Repel 20 waves in Survival' }, goal: { of: (p) => p.stats.bestWave, to: 20 } },
  { id: 'sleepless', name: { fr: 'Insomniaque assermenté', en: 'Sworn Insomniac' }, how: { fr: 'Repousse 30 vagues en Survie', en: 'Repel 30 waves in Survival' }, goal: { of: (p) => p.stats.bestWave, to: 30 } },
  // Campagne
  { id: 'onTour', name: { fr: 'Artiste en tournée', en: 'Touring Artist' }, how: { fr: 'Réussis 6 missions', en: 'Complete 6 missions' }, goal: { of: (p) => Object.keys(p.missions).length, to: 6 } },
  { id: 'soldOut', name: { fr: 'À guichets fermés', en: 'Sold Out' }, how: { fr: 'Réussis les 12 missions', en: 'Complete all 12 missions' }, goal: { of: (p) => Object.keys(p.missions).length, to: 12 } },
  // Trente-six chandelles : 12 missions à 3 étoiles.
  { id: 'candles', name: { fr: 'Trente-six chandelles', en: 'Seeing Stars' }, how: { fr: 'Décroche les 36 étoiles de la campagne', en: 'Earn all 36 campaign stars' }, goal: { of: stars, to: 36 } },
  // Exploits d'une partie
  { id: 'tamer', name: { fr: 'Dompteur de brutes', en: 'Brute Tamer' }, how: { fr: 'Bats une IA brutale', en: 'Beat a Brutal AI' }, feat: (f) => f.won === true && f.brutes > 0 },
  { id: 'lastTrain', name: { fr: 'J\'ai un train à prendre', en: 'Got a Train to Catch' }, how: { fr: 'Gagne en moins de 6 minutes', en: 'Win in under 6 minutes' }, feat: (f) => f.won === true && f.mode === 'skirmish' && f.minutes < 6 && f.challenge >= 1 },
  { id: 'feuilleton', name: { fr: 'Feuilleton de l\'été', en: 'Season Finale' }, how: { fr: 'Joue une partie de plus de 30 minutes', en: 'Play a match longer than 30 minutes' }, feat: (f) => f.minutes >= 30 },
  { id: 'spotless', name: { fr: 'Pas un pli', en: 'Not a Crease' }, how: { fr: 'Gagne sans que ta base soit abîmée', en: 'Win with your base in mint condition' }, feat: (f) => f.won === true && f.base >= 0.99 },
  { id: 'taped', name: { fr: 'Tenu par le scotch', en: 'Held Together by Tape' }, how: { fr: 'Gagne avec une base à moins de 15 % de PV', en: 'Win with your base below 15% HP' }, feat: (f) => f.won === true && f.base > 0 && f.base < 0.15 },
  { id: 'handmade', name: { fr: 'Fait main', en: 'Handmade' }, how: { fr: 'Gagne une escarmouche sans lancer de pouvoir', en: 'Win a skirmish without casting a power' }, feat: (f) => f.won === true && f.mode === 'skirmish' && f.powers === 0 },
  { id: 'weather', name: { fr: 'Bulletin météo', en: 'Weather Warning' }, how: { fr: 'Lance 20 pouvoirs en une partie', en: 'Cast 20 powers in one match' }, feat: (f) => f.powers >= 20 },
  { id: 'agent', name: { fr: 'Agent de star', en: 'Talent Agent' }, how: { fr: 'Fais gagner 5 étoiles à une troupe', en: 'Raise a unit to 5 stars' }, feat: (f) => f.best.level >= 5 },
  { id: 'velvet', name: { fr: 'Parle à ma main', en: 'Talk to the Hand' }, how: { fr: 'Pare 40 coups en une partie', en: 'Parry 40 hits in one match' }, feat: (f) => f.parries >= 40 },
  { id: 'richLoser', name: { fr: 'Le plus riche du cimetière', en: 'Richest in the Graveyard' }, how: { fr: 'Perds avec 10 000 pièces d\'or en caisse', en: 'Lose with 10,000 gold in the bank' }, feat: (f) => f.won === false && f.gold >= 10_000 },
  { id: 'trouble', name: { fr: 'Collectionneur d\'ennuis', en: 'Trouble Collector' }, how: { fr: 'Gagne une escarmouche avec 4 défis actifs', en: 'Win a skirmish with 4 challenges on' }, feat: (f) => f.won === true && f.mode === 'skirmish' && f.mutators >= 4 },
  { id: 'social', name: { fr: 'Bête de scène', en: 'Party Animal' }, how: { fr: 'Joue une partie avec un autre humain', en: 'Play a match with another human' }, feat: (f) => f.humans >= 2 },
];
const BY_ID = new Map(TITLES.map((t) => [t.id, t]));

/**
 * Texte d'un titre. Dans une partie, `PlayerSetup.title` transporte l'identifiant, pas le texte : chacun lit ainsi
 * les titres des autres dans sa langue. Un titre inconnu (version plus récente) s'affiche tel quel.
 */
export const titleText = (id: string): LText => BY_ID.get(id)?.name ?? { fr: id, en: id };

/** Avancement d'un titre, null pour un exploit d'une seule partie. */
export function titleProgress(t: TitleDef, p: Profile): { done: number; to: number } | null {
  return t.goal ? { done: Math.min(t.goal.to, t.goal.of(p)), to: t.goal.to } : null;
}

/** Titres nouvellement mérités, d'après le profil à jour et la partie qui vient de finir. */
export function newTitles(p: Profile, f: Feat | null): string[] {
  return TITLES
    .filter((t) => !p.unlockedTitles.includes(t.id) && (t.goal ? t.goal.of(p) >= t.goal.to : f !== null && f.minutes >= SERIOUS_MINUTES && t.feat!(f)))
    .map((t) => t.id);
}

/* ───────────────────────── Campagne ───────────────────────── */

/** Une mission s'ouvre quand la précédente de la tournée est réussie. `route` : identifiants dans l'ordre. */
export function missionOpen(p: Profile, route: readonly string[], id: string): boolean {
  const i = route.indexOf(id);
  return i === 0 || (i > 0 && (id in p.missions || route[i - 1]! in p.missions));
}
export const campaignStars = stars;

/* ───────────────────────── Fin de partie ───────────────────────── */

/** Récompense de couleur dans MatchResult.unlocked ; toute autre valeur est un identifiant de titre. */
export const colorReward = (color: number): string => `color:${color}`;
export const rewardColor = (reward: string): number | null => (reward.startsWith('color:') ? Number(reward.slice(6)) : null);

/** Range une partie terminée dans le profil. Ne modifie pas celui qu'on lui donne. */
export function settleMatch(before: Profile, state: SimState, me: number): { profile: Profile; result: MatchResult } {
  const f = featOf(state, me);
  const xp = matchXp(f);
  const levelBefore = levelOf(before.xp);
  const p = structuredClone(before);
  p.xp += xp;
  if (f) {
    const s = p.stats;
    s.games++;
    s.kills += f.kills;
    s.losses += f.losses;
    s.crits += f.crits;
    s.ricochets += f.ricochets;
    s.ages += f.ages;
    s.bestWave = Math.max(s.bestWave, f.waves);
    if (f.won) s.wins++;
    // La survie finit toujours par une chute : la compter fausserait le taux de victoire.
    if (f.mode !== 'survival') {
      const r = (s.byRace[f.race] ??= { games: 0, wins: 0 });
      r.games++;
      if (f.won) r.wins++;
    }
    const mission = state.campaign?.missionId;
    if (mission && f.stars > 0) {
      p.missions[mission] = Math.max(p.missions[mission] ?? 0, f.stars);
      p.tutorialDone ||= mission === 'humans_1';
    }
  }
  const levelAfter = levelOf(p.xp);
  const titles = newTitles(p, f);
  p.unlockedTitles.push(...titles);
  const colors = COLORS.flatMap((c, i) => (c.level > levelBefore && c.level <= levelAfter ? [colorReward(i)] : []));
  return {
    profile: p,
    result: { config: state.config, state, me, won: f?.won ?? null, xp, levelBefore, levelAfter, unlocked: [...titles, ...colors] },
  };
}

/* ───────────────────────── Un joueur, plusieurs appareils ───────────────────────── */

const count = (x: unknown, max = 1e9): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(0, Math.floor(x))) : 0);
const record = (x: unknown): [string, unknown][] => (typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.entries(x).slice(0, 200) : []);
/** Un identifiant du jeu, et rien que JavaScript comprendrait autrement. */
const word = (x: unknown): x is string => typeof x === 'string' && /^[a-z][\w-]{0,39}$/i.test(x) && !(x in {});

/** Un profil venu d'ailleurs, relu champ par champ : ce qui manque prend sa valeur de départ. */
export function readProfile(raw: unknown): Profile {
  const p = structuredClone(DEFAULT_PROFILE);
  const from = new Map(record(raw));
  const stats = new Map(record(from.get('stats')));
  const name = from.get('name');
  if (typeof name === 'string') p.name = [...name.replace(/\p{C}/gu, '').trim()].slice(0, 20).join('').trim();
  p.xp = count(from.get('xp'));
  const color = count(from.get('color'));
  if (colorOpen(color, levelOf(p.xp))) p.color = color;
  for (const k of ['games', 'wins', 'kills', 'losses', 'ages', 'crits', 'ricochets', 'bestWave'] as const) p.stats[k] = count(stats.get(k));
  for (const [race, r] of record(stats.get('byRace'))) {
    const of = new Map(record(r));
    if (word(race)) p.stats.byRace[race] = { games: count(of.get('games')), wins: count(of.get('wins')) };
  }
  const titles = from.get('unlockedTitles');
  if (Array.isArray(titles)) p.unlockedTitles = [...new Set([...p.unlockedTitles, ...titles.slice(0, 200).filter(word)])];
  const title = from.get('title');
  if (word(title) && p.unlockedTitles.includes(title)) p.title = title;
  for (const [id, n] of record(from.get('missions'))) if (word(id) && count(n) > 0) p.missions[id] = count(n, 3);
  p.tutorialDone = from.get('tutorialDone') === true;
  return p;
}

/**
 * Réunit deux profils d'un même joueur. `base` est leur dernier point commun : ce que `mine` a gagné depuis s'ajoute à `theirs`. Deux
 * parties jouées hors ligne sur deux appareils comptent donc toutes les deux. Nom, titre et couleur : le dernier changement d'ici l'emporte.
 */
export function mergeProfiles(base: Profile, mine: Profile, theirs: Profile): Profile {
  const plus = (b = 0, m = 0, t = 0): number => t + Math.max(0, m - b);
  const [b, m, t] = [base.stats, mine.stats, theirs.stats];
  const p = structuredClone(theirs);
  p.xp = plus(base.xp, mine.xp, theirs.xp);
  for (const k of ['games', 'wins', 'kills', 'losses', 'ages', 'crits', 'ricochets'] as const) p.stats[k] = plus(b[k], m[k], t[k]);
  p.stats.bestWave = Math.max(m.bestWave, t.bestWave);
  for (const [race, r] of Object.entries(m.byRace)) {
    const [x, y] = [b.byRace[race], t.byRace[race]];
    p.stats.byRace[race] = { games: plus(x?.games, r.games, y?.games), wins: plus(x?.wins, r.wins, y?.wins) };
  }
  p.unlockedTitles = [...new Set([...theirs.unlockedTitles, ...mine.unlockedTitles])];
  for (const [id, n] of Object.entries(mine.missions)) p.missions[id] = Math.max(n, theirs.missions[id] ?? 0);
  p.tutorialDone = mine.tutorialDone || theirs.tutorialDone;
  if (mine.name && mine.name !== base.name) p.name = mine.name;
  if (mine.title !== base.title) p.title = mine.title;
  if (mine.color !== base.color) p.color = mine.color;
  return p;
}

/** Même contenu, quel que soit l'ordre dans lequel il a été rangé. */
export function sameProfile(a: Profile, b: Profile): boolean {
  const flat = (x: unknown): unknown =>
    Array.isArray(x) ? [...x].sort() : typeof x === 'object' && x !== null ? Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1)).map(([k, v]) => [k, flat(v)]) : x;
  return JSON.stringify(flat(a)) === JSON.stringify(flat(b));
}

/** A-t-on déjà joué avec ce profil ? */
export const hasPlayed = (p: Profile): boolean => p.xp > 0 || p.stats.games > 0 || Object.keys(p.missions).length > 0;
