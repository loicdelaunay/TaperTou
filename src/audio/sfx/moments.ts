import { type Buf, type Pcm, type Rng, bell, between, clamp, drop, gain, glide, lerp, mix, pickOf, points, scatter, silence, stack } from '../dsp/core';
import { crackle, fm, noise, osc } from '../dsp/sources';
import { crush, drive, filt, perc, reverb, space, tremolo, unit } from '../dsp/shaping';
import { shout } from '../dsp/speech';
import { arc, bonelet, boom, bubble, clang, knock, pebble, rain, scrap, slap, sparkle, splinter, thump, tick, ting, whoosh } from './bricks';
import { rubble } from './materials';
import { type Recipe, recipe } from './types';

/** Les temps forts du combat : explosions, critiques, ricochets, parades, morts, effondrements. */

/* ───────────────────────── Explosions et chocs de zone ───────────────────────── */

/** Choc au sol, sans poudre : géant qui tape du pied, rocher, bond. */
function slam(r: Rng, size: number): Buf {
  const d = 0.36 + 0.22 * size;
  const out = stack(d * 1.7,
    [thump(155 - 20 * size, 50 - 5 * size, d * 0.85, 1), 0, 0.6],
    [slap(r, drop(1500, 300, 0.09), 0.5, 0.2 + 0.08 * size), 0, 1],
    [slap(r, 2600, 0.6, 0.03), 0, 0.5],
    [unit(perc(filt(crackle(0.4, r, drop(5000, 300, 0.3)), 'bp', 1500, 0.6), 0.004, 0.4)), 0.01, 0.5]);
  mix(out, rain(r, d * 1.5, 10 + 8 * size, () => pebble(r, 950)), 0.05, 0.36);
  return space(drive(out, 1.9), 0.2 * size, 0.2, { t60: 0.7, size: 1.4, damp: 2200, pre: 0.02 });
}

const shockBurst = (r: Rng): Buf => {
  const ring = perc(fm(0.7, drop(1900, 90, 0.5), 1.41, drop(9, 1, 0.5)), 0.002, 0.66);
  const out = stack(0.9, [drive(tick(r, 900, 0.03), 5), 0, 1], [arc(r, 0.6, 90), 0.01, 0.8], [ring, 0, 0.55], [thump(170, 42, 0.4, 1), 0, 0.6]);
  return space(out, 0.3, 0.3, { t60: 0.8, size: 1.4, damp: 5000 });
};

const plasmaBurst = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.1);
  const bloom = perc(fm(0.7, drop(880 * f, 62 * f, 0.35), 1.51, drop(14, 1.2, 0.45)), 0.0015, 0.62);
  const out = drive(stack(0.8, [filt(bloom, 'lp', 7000), 0, 0.85], [slap(r, drop(5200, 500, 0.18), 0.5, 0.36, 0.002), 0, 0.95], [thump(190, 40, 0.4, 0.9), 0, 0.6], [tick(r, 1500, 0.02), 0, 0.7]), 1.7);
  return space(out, 0.3, 0.3, { t60: 0.8, size: 1.3, damp: 4200 });
};

const splashBurst = (r: Rng): Buf => {
  const wave = slap(r, points([0, 3000], [0.05, 900], [0.2, 1800], [0.5, 700]), 0.6, 0.42, 0.004);
  const out = stack(0.75, [wave, 0, 1], [thump(180, 62, 0.16, 0.6), 0, 0.5], [unit(perc(filt(noise(0.6, r), 'hp', 4200), 0.03, 0.6)), 0.02, 0.24]);
  return scatter(out, r, 16, 0.02, 0.62, () => bubble(r, 470), (u) => 0.5 * (1 - 0.5 * u));
};

const fireBurst = (r: Rng): Buf => {
  const whoof = slap(r, points([0, 300], [0.07, 1500], [0.5, 380]), 0.5, 0.52, 0.035);
  const spit = unit(perc(filt(crackle(0.7, r, drop(900, 90, 0.6)), 'bp', 2700, 0.6), 0.02, 0.7));
  return drive(stack(0.75, [whoof, 0, 1], [thump(150, 58, 0.2, 0.6), 0.01, 0.6], [spit, 0.02, 0.5]), 1.7);
};

const spiritBurst = (r: Rng): Buf => {
  const cry = shout(r, { dur: 0.6, path: [[0, 'è'], [0.3, 'u'], [1, 'ou']], pitch: glide(740, 210, 0.6), size: 1.2, breath: 0.45, attack: 0.006, release: 0.35 });
  const out = stack(0.7, [unit(cry), 0, 0.75], [whoosh(r, { dur: 0.6, peak: 0.06, f: [3400, 2600, 600], q: 1, sharp: 1 }), 0, 0.7], [thump(160, 60, 0.24, 0.5), 0, 0.5], [sparkle(r, [1174.7, 1396.9, 1760], 0.04, 0.4), 0.02, 0.26]);
  return space(out, 0.45, 0.5, { t60: 1.1, size: 1.2, damp: 3800 });
};

/* ───────────────────────── Critique, ricochet, parade, esquive ───────────────────────── */

/**
 * Couche en plus d'un coup critique, en deux temps : CRAC, puis le grave qui s'écrase 45 ms plus tard.
 * C'est ce doublé qui le rend plus gros qu'un coup normal, et pas seulement plus fort.
 */
const crit = (r: Rng): Buf => {
  const f = between(r, 0.92, 1.1);
  const late = between(r, 0.038, 0.052);
  const crunch = crush(perc(filt(noise(0.24, r), 'bp', drop(3400 * f, 700, 0.12), 0.5), 0.0008, 0.22), 5, 3);
  const zing = perc(osc(0.26, glide(1500 * f, 5600 * f, 0.1), 'tri'), 0.004, 0.22);
  const out = stack(0.5,
    [drive(tick(r, 1000, 0.022), 5), 0, 1], [unit(crunch), 0, 1], [thump(300 * f, 120, 0.09, 1), 0, 0.5],
    [thump(190 * f, 50, 0.28, 1), late, 0.62], [slap(r, drop(1500 * f, 480, 0.06), 0.6, 0.14), late, 0.8],
    [ting(r, 3300 * f, 0.4), 0.001, 0.42], [zing, 0.002, 0.2]);
  return space(drive(out, 2), 0.1, 0.16, { t60: 0.4, size: 0.8, damp: 4200 });
};

/** Contours du sifflement d'un ricochet, en Hz : [départ, crête ou creux, fin]. */
const WHIZZ: readonly (readonly [number, number, number])[] = [
  [3900, 2500, 1050], [2100, 4300, 1500], [4600, 3100, 1700], [1700, 3300, 760], [3200, 2300, 1300], [5000, 2900, 900],
];

/**
 * LA signature du jeu : un CLANG très clair, puis la balle perdue qui part en sifflant, et parfois le
 * petit bruit de ce qu'elle a cassé au loin. Le mélangeur la fait filer d'un côté à l'autre.
 */
const ricochet = (r: Rng, v: number): Buf => {
  const [a, b, c] = WHIZZ[v % WHIZZ.length]!;
  const t = between(r, 0.42, 0.56);
  const path = points([0, a], [t * 0.3, b], [t, c]);
  const spin = between(r, 27, 41);
  const wobble = (x: number): number => path(x) * (1 + 0.05 * Math.sin(2 * Math.PI * spin * x));
  const swell = points([0, 0], [0.03, 1], [t * 0.35, 0.72], [t, 0]);
  // La FM presque accordée laisse traîner un grondement sous la note : on le coupe
  const tone = gain(filt(fm(t, wobble, 1.002, 1.2), 'hp', 520), (x) => swell(x) ** 1.4);
  const air = gain(unit(filt(noise(t, r), 'bp', wobble, 9)), (x) => swell(x) ** 1.2);
  const f = between(r, 0.92, 1.12);
  const out = stack(0.82,
    [ting(r, 2350 * f, 0.62), 0, 0.75], [ting(r, 3720 * f, 0.4), 0.0008, 0.42], [clang(r, 960 * f, 0.4), 0, 0.5],
    [tick(r, 3800, 0.012), 0, 1], [thump(330, 150, 0.05, 0.4), 0, 0.3],
    [tremolo(tone, spin, 0.45), 0.024, 0.56], [air, 0.024, 0.4]);
  const far = pickOf(r, [null, null, (): Buf => ting(r, 1900, 0.18), (): Buf => pebble(r, 1100), (): Buf => knock(r, 540, 0.08)]);
  if (far) mix(out, far(), t + 0.05, 0.22);
  return drive(out, 1.35);
};

/** Lame contre lame : deux aciers qui sonnent puis glissent. */
const parry = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.14);
  const slide = gain(unit(filt(noise(0.2, r), 'bp', glide(3600 * f, 8200 * f, 0.18), 3)), bell(0.2, 0.05, 1));
  return drive(stack(0.72,
    [ting(r, 1980 * f, 0.6), 0, 0.72], [ting(r, 2790 * f, 0.48), 0.012, 0.6], [clang(r, 820 * f, 0.3), 0, 0.45],
    [tick(r, 3000, 0.014), 0, 1], [tick(r, 4200, 0.01), 0.012, 0.6], [slide, 0.03, 0.34], [thump(260, 120, 0.06, 0.4), 0, 0.3]), 1.4);
};

/** Esquive : l'air vide, avec un petit « fwip » moqueur. */
const dodge = (r: Rng): Buf => {
  const f = between(r, 0.88, 1.16);
  const chirp = gain(osc(0.15, glide(520 * f, 1750 * f, 0.13), 'tri'), bell(0.15, 0.09, 1.5));
  return stack(0.24, [whoosh(r, { dur: 0.22, peak: 0.09, f: [700 * f, 2900 * f, 1200 * f], q: 1.6, air: 0.3 }), 0, 1], [chirp, 0.02, 0.22]);
};

const shieldBreak = (r: Rng): Buf => {
  const fall = perc(fm(0.6, drop(1500, 130, 0.4), 1.414, drop(7, 0.6, 0.4)), 0.002, 0.55);
  const out = stack(0.75, [drive(tick(r, 2600, 0.02), 3), 0, 0.9], [fall, 0, 0.6], [slap(r, drop(8000, 2600, 0.2), 0.7, 0.24), 0, 0.6]);
  return scatter(out, r, 22, 0, 0.5, () => ting(r, between(r, 2600, 6800), between(r, 0.06, 0.2)), (u) => 0.4 * (1 - u), 1.7);
};

/* ───────────────────────── Morts ───────────────────────── */

/** Corps qui tombe : la chute, puis le matériel. */
const bodyFall = (r: Rng, heavy: number): Buf => drive(stack(0.5 + 0.15 * heavy,
  [thump(180 - 45 * heavy, 76 - 18 * heavy, 0.16 + 0.12 * heavy, 0.8), 0, 0.5],
  [slap(r, drop(900, 340, 0.08), 0.6, 0.15 + 0.06 * heavy), 0, 1],
  [slap(r, 700, 0.7, 0.1), 0.09 + 0.05 * heavy, 0.45], [thump(140, 70, 0.1, 0.5), 0.09 + 0.05 * heavy, 0.3]), 1.5);

const deathFlesh = (r: Rng): Buf => {
  const gasp = slap(r, points([0, 700], [0.05, 1500], [0.2, 500]), 1.3, 0.2, 0.02);
  const at = between(r, 0.15, 0.21);
  const out = stack(0.75, [slap(r, drop(2000, 600, 0.05), 0.6, 0.09), 0, 0.8], [thump(230, 90, 0.12, 0.8), 0, 0.5], [gasp, 0.03, 0.25], [bodyFall(r, 0), at, 0.85]);
  const clutter = pickOf(r, [scrap, splinter, scrap])(r);
  return mix(mix(out, clutter, at + 0.05, 0.2), clutter, at + 0.13, 0.1);
};

/** Squelette en kit : une gamme d'osselets qui dégringole, et le crâne qui roule en dernier. */
const deathBone = (r: Rng): Buf => {
  const out = stack(1, [slap(r, 2600, 0.7, 0.04), 0, 0.6], [thump(260, 120, 0.08, 0.5), 0, 0.4]);
  const n = 11 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    mix(out, bonelet(r, 1300 * 0.42 ** u), 0.02 + 0.5 * u ** 1.25 + between(r, 0, 0.018), 0.85 * (1 - 0.45 * u));
  }
  const skull = between(r, 520, 620);
  for (let i = 0; i < 4; i++) mix(out, bonelet(r, skull), 0.58 + 0.13 * (1 - 0.72 ** i) / 0.28, 0.5 * 0.62 ** i);
  return out;
};

/** Machine : ferraille, ressort qui saute, moteur qui s'éteint. */
const deathMachine = (r: Rng): Buf => {
  const f = between(r, 0.9, 1.14);
  const spring = perc(fm(0.5, (t) => (310 + 130 * Math.sin(t * lerp(95, 48, clamp(t / 0.5, 0, 1)))) * f, 2.01, 2.2), 0.003, 0.48);
  const off = perc(filt(osc(0.62, glide(420 * f, 38, 0.6), 'saw'), 'lp', glide(3200, 240, 0.6), 1.4), 0.004, 0.9);
  const out = stack(1.05,
    [clang(r, 420 * f, 0.4), 0, 0.75], [drive(tick(r, 1600, 0.02), 4), 0, 0.8], [thump(190, 70, 0.16, 0.9), 0, 0.55],
    [unit(off), 0.03, 0.42], [spring, 0.1, 0.3], [arc(r, 0.16, 120), 0.04, 0.35]);
  return drive(scatter(out, r, 13, 0.04, 0.85, () => scrap(r, 1900), (u) => 0.42 * (1 - 0.6 * u), 1.3), 1.4);
};

/** Géants : la même histoire, mais le sol s'en souvient. */
const deathBig = (kind: 'flesh' | 'bone' | 'machine') => (r: Rng): Buf => {
  const out = silence(2.1);
  if (kind === 'machine') {
    mix(out, boom(r, { size: 1.6, debris: scrap, fire: 0.5 }), 0.05, 0.85);
    mix(out, clang(r, 170, 0.9), 0, 0.5);
    scatter(out, r, 24, 0.15, 1.6, () => scrap(r, 1300), (u) => 0.4 * (1 - 0.6 * u), 1.2);
  } else {
    const groan = tremolo(osc(0.6, glide(130, 62, 0.6), 'saw'), 17, 0.7);
    mix(out, unit(gain(filt(groan, 'bp', 520, 1), bell(0.6, 0.2, 1))), 0, 0.4);
    if (kind === 'bone') scatter(out, r, 30, 0.05, 1.5, (u) => bonelet(r, 900 * 0.5 ** u), (u) => 0.65 * (1 - 0.5 * u), 1.1);
    mix(out, slam(r, 2), 0.42, 0.95);
    mix(out, bodyFall(r, 1.5), 0.66, 0.5);
  }
  return space(out, 0.4, 0.24, { t60: 1.1, size: 1.7, damp: 2200, pre: 0.03 });
};

/** Couche « encre » : seulement si le joueur garde le sang. */
const splat = (r: Rng): Buf => {
  const wet = slap(r, points([0, 1900], [0.03, 620], [0.1, 1250], [0.3, 420]), 1.2, 0.26, 0.002);
  const out = stack(0.5, [tremolo(wet, between(r, 38, 60), 0.5), 0, 1], [thump(180, 70, 0.12, 0.6), 0, 0.5]);
  return scatter(out, r, 10, 0.06, 0.42, () => mix(bubble(r, 330), slap(r, 1200, 1, 0.02), 0, 0.5), (u) => 0.45 * (1 - 0.6 * u), 1.4);
};

/** Invocation qui s'évapore : « pouf ». */
const fade = (r: Rng): Buf => {
  const puff = slap(r, points([0, 500], [0.05, 1300], [0.35, 420]), 0.7, 0.32, 0.02);
  return stack(0.45, [puff, 0, 1], [sparkle(r, [1174.7, 880, 587.3], 0.045, 0.22), 0.02, 0.35]);
};

/* ───────────────────────── Effondrements ───────────────────────── */

/** Descente de matériaux de plus en plus dense, choc final, poussière. */
function collapse(r: Rng, dur: number, blows: number, metal: boolean): Buf {
  const out = silence(dur);
  for (let i = 0; i < blows; i++) {
    const u = i / blows;
    mix(out, slam(r, 0.6 + 1.2 * u), dur * 0.42 * u ** 0.8, 0.45 + 0.35 * u);
  }
  scatter(out, r, Math.round(dur * 30), 0, dur * 0.85, () => rubble(r, metal && r() < 0.5), (u) => 0.55 * (1 - 0.75 * u), 1.1);
  const roll = filt(noise(dur, r, 'brown'), 'lp', 240, 0.7);
  tremolo(roll, 11, 0.5, r());
  mix(out, unit(gain(roll, points([0, 0], [0.08, 0.8], [dur * 0.45, 1], [dur, 0]))), 0, 0.55);
  const dust = filt(noise(dur, r, 'pink'), 'bp', points([0, 2200], [dur, 500]), 0.5);
  return mix(out, unit(gain(dust, points([0, 0], [0.1, 0.5], [dur * 0.45, 1], [dur, 0]))), 0, 0.4);
}

const wide = (b: Buf, tail: number, wet: number, t60: number): Pcm => {
  const dur = b.length / 44100 + tail;
  const [l, r] = reverb(b, dur, { t60, size: 2, damp: 2600, pre: 0.03 });
  for (let i = 0; i < l.length; i++) {
    const dry = b[i] ?? 0;
    l[i] = dry + l[i]! * wet;
    r[i] = dry + r[i]! * wet;
  }
  return [l, r];
};

const wallDown = (r: Rng): Pcm => {
  const out = silence(1.9);
  mix(out, boom(r, { size: 1.2, debris: pebble, tail: 0.3 }), 0, 0.75);
  mix(out, collapse(r, 1.8, 4, false), 0.05, 1);
  return wide(drive(out, 1.5), 0.6, 0.35, 1.3);
};

/** Une base qui tombe : le plus gros son du jeu, en trois actes sur quatre secondes. */
const baseDown = (r: Rng): Pcm => {
  const out = silence(4.4);
  mix(out, boom(r, { size: 2.4, debris: scrap, fire: 0.4 }), 0, 0.85);
  mix(out, boom(r, { size: 1.5, debris: splinter }), 0.34, 0.6);
  mix(out, boom(r, { size: 1.7, debris: pebble }), 0.62, 0.65);
  mix(out, collapse(r, 3.4, 8, true), 0.5, 1);
  mix(out, boom(r, { size: 3, debris: rubbleMix, fire: 0.3 }), 1.55, 1);
  mix(out, perc(osc(2.4, drop(72, 27, 0.9)), 0.004, 2.2), 1.55, 0.9);
  mix(out, toll3(r), 1.6, 0.18);
  return wide(drive(out, 1.7), 1.2, 0.4, 2.4);
};
const rubbleMix = (r: Rng): Buf => rubble(r, r() < 0.4);
const toll3 = (r: Rng): Buf => mix(clang(r, 118, 1.8), clang(r, 176, 1.2), 0.02, 0.6);

export type MomentId =
  | 'boom.small' | 'boom.medium' | 'boom.large' | 'slam.small' | 'slam.large'
  | 'burst.shock' | 'burst.plasma' | 'burst.acid' | 'burst.fire' | 'burst.spirit'
  | 'crit' | 'ricochet' | 'parry' | 'dodge' | 'shield.break'
  | 'death.flesh' | 'death.bone' | 'death.machine' | 'death.big.flesh' | 'death.big.bone' | 'death.big.machine' | 'death.fade' | 'splat'
  | 'wall.down' | 'base.down';

export const MOMENTS: Record<MomentId, Recipe> = {
  'boom.small': recipe(4, (r) => boom(r, { size: 0.55, debris: pebble }), -13),
  'boom.medium': recipe(3, (r) => boom(r, { size: 1.2, debris: pebble, fire: 0.3 }), -12),
  'boom.large': recipe(3, (r) => boom(r, { size: 2, debris: splinter, fire: 0.5 }), -11),
  'slam.small': recipe(4, (r) => slam(r, 0.5), -13),
  'slam.large': recipe(3, (r) => slam(r, 1.8), -12),
  'burst.shock': recipe(3, shockBurst, -13),
  'burst.plasma': recipe(3, plasmaBurst, -13),
  'burst.acid': recipe(3, splashBurst),
  'burst.fire': recipe(3, fireBurst),
  'burst.spirit': recipe(3, spiritBurst),
  crit: recipe(5, crit, -12),
  ricochet: recipe(6, ricochet, -13),
  parry: recipe(5, parry, -14),
  dodge: recipe(4, dodge, -16),
  'shield.break': recipe(2, shieldBreak, -13),
  'death.flesh': recipe(4, deathFlesh),
  'death.bone': recipe(4, deathBone),
  'death.machine': recipe(4, deathMachine),
  'death.big.flesh': recipe(2, deathBig('flesh'), -12),
  'death.big.bone': recipe(2, deathBig('bone'), -12),
  'death.big.machine': recipe(2, deathBig('machine'), -12),
  'death.fade': recipe(2, fade, -17),
  splat: recipe(4, splat),
  'wall.down': recipe(1, wallDown, -11),
  'base.down': recipe(1, baseDown, -9),
};
