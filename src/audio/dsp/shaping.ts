import { type Buf, type Curve, type Pcm, SR, STEP, between, clamp, db, gain, len, rngOf, trace } from './core';

/** Façonnage : filtres, enveloppes, saturation, réverbération. Tout modifie le tampon reçu, sauf mention. */

export const peakOf = (b: Buf): number => {
  let p = 0;
  for (let i = 0; i < b.length; i++) p = Math.max(p, Math.abs(b[i]!));
  return p;
};

/**
 * Ramène la crête à 1. Un bruit filtré étroit sort vingt fois plus faible qu'un sinus : sans cette mise
 * à l'échelle, les gains des recettes ne voudraient rien dire.
 */
export function unit(b: Buf): Buf {
  const p = peakOf(b);
  return p > 1e-9 ? gain(b, 1 / p) : b;
}

export type FilterKind = 'lp' | 'hp' | 'bp' | 'notch';

/**
 * Filtre à variables d'état (Simper) : stable même quand la coupure bouge vite. bp = 0 dB à la résonance.
 * La sortie est un dosage fixe de l'entrée et des deux états, donc une seule boucle pour tous les types.
 */
export function filt(b: Buf, kind: FilterKind, freq: Curve, q = 0.707): Buf {
  const k = 1 / q;
  const m0 = kind === 'hp' || kind === 'notch' ? 1 : 0;
  const m1 = kind === 'lp' ? 0 : kind === 'bp' ? k : -k;
  const m2 = kind === 'lp' ? 1 : kind === 'hp' ? -1 : 0;
  const moving = typeof freq === 'function';
  const n = b.length;
  const block = moving ? STEP : n;
  let e1 = 0;
  let e2 = 0;
  for (let from = 0; from < n; from += block) {
    const f = moving ? freq(from / SR) : freq;
    const g = Math.tan((Math.PI * clamp(f, 12, SR * 0.47)) / SR);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const to = Math.min(n, from + block);
    for (let i = from; i < to; i++) {
      const x = b[i]!;
      const v3 = x - e2;
      const v1 = a1 * e1 + a2 * v3;
      const v2 = e2 + a2 * e1 + a3 * v3;
      e1 = 2 * v1 - e1;
      e2 = 2 * v2 - e2;
      b[i] = m0 * x + m1 * v1 + m2 * v2;
    }
  }
  return b;
}

/** Cloche d'égalisation : `amount` en dB autour de `freq`. */
export function eq(b: Buf, freq: number, amount: number, q = 0.9): Buf {
  const band = filt(b.slice(), 'bp', freq, q);
  const k = db(amount) - 1;
  for (let i = 0; i < b.length; i++) b[i]! += k * band[i]!;
  return b;
}

/**
 * Passe-haut du premier ordre : retire la composante continue sans toucher au reste. Pour une boucle,
 * `lead` échantillons de sa fin servent d'élan au filtre, et la couture reste invisible.
 */
export function dcBlock(b: Buf, freq = 16, lead = 0): Buf {
  const k = Math.exp((-2 * Math.PI * freq) / SR);
  const n = b.length;
  let x1 = 0;
  let y1 = 0;
  for (let i = n - lead; i < n; i++) {
    y1 = b[i]! - x1 + k * y1;
    x1 = b[i]!;
  }
  for (let i = 0; i < n; i++) {
    const x = b[i]!;
    y1 = x - x1 + k * y1;
    x1 = x;
    b[i] = y1;
  }
  return b;
}

/** Enveloppe de percussion : montée en `attack` s, chute exponentielle jusqu'à -60 dB en `t60` s. */
export function perc(b: Buf, attack: number, t60: number): Buf {
  const na = Math.max(1, Math.round(attack * SR));
  const k = Math.exp(-6.9078 / (t60 * SR));
  let e = 1;
  for (let i = 0; i < b.length; i++) {
    if (i < na) b[i]! *= i / na;
    else {
      b[i]! *= e;
      e *= k;
    }
  }
  return b;
}

/** Enveloppe tenue : montée, maintien, relâchement (note de musique, souffle). */
export function hold(b: Buf, attack: number, release: number): Buf {
  const dur = b.length / SR;
  return gain(b, (t) => {
    const x = Math.min(clamp(t / attack, 0, 1), clamp((dur - t) / release, 0, 1));
    return x * x * (3 - 2 * x);
  });
}

/** Saturation douce (tanh approché). `amount` 1 = réchauffe, 6 = broie. `bias` ajoute des harmoniques paires. */
export function drive(b: Buf, amount: number, bias = 0): Buf {
  const sat = (v: number): number => {
    const x = clamp(v, -3, 3);
    return (x * (27 + x * x)) / (27 + 9 * x * x);
  };
  const zero = sat(bias);
  const top = 1 / sat(amount);
  for (let i = 0; i < b.length; i++) b[i] = (sat(b[i]! * amount + bias) - zero) * top;
  // Une saturation asymétrique décale le signal d'un seul côté
  return bias === 0 ? b : dcBlock(b, 12);
}

/** Réduction de définition : `bits` de résolution, un échantillon sur `skip`. */
export function crush(b: Buf, bits: number, skip: number): Buf {
  const q = 2 ** (bits - 1);
  let held = 0;
  for (let i = 0; i < b.length; i++) {
    if (i % skip === 0) held = Math.round(b[i]! * q) / q;
    b[i] = held;
  }
  return b;
}

/** Modulation d'amplitude : 0 = rien, 1 = extinction complète à chaque période. */
export function tremolo(b: Buf, rate: Curve, depth: number, phase = 0): Buf {
  const f = trace(rate, b.length);
  let p = phase;
  for (let i = 0; i < b.length; i++) {
    b[i]! *= 1 - depth * (0.5 + 0.5 * Math.cos(2 * Math.PI * p));
    p += f[i]! / SR;
  }
  return b;
}

/** Répétitions assourdies. Rend un nouveau tampon, plus long. */
export function echo(b: Buf, time: number, feedback: number, damp: number, repeats: number): Buf {
  const d = len(time);
  const out = new Float32Array(b.length + d * repeats);
  out.set(b);
  let src = b.slice();
  for (let r = 1; r <= repeats; r++) {
    src = gain(filt(src, 'lp', damp), feedback);
    for (let i = 0; i < src.length; i++) out[i + d * r]! += src[i]!;
  }
  return out;
}

export interface Room {
  t60: number;
  /** 0.3 = plaque, 1 = salle, 2 = canyon. */
  size?: number;
  damp?: number;
  pre?: number;
}

const LINES = [1031, 1327, 1523, 1801, 2053, 2311, 2543, 2903];

/**
 * Réverbération à huit lignes à retard bouclées par une matrice de Householder.
 * Rend le son MOUILLÉ seul, en stéréo, sur `dur` secondes.
 * Calcul par blocs plus courts que la plus courte des lignes : chaque ligne se lit alors d'une traite.
 */
export function reverb(b: Buf, dur: number, o: Room): [Buf, Buf] {
  const n = len(dur);
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const size = o.size ?? 1;
  const pre = Math.round((o.pre ?? 0.008) * SR);
  const lines = LINES.map((d) => new Float32Array(Math.max(160, Math.round(d * size))));
  const fb = lines.map((d) => Math.exp((-6.9078 * d.length) / (o.t60 * SR)));
  const pos = lines.map(() => 0);
  const low = lines.map(() => 0);
  const k = 1 - Math.exp((-2 * Math.PI * (o.damp ?? 5000)) / SR);
  const BLOCK = 128;
  const taps = lines.map(() => new Float32Array(BLOCK));
  const sum = new Float32Array(BLOCK);
  const fed = new Float32Array(BLOCK);
  for (let at = 0; at < n; at += BLOCK) {
    const m = Math.min(BLOCK, n - at);
    sum.fill(0);
    for (let i = 0; i < m; i++) {
      const j = at + i - pre;
      fed[i] = j >= 0 && j < b.length ? b[j]! * 0.35 : 0;
    }
    for (let q = 0; q < 8; q++) {
      const line = lines[q]!;
      const tap = taps[q]!;
      const g = fb[q]!;
      const size8 = line.length;
      let p = pos[q]!;
      let z = low[q]!;
      for (let i = 0; i < m; i++) {
        z += k * (line[p]! - z);
        const y = z * g;
        tap[i] = y;
        sum[i]! += y;
        p = p + 1 === size8 ? 0 : p + 1;
      }
      low[q] = z;
    }
    for (let q = 0; q < 8; q++) {
      const line = lines[q]!;
      const tap = taps[q]!;
      const out = q & 1 ? r : l;
      const sign = q & 2 ? -1 : 1;
      const feed = q & 1 ? -1 : 1;
      const size8 = line.length;
      let p = pos[q]!;
      for (let i = 0; i < m; i++) {
        const y = tap[i]!;
        line[p] = y - sum[i]! * 0.25 + fed[i]! * feed;
        out[at + i]! += sign * y;
        p = p + 1 === size8 ? 0 : p + 1;
      }
      pos[q] = p;
    }
  }
  return [l, r];
}

/** Élargit un son mono : le son sec au centre, sa salle sur les côtés. `tail` = secondes ajoutées à la fin. */
export function widen(b: Buf, tail: number, wet: number, o: Room): [Buf, Buf] {
  const [l, r] = reverb(b, b.length / SR + tail, o);
  for (let i = 0; i < l.length; i++) {
    const dry = i < b.length ? b[i]! : 0;
    l[i] = dry + l[i]! * wet;
    r[i] = dry + r[i]! * wet;
  }
  return [l, r];
}

/** Queue de réverbération mono ajoutée au son ; rend un tampon allongé de `tail` secondes. */
export function space(b: Buf, tail: number, wet: number, o: Room): Buf {
  const dur = b.length / SR + tail;
  const [l, r] = reverb(b, dur, o);
  for (let i = 0; i < l.length; i++) l[i] = (l[i]! + r[i]!) * wet * 0.7 + (i < b.length ? b[i]! : 0);
  return l;
}

/**
 * Réponse impulsionnelle d'un champ de bataille : quelques échos nets (falaises, murs), puis une queue
 * de bruit de plus en plus sourde. Sert au convolueur partagé du mélangeur.
 */
export function battlefieldImpulse(dur: number): [Buf, Buf] {
  const r = rngOf('canyon');
  const side = (): Buf => {
    const out = new Float32Array(len(dur));
    for (let i = 0; i < out.length; i++) out[i] = (r() * 2 - 1) * Math.exp((-6.9 * i) / (dur * 0.8 * SR));
    filt(out, 'lp', (t) => 900 + 5200 * Math.exp(-t * 7));
    filt(out, 'hp', 170);
    gain(out, (t) => clamp((t - 0.012) / 0.05, 0, 1) * 0.5);
    for (let e = 0; e < 7; e++) {
      const at = len(between(r, 0.011, 0.13));
      const g = (r() < 0.5 ? -1 : 1) * between(r, 0.25, 0.6);
      for (let i = 0; i < 24; i++) out[at + i]! += g * (1 - i / 24) * 0.6;
    }
    return out;
  };
  return [side(), side()];
}

/* ───────────────────────── Finition ───────────────────────── */

/** Pondération proche de l'oreille : graves atténués, présence renforcée. Rend une copie. */
function weighted(b: Buf): Buf {
  const w = filt(b.slice(), 'hp', 110, 0.6);
  const high = filt(b.slice(), 'hp', 2200, 0.7);
  for (let i = 0; i < w.length; i++) w[i]! += 0.6 * high[i]!;
  return w;
}

/** Force ressentie : niveau efficace pondéré le plus fort sur une fenêtre de 50 ms. */
export function loudness(b: Buf): number {
  const w = weighted(b);
  const win = Math.min(w.length, len(0.05));
  let sum = 0;
  let best = 0;
  for (let i = 0; i < w.length; i++) {
    sum += w[i]! * w[i]!;
    if (i >= win) sum -= w[i - win]! * w[i - win]!;
    best = Math.max(best, sum);
  }
  return Math.sqrt(best / len(0.05));
}

/** Son prêt pour la banque. `apex` = instant le plus fort (s), pour caler un élan sur la fin d'un geste. */
export interface Finished {
  channels: Buf[];
  apex: number;
}

/**
 * Finition d'un bruitage : sans composante continue, sans silence inutile à la fin, bords à zéro, force
 * ressentie égale à `loud` (dB), crêtes arrondies sous 0,97.
 */
export function finish(p: Pcm, loud = -14): Finished {
  const chans = Array.isArray(p) ? p : [p];
  chans.forEach((c) => dcBlock(c));
  const top = Math.max(...chans.map(peakOf), 1e-6);
  let end = 0;
  for (const c of chans) for (let i = c.length - 1; i > end; i--) if (Math.abs(c[i]!) > top * 0.0015) end = i;
  const n = Math.min(chans[0]!.length, end + len(0.004));
  const g = db(loud) / Math.max(1e-6, ...chans.map((c) => loudness(c.subarray(0, n))));
  const channels = chans.map((c) => {
    const out = c.slice(0, n);
    // Au-delà de 0,7 la crête est pliée : le son garde sa force sans jamais écrêter.
    for (let i = 0; i < n; i++) {
      const x = out[i]! * g;
      const a = Math.abs(x);
      out[i] = a <= 0.7 ? x : Math.sign(x) * (0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27));
    }
    const fi = Math.min(n, len(0.0006));
    for (let i = 0; i < fi; i++) out[i]! *= i / fi;
    const fo = Math.min(n, len(0.008));
    for (let i = 0; i < fo; i++) out[n - 1 - i]! *= i / fo;
    return out;
  });
  return { channels, apex: apexOf(channels[0]!) };
}

/** Milieu de la fenêtre de 12 ms la plus énergique. */
function apexOf(b: Buf): number {
  const win = Math.min(b.length, len(0.012));
  let sum = 0;
  let best = 0;
  let at = 0;
  for (let i = 0; i < b.length; i++) {
    sum += b[i]! * b[i]!;
    if (i >= win) sum -= b[i - win]! * b[i - win]!;
    if (sum > best) {
      best = sum;
      at = i;
    }
  }
  return Math.max(0, at - win / 2) / SR;
}
