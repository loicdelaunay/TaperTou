import type { SimState } from './types';

/**
 * Générateur pseudo-aléatoire déterministe (mulberry32). L'état tient dans state.rng (uint32),
 * donc il est sauvegardé et resynchronisé avec le reste.
 */
export function rand(state: { rng: number }): number {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const chance = (s: { rng: number }, p: number): boolean => p > 0 && rand(s) < p;
export const randRange = (s: { rng: number }, a: number, b: number): number => a + (b - a) * rand(s);
export const randInt = (s: { rng: number }, n: number): number => Math.floor(rand(s) * n);
export function pick<T>(s: { rng: number }, list: readonly T[]): T {
  return list[Math.floor(rand(s) * list.length)] as T;
}

/** Empreinte rapide de l'état, pour détecter une désynchronisation entre joueurs. */
export function hashState(s: SimState): number {
  let h = 0x811c9dc5 ^ s.tick;
  const mix = (n: number): void => {
    // Deux moitiés d'un nombre à virgule, sans tableau typé pour rester simple et portable.
    const i = Math.trunc(n);
    const f = Math.trunc((n - i) * 1048576);
    h = Math.imul(h ^ (i | 0), 0x01000193);
    h = Math.imul(h ^ (f | 0), 0x01000193);
    h ^= h >>> 13;
  };
  mix(s.rng);
  mix(s.nextId);
  mix(s.units.length);
  for (const u of s.units) {
    mix(u.id);
    mix(u.x);
    mix(u.y);
    mix(u.hp);
    mix(u.shield);
    mix(u.level);
    mix(u.tid);
    mix(u.cd);
    mix(u.fx.length);
  }
  mix(s.projectiles.length);
  mix(s.zones.length);
  mix(s.corpses.length);
  mix(s.scheduled.length);
  for (const p of s.players) {
    mix(p.gold);
    mix(p.xp);
    mix(p.age);
    mix(p.mine);
    mix(p.evolving?.t ?? -1);
    mix(p.research?.t ?? -1);
    mix(p.champion.t);
    mix(p.queue.length);
    mix(p.techs.length);
    for (const t of p.powers) mix(t);
    mix(p.base.hp);
    mix(p.base.shield);
    mix(p.base.wall.hp);
    mix(p.base.trap.cd);
    for (const t of p.base.sockets) mix(t ? t.spent : -1);
  }
  for (const o of s.outposts) mix(o.prog);
  return h >>> 0;
}
