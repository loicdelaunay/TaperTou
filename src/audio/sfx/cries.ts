import type { RaceId } from '../../sim/types';
import { type Buf, type Rng, bell, between, drop, gain, glide, mix, pickOf, points, scatter, silence, stack } from '../dsp/core';
import { fm, noise, osc } from '../dsp/sources';
import { crush, drive, filt, perc, space, tremolo, unit } from '../dsp/shaping';
import { type Shout, type Vowel, shout } from '../dsp/speech';
import { arc, bubble, tick } from './bricks';
import { type Recipe, recipe } from './types';

/**
 * Petites voix de chaque peuple, sans un mot intelligible : on doit reconnaître l'humeur, pas la langue.
 * « big » sert aux géants et aux champions, « talk » accompagne une réplique à l'écran, « cheer » est poussé par toute une bande.
 */
export type Cry = 'spawn' | 'die' | 'crit' | 'level' | 'big' | 'talk' | 'cheer';

/** Baragouin : `n` syllabes au débit de `gap` s, la voix descend et la dernière traîne ou interroge. */
function babble(r: Rng, n: number, gap: number, say: (melody: number, dur: number) => Buf): Buf {
  const out = silence(n * gap * 1.15 + 0.5);
  const asks = r() < 0.35;
  let at = 0;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const last = i === n - 1;
    mix(out, say((1.14 - 0.24 * u) * (last && asks ? 1.4 : 1) * between(r, 0.92, 1.1), gap * (last ? 1.7 : between(r, 0.75, 1))), at, last ? 0.9 : between(r, 0.65, 0.95));
    at += gap * (r() < 0.16 ? 1.7 : between(r, 0.92, 1.1));
  }
  return out;
}
const VOWELS: readonly Vowel[] = ['a', 'é', 'è', 'i', 'o', 'ô', 'ou', 'eu'];
type Voices = Record<Exclude<Cry, 'cheer'>, (r: Rng) => Buf>;

/** La bande s'ébranle : six voix presque ensemble, chacune à sa hauteur. */
const cheer = (one: (r: Rng, variant: number) => Buf): Recipe => recipe(2, (r) => {
  const out = silence(1.1);
  for (let i = 0; i < 6; i++) mix(out, unit(one(r, i)), between(r, 0, 0.2), between(r, 0.5, 1));
  return space(out, 0.2, 0.25, { t60: 0.7, size: 1.2, damp: 3600 });
}, -16);

/* ───────────────────────── Humains : cartoon, voix perchées ───────────────────────── */

interface Word {
  dur: number;
  path: Shout['path'];
  /** Hauteurs réparties sur la durée, en Hz. */
  pitch: readonly number[];
  onset?: Shout['onset'];
  rasp?: number;
}
const curve = (dur: number, p: readonly number[]): ((t: number) => number) => points(...p.map((f, i) => [(i / (p.length - 1)) * dur, f] as const));

const HUMAN: Record<Exclude<Cry, 'big' | 'talk' | 'cheer'>, readonly Word[]> = {
  spawn: [
    { dur: 0.2, path: [[0, 'o'], [1, 'ô']], pitch: [230, 330, 300], onset: 'h' }, // hop !
    { dur: 0.27, path: [[0, 'i'], [0.35, 'a'], [1, 'a']], pitch: [210, 340, 240] }, // yah !
    { dur: 0.32, path: [[0, 'ou'], [0.4, 'è'], [1, 'è']], pitch: [200, 320, 210] }, // ouais !
    { dur: 0.25, path: [[0, 'è'], [1, 'é']], pitch: [260, 370, 300], onset: 'h' }, // hé !
    { dur: 0.36, path: [[0, 'a'], [0.3, 'a'], [0.5, 'é'], [1, 'é']], pitch: [220, 240, 330, 290] }, // allez !
  ],
  die: [
    { dur: 0.42, path: [[0, 'a'], [0.45, 'a'], [1, 'i']], pitch: [330, 470, 230] }, // aïe !
    { dur: 0.46, path: [[0, 'ou'], [0.4, 'ou'], [1, 'i']], pitch: [300, 410, 190] }, // ouille !
    { dur: 0.6, path: [[0, 'a'], [0.6, 'a'], [1, 'eu']], pitch: [340, 280, 110], rasp: 0.75 }, // argh
    { dur: 0.72, path: [[0, 'ou'], [0.2, 'a'], [0.7, 'a'], [1, 'ô']], pitch: [260, 480, 360, 140] }, // ouaaah
    { dur: 0.3, path: [[0, 'eu'], [1, 'ô']], pitch: [240, 210, 120], onset: 'g' }, // gueu
    { dur: 0.38, path: [[0, 'ou'], [1, 'u']], pitch: [280, 520, 440], onset: 'p' }, // pouh !
  ],
  crit: [
    { dur: 0.22, path: [[0, 'a'], [1, 'a']], pitch: [300, 360, 220], onset: 'h', rasp: 0.35 }, // ha !
    { dur: 0.32, path: [[0, 'i'], [0.25, 'a'], [1, 'a']], pitch: [260, 430, 300], rasp: 0.3 }, // yaaa !
    { dur: 0.2, path: [[0, 'è'], [1, 'è']], pitch: [330, 380, 260], onset: 't' }, // tè !
    { dur: 0.24, path: [[0, 'o'], [1, 'o']], pitch: [240, 300, 200], onset: 'p', rasp: 0.3 }, // paf !
  ],
  level: [
    { dur: 0.56, path: [[0, 'ou'], [0.45, 'ou'], [1, 'ou']], pitch: [250, 330, 560, 460] }, // wouhou !
    { dur: 0.46, path: [[0, 'i'], [0.3, 'è'], [1, 'a']], pitch: [260, 420, 480, 330] }, // yeaaah
    { dur: 0.34, path: [[0, 'a'], [0.5, 'a'], [1, 'a']], pitch: [300, 440, 460], onset: 'h' }, // haha !
  ],
};

const human = (cry: keyof typeof HUMAN) => (r: Rng, v: number): Buf => {
  const w = HUMAN[cry][v % HUMAN[cry].length]!;
  const f = between(r, 0.84, 1.2);
  const b = shout(r, {
    dur: w.dur, path: w.path, pitch: curve(w.dur, w.pitch.map((p) => p * f)), size: between(r, 1.08, 1.26), breath: 0.13, attack: 0.014, release: w.dur * 0.3,
    rasp: w.rasp ?? 0.08, ...(w.onset ? { onset: w.onset } : {}),
  });
  return drive(unit(b), 1.6);
};

const chat = (r: Rng): Buf => {
  const f = between(r, 0.8, 1.15) * 235;
  return babble(r, 7, 0.125, (m, dur) => {
    const onset = pickOf(r, ['p', 't', 'k', 'g', 'h', undefined] as const);
    return unit(shout(r, { dur, path: [[0, pickOf(r, VOWELS)], [1, pickOf(r, VOWELS)]], pitch: glide(f * m * 1.05, f * m * 0.94, dur), size: 1.15, breath: 0.1, attack: 0.01, release: 0.035, ...(onset ? { onset } : {}) }));
  });
};

/* ───────────────────────── Reptiles : sifflements et raclements de gorge ───────────────────────── */

const scaly = (r: Rng, dur: number, from: number, to: number, hiss: number, path: Shout['path']): Buf => {
  const throat = shout(r, { dur, path, pitch: points([0, from], [dur * 0.25, Math.max(from, to) * 1.2], [dur, to]), size: 0.92, rasp: 1, breath: 0.4, attack: 0.02, release: dur * 0.4 });
  const air = gain(filt(noise(dur, r), 'bp', glide(3600, 6600, dur), 1.3), bell(dur, dur * 0.3, 0.8));
  return drive(stack(dur, [tremolo(unit(throat), between(r, 24, 33), 0.55), 0, 0.8], [unit(tremolo(air, 41, 0.35)), 0, hiss]), 1.8);
};
const REPTILE: Voices = {
  spawn: (r) => scaly(r, between(r, 0.3, 0.42), 105, 150, 0.8, [[0, 'eu'], [1, 'è']]),
  die: (r) => scaly(r, between(r, 0.45, 0.65), 620, 95, 0.55, [[0, 'i'], [0.4, 'è'], [1, 'ô']]),
  crit: (r) => mix(scaly(r, 0.26, 190, 130, 1, [[0, 'è'], [1, 'a']]), tick(r, 3000, 0.02), 0, 0.5),
  level: (r) => scaly(r, 0.55, 130, 280, 0.6, [[0, 'ô'], [0.5, 'a'], [1, 'è']]),
  talk: (r) => babble(r, 6, 0.15, (m, dur) => scaly(r, dur * 1.1, 118 * m, 100 * m, 0.9, [[0, pickOf(r, VOWELS)], [1, pickOf(r, VOWELS)]])),
  big: (r) => space(drive(unit(shout(r, { dur: 1.3, path: [[0, 'è'], [0.25, 'a'], [1, 'ô']], pitch: points([0, 150], [0.25, 290], [1.3, 62]), size: 0.6, rasp: 1, breath: 0.45, attack: 0.05, release: 0.7 })), 3), 0.4, 0.3, { t60: 1.1, size: 1.6, damp: 3000 }),
};

/* ───────────────────────── Machines : bips et vocodeur fatigué ───────────────────────── */

const NOTES = [587.3, 698.5, 784, 880, 1046.5, 1174.7, 1396.9, 1568, 1760];
const bip = (r: Rng, f: number, dur: number): Buf => gain(filt(osc(dur, (t) => f * (1 + 0.02 * Math.sin(t * 160)), 'square', r(), between(r, 0.25, 0.5)), 'lp', f * 4, 0.9), bell(dur, dur * 0.25, 0.5));
/** Suite de bips : `rising` donne l'humeur, vers le haut ou vers le bas. */
const chatter = (r: Rng, n: number, rising: number): Buf => {
  const out = silence(n * 0.085 + 0.1);
  let k = rising > 0 ? 1 : 6;
  for (let i = 0; i < n; i++) {
    const f = NOTES[Math.max(0, Math.min(NOTES.length - 1, k))]!;
    const slide = r() < 0.35;
    const t = between(r, 0.05, 0.085);
    mix(out, slide ? gain(osc(t, glide(f, f * 2 ** (rising * 0.6), t), 'tri'), bell(t, t * 0.3, 0.6)) : bip(r, f, t), i * 0.082, 0.8);
    k += rising * (1 + Math.floor(r() * 2)) + (r() < 0.25 ? -rising * 2 : 0);
  }
  return out;
};
const robot = (r: Rng, dur: number, pitch: number, path: Shout['path']): Buf => {
  const b = shout(r, { dur, path, pitch, size: 0.95, shaky: 0, breath: 0.02, source: 'square', attack: 0.006, release: 0.05 });
  return crush(tremolo(unit(b), 62, 0.5), 6, 4);
};
const MACHINE: Voices = {
  spawn: (r) => stack(0.5, [chatter(r, 3, 1), 0, 0.8], [robot(r, 0.14, 147, [[0, pickOf(r, ['o', 'a', 'é'] as Vowel[])], [1, 'i']]), 0.26, 0.5]),
  die: (r) => {
    const off = perc(filt(osc(0.7, drop(between(r, 620, 880), 45, 0.75), 'square', 0, 0.35), 'lp', drop(5200, 300, 0.6), 1.2), 0.003, 0.95);
    return stack(0.75, [tremolo(off, points([0, 34], [0.7, 9]), 0.7), 0, 0.7], [robot(r, 0.22, 110, [[0, 'a'], [1, 'ô']]), 0, 0.5], [arc(r, 0.12, 120), 0.03, 0.3]);
  },
  crit: (r) => stack(0.32, [chatter(r, 2, 1), 0, 0.8], [robot(r, 0.1, 196, [[0, 'a'], [1, 'a']]), 0.17, 0.7]),
  level: (r) => chatter(r, 6, 1),
  talk: (r) => babble(r, 7, 0.13, (m, dur) => (r() < 0.3 ? bip(r, pickOf(r, NOTES) * 0.5, dur * 0.7) : robot(r, dur, pickOf(r, [110, 130.8, 146.8]) * (m > 1.3 ? 1.5 : 1), [[0, pickOf(r, VOWELS)], [1, pickOf(r, VOWELS)]]))),
  big: (r) => {
    const voice = shout(r, { dur: 1.1, path: [[0, 'ou'], [0.4, 'a'], [1, 'ô']], pitch: points([0, 49], [0.3, 73.4], [1.1, 55]), size: 0.72, shaky: 0, breath: 0.04, source: 'square', attack: 0.05, release: 0.4 });
    return space(drive(stack(1.15, [tremolo(unit(voice), 31, 0.6), 0, 0.9], [perc(fm(1.1, 73.4, 2.01, drop(5, 1, 0.8)), 0.01, 1.2), 0, 0.4]), 2.4), 0.4, 0.3, { t60: 1, size: 1.4, damp: 3400 });
  },
};

/* ───────────────────────── Morts-vivants : plaintes et ricanements ───────────────────────── */

const moan = (r: Rng, dur: number, pitch: readonly number[], path: Shout['path'], breath: number): Buf => {
  const f = between(r, 0.86, 1.18);
  const c = curve(dur, pitch.map((p) => p * f));
  const b = shout(r, { dur, path, pitch: (t) => c(t) * (1 + 0.035 * Math.sin(t * 36)), size: 1.02, breath, rasp: 0.2, attack: dur * 0.22, release: dur * 0.4 });
  return space(unit(b), 0.35, 0.5, { t60: 0.9, size: 1.1, damp: 3000 });
};
/** Rire saccadé : même syllabe, de plus en plus basse. */
const cackle = (r: Rng, n: number, f0: number, vowel: Vowel, gap: number): Buf => {
  const out = silence(n * gap + 0.12);
  const f = f0 * between(r, 0.9, 1.15);
  for (let i = 0; i < n; i++) mix(out, unit(shout(r, { dur: gap * 0.95, path: [[0, vowel], [1, vowel]], pitch: glide(f * 0.93 ** i, f * 0.8 * 0.93 ** i, gap), size: 1.1, breath: 0.3, rasp: 0.35, onset: 'h', attack: 0.01, release: 0.05 })), i * gap, 0.9 - i * 0.08);
  return space(out, 0.25, 0.35, { t60: 0.7, size: 1, damp: 3400 });
};
const UNDEAD: Voices = {
  spawn: (r) => moan(r, between(r, 0.45, 0.62), [130, 210, 170], [[0, 'ou'], [1, 'ô']], 0.35),
  die: (r) => moan(r, between(r, 0.6, 0.85), [330, 240, 90], [[0, 'a'], [0.4, 'ô'], [1, 'ou']], 0.5),
  crit: (r) => cackle(r, 3, 330, 'é', 0.1),
  level: (r) => cackle(r, 4, 240, 'a', 0.13),
  talk: (r) => space(babble(r, 5, 0.22, (m, dur) => unit(shout(r, { dur: dur * 1.15, path: [[0, pickOf(r, VOWELS)], [1, 'ou']], pitch: glide(132 * m, 112 * m, dur), size: 1.02, breath: 0.4, rasp: 0.35, attack: 0.04, release: 0.09 }))), 0.35, 0.45, { t60: 0.9, size: 1.1, damp: 3000 }),
  big: (r) => {
    const out = silence(1.5);
    for (const f of [73.4, 87.3, 110]) mix(out, moan(r, 1.2, [f, f * 1.3, f * 0.8], [[0, 'ou'], [0.5, 'a'], [1, 'ou']], 0.4), between(r, 0, 0.1), 0.6);
    return scatter(drive(out, 1.8), r, 4, 0, 1, () => bubble(r, 140), () => 0.1);
  },
};

const set = (t: Voices): Record<Cry, Recipe> => ({
  spawn: recipe(4, t.spawn, -18), die: recipe(5, t.die, -16), crit: recipe(3, t.crit, -16), level: recipe(2, t.level, -17), big: recipe(2, t.big, -13),
  talk: recipe(3, t.talk, -18), cheer: cheer(t.spawn),
});

export const CRIES: Record<RaceId, Record<Cry, Recipe>> = {
  humans: {
    spawn: recipe(5, human('spawn'), -18), die: recipe(6, human('die'), -16), crit: recipe(4, human('crit'), -16), level: recipe(3, human('level'), -17),
    talk: recipe(4, chat, -18), cheer: cheer(human('spawn')),
    big: recipe(2, (r) => space(drive(unit(shout(r, { dur: 1.1, path: [[0, 'o'], [0.2, 'a'], [1, 'a']], pitch: points([0, 95], [0.2, 165], [1.1, 88]), size: 0.72, rasp: 0.85, breath: 0.25, attack: 0.03, release: 0.5, onset: 'h' })), 2.6), 0.4, 0.3, { t60: 1, size: 1.5, damp: 3200 }), -13),
  },
  reptiles: set(REPTILE),
  machines: set(MACHINE),
  undead: set(UNDEAD),
};
