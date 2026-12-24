import type { WeaponFx } from '../../sim/types';
import { type Buf, type Rng, bell, between, drop, gain, glide, mix, points, scatter, silence, stack } from '../dsp/core';
import { crackle, fm, noise, osc } from '../dsp/sources';
import { drive, filt, perc, tremolo, unit } from '../dsp/shaping';
import { shout } from '../dsp/speech';
import { arc, bonelet, boom, bubble, clang, knock, pebble, rain, slap, sparkle, splinter, thump, tick, ting } from './bricks';
import { type Recipe, recipe } from './types';

/** Ce que fait l'arme en touchant. La réponse de la cible vient en plus (materials.ts). */

/** Hampe plantée qui vibre : « doïng ». */
function twang(f: number, wobble: number, dur: number): Buf {
  const b = fm(dur, drop(f * 1.12, f, dur), 2.01, drop(2.4, 0.2, dur * 0.8));
  return unit(perc(tremolo(b, drop(wobble, wobble * 0.7, dur), 0.85), 0.002, dur));
}

const grit = (r: Rng, dur: number, f: number): Buf => unit(perc(filt(crackle(dur, r, drop(6000, 600, dur * 0.7)), 'bp', f, 0.7), 0.001, dur));

const fist = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.14);
  return drive(stack(0.18,
    [slap(r, drop(1700 * f, 620, 0.03), 0.6, 0.08), 0, 1],
    [thump(280 * f, 110, 0.1, 0.8), 0, 0.5],
    [tick(r, 2000, 0.008), 0, 0.5]), 2);
};

const claw = (r: Rng): Buf => {
  const out = silence(0.17);
  for (let i = 0; i < 3; i++) mix(out, slap(r, glide(between(r, 5200, 6400), 1900, 0.035), 1.1, 0.045, 0.004), i * between(r, 0.019, 0.027), 1 - i * 0.18);
  return mix(out, thump(240, 120, 0.06, 0.5), 0.02, 0.25);
};

const bite = (r: Rng): Buf => {
  const f = between(r, 640, 860);
  return drive(stack(0.2,
    [knock(r, f, 0.045), 0, 0.8],
    [knock(r, f * 1.32, 0.04), 0.013, 0.6],
    [tick(r, 2600, 0.01), 0, 0.5],
    [unit(perc(filt(crackle(0.14, r, 3200), 'bp', 1250, 0.9), 0.004, 0.15)), 0.014, 0.8],
    [thump(230, 95, 0.09, 0.6), 0, 0.4]), 1.7);
};

const club = (r: Rng): Buf => {
  const f = between(r, 300, 420);
  return drive(stack(0.22,
    [knock(r, f, 0.13), 0, 1],
    [thump(190, 78, 0.13, 0.7), 0, 0.5],
    [slap(r, drop(1500, 600, 0.03), 0.7, 0.05), 0, 0.8],
    [tick(r, 2400, 0.006), 0, 0.35]), 1.6);
};

const spear = (r: Rng): Buf => stack(0.2,
  [slap(r, glide(4200, 1700, 0.03), 0.9, 0.042), 0, 1],
  [thump(250, 120, 0.07, 0.6), 0, 0.36],
  [ting(r, between(r, 2900, 3600), 0.14), 0.002, 0.24]);

const sword = (r: Rng): Buf => stack(0.32,
  [slap(r, glide(8200, 2000, 0.07), 0.8, 0.085, 0.003), 0, 1],
  [slap(r, 1500, 0.7, 0.05), 0.012, 0.6],
  [ting(r, between(r, 2500, 3300), 0.3), 0.001, 0.36],
  [thump(230, 100, 0.08, 0.6), 0.008, 0.3]);

const axe = (r: Rng): Buf => drive(stack(0.28,
  [slap(r, drop(3400, 1100, 0.03), 0.6, 0.06), 0, 1],
  [thump(190, 72, 0.14, 0.8), 0, 0.44],
  [knock(r, between(r, 230, 300), 0.09), 0.003, 0.5],
  [clang(r, between(r, 900, 1200), 0.2), 0, 0.26]), 1.7);

const hammer = (r: Rng): Buf => drive(stack(0.46,
  [thump(160, 55, 0.22, 1), 0, 0.58],
  [slap(r, drop(1700, 420, 0.06), 0.6, 0.12), 0, 1],
  [clang(r, between(r, 300, 390), 0.38), 0, 0.42],
  [tick(r, 1800, 0.016), 0, 0.7]), 2);

const whip = (r: Rng): Buf => stack(0.14,
  [drive(tick(r, 1900, 0.016), 4), 0, 1],
  [tick(r, 3400, 0.022), between(r, 0.007, 0.011), 0.6],
  [slap(r, 3600, 0.8, 0.035), 0.001, 0.6],
  [slap(r, 1300, 0.9, 0.05), 0.002, 0.25]);

const saw = (r: Rng): Buf => {
  const dur = between(r, 0.2, 0.27);
  const f = between(r, 105, 140);
  const teeth = tremolo(filt(noise(dur, r), 'bp', (t) => 2700 - 2600 * t, 0.9), f, 0.9);
  const motor = filt(osc(dur, drop(f * 1.3, f, 0.1), 'saw'), 'bp', 900, 0.6);
  const sparks = perc(filt(crackle(dur, r, 1500), 'hp', 5200, 0.8), 0.003, dur * 1.6);
  const out = stack(dur, [unit(teeth), 0, 0.8], [unit(motor), 0, 0.55], [unit(sparks), 0, 0.45], [thump(220, 100, 0.07), 0, 0.4]);
  return drive(gain(out, bell(dur, 0.03, 0.7)), 2);
};

const drill = (r: Rng): Buf => {
  const dur = between(r, 0.22, 0.29);
  const f = between(r, 210, 280);
  const bit = filt(osc(dur, points([0, f * 1.5], [0.04, f], [dur, f * 0.78]), 'square', 0, 0.3), 'bp', 1500, 0.6);
  const chips = tremolo(filt(noise(dur, r), 'bp', 2300, 0.9), 47, 0.75);
  return drive(gain(stack(dur, [unit(bit), 0, 0.6], [unit(chips), 0, 0.8], [thump(230, 95, 0.08), 0, 0.4]), bell(dur, 0.03, 0.7)), 1.8);
};

const stomp = (r: Rng): Buf => drive(mix(stack(0.55,
  [thump(125, 42, 0.3, 1), 0, 0.66],
  [slap(r, drop(900, 260, 0.08), 0.6, 0.19), 0, 1],
  [grit(r, 0.2, 1300), 0.005, 0.4]), rain(r, 0.4, 8, () => pebble(r, 1000)), 0.05, 0.25), 1.8);

const stoneHit = (r: Rng): Buf => stack(0.12,
  [pebble(r, between(r, 850, 1150)), 0, 1],
  [slap(r, 2000, 0.7, 0.03), 0, 0.7],
  [thump(300, 150, 0.05, 0.5), 0, 0.4]);

const javelin = (r: Rng): Buf => drive(stack(0.4,
  [slap(r, drop(2600, 900, 0.03), 0.7, 0.045), 0, 0.95],
  [thump(210, 80, 0.13, 0.8), 0, 0.55],
  [knock(r, between(r, 380, 470), 0.08), 0.002, 0.6],
  [twang(between(r, 128, 160), 25, 0.32), 0.02, 0.36]), 1.4);

const arrow = (r: Rng): Buf => stack(0.24,
  [slap(r, drop(3600, 1500, 0.02), 0.8, 0.028), 0, 1],
  [knock(r, between(r, 640, 820), 0.045), 0.001, 0.5],
  [thump(260, 125, 0.055, 0.5), 0, 0.34],
  [twang(between(r, 215, 270), 38, 0.18), 0.012, 0.24]);

const bolt = (r: Rng): Buf => stack(0.22,
  [tick(r, 2600, 0.012), 0, 0.8],
  [slap(r, drop(3000, 1100, 0.02), 0.7, 0.04), 0, 1],
  [knock(r, between(r, 520, 620), 0.055), 0.001, 0.6],
  [thump(240, 95, 0.09, 0.8), 0, 0.42],
  [twang(between(r, 170, 200), 44, 0.13), 0.014, 0.16]);

const bone = (r: Rng): Buf => stack(0.18,
  [bonelet(r, 720), 0, 1],
  [slap(r, 1700, 0.7, 0.035), 0, 0.6],
  [thump(230, 110, 0.07, 0.4), 0, 0.4],
  [bonelet(r, 980), between(r, 0.05, 0.08), 0.35]);

const boulder = (r: Rng): Buf => drive(mix(stack(0.55,
  [thump(145, 46, 0.26, 1), 0, 0.6],
  [slap(r, drop(2000, 420, 0.07), 0.6, 0.2), 0, 1],
  [grit(r, 0.26, 1900), 0.004, 0.75]), rain(r, 0.48, 14, () => pebble(r, 1050)), 0.03, 0.42), 1.9);

const dart = (r: Rng): Buf => stack(0.06, [tick(r, 3000, 0.01), 0, 0.8], [slap(r, 1900, 0.9, 0.022), 0, 1], [thump(340, 190, 0.03, 0.2), 0, 0.3]);

const musket = (r: Rng): Buf => drive(stack(0.18,
  [slap(r, drop(2600, 800, 0.025), 0.6, 0.06), 0, 1],
  [tick(r, 2600, 0.01), 0, 0.7],
  [thump(260, 95, 0.1, 0.9), 0, 0.42]), 1.8);

const cannonball = (r: Rng): Buf => drive(mix(stack(0.6,
  [thump(140, 42, 0.3, 1), 0, 0.66],
  [slap(r, drop(1900, 330, 0.08), 0.6, 0.22), 0, 1],
  [tick(r, 1500, 0.02), 0, 0.8]), rain(r, 0.5, 12, () => (r() < 0.6 ? pebble(r, 900) : splinter(r))), 0.04, 0.36), 2.4);

const bullet = (r: Rng): Buf => stack(0.1,
  [tick(r, 3600, 0.009), 0, 0.9],
  [slap(r, drop(3300, 1300, 0.012), 0.8, 0.03), 0, 1],
  [thump(300, 130, 0.055, 0.7), 0, 0.42]);

const shotgun = (r: Rng): Buf => {
  const out = silence(0.2);
  for (let i = 0; i < 6; i++) mix(out, bullet(r), i === 0 ? 0 : between(r, 0.002, 0.034), between(r, 0.5, 0.9));
  return drive(mix(out, thump(200, 62, 0.15, 1), 0, 0.7), 1.8);
};

const sniper = (r: Rng): Buf => drive(stack(0.36,
  [drive(tick(r, 1300, 0.024), 4), 0, 1],
  [slap(r, drop(4200, 900, 0.03), 0.6, 0.09), 0, 0.8],
  [thump(190, 50, 0.22, 1), 0, 0.65],
  [ting(r, between(r, 2200, 2700), 0.3), 0.002, 0.2]), 1.8);

const shell = (r: Rng): Buf => drive(stack(0.5,
  [thump(145, 44, 0.28, 1), 0, 0.62],
  [slap(r, drop(2600, 420, 0.06), 0.6, 0.16), 0, 1],
  [clang(r, between(r, 270, 340), 0.36), 0, 0.35],
  [tick(r, 1600, 0.02), 0, 0.8]), 2.3);

const charge = (r: Rng): Buf => boom(r, { size: 0.35, tail: 0.15, debris: pebble });

const flame = (r: Rng): Buf => {
  const hiss = perc(filt(noise(0.28, r), 'bp', points([0, 4200], [0.05, 2300], [0.28, 1200]), 0.6), 0.012, 0.3);
  const spit = perc(filt(crackle(0.28, r, 420), 'bp', 3200, 0.6), 0.002, 0.34);
  return stack(0.3, [unit(hiss), 0, 0.9], [unit(spit), 0, 0.7], [thump(190, 90, 0.08, 0.3), 0, 0.22]);
};

const laser = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  const zap = perc(osc(0.09, glide(4600 * f, 460 * f, 0.055), 'square', 0, 0.3), 0.0006, 0.09);
  const fry = perc(tremolo(filt(noise(0.2, r), 'bp', drop(6400, 3300, 0.12), 0.8), 95, 0.6), 0.002, 0.2);
  return stack(0.22, [filt(zap, 'lp', 7000), 0, 0.6], [unit(fry), 0.004, 0.9], [tick(r, 3500, 0.008), 0, 0.5], [thump(250, 110, 0.06, 0.4), 0, 0.3]);
};

const plasma = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.15);
  const blob = perc(fm(0.24, drop(720 * f, 150 * f, 0.09), 1.51, drop(11, 0.8, 0.14)), 0.0012, 0.23);
  const splat = slap(r, drop(3600, 700, 0.07), 0.7, 0.12, 0.002);
  return drive(stack(0.26, [filt(blob, 'lp', 6500), 0, 0.8], [splat, 0, 0.8], [bubble(r, 520), 0.05, 0.2], [bubble(r, 700), 0.09, 0.14]), 1.4);
};

const rail = (r: Rng): Buf => drive(stack(0.6,
  [drive(tick(r, 900, 0.03), 5), 0, 1],
  [slap(r, drop(6000, 1200, 0.04), 0.6, 0.13), 0, 0.8],
  [ting(r, between(r, 2700, 3400), 0.5), 0.001, 0.42],
  [thump(170, 38, 0.32, 1), 0, 0.7],
  [arc(r, 0.2, 140), 0.02, 0.3]), 1.9);

const lightning = (r: Rng): Buf => stack(0.26,
  [arc(r, 0.22, between(r, 95, 130)), 0, 0.95],
  [drive(tick(r, 1800, 0.014), 4), 0, 1],
  [thump(230, 90, 0.08, 0.7), 0, 0.35]);

const acid = (r: Rng): Buf => {
  const splash = slap(r, points([0, 2600], [0.03, 1000], [0.1, 1700]), 0.8, 0.11, 0.003);
  const fizz = unit(perc(filt(noise(0.36, r), 'hp', 4600, 0.7), 0.02, 0.36));
  const out = stack(0.38, [splash, 0, 1], [fizz, 0.01, 0.3], [thump(210, 100, 0.07, 0.3), 0, 0.3]);
  return scatter(out, r, 7, 0.01, 0.3, () => bubble(r, 560), (u) => 0.4 * (1 - 0.5 * u));
};

const poison = (r: Rng): Buf => {
  const fizz = unit(perc(filt(noise(0.2, r), 'bp', 5200, 0.8), 0.015, 0.2));
  return scatter(stack(0.24, [fizz, 0, 0.22]), r, 4, 0, 0.16, () => bubble(r, 460), () => 0.8);
};

const soul = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.14);
  const wail = shout(r, { dur: 0.3, path: [[0, 'u'], [1, 'ou']], pitch: glide(520 * f, 230 * f, 0.3), size: 1.2, breath: 0.5, attack: 0.004, release: 0.2 });
  const air = perc(filt(noise(0.32, r), 'bp', glide(2600, 800, 0.3), 1.2), 0.003, 0.32);
  return stack(0.34, [unit(wail), 0, 0.75], [unit(air), 0, 0.7], [slap(r, 1400, 0.8, 0.03), 0, 0.4], [thump(200, 90, 0.08, 0.2), 0, 0.28]);
};

const holy = (r: Rng): Buf => stack(0.5,
  [sparkle(r, [1174.7, 1760], 0.018, 0.42), 0, 0.75],
  [slap(r, drop(7600, 3200, 0.06), 0.7, 0.1, 0.002), 0, 0.7],
  [thump(240, 110, 0.07, 0.3), 0, 0.3]);

export const HITS: Record<WeaponFx, Recipe> = {
  fist: recipe(4, fist), claw: recipe(4, claw), bite: recipe(3, bite), club: recipe(4, club), spear: recipe(3, spear),
  sword: recipe(5, sword), axe: recipe(3, axe), hammer: recipe(4, hammer, -13), whip: recipe(3, whip), saw: recipe(3, saw),
  drill: recipe(3, drill), stomp: recipe(3, stomp, -13),
  stone: recipe(4, stoneHit), javelin: recipe(3, javelin), arrow: recipe(5, arrow), bolt: recipe(3, bolt), bone: recipe(3, bone),
  boulder: recipe(3, boulder, -13), dart: recipe(3, dart),
  musket: recipe(4, musket), cannonball: recipe(2, cannonball, -13), bullet: recipe(5, bullet), shotgun: recipe(3, shotgun),
  sniper: recipe(2, sniper, -13), shell: recipe(3, shell, -13), rocket: recipe(2, charge), grenade: recipe(2, charge), flame: recipe(3, flame),
  laser: recipe(4, laser), plasma: recipe(4, plasma), rail: recipe(2, rail, -13), lightning: recipe(3, lightning), acid: recipe(3, acid),
  poison: recipe(3, poison), soul: recipe(4, soul), holy: recipe(3, holy),
};
