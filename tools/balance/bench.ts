/**
 * Banc d'essai des modes de jeu : des joueurs scriptés (bots.ts) ou des IA à la place des humains.
 *
 *   npx tsx tools/balance/bench.ts duel      contre chaque niveau d'IA, en 1 contre 1
 *   npx tsx tools/balance/bench.ts survie    vagues repoussées
 *   npx tsx tools/balance/bench.ts campagne  missions gagnées
 *     --who enfant,débutant,moyen,bon   joueurs essayés (aussi : easy, normal, hard, brutal)
 *     --levels easy,normal,hard,brutal  adversaires (duel)
 *     --missions humans_1,undead_3      missions (toutes par défaut)
 *     --players 1                       joueurs dans l'équipe (survie, campagne)
 *     --games 16                        parties par case (un multiple de 16 : voir cross, dans pool.ts)
 *     --seed 1, --workers 2
 */
import { parseArgs } from 'node:util';
import {
  check, createMatch, getMission, MISSIONS, missionObjectives, missionStars, PERSONALITIES, RACE_IDS, step, TICK_RATE,
  type Controller, type Difficulty, type MatchConfig, type Personality, type PlayerCommand, type PlayerSetup, type PlayerState, type RaceId,
  type SimState,
} from '../../src/sim/index';
import { BOTS, botDice, type BotName } from './bots';
import { cross, spread, stage } from './pool';

type Who = BotName | Difficulty;
type Mode = 'duel' | 'survie' | 'campagne';
interface Job {
  mode: Mode;
  who: Who;
  /** Niveau d'en face (duel) ou mission (campagne). */
  against: string;
  players: number;
  seed: number;
}
interface Result {
  won: boolean;
  minutes: number;
  /** Vagues repoussées en survie, étoiles en campagne. */
  score: number;
  /** Troupes achetées par minute et par joueur, or qui dort en fin de partie en fantassins. */
  pace: number;
}

const LEVELS: readonly Difficulty[] = ['easy', 'normal', 'hard', 'brutal'];
const PERSONAS = Object.keys(PERSONALITIES) as Personality[];
const LIMIT = 60 * 60 * TICK_RATE;

function seat(who: Who, i: number, seed: number, race: RaceId): PlayerSetup {
  const level = LEVELS.find((d) => d === who);
  const controller: Controller = level ? { kind: 'ai', difficulty: level, personality: PERSONAS[(seed + i) % 4]! } : { kind: 'human' };
  return { name: who, title: '', team: 0, slot: i, race, color: i, controller };
}

/** Même distrait, un joueur suit la consigne affichée : une mine, une tourelle, une recherche. */
const LESSONS: Partial<Record<string, PlayerCommand>> = {
  mine: { k: 'upgradeMine' }, turrets: { k: 'buildTurret', socket: 0, turret: 'gunner' }, techs: { k: 'research', tech: 'war_1' },
};
function lesson(s: SimState, p: PlayerState): PlayerCommand | null {
  const now = missionObjectives(s).find((o) => o.main && o.status === 'active');
  const cmd = now && LESSONS[getMission(s.campaign!.missionId).objectives.find((d) => d.id === now.id)!.track];
  return cmd && check(s, p, cmd) === null ? cmd : null;
}

function play(j: Job): Result {
  const races = (k: number): RaceId => RACE_IDS[(j.seed + k) % 4]!;
  const team = Array.from({ length: j.players }, (_, i) => seat(j.who, i, j.seed, races(i)));
  const mission = MISSIONS.find((m) => m.id === j.against);
  const cfg: MatchConfig = {
    mode: j.mode === 'duel' ? 'skirmish' : j.mode === 'survie' ? 'survival' : 'campaign', seed: j.seed * 131 + 7, pace: 'normal', map: 'canyon', mutators: [],
    startAge: mission?.startAge ?? 0, maxAge: mission?.maxAge ?? 5, missionId: mission?.id ?? null, players: team,
  };
  if (j.mode === 'duel') {
    const { foe, mood } = cross(j.seed);
    team.push({ name: j.against, title: '', team: 1, slot: 0, race: foe, color: 3, controller: { kind: 'ai', difficulty: j.against as Difficulty, personality: mood } });
  }
  const s: SimState = createMatch(cfg);
  const bot = BOTS[j.who as BotName];
  const rolls = team.map((_, i) => botDice(j.seed * 17 + i));
  while (s.winner === null && s.tick < LIMIT) {
    const orders = bot ? s.players.flatMap((p) => {
      if (p.controller.kind !== 'human' || !p.alive || (s.tick + 7 * p.id) % bot.every !== 0) return [];
      const cmd = (mission && lesson(s, p)) ?? bot.play(s, p, rolls[p.id]!);
      return cmd ? [{ player: p.id, cmd }] : [];
    }) : [];
    step(s, orders);
  }
  const minutes = s.tick / TICK_RATE / 60;
  const us = s.players.slice(0, j.players);
  return {
    won: s.winner === 0, minutes, score: j.mode === 'survie' ? s.survival!.cleared : j.mode === 'campagne' ? missionStars(s) : 0,
    pace: us.reduce((n, p) => n + p.stats.trained, 0) / us.length / minutes,
  };
}

async function main(): Promise<void> {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: {
    who: { type: 'string', default: 'enfant,débutant,moyen,bon' }, levels: { type: 'string', default: LEVELS.join(',') },
    missions: { type: 'string', default: MISSIONS.map((m) => m.id).join(',') }, players: { type: 'string', default: '1' },
    games: { type: 'string', default: '16' }, seed: { type: 'string', default: '1' }, workers: { type: 'string', default: '2' },
  } });
  const mode = positionals[0] as Mode;
  if (!['duel', 'survie', 'campagne'].includes(mode)) throw new Error('Premier mot attendu : duel, survie ou campagne.');
  const who = o.who.split(',') as Who[];
  const columns = mode === 'duel' ? o.levels.split(',') : mode === 'campagne' ? o.missions.split(',') : ['vagues'];
  const n = Number(o.games);
  const jobs: Job[] = who.flatMap((w) => columns.flatMap((against) => Array.from({ length: n }, (_, i) => ({
    mode, who: w, against, players: mode === 'duel' ? 1 : Number(o.players), seed: Number(o.seed) + i,
  }))));
  const out = await spread<Job, Result>(import.meta.url, jobs, Number(o.workers));
  const avg = (l: readonly number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
  who.forEach((w, i) => {
    console.log(w);
    columns.forEach((c, k) => {
      const mine = out.slice((i * columns.length + k) * n, (i * columns.length + k + 1) * n);
      const minutes = `${avg(mine.map((r) => r.minutes)).toFixed(1)} min`;
      const pace = `${avg(mine.map((r) => r.pace)).toFixed(0)} troupes/min`;
      const waves = mine.map((r) => r.score).sort((a, b) => a - b);
      if (mode === 'survie') console.log(`  vagues repoussées ${waves.join(' ')} · médiane ${waves[n >> 1]} · ${minutes} · ${pace}`);
      else console.log(`  ${c.padEnd(12)} ${mine.filter((r) => r.won).length}/${n} gagnées${mode === 'campagne' ? `, ${avg(waves).toFixed(1)} étoile` : ''} · ${minutes} · ${pace}`);
    });
  });
}

await stage<Job, Result>(main, play);
