import type { AgeId, RaceId, SimState } from '../../src/sim/index';
import { enter, evolve, type Actor, type Shot, type View } from './take';

/** Couleurs des camps : bleu à gauche, rouge à droite, comme dans une partie à deux. */
const BLUE = 0;
const RED = 3;
const duel = (left: RaceId, right: RaceId, age?: AgeId): Actor[] => [
  { name: 'René Rififi', race: left, color: BLUE, ...(age !== undefined ? { age } : {}) },
  { name: 'Kevin 3000', race: right, color: RED, ...(age !== undefined ? { age } : {}) },
];

/* ── Caméras ── */

const ease = (t: number): number => t * t * (3 - 2 * t);
/** Travelling d'un cadrage à l'autre, en douceur. */
const travel = (a: View, b: View, seconds: number) => () => (t: number): View => {
  const k = ease(Math.min(1, Math.max(0, t / seconds)));
  return { x: a.x + (b.x - a.x) * k, zoom: a.zoom + (b.zoom - a.zoom) * k };
};
/** Milieu de la ligne de front : entre la troupe la plus avancée de chaque camp. */
function front(s: SimState): number {
  let left = -1;
  let right = s.width + 1;
  for (const u of s.units) {
    if (u.team === 0) left = Math.max(left, u.x);
    else right = Math.min(right, u.x);
  }
  if (left < 0 || right > s.width) return s.width / 2;
  return (left + right) / 2;
}
/** Suit le front avec du retard, en avançant ou en reculant lentement. */
const follow = (from: number, to: number, seconds: number, shift = 0) => () => {
  let x = NaN;
  let last = 0;
  return (t: number, s: SimState): View => {
    const f = front(s) + shift;
    x = Number.isNaN(x) ? f : x + (f - x) * (1 - Math.exp(-1.6 * Math.max(0, t - last)));
    last = t;
    return { x, zoom: from + (to - from) * Math.min(1, t / seconds) };
  };
};

/* ── Troupes ── */

const line = (s: SimState, player: number, defs: string[], at: number, gap = 62): void =>
  defs.forEach((d, i) => enter(s, player, d, at - i * gap, { y: 14 + ((i * 47) % 92) }));

const troop = (race: RaceId, age: AgeId, roles: string): string[] =>
  [...roles].map((c) => `${race}_${age}_${({ m: 'melee', r: 'ranged', h: 'heavy', f: 'fast', s: 'special', g: 'giant' } as Record<string, string>)[c]!}`);

const AGES_FR = ['Préhistoire', 'Antiquité', 'Moyen Âge', 'Âge de la poudre', 'Âge moderne', 'Âge futuriste'];
/** Un âge toutes les deux mesures et demie : la base se transforme en tombant pile sur le temps. */
const BEAT = 2.6;

export const SHOTS: Shot[] = [
  {
    id: 'bosse', seconds: 6.4,
    match: { map: 'canyon', seed: 3, cast: duel('humans', 'humans') },
    setup: (s) => {
      enter(s, 0, 'humans_0_melee', 960, { y: 60 });
      enter(s, 1, 'humans_0_melee', 960, { y: 62 });
    },
    camera: travel({ x: 1930, zoom: 1.25 }, { x: 1930, zoom: 1.6 }, 6.4),
    bars: 'never',
  },
  {
    id: 'ages', seconds: BEAT * 6,
    match: { map: 'canyon', seed: 9, cast: duel('humans', 'undead') },
    before: 0.5,
    cues: Array.from({ length: 6 }, (_, age) => ({
      at: age * BEAT,
      run: (s: SimState) => {
        line(s, 0, troop('humans', age as AgeId, 'mhrfms'), 330);
        if (age < 5) evolve(s, 0, BEAT);
      },
    })),
    camera: travel({ x: 900, zoom: 1.02 }, { x: 1010, zoom: 0.94 }, BEAT * 6),
    captions: AGES_FR.map((text, i) => ({ from: i * BEAT + 0.05, to: (i + 1) * BEAT, text, place: 'top' as const, tone: i % 2 ? ('recit' as const) : ('bulle' as const) })),
    bars: 'never',
  },
];
