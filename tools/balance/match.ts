import {
  createMatch, step, TICK_RATE,
  type AgeId, type Difficulty, type MatchConfig, type MutatorId, type Pace, type Personality, type RaceId, type SimState, type Team,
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
  teams: [Seat[], Seat[]];
}

export interface UnitTally {
  bought: number;
  gold: number;
  dmg: number;
  kills: number;
}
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
}
export interface GameReport {
  fixture: Fixture;
  winner: Team | -1 | null;
  minutes: number;
  ticks: number;
  /** Temps de calcul total, en ms. */
  ms: number;
  sudden: boolean;
  /** Le vainqueur était mené, en âges ou en or gagné : à la mi-temps, ou nettement à un moment. */
  behindAtHalf: boolean;
  behindOnce: boolean;
  seats: SeatReport[];
  units: Record<string, UnitTally>;
  peakUnits: number;
  meanUnits: number;
  /** Commandes refusées : une IA n'en provoque jamais. */
  denies: number;
}

export function configOf(f: Fixture): MatchConfig {
  return {
    mode: 'skirmish', seed: f.seed, pace: f.pace, map: 'canyon', mutators: f.mutators, startAge: f.startAge, maxAge: 5, missionId: null,
    players: f.teams.flatMap((team, t) => team.map((seat, slot) => ({
      name: `IA ${t}.${slot}`, title: '', team: t as Team, slot, race: seat.race, color: t * 3 + slot,
      controller: { kind: 'ai' as const, difficulty: seat.difficulty, personality: seat.personality },
    }))),
  };
}

/** Avance de l'équipe 0 : écart d'âges cumulés, ou d'or gagné quand les âges sont égaux. */
function lead(s: SimState): number {
  let age = 0;
  let gold = 0;
  let all = 0;
  for (const p of s.players) {
    const sign = p.team === 0 ? 1 : -1;
    age += sign * p.age;
    gold += sign * p.stats.goldEarned;
    all += p.stats.goldEarned;
  }
  if (age !== 0) return age;
  const share = gold / Math.max(1, all);
  return share > 0.08 ? 0.5 : share < -0.08 ? -0.5 : 0;
}

const MINUTE = 60 * TICK_RATE;
/** Une partie d'IA qui dépasse cette durée est déclarée sans vainqueur. */
const MAX_MINUTES = 60;
const SAMPLE = 10 * TICK_RATE;

/** Joue une partie entière d'IA et la résume. */
export function playMatch(f: Fixture): GameReport {
  const s = createMatch(configOf(f));
  const started = performance.now();
  const units: Record<string, UnitTally> = {};
  const tally = (def: string): UnitTally => (units[def] ??= { bought: 0, gold: 0, dmg: 0, kills: 0 });
  const seats: SeatReport[] = s.players.map(() => ({ ages: [], techs: [], turrets: {}, powers: {}, trained: 0, fell: -1 }));
  const defs = new Map<number, string>();
  const known = new WeakSet<object>();
  const history: number[] = [];
  let peak = 0;
  let sum = 0;
  let denies = 0;

  while (s.winner === null && s.tick < MAX_MINUTES * MINUTE) {
    const events = step(s);
    for (const p of s.players) {
      for (const q of p.queue) {
        if (known.has(q)) continue;
        known.add(q);
        const t = tally(q.def);
        t.bought++;
        t.gold += q.paid;
      }
    }
    for (const e of events) {
      switch (e.k) {
        case 'hit': {
          const def = e.src >= 0 ? defs.get(e.src) : undefined;
          if (!def) break;
          const t = tally(def);
          t.dmg += e.dmg;
          if (e.lethal && e.dstKind === 1) t.kills++;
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
    for (const u of s.units) if (!defs.has(u.id)) defs.set(u.id, u.def);
    peak = Math.max(peak, s.units.length);
    sum += s.units.length;
    if (s.tick % SAMPLE === 0) history.push(lead(s));
  }

  s.players.forEach((p, i) => {
    seats[i]!.ages = p.stats.ageAt.map((t) => (t < 0 ? -1 : t / MINUTE));
    seats[i]!.techs = p.techs;
    seats[i]!.trained = p.stats.trained;
  });
  const decided = s.winner === 0 || s.winner === 1;
  const sign = s.winner === 0 ? 1 : -1;
  const half = history[Math.floor(history.length / 2)] ?? 0;
  // « Nettement » : au moins 40 secondes d'affilée, passé les trois premières minutes où personne n'est vraiment en retard.
  let run = 0;
  let longest = 0;
  for (const h of history.slice((3 * MINUTE) / SAMPLE)) {
    run = h * sign < 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return {
    fixture: f, winner: s.winner, minutes: s.tick / MINUTE, ticks: s.tick, ms: performance.now() - started, sudden: s.suddenDeath >= 0,
    behindAtHalf: decided && half * sign < 0, behindOnce: decided && longest >= 4,
    seats, units, peakUnits: peak, meanUnits: sum / Math.max(1, s.tick), denies,
  };
}
