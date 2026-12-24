import type { CommandEnvelope, SimEvent, SimState, Team } from './types';
import { LANE_DEPTH, PACE, TICK_RATE } from './constants';
import { type Ctx, frontBase, makeCtx } from './ctx';
import { applyCommands } from './commands';
import { tickAi } from './ai/index';
import { tickEconomy } from './economy';
import { tickOutposts } from './outposts';
import { tickProjectiles } from './projectiles';
import { tickScheduled, tickZones } from './powers';
import { tickStructures } from './structures';
import { tickUnits } from './units';
import { tickSurvival } from './modes/survival';
import { tickCampaign } from './modes/campaign';
import { rand, randRange } from './rng';

/**
 * Avance la partie d'un tick (50 ms). Modifie `s` sur place et renvoie ce qui s'est passé,
 * pour le rendu, le son et l'interface.
 */
export function step(s: SimState, commands: readonly CommandEnvelope[] = []): SimEvent[] {
  const c = makeCtx(s, rand(s) < 0.5 ? 0 : 1);
  advance(c, commands);
  return c.ev;
}

/** Le tick lui-même. `c.first` décide quel camp passe en premier (voir ctx.ts). */
export function advance(c: Ctx, commands: readonly CommandEnvelope[]): void {
  const s = c.s;
  s.tick++;
  applyCommands(c, commands);
  if (s.winner === null) {
    tickAi(c);
    tickEconomy(c);
    tickStorm(c);
  }
  tickScheduled(c);
  tickUnits(c);
  tickProjectiles(c);
  tickZones(c);
  tickStructures(c);
  tickOutposts(c);
  s.units = s.units.filter((u) => u.hp > 0);
  for (const q of s.corpses) q.t--;
  s.corpses = s.corpses.filter((q) => q.t > 0);

  if (s.winner === null) {
    // Les modes passent en dernier : ils lisent les événements du tick et décident seuls de la fin.
    if (s.survival) tickSurvival(c);
    if (s.campaign) tickCampaign(c);
    if (s.config.mode === 'skirmish' && s.suddenDeath < 0 && s.tick >= PACE[s.config.pace].suddenDeath * TICK_RATE) {
      s.suddenDeath = s.tick;
      c.ev.push({ k: 'suddenDeath' });
    }
    checkEnd(s, c.ev);
  }
}

function checkEnd(s: SimState, ev: SimEvent[]): void {
  if (s.config.mode !== 'skirmish') return; // survie et campagne décident elles-mêmes
  const up: [boolean, boolean] = [false, false];
  for (const p of s.players) if (p.alive) up[p.team] = true;
  if (up[0] && up[1]) return;
  finish(s, ev, up[0] ? 0 : up[1] ? 1 : -1);
}

export function finish(s: SimState, ev: SimEvent[], winner: Team | -1): void {
  if (s.winner !== null) return;
  s.winner = winner;
  s.endTick = s.tick;
  ev.push({ k: 'end', winner });
}

/** Défi « Ciel capricieux » : une frappe au hasard entre les deux camps, sans propriétaire : elle touche tout le monde. */
function tickStorm(c: Ctx): void {
  const s = c.s;
  if (!s.config.mutators.includes('storm') || s.tick % (14 * TICK_RATE) !== 0 || s.units.length === 0) return;
  const left = frontBase(s, 0);
  const right = frontBase(s, 1);
  if (!left || !right) return;
  const age = left.age > right.age ? left.age : right.age;
  const x = randRange(s, left.base.gate + 300, right.base.gate - 300);
  c.ev.push({ k: 'power', player: -1, slot: 0, power: 'storm', age, x, r: 190, delay: 1.2 });
  for (let i = 0; i < 7; i++) {
    s.scheduled.push({
      at: s.tick + 24 + i * 5, k: 'strike', owner: -1, team: c.first, x: x + randRange(s, -170, 170), y: randRange(s, 14, LANE_DEPTH - 14),
      r: 78, p: 60, age, a: 0, b: 'storm',
    });
  }
}
