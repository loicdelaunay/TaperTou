import {
  type AgeId, type MatchConfig, type RaceId, type SimEvent, type SimState, type Team, UNITS, createMatch, spawnUnit, step,
} from '../../src/sim/index';

/** Batailles d'essai : une vraie partie entre IA, ou une mêlée bien plus dense que tout ce que le jeu produit. */
export interface Battle {
  state: SimState;
  /** Avance d'un tick et rend ce qui s'est passé. */
  next(): SimEvent[];
}

const RACES: readonly RaceId[] = ['humans', 'reptiles', 'machines', 'undead'];

function config(seed: number, races: readonly RaceId[], age: AgeId, kind: 'ai' | 'horde'): MatchConfig {
  const half = races.length / 2;
  return {
    mode: 'skirmish', seed, pace: 'normal', map: 'canyon', mutators: [], startAge: age, maxAge: 5, missionId: null,
    players: races.map((race, i) => ({
      name: `Essai ${i}`, title: '', team: (i < half ? 0 : 1) as Team, slot: i % half, race, color: i,
      controller: kind === 'ai' ? { kind: 'ai', difficulty: 'hard', personality: 'balanced' } : { kind: 'horde' },
    })),
  };
}

/** Partie IA contre IA, avancée en silence jusqu'à `skip` secondes. */
export function match(seed: number, races: readonly RaceId[], age: AgeId, skip = 0): Battle {
  const state = createMatch(config(seed, races, age, 'ai'));
  for (let i = 0; i < skip * 20 && state.winner === null; i++) step(state);
  return { state, next: () => step(state) };
}

/** Mêlée de 3 contre 3 : `perSecond` renforts par camp et par seconde, directement au contact, plus un pouvoir de temps en temps. */
export function brawl(seed: number, age: AgeId, perSecond = 6): Battle {
  const state = createMatch(config(seed, ['humans', 'machines', 'reptiles', 'undead', 'reptiles', 'machines'], age, 'horde'));
  const pools = RACES.map((race) => Object.values(UNITS).filter((u) => u.race === race && u.age === age && u.role !== 'champion' && u.role !== 'summon'));
  const mid = state.width / 2;
  let debt = 0;
  let r = seed;
  const roll = (n: number): number => {
    r = (Math.imul(r, 1103515245) + 12345) >>> 0;
    return (r >>> 8) % n;
  };
  return {
    state,
    next: () => {
      debt += perSecond / 20;
      while (debt >= 1) {
        debt--;
        for (const team of [0, 1] as const) {
          const mates = state.players.filter((p) => p.team === team);
          const p = mates[roll(mates.length)]!;
          const pool = pools[RACES.indexOf(p.race)]!;
          spawnUnit(state, p, pool[roll(pool.length)]!.id, { x: mid + (team === 0 ? -1 : 1) * (160 + roll(220)), y: 10 + roll(110), act: 'walk', level: 1 + roll(5) });
        }
      }
      const powers = state.tick % 90 === 0 ? [{ player: roll(6), cmd: { k: 'power' as const, slot: roll(3) as 0 | 1 | 2, x: mid } }] : [];
      for (const p of state.players) p.powers = [0, 0, 0];
      return step(state, powers);
    },
  };
}

/** Où regarder : au milieu de la mêlée la plus fournie. */
export function focus(state: SimState, last: number): number {
  const xs = state.units.filter((u) => u.act !== 'walk' && u.act !== 'spawn').map((u) => u.x).sort((a, b) => a - b);
  const x = xs.length > 0 ? xs[xs.length >> 1]! : last;
  return last + (x - last) * 0.04;
}
