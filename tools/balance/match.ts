import {
  AGES, createMatch, getUnit, mineCost, roleUpgradeCost, step, TECH_BY_ID, techCost, TICK_RATE, trapCost, wallCost,
  type AgeId, type BaseRole, type Difficulty, type HitCause, type MatchConfig, type MutatorId, type Pace, type Personality, type PlayerState,
  type RaceId, type SimEvent, type SimState, type Team,
} from '../../src/sim/index';

/** Une place dans une partie de test. */
export interface Seat {
  race: RaceId;
  difficulty: Difficulty;
  personality: Personality;
}
export interface Fixture {
  seed: number;
  pace: Pace;
  mutators: MutatorId[];
  startAge: AgeId;
  /** Âge à ne pas dépasser ; absent = le dernier. */
  maxAge?: AgeId;
  teams: [Seat[], Seat[]];
}

export interface UnitTally {
  bought: number;
  gold: number;
  /** Dégâts infligés et encaissés. */
  dmg: number;
  taken: number;
  kills: number;
  /** Troupes sorties puis tombées, et secondes vécues par ces dernières. */
  fallen: number;
  lived: number;
}
export type Spending = 'troops' | 'mine' | 'tech' | 'role' | 'turret' | 'wall' | 'trap' | 'age';
/** Bilan d'un joueur. */
export interface SeatReport {
  /** Minute d'arrivée à chaque âge, -1 = jamais. */
  ages: number[];
  techs: string[];
  turrets: Record<string, number>;
  powers: Record<string, number>;
  trained: number;
  /** Minute où sa base est tombée, -1 = debout. */
  fell: number;
  /** Par âge : secondes passées, troupes debout en moyenne (hors renforts de passage), achats. */
  time: number[];
  army: number[];
  bought: number[];
  /** Dépenses en fantassins de l'âge en cours. */
  spent: Record<Spending, number>;
}
export type LossCause = HitCause | 'unit';
export interface GameReport {
  fixture: Fixture;
  winner: Team | -1 | null;
  minutes: number;
  ticks: number;
  /** Temps de calcul total, en ms. */
  ms: number;
  sudden: boolean;
  /** Minutes jouées en mort subite. */
  overtime: number;
  /** Le vainqueur était mené (santé des bases et âges, voir lead) : à la mi-temps, ou nettement à un moment. */
  behindAtHalf: boolean;
  behindOnce: boolean;
  seats: SeatReport[];
  units: Record<string, UnitTally>;
  peakUnits: number;
  meanUnits: number;
  /** Unités en scène, relevées toutes les 5 secondes. */
  crowd: number[];
  /** Ce qui a porté les coups mortels. */
  losses: Record<LossCause, number>;
  /** Part du temps où l'on se bat devant une base, dans les deux sens, et nombre de fois où le front a repassé le milieu. */
  siege: number;
  swings: number;
  /** Commandes refusées : une IA n'en provoque jamais. */
  denies: number;
}

export function configOf(f: Fixture): MatchConfig {
  return {
    mode: 'skirmish', seed: f.seed, pace: f.pace, map: 'canyon', mutators: f.mutators, startAge: f.startAge, maxAge: f.maxAge ?? 5, missionId: null,
    players: f.teams.flatMap((team, t) => team.map((seat, slot) => ({
      name: `IA ${t}.${slot}`, title: '', team: t as Team, slot, race: seat.race, color: t * 3 + slot,
      controller: { kind: 'ai' as const, difficulty: seat.difficulty, personality: seat.personality },
    }))),
  };
}

/** Avance de l'équipe 0 telle qu'on la ressent : écart de santé des bases (0 à 1), plus 15 points par âge d'avance. */
function lead(s: SimState): number {
  const size = s.players.length / 2;
  return s.players.reduce((n, p) => n + ((p.team === 0 ? 1 : -1) * (p.base.hp / p.base.maxHp + 0.15 * p.age)) / size, 0);
}

const MINUTE = 60 * TICK_RATE;
/** Une partie d'IA qui dépasse cette durée est déclarée sans vainqueur. */
const MAX_MINUTES = 60;
const SAMPLE = 10 * TICK_RATE;
/** Distance entre deux avant-gardes en dessous de laquelle on considère qu'elles se battent. */
const CONTACT = 420;
const zeros = (): number[] => AGES.map(() => 0);

/** Prix d'une construction qui vient d'être payée. */
function paidFor(p: PlayerState, e: Extract<SimEvent, { k: 'build' }>, role: BaseRole | null, guns: readonly number[]): [Spending, number] | null {
  switch (e.what) {
    case 'mine': return ['mine', mineCost({ ...p, mine: e.level - 1 })];
    case 'wall': return ['wall', wallCost({ ...p, base: { ...p.base, wall: { ...p.base.wall, level: Math.max(0, e.level - 1) } } })];
    case 'trap': return ['trap', trapCost({ ...p, base: { ...p.base, trap: { ...p.base.trap, level: e.level - 1 } } })];
    case 'turret': return ['turret', (p.base.sockets[e.socket]?.spent ?? 0) - (guns[e.socket] ?? 0)];
    case 'role': return role ? ['role', roleUpgradeCost({ ...p, roleLevel: { ...p.roleLevel, [role]: e.level - 1 } }, role)] : null;
    default: return null;
  }
}

/** Joue une partie entière d'IA et la résume. */
export function playMatch(f: Fixture): GameReport {
  const s = createMatch(configOf(f));
  const started = performance.now();
  const units: Record<string, UnitTally> = {};
  const tally = (def: string): UnitTally => (units[def] ??= { bought: 0, gold: 0, dmg: 0, taken: 0, kills: 0, fallen: 0, lived: 0 });
  const seats: SeatReport[] = s.players.map(() => ({
    ages: [], techs: [], turrets: {}, powers: {}, trained: 0, fell: -1, time: zeros(), army: zeros(), bought: zeros(),
    spent: { troops: 0, mine: 0, tech: 0, role: 0, turret: 0, wall: 0, trap: 0, age: 0 },
  }));
  const losses: GameReport['losses'] = { unit: 0, turret: 0, trap: 0, power: 0, effect: 0, blast: 0, outpost: 0, crumble: 0 };
  const born = new Map<number, { def: string; at: number }>();
  const known = new WeakSet<object>();
  const guns = s.players.map(() => [] as number[]);
  const levels = s.players.map((p) => ({ ...p.roleLevel }));
  const history: number[] = [];
  const crowd: number[] = [];
  let peak = 0;
  let sum = 0;
  let denies = 0;
  let fighting = 0;
  let sieging = 0;
  let side = 0;
  let swings = 0;

  while (s.winner === null && s.tick < MAX_MINUTES * MINUTE) {
    const events = step(s);
    for (const p of s.players) {
      const seat = seats[p.id]!;
      const spend = (on: Spending, gold: number): void => void (seat.spent[on] += gold / (50 * AGES[p.age]!.costMul));
      if (p.alive) seat.time[p.age]! += 1 / TICK_RATE;
      for (const q of p.queue) {
        if (known.has(q)) continue;
        known.add(q);
        const t = tally(q.def);
        t.bought++;
        t.gold += q.paid;
        seat.bought[p.age]!++;
        spend('troops', q.paid);
      }
      for (const e of events) {
        if (e.k === 'evolveStart' && e.player === p.id) spend('age', AGES[p.age + 1]!.gold);
        else if (e.k === 'research' && e.player === p.id && !e.done) spend('tech', techCost(p, TECH_BY_ID[e.tech]!));
        else if (e.k === 'build' && e.player === p.id) {
          const role = (Object.keys(p.roleLevel) as BaseRole[]).find((r) => p.roleLevel[r] !== levels[p.id]![r]) ?? null;
          const paid = paidFor(p, e, role, guns[p.id]!);
          if (paid) spend(...paid);
          levels[p.id] = { ...p.roleLevel };
          guns[p.id] = p.base.sockets.map((t) => t?.spent ?? 0);
        }
      }
    }
    const head: [number, number] = [-1, s.width + 1];
    for (const u of s.units) {
      if (!born.has(u.id)) born.set(u.id, { def: u.def, at: s.tick });
      if (u.life === 0) {
        const p = s.players[u.owner]!;
        if (p.alive) seats[u.owner]!.army[p.age]! += 1 / TICK_RATE;
      }
      if (u.team === 0) head[0] = Math.max(head[0], u.x);
      else head[1] = Math.min(head[1], u.x);
    }
    for (const e of events) {
      switch (e.k) {
        case 'hit': {
          const from = e.src >= 0 ? born.get(e.src) : undefined;
          if (from) {
            const t = tally(from.def);
            t.dmg += e.dmg;
            if (e.lethal && e.dstKind === 1) t.kills++;
          }
          if (e.dstKind !== 1) break;
          const to = born.get(e.dst);
          if (!to) break;
          tally(to.def).taken += e.dmg;
          if (!e.lethal) break;
          losses[e.by ?? 'unit']++;
          tally(to.def).fallen++;
          tally(to.def).lived += (s.tick - to.at) / TICK_RATE;
          break;
        }
        case 'build': {
          const type = e.what === 'turret' ? s.players[e.player]!.base.sockets[e.socket]?.type : undefined;
          if (type) seats[e.player]!.turrets[type] = (seats[e.player]!.turrets[type] ?? 0) + 1;
          break;
        }
        case 'power': {
          const mine = seats[e.player]?.powers;
          if (mine) mine[e.power] = (mine[e.power] ?? 0) + 1;
          break;
        }
        case 'baseDown': seats[e.player]!.fell = s.tick / MINUTE; break;
        case 'deny': denies++; break;
      }
    }
    if (head[1] - head[0] < CONTACT) {
      fighting++;
      const at = (head[0] + head[1]) / 2 / s.width;
      const depth = Math.min(at, 1 - at);
      if (depth < 0.3) sieging++;
      const now = at < 0.44 ? -1 : at > 0.56 ? 1 : 0;
      if (now !== 0 && now !== side) {
        if (side !== 0) swings++;
        side = now;
      }
    }
    peak = Math.max(peak, s.units.length);
    sum += s.units.length;
    if (s.tick % SAMPLE === 0) history.push(lead(s));
    if (s.tick % (5 * TICK_RATE) === 0) crowd.push(s.units.length);
  }

  s.players.forEach((p, i) => {
    const seat = seats[i]!;
    seat.ages = p.stats.ageAt.map((t) => (t < 0 ? -1 : t / MINUTE));
    seat.techs = p.techs;
    seat.trained = p.stats.trained;
    seat.army = seat.army.map((n, a) => (seat.time[a]! > 0 ? n / seat.time[a]! : 0));
  });
  const decided = s.winner === 0 || s.winner === 1;
  const sign = s.winner === 0 ? 1 : -1;
  const half = history[Math.floor(history.length / 2)] ?? 0;
  // « Nettement » : au moins 25 points de retard pendant 40 secondes d'affilée.
  let run = 0;
  let longest = 0;
  for (const h of history) {
    run = h * sign < -0.25 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return {
    fixture: f, winner: s.winner, minutes: s.tick / MINUTE, ticks: s.tick, ms: performance.now() - started, sudden: s.suddenDeath >= 0,
    overtime: s.suddenDeath >= 0 ? (s.tick - s.suddenDeath) / MINUTE : 0,
    behindAtHalf: decided && half * sign < 0, behindOnce: decided && longest >= 4,
    seats, units, peakUnits: peak, meanUnits: sum / Math.max(1, s.tick), crowd, losses, siege: sieging / Math.max(1, fighting), swings, denies,
  };
}

/** Rôle d'une fiche, pour les tableaux. */
export const roleOf = (def: string): string => getUnit(def).role;
