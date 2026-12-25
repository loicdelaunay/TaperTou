import {
  UNITS, createMatch, spawnUnit, step,
  type AgeId, type CommandEnvelope, type MatchConfig, type MutatorId, type Pace, type PlayerCommand, type PlayerState, type RaceId,
  type SimEvent, type SimState, type Team, type Unit, type UnitDef, type WeaponDef,
} from '../../src/sim/index';
import { makeCtx, type Ctx } from '../../src/sim/ctx';
import type { Blow } from '../../src/sim/fight';
import { refreshPlayer } from '../../src/sim/state';

/*
 * Outils communs aux tests du cœur : de petites arènes sans IA et des unités de test écrites à la main,
 * pour ne dépendre ni des vraies fiches ni de leur équilibrage.
 */

export interface ArenaOptions {
  races?: RaceId[];
  /** Joueurs par équipe. */
  size?: number;
  seed?: number;
  pace?: Pace;
  mutators?: MutatorId[];
  startAge?: AgeId;
  maxAge?: AgeId;
  ai?: boolean;
}

export function config(o: ArenaOptions = {}): MatchConfig {
  const size = o.size ?? 1;
  const races = o.races ?? ['humans'];
  return {
    mode: 'skirmish', seed: o.seed ?? 1, pace: o.pace ?? 'normal', map: 'canyon', mutators: o.mutators ?? [],
    startAge: o.startAge ?? 0, maxAge: o.maxAge ?? 5, missionId: null,
    players: Array.from({ length: size * 2 }, (_, i) => ({
      name: `J${i}`, title: '', team: (i < size ? 0 : 1) as Team, slot: i % size, race: races[i % races.length]!, color: i,
      controller: o.ai ? { kind: 'ai', difficulty: 'normal', personality: 'balanced' } as const : { kind: 'human' } as const,
    })),
  };
}

export const arena = (o: ArenaOptions = {}): SimState => createMatch(config(o));
/** Milieu du terrain, là où se passent la plupart des essais. */
export const mid = (s: SimState): number => s.width / 2;

let serial = 0;
type Over = Partial<Omit<UnitDef, 'weapon' | 'melee'>> & { weapon?: Partial<WeaponDef>; melee?: Partial<WeaponDef> };

const SWORD: WeaponDef = { kind: 'melee', dmg: 10, type: 'slash', pen: 0, range: 24, cooldown: 1, windup: 0.3, fx: 'sword' };
/** Assez pénétrant pour ne jamais ricocher par surprise (des humains côte à côte gagnent du blindage). */
export const BOW: WeaponDef = { kind: 'projectile', dmg: 10, type: 'pierce', pen: 20, range: 300, cooldown: 1.2, windup: 0.3, projSpeed: 600, fx: 'arrow' };

/** Enregistre une unité de test et renvoie son id. Par défaut : un épéiste sans hasard (ni critique, ni esquive). */
export function def(over: Over = {}): string {
  const id = `test_${serial++}`;
  const { weapon, melee, ...rest } = over;
  (UNITS as Record<string, UnitDef>)[id] = {
    id, race: 'humans', age: 0, role: 'melee', name: { fr: id, en: id }, flavor: { fr: '', en: '' }, cost: 100, train: 1, pop: 1,
    hp: 1000, armor: 0, armorType: 'leather', speed: 80, radius: 22, crit: 0, critMult: 2, dodge: 0, ricochet: 0, tags: ['organic'], skills: [],
    look: { rig: 'biped', scale: 1, prompt: '' },
    ...rest,
    weapon: { ...SWORD, ...weapon },
    ...(melee ? { melee: { ...SWORD, ...melee } } : {}),
  };
  return id;
}

/** Cible inerte : ne marche pas, ne vise rien, ne frappe pas. */
export const dummy = (over: Over = {}): string => def({ speed: 0, ...over, weapon: { range: -1000, ...over.weapon } });

export interface PlaceOptions {
  y?: number;
  level?: number;
  life?: number;
  hp?: number;
}

/** Pose une unité prête à agir : pas de temps de sortie, armes et compétences chargées. */
export function place(s: SimState, player: number, id: string, x: number, o: PlaceOptions = {}): Unit {
  const u = spawnUnit(s, s.players[player]!, id, { y: 65, act: 'walk', x, ...o });
  u.cd = 0;
  u.scd.fill(0);
  return u;
}

/** Avance de n ticks et renvoie tous les événements. */
export function run(s: SimState, n: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    ev.push(...step(s));
    each?.();
  }
  return ev;
}

/** Avance jusqu'à ce que la condition soit vraie. Échoue après max ticks. */
export function until(s: SimState, ok: () => boolean, max = 2500, ev: SimEvent[] = []): SimEvent[] {
  for (let i = 0; i < max; i++) {
    if (ok()) return ev;
    ev.push(...step(s));
  }
  if (!ok()) throw new Error(`condition jamais remplie en ${max} ticks`);
  return ev;
}

/** Avance jusqu'au premier événement de cette sorte, inclus. */
export function waitFor(s: SimState, k: SimEvent['k'], max = 600): SimEvent[] {
  const ev: SimEvent[] = [];
  until(s, () => ev.some((e) => e.k === k), max, ev);
  return ev;
}

export const command = (player: number, cmd: PlayerCommand): CommandEnvelope => ({ player, cmd });
/** Envoie des commandes d'un joueur dans un même tick. */
export const order = (s: SimState, player: number, ...cmds: PlayerCommand[]): SimEvent[] => step(s, cmds.map((cmd) => command(player, cmd)));

export function pick<K extends SimEvent['k']>(ev: readonly SimEvent[], k: K): Extract<SimEvent, { k: K }>[] {
  return ev.filter((e) => e.k === k) as Extract<SimEvent, { k: K }>[];
}

/** Donne des technologies sans passer par la recherche. */
export function learn(s: SimState, player: number, ...techs: string[]): PlayerState {
  const p = s.players[player]!;
  p.techs.push(...techs);
  refreshPlayer(s, p);
  return p;
}

/** Un coup neutre, à personnaliser. */
export const blow = (src: Unit | null, over: Partial<Blow> = {}): Blow => ({
  owner: src?.owner ?? 0, team: src?.team ?? 0, src, dmg: 100, type: 'slash', pen: 0, crit: 0, critMult: 2, how: 'melee', fx: 'sword', dir: 1,
  knock: 0, structMul: 1, hunter: 1, ...over,
});

export const ctx = (s: SimState): Ctx => makeCtx(s);
export const alive = (s: SimState, u: Unit): boolean => s.units.some((v) => v.id === u.id && v.hp > 0);
export const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / list.length;
