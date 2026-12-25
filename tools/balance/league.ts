/**
 * Ligue d'IA : joue beaucoup de parties en parallèle et résume l'équilibrage.
 *
 *   npx tsx tools/balance/league.ts [options]
 *     --games 48              parties à niveau égal
 *     --ladder 24             parties entre difficultés voisines (0 pour les sauter)
 *     --uneven 0              parties à un contre deux, le joueur seul ayant un niveau de plus
 *     --size 1                joueurs par équipe (1 à 3)
 *     --races humans,undead   races en jeu (toutes par défaut)
 *     --difficulty hard       niveau des parties à niveau égal
 *     --personality rusher    personnalités en jeu (toutes par défaut)
 *     --pace normal           rythme (fast, normal, epic)
 *     --mutators goldRush     mutateurs
 *     --age 0                 âge de départ
 *     --max-age 5             âge à ne pas dépasser (avec le même --age : partie bloquée à cet âge)
 *     --seed 1                graine : même graine, mêmes parties
 *     --workers 2             fils d'exécution
 *     --units                 détail de toutes les troupes
 *     --json fichier.json     résultats complets (- pour la sortie standard, sans le rapport)
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import {
  AGES, DIFFICULTIES, getUnit, MUTATORS, PERSONALITIES, RACE_IDS, RACES, SHOP_ROLES, TECH_BY_ID, TURRETS, TURRET_TYPES,
  type AgeId, type Difficulty, type MutatorId, type Pace, type Personality, type RaceId, type TurretType,
} from '../../src/sim/index';
import { type Fixture, type GameReport, type LossCause, playMatch, type Seat, type SeatReport, type Spending, type UnitTally } from './match';

const LADDER: readonly Difficulty[] = ['easy', 'normal', 'hard', 'brutal'];

/* ───────────────────────── Programme ───────────────────────── */

const options = () => {
  try {
    return parseArgs({ options: {
      games: { type: 'string', default: '48' }, ladder: { type: 'string', default: '24' }, uneven: { type: 'string', default: '0' }, size: { type: 'string', default: '1' },
      races: { type: 'string', default: RACE_IDS.join(',') }, difficulty: { type: 'string', default: 'hard' },
      personality: { type: 'string', default: Object.keys(PERSONALITIES).join(',') }, pace: { type: 'string', default: 'normal' },
      mutators: { type: 'string', default: '' }, age: { type: 'string', default: '0' }, 'max-age': { type: 'string', default: '5' }, seed: { type: 'string', default: '1' },
      workers: { type: 'string', default: '2' }, units: { type: 'boolean', default: false }, json: { type: 'string' },
    } }).values;
  } catch (e) {
    return fail(`${(e as Error).message}\nLes options sont décrites en tête de tools/balance/league.ts.`);
  }
};

async function main(): Promise<void> {
  const o = options();
  const size = whole('size', o.size, 1, 3);
  const races = pickFrom('races', o.races, RACE_IDS);
  const [difficulty] = pickFrom('difficulty', o.difficulty, LADDER);
  const personas = pickFrom('personality', o.personality, Object.keys(PERSONALITIES) as Personality[]);
  const [pace] = pickFrom('pace', o.pace, ['fast', 'normal', 'epic'] as const);
  const mutators = o.mutators ? pickFrom('mutators', o.mutators, MUTATORS.map((m) => m.id)) : [];
  const setup = { pace: pace!, mutators: mutators as MutatorId[], startAge: whole('age', o.age, 0, 5) as AgeId, maxAge: whole('max-age', o['max-age'], 0, 5) as AgeId };
  const seed = whole('seed', o.seed, 0, 1e9);
  const games = whole('games', o.games, 0, 1e5);
  const ladder = whole('ladder', o.ladder, 0, 1e5);
  const uneven = whole('uneven', o.uneven, 0, 1e5);

  const fixtures = [
    ...evenGames(games, seed, size, races, personas, difficulty!, setup),
    ...ladderGames(ladder, seed + 500_000, [size, size], races, personas, setup),
    ...ladderGames(uneven, seed + 700_000, [1, 2], races, personas, setup),
  ];
  const started = Date.now();
  const reports = await runAll(fixtures, whole('workers', o.workers, 1, 16), o.json !== '-');
  const seconds = (Date.now() - started) / 1000;
  const even = reports.slice(0, games);
  const steps = reports.slice(games, games + ladder);
  const lonely = reports.slice(games + ladder);
  if (o.json) {
    const text = JSON.stringify({ seed, size, difficulty, pace, mutators, seconds, games: even, ladder: steps, uneven: lonely });
    if (o.json === '-') {
      console.log(text);
      return;
    }
    writeFileSync(o.json, text);
  }
  const head = `TaperTou, ligue d'IA : ${games} parties ${size}v${size} en « ${DIFFICULTIES[difficulty!].name.fr} »`;
  console.log(`${head}, rythme ${pace}, graine ${seed}${mutators.length ? `, défis ${mutators.join(', ')}` : ''} (${seconds.toFixed(0)} s)\n`);
  if (even.length > 0) {
    printLength(even);
    printArmies(even);
    printRaces(even, races);
    printPersonas(even, personas);
    printTroops(even, races, o.units);
    printChoices(even);
  }
  if (steps.length > 0) printLadder('Difficultés    ', steps);
  if (lonely.length > 0) printLadder('Un contre deux ', lonely);
  const ticks = reports.reduce((n, r) => n + r.ticks, 0);
  const denies = reports.reduce((n, r) => n + r.denies, 0);
  console.log(`\nCalcul       ${(reports.reduce((n, r) => n + r.ms, 0) / ticks).toFixed(3)} ms par tick · ${mean(reports.map((r) => r.meanUnits)).toFixed(0)} unités en moyenne, ${Math.max(...reports.map((r) => r.peakUnits))} au plus · ${denies} commandes refusées`);
}

function whole(name: string, text: string, min: number, max: number): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < min || n > max) fail(`--${name} attend un entier entre ${min} et ${max}, pas « ${text} ».`);
  return n;
}
function pickFrom<T extends string>(name: string, text: string, all: readonly T[]): T[] {
  const list = text.split(',').map((t) => t.trim());
  for (const t of list) if (!all.includes(t as T)) fail(`--${name} : « ${t} » inconnu. Choix : ${all.join(', ')}.`);
  return list as T[];
}
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/* ───────────────────────── Calendrier ───────────────────────── */

type Setup = Pick<Fixture, 'pace' | 'mutators' | 'startAge' | 'maxAge'>;

/** Petit générateur pour tirer les équipes ; la même graine redonne le même calendrier. */
function dice(seed: number): (n: number) => number {
  let x = (seed * 2654435761 + 1) >>> 0 || 1;
  return (n) => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x % n;
  };
}

/** Chaque affrontement de races revient aussi souvent, des deux côtés ; les personnalités tournent. */
function evenGames(n: number, seed: number, size: number, races: RaceId[], personas: Personality[], difficulty: Difficulty, setup: Setup): Fixture[] {
  const pairs = races.flatMap((a) => races.filter((b) => b !== a || races.length === 1).map((b) => [a, b] as const));
  const roll = dice(seed);
  return Array.from({ length: n }, (_, i) => {
    const pair = pairs[i % pairs.length]!;
    const team = (t: 0 | 1): Seat[] => Array.from({ length: size }, (_, slot) => ({
      race: slot === 0 ? pair[t] : races[roll(races.length)]!, difficulty, personality: personas[roll(personas.length)]!,
    }));
    return { ...setup, seed: seed + i, teams: [team(0), team(1)] };
  });
}

/** Difficultés voisines face à face, avec les mêmes races et personnalités des deux côtés, en alternant les places. `sizes` : le camp fort, puis l'autre. */
function ladderGames(n: number, seed: number, sizes: readonly [number, number], races: RaceId[], personas: Personality[], setup: Setup): Fixture[] {
  const roll = dice(seed);
  return Array.from({ length: n }, (_, i) => {
    const low = i % (LADDER.length - 1);
    const seats = Array.from({ length: Math.max(...sizes) }, () => ({ race: races[roll(races.length)]!, personality: personas[roll(personas.length)]! }));
    const strong = seats.slice(0, sizes[0]).map((s) => ({ ...s, difficulty: LADDER[low + 1]! }));
    const weak = seats.slice(0, sizes[1]).map((s) => ({ ...s, difficulty: LADDER[low]! }));
    const flip = Math.floor(i / (LADDER.length - 1)) % 2 === 1;
    return { ...setup, seed: seed + i, teams: flip ? [weak, strong] : [strong, weak] };
  });
}

/** Distribue les parties : chaque fil en demande une nouvelle dès qu'il a fini. */
function runAll(fixtures: Fixture[], workers: number, progress: boolean): Promise<GameReport[]> {
  const out: GameReport[] = new Array(fixtures.length);
  let next = 0;
  let done = 0;
  return new Promise((resolve, reject) => {
    if (fixtures.length === 0) resolve(out);
    const pool = Array.from({ length: Math.min(workers, fixtures.length) }, () => {
      const w = new Worker(new URL(import.meta.url));
      let job = -1;
      const feed = (): void => {
        if (next >= fixtures.length) {
          void w.terminate();
          return;
        }
        job = next++;
        w.postMessage(fixtures[job]);
      };
      w.on('message', (r: GameReport) => {
        out[job] = r;
        done++;
        if (progress && process.stderr.isTTY) process.stderr.write(`\r${done}/${fixtures.length} parties`);
        if (done === fixtures.length) {
          if (progress && process.stderr.isTTY) process.stderr.write('\r                    \r');
          resolve(out);
        }
        feed();
      });
      w.on('error', (e) => {
        for (const x of pool) void x.terminate();
        reject(e);
      });
      feed();
      return w;
    });
  });
}

/* ───────────────────────── Rapport ───────────────────────── */

const mean = (l: number[]): number => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const quantile = (l: number[], q: number): number => {
  if (l.length === 0) return NaN;
  const s = [...l].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
const pct = (n: number, total: number): string => (total > 0 ? `${Math.round((100 * n) / total)} %` : '-');
const min = (n: number): string => (Number.isNaN(n) ? '-' : n.toFixed(1));
const bar = (n: number, top: number): string => '█'.repeat(Math.round((12 * n) / Math.max(1, top)));

function printLength(games: GameReport[]): void {
  const t = games.map((g) => g.minutes);
  console.log(`Durée        médiane ${min(quantile(t, 0.5))} min · 1 sur 10 sous ${min(quantile(t, 0.1))} · 1 sur 10 au-delà de ${min(quantile(t, 0.9))}`);
  const steps = [0, 5, 10, 15, 20, 25, 1e9];
  const bins = steps.slice(0, -1).map((a, i) => t.filter((x) => x >= a && x < steps[i + 1]!).length);
  const top = Math.max(...bins);
  bins.forEach((n, i) => console.log(`   ${i === bins.length - 1 ? '25 et +' : `${steps[i]} à ${steps[i + 1]}`}`.padEnd(13) + ` ${bar(n, top)} ${n}`));
  const none = games.filter((g) => g.winner === null || g.winner === -1).length;
  const late = games.filter((g) => g.sudden).map((g) => g.overtime);
  console.log(`Fin          mort subite ${pct(late.length, games.length)}${late.length ? `, tranchée en ${min(mean(late))} min (au plus ${min(Math.max(...late))})` : ''} · sans vainqueur ${pct(none, games.length)}`);
  console.log(`Retournements  vainqueur mené à la mi-temps ${pct(games.filter((g) => g.behindAtHalf).length, games.length)} · mené nettement à un moment ${pct(games.filter((g) => g.behindOnce).length, games.length)}`);
  const ages = AGES.slice(1).map((a) => {
    const when = games.flatMap((g) => g.seats.map((p) => p.ages[a.id]!)).filter((x) => x >= 0);
    return `${a.name.fr} ${min(quantile(when, 0.5))} (${pct(when.length, games.length * games[0]!.seats.length)})`;
  });
  console.log(`Âges         ${ages.join(' · ')}\n`);
}

const SPENDINGS: readonly (readonly [Spending, string])[] = [
  ['troops', 'troupes'], ['age', 'âges'], ['mine', 'mines'], ['tech', 'recherches'], ['role', 'améliorations'], ['turret', 'tourelles'], ['wall', 'murs'], ['trap', 'pièges'],
];
const CAUSES: readonly (readonly [LossCause, string])[] = [
  ['unit', 'troupes'], ['turret', 'tourelles'], ['power', 'pouvoirs'], ['effect', 'poison et feu'], ['trap', 'pièges'], ['blast', 'explosions'], ['outpost', 'avant-poste'],
];

/** Taille des armées, achats, dépenses et causes de perte. */
function printArmies(games: GameReport[]): void {
  const seats = games.flatMap((g) => g.seats);
  const perAge = (value: (p: SeatReport, age: number) => number): string => AGES.map((a) => {
    const time = seats.reduce((n, p) => n + p.time[a.id]!, 0);
    return time > 0 ? seats.reduce((n, p) => n + value(p, a.id), 0) / time : NaN;
  }).map((n) => (Number.isNaN(n) ? '-' : n.toFixed(1)).padStart(6)).join('');
  console.log(`Armées       troupes debout par joueur, de l'âge 1 à 6  ${perAge((p, a) => p.army[a]! * p.time[a]!)}`);
  console.log(`             achats par minute                        ${perAge((p, a) => p.bought[a]! * 60)}`);
  const crowd = games.flatMap((g) => g.crowd);
  console.log(`             en scène : médiane ${quantile(crowd, 0.5)}, 1 fois sur 10 plus de ${quantile(crowd, 0.9)}, record moyen ${mean(games.map((g) => g.peakUnits)).toFixed(0)} (max ${Math.max(...games.map((g) => g.peakUnits))})`);
  const units = Object.entries(sumTallies(games));
  const lives = SHOP_ROLES.map((r) => {
    const mine = units.filter(([id]) => getUnit(id).role === r).map(([, t]) => t);
    return `${r} ${(mine.reduce((n, t) => n + t.lived, 0) / Math.max(1, mine.reduce((n, t) => n + t.fallen, 0))).toFixed(0)} s`;
  });
  console.log(`             durée de vie : ${lives.join(' · ')}`);
  const spent = SPENDINGS.map(([k, label]) => [label, seats.reduce((n, p) => n + p.spent[k], 0)] as const);
  const all = spent.reduce((n, [, v]) => n + v, 0);
  console.log(`Dépenses     ${spent.map(([label, v]) => `${label} ${pct(v, all)}`).join(' · ')}`);
  const deaths = CAUSES.map(([k, label]) => [label, games.reduce((n, g) => n + g.losses[k], 0)] as const);
  const dead = deaths.reduce((n, [, v]) => n + v, 0);
  console.log(`Pertes       ${deaths.map(([label, v]) => `${label} ${pct(v, dead)}`).join(' · ')}`);
  const bought = (role: string): number => units.filter(([id]) => getUnit(id).role === role).reduce((n, [, t]) => n + t.bought, 0) / seats.length;
  console.log(`Vedettes     ${bought('giant').toFixed(1)} géants et ${bought('champion').toFixed(1)} sorties du champion par joueur et par partie`);
  console.log(`Front        ${pct(mean(games.map((g) => g.siege)), 1)} des combats devant une base · le front repasse le milieu ${mean(games.map((g) => g.swings)).toFixed(1)} fois par partie\n`);
}

function sumTallies(games: GameReport[]): Record<string, UnitTally> {
  const sum: Record<string, UnitTally> = {};
  for (const g of games) {
    for (const [id, t] of Object.entries(g.units)) {
      const s = (sum[id] ??= { bought: 0, gold: 0, dmg: 0, taken: 0, kills: 0, fallen: 0, lived: 0 });
      for (const k of Object.keys(s) as (keyof UnitTally)[]) s[k] += t[k];
    }
  }
  return sum;
}

const seatsOf = (g: GameReport): { seat: Seat; team: number; index: number }[] =>
  g.fixture.teams.flatMap((team, t) => team.map((seat, i) => ({ seat, team: t, index: (t === 0 ? 0 : g.fixture.teams[0].length) + i })));

function printRaces(games: GameReport[], races: RaceId[]): void {
  console.log(`${'Races'.padEnd(17)}${'victoires'.padStart(11)}  ${races.map((r) => `/ ${RACES[r].name.fr}`.padStart(16)).join('')}`);
  for (const a of races) {
    let win = 0;
    let all = 0;
    const versus = new Map<RaceId, [number, number]>();
    for (const g of games) {
      for (const x of seatsOf(g)) {
        if (x.seat.race !== a) continue;
        all++;
        const won = g.winner === x.team ? 1 : 0;
        win += won;
        for (const y of seatsOf(g)) {
          if (y.team === x.team) continue;
          const v = versus.get(y.seat.race) ?? [0, 0];
          versus.set(y.seat.race, [v[0] + won, v[1] + 1]);
        }
      }
    }
    const cells = races.map((b) => {
      const v = versus.get(b);
      return (v ? `${pct(v[0], v[1])} (${v[1]})` : '-').padStart(16);
    });
    console.log(`${RACES[a].name.fr.padEnd(17)}${`${pct(win, all)}`.padStart(11)}  ${cells.join('')}`);
  }
  console.log('');
}

function printPersonas(games: GameReport[], personas: Personality[]): void {
  const cells = personas.map((q) => {
    const seats = games.flatMap((g) => seatsOf(g).filter((x) => x.seat.personality === q).map((x) => ({ g, x })));
    const win = seats.filter(({ g, x }) => g.winner === x.team).length;
    return `${PERSONALITIES[q].name.fr} ${pct(win, seats.length)} (${seats.length}, ${min(mean(seats.map(({ g }) => g.minutes)))} min)`;
  });
  console.log(`Personnalités  ${cells.join(' · ')}\n`);
}

interface Row extends UnitTally {
  id: string;
  /** Dégâts infligés et encaissés par pièce, à parts égales ; 1 = moyenne des troupes du même âge. */
  use: number;
}

function troopRows(games: GameReport[]): Row[] {
  const rows = Object.entries(sumTallies(games)).filter(([, t]) => t.gold > 0);
  const ratios = (list: typeof rows): { dmg: number; taken: number } => {
    const gold = list.reduce((n, [, t]) => n + t.gold, 0);
    return { dmg: list.reduce((n, [, t]) => n + t.dmg, 0) / gold, taken: list.reduce((n, [, t]) => n + t.taken, 0) / gold };
  };
  const perAge = AGES.map((a) => ratios(rows.filter(([id]) => getUnit(id).age === a.id && getUnit(id).role !== 'champion')));
  const all = ratios(rows);
  return rows.map(([id, t]) => {
    const d = getUnit(id);
    // Le champion suit l'âge de son maître : on le compare à l'ensemble.
    const ref = d.role === 'champion' ? all : perAge[d.age]!;
    return { id, ...t, use: (t.dmg / t.gold / ref.dmg + t.taken / t.gold / ref.taken) / 2 };
  });
}

function printTroops(games: GameReport[], races: RaceId[], detail: boolean): void {
  const rows = troopRows(games);
  const byId = new Map(rows.map((r) => [r.id, r]));
  console.log('Troupes        part de l\'or, puis dégâts infligés et encaissés par pièce à chaque âge (1 = moyenne de l\'âge, - = jamais achetée)');
  for (const race of races) {
    const gold = rows.filter((r) => getUnit(r.id).race === race).reduce((n, r) => n + r.gold, 0);
    console.log(`  ${RACES[race].name.fr}`);
    for (const role of SHOP_ROLES) {
      const mine = rows.filter((r) => getUnit(r.id).race === race && getUnit(r.id).role === role);
      const share = pct(mine.reduce((n, r) => n + r.gold, 0), gold);
      const cells = role === 'champion'
        ? (mine[0]?.use.toFixed(2) ?? '-').padStart(6)
        : AGES.map((a) => (byId.get(`${race}_${a.id}_${role}`)?.use.toFixed(2) ?? '-').padStart(6)).join('');
      console.log(`    ${role.padEnd(10)}${share.padStart(6)}  ${cells}`);
    }
  }
  const solid = rows.filter((r) => r.bought >= Math.max(8, games.length / 4)).sort((a, b) => b.use - a.use);
  const line = (r: Row): string => `${getUnit(r.id).name.fr} [${r.id}] ${r.use.toFixed(2)}`;
  console.log(`  Les plus rentables   ${solid.slice(0, 5).map(line).join(' · ') || '-'}`);
  console.log(`  Les moins rentables  ${solid.slice(-5).reverse().map(line).join(' · ') || '-'}`);
  if (detail) {
    console.log('\n  Détail'.padEnd(29) + '  achats/partie   dégâts/pièce  encaissés/pièce  éliminations/1000 pièces');
    for (const r of rows.sort((a, b) => a.id.localeCompare(b.id))) {
      console.log(`  ${r.id.padEnd(26)}${(r.bought / games.length).toFixed(1).padStart(12)}${(r.dmg / r.gold).toFixed(2).padStart(15)}${(r.taken / r.gold).toFixed(2).padStart(17)}${((1000 * r.kills) / r.gold).toFixed(2).padStart(16)}`);
    }
  }
  console.log('');
}

function printChoices(games: GameReport[]): void {
  const count = (pick: (p: SeatReport) => Record<string, number>): Record<string, number> => {
    const n: Record<string, number> = {};
    for (const g of games) for (const p of g.seats) for (const [k, v] of Object.entries(pick(p))) n[k] = (n[k] ?? 0) + v;
    return n;
  };
  const turrets = count((p) => p.turrets);
  const built = Object.values(turrets).reduce((a, b) => a + b, 0);
  console.log(`Tourelles      ${TURRET_TYPES.map((t: TurretType) => `${TURRETS[t][0]!.type} ${pct(turrets[t] ?? 0, built)}`).join(' · ')} (${(built / games.length).toFixed(1)} par partie)`);
  const powers = Object.entries(count((p) => p.powers)).sort((a, b) => b[1] - a[1]);
  console.log(`Pouvoirs       ${powers.map(([k, n]) => `${k} ${(n / games.length).toFixed(1)}`).join(' · ')} par partie`);
  // Choix A ou B : fréquence et taux de victoire de ceux qui l'ont pris.
  const taken = new Map<string, [number, number]>();
  for (const g of games) {
    for (const x of seatsOf(g)) {
      for (const id of g.seats[x.index]!.techs) {
        const v = taken.get(id) ?? [0, 0];
        taken.set(id, [v[0] + 1, v[1] + (g.winner === x.team ? 1 : 0)]);
      }
    }
  }
  const pairs = new Map<string, string[]>();
  for (const t of Object.values(TECH_BY_ID)) {
    if (!t.choice) continue;
    const v = taken.get(t.id);
    const key = `${t.race ?? t.branch} ${t.tier}`;
    pairs.set(key, [...(pairs.get(key) ?? []), `${t.choice} ${v ? `${v[0]} fois, ${pct(v[1], v[0])}` : 'jamais'}`]);
  }
  console.log(`Choix de recherche (pris, victoires)\n  ${[...pairs].map(([k, v]) => `${k} : ${v.join(' / ')}`).join('\n  ')}\n`);
}

function printLadder(title: string, games: GameReport[]): void {
  const cells = LADDER.slice(1).map((d, i) => {
    const mine = games.filter((g) => g.fixture.teams.some((t) => t[0]!.difficulty === d) && g.fixture.teams.some((t) => t[0]!.difficulty === LADDER[i]));
    const win = mine.filter((g) => g.winner !== null && g.winner >= 0 && g.fixture.teams[g.winner as 0 | 1][0]!.difficulty === d).length;
    return `${DIFFICULTIES[d].name.fr} bat ${DIFFICULTIES[LADDER[i]!].name.fr} ${win}/${mine.length} (${min(mean(mine.map((g) => g.minutes)))} min)`;
  });
  console.log(`${title}${cells.join(' · ')}`);
}

// Lire le début du rapport avec « | head » ne doit pas faire planter l'outil.
process.stdout.on('error', () => process.exit(0));
// Le même fichier sert de chef d'orchestre et d'ouvrier. À la fin : tout ce qui précède doit être défini.
if (isMainThread) await main();
else parentPort!.on('message', (f: Fixture) => parentPort!.postMessage(playMatch(f)));
