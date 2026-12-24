import type { MatchConfig, PlayerSetup, SimState } from '../types';
import { TICK_RATE, sec } from '../constants';
import { MISSIONS, type Fort, type MissionDef, getMission } from '../data/missions';
import { gateOf } from '../layout';
import { turretCost, wallHpAt } from '../queries';
import { place, startCampaign } from './campaign';
import { foesFor } from './rules';
import { FIRST_PREP } from './survival';

/**
 * Le salon ne remplit que le camp gauche en survie et en campagne : c'est ici que le camp adverse est ajouté.
 * Ne modifie jamais la configuration reçue : on peut relancer une partie avec le même objet.
 */
export function fullConfig(asked: MatchConfig): MatchConfig {
  if (asked.mode === 'skirmish') return asked;
  const allies = asked.players.filter((p) => p.team === 0);
  const colors = [3, 4, 5, 9, 11, 10, 8, 7, 6, 2, 1, 0].filter((k) => !allies.some((p) => p.color === k));
  if (asked.mode === 'survival') {
    const horde: PlayerSetup = {
      name: 'Horde', title: '', team: 1, slot: 0, race: 'undead', color: colors[4]!, controller: { kind: 'horde' }, portal: true, age: asked.startAge,
    };
    return { ...asked, players: [...allies, horde] };
  }
  const m = asked.missionId ? getMission(asked.missionId) : MISSIONS[0]!;
  const maxAge = asked.mutators.includes('ageLock') && asked.maxAge < m.maxAge ? asked.maxAge : m.maxAge;
  return {
    ...asked,
    missionId: m.id,
    map: m.map,
    pace: 'normal', // les délais des missions sont écrits pour ce rythme
    startAge: m.startAge,
    maxAge: maxAge < m.startAge ? m.startAge : maxAge,
    mutators: [...new Set([...asked.mutators, ...(m.mutators ?? [])])].sort(),
    players: [
      // L'histoire est celle d'un peuple : le premier joueur le mène, ses renforts viennent d'où ils veulent.
      ...allies.map((p, i) => (i === 0 ? { ...p, race: m.race } : p)),
      ...foesFor(m.foes, allies.length).map((f, slot): PlayerSetup => ({
        name: f.name, title: '', team: 1, slot, race: f.race, color: colors[slot]!,
        controller: f.brain === 'script' ? { kind: 'horde' } : { kind: 'ai', ...f.brain },
        age: f.age ?? m.startAge,
        ...(f.portal ? { portal: true } : {}),
      })),
    ],
  };
}

/** Prépare l'état propre au mode, une fois les joueurs créés. */
export function startMode(s: SimState): void {
  if (s.config.mode === 'skirmish') return;
  // Portails : la ligne à tenir est à mi-chemin entre la base alliée de devant et la brume.
  const front = Math.max(...s.config.players.filter((p) => p.team === 0).map((p) => gateOf(s.config, p)));
  for (const p of s.players) if (s.config.players[p.id]!.portal) p.base.portal = { line: (front + p.base.gate) / 2 };
  if (s.config.mode === 'survival') {
    s.survival = { wave: 0, phase: 'prep', t: sec(FIRST_PREP), toSpawn: [], bossId: -1, cleared: 0 };
    s.outposts.push({ x: (front + s.players.at(-1)!.base.gate) / 2, owner: -1, prog: 0, cd: 0 });
    return;
  }
  const m = getMission(s.config.missionId!);
  startCampaign(s, m);
  furnish(s, m);
}

/** Bases préparées, or de départ et avant-postes d'une mission. */
function furnish(s: SimState, m: MissionDef): void {
  const list = foesFor(m.foes, s.players.filter((p) => p.team === 0).length);
  let i = 0;
  for (const p of s.players) {
    if (p.team === 0) {
      if (m.gold !== undefined) p.gold = m.gold;
      build(s, p.id, m.fort);
    } else {
      const f = list[i++]!;
      p.gold += f.gold ?? 0;
      if (f.noChampion) p.champion = { status: 'dead', t: Number.MAX_SAFE_INTEGER, level: 1, xp: 0, unit: -1 };
      build(s, p.id, f.fort);
      if (p.base.portal && typeof m.line === 'number') p.base.portal.line = place(s, m.line);
    }
  }
  for (const at of m.outposts ?? []) s.outposts.push({ x: place(s, at), owner: -1, prog: 0, cd: 0 });
}

function build(s: SimState, id: number, fort: Fort | undefined): void {
  if (!fort || s.config.mutators.includes('noTurrets')) return;
  const p = s.players[id]!;
  if (fort.wall) {
    const hp = wallHpAt(p, fort.wall);
    p.base.wall = { level: fort.wall, hp, maxHp: hp };
  }
  fort.turrets?.slice(0, p.base.sockets.length).forEach((type, k) => {
    p.base.sockets[k] = { type, age: p.age, cd: TICK_RATE, tid: -1, aim: 0, spent: turretCost(p, type) };
  });
}
