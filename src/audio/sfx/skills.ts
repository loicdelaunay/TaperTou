import type { SkillId } from '../../sim/types';
import { type Buf, type Rng, bell, between, drop, gain, glide, mix, points, reversed, scatter, silence, stack } from '../dsp/core';
import { crackle, fm, noise, osc } from '../dsp/sources';
import { drive, filt, perc, space, tremolo, unit } from '../dsp/shaping';
import { shout } from '../dsp/speech';
import { arc, bonelet, bubble, clang, knock, slap, sparkle, thump, tick, ting, whoosh } from './bricks';
import { type Recipe, recipe } from './types';

/** Compétences des troupes : un son court et reconnaissable au moment où l'effet se produit. */

/** Galop qui accélère. */
const charge = (r: Rng): Buf => {
  const out = silence(0.62);
  for (let i = 0; i < 6; i++) mix(out, stack(0.11, [thump(170, 74, 0.09, 0.7), 0, 1], [slap(r, 900, 0.7, 0.04), 0, 0.7]), 0.5 * (1 - (1 - i / 6) ** 1.35), 0.55 + 0.08 * i);
  return mix(out, whoosh(r, { dur: 0.6, peak: 0.5, f: [300, 1300, 700], q: 1.1, sharp: 1.2 }), 0, 0.7);
};

/** « BONG » : coup qui sonne la cloche. */
const bash = (r: Rng): Buf => drive(stack(0.6,
  [clang(r, 300, 0.5), 0, 0.6], [knock(r, 380, 0.16), 0, 0.9], [thump(210, 72, 0.18, 0.9), 0, 0.7], [tick(r, 1900, 0.014), 0, 0.7],
  [perc(tremolo(osc(0.5, 294), 9, 0.6), 0.002, 0.5), 0, 0.25]), 1.6);

const cleave = (r: Rng): Buf => stack(0.42, [whoosh(r, { dur: 0.4, peak: 0.17, f: [380, 2300, 520], q: 1.4, air: 0.35 }), 0, 1], [whoosh(r, { dur: 0.36, peak: 0.19, f: [160, 700, 240], q: 1.2, tone: 0.1 }), 0.01, 0.6]);

/** « Boing », puis l'air. */
const leap = (r: Rng): Buf => {
  const spring = perc(fm(0.36, (t) => glide(190, 560, 0.3)(t) * (1 + 0.12 * Math.sin(t * 105)), 2.01, 1.6), 0.004, 0.42);
  return stack(0.5, [spring, 0, 0.7], [whoosh(r, { dur: 0.46, peak: 0.16, f: [500, 1900, 900], q: 1.4, sharp: 1.2 }), 0, 0.7], [thump(200, 100, 0.08, 0.5), 0, 0.5]);
};

const volley = (r: Rng): Buf => {
  const out = silence(0.4);
  for (let i = 0; i < 5; i++) mix(out, stack(0.1, [knock(r, 560 + 40 * i, 0.04), 0, 0.7], [slap(r, 2400, 1, 0.03), 0, 0.8]), i * 0.045, 0.9);
  return mix(out, whoosh(r, { dur: 0.3, peak: 0.08, f: [1800, 3600, 1800], q: 1.1, sharp: 1 }), 0.08, 0.6);
};

/** Le tireur retient son souffle : tension, puis un « ting » de certitude. */
const aimed = (r: Rng): Buf => stack(0.5, [unit(gain(filt(noise(0.2, r), 'bp', glide(1300, 3800, 0.2), 5), bell(0.2, 0.17, 1.4))), 0, 0.5], [ting(r, 2637, 0.32), 0.14, 0.8], [tick(r, 3600, 0.008), 0.14, 0.6]);

const grenade = (r: Rng): Buf => stack(0.34, [ting(r, 3800, 0.14), 0, 0.5], [tick(r, 3000, 0.01), 0, 0.6], [whoosh(r, { dur: 0.26, peak: 0.1, f: [600, 1700, 900], q: 1.5, sharp: 1.2 }), 0.06, 0.9]);

/** Clé à cliquet et étincelles. */
const repair = (r: Rng): Buf => {
  const out = silence(0.62);
  for (let i = 0; i < 6; i++) mix(out, stack(0.05, [tick(r, 2700, 0.012), 0, 1], [knock(r, 1500, 0.02), 0, 0.5]), i * 0.04, 0.7);
  mix(out, clang(r, 760, 0.18), 0.28, 0.7);
  mix(out, clang(r, 860, 0.22), 0.41, 0.8);
  return mix(out, unit(perc(filt(crackle(0.25, r, 700), 'hp', 4200), 0.004, 0.25)), 0.41, 0.4);
};

/** « HOUUU-AAAH ! » : quelques gorges bien ouvertes. */
const warcry = (r: Rng): Buf => {
  const out = silence(0.95);
  for (let i = 0; i < 4; i++) {
    const f = between(r, 0.82, 1.3);
    mix(out, unit(shout(r, { dur: 0.8, path: [[0, 'ou'], [0.24, 'ou'], [0.42, 'a'], [1, 'a']], pitch: points([0, 140 * f], [0.2, 170 * f], [0.34, 260 * f], [0.8, 190 * f]), size: between(r, 0.88, 1.14), rasp: 0.55, breath: 0.2, attack: 0.03, release: 0.25, onset: 'h' })), between(r, 0, 0.06), 0.5);
  }
  return space(drive(out, 2), 0.3, 0.3, { t60: 0.8, size: 1.4, damp: 3400 });
};

/** « Gna-gna-gna ! » : la moquerie universelle, nasillarde. */
const taunt = (r: Rng): Buf => {
  const out = silence(0.85);
  const f = between(r, 0.94, 1.08);
  [392, 392, 330, 440, 392].forEach((n, i) => mix(out, unit(shout(r, { dur: i === 4 ? 0.22 : 0.12, path: [[0, 'i'], [0.35, 'è'], [1, 'è']], pitch: n * f, size: 1.28, rasp: 0.2, breath: 0.08, attack: 0.008, release: 0.04 })), i * 0.14, 0.8));
  return out;
};

const net = (r: Rng): Buf => stack(0.42, [tremolo(whoosh(r, { dur: 0.32, peak: 0.12, f: [700, 1900, 800], q: 1.2, air: 0.2, sharp: 1.2 }), 24, 0.7), 0, 1], [slap(r, 1200, 0.8, 0.08), 0.26, 0.7], [knock(r, 900, 0.03), 0.28, 0.3]);

const summon = (r: Rng): Buf => space(stack(0.62,
  [reversed(sparkle(r, [2349.3, 1760, 1174.7], 0.05, 0.16)), 0, 0.5], [gain(osc(0.1, glide(170, 760, 0.09)), bell(0.1, 0.06, 1)), 0.28, 0.9], [slap(r, 1500, 0.7, 0.09), 0.3, 0.7], [thump(180, 80, 0.12, 0.4), 0.3, 0.6]), 0.2, 0.3, { t60: 0.7, size: 1, damp: 5000 });

const barrier = (r: Rng): Buf => {
  const up = perc(fm(0.62, points([0, 220], [0.14, 660], [0.62, 588]), 1.414, points([0, 5], [0.16, 1.2], [0.62, 0.4])), 0.02, 0.7);
  return stack(0.66, [up, 0, 0.8], [perc(tremolo(osc(0.64, points([0, 440], [0.14, 1320], [0.6, 1176]), 'tri'), 27, 0.5), 0.02, 0.8), 0, 0.2], [slap(r, points([0, 1500], [0.14, 6200], [0.4, 4200]), 1.2, 0.4, 0.05), 0, 0.5]);
};

const emp = (r: Rng): Buf => stack(0.4, [osc(0.16, glide(300, 3800, 0.15), 'tri'), 0, 0.5], [gain(arc(r, 0.36, 130), bell(0.36, 0.16, 0.7)), 0, 0.8], [tick(r, 1900, 0.014), 0.15, 0.8]);

const smoke = (r: Rng): Buf => {
  const puff = gain(filt(noise(0.75, r), 'bp', points([0, 3600], [0.1, 2200], [0.75, 900]), 0.6), points([0, 0], [0.015, 1], [0.2, 0.6], [0.75, 0]));
  return stack(0.76, [unit(puff), 0, 1], [thump(180, 84, 0.12, 0.4), 0, 0.6], [ting(r, 2900, 0.1), 0, 0.2]);
};

/** Couperet. */
const execute = (r: Rng): Buf => {
  const slide = gain(filt(noise(0.24, r), 'bp', glide(2300, 8200, 0.22), 3.4), bell(0.24, 0.2, 1.5));
  return drive(stack(0.62, [unit(slide), 0, 0.7], [drive(tick(r, 1800, 0.018), 3), 0.2, 1], [ting(r, 2300, 0.36), 0.2, 0.5], [thump(170, 48, 0.2, 1), 0.2, 0.8], [slap(r, 1300, 0.6, 0.08), 0.2, 0.7]), 1.4);
};

/** Aspiration : une paille dans une âme presque vide. */
const drain = (r: Rng): Buf => {
  const suck = reversed(whoosh(r, { dur: 0.46, peak: 0.08, f: [2600, 1900, 500], q: 2.4, sharp: 1 }));
  const wail = shout(r, { dur: 0.46, path: [[0, 'ou'], [1, 'i']], pitch: glide(190, 520, 0.44), size: 1.15, breath: 0.5, attack: 0.2, release: 0.05 });
  return scatter(stack(0.5, [suck, 0, 0.9], [unit(wail), 0, 0.5]), r, 7, 0.08, 0.42, (u) => bubble(r, 380 + 300 * u), (u) => 0.2 + 0.4 * u);
};

const raise = (r: Rng): Buf => {
  const out = stack(0.95, [unit(perc(filt(crackle(0.7, r, drop(4500, 500, 0.6)), 'bp', 850, 0.6), 0.02, 0.75)), 0, 0.7]);
  mix(out, unit(shout(r, { dur: 0.85, path: [[0, 'ou'], [1, 'ô']], pitch: glide(82, 150, 0.8), size: 0.9, rasp: 0.6, breath: 0.35, attack: 0.25, release: 0.3 })), 0, 0.7);
  for (let i = 0; i < 7; i++) mix(out, bonelet(r, 560 * 1.12 ** i), 0.2 + i * 0.07, 0.4);
  return out;
};

const cloud = (r: Rng): Buf => scatter(unit(gain(filt(noise(0.85, r), 'bp', points([0, 5200], [0.2, 3000], [0.85, 2300]), 0.8), points([0, 0], [0.03, 1], [0.3, 0.55], [0.85, 0]))), r, 9, 0.05, 0.7, () => bubble(r, 330), (u) => 0.5 * (1 - 0.5 * u));

const barrage = (r: Rng): Buf => {
  const out = stack(0.7, [gain(osc(0.2, points([0, 1500], [0.09, 2100], [0.2, 1900]), 'tri'), bell(0.2, 0.1, 1)), 0, 0.35]);
  for (let i = 0; i < 4; i++) mix(out, stack(0.2, [perc(osc(0.17, drop(300, 120, 0.06)), 0.001, 0.17), 0, 1], [slap(r, 900, 0.6, 0.05), 0, 0.7]), 0.12 + i * 0.12, 0.8);
  return out;
};

const blink = (r: Rng): Buf => stack(0.42,
  [gain(osc(0.13, glide(2400, 180, 0.12), 'saw'), bell(0.13, 0.03, 0.8)), 0, 0.4], [slap(r, 2600, 0.8, 0.09), 0.1, 0.6],
  [gain(osc(0.16, glide(200, 3000, 0.14), 'saw'), bell(0.16, 0.12, 0.8)), 0.16, 0.45], [slap(r, 3800, 0.7, 0.1), 0.29, 0.8]);

const mark = (r: Rng): Buf => stack(0.3, [perc(osc(0.07, 1396.9, 'square', 0, 0.35), 0.002, 0.07), 0, 0.4], [perc(osc(0.16, 1864.7, 'square', 0, 0.35), 0.002, 0.16), 0.085, 0.5], [ting(r, 3729, 0.12), 0.085, 0.3]);

const overcharge = (r: Rng): Buf => {
  const rev = filt(osc(0.7, points([0, 70], [0.4, 310], [0.7, 280]), 'saw'), 'bp', points([0, 500], [0.4, 2400], [0.7, 1900]), 0.9);
  return drive(gain(stack(0.72, [unit(rev), 0, 0.8], [gain(arc(r, 0.6, 105), (t) => t / 0.6), 0.05, 0.6]), points([0, 0], [0.06, 0.7], [0.42, 1], [0.72, 0])), 2);
};

/** Compétences actives qui ont leur propre bruit. Les autres passent par les impacts, les tirs ou les états. */
export const SKILLS = {
  charge: recipe(3, charge), bash: recipe(3, bash, -13), cleave: recipe(3, cleave), leap: recipe(3, leap), volley: recipe(2, volley), aimed: recipe(2, aimed, -16),
  grenade: recipe(3, grenade, -16), repair: recipe(3, repair, -17), warcry: recipe(2, warcry, -13), taunt: recipe(3, taunt, -15), net: recipe(2, net),
  summon: recipe(3, summon, -15), barrier: recipe(2, barrier, -16), emp: recipe(2, emp, -15), smoke: recipe(2, smoke, -16), execute: recipe(3, execute, -12),
  drain: recipe(3, drain, -16), raise: recipe(2, raise, -14), cloud: recipe(2, cloud, -16), barrage: recipe(2, barrage, -14), blink: recipe(3, blink, -15),
  mark: recipe(2, mark, -18), overcharge: recipe(2, overcharge, -15),
} satisfies Partial<Record<SkillId, Recipe>>;
