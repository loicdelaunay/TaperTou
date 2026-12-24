import { type Buf, SR, between, db, rngOf } from '../dsp/core';
import { dcBlock, filt, loudness, reverb } from '../dsp/shaping';
import { INSTRUMENTS } from './instruments';
import { BAR, type Part, type Stem, type Theme } from './score';

/**
 * Joue une partition dans un tampon stéréo qui boucle sans couture : ce qui dépasse la fin (résonances,
 * réverbération) est replié au début. Toutes les couches d'un thème ont des mesures de même longueur à
 * l'échantillon près, elles restent donc synchrones pour toujours.
 */

/** Variantes d'une même note brève, pour qu'un roulement ne sonne pas comme une mitraillette. */
const TAKES = 3;
/** Niveau visé par couche, en dB (voir loudness). */
const LEVEL = -21;

export const barLength = (t: Theme): number => Math.round((60 / t.bpm) * 4 * SR);

/** Position en échantillons, balancement compris. */
function place(at: number, eighth: number, swing: number): number {
  const beatPos = at / 2;
  const whole = Math.floor(beatPos);
  const x = beatPos - whole;
  // La croche du milieu glisse vers le dernier tiers du temps ; le reste s'étire autour.
  const mid = 0.5 + swing / 2;
  const y = x < 0.5 ? (x / 0.5) * mid : mid + ((x - 0.5) / 0.5) * (1 - mid);
  return (whole + y) * 2 * eighth;
}

function wrapInto(dst: Buf, src: Buf, at: number, gain: number): void {
  const n = dst.length;
  let k = ((at % n) + n) % n;
  for (let i = 0; i < src.length; ) {
    const run = Math.min(src.length - i, n - k);
    for (let j = 0; j < run; j++) dst[k + j]! += src[i + j]! * gain;
    i += run;
    k = 0;
  }
}

/** Mesures avant qu'une partie recommence. */
export const cycleOf = (p: Part): number => p.cycle ?? Math.max(1, ...p.notes.map((x) => Math.ceil((x.at + 0.001) / BAR)));

/** Rend une couche. C'est un générateur : on peut reprendre la main entre deux notes. */
export function* renderStem(theme: Theme, stem: Stem, seed: string): Generator<void, [Buf, Buf]> {
  const bar = barLength(theme);
  const n = bar * stem.bars;
  const eighth = bar / BAR;
  const l: Buf = new Float32Array(n);
  const r: Buf = new Float32Array(n);
  const send: Buf = new Float32Array(n);
  let sends = false;
  for (let k = 0; k < stem.parts.length; k++) {
    const p = stem.parts[k] as Part;
    const rng = rngOf(`${seed}.${p.ins}.${k}`);
    const cache = new Map<string, Buf>();
    const angle = ((p.pan ?? 0) + 1) * (Math.PI / 4);
    const gl = Math.cos(angle) * Math.SQRT2;
    const gr = Math.sin(angle) * Math.SQRT2;
    const span = cycleOf(p) * BAR;
    // Une partie plus courte que la couche se répète
    for (let loop = 0; loop * span < stem.bars * BAR; loop++) {
      for (let i = 0; i < p.notes.length; i++) {
        const note = p.notes[i]!;
        const at = note.at + loop * span;
        if (at >= stem.bars * BAR) continue;
        const nuance = Math.round(note.vel * 6) / 6;
        const key = `${note.midi}|${note.dur}|${nuance}|${note.dur < 1 ? (i + loop) % TAKES : 0}`;
        let b = cache.get(key);
        if (!b) {
          b = INSTRUMENTS[p.ins](rng, note.midi, (note.dur * eighth) / SR, nuance);
          cache.set(key, b);
          yield;
        }
        const human = between(rng, -0.004, 0.006) * SR;
        const pos = Math.round(place(at, eighth, theme.swing ?? 0) + (at === 0 ? 0 : human));
        const g = p.gain * (0.35 + 0.65 * note.vel) * between(rng, 0.93, 1.05);
        wrapInto(l, b, pos, g * gl);
        wrapInto(r, b, pos, g * gr);
        if (p.wet) {
          wrapInto(send, b, pos, g * p.wet);
          sends = true;
        }
      }
    }
  }
  if (sends) {
    // On fait tourner la réverbération sur la fin de la boucle avant d'enregistrer : la queue est déjà là.
    filt(send, 'hp', 180, 0.6);
    const lead = Math.min(n, Math.round(theme.room.t60 * 1.2 * SR));
    const fed: Buf = new Float32Array(lead + n);
    fed.set(send.subarray(n - lead));
    fed.set(send, lead);
    yield;
    const [wl, wr] = reverb(fed, fed.length / SR, theme.room);
    for (let i = 0; i < n; i++) {
      l[i]! += wl[i + lead]!;
      r[i]! += wr[i + lead]!;
    }
  }
  yield;
  for (const b of [l, r]) dcBlock(b, 12, Math.min(n, SR));
  level(l, r);
  return [l, r];
}

/** Même force pour toutes les couches, crêtes arrondies. */
function level(l: Buf, r: Buf): void {
  const mid: Buf = new Float32Array(l.length);
  for (let i = 0; i < mid.length; i++) mid[i] = (l[i]! + r[i]!) * 0.5;
  const g = db(LEVEL) / Math.max(1e-6, average(mid));
  for (const b of [l, r]) {
    for (let i = 0; i < b.length; i++) {
      const x = b[i]! * g;
      const a = Math.abs(x);
      b[i] = a < 0.5 ? x : Math.sign(x) * (0.5 + 0.4 * Math.tanh((a - 0.5) / 0.4));
    }
  }
}

/** Force moyenne des passages joués : une couche clairsemée ne doit pas être gonflée à cause de ses silences. */
function average(b: Buf): number {
  const win = Math.round(0.4 * SR);
  const vals: number[] = [];
  for (let i = 0; i + win <= b.length; i += win * 2) vals.push(loudness(b.subarray(i, i + win)));
  vals.sort((x, y) => y - x);
  const top = vals.slice(0, Math.max(1, Math.round(vals.length * 0.4)));
  return Math.sqrt(top.reduce((s, v) => s + v * v, 0) / top.length);
}
