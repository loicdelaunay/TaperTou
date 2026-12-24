import type { InstrumentId } from './instruments';

/**
 * Partitions en texte. Une mesure = 4 temps ; toutes les durées sont en croches (8 par mesure).
 *  mélodie : "A4:1 D5:1 C5:3 G4:1 A4:2 | ..."   note:durée, "D4+A4:4" = accord, "-:2" = silence, "!" = accent
 *  rythme  : "X..x..x.X..x..o. | ..."           une case par double-croche ; X accent, x normal, o léger
 */

export interface Note {
  /** Position et durée, en croches. */
  at: number;
  dur: number;
  midi: number;
  /** Nuance, 0..1. */
  vel: number;
}

export const BAR = 8;

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiOf(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`Note illisible : « ${name} »`);
  return STEPS[m[1]!]! + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) + 1) * 12;
}

/** Lit une mélodie. Chaque mesure doit tomber juste, sinon la faute de frappe est signalée tout de suite. */
export function tune(text: string, vel = 0.7): Note[] {
  const out: Note[] = [];
  text.split('|').forEach((bar, i) => {
    let at = 0;
    for (const word of bar.trim().split(/\s+/)) {
      const m = /^([^:]+):(\d+(?:\.\d+)?)(!?)$/.exec(word);
      if (!m) throw new Error(`Mesure ${i + 1} : « ${word} » illisible`);
      const dur = Number(m[2]);
      if (m[1] !== '-') for (const n of m[1]!.split('+')) out.push({ at: i * BAR + at, dur, midi: midiOf(n), vel: m[3] ? Math.min(1, vel + 0.25) : vel });
      at += dur;
    }
    if (Math.abs(at - BAR) > 0.01) throw new Error(`Mesure ${i + 1} : ${at} croches au lieu de ${BAR} (« ${bar.trim()} »)`);
  });
  return out;
}

const LEVEL: Record<string, number> = { X: 1, x: 0.68, o: 0.36 };

/** Lit un rythme. `midi` = hauteur de l'instrument (ignorée par la plupart des percussions). */
export function beat(text: string, midi = 50, dur = 0.5): Note[] {
  const out: Note[] = [];
  text.split('|').forEach((raw, i) => {
    const bar = raw.replace(/\s/g, '');
    if (bar.length !== 16) throw new Error(`Rythme, mesure ${i + 1} : ${bar.length} cases au lieu de 16 (« ${bar} »)`);
    for (let k = 0; k < 16; k++) {
      const vel = LEVEL[bar[k]!];
      if (vel !== undefined) out.push({ at: i * BAR + k / 2, dur, midi, vel });
      else if (bar[k] !== '.') throw new Error(`Rythme, mesure ${i + 1} : case « ${bar[k]} » inconnue`);
    }
  });
  return out;
}

/** Répète une mesure (ou un groupe) : rep('X...x...', 3) + fin différente. */
export const rep = (bar: string, n: number, last?: string): string => [...Array.from({ length: last ? n - 1 : n }, () => bar), ...(last ? [last] : [])].join(' | ');

export const shift = (notes: readonly Note[], semitones: number, bars = 0, vel = 1): Note[] =>
  notes.map((n) => ({ ...n, midi: n.midi + semitones, at: n.at + bars * BAR, vel: Math.min(1, n.vel * vel) }));

/** Remplace des hauteurs (altérations d'un mode) : { 72: 73 } joue do dièse à la place de do. */
export const alter = (notes: readonly Note[], map: Readonly<Record<number, number>>): Note[] => notes.map((n) => ({ ...n, midi: map[n.midi] ?? n.midi }));

/* ───────────────────────── Harmonie ───────────────────────── */

/** Accords étalés sur cinq notes, du grave à l'aigu. */
const VOICINGS: Record<string, string> = {
  Dm: 'D3 A3 D4 F4 A4', D: 'D3 A3 D4 F#4 A4', F: 'F3 C4 F4 A4 C5', C: 'C3 G3 C4 E4 G4', Bb: 'Bb2 F3 Bb3 D4 F4', Gm: 'G2 D3 G3 Bb3 D4',
  G: 'G2 D3 G3 B3 D4', Am: 'A2 E3 A3 C4 E4', A: 'A2 E3 A3 C#4 E4',
};
const CHORDS = new Map(Object.entries(VOICINGS).map(([name, v]) => [name, v.split(' ').map(midiOf)]));

/**
 * Grille d'accords commune à toutes les couches d'un morceau. Une entrée = une mesure, divisée en parts
 * égales : 'Dm', 'Bb F' (deux moitiés), 'C Dm Dm Dm' (quatre temps).
 */
export type Harmony = readonly string[];

function chordAt(h: Harmony, at: number): readonly number[] {
  const cells = h[Math.floor(at / BAR) % h.length]!.split(' ');
  const name = cells[Math.floor(((at % BAR) / BAR) * cells.length)]!;
  const c = CHORDS.get(name);
  if (!c) throw new Error(`Accord inconnu : « ${name} »`);
  return c;
}

/**
 * Déroule la grille : `shape` donne, pour chaque pas de `step` croches, le rang de la note d'accord
 * (-1 = silence). Les rangs au-delà de cinq montent d'une octave.
 */
export function arpeggio(h: Harmony, shape: readonly number[], step: number, vel = 0.6, ring = 1): Note[] {
  const out: Note[] = [];
  for (let k = 0; k * step < h.length * BAR; k++) {
    const i = shape[k % shape.length]!;
    if (i < 0) continue;
    const at = k * step;
    const c = chordAt(h, at);
    // Une corde qui résonne s'arrête au changement d'accord, sinon les deux harmonies se frottent
    let dur = step;
    while (dur < step * ring && chordAt(h, at + dur) === c) dur = Math.min(step * ring, dur + step);
    out.push({ at, dur, midi: c[i % c.length]! + 12 * Math.floor(i / c.length), vel: k % 4 === 0 ? Math.min(1, vel * 1.25) : vel });
  }
  return out;
}

/** Accords tenus jusqu'au changement suivant. `pick` = rangs des notes gardées. */
export function chordsOf(h: Harmony, pick: readonly number[], vel = 0.6): Note[] {
  const out: Note[] = [];
  let from = 0;
  for (let at = 2; at <= h.length * BAR; at += 2) {
    const end = at === h.length * BAR;
    if (!end && at % BAR !== 0 && chordAt(h, at) === chordAt(h, from)) continue;
    for (const i of pick) out.push({ at: from, dur: at - from, midi: chordAt(h, from)[i]!, vel });
    from = at;
  }
  return out;
}

/** Accords plaqués aux croches `at` de chaque mesure. */
export const stabs = (h: Harmony, pick: readonly number[], at: readonly number[], vel = 0.6, dur = 0.6): Note[] =>
  h.flatMap((_, bar) => at.flatMap((k) => pick.map((i) => ({ at: bar * BAR + k, dur, midi: chordAt(h, bar * BAR + k)[i]!, vel }))));

/**
 * Basse : la fondamentale de l'accord du moment, sur un rythme écrit comme une mélodie d'une mesure
 * ("1:3 1:1! 5:2 1:2" : 1 = fondamentale, 5 = quinte en dessous, 8 = octave). `low` = plus basse note permise.
 */
export function bassline(h: Harmony, rhythm: string, low: number, vel = 0.7): Note[] {
  const out: Note[] = [];
  h.forEach((_, bar) => {
    let at = bar * BAR;
    for (const word of rhythm.split(' ')) {
      const [deg, len] = word.replace('!', '').split(':') as [string, string];
      if (deg !== '-') {
        let root = chordAt(h, at)[0]!;
        while (root - 12 >= low) root -= 12;
        while (root < low) root += 12;
        const fifth = root - 5 >= low ? root - 5 : root + 7;
        out.push({ at, dur: Number(len), midi: deg === '5' ? fifth : deg === '8' ? root + 12 : root, vel: word.endsWith('!') ? Math.min(1, vel + 0.25) : vel });
      }
      at += Number(len);
    }
    if (Math.abs(at - (bar + 1) * BAR) > 0.01) throw new Error(`Basse : mesure de ${at - bar * BAR} croches (« ${rhythm} »)`);
  });
  return out;
}

/* ───────────────────────── Morceaux ───────────────────────── */

export interface Part {
  ins: InstrumentId;
  notes: readonly Note[];
  gain: number;
  /** -1 gauche .. 1 droite. */
  pan?: number;
  /** Envoi vers la réverbération, 0..1. */
  wet?: number;
  /** Longueur du cycle en mesures. Par défaut, celle des notes : une partie courte se répète. */
  cycle?: number;
}

/** Couche jouée en boucle. Elle entre quand l'intensité passe de `from` à `to`. */
export interface Stem {
  bars: number;
  from: number;
  to: number;
  /** Dosage de la couche dans le morceau (toutes sont d'abord mises à la même force). */
  gain: number;
  parts: readonly Part[];
}

export interface Theme {
  bpm: number;
  /** 0 = droit ; 0.33 = ternaire : la seconde croche de chaque temps arrive en retard. */
  swing?: number;
  /** Salle : durée de la réverbération en secondes, taille, brillance. */
  room: { t60: number; size: number; damp: number };
  stems: readonly Stem[];
}

export type ThemeId = 'menu' | 'victory' | 'defeat' | 'age0' | 'age1' | 'age2' | 'age3' | 'age4' | 'age5';
