import type { UiSound } from '../contracts';
import { type Buf, type Rng, bell, between, gain, glide, mix, points, scatter, silence, stack } from '../dsp/core';
import { noise, osc } from '../dsp/sources';
import { filt, perc, space, tremolo, unit } from '../dsp/shaping';
import { bubble, knock, link, slap, sparkle, thump, tick, ting, whoosh } from './bricks';
import { type Recipe, recipe } from './types';
import { phrase } from './world';

/** Interface : tout est en papier, en carton et à l'encre. Un tampon, une page qui tourne, une bulle qui éclot. */

/** Frottement de papier ; `flap` = vitesse du froissement. */
function paper(r: Rng, dur: number, from: number, to: number, flap = 34): Buf {
  const b = filt(noise(dur, r), 'bp', glide(from, to, dur), 0.7);
  return unit(gain(tremolo(b, flap, 0.45, r()), bell(dur, dur * 0.4, 1.2)));
}

const stamp = (r: Rng, f: number): Buf => stack(0.09, [thump(f * 1.8, f, 0.05, 0.4), 0, 0.5], [slap(r, 1700, 0.7, 0.026), 0, 1], [tick(r, 3400, 0.006), 0, 0.5]);

const hover = (r: Rng): Buf => stack(0.03, [slap(r, 3300 * between(r, 0.9, 1.1), 1, 0.016), 0, 1], [knock(r, 1500, 0.014), 0, 0.3]);
const click = (r: Rng): Buf => stamp(r, 150 * between(r, 0.95, 1.05));
const back = (r: Rng): Buf => stack(0.18, [stamp(r, 115), 0.03, 0.8], [paper(r, 0.16, 3200, 1300), 0, 0.5]);
const open = (r: Rng): Buf => stack(0.26, [paper(r, 0.24, 1500, 4600), 0, 1], [tick(r, 2600, 0.008), 0.17, 0.35]);
const close = (r: Rng): Buf => stack(0.22, [paper(r, 0.18, 4200, 1300), 0, 0.8], [stamp(r, 130), 0.12, 0.6]);
/** « Donc-donc » : non, vraiment pas. */
const error = (r: Rng): Buf => stack(0.32, [knock(r, 196, 0.11), 0, 1], [thump(150, 98, 0.1, 0.8), 0, 0.6], [knock(r, 156, 0.14), 0.12, 1], [thump(120, 78, 0.12, 0.8), 0.12, 0.6]);
const coin = (r: Rng): Buf => scatter(stack(0.34, [ting(r, 2349, 0.18), 0, 0.6], [ting(r, 3136, 0.26), 0.05, 0.9]), r, 3, 0.06, 0.2, () => link(r), () => 0.2);
/** Bon de commande tamponné, tiroir-caisse. */
const train = (r: Rng): Buf => stack(0.32, [stamp(r, 135), 0, 1], [ting(r, 1760, 0.22), 0.055, 0.5], [link(r), 0.075, 0.25]);
const build = (r: Rng): Buf => stack(0.3, [knock(r, 460, 0.07), 0, 0.8], [tick(r, 2600, 0.008), 0, 0.4], [knock(r, 380, 0.09), 0.12, 1], [tick(r, 2400, 0.01), 0.12, 0.5], [thump(190, 90, 0.08), 0.12, 0.5]);
/** Crayon qui gribouille, éprouvette qui glougloute. */
const research = (r: Rng): Buf => {
  const out = silence(0.46);
  for (let i = 0; i < 4; i++) mix(out, gain(unit(filt(noise(0.055, r), 'bp', (i % 2 ? 4200 : 5600) * between(r, 0.9, 1.1), 1.4)), bell(0.055, 0.025, 1)), i * 0.062, 0.6);
  return scatter(out, r, 4, 0.24, 0.42, () => bubble(r, 560), () => 0.7);
};
const techDone = (r: Rng): Buf => space(stack(0.75, [phrase(r, 'marimba', 0.7, [['D5', 0, 0.1, 0.8], ['F5', 0.07, 0.1, 0.8], ['A5', 0.14, 0.1, 0.9], ['D6', 0.21, 0.2, 1]]), 0, 0.8], [sparkle(r, [1760, 2349.3], 0.07, 0.36), 0.21, 0.4]), 0.2, 0.25, { t60: 0.7, size: 1, damp: 6000 });
const evolveReady = (r: Rng): Buf => space(stack(1.1, [phrase(r, 'glockenspiel', 1.1, [['A5', 0, 0.2, 0.8], ['D6', 0.12, 0.2, 1], ['A5', 0.42, 0.2, 0.7], ['D6', 0.54, 0.3, 1]]), 0, 0.8], [whoosh(r, { dur: 0.7, peak: 0.5, f: [500, 2600, 4200], q: 1.2, sharp: 1.2 }), 0, 0.25]), 0.3, 0.3, { t60: 1, size: 1.2, damp: 6000 });
const evolve = (r: Rng): Buf => stack(0.8, [stamp(r, 90), 0, 1], [whoosh(r, { dur: 0.75, peak: 0.6, f: [240, 2200, 3600], q: 1.1, sharp: 1.2 }), 0, 0.6], [phrase(r, 'horn', 0.8, [['D3', 0.02, 0.5, 0.7], ['A3', 0.2, 0.36, 0.8]]), 0, 0.5]);
const power = (r: Rng): Buf => stack(0.42, [thump(120, 300, 0.24, 0.3), 0, 0.6], [stamp(r, 105), 0, 0.8], [whoosh(r, { dur: 0.4, peak: 0.22, f: [400, 2600, 1500], q: 1.3, tone: 0.08 }), 0, 0.8]);
/** Une bulle de BD qui éclot. */
const chat = (r: Rng): Buf => stack(0.13, [gain(osc(0.075, glide(420, 1050, 0.07)), bell(0.075, 0.045, 1)), 0, 1], [slap(r, 2600, 1, 0.012), 0.055, 0.3]);
const ping = (r: Rng): Buf => space(stack(0.5, [perc(osc(0.42, 1174.7), 0.002, 0.4), 0, 0.8], [perc(osc(0.42, 1760), 0.002, 0.3), 0.09, 0.6], [tick(r, 3600, 0.005), 0, 0.2]), 0.3, 0.4, { t60: 0.9, size: 1.2, damp: 5000 });
const countdown = (r: Rng): Buf => stack(0.26, [knock(r, 440, 0.13), 0, 1], [thump(140, 73, 0.18, 0.5), 0, 0.7], [tick(r, 2600, 0.007), 0, 0.3]);
/** La cloche du ring : ding-ding ! */
const go = (r: Rng): Buf => {
  const strike = (): Buf => stack(1.1, [ting(r, 880, 1), 0, 0.6], [ting(r, 1318, 0.8), 0, 0.5], [ting(r, 2217, 0.6), 0, 0.35], [tick(r, 3000, 0.01), 0, 0.5]);
  return space(stack(1.5, [strike(), 0, 0.8], [strike(), 0.17, 1]), 0.2, 0.2, { t60: 0.8, size: 1.3, damp: 5000 });
};
const unlock = (r: Rng): Buf => space(stack(1, [stamp(r, 95), 0, 0.8], [phrase(r, 'trumpet', 0.95, [['A4', 0.06, 0.08, 0.8], ['D5', 0.15, 0.08, 0.9], ['F#5', 0.24, 0.45, 1]]), 0, 0.5], [sparkle(r, [1480, 1760, 2349.3, 2960], 0.055, 0.42), 0.24, 0.5]), 0.3, 0.3, { t60: 1, size: 1.2, damp: 6000 });
const page = (r: Rng): Buf => stack(0.42, [paper(r, 0.36, 1300, 5200, 21), 0, 1], [gain(unit(filt(noise(0.36, r, 'pink'), 'lp', points([0, 500], [0.2, 1400], [0.36, 500]), 0.8)), bell(0.36, 0.2, 1.4)), 0, 0.5], [slap(r, 1700, 0.8, 0.03), 0.3, 0.5]);

export const UI: Record<UiSound, Recipe> = {
  hover: recipe(3, hover, -30), click: recipe(3, click, -20), back: recipe(2, back, -21), open: recipe(2, open, -23), close: recipe(2, close, -22),
  error: recipe(2, error, -18), coin: recipe(3, coin, -20), train: recipe(3, train, -18), build: recipe(2, build, -18), research: recipe(2, research, -20),
  techDone: recipe(1, techDone, -16), evolveReady: recipe(1, evolveReady, -17), evolve: recipe(1, evolve, -16), power: recipe(2, power, -17),
  chat: recipe(3, chat, -21), ping: recipe(1, ping, -18), countdown: recipe(2, countdown, -16), go: recipe(1, go, -14), unlock: recipe(1, unlock, -15),
  page: recipe(3, page, -21),
};
