import {
  AGES, createMatch, dirOf, getUnit, LANE_DEPTH, RACE_IDS, refreshPlayer, shopUnit, spawnUnit, step, TICK_RATE, unitCost,
  type AgeId, type RaceId, type ShopRole, type SimState, type Team,
} from '../../src/sim/index';

/** Combats d'essai : deux armées posées face à face, sans base, sans IA et sans pouvoirs. */

/** Petit hasard reproductible, à part de celui de la partie. */
export function dice(seed: number): () => number {
  let x = (Math.imul(seed + 1, 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    x = (Math.imul(x ^ (x >>> 15), 2246822519) + 0x6d2b79f5) >>> 0;
    return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
  };
}

/** Armée ordinaire : part de l'or donnée à chaque rôle. */
export type Mix = Partial<Record<ShopRole, number>>;
export const USUAL: Mix = { melee: 0.36, ranged: 0.25, heavy: 0.17, fast: 0.12, special: 0.1 };

/** Remplace une part `share` d'une armée par un seul rôle. */
export function blend(mix: Mix, role: ShopRole, share: number): Mix {
  const out: Mix = {};
  for (const [r, k] of Object.entries(mix) as [ShopRole, number][]) out[r] = k * (1 - share);
  out[role] = (out[role] ?? 0) + share;
  return out;
}

export interface Camp {
  race: RaceId;
  /** Budget en fantassins de l'âge du combat (50 pièces à l'âge 0). */
  budget: number;
  /** Âge de cette armée, s'il diffère de celui du combat. L'or, lui, reste le même. */
  age?: AgeId;
  mix: Mix;
  level?: number;
  techs?: string[];
}
export interface Clash {
  /** De -1 (la première armée est détruite sans pertes en face) à 1. */
  margin: number;
  /** Secondes entre le premier et le dernier coup. */
  seconds: number;
  units: [number, number];
}

const LIMIT = 90 * TICK_RATE;

/** Achète une armée : l'arrondi se tire au sort, pour que le budget soit juste en moyenne. Renvoie l'or réellement engagé. */
function enlist(s: SimState, team: Team, camp: Camp, roll: () => number): number {
  const p = s.players[team]!;
  if (camp.techs) {
    p.techs.push(...camp.techs);
    refreshPlayer(s, p, true);
  }
  const purse = camp.budget * 50 * AGES[s.config.startAge]!.costMul;
  const roles = (Object.keys(camp.mix) as ShopRole[]).filter((r) => camp.mix[r]! > 0);
  let gold = 0;
  const list: ShopRole[] = [];
  for (const r of roles) {
    const n = (purse * camp.mix[r]!) / unitCost(p, r);
    const count = Math.floor(n) + (roll() < n % 1 ? 1 : 0);
    for (let i = 0; i < count; i++) list.push(r);
  }
  // La mêlée devant, les tireurs derrière, comme après quelques secondes de marche.
  const rank = (r: ShopRole): number => (r === 'ranged' || r === 'special' ? 1 : 0);
  list.sort((a, b) => rank(a) - rank(b));
  list.forEach((r, i) => {
    const d = shopUnit(p, r);
    gold += unitCost(p, r);
    const u = spawnUnit(s, p, d.id, {
      act: 'walk', x: s.width / 2 - dirOf(team) * (230 + 36 * Math.floor(i / 3)), y: 14 + roll() * (LANE_DEPTH - 28), ...(camp.level ? { level: camp.level } : {}),
    });
    if (r === 'champion') {
      p.champion.status = 'alive';
      p.champion.unit = u.id;
    }
  });
  return gold;
}

const worth = (s: SimState, team: Team): number => {
  let n = 0;
  for (const u of s.units) {
    if (u.team !== team || u.life > 0 || u.hp <= 0) continue;
    const d = getUnit(u.def);
    if (d.role !== 'summon') n += (d.cost * (d.role === 'champion' ? AGES[s.players[u.owner]!.age]!.costMul : 1) * u.hp) / u.maxHp;
  }
  return n;
};

export function clash(age: AgeId, a: Camp, b: Camp, seed: number): Clash {
  const s = createMatch({
    mode: 'skirmish', seed, pace: 'normal', map: 'canyon', mutators: [], startAge: age, maxAge: 5, missionId: null,
    players: [a, b].map((c, t) => ({ name: '', title: '', team: t as Team, slot: 0, race: c.race, color: t * 3, controller: { kind: 'human' }, ...(c.age === undefined ? {} : { age: c.age }) })),
  });
  s.outposts = [];
  const roll = dice(seed);
  const start = [enlist(s, 0, a, roll), enlist(s, 1, b, roll)];
  const units: [number, number] = [s.units.filter((u) => u.team === 0).length, s.units.filter((u) => u.team === 1).length];
  let first = -1;
  let last = 0;
  const pending = (t: number): boolean => s.scheduled.some((e) => e.k === 'rise' && e.team === t);
  while (s.tick < LIMIT && (worth(s, 0) > 0 || pending(0)) && (worth(s, 1) > 0 || pending(1))) {
    for (const e of step(s)) {
      if (e.k !== 'hit' || e.dstKind !== 1) continue;
      if (first < 0) first = s.tick;
      last = s.tick;
    }
  }
  return { margin: worth(s, 0) / Math.max(1, start[0]!) - worth(s, 1) / Math.max(1, start[1]!), seconds: (last - first) / TICK_RATE, units };
}

/** Moyenne et écart-type de la moyenne. */
export function summary(list: readonly number[]): { mean: number; error: number } {
  const mean = list.reduce((x, y) => x + y, 0) / Math.max(1, list.length);
  const v = list.reduce((x, y) => x + (y - mean) * (y - mean), 0) / Math.max(1, list.length - 1);
  return { mean, error: Math.sqrt(v / Math.max(1, list.length)) };
}

export const rivals = (race: RaceId): RaceId[] => RACE_IDS.filter((r) => r !== race);
