import { type Buf, type Curve, type Rng, SR, clamp, len, trace } from './core';

/** Sources sonores : oscillateurs, bruits, FM, résonances et cordes pincées. */

export type Shape = 'sine' | 'tri' | 'saw' | 'square';

/** Sinus rapide, phase en tours. Erreur sous 0,1 %, inaudible, et bien moins cher que Math.sin. */
function fsin(p: number): number {
  const x = p - Math.floor(p + 0.5);
  const y = x * (8 - 16 * Math.abs(x));
  return y * (0.775 + 0.225 * Math.abs(y));
}

/** Correction polyBLEP : arrondit les sauts des formes anguleuses pour éviter le repliement. */
function blep(p: number, d: number): number {
  if (p < d) {
    const t = p / d;
    return t + t - t * t - 1;
  }
  if (p > 1 - d) {
    const t = (p - 1) / d;
    return t * t + t + t + 1;
  }
  return 0;
}

/** Oscillateur. `width` = rapport cyclique du carré, recentré pour ne laisser aucune composante continue. */
export function osc(dur: number, freq: Curve, shape: Shape = 'sine', phase = 0, width = 0.5): Buf {
  const n = len(dur);
  const out = trace(freq, n);
  const k = 1 / SR;
  let p = phase - Math.floor(phase);
  // Une boucle par forme : c'est l'endroit où le programme passe le plus de temps.
  if (shape === 'sine') {
    for (let i = 0; i < n; i++) {
      const d = out[i]! * k;
      out[i] = fsin(p);
      p += d;
      if (p >= 1) p -= 1;
    }
  } else if (shape === 'saw') {
    for (let i = 0; i < n; i++) {
      const d = Math.min(0.49, out[i]! * k);
      out[i] = 2 * p - 1 - blep(p, d);
      p += d;
      if (p >= 1) p -= 1;
    }
  } else if (shape === 'square') {
    const offset = 2 * width - 1;
    for (let i = 0; i < n; i++) {
      const d = Math.min(0.49, out[i]! * k);
      const q = p < width ? p + 1 - width : p - width;
      out[i] = (p < width ? 1 : -1) - offset + blep(p, d) - blep(q, d);
      p += d;
      if (p >= 1) p -= 1;
    }
  } else {
    for (let i = 0; i < n; i++) {
      const d = out[i]! * k;
      out[i] = 1 - 4 * Math.abs(p - 0.5);
      p += d;
      if (p >= 1) p -= 1;
    }
  }
  return out;
}

/** FM à deux opérateurs : porteuse, rapport du modulateur, indice. Timbres métalliques et électriques. */
export function fm(dur: number, freq: Curve, ratio: number, index: Curve, feedback = 0): Buf {
  const n = len(dur);
  const out = trace(freq, n);
  const ix = trace(index, n);
  let p = 0;
  let m = 0;
  let last = 0;
  for (let i = 0; i < n; i++) {
    const d = out[i]! / SR;
    const mod = fsin(m + feedback * last);
    last = mod;
    out[i] = fsin(p + (ix[i]! * mod) / 6.283);
    p += d;
    m += d * ratio;
    if (p >= 1) p -= 1;
    if (m >= 1) m -= Math.floor(m);
  }
  return out;
}

export type NoiseColor = 'white' | 'pink' | 'brown';

export function noise(dur: number, r: Rng, color: NoiseColor = 'white'): Buf {
  const out = new Float32Array(len(dur));
  let s = (Math.floor(r() * 0xffffffff) | 1) >>> 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < out.length; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const w = (s | 0) / 2147483648;
    if (color === 'white') out[i] = w;
    else if (color === 'pink') {
      // Filtre de Paul Kellet, version courte
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      out[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
    } else {
      b0 = (b0 + 0.02 * w) / 1.02;
      out[i] = b0 * 3.5;
    }
  }
  return out;
}

/** Craquements : impulsions au hasard, `rate` par seconde. Feu, électricité, gravier. */
export function crackle(dur: number, r: Rng, rate: Curve): Buf {
  const n = len(dur);
  const out = trace(rate, n);
  for (let i = 0; i < n; i++) out[i] = r() < out[i]! / SR ? (r() * 2 - 1) * (0.3 + 0.7 * r()) : 0;
  return out;
}

/** Mode de résonance : [fréquence, amplitude, durée jusqu'à -60 dB]. */
export type Mode = readonly [number, number, number];

/** Objet frappé (métal, bois, os, verre) : somme de sinus amortis, calculés par récurrence. */
export function modes(dur: number, list: readonly Mode[], attack = 0.0004): Buf {
  const out = new Float32Array(len(dur));
  for (const [f, a, t60] of list) {
    if (f >= SR * 0.46 || f <= 0) continue;
    const w = (2 * Math.PI * f) / SR;
    const k = Math.exp(-6.9078 / (t60 * SR));
    const c = 2 * k * Math.cos(w);
    const kk = k * k;
    let y1 = 0;
    let y2 = -Math.sin(w) / k;
    // Inutile de calculer au-delà de -72 dB
    const n = Math.min(out.length, Math.ceil(t60 * SR * 1.2));
    for (let i = 0; i < n; i++) {
      out[i]! += a * y1;
      const y = c * y1 - kk * y2;
      y2 = y1;
      y1 = y;
    }
  }
  const na = Math.min(out.length, Math.round(attack * SR));
  for (let i = 0; i < na; i++) out[i]! *= i / na;
  return out;
}

/** Désaccorde un jeu de modes : deux objets du même matériau ne sonnent jamais pareil. */
export const jitter = (r: Rng, list: readonly Mode[], pitch = 1, spread = 0.03, ring = 1): Mode[] =>
  list.map(([f, a, d]) => [f * pitch * (1 + (r() * 2 - 1) * spread), a * (0.7 + 0.6 * r()), d * ring * (0.8 + 0.4 * r())] as const);

export interface PluckOptions {
  /** Durée jusqu'à -60 dB. */
  t60: number;
  /** 0 = mat, 1 = brillant : perte d'aigus à chaque aller-retour. */
  bright?: number;
  /** Position d'attaque sur la corde, 0..0.5. */
  pick?: number;
  /** 0 = plectre dur, 1 = pulpe du doigt. */
  soft?: number;
}

/** Corde pincée de Karplus-Strong, accordée à la fraction d'échantillon. */
export function pluck(dur: number, freq: number, r: Rng, o: PluckOptions): Buf {
  const n = len(dur);
  const out = new Float32Array(n);
  const s = 0.5 * (1 - clamp(o.bright ?? 0.5, 0, 1)) + 0.02;
  const period = SR / freq;
  const total = period - s;
  const size = Math.max(2, Math.floor(total - 0.3));
  const frac = total - size;
  const ap = (1 - frac) / (1 + frac);
  const loss = Math.exp((-6.9078 * period) / (o.t60 * SR));
  const line = new Float32Array(size);
  // Excitation : bruit adouci puis peigne selon la position du doigt
  const soft = clamp(o.soft ?? 0.3, 0, 0.97);
  let lp = 0;
  for (let i = 0; i < size; i++) {
    lp += (1 - soft) * (r() * 2 - 1 - lp);
    line[i] = lp;
  }
  const comb = Math.max(1, Math.round(size * (o.pick ?? 0.2)));
  const src = line.slice();
  let top = 1e-6;
  for (let i = 0; i < size; i++) {
    line[i] = src[i]! - src[(i - comb + size) % size]!;
    top = Math.max(top, Math.abs(line[i]!));
  }
  let k = 0;
  let z = 0;
  let ax = 0;
  let ay = 0;
  for (let i = 0; i < n; i++) {
    const x = line[k]! / top;
    out[i] = x;
    // Perte d'aigus, puis retard fractionnaire (passe-tout)
    const y = ((1 - s) * x + s * z) * loss;
    z = x;
    const a = ap * y + ax - ap * ay;
    ax = y;
    ay = a;
    line[k] = a * top;
    k = k + 1 === size ? 0 : k + 1;
  }
  return out;
}
