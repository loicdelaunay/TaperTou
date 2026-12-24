import { type Buf, type Pcm, type Rng, bell, between, clamp, drop, gain, glide, mix, points, reversed, scatter, silence, stack } from '../dsp/core';
import { crackle, fm, modes, noise, osc } from '../dsp/sources';
import { drive, filt, perc, reverb, space, tremolo, unit } from '../dsp/shaping';
import { shout } from '../dsp/speech';
import { INSTRUMENTS } from '../music/instruments';
import { midiOf } from '../music/score';
import { arc, bonelet, boom, bubble, clang, knock, pebble, rain, scrap, slap, sparkle, splinter, thump, tick, ting, toll, whoosh } from './bricks';
import { type Recipe, recipe } from './types';
import { phrase } from './world';

/**
 * Pouvoirs. « call » accompagne l'annonce au sol : le son enfle jusqu'au premier impact, qui tombe
 * exactement à la fin du délai. « hit » est joué à chaque impact.
 */

/** Quelque chose tombe du ciel : sifflement qui descend et enfle. */
function falling(r: Rng, dur: number, from: number, to: number, body: number): Buf {
  const f = (t: number): number => glide(from, to, dur)(t) * (1 + 0.012 * Math.sin(t * 60));
  const swell = (t: number): number => clamp(t / dur, 0, 1) ** 2.2 * clamp((dur - t) / 0.02, 0, 1);
  const out = stack(dur, [osc(dur, f, 'tri'), 0, 0.5], [unit(filt(noise(dur, r), 'bp', f, 5)), 0, 0.7]);
  if (body > 0) mix(out, unit(filt(noise(dur, r, 'pink'), 'lp', glide(260, 1500, dur), 0.8)), 0, body);
  return unit(gain(out, swell));
}

function several(r: Rng, dur: number, n: number, make: () => Buf): Buf {
  const out = silence(dur);
  for (let i = 0; i < n; i++) {
    const b = make();
    mix(out, b, dur - b.length / 44100 - (i ? between(r, 0, 0.22) : 0), 1 - 0.18 * i);
  }
  return out;
}

const wide = (b: Buf, tail: number, wet: number, t60: number): Pcm => {
  const [l, r] = reverb(b, b.length / 44100 + tail, { t60, size: 1.9, damp: 3200, pre: 0.02 });
  for (let i = 0; i < l.length; i++) {
    const dry = b[i] ?? 0;
    l[i] = dry + l[i]! * wet;
    r[i] = dry + r[i]! * wet;
  }
  return [l, r];
};

/* ───────────────────────── La frappe, âge par âge ───────────────────────── */

const callMeteor = (r: Rng): Buf => {
  const out = several(r, 1.15, 3, () => falling(r, between(r, 0.8, 1.1), between(r, 1700, 2300), between(r, 330, 460), 0.9));
  return drive(mix(out, unit(gain(filt(crackle(1.15, r, 700), 'bp', 1900, 0.6), (t) => (t / 1.15) ** 2)), 0, 0.35), 1.6);
};
const hitMeteor = (r: Rng): Buf => mix(boom(r, { size: 1.05, debris: pebble, fire: 1, tail: 0.4 }), slap(r, points([0, 4200], [0.5, 1600]), 0.6, 0.6, 0.02), 0.04, 0.25);

const callArrows = (r: Rng): Buf => {
  const out = silence(1.15);
  for (let i = 0; i < 12; i++) mix(out, stack(0.09, [thump(220, 140, 0.06, 0.4), 0, 0.6], [slap(r, 1700, 1, 0.03), 0, 0.7]), 0.02 + 0.2 * r(), between(r, 0.2, 0.5));
  const flight = tremolo(filt(noise(1.05, r), 'bp', points([0, 2600], [0.45, 5200], [1.05, 2300]), 1.1), points([0, 24], [1.05, 38]), 0.45);
  mix(out, unit(gain(flight, points([0, 0], [0.12, 0.5], [0.5, 0.35], [1.03, 1], [1.05, 0]))), 0.1, 0.8);
  return mix(out, unit(gain(filt(crackle(1.1, r, 380), 'bp', 2500, 0.6), (t) => t)), 0, 0.3);
};
const hitArrows = (r: Rng): Buf => stack(0.5,
  [slap(r, drop(3400, 1300, 0.02), 0.8, 0.03), 0, 1], [knock(r, between(r, 520, 700), 0.06), 0, 0.6], [thump(230, 100, 0.08, 0.5), 0, 0.5],
  [slap(r, points([0, 420], [0.07, 1500], [0.4, 520]), 0.6, 0.4, 0.03), 0.012, 0.75], [unit(perc(filt(crackle(0.45, r, 420), 'bp', 2700, 0.6), 0.02, 0.45)), 0.02, 0.35]);

const callRocks = (r: Rng): Buf => {
  const out = several(r, 1.15, 3, () => falling(r, between(r, 0.8, 1.05), between(r, 900, 1200), between(r, 170, 230), 1.1));
  const creak = tremolo(filt(osc(0.34, glide(95, 150, 0.34), 'saw'), 'bp', 780, 1.4), 27, 0.85);
  return mix(mix(out, unit(gain(creak, bell(0.34, 0.2, 1))), 0, 0.3), stack(0.3, [knock(r, 170, 0.2), 0, 0.8], [thump(150, 70, 0.16), 0, 0.6]), 0.3, 0.45);
};
const hitRocks = (r: Rng): Buf => space(drive(mix(stack(1, [thump(140, 38, 0.42, 1), 0, 0.8], [slap(r, drop(2300, 380, 0.08), 0.5, 0.3), 0, 1], [tick(r, 1600, 0.02), 0, 0.6]), rain(r, 0.95, 20, () => pebble(r, 820), 1.3), 0.03, 0.5), 2), 0.3, 0.22, { t60: 0.8, size: 1.5, damp: 2400, pre: 0.02 });

const callMortars = (r: Rng): Buf => {
  const out = several(r, 1.15, 3, () => falling(r, between(r, 0.55, 0.8), between(r, 2100, 2700), between(r, 700, 900), 0.4));
  for (let i = 0; i < 5; i++) mix(out, stack(0.25, [perc(osc(0.2, drop(260, 105, 0.08)), 0.001, 0.2), 0, 1], [slap(r, 700, 0.6, 0.06), 0, 0.6]), 0.02 + i * 0.13 + between(r, 0, 0.03), 0.55);
  return out;
};

const callPlanes = (r: Rng): Buf => {
  // Un avion passe : l'effet Doppler fait chuter le ton quand il est au plus près
  const near = 1.02;
  const f = (t: number): number => 1 / (1 + 0.55 * Math.tanh((t - near) * 3.4));
  const jet = stack(1.9,
    [unit(filt(noise(1.9, r), 'bp', (t) => 1350 * f(t), 0.7)), 0, 0.9], [unit(filt(noise(1.9, r, 'pink'), 'lp', (t) => 620 * f(t), 0.8)), 0, 0.9],
    [filt(osc(1.9, (t) => 236 * f(t), 'saw'), 'bp', (t) => 1100 * f(t), 0.8), 0, 0.35], [osc(1.9, (t) => 1910 * f(t), 'tri'), 0, 0.1]);
  gain(jet, (t) => 1 / (1 + ((t - near) * 4.2) ** 2));
  const radio = tremolo(filt(noise(0.13, r), 'bp', 1900, 2), 60, 0.8);
  return mix(drive(jet, 2), unit(radio), 0, 0.16);
};

const callOrbital = (r: Rng): Buf => {
  const up = (t: number): number => clamp(t / 1.15, 0, 1) ** 2;
  const hum = stack(1.2, [osc(1.2, glide(92, 740, 1.15), 'saw'), 0, 0.5], [osc(1.2, glide(93.4, 748, 1.15), 'saw'), 0, 0.5], [osc(1.2, glide(370, 2960, 1.15), 'tri'), 0, 0.4]);
  const out = gain(filt(hum, 'lp', glide(500, 7000, 1.15), 1.2), (t) => up(t) * clamp((1.17 - t) / 0.02, 0, 1));
  const lock = silence(1.2);
  for (let i = 0; i < 7; i++) mix(lock, perc(osc(0.05, 1760), 0.002, 0.05), 1.1 * (1 - (1 - i / 7) ** 1.6), 0.8);
  return mix(mix(unit(out), lock, 0, 0.22), unit(gain(filt(noise(1.2, r), 'bp', glide(900, 7000, 1.15), 1.5), up)), 0, 0.35);
};
/** Le rayon lui-même, tenu pendant tous les impacts. */
const beamOrbital = (r: Rng): Pcm => {
  const d = 1.95;
  const core = stack(d, [osc(d, (t) => 110 * (1 + 0.01 * Math.sin(t * 50)), 'saw'), 0, 0.5], [osc(d, 164.8, 'saw'), 0, 0.4], [osc(d, 55.3, 'square'), 0, 0.4]);
  filt(core, 'lp', (t) => 1700 + 900 * Math.sin(t * 23), 1.3);
  const fry = tremolo(filt(noise(d, r), 'bp', (t) => 4300 + 1200 * Math.sin(t * 9), 0.7), 57, 0.45);
  const out = stack(d + 0.1, [unit(core), 0, 0.8], [unit(fry), 0, 0.6], [thump(180, 40, 0.5, 1), 0, 0.8], [drive(tick(r, 900, 0.03), 4), 0, 0.8]);
  return wide(drive(gain(out, points([0, 1], [d - 0.35, 0.85], [d, 0])), 2), 0.5, 0.35, 1.4);
};
const hitOrbital = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.14);
  return drive(stack(0.5, [filt(perc(fm(0.4, drop(980 * f, 90 * f, 0.2), 1.51, drop(12, 1, 0.24)), 0.001, 0.38), 'lp', 7000), 0, 0.8], [slap(r, drop(6200, 900, 0.1), 0.6, 0.2, 0.002), 0, 0.9], [thump(200, 52, 0.22, 0.9), 0, 0.6]), 1.6);
};

/* ───────────────────────── Humains ───────────────────────── */

const callSupply = (r: Rng): Buf => {
  // Sifflet à coulisse : la caisse descend au bout de son parachute
  const slide = gain(osc(0.72, (t) => glide(1700, 560, 0.7)(t) * (1 + 0.02 * Math.sin(t * 40)), 'sine'), points([0, 0], [0.05, 0.6], [0.66, 1], [0.72, 0]));
  return stack(0.72, [slide, 0, 0.7], [whoosh(r, { dur: 0.7, peak: 0.6, f: [900, 600, 500], q: 1, sharp: 1 }), 0, 0.5]);
};
const hitSupply = (r: Rng): Buf => space(stack(1.5,
  [thump(130, 48, 0.24, 0.8), 0, 0.8], [knock(r, 210, 0.16), 0, 0.8], [slap(r, 1100, 0.6, 0.09), 0, 0.8], [rain(r, 0.4, 8, () => splinter(r)), 0.02, 0.4],
  [phrase(r, 'trumpet', 0.9, [['A4', 0, 0.09, 0.8], ['D5', 0.1, 0.09, 0.9], ['F#5', 0.2, 0.36, 1]]), 0.2, 0.32], [sparkle(r, [1174.7, 1480, 1760, 2349.3], 0.06, 0.45), 0.34, 0.4]), 0.3, 0.3, { t60: 0.9, size: 1.3, damp: 5000 });

const callAmbush = (r: Rng): Buf => phrase(r, 'trumpet', 0.95, [['D4', 0, 0.09, 0.9], ['D4', 0.12, 0.06, 0.8], ['D4', 0.2, 0.06, 0.8], ['A4', 0.28, 0.12, 1], ['F#4', 0.42, 0.1, 0.9], ['A4', 0.54, 0.34, 1]]);
const hitAmbush = (r: Rng): Buf => stack(0.34,
  [gain(osc(0.07, glide(260, 1100, 0.06)), bell(0.07, 0.04, 1)), 0, 0.7], [slap(r, 3400, 0.7, 0.16, 0.01), 0, 0.7], [slap(r, 2400, 0.8, 0.09, 0.01), 0.09, 0.4], [thump(190, 90, 0.09, 0.4), 0.05, 0.5]);

/* ───────────────────────── Reptiliens ───────────────────────── */

const callSwamp = (r: Rng): Buf => scatter(stack(0.75, [unit(gain(filt(noise(0.75, r, 'brown'), 'lp', glide(200, 700, 0.7), 1.5), (t) => t / 0.75)), 0, 0.6]), r, 14, 0, 0.66, (u) => bubble(r, 200 + 320 * u), (u) => 0.3 + 0.6 * u, 0.7);
const hitSwamp = (r: Rng): Buf => {
  const out = silence(3.6);
  mix(out, stack(0.6, [thump(210, 48, 0.36, 0.8), 0, 0.9], [slap(r, points([0, 700], [0.06, 1900], [0.4, 520]), 0.8, 0.4, 0.004), 0, 1], [bubble(r, 150), 0.06, 0.7]), 0, 1);
  scatter(out, r, 44, 0.12, 3.4, () => bubble(r, 250), (u) => 0.5 * (1 - 0.75 * u), 1);
  return mix(out, unit(gain(filt(noise(3.4, r), 'bp', 4800, 0.7), points([0, 0], [0.2, 1], [3.4, 0]))), 0.1, 0.1);
};

const dino = (r: Rng, dur: number, f: number): Buf => {
  const roar = shout(r, { dur, path: [[0, 'è'], [0.25, 'a'], [1, 'ô']], pitch: points([0, 190 * f], [dur * 0.2, 330 * f], [dur, 85 * f]), size: 0.62, rasp: 1, breath: 0.45, attack: 0.05, release: dur * 0.5 });
  return unit(drive(roar, 3));
};
const callStampede = (r: Rng): Pcm => {
  const d = 3.3;
  const out = silence(d);
  // Le troupeau approche, passe (vers 1,9 s), s'éloigne
  const near = points([0, 0.05], [0.9, 0.5], [1.9, 1], [d, 0]);
  for (let t = 0.05; t < d - 0.3; t += between(r, 0.035, 0.075)) mix(out, stack(0.16, [thump(between(r, 85, 130), 46, 0.14, 0.7), 0, 1], [slap(r, 420, 0.7, 0.05), 0, 0.5]), t, 0.5 * near(t));
  mix(out, unit(gain(filt(noise(d, r, 'brown'), 'lp', 150, 0.8), near)), 0, 0.7);
  mix(out, dino(r, 1, 1), 0.35, 0.5);
  mix(out, dino(r, 0.8, 1.35), 1.25, 0.42);
  mix(out, dino(r, 0.9, 0.8), 1.8, 0.45);
  return wide(drive(out, 1.6), 0.4, 0.3, 1.2);
};
const hitStampede = (r: Rng): Buf => drive(mix(stack(0.34, [thump(120, 42, 0.2, 0.9), 0, 0.9], [thump(140, 52, 0.16, 0.9), 0.06, 0.7], [slap(r, 600, 0.6, 0.12), 0, 0.9], [slap(r, 800, 0.6, 0.1), 0.06, 0.6]), rain(r, 0.3, 5, () => pebble(r, 1000)), 0.03, 0.3), 1.8);

/* ───────────────────────── Machines ───────────────────────── */

const callEmp = (r: Rng): Buf => {
  const whine = stack(0.75, [osc(0.75, glide(260, 5200, 0.72), 'tri'), 0, 0.6], [osc(0.75, glide(65, 520, 0.72), 'saw'), 0, 0.35]);
  return mix(gain(whine, (t) => clamp(t / 0.7, 0, 1) ** 1.5 * clamp((0.75 - t) / 0.02, 0, 1)), gain(arc(r, 0.7, 120), (t) => t / 0.7), 0, 0.3);
};
const hitEmp = (r: Rng): Pcm => {
  const off = perc(filt(osc(1.5, drop(1250, 32, 1.3), 'saw'), 'lp', drop(6000, 200, 1.1), 1.5), 0.003, 1.6);
  const ring = perc(fm(1.3, drop(2300, 70, 0.9), 1.41, drop(10, 1, 0.8)), 0.002, 1.2);
  const out = stack(1.6, [drive(tick(r, 700, 0.04), 5), 0, 1], [arc(r, 1, 85), 0.01, 0.8], [ring, 0, 0.5], [unit(off), 0.04, 0.45], [thump(190, 34, 0.6, 1), 0, 0.8]);
  return wide(drive(out, 1.5), 0.6, 0.35, 1.5);
};

const callColossus = (r: Rng): Buf => {
  const out = falling(r, 1.12, 760, 120, 1.4);
  for (let i = 0; i < 5; i++) mix(out, perc(osc(0.08, i % 2 ? 880 : 1174.7, 'square', 0, 0.4), 0.002, 0.08), 0.05 + i * 0.16, 0.16);
  return out;
};
const hitColossus = (r: Rng): Pcm => {
  const out = silence(2.2);
  mix(out, stack(1, [thump(150, 30, 0.8, 1), 0, 1], [slap(r, drop(2400, 260, 0.12), 0.5, 0.5), 0, 1], [clang(r, 150, 1), 0, 0.6], [drive(tick(r, 900, 0.03), 4), 0, 0.8]), 0, 1);
  scatter(out, r, 18, 0.06, 1.3, () => (r() < 0.5 ? scrap(r, 1300) : pebble(r, 900)), (u) => 0.4 * (1 - u), 1.3);
  // Il se met sous tension : servomoteurs, bip satisfait
  mix(out, unit(gain(filt(osc(0.6, glide(70, 330, 0.55), 'square', 0, 0.35), 'bp', 900, 0.8), bell(0.6, 0.4, 1))), 0.95, 0.35);
  mix(out, perc(osc(0.12, 1174.7, 'square', 0, 0.3), 0.003, 0.12), 1.62, 0.18);
  mix(out, perc(osc(0.18, 1760, 'square', 0, 0.3), 0.003, 0.18), 1.74, 0.18);
  return wide(drive(out, 1.7), 0.5, 0.35, 1.6);
};

/* ───────────────────────── Morts-vivants ───────────────────────── */

const groan = (r: Rng, dur: number, f: number): Buf => unit(shout(r, {
  dur, path: [[0, 'ou'], [0.45, 'ô'], [1, 'eu']], pitch: points([0, 92 * f], [dur * 0.5, 138 * f], [dur, 74 * f]), size: 0.9, rasp: 0.7, breath: 0.35, attack: dur * 0.3, release: dur * 0.4,
}));

const callRaise = (r: Rng): Buf => stack(0.8, [gain(groan(r, 0.78, 0.8), (t) => t / 0.7), 0, 0.7], [unit(gain(filt(crackle(0.75, r, 1500), 'bp', 700, 0.7), (t) => t)), 0, 0.7], [toll(r, 73.4, 0.8), 0, 0.4]);
const hitRaise = (r: Rng): Pcm => {
  const out = silence(2);
  mix(out, stack(0.8, [thump(110, 40, 0.4, 0.7), 0, 0.8], [unit(perc(filt(crackle(0.7, r, drop(6000, 500, 0.6)), 'bp', 900, 0.6), 0.004, 0.7)), 0, 1]), 0, 0.9);
  for (let i = 0; i < 4; i++) mix(out, groan(r, between(r, 0.8, 1.2), between(r, 0.85, 1.5)), 0.12 + i * 0.17, 0.42);
  scatter(out, r, 20, 0.15, 1.5, (u) => bonelet(r, 600 + 500 * u), () => 0.35, 0.9);
  return wide(out, 0.6, 0.4, 1.8);
};

const callReap = (r: Rng): Buf => {
  const edge = gain(stack(0.8, [unit(filt(noise(0.8, r), 'bp', glide(2600, 7600, 0.75), 4)), 0, 0.8], [unit(osc(0.8, glide(1300, 3800, 0.75), 'tri')), 0, 0.2]), bell(0.8, 0.66, 1.6));
  const whisper = shout(r, { dur: 0.95, path: [[0, 'i'], [0.5, 'è'], [1, 'ou']], pitch: 110, size: 1.05, breath: 1, attack: 0.3, release: 0.25 });
  return stack(1.05, [toll(r, 146.8, 1.05), 0, 0.6], [unit(edge), 0.2, 0.5], [unit(whisper), 0.05, 0.4]);
};
const hitReap = (r: Rng): Pcm => {
  const out = silence(2.4);
  mix(out, whoosh(r, { dur: 0.6, peak: 0.1, f: [900, 3600, 380], q: 1, air: 0.3, sharp: 1.2 }), 0, 1);
  mix(out, thump(130, 32, 0.8, 0.6), 0.06, 0.8);
  mix(out, ting(r, 2200, 0.9), 0.06, 0.3);
  ['D3', 'F3', 'A3', 'C4'].forEach((n, i) => mix(out, INSTRUMENTS.choirOu(r, midiOf(n), 1.3, 0.8), 0.08 + i * 0.03, 0.3));
  mix(out, reversed(unit(perc(filt(noise(1.2, r), 'bp', 1200, 1.5), 0.01, 1.3))), 0.5, 0.25);
  mix(out, modes(2, [[73.4, 1, 2], [146.8, 0.6, 1.6]]), 0.06, 0.4);
  return wide(out, 0.8, 0.5, 2.4);
};

export type PowerSound =
  | 'call.strike.0' | 'call.strike.1' | 'call.strike.2' | 'call.strike.3' | 'call.strike.4' | 'call.strike.5'
  | 'hit.strike.0' | 'hit.strike.1' | 'hit.strike.2' | 'hit.strike.3' | 'hit.strike.4' | 'hit.strike.5' | 'beam.strike.5'
  | 'call.supply' | 'hit.supply' | 'call.drop' | 'hit.drop' | 'call.swamp' | 'hit.swamp' | 'call.stampede' | 'hit.stampede'
  | 'call.emp' | 'hit.emp' | 'call.colossus' | 'hit.colossus' | 'call.raise' | 'hit.raise' | 'call.reap' | 'hit.reap';

export const POWER_SOUNDS: Record<PowerSound, Recipe> = {
  'call.strike.0': recipe(2, callMeteor, -14), 'hit.strike.0': recipe(3, hitMeteor, -11),
  'call.strike.1': recipe(2, callArrows, -14), 'hit.strike.1': recipe(5, hitArrows, -14),
  'call.strike.2': recipe(2, callRocks, -14), 'hit.strike.2': recipe(3, hitRocks, -11),
  'call.strike.3': recipe(2, callMortars, -14), 'hit.strike.3': recipe(3, (r) => boom(r, { size: 1.1, debris: scrap, tail: 0.4 }), -11),
  'call.strike.4': recipe(2, callPlanes, -12), 'hit.strike.4': recipe(3, (r) => boom(r, { size: 2, debris: splinter, fire: 0.6 }), -10),
  'call.strike.5': recipe(1, callOrbital, -14), 'hit.strike.5': recipe(4, hitOrbital, -13), 'beam.strike.5': recipe(1, beamOrbital, -12),
  'call.supply': recipe(2, callSupply, -17), 'hit.supply': recipe(1, hitSupply, -13),
  'call.drop': recipe(1, callAmbush, -14), 'hit.drop': recipe(3, hitAmbush, -15),
  'call.swamp': recipe(1, callSwamp, -15), 'hit.swamp': recipe(2, hitSwamp, -13),
  'call.stampede': recipe(1, callStampede, -11), 'hit.stampede': recipe(4, hitStampede, -14),
  'call.emp': recipe(1, callEmp, -15), 'hit.emp': recipe(1, hitEmp, -11),
  'call.colossus': recipe(1, callColossus, -14), 'hit.colossus': recipe(1, hitColossus, -10),
  'call.raise': recipe(1, callRaise, -15), 'hit.raise': recipe(2, hitRaise, -13),
  'call.reap': recipe(1, callReap, -15), 'hit.reap': recipe(1, hitReap, -11),
};
