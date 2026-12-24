import {
  type Atlas, type Pen, type Piece, type Pt, BLUE, CREAM, CYAN, GREEN, INK, KRAFT, LIME, ORANGE, RED, VIOLET, WHITE, YELLOW,
  buildAtlas, burst, cloud, cut, dice, disc, drawn, letters, piece, poly, standing, star, strip,
} from './paper';

/**
 * Remplaçants dessinés pour les planches absentes : même contenu, même ordre et même échelle que tools/art/catalog.mjs
 * et tools/art/pack.py, pour que le reste des effets n'ait pas à savoir d'où vient l'image.
 */

const HOT = [RED, ORANGE, YELLOW, WHITE];
const GREY = '#a9a4ab';
const BROWN = '#8a6242';
const STONE = '#9a9ca3';
const STEEL = '#c3cad4';

const rough = (R: number, n: number, seed: number, sy = 1): Path2D => {
  const rnd = dice(seed);
  return poly(Array.from({ length: n }, (_, i): Pt => {
    const a = (i * Math.PI * 2) / n;
    const d = R * (0.8 + 0.2 * rnd());
    return [Math.cos(a) * d, Math.sin(a) * d * sy];
  }));
};
const at = (g: Pen, x: number, y: number, turn: number, draw: () => void): void => {
  g.save();
  g.translate(x, y);
  g.rotate(turn);
  draw();
  g.restore();
};
const chip = (seed: number, R: number): Path2D => rough(R, 5, seed, 0.75);

/* ───────── Explosions, fumée, impacts ───────── */

function puff(g: Pen, R: number, seed: number, tones: readonly string[] = [GREY, '#d8d3cd', '#efe9df']): void {
  const rnd = dice(seed);
  cut(g, cloud(9, R, { seed, sy: 0.92 }), tones[0]!);
  for (let i = 0; i < 4; i++) {
    const a = rnd() * Math.PI * 2;
    cut(g, cloud(7, R * (0.36 + 0.16 * rnd()), { seed: seed + i, x: Math.cos(a) * R * 0.36, y: Math.sin(a) * R * 0.34 }), tones[1 + (i % 2)]!, { lift: R * 0.05 });
  }
}
function scatter(g: Pen, n: number, from: number, to: number, seed: number, colors: readonly string[], size: number): void {
  const rnd = dice(seed);
  for (let i = 0; i < n; i++) {
    const a = ((i + rnd() * 0.7) * Math.PI * 2) / n;
    const d = from + (to - from) * rnd();
    at(g, Math.cos(a) * d, Math.sin(a) * d, rnd() * 6, () => cut(g, chip(seed + i, size * (0.6 + 0.6 * rnd())), colors[i % colors.length]!));
  }
}
const explosion: Piece[] = [
  piece(90, 90, (g) => burst(g, 8, 42, [YELLOW, WHITE], { seed: 2 })),
  piece(180, 180, (g) => burst(g, 10, 86, [ORANGE, YELLOW, WHITE], { seed: 5 })),
  piece(256, 256, (g) => burst(g, 12, 124, HOT, { seed: 8 })),
  piece(300, 300, (g) => {
    burst(g, 14, 146, HOT, { seed: 13, jitter: 0.3 });
    scatter(g, 12, 100, 138, 4, [INK, '#3a2b3f'], 11);
  }),
  piece(290, 280, (g) => {
    for (let i = 0; i < 7; i++) at(g, Math.cos(i * 0.9) * 82, Math.sin(i * 0.9) * 78, 0, () => puff(g, 48, i + 3, [BROWN, '#b98f68', '#d8b58d']));
    burst(g, 9, 92, HOT, { seed: 21, jitter: 0.36 });
  }),
  piece(290, 280, (g) => {
    for (let i = 0; i < 9; i++) at(g, Math.cos(i * 0.7) * 88, Math.sin(i * 0.7) * 82, 0, () => puff(g, 44, i + 23, [BROWN, '#b08a66', '#cfae8a']));
    puff(g, 58, 41, [BROWN, '#a8815d', '#c9a47d']);
  }),
  piece(270, 260, (g) => {
    for (let i = 0; i < 7; i++) at(g, Math.cos(i * 0.9 + 0.4) * 92, Math.sin(i * 0.9 + 0.4) * 84, 0, () => puff(g, 27, i + 63, ['#a68c75', '#c9b49e', '#e2d3c0']));
  }),
  piece(250, 240, (g) => scatter(g, 13, 60, 112, 9, [KRAFT, GREY, ORANGE, INK], 9)),
];
const smoke: Piece[] = [74, 71, 62, 57, 53, 44, 33, 22].map((R, i) => piece(R * 2.2, R * 2.2, (g) => puff(g, R, 31 + i * 7)));
const impact: Piece[] = Array.from({ length: 12 }, (_, i) =>
  piece(142, 142, (g) => burst(g, [8, 9, 14, 11, 10, 8, 12, 14, 10, 13, 9, 12][i]!, 68, i === 11 ? [YELLOW, RED, ORANGE, WHITE] : HOT, {
    seed: 100 + i * 9, jitter: 0.14 + (i % 4) * 0.07, ...(i === 5 ? { sx: 1.05, sy: 1.05 } : {}),
  })));

/* ───────── Mots ───────── */

const BANGERS = (size: number): string => `400 ${size}px Bangers, "Protest Strike", sans-serif`;
const word = (text: string, w: number, h: number, back: readonly string[], fill: string, edge: string, seed: number): Piece =>
  piece(w, h, (g) => {
    const spikes = (k: number): StarLike => ({ n: 13, R: (w / 2 - 3) * k, sy: (h / w) * 1.02 });
    back.forEach((c, i) => {
      const s = spikes(1 - i * 0.2);
      cut(g, star(s.n, s.R, s.R * 0.66, { seed: seed + i, sy: s.sy, jitter: 0.24 }), c, { lift: i === 0 ? 0 : 3 });
    });
    const size = Math.min(h * 0.46, ((w * 0.86) / text.length) * 1.95);
    at(g, 0, 0, -0.09, () => void letters(g, text, BANGERS(size), size, fill, edge, { seed, edge: size * 0.1 }));
  });
interface StarLike { n: number; R: number; sy: number }
const words: Piece[] = [
  word('BAM!', 184, 160, [RED, YELLOW], YELLOW, '#c33a16', 3),
  word('CLANG!', 190, 150, [BLUE, YELLOW], '#dfe4ea', '#1f8c9c', 6),
  word('PAF!', 184, 160, ['#d63b83', YELLOW], '#d63b83', CREAM, 9),
  word('BOUM!', 178, 156, ['#8c3b1c', ORANGE, YELLOW], RED, '#6d1f12', 12),
  word('CRAC!', 186, 150, [VIOLET, LIME], GREEN, '#57307f', 15),
  word('SPLOTCH!', 190, 156, [GREEN, LIME], '#1f8c9c', YELLOW, 18),
  word('ZAP!', 180, 160, [VIOLET, ORANGE], YELLOW, '#d63b83', 21),
  word('VLAN!', 190, 146, [RED, ORANGE], BLUE, YELLOW, 24),
  word('TCHAK!', 190, 150, [RED, KRAFT], YELLOW, '#1f8c9c', 27),
  word('BING!', 184, 156, [ORANGE, YELLOW], '#1f8c9c', ORANGE, 30),
  word('OUILLE!', 188, 152, ['#d63b83', YELLOW], ORANGE, VIOLET, 33),
  word('POUF!', 184, 152, ['#7fb8d8', CREAM], '#ee87ac', '#c2356b', 36),
];
const words2: Piece[] = [
  word('CRITIQUE!', 230, 150, [RED, YELLOW], RED, CREAM, 41),
  word('CRITICAL!', 230, 150, [RED, YELLOW], RED, CREAM, 41),
  word('ESQUIVE!', 220, 138, [BLUE, CREAM], BLUE, YELLOW, 44),
  word('DODGE!', 210, 138, [BLUE, CREAM], BLUE, YELLOW, 44),
  word('PARADE!', 220, 138, ['#5b6472', STEEL], YELLOW, INK, 47),
  word('PARRY!', 210, 138, ['#5b6472', STEEL], YELLOW, INK, 47),
  word('NIVEAU +1', 230, 140, [VIOLET, YELLOW], VIOLET, CREAM, 50),
  word('LEVEL UP!', 230, 140, [VIOLET, YELLOW], VIOLET, CREAM, 50),
  word('K.O.!', 200, 150, [INK, RED], CREAM, INK, 53),
];

/* ───────── Confettis, débris, coups ───────── */

const confetti: Piece[] = Array.from({ length: 12 }, (_, i) => {
  const w = 56 + i * 8.4;
  return piece(w, w * 0.66, (g) => {
    const rnd = dice(200 + i);
    for (let k = 0; k < 7 + i * 2; k++) {
      const d = rnd() ** 0.7;
      const a = (rnd() - 0.5) * 1.1;
      at(g, -w * 0.42 + Math.cos(a) * d * w * 0.82, Math.sin(a) * d * w * 0.52, rnd() * 6, () =>
        cut(g, k % 4 === 0 ? drawn('M-9 -2C-5 -8 -1 6 3 -1C6 -5 8 2 9 4C6 8 3 1 1 4C-2 9 -6 -2 -9 -2Z') : chip(k + i * 31, 3 + rnd() * 5), k % 3 ? RED : '#a81f22'));
    }
  });
});

const gear = (R: number): Path2D => {
  const pts: Pt[] = [];
  for (let i = 0; i < 9; i++) for (const [o, d] of [[0, 1], [0.32, 1], [0.38, 0.76], [0.94, 0.76]] as const) {
    const a = ((i + o) * Math.PI * 2) / 9;
    pts.push([Math.cos(a) * R * d, Math.sin(a) * R * d]);
  }
  return poly(pts);
};
const BONE = 'M-15 -3C-21 -10 -26 -2 -21 0C-26 2 -21 10 -15 3L15 3C21 10 26 2 21 0C26 -2 21 -10 15 -3Z';
/** Dans l'ordre de la planche livrée, qui n'est pas tout à fait celui de sa description. */
const debris: Piece[] = [
  piece(42, 42, (g) => (cut(g, chip(3, 20), KRAFT, { margin: 1.4 }), cut(g, chip(9, 12), '#c99a63', { lift: 1 }))),
  piece(46, 34, (g) => {
    at(g, 0, 0, 0.5, () => cut(g, poly([[-22, -4], [12, -5], [22, 0], [8, 5], [-20, 4]]), '#8a5a30'));
    at(g, 0, 0, -0.5, () => cut(g, poly([[-22, 0], [-6, -5], [21, -3], [12, 5], [-18, 4]]), '#b07a45', { lift: 1 }));
  }),
  piece(26, 34, (g) => {
    cut(g, poly([[-2, 0], [2, 0], [6, 16], [0, 6], [-6, 16]]), '#b98a2c');
    cut(g, disc(10, 0, -5, 0.7), '#e2b13c', { lift: 1 });
  }),
  piece(42, 42, (g) => (cut(g, gear(20), '#c98a3a'), cut(g, disc(7), '#6d4617', { lift: 1 }))),
  piece(40, 40, (g) => at(g, 0, 0, -0.9, () => {
    cut(g, strip(30, 9, 5, -14), '#8f98a6');
    cut(g, poly([[8, -9], [16, -9], [16, 9], [8, 9]]), '#a8683f', { lift: 1 });
  })),
  piece(44, 44, (g) => at(g, 0, 0, -0.8, () => (g.scale(0.92, 1.1), cut(g, drawn(BONE), '#efe6d2', { margin: 1 })))),
  piece(26, 38, (g) => (g.scale(1.5, 1.5), cut(g, drawn('M-8 -10C-2 -13 2 -13 8 -10C10 -2 5 0 4 11C1 11 1 3 0 3C-1 3 -1 11 -4 11C-5 0 -10 -2 -8 -10Z'), WHITE, { margin: 1 }))),
  piece(42, 38, (g) => cut(g, drawn('M-14 -17L2 -17L4 1C12 3 19 6 19 15L-15 15Z'), '#6b4326', { margin: 1.4 })),
  piece(44, 34, (g) => {
    cut(g, drawn('M-19 9C-19 -19 19 -19 19 9Z'), '#7f8896', { margin: 1.4 });
    cut(g, strip(42, 6, 4, -21, 7), '#596170', { lift: 1 });
  }),
  piece(26, 42, (g) => {
    g.lineWidth = 3.6;
    g.strokeStyle = STEEL;
    g.stroke(drawn('M-9 -18L9 -13L-9 -8L9 -3L-9 2L9 7L-9 12L9 17'));
  }),
  piece(42, 36, (g) => (cut(g, rough(20, 8, 5, 0.86), '#7f8188'), cut(g, rough(12, 6, 25, 0.8), STONE, { lift: 1 }))),
  piece(42, 40, (g) => at(g, 0, 0, -0.7, () => cut(g, drawn('M-20 -3L-4 -4L4 -1L14 -3L14 -9L20 -8L20 9L14 9L14 3L4 5L-4 2Z'), '#8d6a55'))),
  piece(42, 42, (g) => at(g, 0, 0, -0.8, () => (cut(g, drawn('M-22 1C-10 -11 12 -10 23 0C12 10 -8 9 -14 5L-22 4Z'), CREAM), cut(g, drawn('M10 -7C16 -6 20 -3 23 0C18 5 14 6 9 7Z'), '#33476b', { lift: 0.8 })))),
  piece(40, 40, (g) => (cut(g, rough(19, 11, 8), CREAM), cut(g, rough(12, 7, 19), '#dcd6cc', { lift: 1 }), cut(g, rough(6, 5, 23), WHITE, { lift: 1 }))),
  piece(46, 40, (g) => at(g, 0, 0, -0.7, () => {
    for (let i = 0; i < 4; i++) cut(g, poly([[-9 + i * 6, -9 + i], [-6 + i * 6, -9 + i], [-4 + i * 6, 9 - i], [-7 + i * 6, 9 - i]]), CREAM);
    cut(g, strip(32, 3.4, 3, -16), CREAM);
    cut(g, poly([[10, -8], [23, 0], [10, 8]]), CREAM);
    cut(g, poly([[-14, 0], [-23, -8], [-20, 0], [-23, 8]]), CREAM);
  })),
  piece(40, 40, (g) => at(g, 0, 0, -0.8, () => {
    cut(g, strip(26, 4.6, 3, -18), '#b98a2c');
    cut(g, drawn('M4 0A9 9 0 1 1 22 0A9 9 0 1 1 4 0Z'), '#b98a2c');
    cut(g, disc(4.4, 13), '#5a3f10', { lift: 0.6 });
    cut(g, poly([[-18, 1], [-10, 1], [-10, 8], [-13, 5], [-18, 8]]), '#b98a2c');
  })),
  piece(40, 40, (g) => (cut(g, gear(19), '#a3a9b3'), cut(g, disc(10), '#5b616c', { lift: 1 }))),
  piece(46, 46, (g) => at(g, 0, 0, -0.75, () => {
    cut(g, strip(18, 3, 3, -24, 0), '#a06a3a');
    cut(g, strip(18, 3, 5, 2, -4), '#a06a3a');
    cut(g, poly([[18, -8], [28, -2], [18, 4]]), STEEL);
    cut(g, poly([[-26, -5], [-16, 0], [-26, 7], [-23, 1]]), RED);
  })),
  piece(36, 42, (g) => (cut(g, poly([[-14, -8], [12, -8], [12, 19], [-14, 19]]), '#a3a9b3', { margin: 1 }), cut(g, disc(9, 8, -13, 0.7), STEEL, { lift: 1 }))),
  piece(42, 42, (g) => (cut(g, chip(41, 20), '#b0574a', { margin: 1 }), cut(g, chip(47, 11), '#c98a5a', { lift: 1 }))),
];

const slash: Piece[] = Array.from({ length: 8 }, (_, i) => {
  const w = 150 + (i % 3) * 10;
  const thick = 0.62 + (i % 4) * 0.09;
  return piece(w, w * 0.92, (g) => {
    const a = w * 0.47;
    cut(g, drawn(`M${-a} ${-a * 0.72}Q${a * 0.72} ${-a * 0.66} ${a} ${a * 0.8}Q${a * (thick - 0.32)} ${-a * (thick - 0.5)} ${-a} ${-a * 0.72}Z`), WHITE);
    cut(g, drawn(`M${-a * 0.6} ${-a * 0.6}Q${a * 0.6} ${-a * 0.5} ${a * 0.86} ${a * 0.5}Q${a * 0.42} ${-a * 0.24} ${-a * 0.6} ${-a * 0.6}Z`), '#ffe9a0', { lift: 1.6 });
  });
});

const muzzle: Piece[] = Array.from({ length: 8 }, (_, i) => {
  const w = 36 + i * 10.4;
  return piece(w, w * 0.74, (g) => {
    const rnd = dice(400 + i);
    [RED, ORANGE, YELLOW, WHITE].forEach((c, k) => {
      const f = 1 - k * 0.22;
      const h = w * 0.35 * f;
      const L = w * f;
      const x = -w / 2;
      cut(g, poly([[x, -h * 0.16], [x + L * 0.34, -h * (0.9 + rnd() * 0.2)], [x + L * 0.44, -h * 0.42], [x + L * 0.8, -h * 0.72], [x + L * 0.72, -h * 0.22], [x + L, 0],
        [x + L * 0.72, h * 0.22], [x + L * 0.8, h * 0.72], [x + L * 0.44, h * 0.42], [x + L * 0.34, h * (0.9 + rnd() * 0.2)], [x, h * 0.16]]), c, { lift: k ? 1.4 : 0 });
    });
  });
});

const flames: Piece[] = [66, 79, 88, 90, 90, 80, 70, 64].map((h, i) =>
  standing(62, h + 2, (g) => {
    const lean = Math.sin((i / 8) * Math.PI * 2) * 7;
    [[1, RED], [0.7, ORANGE], [0.44, YELLOW]].forEach(([f, c], k) => {
      const s = f as number;
      const H = h * s;
      const W = 29 * s;
      cut(g, drawn(`M0 0C${-W * 1.2} 0 ${-W * 1.15} ${-H * 0.42} ${-W * 0.62} ${-H * 0.62}C${-W * 0.5} ${-H * 0.46} ${-W * 0.3} ${-H * 0.5} ${-W * 0.26} ${-H * 0.6}C${-W * 0.2} ${-H * 0.8} ${lean * s - 4} ${-H * 0.86} ${lean * s} ${-H}C${W * 0.36} ${-H * 0.84} ${W * 0.3} ${-H * 0.62} ${W * 0.42} ${-H * 0.52}C${W * 0.6} ${-H * 0.56} ${W * 0.66} ${-H * 0.66} ${W * 0.7} ${-H * 0.74}C${W * 1.16} ${-H * 0.4} ${W * 1.1} 0 0 0Z`), c as string, { lift: k ? 1.6 : 0 });
    });
  }));

/* ───────── Magie et sol ───────── */

const spiral = (g: Pen, R: number, turns: number, color: string, w: number): void => {
  g.lineCap = 'round';
  g.strokeStyle = color;
  g.lineWidth = w;
  g.beginPath();
  for (let i = 0; i <= 60; i++) {
    const a = (i / 60) * Math.PI * 2 * turns;
    const d = (i / 60) * R;
    if (i === 0) g.moveTo(0, 0);
    else g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  g.stroke();
};
const ghost = (g: Pen, k: number, c: string): void => {
  g.scale(k, k);
  cut(g, drawn('M-20 34C-26 0 -22 -36 4 -36C28 -36 28 -8 24 10C22 24 30 30 36 32C24 40 14 34 10 28C6 38 -2 38 -6 30C-10 38 -16 40 -20 34Z'), c);
  for (const x of [-5, 12]) cut(g, disc(5, x, -13, 1.25), INK);
  cut(g, disc(4, 4, 2, 1.4), INK);
};
const boltPath = (f: number): Path2D => poly([[-8 * f, -56], [22, -56], [4, -12], [24, -14], [-20, 56], [-4, 6], [-26 * f, 8]]);
const magic: Piece[] = [
  piece(110, 110, (g) => {
    for (let i = 0; i < 9; i++) at(g, Math.cos(i * 0.72) * (16 + i * 4), Math.sin(i * 0.72) * (16 + i * 4), i * 0.72 + 1.4, () => cut(g, drawn('M-14 0Q-3 -9 14 0Q-3 9 -14 0Z'), i % 2 ? '#8fce5a' : '#4fae3f', { lift: 1 }));
  }),
  piece(120, 120, (g) => burst(g, 12, 59, ['#e09a18', YELLOW, '#fff0b4'], { seed: 7 })),
  piece(120, 120, (g) => {
    g.globalAlpha = 0.6;
    cut(g, disc(58), '#8fdcf2', { margin: 0 });
    g.globalAlpha = 1;
    g.lineWidth = 5;
    g.strokeStyle = '#2f9fd0';
    g.stroke(disc(55));
    g.strokeStyle = CREAM;
    g.stroke(drawn('M-38 -20A44 44 0 0 1 -12 -40'));
  }),
  piece(60, 118, (g) => (cut(g, boltPath(1), CYAN, { margin: 2 }), g.scale(0.6, 0.72), cut(g, boltPath(1), '#d6fbff', { lift: 1.6 }))),
  piece(60, 118, (g) => (g.scale(-1, 1), cut(g, boltPath(0.6), CYAN, { margin: 2 }), g.scale(0.6, 0.72), cut(g, boltPath(0.6), '#d6fbff', { lift: 1.6 }))),
  piece(118, 100, (g) => {
    puff(g, 47, 12, ['#4c8f3a', '#7cc04a', '#b9dc5e']);
    for (const [x, y, r] of [[-22, -10, 10], [14, 14, 13], [22, -18, 8]] as const) cut(g, disc(r, x, y), '#d8f08a', { lift: 1.4 });
  }),
  piece(80, 100, (g) => ghost(g, 1.15, '#bfeccb')),
  piece(110, 110, (g) => {
    puff(g, 50, 77, [INK, '#3a2b4a', '#55416b']);
    for (const x of [-13, 13]) cut(g, disc(9, x, -4, 1.2), CREAM);
    cut(g, poly([[-3, 14], [3, 14], [0, 6]]), CREAM);
  }),
  piece(120, 120, (g) => burst(g, 9, 58, ['#3f8fd0', '#8fd6f2', WHITE], { seed: 88, jitter: 0.3 })),
  piece(116, 80, (g) => {
    for (let i = 0; i < 5; i++) at(g, Math.cos(i * 1.257) * 40, Math.sin(i * 1.257) * 22, i, () => cut(g, star(5, 15, 7, { jitter: 0 }), YELLOW, { margin: 2 }));
  }),
  piece(118, 74, (g) => {
    for (const s of [-1, 1]) at(g, 0, 0, 0, () => {
      g.scale(s, 1);
      for (let i = 0; i < 4; i++) cut(g, drawn(`M4 ${-4 + i * 7}C22 ${-34 + i * 13} 46 ${-34 + i * 13} ${58 - i * 9} ${-28 + i * 14}C${44 - i * 7} ${-8 + i * 11} 24 ${6 + i * 7} 4 ${8 + i * 6}Z`), WHITE, { lift: 1.6 });
    });
  }),
  piece(80, 100, (g) => cut(g, poly([[0, -46], [36, -4], [16, -4], [16, 44], [-16, 44], [-16, -4], [-36, -4]]), YELLOW, { margin: 3 })),
  piece(90, 90, (g) => {
    for (let i = 0; i < 4; i++) at(g, 0, 0, (i * Math.PI) / 2, () => cut(g, drawn('M8 -38C10 -20 20 -10 38 -8C24 -2 8 -10 8 -38Z'), RED, { margin: 3 }));
  }),
  piece(100, 70, (g) => cut(g, drawn('M-46 -26L38 -26L38 -14C22 -12 14 -6 12 6L26 18L26 28L-26 28L-26 18L-12 6C-16 -8 -32 -12 -46 -26Z'), '#7d8794', { margin: 3 })),
  piece(100, 100, (g) => (spiral(g, 44, 3, CREAM, 12), spiral(g, 44, 3, VIOLET, 6))),
  piece(120, 120, (g) => {
    for (const [w, c] of [[13, '#1c74c9'], [8, CYAN], [3, WHITE]] as const) {
      g.lineWidth = w;
      g.strokeStyle = c;
      g.stroke(disc(51));
    }
  }),
];

const decal = (h: number, draw: (g: Pen) => void): Piece => piece(260, h, draw);
const cracks = (g: Pen, n: number, R: number, seed: number, sy: number): void => {
  const rnd = dice(seed);
  for (let i = 0; i < n; i++) {
    const a = ((i + rnd() * 0.5) * Math.PI * 2) / n;
    const d = R * (0.62 + 0.38 * rnd());
    const b = a + 0.16;
    cut(g, poly([[Math.cos(a - 0.12) * R * 0.2, Math.sin(a - 0.12) * R * 0.2 * sy], [Math.cos(b) * d * 0.55, Math.sin(b) * d * 0.55 * sy], [Math.cos(a) * d, Math.sin(a) * d * sy], [Math.cos(a + 0.05) * d * 0.5, Math.sin(a + 0.05) * d * 0.5 * sy], [Math.cos(a + 0.2) * R * 0.2, Math.sin(a + 0.2) * R * 0.2 * sy]]), '#3a2a2c');
  }
};
const ground: Piece[] = [
  decal(104, (g) => {
    cracks(g, 11, 126, 6, 0.38);
    cut(g, rough(82, 13, 4, 0.38), '#8a6242');
    cut(g, rough(62, 11, 7, 0.34), '#4b3430', { lift: 2 });
  }),
  decal(100, (g) => (cut(g, rough(126, 19, 14, 0.37), '#a87a48'), cut(g, rough(110, 17, 15, 0.35), '#5b3a26', { lift: 1 }), cut(g, rough(92, 15, 16, 0.34), '#241823', { lift: 1 }))),
  decal(100, (g) => {
    cut(g, cloud(11, 126, { seed: 5, sy: 0.37, depth: 0.14 }), '#3f7f34');
    cut(g, cloud(9, 100, { seed: 6, sy: 0.35, depth: 0.14 }), '#7cb93f', { lift: 2 });
    for (const [x, y, r] of [[-46, 4, 12], [20, -10, 9], [52, 10, 14]] as const) cut(g, disc(r, x, y, 0.55), '#c9e25a', { lift: 1 });
  }),
  decal(92, (g) => (cut(g, cloud(9, 124, { seed: 33, sy: 0.35, depth: 0.12 }), '#241b2b'), cut(g, cloud(7, 60, { seed: 34, sy: 0.24, depth: 0.12, x: -20, y: -6 }), '#4b3f5c', { lift: 1 }))),
  decal(84, (g) => cracks(g, 9, 126, 61, 0.31)),
  decal(104, (g) => {
    cut(g, disc(126, 0, 0, 0.38), '#e6a91c');
    cut(g, disc(112, 0, 0, 0.36), '#ffe48a', { lift: 1.4 });
    cut(g, star(16, 100, 64, { sy: 0.36, jitter: 0.05 }), YELLOW, { lift: 1.4 });
  }),
  decal(88, (g) => {
    for (const [x, y, r, k] of [[-80, 6, 0.3, 1], [-20, -16, -0.5, 0.8], [34, 14, 0.1, 1.1], [88, -8, 0.9, 0.8]] as const) at(g, x, y, r, () => (g.scale(k, k * 0.8), cut(g, drawn(BONE), '#efe6d2', { margin: 1.2 })));
  }),
  decal(60, (g) => {
    for (const y of [-14, 14]) for (let i = 0; i < 9; i++) cut(g, poly([[-122 + i * 27, y - 7], [-104 + i * 27, y - 7], [-108 + i * 27, y + 7], [-126 + i * 27, y + 7]]), '#33262e');
  }),
];

/* ───────── Projectiles ───────── */

const shaft = (g: Pen, L: number, w: number, c: string): void => cut(g, strip(L, w, 3), c);
const vane = (g: Pen, x: number, c: string): void => {
  cut(g, poly([[x, 0], [x - 5, -7], [x + 9, -7], [x + 14, 0]]), c);
  cut(g, poly([[x, 0], [x - 5, 7], [x + 9, 7], [x + 14, 0]]), c);
};
const blaze = (g: Pen, x: number, k: number): void =>
  at(g, x, 0, Math.PI, () => {
    g.scale(k, k);
    [RED, ORANGE, YELLOW].forEach((c, i) => {
      const f = 1 - i * 0.28;
      g.save();
      g.scale(f, f);
      cut(g, drawn('M0 -13C18 -18 24 -4 40 -5C30 2 32 8 44 12C26 12 14 20 0 13C-8 6 -8 -6 0 -13Z'), c, { lift: i ? 1.2 : 0 });
      g.restore();
    });
  });
const rocky = (g: Pen, R: number, seed: number): void => {
  cut(g, rough(R, 9, seed), '#7f8188', { margin: 1.6 });
  cut(g, rough(R * 0.66, 7, seed + 1), STONE, { lift: 1.4 });
};
const projectiles: Piece[] = [
  piece(28, 26, (g) => rocky(g, 12, 3)),
  piece(74, 14, (g) => (shaft(g, 60, 4.4, '#a06a3a'), cut(g, poly([[22, -5.4], [36, 0], [22, 5.4], [26, 0]]), STONE))),
  piece(64, 18, (g) => (shaft(g, 50, 3.2, '#a06a3a'), vane(g, -28, RED), cut(g, poly([[20, -5], [31, 0], [20, 5]]), STEEL))),
  piece(46, 16, (g) => (shaft(g, 34, 5, '#7a4a2b'), vane(g, -20, YELLOW), cut(g, poly([[11, -6], [22, 0], [11, 6]]), STEEL))),
  piece(50, 24, (g) => cut(g, drawn(BONE), '#efe6d2', { margin: 1.2 })),
  piece(62, 60, (g) => rocky(g, 28, 41)),
  piece(44, 14, (g) => (shaft(g, 26, 3, '#8a5a30'), cut(g, poly([[-20, -6], [-8, -2], [-8, 2], [-20, 6], [-16, 0]]), '#d63b83'), cut(g, poly([[10, -2], [21, 0], [10, 2]]), STEEL))),
  piece(48, 16, (g) => (cut(g, poly([[-23, 0], [4, -5], [4, 5]]), '#efe9df'), cut(g, disc(7, 14), '#5d6470'))),
  piece(38, 38, (g) => (cut(g, disc(17), '#2f3140', { margin: 1.4 }), cut(g, disc(5, -5, -6), '#6b7082'))),
  piece(60, 14, (g) => (cut(g, poly([[-29, 0], [6, -4], [6, 4]]), '#ffe48a'), cut(g, drawn('M4 -5L16 -5C24 -4 27 -2 28 0C27 2 24 4 16 5L4 5Z'), '#d9a441'))),
  piece(56, 24, (g) => (cut(g, drawn('M-24 -9L6 -9C18 -8 25 -4 27 0C25 4 18 8 6 9L-24 9Z'), '#d9a441', { margin: 1.2 }), cut(g, strip(5, 18, 2, -18, -9), '#a87420'))),
  piece(74, 34, (g) => {
    blaze(g, -14, 0.5);
    cut(g, poly([[-14, -5], [-22, -15], [-6, -8]]), '#e9e4da');
    cut(g, poly([[-14, 5], [-22, 15], [-6, 8]]), '#e9e4da');
    cut(g, drawn('M-16 -8L16 -8C26 -7 32 -3 35 0C32 3 26 7 16 8L-16 8Z'), RED, { margin: 1.2 });
  }),
  piece(34, 36, (g) => (cut(g, disc(13, 0, 3), '#4d6b3a', { margin: 1.4 }), cut(g, strip(9, 7, 3, -4.5, -15), '#8f98a6'), cut(g, poly([[4, -14], [13, -10], [13, 2], [10, -6], [4, -10]]), STEEL))),
  piece(48, 48, (g) => burst(g, 12, 23, [BLUE, CYAN, WHITE], { seed: 9, jitter: 0.1 })),
  piece(48, 36, (g) => (cut(g, drawn('M-23 -2C-8 -8 -2 -16 8 -15A15 15 0 1 1 8 15C-2 16 -6 6 -23 -2Z'), GREEN), cut(g, disc(8, 9, -1), LIME, { lift: 1.2 }))),
  piece(56, 42, (g) => {
    cut(g, drawn('M-27 -12C-14 -10 -8 -20 8 -20A19 19 0 1 1 8 20C-8 18 -8 8 -26 12C-16 4 -16 -4 -27 -12Z'), '#a9e6ba');
    for (const [x, y] of [[5, -4], [18, -4]] as const) cut(g, disc(4.6, x, y, 1.2), INK);
  }),
  piece(74, 14, (g) => (cut(g, poly([[-36, 0], [8, -6], [8, 6]]), CYAN), cut(g, poly([[-20, 0], [10, -3.4], [35, 0], [10, 3.4]]), WHITE))),
  piece(74, 26, (g) => (shaft(g, 60, 3.2, '#a06a3a'), vane(g, -34, RED), at(g, 14, 0, Math.PI, () => blaze(g, 0, -0.55)))),
  piece(74, 60, (g) => (blaze(g, 2, 1), at(g, 14, 0, 0, () => rocky(g, 21, 51)))),
  piece(52, 40, (g) => (shaft(g, 48, 5, '#8a5a30'), cut(g, drawn('M8 -4C6 -14 14 -19 22 -17C18 -6 18 6 22 17C14 19 6 14 8 4Z'), STEEL, { margin: 1.2, lift: 1 }))),
];

/* ───────── Pouvoirs ───────── */

const props: Piece[] = [
  piece(230, 200, (g) => at(g, 30, 30, 0.72, () => {
    for (const [k, c] of [[1, RED], [0.78, ORANGE], [0.52, YELLOW]] as const) cut(g, drawn(`M${40 * k} ${-46 * k}C${-30 * k} ${-62 * k} ${-80 * k} ${-30 * k} ${-150 * k} ${-40 * k}C${-110 * k} ${-12 * k} ${-120 * k} ${6 * k} ${-160 * k} ${26 * k}C${-90 * k} ${30 * k} ${-30 * k} ${62 * k} ${40 * k} ${46 * k}Z`), c, { lift: 3 });
    rocky(g, 46, 61);
  })),
  piece(170, 260, (g) => {
    g.strokeStyle = 'rgba(26,17,38,0.8)';
    g.lineWidth = 2;
    for (const x of [-72, -26, 26, 72]) g.stroke(drawn(`M${x} -46L${Math.sign(x) * 34} 40`));
    cut(g, drawn('M-82 -44C-78 -146 78 -146 82 -44C70 -58 52 -58 42 -44C32 -58 10 -58 0 -44C-10 -58 -32 -58 -42 -44C-52 -58 -70 -58 -82 -44Z'), CREAM);
    cut(g, drawn('M-42 -44C-38 -124 -14 -126 0 -126C14 -126 38 -124 42 -44C32 -58 10 -58 0 -44C-10 -58 -32 -58 -42 -44Z'), RED, { lift: 2 });
    at(g, 0, 81, 0, () => (cut(g, poly([[-46, -43], [46, -44], [47, 43], [-46, 43]]), KRAFT, { margin: 3 }), cut(g, strip(86, 17, 3, -43, -9), '#a87a48', { lift: 1 })));
  }),
  piece(260, 130, (g) => {
    cut(g, drawn('M-116 -6L-124 -52L-96 -50L-70 -16Z'), GREEN, { margin: 3 });
    cut(g, drawn('M-118 -8C-70 -34 40 -44 92 -26C116 -16 116 22 88 28C20 36 -80 18 -118 -8Z'), '#6b7f4a', { margin: 3 });
    cut(g, drawn('M30 -34C40 -58 74 -56 84 -28Z'), '#9fd4e6', { margin: 2, lift: 1 });
    cut(g, poly([[-34, 4], [46, 4], [18, 30], [-52, 30]]), '#4f6135', { margin: 2.4, lift: 3 });
    cut(g, drawn('M104 -46C110 -20 110 20 104 46C98 20 98 -20 104 -46Z'), INK);
    cut(g, disc(9, 106, 0), RED, { lift: 1 });
  }),
  piece(130, 220, (g) => {
    at(g, 0, 44, Math.PI / 2, () => { g.scale(1.5, 1.5); blaze(g, 0, -1.1); });
    cut(g, drawn('M-44 40L-54 -30C-50 -92 50 -92 54 -30L44 40Z'), '#5f6877', { margin: 3 });
    cut(g, strip(98, 16, 3, -49, 6), YELLOW, { lift: 2 });
    cut(g, disc(17, 0, -34), CYAN, { margin: 4, marginColor: '#3a4150', lift: 2 });
  }),
  piece(72, 160, (g) => {
    for (const s of [-1, 1]) cut(g, poly([[s * 8, -74], [s * 32, -78], [s * 30, -46], [s * 14, -28]]), RED, { margin: 2 });
    cut(g, drawn('M-16 -44C-34 -10 -30 40 0 76C30 40 34 -10 16 -44Z'), '#3a4150', { margin: 3 });
    cut(g, drawn('M-27 8C-10 14 10 14 27 8L25 20C10 26 -10 26 -25 20Z'), YELLOW, { lift: 1 });
  }),
  piece(260, 150, (g) => {
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) cut(g, poly([[s * (46 + i * 42), -46], [s * (84 + i * 42), -46], [s * (84 + i * 42), -8], [s * (46 + i * 42), -8]]), i ? '#2f6fb4' : BLUE, { margin: 2.4 });
    cut(g, poly([[-40, -62], [40, -62], [46, 14], [-46, 14]]), '#d8d5cf', { margin: 3 });
    cut(g, poly([[-30, 14], [30, 14], [44, 46], [-44, 46]]), '#5f6877', { margin: 2, lift: 2 });
    cut(g, disc(32, 0, 48, 0.4), '#ff6a4d', { margin: 2, lift: 2 });
  }),
  piece(200, 130, (g) => {
    cut(g, cloud(9, 88, { seed: 4, sy: 0.6, y: 8 }), '#2f6b32', { margin: 3 });
    cut(g, cloud(8, 62, { seed: 9, sy: 0.62, x: -14, y: 2 }), GREEN, { lift: 3 });
    for (const [x, y] of [[-46, 4], [-4, -14], [40, 8]] as const) for (const s of [-1, 1]) {
      cut(g, disc(8, x + s * 9, y), CREAM, { lift: 1 });
      cut(g, disc(3.4, x + s * 7.4, y + 1), INK);
      cut(g, poly([[x + s * 2, y - 5], [x + s * 18, y - 13], [x + s * 18, y - 8], [x + s * 2, y]]), INK);
    }
  }),
  piece(150, 200, (g) => {
    for (const [x, y, r, L] of [[-46, -30, -0.6, 62], [-20, -52, -0.22, 80], [8, -58, 0.04, 86], [34, -48, 0.3, 74], [54, 6, 0.95, 50]] as const) at(g, x, y, r, () => {
      cut(g, drawn(`M-8 ${L * 0.5}L-9 0C-14 -6 14 -6 9 0L8 ${L * 0.5}Z`), '#efe6d2', { margin: 2 });
      cut(g, drawn(`M-7 0L-6 ${-L * 0.42}C-6 ${-L * 0.6} 6 ${-L * 0.6} 6 ${-L * 0.42}L7 0Z`), '#efe6d2', { margin: 2, lift: 1 });
    });
    cut(g, drawn('M-40 14C-30 -10 34 -10 40 12C36 40 18 50 16 96L-18 96C-18 50 -36 40 -40 14Z'), '#e2d6bd', { margin: 2.4, lift: 2 });
  }),
];

function triceratops(g: Pen, stride: number, tone: string): void {
  for (const [x, p] of [[-52, 0], [-30, 1], [28, 1], [50, 0]] as const) {
    const s = Math.sin(((stride + p * 2) / 4) * Math.PI * 2) * 20;
    cut(g, poly([[x - 11, -52], [x + 13, -52], [x + 10 + s, -2], [x - 10 + s, -2]]), tone, { margin: 2 });
  }
  cut(g, drawn('M-118 -62C-86 -74 -70 -112 -10 -112C40 -112 66 -92 66 -62C62 -34 -50 -30 -78 -48C-92 -54 -104 -56 -118 -62Z'), tone, { margin: 2.6 });
  cut(g, drawn('M44 -104C52 -134 88 -140 98 -112C104 -92 92 -66 66 -62C50 -66 42 -84 44 -104Z'), '#c96f3a', { margin: 2.6, lift: 3 });
  cut(g, drawn('M70 -96C92 -102 122 -84 128 -62C112 -52 84 -54 70 -66Z'), tone, { margin: 2, lift: 2 });
  for (const [x, y, a] of [[90, -96, -0.55], [102, -90, -0.35], [120, -76, -0.7]] as const) at(g, x, y, a, () => cut(g, poly([[0, -5], [34, 0], [0, 5]]), CREAM, { lift: 1 }));
  cut(g, disc(4, 96, -78), INK);
}
const stampede: Piece[] = [0, 1, 2, 3].map((f) => standing(420, 210, (g) => {
  const hop = (i: number): number => Math.abs(Math.sin(((f + i) / 4) * Math.PI)) * 8;
  at(g, -70, -44 - hop(1), 0, () => (g.scale(0.92, 0.92), triceratops(g, f + 1, '#5f7f4a')));
  at(g, 74, -30 - hop(2), 0, () => (g.scale(0.96, 0.96), triceratops(g, f + 2, '#7c8b3f')));
  at(g, -6, -4 - hop(0), 0, () => triceratops(g, f, '#4f7f63'));
  for (let i = 0; i < 6; i++) at(g, -180 + i * 66, -10, 0, () => cut(g, cloud(6, 17 + ((i + f) % 3) * 5, { seed: i + f, sy: 0.7 }), i % 2 ? '#d9b88c' : '#e9d3ae'));
}));

const reaper: Piece[] = [standing(560, 424, (g) => {
  at(g, 60, -30, 0, () => {
    cut(g, poly([[-150, -34], [150, -58], [152, -46], [-148, -20]]), '#6d4a30', { margin: 2.6 });
    cut(g, drawn('M136 -60C214 -92 240 -40 206 26C206 -22 184 -40 140 -40Z'), STEEL, { margin: 3, lift: 2 });
  });
  for (let i = 0; i < 6; i++) at(g, -190 + i * 52, -26, 0, () => puff(g, 40, i + 91, ['#4a3d63', '#6d5a8c', '#8f7fae']));
  cut(g, drawn('M-172 -20C-168 -150 -140 -250 -70 -300C-20 -262 26 -180 34 -120C36 -80 20 -40 12 -20Z'), '#2c2040', { margin: 4 });
  cut(g, drawn('M-128 -270C-136 -366 -66 -424 -12 -406C44 -388 54 -318 26 -270C-16 -240 -92 -240 -128 -270Z'), '#3b2c55', { margin: 4, lift: 3 });
  cut(g, drawn('M-44 -356C-10 -384 34 -358 30 -314C28 -290 14 -278 -10 -280C-40 -284 -58 -318 -44 -356Z'), CREAM, { lift: 3 });
  for (const x of [-18, 12]) cut(g, disc(9, x, -330, 1.2), INK);
  cut(g, poly([[-6, -308], [2, -308], [-2, -318]]), INK);
  cut(g, poly([[-60, -190], [40, -120], [84, -96], [78, -78], [22, -92], [-78, -140]]), '#3b2c55', { margin: 3, lift: 3 });
})];

const SETS = {
  fx_explosion: explosion, fx_smoke: smoke, fx_impact: impact, fx_words: words, fx_words2: words2, fx_confetti: confetti, fx_debris: debris,
  fx_slash: slash, fx_muzzle: muzzle, fx_flames: flames, fx_magic: magic, fx_ground: ground, projectiles, power_props: props,
  power_stampede: stampede, power_reaper: reaper,
} as const;

export type SheetName = keyof typeof SETS;
export const SHEET_NAMES = Object.keys(SETS) as SheetName[];
export const sheetSize = (name: SheetName): number => SETS[name].length;
/** Dessine la planche de remplacement. */
export const drawSheet = (name: SheetName): Atlas => buildAtlas(SETS[name], name.startsWith('power') ? 1.4 : 1.7, 1200);
