import type { WeaponFx } from '../../sim/types';
import { type Buf, type Rng, bell, between, drop, gain, glide, mix, points, scatter, silence, stack } from '../dsp/core';
import { crackle, fm, noise, osc, pluck } from '../dsp/sources';
import { drive, echo, filt, hold, perc, space, tremolo, unit } from '../dsp/shaping';
import { shout } from '../dsp/speech';
import { arc, boom, bubble, clang, knock, slap, sparkle, thump, tick, ting, whoosh } from './bricks';
import { type Recipe, recipe } from './types';

/**
 * Élan des armes de mêlée et départ des tirs. Pour la mêlée, le moment le plus fort est le passage de
 * l'arme : le chef d'orchestre le cale sur la fin du geste, juste avant l'impact.
 */

/* ───────────────────────── Mêlée ───────────────────────── */

const fist = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.14);
  return whoosh(r, { dur: 0.17, peak: 0.11, f: [420 * f, 1500 * f, 700 * f], q: 1.1, air: 0.2 });
};

const claw = (r: Rng): Buf => {
  const out = silence(0.24);
  for (let i = 0; i < 3; i++) {
    const f = between(r, 0.9, 1.12) * (1 + i * 0.12);
    mix(out, whoosh(r, { dur: 0.13, peak: 0.08, f: [1500 * f, 4200 * f, 2100 * f], q: 2.2, air: 0.25 }), i * 0.026, 1 - i * 0.2);
  }
  return out;
};

const bite = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.14);
  const growl = shout(r, { dur: 0.24, path: [[0, 'ô'], [0.6, 'a'], [1, 'o']], pitch: glide(82 * f, 130 * f, 0.24), size: 0.85, rasp: 0.9, breath: 0.3, attack: 0.04, release: 0.05 });
  return stack(0.27, [unit(growl), 0, 0.5], [knock(r, 820 * f, 0.04), 0.205, 1], [knock(r, 1050 * f, 0.035), 0.216, 0.8], [tick(r, 2600, 0.01), 0.205, 0.6]);
};

const club = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.12);
  return whoosh(r, { dur: 0.29, peak: 0.19, f: [230 * f, 900 * f, 380 * f], q: 1.4, tone: 0.12, air: 0.1 });
};

const spear = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  return whoosh(r, { dur: 0.2, peak: 0.135, f: [800 * f, 2600 * f, 1300 * f], q: 1.9, air: 0.2 });
};

const sword = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  const cut = whoosh(r, { dur: 0.26, peak: 0.165, f: [650 * f, 3100 * f, 1100 * f], q: 2, air: 0.35 });
  // Le fil de la lame chante un peu au passage
  const edge = gain(ting(r, 3300 * f, 0.3).slice(0, cut.length), bell(0.26, 0.165, 2));
  return mix(cut, unit(edge), 0, 0.16);
};

const axe = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.1);
  return whoosh(r, { dur: 0.32, peak: 0.21, f: [260 * f, 1350 * f, 460 * f], q: 1.6, air: 0.18, tone: 0.06 });
};

const hammer = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.1);
  return whoosh(r, { dur: 0.44, peak: 0.3, f: [130 * f, 620 * f, 210 * f], q: 1.3, tone: 0.22, air: 0.08 });
};

const whip = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const lash = whoosh(r, { dur: 0.24, peak: 0.2, f: [420 * f, 4300 * f, 2600 * f], q: 2.4, air: 0.2, sharp: 3 });
  return stack(0.26, [lash, 0, 0.6], [drive(tick(r, 2200, 0.012), 4), 0.198, 1], [tick(r, 3800, 0.02), 0.206, 0.5]);
};

const saw = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const rev = filt(osc(0.42, points([0, 62 * f], [0.26, 185 * f], [0.42, 120 * f]), 'saw'), 'bp', points([0, 500], [0.26, 1500], [0.42, 800]), 0.7);
  const chain = tremolo(filt(noise(0.42, r), 'bp', 3100, 1.2), points([0, 62], [0.26, 185], [0.42, 120]), 0.85);
  return drive(gain(stack(0.42, [unit(rev), 0, 0.8], [unit(chain), 0, 0.45]), bell(0.42, 0.28, 1)), 2.2);
};

const drill = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const spin = osc(0.38, points([0, 170 * f], [0.27, 560 * f], [0.38, 430 * f]), 'square', 0, 0.35);
  const whine = osc(0.38, points([0, 850 * f], [0.27, 2800 * f], [0.38, 2150 * f]), 'tri');
  return gain(stack(0.38, [unit(filt(spin, 'bp', 1400, 0.6)), 0, 0.8], [whine, 0, 0.22], [filt(noise(0.38, r), 'bp', 3400, 1), 0, 0.3]), bell(0.38, 0.27, 1));
};

const stomp = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.08);
  const mass = whoosh(r, { dur: 0.52, peak: 0.4, f: [90 * f, 340 * f, 130 * f], q: 1.1, tone: 0.3, air: 0.06 });
  const creak = tremolo(osc(0.34, glide(74 * f, 118 * f, 0.34), 'saw'), 21, 0.8);
  return mix(mass, unit(gain(filt(creak, 'bp', 700, 1.2), bell(0.34, 0.2, 1))), 0.04, 0.35);
};

/* ───────────────────────── Projectiles primitifs ───────────────────────── */

const stone = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.15);
  const swirl = tremolo(whoosh(r, { dur: 0.2, peak: 0.05, f: [1100 * f, 2100 * f, 1300 * f], q: 1.8, air: 0.2, sharp: 1 }), 26, 0.7);
  return stack(0.22, [swirl, 0, 1], [slap(r, 1300, 0.8, 0.02), 0, 0.5], [thump(320, 170, 0.04, 0.3), 0, 0.3]);
};

const javelin = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  return stack(0.32,
    [whoosh(r, { dur: 0.3, peak: 0.055, f: [800 * f, 2100 * f, 800 * f], q: 1.7, air: 0.25, tone: 0.06, sharp: 1.2 }), 0, 1],
    [thump(250, 130, 0.06, 0.4), 0, 0.4]);
};

/** Corde relâchée : la corde claque, le bois répond. */
function bowString(r: Rng, f: number, dur: number): Buf {
  const cord = pluck(dur, f, r, { t60: dur, bright: 0.75, pick: 0.12, soft: 0.1 });
  return stack(dur, [cord, 0, 0.9], [pluck(dur, f * 1.51, r, { t60: dur * 0.6, bright: 0.6, pick: 0.3 }), 0, 0.35], [slap(r, 1500, 0.8, 0.022), 0, 0.5]);
}

const arrow = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.14);
  return stack(0.24,
    [bowString(r, 148 * f, 0.16), 0, 0.8],
    [whoosh(r, { dur: 0.2, peak: 0.04, f: [2600 * f, 5200 * f, 2600 * f], q: 1.6, air: 0.4, sharp: 1.2 }), 0.012, 0.75]);
};

const bolt = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  return stack(0.26,
    [knock(r, 430 * f, 0.06), 0, 0.9], [knock(r, 690 * f, 0.04), 0.009, 0.5], [tick(r, 2400, 0.008), 0, 0.6],
    [bowString(r, 98 * f, 0.15), 0.002, 0.8],
    [whoosh(r, { dur: 0.18, peak: 0.03, f: [2300 * f, 4400 * f, 2000 * f], q: 1.5, air: 0.3, sharp: 1.2 }), 0.012, 0.55]);
};

const bone = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  const spin = whoosh(r, { dur: 0.34, peak: 0.07, f: [700 * f, 1500 * f, 800 * f], q: 1.6, air: 0.15, tone: 0.12, sharp: 1 });
  return tremolo(spin, points([0, 27], [0.34, 18]), 0.9);
};

const boulder = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.08);
  const creak = tremolo(osc(0.12, glide(210 * f, 120 * f, 0.12), 'saw'), 60, 0.8);
  return drive(stack(0.6,
    [unit(gain(filt(creak, 'bp', 900, 1.1), bell(0.12, 0.05, 1))), 0, 0.35],
    [knock(r, 170 * f, 0.2), 0.05, 0.9], [thump(170, 72, 0.17, 0.8), 0.05, 0.5], [slap(r, 1200, 0.6, 0.05), 0.05, 0.6],
    [whoosh(r, { dur: 0.46, peak: 0.1, f: [260 * f, 720 * f, 230 * f], q: 1.2, tone: 0.1, sharp: 1.2 }), 0.07, 0.7]), 1.4);
};

const dart = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.14);
  return stack(0.13, [slap(r, glide(1500 * f, 3000 * f, 0.05), 1.1, 0.09, 0.006), 0, 1], [thump(420 * f, 230, 0.035, 0.2), 0, 0.45]);
};

/* ───────────────────────── Poudre ───────────────────────── */

const musket = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const smoke = unit(perc(filt(noise(0.42, r, 'pink'), 'lp', drop(3400, 420, 0.25), 0.7), 0.004, 0.42));
  const out = stack(0.45,
    [tick(r, 3600, 0.006), 0, 0.3],
    [drive(tick(r, 700, 0.03), 4), 0.013, 1],
    [drive(slap(r, drop(2300 * f, 600, 0.05), 0.5, 0.13), 3), 0.013, 0.9],
    [thump(230 * f, 62, 0.17, 1), 0.013, 0.65],
    [smoke, 0.02, 0.4]);
  return space(out, 0.25, 0.3, { t60: 0.7, size: 1.4, damp: 2600, pre: 0.03 });
};

const cannonball = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.08);
  const tube = perc(filt(noise(0.4, r), 'bp', 155 * f, 6), 0.002, 0.4);
  return drive(stack(1.4, [boom(r, { size: 1.15, tail: 0.5 }), 0, 1], [unit(tube), 0, 0.5], [clang(r, 240 * f, 0.4), 0.002, 0.12]), 1.6);
};

const bullet = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  return stack(0.2,
    [drive(tick(r, 1100, 0.016), 4), 0, 1],
    [drive(slap(r, drop(2600 * f, 800, 0.03), 0.5, 0.085), 3), 0, 0.85],
    [thump(270 * f, 88, 0.09, 1), 0, 0.55],
    [ting(r, 3400 * f, 0.06), 0.035, 0.1],
    [slap(r, 900, 0.6, 0.18, 0.004), 0.01, 0.16]);
};

const shotgun = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const out = stack(0.62,
    [drive(tick(r, 600, 0.035), 5), 0, 1],
    [drive(slap(r, drop(2300 * f, 420, 0.07), 0.5, 0.2), 4), 0, 1],
    [thump(190 * f, 48, 0.22, 1), 0, 0.75],
    // Le va-et-vient de la pompe : tchk-tchk
    [knock(r, 1150, 0.03), 0.3, 0.24], [tick(r, 2600, 0.014), 0.3, 0.2], [knock(r, 900, 0.035), 0.385, 0.28], [tick(r, 2200, 0.014), 0.385, 0.2]);
  return space(out, 0.12, 0.22, { t60: 0.55, size: 1.3, damp: 2600, pre: 0.025 });
};

const sniper = (r: Rng): Buf => {
  const f = between(r, 0.94, 1.07);
  const shot = stack(0.3,
    [drive(tick(r, 800, 0.03), 6), 0, 1],
    [drive(slap(r, drop(3600 * f, 520, 0.05), 0.5, 0.17), 4), 0, 0.95],
    [thump(185 * f, 42, 0.25, 1), 0, 0.75]);
  return echo(shot, 0.19, 0.34, 1700, 3);
};

const shell = (r: Rng): Buf => {
  const f = between(r, 0.94, 1.07);
  return drive(stack(1.5,
    [drive(tick(r, 500, 0.04), 5), 0, 0.9],
    [boom(r, { size: 1.3, tail: 0.5 }), 0, 1],
    [clang(r, 205 * f, 0.5), 0.004, 0.2],
    [whoosh(r, { dur: 0.3, peak: 0.05, f: [1600, 2200, 700], q: 1, sharp: 1 }), 0.03, 0.22]), 1.7);
};

const rocket = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const burn = filt(noise(0.72, r), 'bp', points([0, 900 * f], [0.12, 2300 * f], [0.72, 900 * f]), 0.6);
  const roar = filt(noise(0.72, r, 'pink'), 'lp', points([0, 500], [0.1, 1200], [0.72, 350]), 0.8);
  const spit = filt(crackle(0.72, r, 900), 'bp', 2400, 0.6);
  const jet = gain(stack(0.72, [unit(burn), 0, 0.8], [unit(roar), 0, 0.7], [unit(spit), 0, 0.35]), points([0, 0], [0.03, 1], [0.16, 0.8], [0.72, 0]));
  return drive(stack(0.74, [jet, 0, 0.95], [thump(210, 66, 0.12, 0.9), 0, 0.7], [tick(r, 900, 0.018), 0, 0.6]), 1.8);
};

const grenade = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  return stack(0.26,
    [perc(osc(0.12, drop(430 * f, 190 * f, 0.06)), 0.001, 0.11), 0, 0.9],
    [knock(r, 310 * f, 0.09), 0, 0.5], [slap(r, 1100, 0.6, 0.045), 0, 0.6],
    [whoosh(r, { dur: 0.2, peak: 0.05, f: [700, 1300, 600], q: 1.4, sharp: 1.2 }), 0.03, 0.35]);
};

const flame = (r: Rng): Buf => {
  const dur = between(r, 0.6, 0.75);
  const roar = filt(noise(dur, r, 'pink'), 'bp', points([0, 380], [0.08, 950], [dur, 480]), 0.5);
  const hiss = filt(noise(dur, r), 'hp', 2600, 0.7);
  const licks = tremolo(stack(dur, [unit(roar), 0, 1], [unit(hiss), 0, 0.32]), points([0, 23], [dur * 0.5, 15], [dur, 11]), 0.45, r());
  const spit = perc(filt(crackle(dur, r, 380), 'bp', 2700, 0.6), 0.03, dur * 1.4);
  return drive(mix(gain(licks, points([0, 0], [0.05, 1], [dur * 0.55, 0.75], [dur, 0])), unit(spit), 0, 0.4), 1.7);
};

/* ───────────────────────── Énergie et magie ───────────────────────── */

const laser = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  const pew = perc(fm(0.2, drop(3400 * f, 380 * f, 0.15), 2, drop(3.2, 0.5, 0.12)), 0.0008, 0.2);
  const body = perc(osc(0.2, drop(1700 * f, 190 * f, 0.15), 'saw'), 0.0008, 0.17);
  return stack(0.22, [pew, 0, 0.75], [filt(body, 'lp', 3800), 0, 0.4], [tick(r, 3200, 0.007), 0, 0.5], [slap(r, 5600, 1, 0.09, 0.002), 0.004, 0.22]);
};

const plasma = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.12);
  const pulse = perc(fm(0.26, drop(1150 * f, 165 * f, 0.13), 0.5, drop(8, 1, 0.16)), 0.001, 0.25);
  const puff = slap(r, drop(2800, 600, 0.1), 0.7, 0.16, 0.003);
  return drive(stack(0.28, [pulse, 0, 0.85], [puff, 0, 0.45], [thump(210, 85, 0.1, 0.5), 0, 0.35]), 1.3);
};

const rail = (r: Rng): Buf => {
  const f = between(r, 0.95, 1.06);
  const tail = perc(fm(0.75, drop(4300 * f, 900 * f, 0.5), 1.004, 2.4), 0.001, 0.6);
  const out = stack(0.8,
    [drive(tick(r, 700, 0.035), 6), 0, 1],
    [drive(slap(r, drop(7000, 900, 0.05), 0.5, 0.16), 3), 0, 0.85],
    [thump(195 * f, 36, 0.36, 1), 0, 0.8],
    [tail, 0.004, 0.26], [arc(r, 0.26, 160), 0.03, 0.32]);
  return space(out, 0.4, 0.3, { t60: 0.9, size: 1.5, damp: 4200, pre: 0.02 });
};

const lightning = (r: Rng): Buf => {
  const out = stack(0.36,
    [drive(tick(r, 1500, 0.02), 5), 0, 1],
    [arc(r, 0.3, between(r, 100, 135)), 0, 0.95],
    [thump(250, 72, 0.13, 0.9), 0, 0.45]);
  return space(out, 0.15, 0.22, { t60: 0.5, size: 1.2, damp: 5200 });
};

const acid = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.14);
  const spit = slap(r, glide(800 * f, 2600 * f, 0.07), 1.2, 0.09, 0.006);
  const out = stack(0.26, [spit, 0, 1], [thump(260 * f, 130, 0.05, 0.3), 0, 0.5], [perc(filt(noise(0.24, r), 'hp', 4200), 0.02, 0.24), 0.01, 0.16]);
  return scatter(out, r, 6, 0.02, 0.22, () => bubble(r, 640), (u) => 0.55 * (1 - 0.5 * u));
};

const poison = (r: Rng): Buf => {
  const mist = unit(gain(filt(noise(0.32, r), 'bp', points([0, 2600], [0.1, 5200], [0.32, 3000]), 0.9), points([0, 0], [0.025, 1], [0.32, 0])));
  return scatter(stack(0.34, [mist, 0, 0.8], [thump(230, 130, 0.05, 0.2), 0, 0.3]), r, 5, 0, 0.26, () => bubble(r, 420), () => 0.4);
};

const soul = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.14);
  const moan = shout(r, { dur: 0.42, path: [[0, 'u'], [0.4, 'ou'], [1, 'ô']], pitch: (t) => glide(560 * f, 270 * f, 0.42)(t) * (1 + 0.04 * Math.sin(t * 44)), size: 1.18, breath: 0.45, attack: 0.05, release: 0.2 });
  const air = whoosh(r, { dur: 0.42, peak: 0.1, f: [900, 2300, 700], q: 2.2, sharp: 1.2 });
  return space(stack(0.42, [unit(moan), 0, 0.8], [air, 0, 0.55]), 0.25, 0.4, { t60: 0.7, size: 0.9, damp: 3400 });
};

const holy = (r: Rng): Buf => {
  const f = between(r, 0.99, 1.01);
  const choir = [587.3, 880, 1174.7].map((n, i) => shout(r, { dur: 0.45, path: [[0, 'a'], [1, 'è']], pitch: n * f * (1 + i * 0.002), size: 1.3, breath: 0.14, attack: 0.03, release: 0.25 }));
  const out = stack(0.6, [sparkle(r, [1760, 2349.3], 0.03, 0.4), 0, 0.5], [whoosh(r, { dur: 0.26, peak: 0.05, f: [2400, 5200, 2600], q: 1, sharp: 1.2 }), 0, 0.35]);
  choir.forEach((c, i) => mix(out, unit(c), 0, 0.42 - i * 0.08));
  return hold(out, 0.002, 0.2);
};

export const ATTACKS: Record<WeaponFx, Recipe> = {
  fist: recipe(4, fist), claw: recipe(4, claw), bite: recipe(3, bite), club: recipe(4, club), spear: recipe(3, spear),
  sword: recipe(5, sword), axe: recipe(3, axe), hammer: recipe(3, hammer), whip: recipe(3, whip), saw: recipe(3, saw),
  drill: recipe(3, drill), stomp: recipe(3, stomp),
  stone: recipe(4, stone), javelin: recipe(3, javelin), arrow: recipe(5, arrow), bolt: recipe(3, bolt), bone: recipe(3, bone),
  boulder: recipe(3, boulder), dart: recipe(3, dart),
  musket: recipe(4, musket), cannonball: recipe(2, cannonball, -12), bullet: recipe(5, bullet), shotgun: recipe(3, shotgun, -13),
  sniper: recipe(2, sniper, -13), shell: recipe(2, shell, -12), rocket: recipe(3, rocket), grenade: recipe(3, grenade), flame: recipe(3, flame),
  laser: recipe(4, laser), plasma: recipe(4, plasma), rail: recipe(2, rail, -13), lightning: recipe(3, lightning), acid: recipe(3, acid),
  poison: recipe(2, poison), soul: recipe(4, soul), holy: recipe(3, holy),
};
