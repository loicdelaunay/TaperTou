import { type Buf, type Rng, between, drop, mix, pickOf, points, scatter, stack } from '../dsp/core';
import { crackle, fm, noise, osc } from '../dsp/sources';
import { drive, filt, perc, tremolo, unit } from '../dsp/shaping';
import { bonelet, bubble, clang, knock, link, pebble, rain, scrap, slap, splinter, thump, tick, ting } from './bricks';
import { type Recipe, recipe } from './types';

/**
 * Ce que répond la cible quand on tape dessus. Joué en même temps que l'impact de l'arme (hits.ts) :
 * 36 armes x 9 matières, sans avoir à rendre toutes les combinaisons.
 */
export type Material = 'flesh' | 'bone' | 'tin' | 'leather' | 'mail' | 'plate' | 'shield' | 'wood' | 'stone';

/** Chair : une bonne gifle mouillée, le « paf » de la BD. */
function flesh(r: Rng): Buf {
  const f = between(r, 0.86, 1.16);
  const wet = filt(noise(0.15, r), 'bp', points([0, 1400 * f], [0.02, 620 * f], [0.055, 1050 * f], [0.15, 380 * f]), 1.8);
  tremolo(perc(wet, 0.0015, 0.16), between(r, 45, 70), 0.5, r());
  const out = stack(0.2,
    [thump(260 * f, 105, 0.11, 0.8), 0, 0.42],
    [slap(r, drop(2300 * f, 800, 0.03), 0.6, 0.075), 0, 1],
    [unit(wet), 0.004, 0.8],
    [tick(r, 2600, 0.01), 0, 0.45],
    [bubble(r, 380), 0.03, 0.12]);
  return drive(out, 1.6, 0.1);
}

/** Os : creux et sec, deux ou trois lames de xylophone en désordre. */
function bone(r: Rng): Buf {
  const f = between(r, 820, 1080);
  const out = stack(0.22, [bonelet(r, f), 0, 0.9], [thump(300, 150, 0.06, 0.3), 0, 0.3], [slap(r, 3000, 0.7, 0.025), 0, 0.65]);
  const more = 1 + Math.floor(r() * 3);
  for (let i = 0; i < more; i++) mix(out, bonelet(r, f * 1.2), between(r, 0.022, 0.12), between(r, 0.25, 0.5));
  return out;
}

/** Tôle fine : boîte de conserve. */
function tin(r: Rng): Buf {
  const f = between(r, 640, 880);
  const body = clang(r, f, between(r, 0.16, 0.24), 0.09);
  const buzz = tremolo(perc(filt(noise(0.1, r), 'bp', f * 4.5, 1.3), 0.002, 0.1), 85, 0.7);
  return drive(stack(0.26, [body, 0, 0.9], [unit(buzz), 0.004, 0.55], [thump(300, 160, 0.06, 0.4), 0, 0.25], [tick(r, 4000, 0.016), 0, 0.75]), 1.6);
}

/** Cuir : claque sourde et courte, sans résonance. */
function leather(r: Rng): Buf {
  const f = between(r, 0.86, 1.14);
  return drive(stack(0.17,
    [thump(210 * f, 95, 0.1, 0.6), 0, 0.42],
    [slap(r, drop(1300 * f, 520, 0.05), 0.75, 0.085), 0, 1],
    [slap(r, 2900 * f, 1, 0.02), 0, 0.42]), 1.5);
}

/** Mailles : le coup est amorti, puis les anneaux tintent en désordre. */
function mail(r: Rng): Buf {
  const out = stack(0.3,
    [thump(220, 110, 0.09, 0.5), 0, 0.32],
    [slap(r, 2300, 0.8, 0.045), 0, 0.75],
    [slap(r, 6200, 0.8, 0.12, 0.002), 0.004, 0.4]);
  return scatter(out, r, 18, 0, 0.15, () => link(r), (u) => 0.36 * (1 - 0.6 * u), 1.5);
}

/** Plaque : CLANG. Le métal qui sonne, avec l'attaque d'une enclume. */
function plate(r: Rng): Buf {
  const f = between(r, 560, 800);
  const ring = between(r, 0.5, 0.75);
  const out = stack(0.8,
    [clang(r, f, ring), 0, 0.9],
    [ting(r, f * between(r, 4.7, 5.6), ring * 0.6), 0.0005, 0.42],
    [tick(r, 3800, 0.018), 0, 0.95],
    [slap(r, 3600, 0.9, 0.035), 0, 0.55],
    [thump(240, 110, 0.08, 0.5), 0, 0.32]);
  return drive(out, 1.8, 0.08);
}

/** Bouclier d'énergie : une bulle de verre tendue qui encaisse. */
function shield(r: Rng): Buf {
  const f = between(r, 660, 800);
  const dome = perc(fm(0.42, drop(f * 1.8, f, 0.12), 1.414, drop(6, 0.5, 0.25)), 0.0015, 0.4);
  const veil = perc(tremolo(osc(0.42, drop(f * 3.6, f * 2.52, 0.09), 'tri'), 38, 0.6), 0.002, 0.36);
  return stack(0.46, [dome, 0, 0.7], [veil, 0, 0.45], [slap(r, drop(7800, 3200, 0.12), 1.2, 0.18, 0.001), 0, 0.8], [thump(190, 90, 0.1, 0.3), 0, 0.32]);
}

/** Palissade : bois fendu, échardes. */
function wood(r: Rng): Buf {
  const f = between(r, 240, 340);
  const out = stack(0.34,
    [knock(r, f, 0.14), 0, 0.85],
    [knock(r, f * 2.3, 0.08), 0.002, 0.65],
    [thump(170, 80, 0.11, 0.5), 0, 0.3],
    [slap(r, 2100, 0.7, 0.04), 0, 0.9]);
  return drive(mix(out, rain(r, 0.27, 9, () => splinter(r)), 0.015, 0.5), 1.5);
}

/** Muraille : choc mat, gravats qui dégringolent. */
function stone(r: Rng): Buf {
  const grit = perc(filt(crackle(0.22, r, drop(5200, 700, 0.14)), 'bp', 2300, 0.7), 0.001, 0.24);
  const out = stack(0.42,
    [thump(160, 62, 0.15, 0.8), 0, 0.42],
    [slap(r, drop(2600, 650, 0.06), 0.6, 0.11), 0, 1],
    [unit(grit), 0.004, 0.8]);
  return drive(mix(out, rain(r, 0.36, 11, () => pebble(r, 1350)), 0.03, 0.45), 1.6);
}

/** Craquement en plus quand la cible est abîmée : utilisé par les effondrements. */
export const rubble = (r: Rng, metal: boolean): Buf => (metal ? scrap(r, 1500) : pickOf(r, [pebble, splinter])(r, 900));

export const MATERIALS: Record<Material, Recipe> = {
  flesh: recipe(5, flesh),
  bone: recipe(5, bone),
  tin: recipe(4, tin),
  leather: recipe(5, leather),
  mail: recipe(5, mail),
  plate: recipe(6, plate, -14.5),
  shield: recipe(4, shield),
  wood: recipe(4, wood),
  stone: recipe(5, stone),
};
