import type { PlayerState, SimState, SurvivalState } from '../types';
import { TICK_RATE, sec } from '../constants';
import type { Ctx } from '../ctx';
import { getUnit } from '../data/index';
import { addEffect } from '../effects';
import { refreshPlayer } from '../state';
import { finish } from '../step';
import { MAX_ALIVE, emerge, fallBack, stagger } from './portal';
import { windfall } from './rules';
import { BOSS_EVERY, type Wave, buildWave } from './waves';

/**
 * Survie : des vagues de plus en plus lourdes sortent d'un portail indestructible.
 *
 * Personne ne peut camper devant la sortie, pour trois raisons : la horde traverse la brume du portail sans être
 * touchable, les troupes alliées ne peuvent pas entrer dans cette brume, et elles tiennent d'elles-mêmes une ligne
 * loin devant leur base tant que rien n'approche (holdPoint, dans units.ts). Quand la base de devant tombe,
 * la horde continue sur la suivante, comme dans une escarmouche.
 */

/** Secondes de préparation avant la première vague, entre deux vagues, et après un boss. */
export const FIRST_PREP = 35;
const PREP = 20;
const PREP_AFTER_BOSS = 28;
/** Au-delà de ce délai sans nouvelle sortie, les traînards s'énervent : une vague finit toujours. */
const RAGE_AFTER = 90 * TICK_RATE;

const alliesOf = (s: SimState): PlayerState[] => s.players.filter((p) => p.team === 0 && p.alive);

/** Aperçu de la prochaine vague à venir (composition, thème, boss, prime), ou null hors survie. */
export function upcomingWave(s: SimState): Wave | null {
  return s.survival ? buildWave(s.config, s.survival.wave + 1, alliesOf(s).length) : null;
}

/** Vague en cours ou tout juste repoussée, null avant la première. */
export function currentWave(s: SimState): Wave | null {
  return s.survival && s.survival.wave > 0 ? buildWave(s.config, s.survival.wave, alliesOf(s).length) : null;
}

export function tickSurvival(c: Ctx): void {
  const s = c.s;
  const v = s.survival!;
  const horde = s.players.find((p) => p.base.portal)!;
  const allies = alliesOf(s);
  if (allies.length === 0) {
    finish(s, c.ev, -1);
    return;
  }
  fallBack(c);
  if (v.phase === 'prep') {
    if (--v.t <= 0) begin(c, v, horde);
    return;
  }
  v.t++;
  release(c, v, horde);
  if (v.toSpawn.length > 0 || s.scheduled.some((e) => e.k === 'rise' && e.owner === horde.id)) return;
  // Les invocations temporaires ne retiennent pas la vague suivante.
  const left = s.units.filter((u) => u.owner === horde.id && u.life === 0);
  if (left.length === 0) {
    clear(c, v, allies);
    return;
  }
  if (v.t > RAGE_AFTER && v.t % (5 * TICK_RATE) === 0) {
    const k = Math.min(20, Math.floor((v.t - RAGE_AFTER) / (10 * TICK_RATE)) + 1);
    for (const u of left) {
      addEffect(c, u, 'might', 6, 0.15 * k, horde.id);
      addEffect(c, u, 'haste', 6, 0.05 * k, horde.id);
    }
  }
}

function begin(c: Ctx, v: SurvivalState, horde: PlayerState): void {
  const s = c.s;
  const w = buildWave(s.config, v.wave + 1, alliesOf(s).length);
  v.wave = w.n;
  v.phase = 'fight';
  v.t = 0;
  v.bossId = -1;
  v.fury = w.fury;
  horde.age = w.age;
  refreshPlayer(s, horde);
  v.toSpawn = schedule(s, horde, w);
  c.ev.push({ k: 'wave', n: w.n, boss: w.boss !== null });
  if (w.boss) c.ev.push({ k: 'dialog', portrait: w.boss.def, name: getUnit(w.boss.def).name, text: w.boss.taunt });
}

/** Répartit la vague en groupes. Dans un groupe, les lents partent d'abord : tout le monde arrive ensemble. */
function schedule(s: SimState, horde: PlayerState, w: Wave): SurvivalState['toSpawn'] {
  const { x, gate, portal } = horde.base;
  const run = Math.abs(x - gate) / 1.6 + Math.abs(gate - portal!.line) * 0.6;
  const squads: SurvivalState['toSpawn'][] = Array.from({ length: w.squads }, () => []);
  if (w.boss) squads[0]!.push({ def: w.boss.def, at: 0, level: w.boss.level, boss: { hp: w.boss.hp, dmg: w.boss.dmg, size: w.boss.size, age: w.age } });
  let i = 0;
  for (const g of w.units) for (let k = 0; k < g.count; k++) squads[i++ % w.squads]!.push({ def: g.def, at: 0, level: g.level });
  squads.forEach((squad, q) => {
    const wait = stagger(squad.map((e) => e.def), run, 0.12);
    squad.forEach((e, k) => {
      e.at = s.tick + sec(1 + q * 9 + wait[k]!);
    });
  });
  return squads.flat().sort((a, b) => a.at - b.at);
}

function release(c: Ctx, v: SurvivalState, horde: PlayerState): void {
  const s = c.s;
  let alive = 0;
  for (const u of s.units) if (u.owner === horde.id) alive++;
  while (v.toSpawn.length > 0 && v.toSpawn[0]!.at <= s.tick && alive < MAX_ALIVE) {
    const e = v.toSpawn.shift()!;
    const u = emerge(c, horde, e.def, { level: e.level, ...(e.boss ? { boss: e.boss } : {}) });
    if (e.boss) v.bossId = u.id;
    alive++;
    v.t = 0;
  }
}

function clear(c: Ctx, v: SurvivalState, allies: PlayerState[]): void {
  const s = c.s;
  const w = buildWave(s.config, v.wave, allies.length);
  v.cleared = v.wave;
  v.phase = 'prep';
  v.bossId = -1;
  v.t = sec(v.wave % BOSS_EVERY === 0 ? PREP_AFTER_BOSS : PREP);
  c.ev.push({ k: 'waveClear', n: v.wave });
  const gold = w.reward * windfall(s);
  for (const p of allies) {
    p.gold += gold;
    p.stats.goldEarned += gold;
    c.ev.push({ k: 'gold', player: p.id, amount: gold, x: p.base.x, y: 65, why: 'wave' });
    // Les maçons passent entre deux vagues, sinon l'usure déciderait de tout.
    p.base.hp = Math.min(p.base.maxHp, p.base.hp + p.base.maxHp * 0.04);
  }
}
