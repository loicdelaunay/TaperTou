import { type Buf, type Rng, bell, between, clamp, drop, gain, glide, lerp, mix, mtof, points, silence, stack } from '../dsp/core';
import { type Shape, crackle, fm, modes, noise, osc, pluck } from '../dsp/sources';
import { drive, eq, filt, perc, reverb, tremolo, unit } from '../dsp/shaping';
import { type Vowel, shout } from '../dsp/speech';
import { bonelet, clang, knock, slap, thump, tick, ting, toll } from '../sfx/bricks';

/**
 * Orchestre synthétique. Chaque instrument rend UNE note (ou un coup) prête à mélanger, crête à 1 ;
 * la nuance `vel` (0..1) change le timbre, le volume est appliqué par l'arrangeur.
 */
export type Instrument = (r: Rng, midi: number, dur: number, vel: number) => Buf;

/** Monte en `a` s, tient, puis s'éteint en `rel` s après la fin de la note. `sag` = niveau en fin de tenue. */
function gate(b: Buf, dur: number, a: number, rel: number, sag = 0.85): Buf {
  return gain(b, (t) => {
    const up = clamp(t / a, 0, 1);
    const body = lerp(1, sag, clamp((t - a) / Math.max(0.05, dur), 0, 1));
    const down = t <= dur ? 1 : clamp(1 - (t - dur) / rel, 0, 1) ** 1.6;
    return up * up * (3 - 2 * up) * body * down;
  });
}

/** Vibrato qui s'installe après l'attaque, comme un vrai joueur. */
const vib = (r: Rng, f: number, depth: number, rate = 5.4, delay = 0.16): ((t: number) => number) => {
  const p = r() * 6.28;
  const v = rate * between(r, 0.93, 1.07);
  return (t) => f * (1 + depth * clamp((t - delay) / 0.3, 0, 1) * Math.sin(6.283 * v * t + p));
};

/** Pupitre : plusieurs oscillateurs légèrement faux entre eux. */
function section(r: Rng, f: number, dur: number, n: number, cents: number, shape: Shape, depth = 0.003): Buf {
  const out = silence(dur);
  for (let i = 0; i < n; i++) {
    const off = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
    mix(out, osc(dur, vib(r, f * 2 ** ((off * cents) / 1200), depth, 5.2), shape, r()), 0, 1 / Math.sqrt(n));
  }
  return out;
}

/* ───────────────────────── Vents ───────────────────────── */

const pipe = (partials: readonly number[], breath: number, attack: number, depth: number): Instrument => (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.14;
  const pitch = vib(r, f, depth);
  const out = silence(n);
  partials.forEach((a, i) => mix(out, osc(n, (t) => pitch(t) * (i + 1), 'sine', r()), 0, a * (i ? 0.6 + 0.4 * vel : 1)));
  // Souffle accordé, plus marqué à l'attaque
  const air = unit(filt(noise(n, r), 'bp', f * 2, 3));
  mix(out, gain(air, (t) => breath * (0.35 + 1.4 * Math.exp(-t * 26))), 0, 1);
  return unit(gate(out, dur, attack, 0.12, 0.9));
};
const ocarina = pipe([1, 0.1, 0.05], 0.12, 0.05, 0.006);
const flute = pipe([1, 0.42, 0.2, 0.08, 0.04], 0.1, 0.03, 0.005);
const fife = pipe([1, 0.55, 0.34, 0.2, 0.12], 0.08, 0.018, 0.004);

/** Anche double : nasillarde, percée. Aulos, chalemie, basson selon le conduit. */
const reed = (width: number, f1: number, f2: number, bite: number, attack: number): Instrument => (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.12;
  const src = osc(n, vib(r, f, 0.0055, 5.8, 0.12), 'square', r(), width);
  const out = stack(n, [filt(src.slice(), 'lp', Math.min(9000, f * (4 + 7 * vel)), 0.7), 0, 0.45], [filt(src.slice(), 'bp', f1, 1.6), 0, 0.9], [filt(src, 'bp', f2, 2.2), 0, 0.6 * bite]);
  return unit(gate(drive(out, 1.4), dur, attack, 0.1, 0.92));
};
const aulos = reed(0.22, 1150, 2700, 1, 0.03);
const shawm = reed(0.16, 1400, 3100, 1.3, 0.022);
const bassoon = reed(0.32, 520, 1250, 0.5, 0.025);
const clarinet: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const src = osc(dur + 0.12, vib(r, f, 0.0035, 5), 'square', r());
  return unit(gate(filt(src, 'lp', 700 + f * (3 + 5 * vel), 0.8), dur, 0.03, 0.1, 0.9));
};

/** Cuivre : le timbre s'ouvre avec la force, la note arrive par en dessous. */
const brass = (dark: number, n = 2): Instrument => (r, m, dur, vel) => {
  const f = mtof(m);
  const total = dur + 0.18;
  const out = silence(total);
  for (let i = 0; i < n; i++) {
    const pitch = vib(r, f * between(r, 0.997, 1.003), 0.004, 5.1, 0.25);
    mix(out, osc(total, (t) => pitch(t) * (1 - 0.035 * Math.exp(-t * 38)), 'saw', r()), 0, 0.7);
  }
  const open = (t: number): number => Math.min(12000, 300 + f * dark * (1.6 + (4 + 9 * vel) * (1 - Math.exp(-t * 32)) * (0.66 + 0.34 * Math.exp(-t * 5))));
  filt(filt(out, 'lp', open, 0.9), 'lp', (t) => open(t) * 1.8, 0.6);
  return unit(gate(drive(unit(out), 1.5, 0.12), dur, 0.03, 0.16, 0.82));
};
const horn = brass(0.75, 3);
const trumpet = brass(1.15, 2);

/** Trombone de défaite : la sourdine s'ouvre et se ferme, « wah-wah ». */
const wah: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.15;
  const src = osc(n, (t) => f * (1 + 0.007 * Math.sin(t * 31)) * (1 - 0.06 * clamp((t - dur * 0.55) / (dur * 0.45), 0, 1)), 'saw', r());
  const mouth = filt(src.slice(), 'bp', (t) => 420 + 900 * bell(dur, dur * 0.35, 1.2)(t), 2.6);
  return unit(gate(drive(stack(n, [unit(mouth), 0, 1], [filt(src, 'lp', 900 + 600 * vel, 0.7), 0, 0.35]), 1.4), dur, 0.05, 0.13, 0.8));
};

/* ───────────────────────── Cordes ───────────────────────── */

const strings: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const b = section(r, f, dur + 0.3, 5, 11, 'saw', 0.0035);
  filt(b, 'lp', Math.min(12000, 3200 + f * (3 + 5 * vel)), 0.6);
  return unit(gate(eq(eq(b, 900, -3, 0.7), 2900, 4, 0.8), dur, 0.1, 0.28, 0.95));
};
const spiccato: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = Math.min(dur, 0.2) + 0.16;
  const b = section(r, f, n, 4, 9, 'saw', 0);
  filt(b, 'lp', (t) => Math.min(12000, 900 + f * 3 + (3600 + 6200 * vel) * Math.exp(-t * 13)), 0.7);
  mix(eq(b, 2900, 3.5, 0.8), slap(r, 2600, 0.8, 0.025, 0.002), 0, 0.35);
  return unit(perc(b, 0.008, n * 1.25));
};
const cello: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const b = section(r, f, dur + 0.22, 3, 7, 'saw', 0.004);
  filt(b, 'lp', 1300 + f * (4 + 5 * vel), 0.7);
  return unit(gate(eq(b, 260, 2, 1), dur, 0.06, 0.2, 0.9));
};

const harp = (t60: number, bright: number, soft: number, pick: number, body: number): Instrument => (r, m, dur, vel) => {
  const f = mtof(m);
  const ring = t60 * clamp((330 / f) ** 0.35, 0.55, 1.6);
  const n = Math.min(ring, dur + 0.35);
  const b = pluck(n, f, r, { t60: ring, bright: clamp(bright + 0.25 * (vel - 0.6), 0, 1), soft: clamp(soft - 0.2 * (vel - 0.6), 0, 0.95), pick });
  eq(eq(b, 230, body, 1.2), 520, body * 0.6, 1.4);
  return unit(gate(b, dur + 0.05, 0.001, 0.3, 1));
};
const lyre = harp(1.9, 0.62, 0.42, 0.28, 4);
const lute = harp(1.1, 0.5, 0.5, 0.22, 5);
const pizz = harp(0.42, 0.34, 0.6, 0.25, 6);

/** Clavecin : corde pincée très claire, doublée à l'octave, avec le petit bruit du sautereau. */
const harpsichord: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = Math.min(1.6, dur + 0.2);
  const a = pluck(n, f, r, { t60: 2.1, bright: 0.93, soft: 0.05, pick: 0.09 });
  const b = pluck(n, f * 2, r, { t60: 1.4, bright: 0.93, soft: 0.05, pick: 0.13 });
  const out = stack(n, [a, 0, 0.8], [b, 0, 0.4], [tick(r, 3200, 0.008), 0, 0.18 + 0.1 * vel]);
  return unit(gate(filt(out, 'hp', 140, 0.6), dur, 0.0008, 0.12, 1));
};

/* ───────────────────────── Guitares et basses ───────────────────────── */

/** Baffle : ce qui rend une distorsion supportable. */
const cabinet = (b: Buf): Buf => filt(filt(eq(eq(filt(b, 'hp', 85, 0.7), 420, -3.5, 0.9), 2300, 4.5, 1.1), 'lp', 4600, 0.8), 'lp', 5200, 0.6);

/** Accord de puissance : fondamentale, quinte, octave dans la même saturation. */
const power = (mute: boolean): Instrument => (r, m, dur, vel) => {
  const n = mute ? 0.24 : dur + 0.12;
  const t60 = mute ? 0.2 : 3.4;
  const out = silence(n);
  const set: readonly (readonly [number, number])[] = [[0, 1], [7, 0.8], [12, 0.6]];
  set.forEach(([up, a], i) => {
    const f = mtof(m + up) * between(r, 0.9985, 1.0015);
    mix(out, pluck(n, f, r, { t60, bright: mute ? 0.45 : 0.85, soft: mute ? 0.55 : 0.15, pick: 0.16 }), i * 0.004, a);
  });
  drive(drive(filt(unit(out), 'hp', 110, 0.7), 5 + 4 * vel, 0.1), 3);
  return unit(gate(cabinet(out), mute ? 0.1 : dur, 0.0015, mute ? 0.12 : 0.1, 0.9));
};

/** Guitare solo : sustain infini, vibrato large, note prise par en dessous. */
const lead: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.14;
  const pitch = vib(r, f, 0.0095, 5.9, 0.14);
  const b = osc(n, (t) => pitch(t) * (1 - 0.055 * Math.exp(-t * 34)), 'saw', r());
  mix(b, osc(n, (t) => pitch(t) * 1.002, 'square', r(), 0.4), 0, 0.5);
  mix(b, slap(r, 2400, 0.9, 0.018), 0, 0.5);
  return unit(gate(eq(cabinet(drive(filt(b, 'lp', 3600 + 3000 * vel, 0.8), 6, 0.08)), 2700, 4, 0.9), dur, 0.006, 0.12, 0.92));
};
const clean: Instrument = (r, m, dur, vel) => {
  const a = pluck(dur + 0.25, mtof(m), r, { t60: 2.2, bright: 0.74, soft: 0.3 - 0.15 * vel, pick: 0.2 });
  const b = pluck(dur + 0.25, mtof(m) * 1.003, r, { t60: 2.2, bright: 0.7, soft: 0.3, pick: 0.31 });
  return unit(gate(mix(a, b, 0.011, 0.6), dur, 0.001, 0.22, 1));
};
const bass: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.08;
  const b = pluck(n, f, r, { t60: 2.6, bright: 0.52 + 0.2 * vel, soft: 0.35, pick: 0.18 });
  return unit(gate(drive(stack(n, [b, 0, 1], [osc(n, f), 0, 0.5]), 2.2), dur, 0.002, 0.07, 0.85));
};

/* ───────────────────────── Synthétiseurs ───────────────────────── */

const synthBass: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.05;
  const b = stack(n, [osc(n, f, 'saw', r()), 0, 0.7], [osc(n, f * 1.004, 'square', r()), 0, 0.4], [osc(n, f * 0.5), 0, 0.5]);
  filt(b, 'lp', (t) => 160 + f * 1.5 + (900 + 2400 * vel) * Math.exp(-t * 17), 1.8);
  return unit(gate(drive(b, 1.6), dur, 0.003, 0.05, 0.75));
};
const arpSynth: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.22;
  const b = stack(n, [osc(n, f, 'saw', r()), 0, 0.6], [osc(n, f * 1.004, 'square', r(), 0.3), 0, 0.5]);
  filt(b, 'lp', (t) => 700 + f * 1.5 + (2800 + 5600 * vel) * Math.exp(-t * 20), 1.9);
  return unit(perc(b, 0.002, n * 1.3));
};
const pad: Instrument = (r, m, dur) => {
  const n = dur + 0.7;
  const b = section(r, mtof(m), n, 6, 17, 'saw', 0.002);
  const p = r() * 6.28;
  filt(filt(b, 'lp', (t) => 1900 + 700 * Math.sin(t * 1.5 + p), 0.8), 'lp', 4200, 0.6);
  return unit(gate(b, dur, 0.35, 0.65, 1));
};
const superLead: Instrument = (r, m, dur, vel) => {
  const f = mtof(m);
  const n = dur + 0.2;
  const out = silence(n);
  for (const c of [-14, -6, 0, 7, 13]) {
    const pitch = vib(r, f * 2 ** (c / 1200), 0.006, 5.6, 0.2);
    mix(out, osc(n, (t) => pitch(t) * (1 - 0.045 * Math.exp(-t * 26)), 'saw', r()), 0, 0.45);
  }
  filt(out, 'lp', (t) => 4200 + 2600 * vel + 3400 * Math.exp(-t * 9), 0.9);
  return unit(gate(drive(out, 1.5), dur, 0.012, 0.18, 0.9));
};

/* ───────────────────────── Voix et bourdons ───────────────────────── */

const choir = (vowel: Vowel, size: number): Instrument => (r, m, dur) => {
  const f = mtof(m);
  const n = dur + 0.4;
  const out = silence(n);
  for (let i = 0; i < 3; i++) {
    const p = vib(r, f * (1 + (i - 1) * 0.0045), 0.008, 5, 0.1);
    mix(out, shout(r, { dur: n, path: [[0, vowel], [1, vowel]], pitch: p, size: size * (1 + (i - 1) * 0.04), breath: 0.16, shaky: 0.12, attack: 0.16, release: 0.36 }), i * 0.012, 0.6);
  }
  return unit(out);
};

/** « Hou ! », « Ha ! » : la tribu en renfort. */
const chant: Instrument = (r, m, dur, vel) => {
  const out = silence(0.36);
  const v: Vowel = m % 2 ? 'a' : 'ou';
  for (let i = 0; i < 4; i++) {
    const f = mtof(m) * between(r, 0.96, 1.04);
    mix(out, shout(r, { dur: 0.3, path: [[0, v], [1, v === 'a' ? 'è' : 'ô']], pitch: glide(f * 1.12, f * 0.84, 0.28), size: between(r, 0.88, 1.08), breath: 0.22, rasp: 0.3 * vel, onset: 'h', release: 0.12 }), between(r, 0, 0.022), 0.5);
  }
  return unit(out);
};

/** Didgeridoo : bourdon dont la bouche change de voyelle. */
const didgeridoo: Instrument = (r, m, dur) => {
  const f = mtof(m);
  const n = dur + 0.1;
  const src = osc(n, (t) => f * (1 + 0.006 * Math.sin(t * 9)), 'saw', r());
  const p = r() * 6.28;
  const mouth = filt(src.slice(), 'bp', (t) => 520 + 330 * Math.sin(t * 6.4 + p), 3.4);
  const out = stack(n, [unit(mouth), 0, 0.8], [filt(src, 'lp', 260, 0.8), 0, 0.8]);
  return unit(gate(tremolo(out, 7.5, 0.24), dur, 0.05, 0.09, 1));
};

/** Vielle à roue : deux cordes frottées qui bourdonnent. */
const hurdy: Instrument = (r, m, dur) => {
  const n = dur + 0.12;
  const b = section(r, mtof(m), n, 3, 6, 'saw', 0.001);
  const buzz = tremolo(filt(osc(n, mtof(m), 'square', r(), 0.12), 'bp', 2100, 1), 4.2, 0.6);
  return unit(gate(stack(n, [filt(b, 'lp', 1900, 0.8), 0, 0.8], [buzz, 0, 0.35]), dur, 0.05, 0.1, 1));
};

/* ───────────────────────── Lames et cloches ───────────────────────── */

const marimba: Instrument = (r, m, _dur, vel) => {
  const f = mtof(m);
  const t = clamp(0.5 * (220 / f) ** 0.4, 0.18, 0.7);
  return unit(mix(modes(t, [[f, 1, t], [f * 3.93, 0.32 + 0.2 * vel, t * 0.3], [f * 9.2, 0.1 * vel, t * 0.12]], 0.001), slap(r, 1500, 0.7, 0.012), 0, 0.12));
};
const glockenspiel: Instrument = (_r, m) => {
  const f = mtof(m);
  return unit(modes(1.1, [[f, 1, 1.1], [f * 2.756, 0.4, 0.5], [f * 5.404, 0.18, 0.22]], 0.0008));
};
const churchBell: Instrument = (r, m) => toll(r, mtof(m), 2.8);

/* ───────────────────────── Percussions ───────────────────────── */

/** Peau tendue : fondamentale qui glisse, modes de membrane, claque de la main ou de la baguette. */
const skin = (r: Rng, f: number, t60: number, hand: number, vel: number): Buf => {
  const h = between(r, 0.985, 1.015);
  const head = modes(t60, [[f * 1.59 * h, 0.42, t60 * 0.5], [f * 2.14 * h, 0.3, t60 * 0.36], [f * 2.65 * h, 0.2, t60 * 0.26], [f * 3.5 * h, 0.12, t60 * 0.18]], 0.001);
  return unit(stack(t60 * 1.05, [thump(f * (1.35 + 0.35 * vel) * h, f * h, t60, 0.3), 0, 1], [head, 0, 0.6], [slap(r, hand, 0.7, 0.028), 0, 0.28 + 0.4 * vel]));
};
const drum = (t60: number, hand: number): Instrument => (r, m, _d, vel) => skin(r, mtof(m), t60, hand, vel);

const taiko: Instrument = (r, m, _d, vel) => {
  const b = skin(r, mtof(m), 0.75, 700, vel);
  return unit(drive(mix(b, slap(r, 380, 0.6, 0.09), 0, 0.4), 1.4));
};
const timpani: Instrument = (r, m, _d, vel) => {
  const f = mtof(m);
  return unit(stack(1.7, [modes(1.6, [[f, 1, 1.5], [f * 1.5, 0.6, 1], [f * 1.98, 0.4, 0.8], [f * 2.44, 0.25, 0.6]], 0.002), 0, 1], [slap(r, 480, 0.6, 0.06), 0, 0.3 + 0.3 * vel]));
};

const doum: Instrument = (r, _m, _d, vel) => skin(r, 88, 0.42, 420, vel * 0.6);
const tek: Instrument = (r, _m, _d, vel) =>
  unit(stack(0.14, [modes(0.12, [[395, 0.5, 0.1], [720, 0.8, 0.07], [1180, 0.6, 0.05], [1900, 0.4, 0.035]], 0.0006), 0, 1], [slap(r, 3600, 0.7, 0.03), 0, 0.5 + 0.3 * vel]));

const shaker: Instrument = (r, _m, _d, vel) => {
  const b = filt(noise(0.09, r), 'bp', 6200 + 1500 * vel, 0.9);
  return unit(gain(b, bell(0.09, 0.028, 1.2)));
};
const clack: Instrument = (r) => bonelet(r, 1250);
const log: Instrument = (r, m) => knock(r, mtof(m), 0.24);
const zill: Instrument = (r) => ting(r, between(r, 3150, 3300), 0.42);
const tambourine: Instrument = (r, _m, _d, vel) => {
  const out = stack(0.22, [slap(r, 900, 0.7, 0.03), 0, 0.3], [slap(r, 7600, 0.7, 0.12, 0.002), 0, 0.6]);
  for (let i = 0; i < 6; i++) mix(out, ting(r, between(r, 4200, 7400), 0.12), between(r, 0, 0.03), 0.25 + 0.15 * vel);
  return unit(out);
};
const snap: Instrument = (r) => unit(stack(0.09, [slap(r, 2100, 1.6, 0.045), 0, 1], [knock(r, 1350, 0.03), 0, 0.5], [tick(r, 4500, 0.006), 0, 0.3]));
const brush: Instrument = (r, _m, _d, vel) => unit(stack(0.16, [slap(r, 4200, 0.5, 0.13, 0.008), 0, 1], [thump(210, 180, 0.07, 0), 0, 0.2 + 0.2 * vel]));
const clap: Instrument = (r) => {
  const out = silence(0.24);
  for (const [t, g] of [[0, 0.7], [0.011, 0.6], [0.023, 1]] as const) mix(out, slap(r, 1500, 1, t > 0.02 ? 0.16 : 0.02), t, g);
  return unit(out);
};

/** Caisse claire : `wire` = timbre sous la peau. */
const snareOf = (f: number, wire: number, t60: number, hard: number): Instrument => (r, _m, _d, vel) =>
  unit(drive(stack(t60 * 1.2,
    [thump(f * 1.3, f, 0.12, 0.3), 0, 0.8], [modes(0.12, [[f * 1.83, 0.5, 0.09], [f * 2.7, 0.35, 0.06]], 0.0006), 0, 0.6],
    [slap(r, 4300, 0.45, t60), 0, wire * (0.5 + 0.5 * vel)], [tick(r, 2500, 0.01), 0, 0.5 * vel]), hard));
const fieldSnare = snareOf(205, 0.8, 0.15, 1.2);
const rockSnare: Instrument = (r, m, d, vel) => {
  const dry = snareOf(188, 0.95, 0.19, 2)(r, m, d, vel);
  const [l] = reverb(dry, 0.42, { t60: 0.5, size: 0.8, damp: 5200, pre: 0.004 });
  return unit(mix(l, dry, 0, 1.6));
};
/** Le « tchhh » coupé net des années néon. */
const gatedSnare: Instrument = (r, m, d, vel) => {
  const dry = snareOf(176, 1, 0.2, 2)(r, m, d, vel);
  const [l] = reverb(dry, 0.36, { t60: 1.8, size: 1.1, damp: 6500, pre: 0.002 });
  return unit(gain(mix(gain(l, 1.8), dry, 0, 1), points([0, 1], [0.24, 0.75], [0.27, 0], [0.36, 0])));
};

const kick: Instrument = (r, _m, _d, vel) => unit(stack(0.34, [thump(190, 52, 0.3, 0.8), 0, 1], [slap(r, 2700, 0.8, 0.012), 0, 0.25 + 0.3 * vel]));
const synthKick: Instrument = (r) => unit(stack(0.4, [thump(240, 46, 0.36, 0.5), 0, 1], [tick(r, 2000, 0.006), 0, 0.25]));
const tom: Instrument = (r, m, _d, vel) => unit(drive(skin(r, mtof(m), 0.4, 1500, vel), 1.5));

const METAL = [2.0, 3.01, 4.16, 5.43, 6.79, 8.21];
const cymbal = (t60: number, above: number, attack: number): Instrument => (r) => {
  const n = t60 * 1.05;
  const out = filt(noise(n, r), 'hp', above, 0.7);
  for (const m of METAL) mix(out, osc(n, 612 * m * between(r, 0.99, 1.01), 'square', r()), 0, 0.13);
  return unit(perc(filt(out, 'hp', above, 0.8), attack, t60));
};
const hat = cymbal(0.055, 7600, 0.0008);
const openHat = cymbal(0.3, 6800, 0.0012);
const crash = cymbal(1.9, 3400, 0.004);
/** Montée de bruit avant un temps fort. */
const riser: Instrument = (r, _m, dur) => {
  const b = filt(noise(dur, r), 'bp', glide(500, 7800, dur), 1.3);
  return unit(gain(b, (t) => clamp(t / dur, 0, 1) ** 2.2));
};
const gong: Instrument = (r) => unit(mix(clang(r, 96, 2.6, 0.05), thump(120, 58, 0.5, 0.4), 0, 0.5));
const embers: Instrument = (r, _m, dur) => unit(filt(crackle(dur, r, drop(26, 26, 1)), 'bp', 2400, 0.7));
const theremin: Instrument = (r, m, dur) => unit(gate(fm(dur + 0.2, vib(r, mtof(m), 0.013, 6.1, 0.05), 1, 0.35), dur, 0.09, 0.18, 1));

export const INSTRUMENTS = {
  ocarina, flute, fife, aulos, shawm, bassoon, clarinet, horn, trumpet, wah,
  strings, spiccato, cello, lyre, lute, pizz, harpsichord,
  power: power(false), chug: power(true), lead, clean, bass,
  synthBass, arpSynth, pad, superLead, theremin,
  choirA: choir('a', 1), choirOu: choir('ou', 1), chant, didgeridoo, hurdy,
  marimba, glockenspiel, churchBell,
  skinLow: drum(0.5, 600), skinMid: drum(0.3, 1300), skinHigh: drum(0.2, 2100), taiko, timpani, doum, tek, shaker, clack, log, zill,
  tambourine, snap, brush, clap, fieldSnare, rockSnare, gatedSnare, kick, synthKick, tom, hat, openHat, crash, riser, gong, embers,
} satisfies Record<string, Instrument>;

export type InstrumentId = keyof typeof INSTRUMENTS;
