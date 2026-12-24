import { type Buf, type Curve, type Rng, SR, clamp, gain, lerp, mix, silence, trace } from './core';
import { type Shape, noise, osc } from './sources';
import { filt, perc } from './shaping';

/**
 * Petite voix de synthèse par formants : une source (cordes vocales) passe dans un conduit vocal,
 * c'est-à-dire quatre résonances qui bougent d'une voyelle à l'autre. Assez pour des cris de BD.
 */

export type Vowel = 'a' | 'é' | 'è' | 'i' | 'o' | 'ô' | 'ou' | 'u' | 'eu';

/** Fréquences des quatre formants, puis leurs niveaux. */
const TRACT: Record<Vowel, readonly [number, number, number, number, number, number, number, number]> = {
  a: [760, 1350, 2550, 3600, 1, 0.75, 0.42, 0.26],
  é: [400, 2200, 2850, 3700, 1, 0.55, 0.42, 0.26],
  è: [590, 1850, 2600, 3650, 1, 0.65, 0.42, 0.26],
  i: [290, 2350, 3150, 3800, 1, 0.45, 0.42, 0.24],
  o: [560, 950, 2500, 3400, 1, 0.75, 0.24, 0.14],
  ô: [390, 780, 2500, 3300, 1, 0.7, 0.18, 0.1],
  ou: [310, 760, 2300, 3200, 1, 0.55, 0.14, 0.08],
  u: [290, 1850, 2250, 3300, 1, 0.42, 0.3, 0.14],
  eu: [430, 1500, 2400, 3400, 1, 0.55, 0.3, 0.17],
};

export interface Shout {
  dur: number;
  /** Trajet de la bouche : [instant 0..1, voyelle]. */
  path: readonly (readonly [number, Vowel])[];
  pitch: Curve;
  /** 1 = adulte, 1.25 = petit et comique, 0.7 = géant. */
  size?: number;
  /** Souffle mêlé à la voix, 0..1. 1 = chuchotement. */
  breath?: number;
  /** Raclement de gorge, 0..1. */
  rasp?: number;
  /** Tremblement de la hauteur : 1 = cri, 0.1 = chant juste. */
  shaky?: number;
  /** Consonne d'attaque. */
  onset?: 'h' | 'p' | 't' | 'k' | 's' | 'g';
  source?: Shape;
  attack?: number;
  release?: number;
}

const TRACK = 96;

const ONSET: Record<NonNullable<Shout['onset']>, { t: number; f: number; q: number; g: number; voice: number }> = {
  h: { t: 0.09, f: 1500, q: 0.6, g: 0.5, voice: 0.035 },
  p: { t: 0.02, f: 700, q: 0.7, g: 1.5, voice: 0.02 },
  t: { t: 0.03, f: 4200, q: 0.9, g: 1.3, voice: 0.025 },
  k: { t: 0.035, f: 2000, q: 1.4, g: 1.5, voice: 0.03 },
  g: { t: 0.03, f: 1300, q: 1.2, g: 1.1, voice: 0.012 },
  s: { t: 0.11, f: 6200, q: 1.1, g: 0.8, voice: 0.085 },
};

export function shout(r: Rng, o: Shout): Buf {
  const size = o.size ?? 1;
  const breath = o.breath ?? 0.12;
  const rasp = o.rasp ?? 0;
  const shake = 0.012 * (o.shaky ?? 1) * (1 + rasp * 3);
  const on = o.onset ? ONSET[o.onset] : null;
  const from = on ? on.voice : 0;
  const pitch = typeof o.pitch === 'number' ? (): number => o.pitch as number : o.pitch;

  // Source : dent de scie à la hauteur tremblée, plus du souffle
  let drift = 0;
  const f0 = (t: number): number => {
    drift = drift * 0.96 + (r() * 2 - 1) * shake;
    return pitch(t) * (1 + drift);
  };
  const src = osc(o.dur, f0, o.source ?? 'saw');
  if (rasp > 0) {
    // Une impulsion sur deux plus faible : la voix « gratte »
    let p = 0;
    const f = trace(pitch, src.length);
    for (let i = 0; i < src.length; i++) {
      src[i]! *= 1 - rasp * 0.75 * (p < 0.5 ? 1 : 0);
      p += (f[i]! * 0.5) / SR;
      if (p >= 1) p -= 1;
    }
  }
  filt(src, 'lp', 3200 * size, 0.6);
  const air = filt(noise(o.dur, r), 'hp', 900, 0.6);
  for (let i = 0; i < src.length; i++) src[i] = src[i]! * (1 - breath) + air[i]! * breath * 1.3;
  const attack = o.attack ?? 0.012;
  const release = o.release ?? 0.09;
  gain(src, (t) => {
    const x = clamp((t - from) / attack, 0, 1) * clamp((o.dur - t) / release, 0, 1);
    return x * x * (3 - 2 * x);
  });
  if (on) mix(src, perc(filt(noise(on.t * 1.6, r), 'bp', on.f * size, on.q), 0.003, on.t * 1.5), 0, on.g);

  // Conduit vocal : résonances en parallèle, de signes alternés pour ne pas s'annuler entre elles.
  // La bouche bouge lentement : ses positions sont relevées tous les TRACK échantillons.
  const cells = Math.ceil(src.length / TRACK) + 2;
  const mouth = Array.from({ length: 8 }, () => new Float32Array(cells));
  for (let c = 0; c < cells; c++) {
    const u = Math.min(1, (c * TRACK) / src.length);
    let i = 1;
    while (i < o.path.length - 1 && u > o.path[i]![0]) i++;
    const a = o.path[i - 1]!;
    const b = o.path[i] ?? a;
    const x = clamp((u - a[0]) / Math.max(0.001, b[0] - a[0]), 0, 1);
    for (let k = 0; k < 8; k++) mouth[k]![c] = lerp(TRACT[a[1]][k]!, TRACT[b[1]][k]!, x * x * (3 - 2 * x));
  }
  const out = silence(o.dur);
  const width = [90, 110, 160, 240];
  for (let k = 0; k < 4; k++) {
    const f = mouth[k]!;
    const lvl = mouth[k + 4]!;
    const band = filt(src.slice(), 'bp', (t) => f[Math.floor((t * SR) / TRACK)]! * size, f[cells >> 1]! / width[k]!);
    const sign = k & 1 ? -1 : 1;
    for (let i = 0; i < out.length; i++) {
      const c = Math.floor(i / TRACK);
      out[i]! += band[i]! * sign * (lvl[c]! + ((lvl[c + 1]! - lvl[c]!) * (i % TRACK)) / TRACK);
    }
  }
  // Un reste de source nue : la présence, sans laquelle la voix sort d'un carton
  return mix(out, filt(src, 'hp', 3800, 0.6), 0, 0.1);
}
