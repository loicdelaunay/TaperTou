import type { AiMemory, PlayerState } from '../types';
import { TICK_RATE } from '../constants';
import type { Ctx } from '../ctx';
import { SHOP_ROLES } from '../data/index';
import { randInt, randRange } from '../rng';
import { callStar, goalGold, leadArmy, nextGoal, nextStar, type Option, outlook, PETS, type Stance } from './army';
import { type AgePlan, agePlan, bestDefense, bestGrowth, HABIT, needsOf, type Offer } from './build';
import { buy, forgets, type Goals, makeMind, type Mind, purse, settle, spare, timeLeft } from './mind';
import { usePowers } from './powers';
import { TALENTS } from './profiles';
import { scout } from './scout';
import { helpAllies } from './team';

/**
 * L'IA joue avec les mêmes commandes et les mêmes prix que tout le monde. Elle réfléchit par à-coups,
 * chacune à son rythme : à un tick donné, en général une seule IA travaille.
 */
export function tickAi(c: Ctx): void {
  for (const p of c.s.players) {
    if (p.controller.kind !== 'ai' || !p.alive) continue;
    const ai = (p.ai ??= wakeUp(c, p));
    if (c.s.tick < ai.nextThink) continue;
    const [a, b] = TALENTS[p.controller.difficulty].think;
    ai.nextThink = c.s.tick + a + randInt(c.s, b - a + 1);
    think(c, p, ai);
  }
}

/** Début de partie, ou reprise d'une place laissée par un joueur : tout se déduit de l'état. */
function wakeUp(c: Ctx, p: PlayerState): AiMemory {
  return {
    nextThink: c.s.tick + 4 + randInt(c.s, 16), plan: '', save: 0,
    vars: {
      at: c.s.tick, earned: p.stats.goldEarned, xp: p.xp,
      mood: Math.round(randRange(c.s, 0.85, 1.18) * 100) / 100, pet: randInt(c.s, PETS.length),
    },
  };
}

/** Ticks entre deux revues de l'économie. L'armée et les pouvoirs, eux, sont suivis à chaque réflexion. */
const REVIEW_EVERY = 30;
/** Une bourse à moitié pleine peut déjà acheter, en empruntant aux autres. */
const RIPE = 0.5;

function think(c: Ctx, p: PlayerState, ai: AiMemory): void {
  const m = makeMind(c, p, ai, scout(c, p));
  usePowers(m);
  helpAllies(m);
  if (c.s.tick >= (m.v.review ?? 0)) {
    m.v.review = c.s.tick + REVIEW_EVERY;
    manage(m);
  }
  leadArmy(m);
}

/** Gère l'or : âge suivant, défenses, mines, recherches. */
function manage(m: Mind): void {
  const { p, sc, v } = m;
  observe(m);
  if (!v.goal) nextGoal(m);
  const { stance } = outlook(m);
  const needs = needsOf(m);
  // Mort subite : les murs fondent et rien n'aura le temps de rapporter. Tout pour la troupe.
  const over = timeLeft(m) <= 0;
  const growth = over ? null : bestGrowth(m, needs);
  const shelter = over ? null : bestDefense(m, needs);
  const age = agePlan(m);
  const star = stance === 'last' ? null : nextStar(m);
  settle(m, goals(m, stance, growth, shelter, age, star));
  m.ai.save = Math.round(Math.max(0, purse(m, 'age')));

  // Changer d'âge répare la base et rend chaque troupe plus forte : même assiégé, ça passe avant le reste.
  if (age.ready) {
    const wait = (age.cost - p.gold) / m.income;
    if (buy(m, { k: 'evolve' }, age.cost, 'age', true)) m.ai.save = 0;
    else if (wait < Math.min(45, sc.holdout * 0.7)) m.ai.save = age.cost;
  }
  // Des coffres pleins alors que l'armée est au complet : tout ce qui sert un peu est bon à prendre.
  const rich = spare(m) > goalGold(m) * 2.5;
  const pressed = stance !== 'calm' && sc.front;
  if (shelter && (rich || (pressed ? shelter.roi > 1.1 : purse(m, 'def') >= shelter.cost * RIPE)) && !forgets(m)) {
    if (buy(m, shelter.cmd, shelter.cost, 'def') && shelter.cmd.k === 'upgradeWall') v.mason = m.s.tick + m.talent.mason * TICK_RATE;
  }
  if (star) callStar(m, star);
  if (growth && stance !== 'last' && (rich || purse(m, 'grow') >= growth.cost * RIPE) && !forgets(m)) buy(m, growth.cmd, growth.cost, 'grow');
}

/** Met à jour ce que l'IA sait de ses revenus, de son expérience et de ses habitudes. */
function observe(m: Mind): void {
  const { p, v } = m;
  const dt = Math.max(1, m.s.tick - v.at!) / TICK_RATE;
  const k = Math.min(1, dt / 25);
  const earned = (p.stats.goldEarned - v.earned!) / dt;
  v.income = v.income === undefined ? earned : v.income + (earned - v.income) * k;
  if (p.xp >= v.xp!) v.xpRate = v.xpRate === undefined ? (p.xp - v.xp!) / dt : v.xpRate + ((p.xp - v.xp!) / dt - v.xpRate) * k;
  v.earned = p.stats.goldEarned;
  v.xp = p.xp;
  v.at = m.s.tick;
  // Une attaque laisse des traces : on continue à se fortifier un moment après.
  const alert = m.sc.front ? Math.min(1, m.sc.danger * 0.7) : 0;
  v.siege = Math.max(alert, (v.siege ?? 0) * Math.max(0, 1 - dt / 50));
  for (const role of SHOP_ROLES) if (v[`use:${role}`]) v[`use:${role}`]! *= Math.max(0, 1 - dt / HABIT);
  m.income = Math.max(1, v.income);
}

/** Part de la croissance selon la posture : on n'ouvre pas une mine quand l'ennemi arrive avec un bélier. */
const INVEST: Record<Stance, number> = { calm: 0.75, siege: 0.45, last: 0 };

function goals(m: Mind, stance: Stance, growth: Offer | null, shelter: Offer | null, age: AgePlan, wanted: Option | null): Goals {
  const { temper: t, sc } = m;
  const army = t.army * m.talent.brawl;
  // Plus un investissement rapporte, plus on y met : une mine qui se rembourse en une minute passe avant tout.
  const opening = m.v.waves ? 1 : t.opening;
  const grow = growth ? t.grow * opening * Math.min(3.2, Math.max(0, growth.roi - 0.85) * INVEST[stance]) : 0;
  // Même la plus insouciante finit par poser une première tourelle.
  const least = sc.front ? army * (m.p.base.sockets.some((q) => q) ? 0.06 : 0.22) : 0;
  const def = shelter ? Math.min(1.6, Math.max(least, (shelter.roi - 0.35) * 0.4)) : 0;
  // Une vedette, c'est pour le plaisir autant que pour le calcul. Assiégée, elle les oublie : des bras tout de suite d'abord.
  const star = wanted ? army * t.star * (stance === 'calm' ? 1 : 0.3) : 0;
  const rest = army + star + grow + def;
  return {
    cap: { army: goalGold(m) * 1.05, star: wanted?.cost ?? 0, grow: growth?.cost ?? 0, def: shelter?.cost ?? 0, age: age.cost },
    weight: { army, star, grow, def, age: (t.age * age.part * rest) / Math.max(0.15, 1 - age.part) },
  };
}
