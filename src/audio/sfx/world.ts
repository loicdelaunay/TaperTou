import { type Buf, type Pcm, type Rng, bell, between, clamp, drop, gain, glide, mix, points, reversed, scatter, silence, stack } from '../dsp/core';
import { crackle, fm, modes, noise, osc } from '../dsp/sources';
import { drive, filt, perc, space, tremolo, unit, widen } from '../dsp/shaping';
import { shout } from '../dsp/speech';
import { INSTRUMENTS, type InstrumentId } from '../music/instruments';
import { midiOf } from '../music/score';
import { arc, bonelet, boom, bubble, clang, knock, link, scrap, slap, sparkle, splinter, thump, tick, ting, toll, whoosh } from './bricks';
import { rubble } from './materials';
import { slam } from './moments';
import { type Recipe, recipe } from './types';

/** Vie de la partie : renforts, niveaux, or, évolutions, annonces. Tout ce qui est chantant est en ré. */

/** Joue une petite phrase : [note, départ (s), durée (s), force]. */
export function phrase(r: Rng, ins: InstrumentId, dur: number, notes: readonly (readonly [string, number, number, number])[]): Buf {
  const out = silence(dur);
  for (const [n, at, d, v] of notes) mix(out, INSTRUMENTS[ins](r, midiOf(n), d, v), at, 0.4 + 0.6 * v);
  return out;
}

/** Grande salle, pour les annonces. */
const hall = (b: Buf, tail: number, wet: number, t60: number, size = 1.7): Pcm => widen(b, tail, wet, { t60, size, damp: 4200, pre: 0.02 });

/* ───────────────────────── Renforts ───────────────────────── */

const spawnHumans = (r: Rng): Buf => {
  const out = stack(0.42, [thump(150, 80, 0.09, 0.4), 0, 0.6], [slap(r, 900, 0.7, 0.05), 0, 0.5], [thump(150, 80, 0.09, 0.4), 0.13, 0.6], [slap(r, 1000, 0.7, 0.05), 0.13, 0.5]);
  return scatter(out, r, 7, 0.02, 0.32, () => link(r), () => 0.22);
};
const spawnReptiles = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  const hiss = gain(filt(noise(0.42, r), 'bp', points([0, 3800 * f], [0.42, 6200 * f]), 1.6), bell(0.42, 0.1, 1.2));
  const out = stack(0.44, [unit(tremolo(hiss, 32, 0.4)), 0, 0.8], [thump(120, 66, 0.12, 0.4), 0.02, 0.6]);
  return scatter(out, r, 5, 0.05, 0.3, () => tick(r, 2600, 0.01), () => 0.4);
};
const spawnMachines = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const servo = gain(filt(osc(0.24, glide(170 * f, 520 * f, 0.22), 'square', 0, 0.3), 'bp', 1300, 0.8), bell(0.24, 0.13, 1));
  return stack(0.5, [unit(servo), 0, 0.55], [clang(r, 330 * f, 0.2), 0.22, 0.6], [thump(140, 70, 0.1, 0.5), 0.22, 0.7], [tick(r, 3000, 0.01), 0.22, 0.4]);
};
const spawnUndead = (r: Rng): Buf => {
  const dirt = perc(filt(crackle(0.42, r, drop(4200, 500, 0.4)), 'bp', 900, 0.6), 0.03, 0.45);
  const out = stack(0.5, [unit(dirt), 0, 0.9], [thump(120, 60, 0.14, 0.4), 0, 0.5]);
  return scatter(out, r, 6, 0.08, 0.42, () => bonelet(r, 880), (u) => 0.4 + 0.3 * u);
};

/** Un squelette se remonte : la mort à l'envers. */
const rise = (r: Rng): Buf => {
  const out = silence(0.95);
  const breath = reversed(perc(filt(noise(0.62, r), 'bp', glide(700, 2600, 0.6), 1.2), 0.002, 0.7));
  mix(out, unit(breath), 0, 0.5);
  for (let i = 0; i < 9; i++) mix(out, bonelet(r, 480 * 1.13 ** i), 0.12 + 0.055 * i, 0.4 + 0.05 * i);
  const moan = shout(r, { dur: 0.6, path: [[0, 'ou'], [1, 'ô']], pitch: glide(120, 235, 0.6), size: 0.95, breath: 0.4, attack: 0.18, release: 0.15 });
  mix(out, unit(moan), 0.08, 0.5);
  return mix(out, stack(0.12, [knock(r, 320, 0.08), 0, 0.7], [thump(200, 110, 0.08), 0, 0.5]), 0.66, 0.8);
};

/* ───────────────────────── Récompenses ───────────────────────── */

/** Étoile gagnée : trois notes qui montent, une étincelle. */
const level = (r: Rng): Buf => space(stack(0.75,
  [phrase(r, 'marimba', 0.5, [['D5', 0, 0.1, 0.8], ['A5', 0.07, 0.1, 0.9], ['D6', 0.14, 0.2, 1]]), 0, 0.8],
  [sparkle(r, [1174.7, 1760, 2349.3, 3520], 0.07, 0.36), 0, 0.5],
  [phrase(r, 'trumpet', 0.5, [['D5', 0.14, 0.24, 0.6]]), 0, 0.2]), 0.2, 0.25, { t60: 0.7, size: 1, damp: 6000 });

const heal = (r: Rng): Buf => space(stack(0.7,
  [sparkle(r, [880, 1174.7, 1318.5, 1760], 0.055, 0.42), 0, 0.7],
  [whoosh(r, { dur: 0.45, peak: 0.16, f: [1500, 3400, 5200], q: 1.4, sharp: 1 }), 0, 0.22]), 0.2, 0.3, { t60: 0.8, size: 1, damp: 6000 });

/** Rescapé de justesse : on retient son souffle, puis « ting ». */
const save = (r: Rng): Buf => stack(0.7, [reversed(ting(r, 1174.7, 0.24)), 0, 0.5], [ting(r, 2349.3, 0.42), 0.25, 0.8], [slap(r, 4200, 0.8, 0.05), 0.25, 0.4]);

const coin = (r: Rng): Buf => {
  const f = between(r, 0.96, 1.05);
  const out = stack(0.36, [ting(r, 2349 * f, 0.2), 0, 0.7], [ting(r, 3136 * f, 0.26), 0.052, 0.9], [tick(r, 5200, 0.006), 0, 0.3]);
  return scatter(out, r, 4, 0.06, 0.24, () => ting(r, between(r, 2700, 4600), 0.1), (u) => 0.3 * (1 - u));
};

/* ───────────────────────── Chantier et pièges ───────────────────────── */

const build = (r: Rng): Buf => {
  const blow = (f: number, g: number): Buf => gain(stack(0.12, [knock(r, f, 0.07), 0, 1], [tick(r, 2600, 0.008), 0, 0.5], [thump(200, 110, 0.05), 0, 0.4]), g);
  const out = stack(0.62, [blow(520, 1), 0, 0.7], [blow(540, 1), 0.12, 0.75], [blow(410, 1), 0.27, 1], [clang(r, 900, 0.2), 0.27, 0.3]);
  return scatter(out, r, 4, 0.3, 0.55, () => splinter(r), () => 0.3);
};

/** Un coup de maillet, et la plaque de carton qui se cale. */
const hammer = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  return stack(0.24, [knock(r, 430 * f, 0.09), 0, 1], [slap(r, drop(1700 * f, 620, 0.05), 0.7, 0.07), 0, 0.7], [thump(200, 92, 0.08, 0.4), 0, 0.5], [knock(r, 690 * f, 0.05), 0.055, 0.25]);
};
/** Le mur est fini : un ruban de scotch qu'on déroule et qu'on coupe, deux petits coups pour la forme, et c'est livré. */
const wallUp = (r: Rng): Buf => {
  const tape = gain(unit(tremolo(filt(noise(0.2, r), 'bp', glide(1500, 5200, 0.19), 1.1), 120, 0.75)), points([0, 0], [0.03, 1], [0.17, 0.9], [0.2, 0]));
  return space(stack(1.05,
    [tape, 0, 0.42], [tick(r, 3200, 0.016), 0.2, 0.7], [hammer(r), 0.3, 0.8], [hammer(r), 0.41, 1],
    [phrase(r, 'marimba', 0.6, [['A4', 0, 0.1, 0.8], ['D5', 0.1, 0.24, 1]]), 0.41, 0.7], [ting(r, 2349.3, 0.4), 0.51, 0.3]), 0.2, 0.2, { t60: 0.6, size: 1, damp: 5200 });
};

/** Mécanisme d'une tourelle qui tire : ajouté sous le bruit de son arme. */
const turret = (r: Rng): Buf => stack(0.22, [knock(r, 260, 0.08), 0, 0.8], [clang(r, 520, 0.12), 0.004, 0.4], [thump(150, 80, 0.09, 0.5), 0, 0.7], [knock(r, 420, 0.04), 0.1, 0.35]);

const trapJaw = (r: Rng): Buf => {
  const spring = perc(fm(0.34, (t) => 260 + 90 * Math.sin(t * 120), 2.01, 2.4), 0.002, 0.32);
  return drive(stack(0.7,
    [clang(r, 640, 0.42), 0, 0.8], [ting(r, 1900, 0.4), 0.004, 0.5], [drive(tick(r, 2400, 0.018), 3), 0, 1],
    [thump(190, 60, 0.18, 0.9), 0, 0.7], [spring, 0.03, 0.3], [clang(r, 820, 0.2), 0.06, 0.35]), 1.5);
};
const trapMine = (r: Rng): Buf => mix(stack(1.6, [knock(r, 1500, 0.02), 0, 0.5], [tick(r, 3600, 0.006), 0, 0.4]), boom(r, { size: 1.1, debris: scrap }), 0.05, 1);

/* ───────────────────────── Bases à bout ───────────────────────── */

/** Secondes entre l'onde du sursaut et le bâtiment qui retombe (TOUCHDOWN, dans render/rally.ts). */
export const RALLY_FALL = 0.5;

/**
 * Une base se rebiffe : un choc sourd et une bourrasque de papier, deux notes de cor, « ta-DAAA », puis le bâtiment qui
 * retombe de tout son poids. low : demi-tons en moins, chez l'ennemi ; les chocs, calés sur l'image, ne bougent pas.
 */
const rally = (low: number) => (r: Rng): Pcm => {
  const out = silence(2);
  mix(out, slam(r, 2), 0, 0.95);
  mix(out, thump(118, 31, 0.95, 0.6), 0, 0.85);
  mix(out, whoosh(r, { dur: 0.6, peak: 0.12, f: [420, 2900, 760], q: 0.9, air: 0.5, sharp: 1 }), 0, 0.5);
  const call = silence(1.6);
  for (const [ins, note, at, dur, vel, g] of [
    ['horn', 57, 0, 0.1, 0.9, 0.7], ['horn', 62, 0.13, 0.95, 1, 1], ['horn', 57, 0.13, 0.95, 0.9, 0.75], ['horn', 50, 0.13, 0.95, 0.9, 0.8], ['trumpet', 69, 0.13, 0.85, 0.8, 0.45],
    ['timpani', 50, 0.13, 0.3, 1, 0.7],
  ] as const) mix(call, INSTRUMENTS[ins](r, note - low, dur, vel), at, g);
  mix(out, unit(call), 0.05, 0.85);
  mix(out, slam(r, 1.3), RALLY_FALL, 0.8);
  mix(out, thump(92, 38, 0.5, 0.6), RALLY_FALL, 0.6);
  scatter(out, r, 16, RALLY_FALL, 1.5, () => rubble(r, false), (u) => 0.26 * (1 - 0.7 * u), 1.4);
  return hall(drive(out, 1.5), 0.6, 0.3, 1.5);
};

/** Mort subite : le carton travaille. Un frottement qui accroche et lâche par à-coups dans une caisse en bois, puis des miettes. */
const creak = (r: Rng): Buf => {
  const dur = between(r, 0.5, 0.85);
  const mid = dur * between(r, 0.35, 0.6);
  const pull = points([0, between(r, 26, 42)], [mid, between(r, 62, 104)], [dur, between(r, 22, 36)]);
  // Rien d'aussi régulier qu'un moteur : chaque accroc arrive en avance ou en retard.
  const snag = Array.from({ length: 48 }, () => between(r, 0.62, 1.5));
  const rub = osc(dur, (t) => pull(t) * snag[Math.floor(t / 0.019)]!, 'saw');
  const low = filt(rub.slice(), 'bp', points([0, 480], [mid, 940], [dur, 430]), 5);
  const high = filt(rub, 'bp', points([0, 1500], [mid, 2500], [dur, 1300]), 6);
  const groan = gain(stack(dur, [unit(low), 0, 1], [unit(high), 0, 0.55]), bell(dur, mid, 1));
  const out = stack(dur + 0.4, [drive(groan, 2), 0, 0.9], [slap(r, 1900, 0.7, 0.05), mid, 0.5]);
  return scatter(out, r, 8, mid, dur + 0.32, () => rubble(r, false), (u) => 0.5 * (1 - 0.6 * u));
};

/* ───────────────────────── Changement d'âge ───────────────────────── */

/** Le chantier de l'évolution démarre : coups de marteau de plus en plus serrés, tout se met à gronder. */
const evolveStart = (r: Rng): Buf => {
  const out = silence(1.7);
  for (let i = 0; i < 11; i++) {
    const u = i / 11;
    mix(out, stack(0.12, [knock(r, 380 + 260 * u, 0.06), 0, 1], [tick(r, 2400, 0.01), 0, 0.5]), 1.35 * (1 - (1 - u) ** 1.9), 0.35 + 0.4 * u);
  }
  const roll = unit(gain(filt(noise(1.6, r, 'brown'), 'lp', glide(130, 620, 1.5), 1), (t) => clamp(t / 1.5, 0, 1) ** 1.6));
  mix(out, roll, 0, 0.6);
  return mix(out, unit(phrase(r, 'horn', 1.7, [['D3', 0.1, 1.2, 0.5], ['A3', 0.55, 0.8, 0.7]])), 0, 0.4);
};

/** Instruments du triomphe, âge par âge : mélodie, harmonie, couleur, et ce qui monte avant. */
const ORCHESTRA: Record<1 | 2 | 3 | 4 | 5, { lead: InstrumentId; body: InstrumentId; run: InstrumentId; low: string; color: (r: Rng) => Buf }> = {
  1: { lead: 'horn', body: 'cello', run: 'lyre', low: 'D2', color: (r) => clang(r, 98, 2.2, 0.04) },
  2: { lead: 'trumpet', body: 'strings', run: 'flute', low: 'D2', color: (r) => toll(r, 293.7, 2.6) },
  3: { lead: 'trumpet', body: 'strings', run: 'harpsichord', low: 'D2', color: (r) => INSTRUMENTS.timpani(r, 38, 1, 1) },
  4: { lead: 'lead', body: 'power', run: 'clean', low: 'D2', color: (r) => INSTRUMENTS.crash(r, 60, 1, 1) },
  5: { lead: 'superLead', body: 'pad', run: 'arpSynth', low: 'D2', color: (r) => perc(fm(2, drop(2400, 60, 1.4), 0.5, drop(6, 0.5, 1.2)), 0.002, 1.8) },
};

/** Quatre secondes : la gamme s'envole, tout explose, puis le leitmotiv, « ta-per-TOU, ta-per-TOU ! ». */
const evolve = (age: 1 | 2 | 3 | 4 | 5) => (r: Rng): Pcm => {
  const o = ORCHESTRA[age];
  const HIT = 1.25;
  const out = silence(4.1);
  const scale = ['D3', 'F3', 'G3', 'A3', 'C4', 'D4', 'F4', 'G4', 'A4', 'C5', 'D5', 'F5', 'G5', 'A5'];
  scale.forEach((n, i) => mix(out, INSTRUMENTS[o.run](r, midiOf(n), 0.16, 0.5 + (0.5 * i) / 14), (HIT - 0.04) * (1 - (1 - i / 14) ** 1.35), 0.16 + 0.016 * i));
  mix(out, INSTRUMENTS.riser(r, 60, HIT, 1), 0, 0.4);
  mix(out, unit(gain(tremolo(osc(HIT, glide(36.7, 146.8, HIT), 'saw'), 12, 0.5), (t) => (t / HIT) ** 2)), 0, 0.3);
  mix(out, boom(r, { size: 1.9, fire: 0.3 }), HIT, 0.62);
  mix(out, o.color(r), HIT, 0.34);
  mix(out, INSTRUMENTS.crash(r, 60, 1, 1), HIT, 0.22);
  // Le leitmotiv en fanfare
  const e = 0.13;
  mix(out, phrase(r, o.lead, 2.8, [['A4', 0, e, 0.8], ['D5', e, e, 0.9], ['C5', 2 * e, 3.4 * e, 1], ['C5', 6 * e, e, 0.8], ['E5', 7 * e, e, 0.9], ['D5', 8 * e, 1.3, 1]]), HIT, 0.6);
  mix(out, phrase(r, 'horn', 2.8, [['D3', 0, 5.6 * e, 0.9], ['C3', 6 * e, 2 * e, 0.8], ['D3', 8 * e, 1.3, 1]]), HIT, 0.34);
  const chord = ['D3', 'A3', 'F4'];
  chord.forEach((n, i) => mix(out, INSTRUMENTS[o.body](r, midiOf(n) - (o.body === 'power' ? 12 : 0), 1.4, 0.9), HIT + 8 * e, i && o.body === 'power' ? 0 : 0.26));
  mix(out, thump(110, 36, 1.1, 0.5), HIT + 8 * e, 0.5);
  return hall(drive(out, 1.4), 0.7, 0.32, 1.9);
};

/** Chez l'ennemi : la même secousse, au loin, en sombre. */
const evolveFoe = (r: Rng): Pcm => {
  const out = silence(2.6);
  mix(out, boom(r, { size: 1.8 }), 0.1, 0.6);
  mix(out, phrase(r, 'horn', 2.6, [['D2', 0, 1.8, 0.8], ['A2', 0.05, 1.7, 0.7], ['F2', 0.62, 1.1, 0.8]]), 0.1, 0.7);
  return hall(filt(out, 'lp', 2600, 0.6), 0.6, 0.5, 2, 2);
};

/* ───────────────────────── Avant-poste, vagues, annonces ───────────────────────── */

const flag = (r: Rng): Buf => {
  const out = silence(0.5);
  for (let i = 0; i < 4; i++) mix(out, slap(r, between(r, 500, 900), 0.8, 0.07, 0.01), i * 0.095, 0.7 - i * 0.12);
  return out;
};
const outpostWin = (r: Rng): Pcm => hall(stack(1.3,
  [phrase(r, 'trumpet', 1.2, [['A4', 0, 0.1, 0.8], ['D5', 0.12, 0.1, 0.9], ['A5', 0.24, 0.5, 1]]), 0, 0.7],
  [phrase(r, 'horn', 1.2, [['D4', 0.24, 0.5, 0.8]]), 0, 0.4], [phrase(r, 'fieldSnare', 1.2, [['D4', 0, 0.1, 0.6], ['D4', 0.12, 0.1, 0.7], ['D4', 0.24, 0.1, 1]]), 0, 0.5], [flag(r), 0.05, 0.4]), 0.3, 0.3, 1);
const outpostLose = (r: Rng): Pcm => hall(stack(1.4,
  [phrase(r, 'horn', 1.4, [['A3', 0, 0.22, 0.8], ['F3', 0.24, 0.22, 0.8], ['D3', 0.48, 0.6, 0.9]]), 0, 0.8], [flag(r), 0, 0.5], [thump(120, 48, 0.4, 0.5), 0.48, 0.5]), 0.3, 0.3, 1);
const outpostNone = (r: Rng): Buf => stack(0.6, [flag(r), 0, 0.9], [knock(r, 240, 0.14), 0.3, 0.6], [thump(150, 80, 0.12), 0.3, 0.5]);

const wave = (r: Rng): Pcm => {
  const call = phrase(r, 'horn', 2, [['D3', 0, 0.5, 0.7], ['A3', 0.5, 1.1, 1], ['D4', 0.52, 1.06, 0.7]]);
  const drums = phrase(r, 'taiko', 2, [['D2', 0, 0.1, 0.9], ['D2', 0.5, 0.1, 1], ['D2', 0.75, 0.1, 0.6], ['D2', 1, 0.1, 0.8]]);
  return hall(stack(2, [call, 0, 0.8], [drums, 0, 0.6]), 0.5, 0.35, 1.6);
};
const boss = (r: Rng): Pcm => {
  const out = silence(3.4);
  mix(out, phrase(r, 'taiko', 3, [['C2', 0, 0.1, 1], ['C2', 0.42, 0.1, 1], ['C2', 0.84, 0.1, 1], ['C2', 1.02, 0.1, 0.7], ['C2', 1.2, 0.1, 1]]), 0, 0.8);
  mix(out, phrase(r, 'horn', 3.3, [['D2', 0, 0.8, 0.9], ['Eb2', 0.84, 2, 1], ['A2', 0.84, 2, 0.9], ['D3', 1.2, 1.6, 1]]), 0, 0.7);
  const roar = shout(r, { dur: 1.7, path: [[0, 'o'], [0.3, 'a'], [1, 'ô']], pitch: points([0, 62], [0.35, 118], [1.7, 48]), size: 0.6, rasp: 1, breath: 0.35, attack: 0.12, release: 0.8 });
  mix(out, unit(drive(roar, 3)), 1.2, 0.8);
  mix(out, slap(r, 300, 0.5, 0.5, 0.01), 1.2, 0.5);
  return hall(drive(out, 1.5), 0.6, 0.35, 2);
};
const waveClear = (r: Rng): Pcm => hall(stack(1.5,
  [phrase(r, 'trumpet', 1.4, [['F4', 0, 0.12, 0.8], ['A4', 0.13, 0.12, 0.8], ['D5', 0.26, 0.12, 0.9], ['C5', 0.39, 0.12, 0.8], ['D5', 0.52, 0.55, 1]]), 0, 0.7],
  [phrase(r, 'horn', 1.4, [['D3', 0, 0.36, 0.7], ['C4', 0.39, 0.12, 0.7], ['D4', 0.52, 0.55, 0.9]]), 0, 0.4], [phrase(r, 'timpani', 1.4, [['D3', 0.52, 0.2, 1]]), 0, 0.6]), 0.4, 0.3, 1.2);
/** Mort subite : le glas, une sirène, des tambours qui s'emballent. */
const sudden = (r: Rng): Pcm => {
  const out = silence(3.6);
  for (let i = 0; i < 3; i++) mix(out, toll(r, 146.8, 2.2), i * 0.8, 0.7);
  const siren = filt(osc(2.6, (t) => 440 + 150 * Math.sin(2 * Math.PI * 0.8 * t - 1.57), 'saw'), 'bp', 1200, 0.8);
  mix(out, unit(gain(siren, bell(2.6, 1.4, 0.8))), 0.2, 0.42);
  for (let i = 0; i < 20; i++) mix(out, INSTRUMENTS.taiko(r, 38 + (i % 3), 0.1, 0.4 + i * 0.03), 2.6 * (1 - (1 - i / 20) ** 1.7), 0.2 + 0.025 * i);
  mix(out, boom(r, { size: 1.5 }), 2.62, 0.8);
  return hall(drive(out, 1.4), 0.6, 0.35, 1.8);
};
const objectiveNew = (r: Rng): Buf => stack(0.6, [slap(r, 2600, 0.7, 0.06, 0.004), 0, 0.5], [phrase(r, 'marimba', 0.5, [['A4', 0.05, 0.1, 0.8], ['D5', 0.17, 0.2, 0.9]]), 0, 0.9]);
const objectiveDone = (r: Rng): Pcm => hall(stack(1.2, [phrase(r, 'trumpet', 1.1, [['A4', 0, 0.1, 0.8], ['D5', 0.11, 0.1, 0.9], ['F#5', 0.22, 0.5, 1]]), 0, 0.6], [sparkle(r, [1174.7, 1480, 1760, 2349.3], 0.06, 0.5), 0.2, 0.5]), 0.3, 0.3, 1);
const objectiveFail = (r: Rng): Buf => phrase(r, 'wah', 1.3, [['F3', 0, 0.2, 0.8], ['E3', 0.24, 0.2, 0.8], ['Eb3', 0.48, 0.6, 0.9]]);

/* ───────────────────────── États subis ───────────────────────── */

/** Sonné : les petits oiseaux tournent autour de la tête. */
const stunned = (r: Rng): Buf => {
  const out = silence(0.75);
  for (let i = 0; i < 5; i++) {
    const f = between(r, 2100, 3100);
    const t = between(r, 0.07, 0.1);
    mix(out, gain(osc(t, (x) => f * (1 + 0.32 * Math.sin((x / t) * Math.PI * 2))), bell(t, t * 0.4, 1)), i * 0.125 + between(r, 0, 0.03), 0.9 - i * 0.12);
  }
  return out;
};
const ignited = (r: Rng): Buf => stack(0.4, [slap(r, points([0, 500], [0.06, 1700], [0.3, 700]), 0.6, 0.3, 0.03), 0, 1], [unit(perc(filt(crackle(0.36, r, 500), 'bp', 2700, 0.6), 0.02, 0.36)), 0.03, 0.5]);
const sickened = (r: Rng): Buf => scatter(silence(0.42), r, 6, 0, 0.32, (u) => bubble(r, 520 - 240 * u), () => 0.8);
const stuck = (r: Rng): Buf => stack(0.3, [slap(r, points([0, 420], [0.1, 1500], [0.22, 600]), 2.4, 0.24, 0.03), 0, 1], [bubble(r, 260), 0.1, 0.5], [thump(150, 80, 0.08), 0, 0.4]);
const boosted = (r: Rng): Buf => {
  const up = gain(osc(0.34, glide(293.7, 1174.7, 0.24), 'saw'), bell(0.34, 0.2, 1));
  return stack(0.42, [unit(filt(up, 'lp', glide(900, 5200, 0.3), 1.4)), 0, 0.6], [sparkle(r, [1174.7, 1760], 0.05, 0.2), 0.16, 0.5], [whoosh(r, { dur: 0.3, peak: 0.2, f: [500, 2200, 3400], q: 1.3 }), 0, 0.4]);
};
/** Machine empoisonnée : une charnière mal graissée, « couic », et une écaille qui tombe. */
const rusty = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.14);
  const d = between(r, 0.2, 0.3);
  const squeak = tremolo(filt(fm(d, points([0, 1250 * f], [d * 0.45, 2150 * f], [d, 1500 * f]), 1.004, 1.6), 'hp', 700), between(r, 48, 74), 0.6);
  return stack(0.46, [gain(squeak, bell(d, d * 0.4, 0.8)), 0, 0.7], [slap(r, 3400, 1.4, 0.05), 0, 0.35], [scrap(r, 2100), d * 0.8, 0.5], [scrap(r, 2700), d + 0.05, 0.3]);
};
/** Peur : sifflet à coulisse qui s'effondre, dents qui claquent. */
const scared = (r: Rng): Buf => {
  const slide = gain(osc(0.42, (t) => glide(1500, 420, 0.42)(t) * (1 + 0.05 * Math.sin(t * 70)), 'tri'), points([0, 0], [0.03, 1], [0.34, 0.7], [0.42, 0]));
  const out = stack(0.62, [slide, 0, 0.8]);
  for (let i = 0; i < 6; i++) mix(out, bonelet(r, 1500), 0.3 + i * 0.045, 0.4);
  return out;
};

const doomBell = (r: Rng): Buf => modes(2.6, [[146.8, 1, 2.6], [176, 0.5, 2], [293.7, 0.6, 1.5], [440 * between(r, 0.99, 1.01), 0.3, 1]]);

export type WorldId =
  | 'spawn.humans' | 'spawn.reptiles' | 'spawn.machines' | 'spawn.undead' | 'rise' | 'level' | 'heal' | 'save' | 'coin' | 'build' | 'hammer' | 'wall.up' | 'turret'
  | 'rally' | 'rally.foe' | 'creak'
  | 'trap.jaw' | 'trap.mine' | 'evolve.start' | 'evolve.1' | 'evolve.2' | 'evolve.3' | 'evolve.4' | 'evolve.5' | 'evolve.foe'
  | 'outpost.win' | 'outpost.lose' | 'outpost.none' | 'wave' | 'boss' | 'wave.clear' | 'sudden'
  | 'objective.new' | 'objective.done' | 'objective.fail' | 'fx.stun' | 'fx.burn' | 'fx.poison' | 'fx.rust' | 'fx.stuck' | 'fx.boost' | 'fx.fear' | 'last.blow';

export const WORLD: Record<WorldId, Recipe> = {
  'spawn.humans': recipe(3, spawnHumans, -17), 'spawn.reptiles': recipe(3, spawnReptiles, -17), 'spawn.machines': recipe(3, spawnMachines, -17),
  'spawn.undead': recipe(3, spawnUndead, -17), rise: recipe(3, rise, -15), level: recipe(2, level, -15), heal: recipe(3, heal, -18), save: recipe(2, save, -16),
  coin: recipe(4, coin, -19), build: recipe(3, build, -16), hammer: recipe(4, hammer, -18), 'wall.up': recipe(1, wallUp, -15), turret: recipe(3, turret, -19),
  rally: recipe(1, rally(0), -10), 'rally.foe': recipe(1, rally(5), -10), creak: recipe(4, creak, -18),
  'trap.jaw': recipe(2, trapJaw, -12), 'trap.mine': recipe(2, trapMine, -11),
  'evolve.start': recipe(1, evolveStart, -14),
  'evolve.1': recipe(1, evolve(1), -11), 'evolve.2': recipe(1, evolve(2), -11), 'evolve.3': recipe(1, evolve(3), -11),
  'evolve.4': recipe(1, evolve(4), -11), 'evolve.5': recipe(1, evolve(5), -11), 'evolve.foe': recipe(1, evolveFoe, -15),
  'outpost.win': recipe(1, outpostWin, -14), 'outpost.lose': recipe(1, outpostLose, -15), 'outpost.none': recipe(2, outpostNone, -17),
  wave: recipe(1, wave, -13), boss: recipe(1, boss, -10), 'wave.clear': recipe(1, waveClear, -14), sudden: recipe(1, sudden, -10),
  'objective.new': recipe(1, objectiveNew, -17), 'objective.done': recipe(1, objectiveDone, -14), 'objective.fail': recipe(1, objectiveFail, -15),
  'fx.stun': recipe(3, stunned, -20), 'fx.burn': recipe(3, ignited, -19), 'fx.poison': recipe(3, sickened, -21), 'fx.rust': recipe(3, rusty, -20), 'fx.stuck': recipe(2, stuck, -18),
  'fx.boost': recipe(2, boosted, -20), 'fx.fear': recipe(2, scared, -19),
  'last.blow': recipe(1, (r) => space(stack(2.8, [doomBell(r), 0, 0.8], [boom(r, { size: 2.6, fire: 0.3 }), 0, 0.9], [arc(r, 0.1, 80), 0, 0.2]), 0.8, 0.5, { t60: 2.4, size: 2, damp: 2400 }), -10),
};
