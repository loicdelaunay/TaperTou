import type { ShopRole } from '../types';
import { QUEUE_MAX, TICK_RATE } from '../constants';
import { SHOP_ROLES } from '../data/index';
import { powi, shopUnit, trainTicks, unitCost } from '../queries';
import { rand, randRange } from '../rng';
import { buy, foesOf, forgets, hunch, type Mind, purse, spare, timeLeft } from './mind';
import { worthAgainst } from './scout';
import { type Fighter, recruit } from './value';

/** Une vague en cours d'achat est une chaîne : une lettre par troupe, dans l'ordre de sortie. */
const LETTER: Record<ShopRole, string> = { melee: 'm', ranged: 'r', heavy: 'h', fast: 'f', special: 's', giant: 'g', champion: 'c' };
const ROLE_OF: Record<string, ShopRole> = { m: 'melee', r: 'ranged', h: 'heavy', f: 'fast', s: 'special', g: 'giant', c: 'champion' };
const isBack = (r: ShopRole): boolean => r === 'ranged' || r === 'special';
const isBig = (r: ShopRole): boolean => r === 'giant' || r === 'champion';

interface Option {
  role: ShopRole;
  f: Fighter;
  cost: number;
  pop: number;
  /** Or ennemi détruit par pièce dépensée, face à l'armée qu'on voit. */
  worth: number;
  /** Part souhaitée dans l'armée. */
  want: number;
}

/** base^k pour un exposant à virgule, sans Math.pow. */
const lean = (base: number, k: number): number => {
  const whole = Math.floor(k);
  return powi(base, whole) * (1 + (k - whole) * (base - 1));
};

/** Troupe chouchoute, tirée au sort en début de partie : deux duels contre la même IA ne se ressemblent pas. */
export const PETS: readonly ShopRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special'];

/** Note chaque troupe achetable. `storm` : l'ennemi est déjà à la porte. */
function appraise(m: Mind, storm: boolean): Option[] {
  const { p, sc } = m;
  const list: Option[] = [];
  let squad = 0;
  for (const r of SHOP_ROLES) squad += sc.roles[r];
  const siege = sc.target !== null && sc.lead > 0.7 && sc.ally > sc.enemy;
  // Quand l'or déborde, c'est la place qui manque : on compare les troupes par tête et non plus par pièce.
  const cramped = Math.min(1, Math.max(0, spare(m) / (Math.max(1, sc.popFree) * m.gold * 1.5) - 1));
  for (const role of SHOP_ROLES) {
    if (role === 'champion' && p.champion.status !== 'ready') continue;
    const def = shopUnit(p, role);
    const cost = unitCost(p, role);
    const f = recruit(p, role, sc.meleeOnly);
    f.q *= cost / (cost + (def.pop * m.gold - cost) * cramped);
    let worth = worthAgainst(foesOf(m), sc.crowd, f);
    // Un soutien vaut ce qu'il ajoute aux autres, et deux infirmiers ne soignent pas deux fois plus.
    const helpers = role === 'special' ? sc.roles.special / cost : 0;
    worth += Math.min(1.6, (f.prof.support * Math.min(squad, m.gold * 14)) / (cost * (1 + helpers)));
    // À la porte d'en face, ce qui casse les murs prend de la valeur.
    if (siege) worth *= 0.85 + 0.4 * Math.min(1.4, f.prof.siege);
    // Un géant qui met dix secondes à sortir arrive après la bataille si la base n'en a plus que quinze.
    if (storm && trainTicks(p, role) / TICK_RATE > sc.holdout * 0.6) worth *= 0.3;
    // Plus l'IA est fine, plus elle tranche en faveur des bons contres.
    const thrift = 1 + m.talent.cheap * (m.gold / cost - 1);
    const pet = PETS[m.v.pet!] === role ? 1.5 : 1;
    const want = lean((2 * worth) / (1 + worth), m.talent.counter) * thrift * pet * (m.temper.taste[role] ?? 1) * hunch(m);
    list.push({ role, f, cost, pop: def.pop, worth, want: Math.max(0.001, want) });
  }
  return list;
}

/** calm : rien de grave · siege : l'ennemi est plus fort que ce qu'on a debout · last : la base tombe. */
export type Stance = 'calm' | 'siege' | 'last';
export interface Outlook {
  stance: Stance;
  options: Option[];
}

/** En dessous de ce délai (secondes), la base va tomber : on lâche tout ce qu'on a. */
const LAST_STAND = 14;

/** Gravité de la situation et troupes conseillées. Calculé au plus une fois par réflexion. */
export const outlook = (m: Mind): Outlook => (m.view ??= lookAhead(m));

function lookAhead(m: Mind): Outlook {
  const { sc } = m;
  const near = sc.danger > m.talent.alarm;
  const options = appraise(m, near);
  if (near && sc.holdout < LAST_STAND) return { stance: 'last', options };
  return { stance: near || sc.enemy > Math.max(sc.ally, sc.guard) + m.gold * 2 ? 'siege' : 'calm', options };
}

/** Compose une vague : à chaque pas, le rôle le plus en retard sur la part qu'il mérite. */
function compose(m: Mind, options: Option[], budget: number, room: number, count: number): Option[] {
  const have = { ...m.sc.roles };
  let wants = 0;
  for (const o of options) wants += o.want;
  const wave: Option[] = [];
  let gold = budget;
  let pop = room;
  while (wave.length < count) {
    let total = 0;
    let front = 0;
    for (const r of SHOP_ROLES) {
      total += have[r];
      if (!isBack(r)) front += have[r];
    }
    let best: Option | null = null;
    let top = -1e9;
    for (const o of options) {
      if (o.cost > gold || o.pop > pop) continue;
      // Un lourd tout seul n'est pas une vague.
      if (wave.length === 0 && !isBig(o.role) && o.cost > budget * 0.7 && budget > m.gold * 2) continue;
      if (o.role === 'champion' && wave.includes(o)) continue;
      // Un géant à la fois, deux sur le tard ; davantage quand c'est la place qui manque et non l'or.
      if (o.role === 'giant' && have.giant > o.cost * (budget > m.gold * 40 ? 2.6 : m.p.age < 3 ? 0.6 : 1.4)) continue;
      // Jamais de tireurs sans personne devant, jamais de soutien sans armée.
      if (isBack(o.role) && front < (total + o.cost) * 0.42) continue;
      if (o.role === 'special' && (have.special > total * 0.2 || total < m.gold * 3)) continue;
      const lack = (o.want / wants) * (total + o.cost) - have[o.role];
      const note = lack / o.cost + (rand(m.s) - 0.5) * m.talent.noise * 2;
      if (note > top) {
        top = note;
        best = o;
      }
    }
    if (!best) break;
    wave.push(best);
    have[best.role] += best.cost;
    gold -= best.cost;
    pop -= best.pop;
  }
  return wave;
}

/** Les lents partent devant pour que tout le monde arrive ensemble ; les tireurs suivent la ligne de front. */
const marchOrder = (o: Option): number => o.f.prof.def.speed + (isBack(o.role) ? 14 : 0) + (o.role === 'fast' ? 30 : 0);

/**
 * Prochain objectif de vague, en fantassins : ordinaire, avec le champion, ou avec un géant. Plus la grosse
 * troupe surclasse les autres face à l'armée d'en face, plus l'IA accepte d'économiser longtemps pour elle.
 */
export function nextGoal(m: Mind): void {
  const { p, v, talent, temper } = m;
  const first = !v.waves;
  let units = temper.wave * talent.wave * (first ? 0.5 + 0.25 * temper.opening : 1 + 0.06 * p.age) * (v.mood ?? 1) * randRange(m.s, 0.85, 1.2);
  v.usual = Math.round(Math.max(2, units) * 10) / 10;
  const options = appraise(m, false);
  let common = 0.05;
  for (const o of options) if (!isBig(o.role)) common = Math.max(common, o.worth);
  for (const role of ['champion', 'giant'] as const) {
    const o = options.find((q) => q.role === role);
    if (!o || (role === 'giant' && rand(m.s) > temper.giant)) continue;
    const better = Math.min(2, Math.max(0.6, o.worth / common));
    const within = (Math.max(0, purse(m, 'army')) + m.income * 0.6 * talent.saving * better) / m.gold;
    const cost = o.cost / m.gold + 2;
    if (cost > within) continue;
    units = Math.max(units, cost);
    break;
  }
  v.goal = Math.max(v.usual, Math.round(units * 10) / 10);
}
export const goalGold = (m: Mind): number => m.v.goal! * m.gold;

function train(m: Mind, role: ShopRole, priority = false): boolean {
  const cost = unitCost(m.p, role);
  if (!buy(m, { k: 'train', role }, cost, 'army', priority)) return false;
  m.v[`use:${role}`] = (m.v[`use:${role}`] ?? 0) + cost;
  m.sc.popFree -= shopUnit(m.p, role).pop;
  return true;
}

/** Fait vivre l'armée : finir la vague commencée, défendre, sinon en lancer une quand c'est le bon moment. */
export function leadArmy(m: Mind): void {
  const { sc, ai, p, talent } = m;
  if (ai.plan) {
    marchOn(m);
    return;
  }
  if (sc.popFree < 1 || p.queue.length > QUEUE_MAX - 3) return;
  const near = sc.danger > talent.alarm;
  if (near && outlook(m).stance === 'last') {
    launch(m, compose(m, outlook(m).options, p.gold - (m.v.drawer ?? 0), sc.popFree, QUEUE_MAX - p.queue.length));
    return;
  }
  if (near && talent.composure < 1) {
    // Les nerveux envoient ce qu'ils ont dès qu'ils l'ont : leurs renforts meurent un par un et enrichissent l'ennemi.
    const enough = Math.max(m.gold, goalGold(m) * talent.composure);
    if (spare(m) - Math.max(0, purse(m, 'def')) >= enough) launch(m, compose(m, outlook(m).options, enough * 1.35, sc.popFree, QUEUE_MAX - p.queue.length));
    return;
  }
  const rest = (m.s.tick - (m.v.waveAt ?? 0)) / TICK_RATE;
  if (rest < talent.mercy && sc.lead > 0.6 && sc.allies >= 3 && sc.ally > sc.enemy * 1.25) return;
  // Assez attendu le champion ou le géant : une vague ordinaire fera l'affaire.
  const goal = (rest > talent.boredom ? m.v.usual! : m.v.goal!) * m.gold;
  if (purse(m, 'army') < goal * 0.75 || spare(m) < goal || forgets(m)) return;
  const budget = Math.min(spare(m), Math.max(goal * 1.35, purse(m, 'army')));
  const wave = compose(m, outlook(m).options, budget, sc.popFree, QUEUE_MAX + 2);
  // Trop faible pour sortir : on garde l'or au chaud, il servira devant nos tourelles.
  const strength = sc.ally + wave.reduce((n, o) => n + o.cost * o.worth, 0);
  if (sc.target && !near && timeLeft(m) > 0 && strength < sc.enemy * m.temper.nerve && spare(m) < goalGold(m) * 2) return;
  launch(m, wave);
}

function launch(m: Mind, wave: Option[]): void {
  if (wave.length === 0) return;
  wave.sort((a, b) => marchOrder(a) - marchOrder(b));
  m.ai.plan = wave.map((o) => LETTER[o.role]).join('');
  m.v.owed = wave.reduce((n, o) => n + o.cost, 0);
  m.v.waves = (m.v.waves ?? 0) + 1;
  m.v.waveAt = m.s.tick;
  nextGoal(m);
  marchOn(m);
}

/** Achète la suite de la vague, au rythme des clics. */
function marchOn(m: Mind): void {
  while (m.ai.plan && m.clicks > 0 && m.p.queue.length < QUEUE_MAX) {
    const role = ROLE_OF[m.ai.plan[0]!]!;
    m.v.owed = Math.max(0, (m.v.owed ?? 0) - unitCost(m.p, role));
    // Trop cher maintenant (l'âge a changé) ou champion indisponible : on passe au suivant.
    train(m, role, true);
    m.ai.plan = m.ai.plan.slice(1);
  }
  if (!m.ai.plan) delete m.v.owed;
}
