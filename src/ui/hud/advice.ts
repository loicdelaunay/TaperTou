import { signal } from '@preact/signals';
import {
  MUSTER_AT, MUSTER_GROWTH, MUSTER_SIZE, POWERS, SIEGE_SIGHT, TECHS, TECH_BY_ID, TICK_RATE, check, dirOf, evolveInfo, getMission, mineCost, techStatus,
  type PlayerState, type RaceId, type SimState, type TechDef, type Unit,
} from '../../sim/index';
import { decayOf } from './decay';

/** Conseils aux débutants : bulles d'aide des premières parties, et tracé conseillé sur le patron des technologies. */

/* ───────────────────────── Bulles d'aide ───────────────────────── */

export type HintId = 'train' | 'muster' | 'camera' | 'mine' | 'power' | 'evolve' | 'save' | 'wear' | 'tech' | 'turret' | 'role' | 'tips';

const KEY = 'tapertou.hints';
function load(): ReadonlySet<HintId> {
  try {
    return new Set(JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]') as HintId[]);
  } catch {
    return new Set();
  }
}
/** Ce que le joueur a déjà fait au moins une fois : ces bulles-là ne reviennent plus jamais. */
export const learned = signal<ReadonlySet<HintId>>(load());

function store(set: ReadonlySet<HintId>): void {
  learned.value = set;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify([...set]));
  } catch {
    // Stockage indisponible : les bulles reviendront à la prochaine partie, sans gravité.
  }
}
export function learn(id: HintId): void {
  if (!learned.value.has(id)) store(new Set([...learned.value, id]));
}
export const forget = (): void => store(new Set());

/** Bulle qui explique le geste compté par un objectif de mission. */
const LESSONS: Record<string, HintId> = { bought: 'train', mine: 'mine', turrets: 'turret', powers: 'power', techs: 'tech', age: 'evolve' };

/** Geste que demande l'étape en cours de l'initiation. */
function lessonOf(s: SimState): HintId | undefined {
  const { missionId = '', objectives = [] } = s.campaign ?? {};
  const step = missionId && getMission(missionId).objectives.find((d) => d.main && objectives.some((o) => o.id === d.id && o.status === 'active'));
  return step ? LESSONS[step.track] : undefined;
}

/** Bulle utile à cet instant, la plus importante d'abord. */
export function hintFor(s: SimState, p: PlayerState, known: ReadonlySet<HintId>): HintId | null {
  // Tant que l'initiation demande un geste précis, la bulle montre celui-là, sans attendre, et aucun autre.
  const lesson = lessonOf(s);
  const sec = lesson ? Infinity : s.tick / TICK_RATE;
  const rules: [HintId, () => boolean][] = [
    ['train', () => sec > 3 && p.stats.trained === 0 && p.queue.length === 0],
    ['muster', () => gathering(s, p) !== null],
    ['evolve', () => check(s, p, { k: 'evolve' }) === null],
    // Expérience au complet, mais tout l'or file dans les troupes : sans qu'on le lui dise, un débutant ne change jamais d'âge.
    ['save', () => !known.has('evolve') && check(s, p, { k: 'evolve' }) === 'gold'],
    ['wear', () => besieging(s, p) && (decayOf(s)?.wear ?? 1) < 1],
    ['power', () => sec > 25 && p.powers[0] <= 0 && busiest(s, p) >= 3],
    ['mine', () => sec > 14 && p.gold >= mineCost(p) && check(s, p, { k: 'upgradeMine' }) === null],
    ['camera', () => sec > 20],
    ['turret', () => sec > 45 && p.base.sockets.some((t) => !t) && check(s, p, { k: 'buildTurret', socket: p.base.sockets.indexOf(null), turret: 'gunner' }) === null],
    ['tech', () => sec > 35 && !p.research && TECHS.some((t) => check(s, p, { k: 'research', tech: t.id }) === null)],
    ['role', () => sec > 100 && (evolveInfo(p)?.gold ?? 0) > 0 && check(s, p, { k: 'upgradeRole', role: 'melee' }) === null],
    ['tips', () => sec > 70],
  ];
  const taught = (id: HintId): boolean => !lesson || id === lesson || (id === 'save' && lesson === 'evolve');
  for (const [id, useful] of rules) if (!known.has(id) && taught(id) && useful()) return id;
  return null;
}

/** Une base d'en face prend des coups, ou vient d'en prendre : entre deux assauts, c'est toujours le même siège. */
const besieging = (s: SimState, p: PlayerState): boolean =>
  s.players.some((q) => q.team !== p.team && q.alive && q.base.hp < q.base.maxHp && q.base.calm < 8 * TICK_RATE);

/* ── Rassemblement ── */

/** Troupe qui attend sa bande devant la porte. Face à un portail, elle tient une ligne sur le terrain : elle n'attend personne. */
export const waits = (s: SimState, u: Unit): boolean => !!u.muster && u.act === 'idle' && !s.players.some((q) => q.team !== u.team && q.base.portal);

/** Où se rassemblent les troupes du joueur, et combien il en faut pour partir. null si personne n'attend, ou si l'ennemi est à la porte. */
export function gathering(s: SimState, p: PlayerState): { x: number; n: number } | null {
  if (!s.units.some((u) => u.owner === p.id && waits(s, u))) return null;
  const mates = s.players.filter((q) => q.team === p.team && q.alive).sort((a, b) => a.slot - b.slot);
  const front = mates[0]!;
  const dir = dirOf(p.team);
  if (s.units.some((u) => u.team !== p.team && (u.x - front.base.gate) * dir < SIEGE_SIGHT)) return null;
  return { x: front.base.gate + dir * (MUSTER_AT + 64), n: (MUSTER_SIZE + MUSTER_GROWTH * front.age) * mates.length };
}

/** Plus gros groupe d'ennemis à portée d'un même pouvoir. */
function busiest(s: SimState, p: PlayerState): number {
  const r = POWERS[p.race][0].radius;
  const xs = s.units.filter((u) => u.team !== p.team).map((u) => u.x).sort((a, b) => a - b);
  let best = 0;
  let from = 0;
  xs.forEach((x, i) => {
    while (x - xs[from]! > 2 * r) from++;
    best = Math.max(best, i - from + 1);
  });
  return best;
}

/* ───────────────────────── Tracé conseillé ───────────────────────── */

/** Choix faciles à jouer pour chaque peuple aux paliers 2, 4 et 6. */
const PICKS: Record<RaceId, Record<'war' | 'defense' | 'economy' | 'race', string>> = {
  humans: { war: 'BAB', defense: 'AAA', economy: 'BBB', race: 'ABA' },
  reptiles: { war: 'ABB', defense: 'AAA', economy: 'BAB', race: 'AAA' },
  machines: { war: 'AAA', defense: 'ABA', economy: 'BAB', race: 'ABA' },
  undead: { war: 'ABB', defense: 'AAA', economy: 'ABB', race: 'ABA' },
};
/** À palier égal : d'abord ce qui rapporte, puis ce qui tape, puis ce qui protège. */
const ORDER = ['economy', 'war', 'race', 'defense'] as const;

/** Toutes les étapes conseillées, dans l'ordre, pour un peuple. */
export function recommendedPath(race: RaceId): TechDef[] {
  const out: TechDef[] = [];
  for (let tier = 1; tier <= 6; tier++) {
    for (const branch of ORDER) {
      const pick = tier % 2 === 0 ? PICKS[race][branch][tier / 2 - 1] : undefined;
      const t = TECHS.find((q) => q.branch === branch && (q.race ?? race) === race && q.tier === tier && (q.choice ?? undefined) === pick);
      if (t) out.push(t);
    }
  }
  return out;
}

/** Prochaines étapes encore possibles : si le joueur a pris l'autre voie, on continue la branche avec son choix. */
export function nextAdvice(s: SimState, p: PlayerState, count: number): TechDef[] {
  // Sans tourelles, ni murs, ni pièges, la suite de la branche Défense ne sert presque à rien : l'or a mieux à faire ailleurs.
  const bare = s.config.mutators.includes('noTurrets');
  // Mission sans revenus : une rente ne rapporterait rien, les primes d'élimination si.
  const dry = p.mods.goldPassive <= 0;
  const out: TechDef[] = [];
  for (const step of recommendedPath(p.race)) {
    const t = dry && step.id === 'economy_2B' ? TECH_BY_ID['economy_2A']! : step;
    if (bare && t.branch === 'defense' && t.tier > 1) continue;
    const st = techStatus(p, t);
    if (st === 'done' || st === 'researching' || st === 'excluded') continue;
    out.push(t);
    if (out.length >= count) break;
  }
  return out;
}
