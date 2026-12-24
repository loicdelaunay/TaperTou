import { type Harmony, type Note, type Theme, type ThemeId, alter, arpeggio, bassline, beat, chordsOf, rep, shift, stabs, tune } from './score';

/**
 * Musique originale du jeu. Un seul leitmotiv traverse tous les âges : « ta-per-TOU », deux croches et
 * une longue, saut de quarte vers le haut puis retombée. Tout est en ré, pour que les bruitages
 * musicaux (niveau, capture, pièces) tombent toujours juste.
 *
 * Construction commune : une grille de huit mesures jouée deux fois. Mesures 1 à 8, le leitmotiv ;
 * 9 à 16, une réponse propre à l'âge. Les couches ajoutées par l'intensité suivent la même grille.
 */
export const LEITMOTIF: readonly Note[] = tune(
  'A4:1 D5:1 C5:3! G4:1 A4:2 | F4:1 G4:1 A4:3! F4:1 D4:2 | A4:1 D5:1 C5:3! G4:1 A4:2 | F4:1 E4:1 D4:6 | '
  + 'D5:1 F5:1 D5:3! C5:1 A4:2 | C5:1 A4:1 G4:3! F4:1 G4:2 | A4:1 D5:1 C5:3! G4:1 A4:2 | C5:1 E5:1 D5:6!');

const GRID: Harmony = ['Dm', 'F', 'C', 'Dm', 'Bb F', 'C', 'F', 'C Dm Dm Dm'];
/** Version « savante » : la dernière mesure passe par la dominante, avec do dièse. */
const COURT: Harmony = [...GRID.slice(0, 7), 'A Dm Dm Dm'];
const cadence = (notes: readonly Note[]): Note[] => notes.map((n) => (n.at === 56 ? { ...n, midi: n.midi + 1 } : n));

/** Leitmotiv puis réponse, sur seize mesures. */
const song = (answer: readonly Note[], motif: readonly Note[] = LEITMOTIF): Note[] => [...motif, ...shift(answer, 0, 8)];
/** Accent d'une grosse percussion au début, puis toutes les quatre ou huit mesures. */
const every = (bars: number): Note[] => tune(['D3:8', ...Array.from({ length: bars - 1 }, () => '-:8')].join(' | '));
const WAVE = [0, 1, 2, 3, 4, 3, 2, 1];

/* ───────────────────────── Âge 0 : la tribu ───────────────────────── */

const age0Song = song(tune('-:8 | A4:1 D5:1 C5:4 -:2 | -:8 | G4:1 A4:1 D4:4 -:2 | -:8 | D5:1 F5:1 D5:2 C5:1 A4:3 | -:4 C5:1 A4:1 G4:2 | F4:1 G4:1 D4:6'));

const age0: Theme = {
  bpm: 92, swing: 0.08, room: { t60: 2.1, size: 1.6, damp: 3200 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        { ins: 'embers', notes: tune('D4:8 | D4:8'), gain: 0.4, pan: 0.4 },
        { ins: 'didgeridoo', notes: tune('D2:8 | D2:5 D2:3'), gain: 0.52, wet: 0.15 },
        { ins: 'skinLow', notes: beat('X.....x.X.......', 42), gain: 0.72, wet: 0.2 },
        { ins: 'shaker', notes: beat('x.o.x.o.x.o.x.oo'), gain: 0.24, pan: -0.5 },
        { ins: 'log', notes: tune('D3:1 -:1 A3:1 D3:1 -:1 C4:1 A3:1 -:1 | D3:1 -:1 F3:1 A3:1 -:1 G3:1 F3:1 -:1'), gain: 0.54, pan: 0.35, wet: 0.2 },
        { ins: 'log', notes: tune('-:3 D4:1 -:3 C4:1 | -:3 A3:1 -:2 G3:1 A3:1'), gain: 0.36, pan: -0.4, wet: 0.25 },
        { ins: 'ocarina', notes: age0Song, gain: 0.62, wet: 0.55 },
      ],
    },
    {
      bars: 8, from: 0.12, to: 0.38, gain: 0.8, parts: [
        { ins: 'skinMid', notes: beat(rep('X..x..x...x...x.', 4, 'X..x..x.x.x.xxX.'), 53), gain: 0.62, pan: -0.3, wet: 0.18 },
        { ins: 'skinHigh', notes: beat('..x..x..x..x.xo.', 62), gain: 0.42, pan: 0.45, wet: 0.18 },
        { ins: 'clack', notes: beat('....x.......x..x'), gain: 0.42, pan: 0.1, wet: 0.3 },
        { ins: 'shaker', notes: beat('xoxoxoxoxoxoxoxo'), gain: 0.12, pan: 0.6 },
      ],
    },
    {
      bars: 8, from: 0.38, to: 0.66, gain: 0.95, parts: [
        { ins: 'taiko', notes: beat(rep('X...x...X..x..x.', 8, 'X.x.X.x.X.xxXxXx'), 38), gain: 0.95, wet: 0.22 },
        { ins: 'didgeridoo', notes: tune('D2:3 D2:3 D2:2 | D2:3 D2:2 D2:3'), gain: 0.42, wet: 0.1 },
        { ins: 'chant', notes: tune('D3:2! -:4 A3:2 | D3:2! -:6 | D3:2! -:4 A3:2 | D3:2! -:2 A3:2! A3:2!'), gain: 0.5, wet: 0.45 },
      ],
    },
    {
      bars: 16, from: 0.64, to: 0.88, gain: 0.95, parts: [
        { ins: 'horn', notes: song(tune('D4:8 | A4:1 D5:1 C5:6 | D4:8 | G4:1 A4:1 D4:6 | D4:8 | D5:1 F5:1 D5:2 C5:1 A4:3 | C5:4 C5:1 A4:1 G4:2 | F4:1 G4:1 D4:6')).map((n) => ({ ...n, midi: n.midi - 12 })), gain: 0.85, wet: 0.35 },
        { ins: 'horn', notes: tune('D3:8 | D3:4 A2:4 | C3:8 | D3:8 | D3:8 | C3:4 G2:4 | A2:8 | C3:2 D3:6'), gain: 0.42, pan: -0.35, wet: 0.35 },
        { ins: 'skinHigh', notes: beat('x.xxx.xxx.xxx.xx', 65), gain: 0.34, pan: 0.5, wet: 0.15 },
        { ins: 'taiko', notes: beat('..x...x...x...X.', 45), gain: 0.5, pan: -0.5, wet: 0.2 },
        { ins: 'gong', notes: every(4), gain: 0.8, wet: 0.3 },
      ],
    },
  ],
};

/* ───────────────────────── Âge 1 : lyre et tambours ───────────────────────── */

/** Mi bémol en passant : la couleur phrygienne d'une Antiquité rêvée. */
const antique = (n: readonly Note[]): Note[] => alter(n, { 64: 63, 76: 75, 52: 51 });
const TEMPLE: Harmony = [...GRID.slice(0, 7), 'Gm Dm Dm Dm'];
const age1Song = song(tune(
  'D5:2 C5:1 Bb4:1 A4:4 | C5:2 A4:1 Bb4:1 C5:2 F4:2 | E4:2 G4:2 C5:3! G4:1 | A4:6 -:2 | '
  + 'D5:2 Bb4:1 D5:1 C5:2 A4:2 | G4:2 E4:1 G4:1 C5:4 | A4:1 C5:1 F5:2 Eb5:1 D5:1 C5:2 | Bb4:1 Eb5:1 D5:6'), antique(LEITMOTIF));

const age1: Theme = {
  bpm: 98, room: { t60: 1.9, size: 1.5, damp: 4200 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        { ins: 'lyre', notes: arpeggio(TEMPLE, WAVE, 1, 0.55, 2.4), gain: 0.5, pan: -0.25, wet: 0.28 },
        { ins: 'aulos', notes: age1Song.slice(0, LEITMOTIF.length), cycle: 16, gain: 0.36, pan: 0.25, wet: 0.42 },
        { ins: 'lyre', notes: age1Song.slice(LEITMOTIF.length), gain: 0.55, pan: 0.2, wet: 0.35 },
        { ins: 'doum', notes: beat('x.......o.......'), gain: 0.62, wet: 0.2 },
        { ins: 'zill', notes: beat('................|............o...'), gain: 0.32, pan: 0.5, wet: 0.5 },
      ],
    },
    {
      bars: 8, from: 0.12, to: 0.38, gain: 0.85, parts: [
        // Le rythme « maqsoum » : doum-tek, tek-doum, tek
        { ins: 'doum', notes: beat(rep('X.......X.......', 8, 'X.......X.....x.')), gain: 0.9, wet: 0.12 },
        { ins: 'tek', notes: beat(rep('..x...x.o.o.x.oo', 4, '..x...x.o.oox.xx')), gain: 0.5, pan: 0.25, wet: 0.22 },
        { ins: 'lute', notes: bassline(TEMPLE, '1:3 1:1 5:2 1:2', 43), gain: 0.6, wet: 0.1 },
      ],
    },
    {
      bars: 8, from: 0.38, to: 0.66, gain: 0.85, parts: [
        { ins: 'taiko', notes: beat(rep('X.......X.x.....', 4, 'X...x...X.x.X.xx'), 40), gain: 0.8, wet: 0.2 },
        { ins: 'tambourine', notes: beat('x.oxx.oxx.oxx.ox'), gain: 0.24, pan: 0.45, wet: 0.15 },
        { ins: 'aulos', notes: chordsOf(TEMPLE, [2]), gain: 0.34, pan: -0.4, wet: 0.35 },
        { ins: 'aulos', notes: chordsOf(TEMPLE, [1]), gain: 0.26, pan: 0.4, wet: 0.35 },
        { ins: 'cello', notes: bassline(TEMPLE, '1:1! 1:1 1:1 1:1! 1:1 1:1 1:1! 1:1', 38), gain: 0.42, wet: 0.12 },
      ],
    },
    {
      bars: 16, from: 0.64, to: 0.88, gain: 0.95, parts: [
        { ins: 'horn', notes: shift(age1Song, -12), gain: 0.8, pan: -0.15, wet: 0.3 },
        { ins: 'trumpet', notes: age1Song, gain: 0.42, pan: 0.2, wet: 0.35 },
        { ins: 'choirOu', notes: chordsOf(TEMPLE, [0, 1]), gain: 0.4, wet: 0.5 },
        { ins: 'taiko', notes: beat(rep('x..x..x.x..x..x.', 4, 'x..x..x.xxxxxxxx'), 45), gain: 0.55, pan: 0.35, wet: 0.15 },
        { ins: 'gong', notes: every(4), gain: 0.62, wet: 0.3 },
      ],
    },
  ],
};

/* ───────────────────────── Âge 2 : estampie ───────────────────────── */

const DORIAN: Harmony = ['Dm', 'F', 'C', 'Dm', 'Dm F', 'C', 'Am', 'C Dm Dm Dm'];
const age2Song = song(tune(
  'D5:2 A4:1 B4:1 C5:2 A4:2 | F4:1 G4:1 A4:1 C5:1 A4:2 F4:2 | G4:2 E4:1 F4:1 G4:2 C5:2 | A4:1 G4:1 F4:1 E4:1 D4:4 | '
  + 'D5:2 A4:1 D5:1 F5:2 C5:2 | E5:1 D5:1 C5:1 D5:1 E5:2 G4:2 | A4:1 B4:1 C5:1 A4:1 E4:2 A4:2 | G4:1 E4:1 D4:6'));

const age2: Theme = {
  bpm: 106, swing: 0.33, room: { t60: 2.4, size: 1.7, damp: 3600 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        { ins: 'hurdy', notes: tune('D3+A3:8 | D3+A3:8'), gain: 0.2, pan: -0.2, wet: 0.25 },
        { ins: 'flute', notes: age2Song, gain: 0.62, pan: 0.12, wet: 0.45 },
        { ins: 'lute', notes: arpeggio(DORIAN, [0, 2, 1, 3, 2, 3, 1, 2], 1, 0.5, 1.8), gain: 0.42, pan: -0.35, wet: 0.2 },
        { ins: 'skinMid', notes: beat('x.......o...o...', 45), gain: 0.52, wet: 0.2 },
      ],
    },
    {
      bars: 8, from: 0.12, to: 0.38, gain: 0.85, parts: [
        { ins: 'skinLow', notes: beat('X...x...X...x...', 43), gain: 0.72, wet: 0.15 },
        { ins: 'skinHigh', notes: beat(rep('....x.x.....x.x.', 4, '....x.x.x.x.xxx.'), 57), gain: 0.5, pan: 0.3, wet: 0.2 },
        { ins: 'tambourine', notes: beat('....X.o.....X.o.'), gain: 0.26, pan: -0.45, wet: 0.2 },
        { ins: 'pizz', notes: bassline(DORIAN, '1:3 5:1 1:2 8:2', 38), gain: 0.62, wet: 0.12 },
      ],
    },
    {
      bars: 8, from: 0.38, to: 0.66, gain: 0.8, parts: [
        { ins: 'shawm', notes: stabs(DORIAN, [2], [0, 3, 4, 7], 0.6, 0.9), gain: 0.42, pan: 0.35, wet: 0.35 },
        { ins: 'shawm', notes: stabs(DORIAN, [3], [0, 3, 4, 7], 0.6, 0.9), gain: 0.34, pan: -0.35, wet: 0.35 },
        { ins: 'fieldSnare', notes: beat(rep('x...o.o.x...o.o.', 4, 'x...o.o.x.x.xxx.')), gain: 0.38, pan: 0.15, wet: 0.2 },
        { ins: 'taiko', notes: beat(rep('X.......X.......', 8, 'X.......X...X.X.'), 41), gain: 0.62, wet: 0.2 },
        { ins: 'churchBell', notes: every(4).map((n) => ({ ...n, midi: 62 })), gain: 0.44, wet: 0.45 },
      ],
    },
    {
      bars: 16, from: 0.64, to: 0.88, gain: 0.95, parts: [
        { ins: 'horn', notes: shift(age2Song, -12), gain: 0.72, pan: -0.2, wet: 0.35 },
        { ins: 'trumpet', notes: age2Song, gain: 0.5, pan: 0.2, wet: 0.35 },
        { ins: 'choirA', notes: chordsOf(DORIAN, [0, 1, 2]), gain: 0.42, wet: 0.5 },
        { ins: 'taiko', notes: beat(rep('X...x.x.X...x.x.', 4, 'X...x.x.X.X.X.X.'), 38), gain: 0.66, wet: 0.2 },
        { ins: 'crash', notes: every(4), gain: 0.32, wet: 0.2 },
      ],
    },
  ],
};

/* ───────────────────────── Âge 3 : perruques et canons ───────────────────────── */

const age3Song = song(tune(
  'D5:1 A4:1 F4:1 A4:1 D5:1 E5:1 F5:1 D5:1 | C5:1 A4:1 F4:1 A4:1 C5:1 F5:1 A5:1 F5:1 | E5:1 C5:1 G4:1 C5:1 E5:1 F5:1 G5:1 E5:1 | '
  + 'F5:1 D5:1 A4:1 D5:1 F5:1 G5:1 A5:1 F5:1 | D5:1 Bb4:1 F4:1 Bb4:1 C5:1 A4:1 F5:1 C5:1 | E5:1 C5:1 G4:1 C5:1 E5:1 G5:1 E5:1 C5:1 | '
  + 'A5:1 F5:1 C5:1 F5:1 A4:1 C5:1 F5:1 C5:1 | C#5:1 E5:1 D5:2 A4:1 F4:1 D4:2'), cadence(LEITMOTIF));
/** Pour les cordes : la même réponse, réduite à ses notes portantes. */
const age3Broad = song(tune('D5:4 F5:4 | C5:4 A5:4 | E5:4 G5:4 | F5:4 A5:4 | D5:4 C5:4 | E5:4 C5:4 | A5:4 F5:4 | C#5:1 E5:1 D5:6'), cadence(LEITMOTIF));
const continuo = tune(
  'D3:2 A2:2 F2:2 A2:2 | F2:2 A2:2 C3:2 A2:2 | C3:2 E3:2 G2:2 E2:2 | D2:2 F2:2 A2:2 D3:2 | Bb2:2 D3:2 F2:2 A2:2 | C3:2 G2:2 E2:2 G2:2 | F2:2 A2:2 C3:2 F3:2 | A2:2 D3:2 A2:2 D2:2');

const age3: Theme = {
  bpm: 114, room: { t60: 1.5, size: 1.2, damp: 4600 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        { ins: 'harpsichord', notes: arpeggio(COURT, [0, 2, 3, 2, 4, 2, 3, 2], 1, 0.5, 1.2), gain: 0.36, pan: -0.25, wet: 0.2 },
        { ins: 'harpsichord', notes: age3Song, gain: 0.52, pan: 0.2, wet: 0.25 },
        { ins: 'cello', notes: continuo, gain: 0.5, wet: 0.18 },
      ],
    },
    {
      bars: 8, from: 0.12, to: 0.38, gain: 0.8, parts: [
        { ins: 'spiccato', notes: arpeggio(COURT, [1, 2, 3, 2, 1, 2, 3, 4], 0.5, 0.5), gain: 0.42, pan: 0.35, wet: 0.2 },
        { ins: 'spiccato', notes: stabs(COURT, [1, 2, 3], [0, 3, 6], 0.6, 0.5), gain: 0.3, pan: -0.4, wet: 0.2 },
        { ins: 'fieldSnare', notes: beat(rep('x...o.o.x...o.oo', 4, 'x...o.o.x.o.xooo')), gain: 0.34, wet: 0.2 },
      ],
    },
    {
      bars: 8, from: 0.38, to: 0.66, gain: 0.82, parts: [
        { ins: 'fieldSnare', notes: beat(rep('X..xx.x.X..xx.xx', 4, 'X..xx.x.xxxxxxxx')), gain: 0.62, wet: 0.22 },
        { ins: 'fife', notes: shift(stabs(COURT, [4], [0, 1, 2, 4, 5, 6], 0.55, 0.5), 12), gain: 0.2, pan: 0.35, wet: 0.35 },
        { ins: 'timpani', notes: bassline(COURT, '1:3! 1:1 1:2 1:1 1:1', 41), gain: 0.72, wet: 0.2 },
      ],
    },
    {
      bars: 16, from: 0.64, to: 0.88, gain: 0.95, parts: [
        { ins: 'strings', notes: age3Broad, gain: 0.62, pan: 0.25, wet: 0.3 },
        { ins: 'strings', notes: chordsOf(COURT, [0, 1, 3]), gain: 0.36, pan: -0.3, wet: 0.3 },
        { ins: 'trumpet', notes: age3Broad, gain: 0.4, wet: 0.3 },
        { ins: 'horn', notes: shift(age3Broad, -12), gain: 0.5, pan: -0.2, wet: 0.3 },
        { ins: 'taiko', notes: beat('X.......X.......', 38), gain: 0.6, wet: 0.15 },
        { ins: 'crash', notes: every(4), gain: 0.24, wet: 0.2 },
      ],
    },
  ],
};

/* ───────────────────────── Âge 4 : ça envoie ───────────────────────── */

const age4Song = song(tune(
  'D5:1 F5:1 G5:1 A5:3! G5:1 F5:1 | C6:2 A5:1 G5:1 F5:4 | E5:1 G5:1 A5:1 C6:3! A5:1 G5:1 | F5:2 G5:1 F5:1 D5:4 | '
  + 'D5:1 F5:1 Bb5:2! A5:2 F5:2 | G5:1 E5:1 G5:1 C6:3! A5:1 G5:1 | A5:3! F5:1 C5:2 F5:2 | E5:1 C5:1 D5:6!'));
const CHUG = '1:1! 1:1 1:1 1:1! 1:1 1:1 1:1! 1:1';

const age4: Theme = {
  bpm: 138, room: { t60: 1.1, size: 1, damp: 5200 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        { ins: 'bass', notes: bassline(GRID, CHUG, 34, 0.55), gain: 0.62 },
        { ins: 'hat', notes: beat('x.o.x.o.x.o.x.oo'), gain: 0.36, pan: 0.3 },
        { ins: 'kick', notes: beat('X.......x.......'), gain: 0.55, wet: 0.08 },
        { ins: 'clean', notes: arpeggio(GRID, [1, 2, 3, 4, 3, 2, 3, 2], 1, 0.5, 2), gain: 0.46, pan: -0.4, wet: 0.35 },
        { ins: 'clean', notes: age4Song, gain: 0.66, pan: 0.3, wet: 0.45 },
      ],
    },
    {
      bars: 8, from: 0.12, to: 0.38, gain: 0.95, parts: [
        { ins: 'kick', notes: beat(rep('X.....x.X.x.....', 4, 'X.....x.X.x...x.')), gain: 0.95, wet: 0.06 },
        { ins: 'rockSnare', notes: beat(rep('....X.......X...', 8, '....X.......X.xX')), gain: 0.78, wet: 0.1 },
        { ins: 'hat', notes: beat('X.x.X.x.X.x.X.x.'), gain: 0.42, pan: 0.35 },
        { ins: 'chug', notes: bassline(GRID, CHUG, 34, 0.6), gain: 0.42, pan: -0.65 },
        { ins: 'chug', notes: bassline(GRID, CHUG, 34, 0.6), gain: 0.42, pan: 0.65 },
      ],
    },
    {
      bars: 8, from: 0.38, to: 0.66, gain: 0.85, parts: [
        // Accords plaqués sur le rythme du leitmotiv : ta-per-TOU
        { ins: 'power', notes: bassline(GRID, '1:1! 1:1! 1:2! 1:4', 34), gain: 0.6, pan: -0.75, wet: 0.08 },
        { ins: 'power', notes: bassline(GRID, '1:1! 1:1! 1:2! 1:4', 34), gain: 0.6, pan: 0.75, wet: 0.08 },
        { ins: 'crash', notes: every(4), gain: 0.34, pan: 0.2, wet: 0.1 },
        { ins: 'openHat', notes: beat('..x...x...x...x.'), gain: 0.22, pan: 0.35 },
      ],
    },
    {
      bars: 16, from: 0.64, to: 0.88, gain: 0.9, parts: [
        { ins: 'lead', notes: age4Song, gain: 0.72, pan: 0.12, wet: 0.35 },
        { ins: 'lead', notes: shift(age4Song, -12), gain: 0.34, pan: -0.3, wet: 0.25 },
        { ins: 'kick', notes: beat('x.x.x.x.x.x.x.x.'), gain: 0.4 },
        { ins: 'tom', notes: tune('-:8 | -:8 | -:8 | -:4 D3:1! C3:1! A2:1! F2:1!'), gain: 0.62, pan: 0.2, wet: 0.15 },
      ],
    },
  ],
};

/* ───────────────────────── Âge 5 : néons ───────────────────────── */

const age5Song = song(tune(
  'D5:3! F5:1 E5:2 D5:2 | C5:3! A4:1 C5:2 F5:2 | E5:3! G5:1 E5:2 C5:2 | D5:6 A4:2 | '
  + 'D5:1 F5:1 Bb5:2! A5:2 F5:2 | G5:3! E5:1 C5:2 E5:2 | F5:3! C5:1 A4:2 C5:2 | G4:1 C5:1 D5:6!'));

const age5: Theme = {
  bpm: 110, room: { t60: 2.2, size: 1.5, damp: 5600 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        { ins: 'pad', notes: chordsOf(GRID, [1, 2, 3]), gain: 0.32, wet: 0.35 },
        { ins: 'arpSynth', notes: arpeggio(GRID, [1, 2, 3, 4, 6, 4, 3, 2], 0.5, 0.45), gain: 0.5, pan: 0.3, wet: 0.35 },
        { ins: 'synthBass', notes: bassline(GRID, '1:2 1:2 1:4', 34, 0.35), gain: 0.62 },
        { ins: 'theremin', notes: age5Song, gain: 0.36, pan: -0.15, wet: 0.6 },
        { ins: 'hat', notes: beat('....o.......o...'), gain: 0.4, pan: -0.3, wet: 0.2 },
      ],
    },
    {
      bars: 8, from: 0.12, to: 0.38, gain: 0.95, parts: [
        { ins: 'synthKick', notes: beat('X...X...X...X...'), gain: 0.95 },
        { ins: 'synthBass', notes: bassline(GRID, Array.from({ length: 4 }, () => '1:0.5! 1:0.5 8:0.5 1:0.5').join(' '), 34, 0.55), gain: 0.55 },
        { ins: 'hat', notes: beat('..x...x...x...xo'), gain: 0.5, pan: 0.25, wet: 0.08 },
      ],
    },
    {
      bars: 8, from: 0.38, to: 0.66, gain: 0.85, parts: [
        { ins: 'gatedSnare', notes: beat(rep('....X.......X...', 8, '....X.......X.xX')), gain: 0.85, wet: 0.12 },
        { ins: 'clap', notes: beat('....x.......x...'), gain: 0.6, wet: 0.2 },
        { ins: 'arpSynth', notes: arpeggio(GRID, [7, 4, 3, 7, 4, 3, 7, 4], 0.5, 0.7), gain: 0.4, pan: -0.45, wet: 0.35 },
        { ins: 'tom', notes: tune('-:8 | -:8 | -:8 | -:5 D3:1! A2:1! F2:1!'), gain: 0.55, pan: 0.3, wet: 0.25 },
        { ins: 'riser', notes: tune('-:8 | -:8 | -:8 | -:8 | -:8 | -:8 | -:8 | D4:8'), gain: 0.5, wet: 0.2 },
      ],
    },
    {
      bars: 16, from: 0.64, to: 0.88, gain: 0.95, parts: [
        { ins: 'superLead', notes: age5Song, gain: 0.72, pan: 0.05, wet: 0.45 },
        { ins: 'superLead', notes: shift(age5Song, -12), gain: 0.36, pan: -0.35, wet: 0.35 },
        { ins: 'choirA', notes: chordsOf(GRID, [1, 2]), gain: 0.32, wet: 0.5 },
        { ins: 'crash', notes: every(8), gain: 0.55, wet: 0.2 },
      ],
    },
  ],
};

/* ───────────────────────── Menu et salon ───────────────────────── */

const menuSong = song(tune(
  'D5:1 -:1 A4:1 -:1 F4:1 G4:1 A4:2 | C5:1 -:1 A4:1 -:1 F4:1 G4:1 A4:2 | E5:1 -:1 C5:1 -:1 G4:1 A4:1 C5:2 | D5:1 C5:1 A4:1 F4:1 D4:2 -:2 | '
  + 'D5:1 -:1 F5:1 -:1 C5:1 -:1 A4:2 | G4:1 A4:1 C5:1 E5:3! D5:1 C5:1 | A4:1 C5:1 F5:3! D5:1 C5:2 | C#5:1 E5:1 D5:4 -:2'), cadence(LEITMOTIF));

const menu: Theme = {
  bpm: 104, swing: 0.24, room: { t60: 1.3, size: 1.1, damp: 4200 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        // Contrebasse qui marche sur la pointe des pieds
        { ins: 'pizz', gain: 0.85, wet: 0.12, notes: tune(
          'D2:2 A2:2 D3:2 A2:2 | F2:2 A2:2 C3:2 A2:2 | C3:2 G2:2 E2:2 G2:2 | D3:2 A2:2 F2:2 A2:2 | Bb2:2 D3:2 F3:2 C3:2 | C3:2 E3:2 G2:2 E2:2 | F2:2 A2:2 C3:2 A2:2 | A2:2 D3:2 A2:2 D2:2 | '
          + 'D3:2 A2:2 F2:2 E2:2 | F2:2 C3:2 F3:2 C3:2 | C3:2 G2:2 E2:2 C3:2 | D3:2 C3:2 A2:2 F2:2 | Bb2:2 F2:2 A2:2 C3:2 | C3:2 G2:2 C3:2 E3:2 | F3:2 C3:2 A2:2 G2:2 | A2:2 D3:2 A2:2 D2:2') },
        { ins: 'snap', notes: beat('....x.......x...'), gain: 0.7, pan: 0.35, wet: 0.3 },
        { ins: 'brush', notes: beat('x..ox..ox..ox..o'), gain: 0.24, pan: -0.3 },
        { ins: 'marimba', notes: stabs(COURT, [2, 3, 4], [3, 7], 0.45, 0.5), gain: 0.34, pan: -0.4, wet: 0.2 },
        { ins: 'bassoon', notes: shift(menuSong.slice(0, LEITMOTIF.length), -12), cycle: 16, gain: 0.6, pan: 0.1, wet: 0.22 },
        { ins: 'clarinet', notes: menuSong.slice(LEITMOTIF.length), gain: 0.52, pan: 0.2, wet: 0.28 },
      ],
    },
    {
      bars: 8, from: 0.2, to: 0.5, gain: 0.8, parts: [
        { ins: 'fieldSnare', notes: beat(rep('x..x..x.x.x.x.x.', 4, 'x..x..x.xxxxx.x.')), gain: 0.42, wet: 0.2 },
        { ins: 'skinLow', notes: beat('X.......X.....x.', 41), gain: 0.72, wet: 0.12 },
        { ins: 'timpani', notes: bassline(COURT, '1:4! 1:4', 41), gain: 0.4, wet: 0.2 },
      ],
    },
    {
      bars: 16, from: 0.5, to: 0.9, gain: 0.8, parts: [
        { ins: 'trumpet', notes: menuSong, gain: 0.5, pan: 0.2, wet: 0.3 },
        { ins: 'horn', notes: stabs(COURT, [1, 2], [0, 1, 2], 0.7, 0.8), gain: 0.34, pan: -0.25, wet: 0.25 },
        { ins: 'crash', notes: every(8), gain: 0.4, wet: 0.2 },
        { ins: 'kick', notes: beat('X.......X.......'), gain: 0.4 },
      ],
    },
  ],
};

/* ───────────────────────── Fins de partie ───────────────────────── */

/** Même leitmotiv, mais avec fa dièse et des accords majeurs : poing levé. */
const raised = (n: readonly Note[]): Note[] => alter(n, { 65: 66, 77: 78 });
const TRIUMPH: Harmony = ['D C C D', 'D', 'D C C D', 'D', 'D', 'C C G G', 'D C C D', 'C D D D'];

const victory: Theme = {
  bpm: 122, room: { t60: 1.9, size: 1.6, damp: 4800 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 1, parts: [
        { ins: 'trumpet', notes: raised(LEITMOTIF), gain: 0.72, pan: 0.15, wet: 0.32 },
        { ins: 'horn', notes: shift(raised(LEITMOTIF), -12), gain: 0.5, pan: -0.2, wet: 0.32 },
        { ins: 'glockenspiel', notes: shift(raised(LEITMOTIF), 12, 8), gain: 0.26, pan: 0.4, wet: 0.4 },
        { ins: 'strings', notes: chordsOf(TRIUMPH, [0, 1, 3]), gain: 0.36, pan: -0.3, wet: 0.3 },
        { ins: 'spiccato', notes: arpeggio(TRIUMPH, [1, 2, 3, 2, 4, 3, 2, 3], 1, 0.55), gain: 0.46, pan: 0.35, wet: 0.2 },
        { ins: 'fieldSnare', notes: beat(rep('X..xx.x.X..xx.xx', 4, 'X..xx.x.xxxxxxxx')), gain: 0.42, wet: 0.2 },
        { ins: 'timpani', notes: bassline(TRIUMPH, '1:2! 1:2 1:2 1:2', 43), gain: 0.66, wet: 0.2 },
        { ins: 'crash', notes: every(4), gain: 0.42, wet: 0.2 },
      ],
    },
  ],
};

/** Deux mesures de trombone moqueur, le leitmotiv au basson, puis une coda qui traîne les pieds. */
const DIRGE: Harmony = ['Dm', 'Dm', ...COURT, 'Dm', 'Dm', 'Bb', 'Gm', 'A', 'Dm'];

const defeat: Theme = {
  bpm: 66, room: { t60: 2, size: 1.4, damp: 3000 },
  stems: [
    {
      bars: 16, from: 0, to: 0, gain: 0.9, parts: [
        { ins: 'wah', notes: tune(`F3:1 -:0.5 E3:1 -:0.5 Eb3:1 -:0.5 D3:3.5 | ${rep('-:8', 10)} | -:4 A3:1 G#3:1 A3:2`, 0.8), cycle: 16, gain: 0.8, wet: 0.35 },
        { ins: 'bassoon', notes: shift(cadence(LEITMOTIF), -12, 2, 0.8), cycle: 16, gain: 0.62, pan: 0.1, wet: 0.35 },
        { ins: 'clarinet', notes: shift(tune('D4:4 F4:2 D4:2 | G4:4 D4:4 | C#4:4 E4:4 | D4:8'), 0, 12, 0.7), gain: 0.4, pan: 0.25, wet: 0.45 },
        { ins: 'pizz', notes: bassline(DIRGE, '1:4 5:4', 38), gain: 0.62, wet: 0.25 },
        { ins: 'strings', notes: chordsOf(DIRGE, [0, 1], 0.4), gain: 0.24, pan: -0.25, wet: 0.45 },
        { ins: 'embers', notes: tune('D4:8 | D4:8'), gain: 0.4, pan: 0.4 },
      ],
    },
  ],
};

export const THEMES: Record<ThemeId, Theme> = { menu, victory, defeat, age0, age1, age2, age3, age4, age5 };
