/**
 * Chasse aux stratégies abusives : des joueurs scriptés qui poussent une seule idée jusqu'au bout affrontent l'IA.
 *
 *   npx tsx tools/balance/abuse.ts [options]
 *     --plans fonceur,tortue   stratégies (toutes par défaut)
 *     --level normal           niveau de l'IA d'en face
 *     --games 16, --seed 1, --workers 2
 *
 * Aucune ne doit battre l'IA bien plus souvent que le joueur « moyen » de bots.ts, qui sert de repère.
 */
import { parseArgs } from 'node:util';
import {
  check, createMatch, evolveInfo, mineMax, PERSONALITIES, RACE_IDS, step, TICK_RATE, TECHS, unitCost,
  type Difficulty, type Personality, type PlayerCommand, type PlayerState, type ShopRole, type SimState,
} from '../../src/sim/index';
import { BOTS, botDice, type Bot } from './bots';
import { spread, stage } from './pool';

const can = (s: SimState, p: PlayerState, cmd: PlayerCommand): boolean => check(s, p, cmd) === null;
/** Première commande possible de la liste. */
const first = (s: SimState, p: PlayerState, list: readonly (PlayerCommand | false | undefined)[]): PlayerCommand | null =>
  list.find((c): c is PlayerCommand => !!c && can(s, p, c)) ?? null;
const train = (...roles: ShopRole[]): PlayerCommand[] => roles.map((role) => ({ k: 'train', role }));
const evolve: PlayerCommand = { k: 'evolve' };
const dig: PlayerCommand = { k: 'upgradeMine' };
/** L'expérience est là : on garde l'or pour changer d'âge. */
const saving = (p: PlayerState): boolean => {
  const e = evolveInfo(p);
  return e !== null && !p.evolving && p.xp >= e.xp;
};
const minutes = (s: SimState): number => s.tick / TICK_RATE / 60;
const army = (s: SimState, p: PlayerState): number => s.units.filter((u) => u.owner === p.id).length;
/** Pouvoir prêt sur le plus gros paquet d'au moins `n` ennemis. */
function blast(s: SimState, p: PlayerState, n: number): PlayerCommand | null {
  const xs = s.units.filter((u) => u.team !== p.team && u.hp > 0 && u.act !== 'spawn').map((u) => u.x);
  let best = { n: 0, x: 0 };
  for (const x of xs) {
    const near = xs.filter((q) => Math.abs(q - x) < 170);
    if (near.length > best.n) best = { n: near.length, x: near.reduce((a, b) => a + b, 0) / near.length };
  }
  return best.n < n ? null : first(s, p, ([2, 1, 0] as const).map((slot) => ({ k: 'power', slot, x: best.x })));
}
const forts = (p: PlayerState): PlayerCommand[] => [
  { k: 'upgradeWall' }, ...p.base.sockets.flatMap((t, socket): PlayerCommand[] => (t ? [{ k: 'upgradeTurret', socket }] : [{ k: 'buildTurret', socket, turret: (['gunner', 'mortar', 'breaker'] as const)[socket % 3]! }])),
  { k: 'upgradeTrap' },
];
const learn = (p: PlayerState, branch: string): PlayerCommand[] => TECHS.filter((t) => t.branch === branch && (!t.race || t.race === p.race)).map((t) => ({ k: 'research', tech: t.id }));

const plan = (play: Bot['play']): Bot => ({ every: 12, play });
/** Une seule troupe, le reste comme un joueur ordinaire. */
const only = (...roles: ShopRole[]): Bot => plan((s, p, roll) => {
  if (can(s, p, evolve)) return evolve;
  const cmd = roll() < 0.3 ? blast(s, p, 4) : null;
  if (cmd) return cmd;
  if (saving(p) && army(s, p) >= 4) return null;
  if (p.mine < mineMax(p) && army(s, p) >= 2 && roll() < 0.4) return first(s, p, [dig]);
  return first(s, p, train(roles[p.stats.trained % roles.length]!));
});
const PLANS: Record<string, Bot> = {
  moyen: BOTS.moyen,
  // Tout dans l'attaque pendant cinq minutes, l'économie plus tard.
  fonceur: plan((s, p) => (minutes(s) < 5 ? first(s, p, train('melee', 'fast')) : first(s, p, [evolve, ...train('melee', 'fast', 'ranged')]))),
  // Murs, tourelles et pièges d'abord ; l'armée avec les restes.
  tortue: plan((s, p, roll) => first(s, p, [evolve, ...(saving(p) ? [] : roll() < 0.5 ? [...forts(p), ...learn(p, 'defense'), dig] : [dig]), ...(p.gold > 6 * unitCost(p, 'melee') ? train('ranged', 'melee') : [])])),
  // Les mines jusqu'au bout avant la première troupe sérieuse.
  mineur: plan((s, p, roll) => first(s, p, [evolve, ...(p.mine < mineMax(p) ? [dig] : saving(p) ? [] : [...learn(p, 'economy'), ...train(roll() < 0.6 ? 'melee' : 'ranged')])])),
  'que mêlée': only('melee'), 'que tireurs': only('ranged'), 'que lourds': only('heavy'), 'que rapides': only('fast'), 'que soutien': only('special'),
  // Il économise pour un géant, et rien d'autre.
  géants: plan((s, p) => first(s, p, [evolve, ...(saving(p) ? [] : [p.mine < 2 * (p.age + 1) && dig, ...(minutes(s) < 1.5 ? train('melee') : train('giant'))])])),
  'champion et soins': plan((s, p, roll) => first(s, p, [evolve, ...(saving(p) ? [] : [{ k: 'train', role: 'champion' } as const, ...(roll() < 0.3 ? [dig] : []), ...(p.gold > 600 * 0.5 ? train('special', 'melee') : train('special'))])])),
  // Presque pas d'armée : les pouvoirs et la base font le travail.
  pouvoirs: plan((s, p, roll) => blast(s, p, 2) ?? first(s, p, [evolve, ...(saving(p) ? [] : [dig, ...forts(p).slice(1), ...(army(s, p) < 3 && roll() < 0.5 ? train('melee') : [])])])),
  // De la piétaille à la chaîne, pour l'expérience.
  piétaille: plan((s, p) => first(s, p, [evolve, ...(saving(p) && army(s, p) >= 3 ? [] : train('melee'))])),
  // Il ne change jamais d'âge.
  passéiste: plan((s, p, roll) => blast(s, p, 4) ?? first(s, p, [...(roll() < 0.3 ? [dig] : []), ...train((['melee', 'ranged', 'heavy'] as const)[Math.floor(roll() * 3)]!)])),
  // Il ne pense qu'à changer d'âge.
  futuriste: plan((s, p, roll) => first(s, p, [evolve, ...(saving(p) ? [] : [...learn(p, 'economy').slice(0, 2), ...(p.gold > 2 * unitCost(p, 'melee') || roll() < 0.4 ? train('melee') : [])])])),
  // Il achète six troupes puis regarde.
  absent: plan((s, p) => (p.stats.trained < 6 ? first(s, p, train('melee')) : null)),
};

interface Job {
  plan: string;
  level: Difficulty;
  seed: number;
}
interface Result {
  won: boolean;
  minutes: number;
  age: number;
}
const PERSONAS = Object.keys(PERSONALITIES) as Personality[];
function play(j: Job): Result {
  const side = (j.seed % 2) as 0 | 1;
  const s = createMatch({
    mode: 'skirmish', seed: j.seed * 97 + 13, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
    players: ([0, 1] as const).map((team) => ({
      name: '', title: '', team, slot: 0, color: team * 3, race: RACE_IDS[team === side ? j.seed % 4 : (j.seed + (j.seed >> 2) + 1) % 4]!,
      controller: team === side ? { kind: 'human' as const } : { kind: 'ai' as const, difficulty: j.level, personality: PERSONAS[(j.seed * 3 + 1) % 4]! },
    })),
  });
  const bot = PLANS[j.plan]!;
  const roll = botDice(j.seed);
  const me = s.players[side]!;
  while (s.winner === null && minutes(s) < 40) {
    const cmd = me.alive && s.tick % bot.every === 0 ? bot.play(s, me, roll) : null;
    step(s, cmd ? [{ player: me.id, cmd }] : []);
  }
  return { won: s.winner === side, minutes: minutes(s), age: me.age };
}

async function main(): Promise<void> {
  const { values: o } = parseArgs({ options: {
    plans: { type: 'string', default: Object.keys(PLANS).join(',') }, level: { type: 'string', default: 'normal' }, games: { type: 'string', default: '16' },
    seed: { type: 'string', default: '1' }, workers: { type: 'string', default: '2' },
  } });
  const n = Number(o.games);
  const names = o.plans.split(',');
  const out = await spread<Job, Result>(import.meta.url, names.flatMap((q) => Array.from({ length: n }, (_, i) => ({ plan: q, level: o.level as Difficulty, seed: Number(o.seed) + i }))), Number(o.workers));
  names.forEach((name, k) => {
    const mine = out.slice(k * n, (k + 1) * n);
    const wins = mine.filter((r) => r.won).length;
    const time = mine.map((r) => r.minutes).sort((a, b) => a - b);
    console.log(`${name.padEnd(18)} ${String(Math.round((100 * wins) / n)).padStart(3)} % de victoires · durée ${time[0]!.toFixed(1)} / ${time[n >> 1]!.toFixed(1)} / ${time.at(-1)!.toFixed(1)} min · âge final moyen ${(mine.reduce((a, r) => a + r.age, 0) / n + 1).toFixed(1)}`);
  });
}

await stage<Job, Result>(main, play);
