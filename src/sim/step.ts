import type { CommandEnvelope, SimEvent, SimState, Team } from './types';
import { LANE_DEPTH, PACE, TICK_RATE } from './constants';
import { makeCtx } from './ctx';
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
import { randRange } from './rng';

/**
 * Avance la partie d'un tick (50 ms). Modifie `s` sur place et renvoie ce qui s'est passé,
 * pour le rendu, le son et l'interface.
 */
export function step(s: SimState, commands: readonly CommandEnvelope[] = []): SimEvent[] {
  const c = makeCtx(s);
  s.tick++;
  applyCommands(c, commands);
  if (s.winner === null) {
    tickAi(c);
    tickEconomy(c);
    if (s.survival) tickSurvival(c);
    if (s.campaign) tickCampaign(c);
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
    if (s.config.mode === 'skirmish' && s.suddenDeath < 0 && s.tick >= PACE[s.config.pace].suddenDeath * TICK_RATE) {
      s.suddenDeath = s.tick;
      c.ev.push({ k: 'suddenDeath' });
    }
    checkEnd(c.s, c.ev);
  }
  return c.ev;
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

/** Défi « Ciel capricieux » : une frappe neutre au hasard, qui ne vise personne en particulier. */
function tickStorm(c: ReturnType<typeof makeCtx>): void {
  const s = c.s;
  if (!s.config.mutators.includes('storm') || s.tick % (14 * TICK_RATE) !== 0 || s.units.length === 0) return;
  const p = s.players[Math.floor(randRange(s, 0, s.players.length))]!;
  const x = randRange(s, s.width * 0.3, s.width * 0.7);
  c.ev.push({ k: 'power', player: p.id, slot: 0, power: 'storm', age: p.age, x, r: 190, delay: 1.2 });
  for (let i = 0; i < 7; i++) {
    s.scheduled.push({
      at: s.tick + 24 + i * 5, k: 'strike', owner: p.id, team: p.team, x: x + randRange(s, -170, 170), y: randRange(s, 14, LANE_DEPTH - 14),
      r: 78, p: 60, age: p.age, a: 0, b: 'storm',
    });
  }
}
