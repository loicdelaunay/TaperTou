import { type Buf, type Curve, type Rng, bell, between, drop, gain, mix, pickOf, points, scatter, silence, stack, vary } from '../dsp/core';
import { type Mode, crackle, fm, jitter, modes, noise, osc } from '../dsp/sources';
import { drive, filt, perc, space, tremolo, unit } from '../dsp/shaping';

/**
 * Briques communes aux bruitages. Un bon impact a trois temps : l'attaque (quelques ms, ce qui claque),
 * le corps (jusqu'à 120 ms, ce qui pèse) et la queue (ce qui raconte la matière).
 * Toutes les briques sortent avec une crête à 1 : dans les recettes, un gain est donc un vrai dosage.
 */

/** Le poids d'un coup : sinus dont la hauteur s'effondre. `bite` ajoute des harmoniques. */
export function thump(f0: number, f1: number, dur: number, bite = 0.6): Buf {
  const b = perc(osc(dur, drop(f0, f1, dur * 0.4), 'sine', 0.08), 0.0012, dur);
  return unit(bite > 0 ? drive(b, 1 + bite * 3) : b);
}

/** Bruit filtré très court : gifle, claquement, déchirure. */
export function slap(r: Rng, freq: Curve, q: number, t60: number, attack = 0.0006): Buf {
  return unit(perc(filt(noise(t60 * 1.1, r), 'bp', freq, q), attack, t60));
}

/** Attaque sèche, tout en aigus. */
export const tick = (r: Rng, above: number, t60: number): Buf => unit(perc(filt(noise(t60 * 1.2, r), 'hp', above, 0.7), 0.0002, t60));

export interface Whoosh {
  dur: number;
  /** Instant du passage au plus près, en s. */
  peak: number;
  /** Fréquences au départ, au passage et à la fin. */
  f: readonly [number, number, number];
  q?: number;
  /** Part d'air (aigus) et de ton (sifflement façon dessin animé). */
  air?: number;
  tone?: number;
  sharp?: number;
}

/** Une masse qui fend l'air. */
export function whoosh(r: Rng, o: Whoosh): Buf {
  const f = points([0, o.f[0]], [o.peak, o.f[1]], [o.dur, o.f[2]]);
  const out = unit(filt(noise(o.dur, r, 'pink'), 'bp', f, o.q ?? 1.4));
  if (o.air) mix(out, filt(noise(o.dur, r), 'hp', (t) => 1500 + f(t) * 2.2, 0.7), 0, o.air);
  if (o.tone) mix(out, osc(o.dur, (t) => f(t) * 0.9, 'tri'), 0, o.tone);
  return unit(gain(out, bell(o.dur, o.peak, o.sharp ?? 2)));
}

/* ── Matières qui résonnent. Rapports de modes : barre libre, plaque, bois, cloche. ── */

const PLATE: readonly Mode[] = [
  [1, 0.7, 1], [1.483, 0.9, 0.9], [2.09, 1, 0.8], [2.72, 0.85, 0.7], [3.41, 0.8, 0.6], [4.19, 0.7, 0.5],
  [5.37, 0.62, 0.42], [6.63, 0.5, 0.36], [8.11, 0.42, 0.28], [10.2, 0.32, 0.2], [12.9, 0.22, 0.15],
];
const BAR: readonly Mode[] = [[1, 1, 1], [2.756, 0.7, 0.7], [5.404, 0.5, 0.45], [8.933, 0.32, 0.3], [13.34, 0.2, 0.2]];
const WOOD: readonly Mode[] = [[1, 1, 1], [2.57, 0.55, 0.55], [4.35, 0.36, 0.4], [6.1, 0.2, 0.3], [8.4, 0.12, 0.2]];
const BELL: readonly Mode[] = [
  [0.5, 0.5, 1], [1, 1, 0.8], [1.183, 0.6, 0.7], [1.506, 0.45, 0.6], [2, 0.8, 0.5], [2.514, 0.35, 0.4], [2.662, 0.3, 0.38],
  [3.011, 0.35, 0.33], [4.166, 0.25, 0.25], [5.43, 0.16, 0.2],
];

const strike = (r: Rng, set: readonly Mode[], f: number, ring: number, spread: number, attack?: number): Buf =>
  unit(modes(ring * 1.1, jitter(r, set.map(([m, a, d]) => [m * f, a, d * ring] as const), 1, spread), attack));

/** Tôle, armure, enclume. Chaque mode est doublé et désaccordé : le métal frise. */
export function clang(r: Rng, f: number, ring: number, spread = 0.035): Buf {
  const a = strike(r, PLATE, f, ring, spread);
  return unit(mix(a, strike(r, PLATE, f * between(r, 1.004, 1.011), ring * 0.9, spread * 0.2), 0, 0.7));
}
/** Lame, tube, triangle : aigu et pur. */
export const ting = (r: Rng, f: number, ring: number, spread = 0.012): Buf =>
  unit(mix(strike(r, BAR, f, ring, spread), strike(r, BAR, f * 1.006, ring * 0.85, spread * 0.3), 0, 0.55));
export const knock = (r: Rng, f: number, ring: number): Buf => strike(r, WOOD, f, ring, 0.05, 0.0008);
export const toll = (r: Rng, f: number, ring: number): Buf => strike(r, BELL, f, ring, 0.002, 0.001);

/* ── Débris ── */

export const pebble = (r: Rng, f = 1500): Buf => {
  const p = f * between(r, 0.6, 1.6);
  const t = between(r, 0.012, 0.035);
  return unit(mix(modes(t * 1.3, [[p, 1, t], [p * 2.3, 0.5, t * 0.6], [p * 3.9, 0.25, t * 0.4]]), tick(r, 2500, 0.006), 0, 0.5));
};
export const splinter = (r: Rng): Buf => mix(knock(r, between(r, 500, 1500), between(r, 0.02, 0.05)), tick(r, 2200, 0.008), 0, 0.7);
export const scrap = (r: Rng, f = 2400): Buf => {
  const p = f * between(r, 0.55, 1.7);
  const t = between(r, 0.04, 0.16);
  return unit(modes(t, [[p, 1, t], [p * 1.47, 0.8, t * 0.8], [p * 2.31, 0.6, t * 0.6], [p * 3.6, 0.4, t * 0.4]]));
};
/** Osselet : creux, sec, un peu accordé. Le squelette est un xylophone qui s'ignore. */
export const bonelet = (r: Rng, f = 950): Buf => {
  const p = f * pickOf(r, [0.67, 0.75, 0.89, 1, 1.19, 1.34, 1.5]) * vary(r, 0.02);
  const t = between(r, 0.05, 0.09);
  return unit(mix(modes(t, [[p, 1, t], [p * 2.76, 0.45, t * 0.5], [p * 5.4, 0.2, t * 0.3]]), tick(r, 3000, 0.004), 0, 0.35));
};
/** Maillon de cotte, menue ferraille. */
export const link = (r: Rng): Buf => {
  const p = between(r, 2600, 7200);
  const t = between(r, 0.02, 0.075);
  return unit(modes(t, [[p, 1, t], [p * 1.34, 0.7, t * 0.8], [p * 1.92, 0.4, t * 0.6]]));
};
/** Bulle : un sinus bref qui monte. */
export const bubble = (r: Rng, f = 420): Buf => {
  const p = f * between(r, 0.6, 1.8);
  const t = between(r, 0.03, 0.09);
  return perc(osc(t, (x) => p * (1 + 1.1 * (x / t) ** 2)), 0.004, t);
};

/** Pluie de débris dans un tampon neuf. */
export const rain = (r: Rng, dur: number, count: number, make: (u: number) => Buf, bias = 1.6): Buf =>
  scatter(silence(dur), r, count, 0, dur * 0.8, make, (u) => (1 - u) ** 1.3, bias);

/* ── Feu, poudre, électricité ── */

export interface Boom {
  /** 0 = pétard, 1 = grenade, 2 = obus, 3 = fin du monde. */
  size: number;
  debris?: (r: Rng) => Buf;
  /** Part de crépitement de feu. */
  fire?: number;
  tail?: number;
}

/** Explosion : claquement, boule de feu saturée qui s'assombrit, grave qui tombe, débris, écho lointain. */
export function boom(r: Rng, o: Boom): Buf {
  const s = o.size;
  const body = 0.26 + 0.24 * s;
  const dur = body * 2.1 + 0.1;
  const out = silence(dur);
  // Claquement
  mix(out, drive(tick(r, 700, 0.02 + 0.006 * s), 3), 0, 0.9);
  // Boule de feu : bruit écrasé par la saturation, coupure qui s'effondre
  const top = 5200 - 500 * s;
  const fire = unit(filt(noise(dur, r, 'pink'), 'lp', (t) => 130 + top * Math.exp((-t * 7.5) / body), 0.9));
  mix(out, perc(drive(fire, 4 + s, 0.15), 0.002, body * 1.9), 0.002, 0.8);
  // Poids
  mix(out, thump(230 - 25 * s, 58, 0.14 + 0.04 * s, 1), 0, 0.7);
  mix(out, thump(105 - 14 * s, 33 - 2.5 * s, body * 1.7, 0.5), 0.004, 0.85);
  // Grondement qui roule
  if (s >= 1) {
    const roll = filt(noise(dur, r, 'brown'), 'lp', 190, 0.8);
    tremolo(roll, between(r, 9, 15), 0.45, r());
    mix(out, unit(perc(roll, 0.03, dur * 1.05)), 0, 0.3 + 0.08 * s);
  }
  if (o.fire) {
    const c = filt(crackle(dur, r, drop(900, 40, dur * 0.8)), 'bp', 2600, 0.6);
    mix(out, unit(gain(c, (t) => Math.min(1, t * 30))), 0.02, 0.5 * o.fire);
  }
  if (o.debris) mix(out, rain(r, dur * 0.95, Math.round(7 + 7 * s), () => o.debris!(r), 1.2), 0.05 + 0.03 * s, 0.22);
  return space(out, o.tail ?? 0.35 + 0.4 * s, 0.32 + 0.05 * s, { t60: 0.6 + 0.55 * s, size: 1.3 + 0.35 * s, damp: 2600, pre: 0.02 });
}

/** Arc électrique : bourdon haché au hasard, crépitement et sifflement. */
export function arc(r: Rng, dur: number, hum = 110): Buf {
  const buzz = fm(dur, (t) => hum * (1 + 0.5 * Math.sin(t * 90)), 7.03, (t) => 7 + 5 * Math.sin(t * 61));
  const gate = silence(dur);
  let on = 0;
  for (let i = 0; i < gate.length; i++) {
    if (i % 90 === 0) on = r() < 0.62 ? between(r, 0.4, 1) : 0.04;
    gate[i] = (gate[i - 1] ?? 0) * 0.93 + on * 0.07;
  }
  const spit = filt(crackle(dur, r, 2600), 'hp', 2400, 0.8);
  const out = stack(dur, [unit(filt(buzz, 'hp', 420)), 0, 0.6], [unit(spit), 0, 0.8], [unit(filt(noise(dur, r), 'bp', 5200, 0.8)), 0, 0.3]);
  for (let i = 0; i < out.length; i++) out[i]! *= gate[i]!;
  return unit(out);
}

/** Pluie de clochettes montantes : soin, magie, récompense. */
export function sparkle(r: Rng, notes: readonly number[], gap: number, ring: number): Buf {
  const out = silence(notes.length * gap + ring);
  notes.forEach((f, i) => {
    const t = ring * between(r, 0.8, 1.1);
    mix(out, modes(t, [[f, 1, t], [f * 2.001, 0.35, t * 0.7], [f * 3.01, 0.18, t * 0.45], [f * 5.2, 0.08, t * 0.2]], 0.002), i * gap, between(r, 0.7, 1));
  });
  return unit(out);
}
