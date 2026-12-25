import {
  type Pen, type Piece, type Pt, BLUE, CREAM, CYAN, GREEN, INK, KRAFT, ORANGE, RED, VIOLET, WHITE, YELLOW,
  burst, cloud, cut, dice, disc, drawn, letters, piece, poly, star, strip,
} from './paper';

/**
 * Petites pièces fabriquées ici, absentes des planches. Celles qui sont blanches se teintent au collage : une seule
 * image sert aux confettis rouges, à l'encre noire et aux couleurs des joueurs.
 */

const ring = (R: number, r: number, seed: number): Path2D => {
  const rnd = dice(seed);
  const p = new Path2D();
  const n = 72;
  for (const [d, way] of [[R, 1], [r, -1]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (way * i * Math.PI * 2) / n;
      const k = d * (1 + (rnd() - 0.5) * 0.018);
      if (i === 0) p.moveTo(Math.cos(a) * k, Math.sin(a) * k);
      else p.lineTo(Math.cos(a) * k, Math.sin(a) * k);
    }
    p.closePath();
  }
  return p;
};

/** Éclair en zigzag de (0, 0) à (w, 0). */
function zigzag(w: number, amp: number, thick: number, seed: number, n = 6): Path2D {
  const rnd = dice(seed);
  const mid: Pt[] = Array.from({ length: n + 1 }, (_, i) => [(w * i) / n, i === 0 || i === n ? 0 : (i % 2 ? 1 : -1) * amp * (0.45 + 0.55 * rnd())]);
  const half = (i: number): number => (i === 0 || i === n ? thick * 0.3 : thick);
  return poly([
    ...mid.map(([x, y], i): Pt => [x + (i % 2 ? 4 : -4), y - half(i)]),
    ...mid.map(([x, y], i): Pt => [x + (i % 2 ? -4 : 4), y + half(i)]).reverse(),
  ]);
}

/** Éclaboussure : un corps rond et des bras qui finissent en gouttes. */
function goo(g: Pen, R: number, arms: number, seed: number, color: string, lift: number): void {
  const rnd = dice(seed);
  const list = Array.from({ length: arms }, (_, i) => ({ a: ((i + rnd() * 0.6) * Math.PI * 2) / arms, d: R * (0.62 + 0.38 * rnd()), t: R * (0.1 + 0.09 * rnd()) }));
  const paint = (): void => {
    g.fill(cloud(9, R * 0.62, { seed, depth: 0.16 }));
    for (const { a, d, t } of list) {
      g.lineWidth = t * 1.5;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(Math.cos(a) * d * 0.86, Math.sin(a) * d * 0.86);
      g.stroke();
      g.fill(disc(t * 1.25, Math.cos(a) * d * 0.88, Math.sin(a) * d * 0.88));
    }
  };
  g.save();
  g.lineCap = 'round';
  g.fillStyle = g.strokeStyle = color;
  if (lift > 0) {
    g.shadowColor = 'rgba(26, 17, 38, 0.5)';
    g.shadowBlur = lift * 2;
    g.shadowOffsetY = lift * 1.5;
    paint();
    g.shadowColor = 'transparent';
  }
  paint();
  g.restore();
}

/** Langue de feu couchée, pointe à droite. */
const tongue = (len: number, h: number, bend: number): Path2D => {
  const p = (x: number, y: number): string => `${(x * len).toFixed(1)} ${(y * h + bend * x).toFixed(1)}`;
  return drawn(`M${p(0, -0.34)}C${p(0.14, -0.6)} ${p(0.26, -0.62)} ${p(0.36, -0.44)}C${p(0.42, -0.72)} ${p(0.54, -0.86)} ${p(0.72, -0.78)}C${p(0.62, -0.56)} ${p(0.62, -0.38)} ${p(0.7, -0.26)}C${p(0.8, -0.38)} ${p(0.9, -0.24)} ${p(1, 0.06)}C${p(0.88, 0)} ${p(0.8, 0.1)} ${p(0.76, 0.32)}C${p(0.68, 0.22)} ${p(0.6, 0.28)} ${p(0.58, 0.66)}C${p(0.46, 0.76)} ${p(0.32, 0.72)} ${p(0.22, 0.52)}C${p(0.12, 0.52)} ${p(0.04, 0.42)} ${p(0, 0.32)}C${p(-0.08, 0.12)} ${p(-0.08, -0.14)} ${p(0, -0.34)}Z`);
};
const fire = (g: Pen, len: number, h: number, bend: number): void => {
  cut(g, tongue(len, h, bend), RED);
  g.save();
  g.translate(2, 0);
  cut(g, tongue(len * 0.76, h * 0.7, bend * 0.7), ORANGE, { lift: 1.6 });
  cut(g, tongue(len * 0.52, h * 0.44, bend * 0.5), YELLOW, { lift: 1.4 });
  cut(g, tongue(len * 0.28, h * 0.22, bend * 0.3), '#fff3c4', { lift: 1 });
  g.restore();
};

/** Étoile pliée : chaque branche a une face claire et une face sombre. */
function folded(g: Pen, n: number, R: number, r: number): void {
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const b = a + Math.PI / n;
    const [d, e] = i % 2 === 0 ? [R, r] : [r, R];
    g.fillStyle = i % 2 === 0 ? '#ffffff' : '#d3ccd6';
    g.fill(poly([[0, 0], [Math.cos(a) * d, Math.sin(a) * d], [Math.cos(b) * e, Math.sin(b) * e]]));
  }
}

/** Dents d'une onde de choc en carton, penchées dans le sens de sa course. */
const teeth = (): Path2D => poly([[-52, 6], [-44, -30], [-26, -14], [2, -78], [14, -32], [48, -58], [42, -18], [66, 6]]);

/** Croissant de griffe, effilé aux deux bouts. */
const claw = (x: number, y: number, len: number): Path2D =>
  drawn(`M${x - len * 0.42} ${y - len * 0.5}Q${x + len * 0.3} ${y - len * 0.16} ${x + len * 0.36} ${y + len * 0.5}Q${x + len * 0.06} ${y + len * 0.02} ${x - len * 0.42} ${y - len * 0.5}Z`);

const DIGITS = '0123456789+-!';
const FACE = '700 38px "Barlow Semi Condensed", "Arial Narrow", sans-serif';
const digit = (c: string): Piece => {
  const w = c === '1' || c === '!' ? 20 : c === '-' ? 22 : 27;
  return piece(w, 42, (g) => {
    letters(g, c, FACE, 38, '#ffffff', INK, { edge: 4.6, swing: 0 });
  });
};

const foil = (g: Pen, w: number, h: number): void => {
  const rnd = dice(29);
  g.fillStyle = '#c9cdd6';
  g.fillRect(0, -h / 2, w, h);
  // Aluminium froissé : des facettes nettes, claires et sombres.
  for (let i = 0; i < 26; i++) {
    const x = rnd() * w;
    const v = Math.round(150 + rnd() * 105);
    g.fillStyle = `rgb(${v},${v},${Math.min(255, v + 8)})`;
    const a = 6 + rnd() * 16;
    g.fill(poly([[x, -h / 2], [x + a, -h / 2], [x + a * (rnd() - 0.2), h / 2], [x - a * rnd() * 0.6, h / 2]]));
  }
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(0, -h / 2, w, 1.6);
};

/** Soleil de papier : des rayons effilés, longs et courts. */
const rays = (g: Pen, n: number, from: number, to: number): void => {
  const rnd = dice(8);
  for (let i = 0; i < n; i++) {
    const a = (i * Math.PI * 2) / n;
    const d = to * (i % 2 ? 0.74 : 1) * (0.92 + rnd() * 0.08);
    const s = (Math.PI / n) * 0.62;
    cut(g, poly([[Math.cos(a - s) * from, Math.sin(a - s) * from], [Math.cos(a) * d, Math.sin(a) * d], [Math.cos(a + s) * from, Math.sin(a + s) * from]]), '#ffffff');
  }
};

const PIECES = {
  /* ── Chutes de papier (blanches) ── */
  scrapA: piece(20, 17, (g) => cut(g, poly([[-9, -5], [2, -7], [8, -1], [4, 6], [-6, 7]]), '#ffffff')),
  scrapB: piece(17, 20, (g) => cut(g, poly([[-5, -9], [6, -5], [7, 5], [-1, 8], [-7, 2]]), '#ffffff')),
  scrapC: piece(20, 16, (g) => cut(g, poly([[-9, 5], [-2, -7], [9, 3], [2, 6]]), '#ffffff')),
  scrapD: piece(24, 14, (g) => cut(g, poly([[-11, -3], [4, -6], [11, 0], [5, 5], [-8, 4]]), '#ffffff')),
  dot: piece(11, 11, (g) => cut(g, disc(4.6), '#ffffff')),
  curl: piece(40, 16, (g) => {
    for (let i = 0; i < 4; i++) {
      const x = -17 + i * 8.4;
      g.fillStyle = '#b9b2bd';
      g.fill(poly([[x + 5, -6], [x + 9, -6], [x + 6.5, 6], [x + 2.5, 6]]));
      cut(g, poly([[x, -6], [x + 5.4, -6], [x + 8.6, 6], [x + 3.2, 6]]), '#ffffff');
    }
  }),
  strip: piece(48, 9, (g) => cut(g, poly([[-23, 0], [-12, -3.4], [15, -2.8], [23, 0], [14, 3], [-13, 3.2]]), '#ffffff')),
  spike: { box: [2, 8, 60, 8], draw: (g) => cut(g, poly([[0, -6.5], [58, 0], [0, 6.5], [7, 0]]), '#ffffff') },
  /** Crête d'une onde de carton, couchée vers la droite : la marge claire, puis le papier à teinter. Ancre : au sol. */
  crestEdge: { box: [60, 88, 74, 12], draw: (g) => cut(g, teeth(), CREAM, { margin: 5 }) },
  crest: {
    box: [60, 88, 74, 12],
    draw: (g) => {
      cut(g, teeth(), '#ffffff');
      cut(g, poly([[-34, 5], [-24, -12], [-12, 0], [8, -36], [14, -8], [34, -24], [32, 5]]), '#cfc7d8', { lift: 1.6 });
    },
  },
  leaf: piece(28, 14, (g) => {
    cut(g, drawn('M-13 0Q-4 -8 13 0Q-4 8 -13 0Z'), '#ffffff');
    g.strokeStyle = 'rgba(26,17,38,0.25)';
    g.lineWidth = 1.2;
    g.stroke(drawn('M-12 0L10 0'));
  }),
  star4: piece(46, 46, (g) => cut(g, star(4, 22, 6.5, { jitter: 0.08 }), '#ffffff')),
  star5: piece(38, 38, (g) => folded(g, 5, 18, 8)),
  puffA: piece(72, 64, (g) => {
    cut(g, cloud(8, 33, { seed: 4, sy: 0.86 }), '#cfc9d0');
    cut(g, cloud(7, 21, { seed: 9, x: -3, y: -3 }), '#ffffff', { lift: 2 });
  }),
  puffB: piece(60, 58, (g) => {
    cut(g, cloud(6, 28, { seed: 14 }), '#cfc9d0');
    cut(g, cloud(6, 17, { seed: 21, x: 4, y: -3 }), '#ffffff', { lift: 2 });
  }),
  up: piece(28, 30, (g) => cut(g, poly([[0, -14], [12, 0], [5.5, 0], [5.5, 13], [-5.5, 13], [-5.5, 0], [-12, 0]]), '#ffffff')),
  ring: piece(248, 248, (g) => cut(g, ring(121, 106, 6), '#ffffff')),
  rays: piece(250, 250, (g) => rays(g, 16, 30, 122)),
  tape: { box: [122, 7, 2, 7], draw: (g) => cut(g, poly([[-120, -5], [-60, -5.6], [-5, -5], [0, 0], [-5, 5], [-70, 5.4], [-120, 5], [-111, 0]]), '#ffffff') },
  pin: {
    box: [24, 62, 24, 4],
    draw: (g) => {
      cut(g, drawn('M0 0C-6 -14 -20 -22 -20 -38A20 20 0 1 1 20 -38C20 -22 6 -14 0 0Z'), '#ffffff', { margin: 2.6 });
      cut(g, disc(10, 0, -38), INK);
    },
  },
  bubble: piece(22, 22, (g) => {
    cut(g, disc(10), '#c4bfc6');
    cut(g, disc(7.4, 0.6, -0.4), '#ffffff', { lift: 0.8 });
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.fill(disc(2.2, -3.4, -3.8));
  }),
  shard: piece(30, 26, (g) => {
    g.globalAlpha = 0.86;
    cut(g, poly([[-13, 8], [-4, -11], [13, -2], [3, 10]]), '#ffffff');
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fill(poly([[-10, 6], [-4, -9], [2, -6], [-4, 8]]));
  }),
  foil: { box: [0, 11, 128, 11], draw: (g) => foil(g, 128, 20) },
  core: {
    box: [0, 11, 128, 11],
    draw: (g) => {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fill(strip(128, 18, 4, 0));
      g.fillStyle = '#ffffff';
      g.fill(strip(128, 10, 9, 0));
    },
  },

  /* ── Étoiles d'impact dans les couleurs que la planche n'a pas ── */
  popWeak: piece(94, 94, (g) => burst(g, 7, 46, ['#8d8798', '#c4bfca', WHITE], { seed: 12, jitter: 0.24 })),
  popCyan: piece(132, 132, (g) => burst(g, 10, 65, ['#2a49a8', BLUE, CYAN, WHITE], { seed: 31, jitter: 0.26 })),
  popCyan2: piece(132, 132, (g) => burst(g, 8, 65, [VIOLET, BLUE, '#7fe0ee', WHITE], { seed: 47, jitter: 0.32 })),
  popSoul: piece(132, 132, (g) => burst(g, 9, 65, ['#33235a', VIOLET, '#86d8a4', '#ecfff1'], { seed: 53, jitter: 0.28 })),
  popGold: piece(132, 132, (g) => burst(g, 12, 65, ['#c27f12', YELLOW, '#ffe48a', WHITE], { seed: 61, jitter: 0.2 })),
  splat: piece(152, 152, (g) => {
    goo(g, 64, 11, 71, '#2f7d37', 0);
    goo(g, 48, 9, 74, '#6fb535', 3);
    goo(g, 26, 6, 79, '#c9e25a', 2);
  }),

  /* ── Coups ── */
  scratch: piece(132, 124, (g) => {
    for (const [x, y, len] of [[-25, 8, 84], [2, 0, 104], [29, -8, 84]] as const) cut(g, claw(x, y, len), WHITE, { margin: 3, marginColor: RED, lift: 1 });
  }),
  jaw: {
    box: [50, 20, 50, 34],
    draw: (g) => {
      const tooth = (x: number, w: number, h: number): Path2D => poly([[x - w / 2, 0], [x + w / 2, 0], [x + w * 0.08, h]]);
      for (const [x, w, h] of [[-36, 15, 20], [-22, 16, 27], [-7, 15, 22], [8, 15, 22], [23, 16, 28], [37, 14, 19]] as const) cut(g, tooth(x, w, h), CREAM, { lift: 1.2 });
      cut(g, drawn('M-47 2C-44 -18 44 -18 47 2C30 -3 -30 -3 -47 2Z'), RED, { lift: 1.2 });
    },
  },
  blade: {
    box: [54, 17, 76, 17],
    draw: (g) => {
      cut(g, poly([[-34, -7], [56, -7], [74, 0], [56, 7], [-34, 7]]), '#d5dbe4', { margin: 2.4 });
      g.fillStyle = '#9aa4b4';
      g.fill(poly([[-34, 0], [72, 0], [56, 6], [-34, 6]]));
      cut(g, poly([[-40, -14], [-33, -14], [-33, 14], [-40, 14]]), YELLOW, { lift: 1 });
      cut(g, poly([[-52, -4], [-40, -4], [-40, 4], [-52, 4]]), '#7a4a2b');
    },
  },
  crackle: piece(72, 34, (g) => {
    g.translate(-33, 0);
    cut(g, zigzag(66, 11, 3.6, 19, 4), CYAN, { margin: 1.8, marginColor: '#1c74c9' });
    cut(g, zigzag(66, 11, 1.5, 19, 4), '#f1feff');
  }),
  casing: piece(17, 8, (g) => {
    cut(g, poly([[-7, -2.6], [4, -2.6], [7, -1.6], [7, 1.6], [4, 2.6], [-7, 2.6]]), '#d9a441');
    cut(g, poly([[-8, -3.4], [-5.6, -3.4], [-5.6, 3.4], [-8, 3.4]]), '#a87420');
  }),
  tongueA: { box: [14, 40, 96, 36], draw: (g) => fire(g, 92, 42, -8) },
  tongueB: { box: [14, 34, 88, 42], draw: (g) => (g.scale(1, -1), fire(g, 84, 40, -9)) },
  bolt0: { box: [4, 30, 164, 30], draw: (g) => (cut(g, zigzag(160, 19, 8, 3), '#1c74c9'), cut(g, zigzag(160, 19, 5.6, 3), CYAN), cut(g, zigzag(160, 19, 2.6, 3), WHITE)) },
  bolt1: { box: [4, 30, 164, 30], draw: (g) => (cut(g, zigzag(160, 21, 8, 13), '#1c74c9'), cut(g, zigzag(160, 21, 5.6, 13), CYAN), cut(g, zigzag(160, 21, 2.6, 13), WHITE)) },
  bolt2: { box: [4, 30, 164, 30], draw: (g) => (cut(g, zigzag(160, 17, 8, 24), '#1c74c9'), cut(g, zigzag(160, 17, 5.6, 24), CYAN), cut(g, zigzag(160, 17, 2.6, 24), WHITE)) },

  /* ── Signes sur les unités ── */
  net: piece(132, 116, (g) => {
    const spokes = 9;
    const web = new Path2D();
    for (let i = 0; i < spokes; i++) {
      const a = (i * Math.PI * 2) / spokes;
      web.moveTo(0, 0);
      web.lineTo(Math.cos(a) * 62, Math.sin(a) * 54);
    }
    for (const r of [0.28, 0.52, 0.76, 0.98]) {
      for (let i = 0; i <= spokes; i++) {
        const a = (i * Math.PI * 2) / spokes;
        const b = a - Math.PI / spokes;
        const x = Math.cos(a) * 62 * r;
        const y = Math.sin(a) * 54 * r;
        if (i === 0) web.moveTo(x, y);
        else web.quadraticCurveTo(Math.cos(b) * 50 * r, Math.sin(b) * 43 * r, x, y);
      }
    }
    g.lineJoin = g.lineCap = 'round';
    g.strokeStyle = 'rgba(26,17,38,0.55)';
    g.lineWidth = 5.4;
    g.stroke(web);
    g.strokeStyle = CREAM;
    g.lineWidth = 3;
    g.stroke(web);
  }),
  reticle: piece(52, 52, (g) => {
    cut(g, ring(22, 14, 3), RED, { margin: 2.4 });
    for (let i = 0; i < 4; i++) {
      g.save();
      g.rotate((i * Math.PI) / 2);
      cut(g, poly([[-2.6, -24], [2.6, -24], [1.6, -9], [-1.6, -9]]), INK);
      g.restore();
    }
    cut(g, disc(3.6), RED, { margin: 1.6 });
  }),
  sweat: piece(14, 20, (g) => cut(g, drawn('M0 -9C3 -3 6 0 6 4A6 6 0 1 1 -6 4C-6 0 -3 -3 0 -9Z'), '#7fd3ee', { margin: 1 })),
  heart: piece(32, 30, (g) => cut(g, drawn('M0 12C-16 1 -13 -12 -6 -12C-2 -12 0 -8 0 -6C0 -8 2 -12 6 -12C13 -12 16 1 0 12Z'), '#ef4f6b', { margin: 2 })),
  plus: piece(28, 28, (g) => cut(g, poly([[-4, -11], [4, -11], [4, -4], [11, -4], [11, 4], [4, 4], [4, 11], [-4, 11], [-4, 4], [-11, 4], [-11, -4], [-4, -4]]), '#4fae3f', { margin: 2 })),
  tail: piece(72, 40, (g) => {
    cut(g, drawn('M-32 6C-20 -14 4 -16 14 -4C20 4 28 2 34 -8C32 12 16 18 6 8C-4 -2 -14 0 -20 16C-26 16 -32 12 -32 6Z'), GREEN, { margin: 2.4 });
    cut(g, drawn('M-31 7C-27 12 -23 15 -20 15C-22 10 -26 7 -31 7Z'), '#ef4f6b');
  }),

  /* ── Sol et décor ── */
  shade: piece(106, 38, (g) => {
    g.fillStyle = 'rgba(26, 17, 38, 0.34)';
    g.fill(disc(50, 0, 0, 0.35));
  }),
  target: piece(264, 264, (g) => {
    for (const [r, c] of [[128, CREAM], [120, RED], [94, CREAM], [68, RED], [42, CREAM], [18, RED]] as const) cut(g, ring(r, 0, r), c, { lift: r === 128 ? 0 : 1.6 });
  }),
  coin: piece(32, 32, (g) => {
    cut(g, disc(14), '#c98a10', { margin: 1.6 });
    cut(g, disc(11.4, 0, -0.6), '#ffcf33', { lift: 0.8 });
    cut(g, star(5, 7.4, 3.4, { jitter: 0 }), '#e5a80f', { lift: 0.6 });
  }),
  thread: {
    box: [3, 64, 3, 0],
    draw: (g) => {
      g.fillStyle = 'rgba(26, 17, 38, 0.8)';
      g.fillRect(-1.3, -64, 2.6, 64);
      g.fillStyle = '#e9dfc8';
      for (let y = -64; y < 0; y += 5.4) g.fill(poly([[-0.9, y], [0.9, y + 1.6], [0.9, y + 4], [-0.9, y + 2.4]]));
    },
  },
  crate: piece(84, 74, (g) => {
    cut(g, poly([[-37, -30], [37, -32], [39, 32], [-38, 33]]), KRAFT, { margin: 3 });
    for (const y of [-20, 0, 20]) cut(g, strip(68, 15, y + 40, -34, y - 7), y === 0 ? '#c99a63' : '#a87a48', { lift: 0.8 });
    cut(g, drawn('M0 14C-18 2 -15 -13 -7 -13C-2 -13 0 -9 0 -6C0 -9 2 -13 7 -13C15 -13 18 2 0 14Z'), RED, { margin: 2.4, lift: 1 });
  }),
} satisfies Record<string, Piece>;

export type PieceName = keyof typeof PIECES;
export const PIECE_NAMES = Object.keys(PIECES) as PieceName[];
export const DIGIT_CHARS = DIGITS;
/** Toutes les pièces, puis les chiffres dans l'ordre de DIGIT_CHARS. */
export const allPieces = (): Piece[] => [...PIECE_NAMES.map((n): Piece => PIECES[n]), ...[...DIGITS].map(digit)];
