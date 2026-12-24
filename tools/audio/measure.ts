import { writeFileSync } from 'node:fs';
import { type Buf, type Pcm, SR } from '../../src/audio/dsp/core';
import { filt, loudness, peakOf } from '../../src/audio/dsp/shaping';

/** Mesures objectives d'un son, faute d'oreilles dans un terminal. */
export interface Measures {
  dur: number;
  peak: number;
  rms: number;
  /** Force ressentie, en dB (même pondération que la finition). */
  loud: number;
  /** Ce qu'il en reste sur de petites enceintes (sans rien sous 200 Hz), en dB par rapport à `loud`. */
  small: number;
  dc: number;
  /** Saut au premier et au dernier échantillon : doit être nul, sinon ça claque. */
  edge: number;
  /** Centre de gravité du spectre après pondération A (l'oreille entend mal les graves) : la « brillance », en Hz. */
  bright: number;
  /** Parts d'énergie brutes, sous 150 Hz et au-dessus de 4 kHz. */
  low: number;
  high: number;
  /** Temps jusqu'à la crête et temps de retombée sous -30 dB, en ms. */
  attack: number;
  decay: number;
  /** Échantillons à 0,999 ou plus. */
  clipped: number;
  bad: boolean;
}

/** Pondération A, en puissance. */
function aWeight(f: number): number {
  const q = f * f;
  const a = (12194 ** 2 * q * q) / ((q + 20.6 ** 2) * Math.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2));
  return (a * 1.2589) ** 2;
}

/** FFT de base 2, en place. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  const cos = Float64Array.from({ length: n / 2 }, (_, k) => Math.cos((-2 * Math.PI * k) / n));
  const sin = Float64Array.from({ length: n / 2 }, (_, k) => Math.sin((-2 * Math.PI * k) / n));
  for (let size = 2; size <= n; size <<= 1) {
    const stride = n / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < size / 2; k++) {
        const c = cos[k * stride]!;
        const s = sin[k * stride]!;
        const a = i + k;
        const b = a + size / 2;
        const xr = re[b]! * c - im[b]! * s;
        const xi = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - xr;
        im[b] = im[a]! - xi;
        re[a]! += xr;
        im[a]! += xi;
      }
    }
  }
}

/** Puissance moyenne par bande de fréquence (fenêtres de Hann, recouvrement de moitié). */
function spectrum(b: Buf, size = 2048): Float64Array {
  const out = new Float64Array(size / 2);
  const hop = size / 2;
  for (let at = 0; at === 0 || at + hop < b.length; at += hop) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < size; i++) re[i] = (b[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    fft(re, im);
    for (let k = 0; k < size / 2; k++) out[k]! += re[k]! ** 2 + im[k]! ** 2;
  }
  return out;
}

export const mono = (p: Pcm): Buf => {
  if (!Array.isArray(p)) return p;
  const out = new Float32Array(p[0].length);
  for (let i = 0; i < out.length; i++) out[i] = (p[0][i]! + p[1][i]!) / 2;
  return out;
};

export function measure(p: Pcm): Measures {
  const b = mono(p);
  let sq = 0;
  let sum = 0;
  let bad = false;
  for (let i = 0; i < b.length; i++) {
    if (!Number.isFinite(b[i]!)) bad = true;
    sq += b[i]! * b[i]!;
    sum += b[i]!;
  }
  const chans = Array.isArray(p) ? p : [p];
  const peak = Math.max(...chans.map(peakOf));
  let at = 0;
  let clipped = 0;
  for (let i = 0; i < b.length; i++) if (Math.abs(b[i]!) > Math.abs(b[at]!)) at = i;
  for (const c of chans) for (let i = 0; i < c.length; i++) if (Math.abs(c[i]!) >= 0.999) clipped++;
  let last = b.length - 1;
  while (last > at && Math.abs(b[last]!) < Math.abs(b[at]!) * 0.0316) last--;
  const sp = spectrum(b);
  const hz = SR / 2 / sp.length;
  let e = 0;
  let we = 0;
  let fe = 0;
  let lo = 0;
  let hi = 0;
  sp.forEach((v, k) => {
    const f = (k + 0.5) * hz;
    const w = v * aWeight(f);
    e += v;
    we += w;
    fe += w * f;
    if (f < 150) lo += v;
    if (f > 4000) hi += v;
  });
  return {
    dur: b.length / SR, peak, rms: Math.sqrt(sq / b.length), loud: 20 * Math.log10(loudness(b)),
    small: 20 * Math.log10(loudness(filt(b.slice(), 'hp', 200, 0.7)) / loudness(b)), dc: sum / b.length,
    edge: Math.max(...chans.flatMap((c) => [Math.abs(c[0]!), Math.abs(c[c.length - 1]!)])),
    bright: fe / we, low: lo / e, high: hi / e, attack: (at / SR) * 1000, decay: ((last - at) / SR) * 1000, clipped, bad,
  };
}

/** Fichier WAV 16 bits. */
export function writeWav(path: string, p: Pcm): void {
  const ch = Array.isArray(p) ? p : [p];
  const n = ch[0]!.length;
  const data = Buffer.alloc(44 + n * ch.length * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + n * ch.length * 2, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(ch.length, 22);
  data.writeUInt32LE(SR, 24);
  data.writeUInt32LE(SR * ch.length * 2, 28);
  data.writeUInt16LE(ch.length * 2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(n * ch.length * 2, 40);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (const c of ch) {
      data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, c[i]!)) * 32767), o);
      o += 2;
    }
  }
  writeFileSync(path, data);
}

/** Hauteur mesurée près de `want` Hz, par autocorrélation affinée sur plusieurs périodes. Rend l'écart en cents. */
export function detune(b: Buf, want: number, from = 0.12): number {
  const period = SR / want;
  const cycles = Math.max(1, Math.min(8, Math.floor((0.09 * SR) / period)));
  const start = Math.round(from * SR);
  const win = Math.min(Math.round(0.16 * SR), b.length - start - Math.ceil(period * cycles * 1.06) - 4);
  const at = (lag: number): number => {
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < win; i++) {
      const x = b[start + i]!;
      const y = b[start + i + lag]!;
      xy += x * y;
      xx += x * x;
      yy += y * y;
    }
    return xy / Math.sqrt(xx * yy + 1e-12);
  };
  let best = -2;
  let lag = 0;
  for (let k = Math.floor(period * cycles * 0.95); k <= Math.ceil(period * cycles * 1.05); k++) {
    const v = at(k);
    if (v > best) {
      best = v;
      lag = k;
    }
  }
  const l = at(lag - 1);
  const r = at(lag + 1);
  const exact = lag + (0.5 * (l - r)) / (l - 2 * best + r || 1);
  return 1200 * Math.log2((period * cycles) / exact);
}
