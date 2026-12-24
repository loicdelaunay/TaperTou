import type { ShopRole } from '../types';
import { QUEUE_MAX, TICK_RATE } from '../constants';
import { SHOP_ROLES } from '../data/index';
import { check, powi, shopUnit, trainTicks, unitCost } from '../queries';
import { rand, randRange } from '../rng';
import { buy, foesOf, forgets, hunch, type Mind, purse, spare } from './mind';
import { DIET, worthAgainst } from './scout';
import { type Fighter, recruit } from './value';

/** Une vague en cours d'achat est une chaîne : une lettre par troupe, dans l'ordre de sortie. */
const LETTER: Record<ShopRole, string> = { melee: 'm', ranged: 'r', heavy: 'h', fast: 'f', special: 's', giant: 'g', champion: 'c' };
const ROLE_OF: Record<string, ShopRole> = { m: 'melee', r: 'ranged', h: 'heavy', f: 'fast', s: 'special', g: 'giant', c: 'champion' };
const isBack = (r: ShopRole): boolean => r === 'ranged' || r === 'special';
const isBig = (r: ShopRole): boolean => r === 'giant' || r === 'champion';

export interface Option {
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
    let worth = worthAgainst(foesOf(m), sc.crowd, f, p.age, sc.meleeOnly);
    // Un soutien vaut ce qu'il ajoute aux autres : presque rien dans une petite troupe, beaucoup dans une grande.
    if (f.prof.support > 0.05) worth *= 0.6 + 0.8 * Math.min(1, squad / (m.gold * 14));
    // À la porte d'en face, ce qui casse les murs prend de la valeur.
    if (siege) worth *= 0.85 + 0.4 * Math.min(1.4, f.prof.siege);
    // Un géant qui met dix secondes à sortir arrive après la bataille si la base n'en a plus que quinze.
    if (storm && trainTicks(p, role) / TICK_RATE > sc.holdout * 0.6) worth *= 0.3;
    // Plus l'IA est fine, plus elle tranche en faveur des bons contres.
    const thrift = 1 + m.talent.cheap * (m.gold / cost - 1);
    const pet = PETS[m.v.pet!] === role ? 1.5 : 1;
    const want = DIET[role] * lean((2 * worth) / (1 + worth), m.talent.counter) * thrift * pet * (m.temper.taste[role] ?? 1) * hunch(m);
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
      if (isBig(o.role) || o.cost > gold || o.pop > pop) continue;
      // Un lourd tout seul n'est pas une vague.
      if (wave.length === 0 && o.cost > budget * 0.7 && budget > m.gold * 2) continue;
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

/** Taille de la prochaine vague, en fantassins. */
export function nextGoal(m: Mind): void {
  const { p, v, talent, temper } = m;
  const units = temper.wave * talent.wave * (v.waves ? 1 + 0.06 * p.age : 0.5 + 0.25 * temper.opening) * (v.mood ?? 1) * randRange(m.s, 0.85, 1.2);
  v.goal = Math.round(Math.max(2, units) * 10) / 10;
}

/** Vedette pour laquelle on met de l'or de côté : le champion et un géant, chacun son tour, un seul géant à la fois. */
export function nextStar(m: Mind): Option | null {
  const { options } = outlook(m);
  const hero = options.find((o) => o.role === 'champion') ?? null;
  const giant = m.sc.roles.giant > 0 ? null : options.find((o) => o.role === 'giant') ?? null;
  return hero && (!giant || m.v.encore !== 1) ? hero : giant;
}

/** L'or est là et la base ne s'écroule pas : la vedette entre en scène. */
export function callStar(m: Mind, o: Option): void {
  const { stance } = outlook(m);
  if (o.pop > m.sc.popFree || purse(m, 'star') < o.cost * 0.85 || (stance !== 'calm' && trainTicks(m.p, o.role) / TICK_RATE > m.sc.holdout * 0.6)) return;
  if (!buy(m, { k: 'train', role: o.role }, o.cost, 'star')) return;
  m.sc.popFree -= o.pop;
  m.v.encore = o.role === 'champion' ? 1 : 0;
}

export const goalGold = (m: Mind): number => m.v.goal! * m.gold;

function train(m: Mind, role: ShopRole, priority = false): boolean {
  const cost = unitCost(m.p, role);
  if (!buy(m, { k: 'train', role }, cost, 'army', priority)) return false;
  m.v[`use:${role}`] = (m.v[`use:${role}`] ?? 0) + cost;
  m.sc.popFree -= shopUnit(m.p, role).pop;
  return true;
}

/** Fait vivre l'armée : une vague est décidée d'un bloc, puis achetée troupe après troupe, dès que l'or rentre. */
export function leadArmy(m: Mind): void {
  if (!m.ai.plan) muster(m);
  if (m.ai.plan) marchOn(m);
}

/** Compose la prochaine vague, sauf si ce n'est pas le moment. */
function muster(m: Mind): void {
  const { sc, p, v, talent } = m;
  if (sc.popFree < 1 || p.queue.length > QUEUE_MAX - 3 || forgets(m)) return;
  const near = sc.danger > talent.alarm;
  const rest = (m.s.tick - (v.waveAt ?? 0)) / TICK_RATE;
  if (!near && rest < talent.mercy && sc.lead > 0.6 && sc.allies >= 3 && sc.ally > sc.enemy * 1.25) return;
  const wave = compose(m, outlook(m).options, goalGold(m), sc.popFree, QUEUE_MAX + 2);
  if (wave.length === 0) return;
  wave.sort((a, b) => marchOrder(a) - marchOrder(b));
  m.ai.plan = wave.map((o) => LETTER[o.role]).join('');
  v.waves = (v.waves ?? 0) + 1;
  v.waveAt = m.s.tick;
  nextGoal(m);
}

/** Achète la suite de la vague, au rythme des clics et des rentrées d'or. */
function marchOn(m: Mind): void {
  const { sc, p, ai } = m;
  const { stance } = outlook(m);
  while (ai.plan && m.clicks > 0 && p.queue.length < QUEUE_MAX) {
    const role = ROLE_OF[ai.plan[0]!]!;
    const cost = unitCost(p, role);
    // Attaquée, elle pioche dans toutes les bourses ; en danger de mort, même dans celle de l'âge suivant.
    const funds = stance === 'last' ? p.gold - (m.v.drawer ?? 0) : stance === 'siege' ? spare(m) : Math.min(spare(m), purse(m, 'army') + cost * 0.5);
    const barred = check(m.s, p, { k: 'train', role });
    if (barred && barred !== 'gold') ai.plan = ai.plan.slice(1); // champion indisponible
    else if (funds >= cost) {
      train(m, role, true);
      ai.plan = ai.plan.slice(1);
    } else if (stance !== 'calm' && cost > m.gold * 2.5 && sc.holdout < 60) ai.plan = ai.plan.slice(1); // trop cher pour l'urgence
    else return;
  }
}
