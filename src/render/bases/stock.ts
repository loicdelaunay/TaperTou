import { Rectangle, Texture } from 'pixi.js';
import { art, icon, type ArtEntry } from '../../app/assets';
import {
  bar, canvas, chance, cog, cut, dice, flutes, GOLD, grain, halo, INK, KRAFT, mixHex, pin, plank, poly, rope, round, shelve, slab, snip, star, WOOD, WOOD_DARK,
  type Pen, type Pt,
} from './paper';
import { loadBitmap } from './plate';
import { imageSource } from '../source';

/**
 * L'accessoiriste : tout ce qui entoure les bâtiments (consoles, échafaudage, mine, fumée, flammes, confettis...) dans une
 * seule texture, partagée par toutes les bases et les avant-postes. Un tirage de planche ou d'icône y est recopié quand il
 * existe ; sinon la pièce est dessinée. Les textures sont en px-monde : échelle 1 à l'écran.
 */

interface Piece {
  /** Encombrement autour de l'ancre : gauche, haut, droite, bas. */
  box: readonly [number, number, number, number];
  draw(g: Pen): void;
}
const centred = (w: number, h: number, draw: (g: Pen) => void): Piece => ({ box: [w / 2, h / 2, w / 2, h / 2], draw });
const standing = (w: number, h: number, draw: (g: Pen) => void): Piece => ({ box: [w / 2, h, w / 2, 3], draw });

const K = 2;

/* ───────── Pièces dessinées ───────── */

const ROCK = ['#8d8378', '#a3978a', '#776e66', '#96826c'];

const PIECES = {
  /** Console de carton ondulé, clouée à la façade. Ancre : dessus de la planche. */
  bracket: {
    box: [56, 12, 56, 58],
    draw: (g) => {
      const braces = [bar([-41, 8], [-13, 50], 8, 1), bar([41, 8], [13, 50], 8, 2), slab(-22, 42, 44, 10, 3)];
      const top = poly([[-45, -9], [45, -9], [52, 0], [-52, 0]]);
      halo(g, [...braces, top, slab(-52, -1, 104, 11)], 2.6);
      braces.forEach((p, i) => cut(g, p, i === 2 ? WOOD : '#9a683c', { drop: 3 }));
      cut(g, top, '#dcb57f');
      cut(g, slab(-52, -1, 104, 11), KRAFT, { drop: 3 });
      flutes(g, -51, 1, 102, 7);
      for (const [x, y] of [[-39, 11], [39, 11], [-14, 47], [14, 47]] as const) pin(g, x, y, 2.8);
    },
  },
  /** Pilotis pour un socle qui ne touche pas le bâtiment. Ancre : pied. */
  stilt: {
    box: [34, 104, 34, 6],
    draw: (g) => {
      const parts = [bar([-20, 0], [-14, -100], 9, 4), bar([20, 0], [14, -100], 9, 5), bar([-19, -14], [15, -66], 6, 6), bar([19, -14], [-15, -66], 6, 7), slab(-28, -7, 56, 9, 8)];
      halo(g, parts, 2.6);
      parts.forEach((p, i) => cut(g, p, [WOOD, WOOD, '#a87443', '#a87443', WOOD_DARK][i]!, { drop: 2 }));
      for (const [x, y] of [[-17, -17], [17, -17], [0, -41]] as const) pin(g, x, y, 2.6);
    },
  },
  /** Petit socle de bois, en attente d'une tourelle. Ancre : pied. */
  stump: {
    box: [36, 34, 36, 8],
    draw: (g) => {
      const side = snip([[-29, -18], [29, -18], [27, 2], [-27, 2]], 4, 0.8);
      halo(g, [side, round(0, -18, 29, 8.5), round(0, 2, 27, 6)], 2.6);
      cut(g, round(0, 2, 27, 6), WOOD_DARK);
      cut(g, side, '#8b5c36');
      flutes(g, -28, -10, 56, 6);
      cut(g, round(0, -18, 29, 8.5), '#c99561');
      g.strokeStyle = 'rgba(95, 59, 34, 0.5)';
      for (const r of [20, 12, 5]) {
        g.beginPath();
        g.ellipse(0, -18, r, r * 0.28, 0, 0, 7);
        g.stroke();
      }
    },
  },
  /** Étiquette « à construire ». */
  tag: centred(50, 58, (g) => {
    rope(g, [[0, -14], [3, -22], [-2, -28]], 1.6);
    const p = round(0, 4, 21, 21, 22, 5, 0.015);
    cut(g, p, '#fbf6e8', { margin: 1.6, drop: 3 });
    g.strokeStyle = '#d9a95f';
    g.lineWidth = 1.6;
    g.setLineDash([4, 3]);
    g.beginPath();
    g.arc(0, 4, 16.5, 0, 7);
    g.stroke();
    g.setLineDash([]);
    cut(g, round(0, -13, 3.4), '#b98a4e');
    cut(g, poly([[-3, -5.5], [3, -5.5], [3, 1], [9.5, 1], [9.5, 7], [3, 7], [3, 13.5], [-3, 13.5], [-3, 7], [-9.5, 7], [-9.5, 1], [-3, 1]]), '#3b9c36', { drop: 1.4 });
  }),

  /* Échafaudage */
  pole: centred(14, 172, (g) => plank(g, -4, -84, 8, 168, 11, '#a87443', { margin: 1.4, drop: 2 })),
  deck: centred(178, 18, (g) => {
    plank(g, -86, -5, 172, 9, 12, '#b98450', { margin: 1.4, drop: 3 });
    pin(g, -76, 0, 2.4);
    pin(g, 76, 0, 2.4);
  }),
  brace: centred(12, 196, (g) => plank(g, -3, -95, 6, 190, 13, '#8b5c36', { margin: 1.2, drop: 2 })),
  ladder: centred(34, 176, (g) => {
    const p = [slab(-12, -84, 5, 168, 14), slab(7, -84, 5, 168, 15), ...Array.from({ length: 11 }, (_, i) => slab(-11, -77 + i * 15, 22, 4, 16 + i))];
    halo(g, p, 1.4);
    [...p.slice(2), p[0]!, p[1]!].forEach((q) => cut(g, q, '#b07c48', { drop: 1.5 }));
  }),
  cord: centred(150, 34, (g) => rope(g, Array.from({ length: 13 }, (_, i): Pt => [-70 + i * 11.7, -10 + 22 * (1 - ((i - 6) / 6) ** 2)]), 3.4)),

  /* Mur en travaux */
  /** Bout de scotch sur une jointure. */
  tape: centred(46, 18, (g) => {
    cut(g, poly([[-20, -6], [-17, -2], [-20, 1], [-18, 6], [19, 6.5], [21, 2], [18, -1], [20, -6]]), '#e9d7a6', { drop: 1.4 });
    g.fillStyle = 'rgba(255, 255, 255, 0.4)';
    g.fillRect(-16, -4, 32, 2.6);
  }),
  /** Fil des cintres, à étirer vers le haut. Ancre : le bas. */
  thread: { box: [2, 100, 2, 0], draw: (g) => rope(g, [[0, 0], [0, -100]], 1.5) },

  /* Mine */
  mound: standing(184, 112, (g) => {
    const rocks: Pt[][] = [
      [[-86, 0], [-78, -36], [-52, -52], [-34, -30], [-30, 0]], [[86, 0], [80, -30], [58, -46], [36, -34], [30, 0]],
      [[-60, 0], [-56, -60], [-26, -92], [6, -84], [8, 0]], [[0, 0], [-6, -84], [30, -96], [56, -58], [62, 0]],
      [[-44, -52], [-20, -96], [20, -100], [44, -62], [30, -44], [-30, -40]],
    ];
    const paths = rocks.map((r, i) => snip(r, i + 3, 2.4, 22));
    halo(g, paths, 3.4);
    paths.forEach((p, i) => cut(g, p, ROCK[i % ROCK.length]!, { drop: 4 }));
    for (let i = 0; i < 9; i++) cut(g, star(-66 + chance(3, i) * 132, -14 - chance(4, i) * 62, 4, 4 + 2 * chance(5, i), 1.8), GOLD);
    const hole = poly([[-27, 0], [-25, -50], [-13, -63], [13, -63], [25, -50], [27, 0]]);
    cut(g, hole, '#1d1420', { drop: 3 });
    const glow = g.createRadialGradient(0, 0, 2, 0, 0, 46);
    glow.addColorStop(0, 'rgba(255, 190, 80, 0.8)');
    glow.addColorStop(1, 'rgba(255, 160, 60, 0)');
    g.fillStyle = glow;
    g.fill(hole);
    plank(g, -33, -56, 9, 56, 21, WOOD, { margin: 1.2, drop: 2 });
    plank(g, 24, -56, 9, 56, 22, WOOD, { margin: 1.2, drop: 2 });
    plank(g, -39, -66, 78, 12, 23, '#9a683c', { margin: 1.2, drop: 3 });
    pin(g, -29, -60, 3);
    pin(g, 29, -60, 3);
  }),
  boards: centred(78, 58, (g) => {
    for (const [a, b, s] of [[[-34, -20], [33, 18], 1], [[-34, 17], [34, -17], 2]] as const) {
      cut(g, bar(a, b, 11, s), '#b98450', { margin: 1.4, drop: 3 });
      pin(g, a[0] + 6, a[1] + (s === 1 ? 4 : -3), 2.4);
      pin(g, b[0] - 6, b[1] + (s === 1 ? -4 : 3), 2.4);
    }
  }),
  rails: standing(138, 16, (g) => {
    for (let i = 0; i < 9; i++) cut(g, slab(-62 + i * 14.6, -6, 7, 7, i), WOOD_DARK);
    cut(g, slab(-66, -10, 132, 3.6, 3), '#aab0b8', { drop: 2 });
  }),
  gantry: standing(74, 158, (g) => {
    const p = [bar([-28, 0], [-5, -138], 8, 1), bar([28, 0], [5, -138], 8, 2), bar([-21, -42], [21, -42], 6, 3), bar([-14, -84], [14, -84], 6, 4), slab(-20, -148, 40, 10, 5)];
    halo(g, p, 2.4);
    p.forEach((q, i) => cut(g, q, i < 2 ? '#9a683c' : WOOD, { drop: 3 }));
  }),
  wheel: centred(66, 66, (g) => {
    halo(g, [round(0, 0, 28)], 2);
    cut(g, cog(0, 0, 12, 29, 24), '#6c7580', { drop: 2 });
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      g.beginPath();
      g.moveTo(Math.cos(a + 0.2) * 6, Math.sin(a + 0.2) * 6);
      g.arc(0, 0, 18.5, a + 0.16, a + 0.88);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    pin(g, 0, 0, 5);
  }),
  heap0: standing(56, 26, (g) => heap(g, 3, 21, 14, 1)),
  heap1: standing(88, 44, (g) => heap(g, 6, 37, 32, 2)),
  heap2: standing(128, 66, (g) => heap(g, 10, 56, 55, 3)),
  coin: centred(20, 20, (g) => {
    cut(g, round(0, 0, 8), '#e59a14', { margin: 1.2 });
    cut(g, round(0, -0.6, 5.6), GOLD);
  }),
  lamp: standing(22, 34, (g) => {
    cut(g, poly([[-7, 0], [7, 0], [5, -18], [-5, -18]]), '#ffd66b', { margin: 1.4, drop: 2 });
    cut(g, slab(-8, -2, 16, 4, 1), INK);
    cut(g, poly([[-7, -18], [7, -18], [0, -27]]), INK);
  }),
  glint: centred(30, 30, (g) => cut(g, star(0, 0, 4, 13, 3.4), '#fff6cf', { margin: 1 })),

  /* Effets */
  shadow: centred(200, 44, (g) => {
    g.fillStyle = INK;
    g.beginPath();
    g.ellipse(0, 0, 98, 20, 0, 0, 7);
    g.fill();
  }),
  /** Soleil de théâtre derrière un nouvel âge. Dessiné à demi-taille, comme tout ce qui est grand et simple. */
  rays: centred(260, 260, (g) => {
    const n = 18;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const w = (Math.PI / n) * (0.8 + 0.3 * chance(8, i));
      cut(g, poly([[0, 0], [Math.cos(a - w / 2) * 128, Math.sin(a - w / 2) * 128], [Math.cos(a + w / 2) * 128, Math.sin(a + w / 2) * 128]]), i % 2 ? '#fff3c4' : '#ffd24a');
    }
    g.globalCompositeOperation = 'destination-in';
    const f = g.createRadialGradient(0, 0, 30, 0, 0, 128);
    f.addColorStop(0, 'rgba(0, 0, 0, 1)');
    f.addColorStop(0.6, 'rgba(0, 0, 0, 0.75)');
    f.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = f;
    g.fillRect(-130, -130, 260, 260);
    g.globalCompositeOperation = 'source-over';
  }),
  /** Halo doux, additionné au décor. */
  halo: centred(128, 128, (g) => {
    const f = g.createRadialGradient(0, 0, 2, 0, 0, 63);
    f.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    f.addColorStop(0.35, 'rgba(255, 255, 255, 0.4)');
    f.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = f;
    g.fillRect(-64, -64, 128, 128);
  }),
  /** Dalle de papier : l'anneau de capture des avant-postes en est pavé. Blanche, teintée à l'affichage. */
  tile: centred(40, 24, (g) => {
    const p = snip([[-15, -7], [15, -7], [13, 7], [-13, 7]], 3, 0.8);
    cut(g, p, '#ffffff', { margin: 2.4, drop: 2.4 });
  }),
  burst: centred(96, 96, (g) => {
    cut(g, star(0, 0, 9, 45, 22), '#f2471f', { margin: 1.6 });
    cut(g, star(0, 0, 9, 34, 17, -1.2), '#ffb521', { drop: 1.6 });
    cut(g, star(0, 0, 8, 20, 11, -1.4), '#fff6d8', { drop: 1.2 });
  }),
  /** Trou déchiré dans le décor, d'où sort la horde : des lambeaux de carton, puis des anneaux de plus en plus noirs. À demi-taille. */
  vortex0: centred(272, 272, (g) => {
    const flaps = Array.from({ length: 15 }, (_, i): Path2D => {
      const at = (a: number, d: number): Pt => [Math.cos(a) * d, Math.sin(a) * d];
      const a = (i / 15) * Math.PI * 2 + (chance(3, i) - 0.5) * 0.16;
      const w = 0.24 + 0.08 * chance(4, i);
      return poly([at(a - w, 88), at(a - w * 0.5, 98), at(a + (chance(5, i) - 0.5) * 0.24, 112 + 18 * chance(6, i)), at(a + w * 0.5, 100), at(a + w, 88)]);
    });
    halo(g, flaps, 2);
    flaps.forEach((p, i) => cut(g, p, mixHex('#c79b62', '#8a5f36', chance(7, i)), { drop: 2.4 }));
  }),
  vortex1: centred(208, 208, (g) => ragged(g, 97, 19, '#8a4dff', '#5f2fc0', 7)),
  vortex2: centred(168, 168, (g) => ragged(g, 77, 15, '#4a2a88', '#34195f', 11)),
  vortex3: centred(124, 124, (g) => ragged(g, 56, 12, '#24123f', '#120a1c', 15)),
  eyes: centred(56, 28, (g) => {
    for (const s of [-1, 1]) {
      cut(g, poly([[s * 24, -9], [s * 5, 1], [s * 8, 9], [s * 20, 7]]), '#ffe14d', { margin: 1 });
      cut(g, round(s * 13, 2, 2.6, 5), INK);
    }
  }),
} as const satisfies Record<string, Piece>;

export type PropName = keyof typeof PIECES;

/** Tas de pièces : des rangs de plus en plus courts, du fond vers l'avant. */
function heap(g: Pen, rows: number, half: number, high: number, seed: number): void {
  const rnd = dice(seed + 50);
  const coins: { x: number; y: number; r: number; tone: number }[] = [];
  for (let r = rows - 1; r >= 0; r--) {
    const t = r / rows;
    const wide = half * (1 - t ** 1.25);
    const n = Math.max(1, Math.round((wide * 2) / 8.5));
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
      coins.push({ x: u * wide + (rnd() - 0.5) * 5, y: -4 - t * high + Math.abs(u) * 3 + (rnd() - 0.5) * 3, r: 6 + rnd() * 1.6, tone: rnd() });
    }
  }
  halo(g, coins.map((c) => round(c.x, c.y, c.r, c.r * 0.62)), 2.2);
  for (const c of coins) {
    cut(g, round(c.x, c.y + 1.8, c.r, c.r * 0.62), '#b8740d');
    cut(g, round(c.x, c.y, c.r, c.r * 0.62), mixHex('#f3a81c', '#ffd84f', c.tone));
  }
}

/** Anneau de papier déchiqueté, plus sombre au milieu. */
function ragged(g: Pen, R: number, n: number, rim: string, core: string, seed: number): void {
  const shape = (r: number, s: number): Path2D => poly(Array.from({ length: n * 2 }, (_, i): Pt => {
    const a = (i / (n * 2)) * Math.PI * 2 + (chance(s, i) - 0.5) * 0.12;
    const d = r * (i % 2 ? 0.86 : 1) * (0.94 + 0.12 * chance(s + 1, i));
    return [Math.cos(a) * d, Math.sin(a) * d];
  }));
  cut(g, shape(R, seed), rim, { drop: 2.6 });
  cut(g, shape(R * 0.86, seed + 2), core);
}

/* ───────── Familles ───────── */

const CONFETTI: readonly Piece[] = [
  centred(16, 12, (g) => cut(g, slab(-6, -4, 12, 8, 1), '#ffffff')),
  centred(14, 14, (g) => cut(g, round(0, 0, 5.4), '#ffffff')),
  centred(16, 14, (g) => cut(g, poly([[-6, 5], [6, 5], [0, -5.5]]), '#ffffff')),
  centred(28, 12, (g) => {
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3.6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-11, 2);
    g.bezierCurveTo(-6, -8, -2, 9, 3, -1);
    g.bezierCurveTo(6, -7, 9, 1, 11, -2);
    g.stroke();
  }),
];
const SCRAPS: readonly Piece[] = [
  centred(34, 28, (g) => {
    cut(g, snip([[-14, -9], [11, -11], [14, 6], [-3, 11], [-13, 6]], 3, 1.6, 8), '#b98a55', { margin: 1.6 });
    flutes(g, -9, 2, 19, 4.5);
  }),
  centred(30, 26, (g) => cut(g, snip([[-11, -8], [10, -6], [7, 9], [-9, 7]], 5, 1.8, 7), '#8d6a44', { margin: 1.6 })),
  centred(40, 14, (g) => cut(g, poly([[-17, -2], [-4, -4], [17, -1], [3, 4], [-12, 3]]), '#9a683c', { margin: 1 })),
  centred(24, 24, (g) => cut(g, snip([[-8, -8], [8, -7], [7, 8], [-7, 7]], 8, 2, 6), '#e9dfc9', { margin: 1 })),
];
const cloud = (r: number, seed: number, color: string): Piece => centred(r * 2.6, r * 2.4, (g) => {
  const lobes = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2 + chance(seed, i);
    return round(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.42, r * (0.42 + 0.16 * chance(seed + 1, i)), undefined, 16, i);
  });
  halo(g, lobes, 1.6);
  lobes.forEach((p, i) => cut(g, p, mixHex(color, '#ffffff', 0.1 + 0.5 * chance(seed + 2, i)), { drop: 2 }));
});
const PUFFS: readonly Piece[] = [cloud(34, 1, '#cfc8c0'), cloud(30, 4, '#bdb6b0'), cloud(26, 7, '#d8d2ca'), cloud(22, 9, '#c6bfb8')];
const flame = (i: number, [out, mid, core]: readonly [string, string, string]): Piece => ({
  box: [22, 62, 22, 3],
  draw: (g) => {
    const s = (i % 2 ? 1 : -1) * (3 + i);
    const tongue = (w: number, h: number): Path2D => {
      const p = new Path2D();
      p.moveTo(-w, 0);
      p.bezierCurveTo(-w * 1.3, -h * 0.5, -w * 0.3 + s, -h * 0.55, s, -h);
      p.bezierCurveTo(w * 0.4 + s, -h * 0.62, w * 1.4, -h * 0.4, w, 0);
      p.closePath();
      return p;
    };
    cut(g, tongue(15, 54 + i * 2), out, { margin: 1.6 });
    cut(g, tongue(10.5, 38 + i), mid, { drop: 1 });
    cut(g, tongue(6, 22), core, { drop: 1 });
  },
});
const FLAMES: readonly Piece[] = [0, 1, 2, 3].map((i) => flame(i, ['#e8431c', '#ff8f1f', '#ffe066']));
const GHOSTS: readonly Piece[] = [0, 1, 2, 3].map((i) => flame(i, ['#1f9a4a', '#4fd06a', '#d8ffb0']));

/* ───────── Tirages de planches ───────── */

/** Cadres d'une planche, réduits en px-monde. Aucun si le navigateur ne sait pas les filtrer : Safari en est là. */
async function prints(entry: ArtEntry | null, pick: readonly number[], shrink: number, filter = ''): Promise<Piece[]> {
  if (!entry?.frames || (filter && !('filter' in CanvasRenderingContext2D.prototype))) return [];
  const image = await loadBitmap(entry.file);
  if (!image) return [];
  const k = (entry.k ?? 1) / shrink;
  return pick.flatMap((i): Piece[] => {
    const f = entry.frames![i];
    if (!f) return [];
    const [x, y, w, h, ax, ay] = f;
    return [{
      box: [ax / k, ay / k, (w - ax) / k, (h - ay) / k],
      draw: (g) => {
        g.filter = filter || 'none';
        g.drawImage(image, x, y, w, h, -ax / k, -ay / k, w / k, h / k);
        g.filter = 'none';
      },
    }];
  });
}

async function badge(name: string, size: number, sit = false): Promise<Piece | null> {
  const at = icon(name);
  const entry = at && art(`icons_${[1, 2, 3, 4, 5, 6, 7, 8].find((i) => art(`icons_${i}`)?.names?.includes(name)) ?? 0}`);
  const image = entry ? await loadBitmap(entry.file) : null;
  if (!at || !image) return null;
  const draw = (g: Pen): void => g.drawImage(image, at.x, at.y, at.size, at.size, -size / 2, sit ? -size : -size / 2, size, size);
  return sit ? { box: [size / 2, size, size / 2, 0], draw } : centred(size, size, draw);
}

export interface Stock {
  prop(name: PropName): Texture;
  readonly puffs: readonly Texture[];
  readonly flames: readonly Texture[];
  /** Flammes vertes des morts et des reptiles. */
  readonly ghosts: readonly Texture[];
  readonly confetti: readonly Texture[];
  readonly scraps: readonly Texture[];
  /** Wagonnet plein, coffre, épées croisées. Null si la planche d'icônes manque. */
  readonly cart: Texture | null;
  readonly chest: Texture | null;
  readonly swords: Texture | null;
  /** Masse à manche de bois, tête en haut à droite. */
  readonly hammer: Texture | null;
}

async function build(): Promise<{ stock: Stock; free(): void }> {
  const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
  const orOwn = (list: Piece[], own: readonly Piece[]): readonly Piece[] => (list.length ? list : own);
  const [puffs, flames, ghosts, scraps, cart, chest, swords, hammer] = await Promise.all([
    prints(art('fx_smoke'), range(6), 0.62), prints(art('fx_flames'), range(8), 0.72), prints(art('fx_flames'), range(8), 0.72, 'hue-rotate(96deg) saturate(1.15)'),
    prints(art('fx_debris'), [0, 1, 4, 10, 13], 0.8), badge('mine', 62, true), badge('chest', 54, true), badge('melee', 58), badge('hammer', 74),
  ]);
  const names = Object.keys(PIECES) as PropName[];
  const groups: (readonly Piece[])[] = [
    names.map((n) => PIECES[n]), orOwn(puffs, PUFFS), orOwn(flames, FLAMES), orOwn(ghosts, GHOSTS), CONFETTI, orOwn(scraps, SCRAPS),
    [cart, chest, swords, hammer].filter((p) => p !== null),
  ];
  const all = groups.flat();
  const { slots, height } = shelve(all.map((p) => [Math.ceil((p.box[0] + p.box[2]) * K), Math.ceil((p.box[1] + p.box[3]) * K)] as const), 2048, 4);
  const { canvas: sheet, g } = canvas(2048, height);
  const paint = (p: Piece, i: number): void => {
    const s = slots[i]!;
    g.save();
    g.beginPath();
    g.rect(s.x, s.y, s.w, s.h);
    g.clip();
    g.translate(s.x + p.box[0] * K, s.y + p.box[1] * K);
    g.scale(K, K);
    p.draw(g);
    g.restore();
  };
  // Les lumières, les ombres et les tirages de planches ne reçoivent pas de grain : ils ont déjà leur matière.
  const bare = (i: number): boolean => i >= names.length || names[i] === 'halo' || names[i] === 'shadow';
  all.forEach((p, i) => bare(i) || paint(p, i));
  grain(g, sheet.width, sheet.height);
  all.forEach((p, i) => bare(i) && paint(p, i));
  const source = imageSource({
    resource: sheet, resolution: K, alphaMode: 'premultiply-alpha-on-upload', autoGenerateMipmaps: true, scaleMode: 'linear',
  });
  const textures = all.map((p, i) => {
    const s = slots[i]!;
    return new Texture({
      source, frame: new Rectangle(s.x / K, s.y / K, s.w / K, s.h / K),
      defaultAnchor: { x: p.box[0] / (p.box[0] + p.box[2]), y: p.box[1] / (p.box[1] + p.box[3]) },
    });
  });
  let from = 0;
  const [props, puffT, flameT, ghostT, confettiT, scrapT, badges] = groups.map((l) => textures.slice(from, (from += l.length)));
  const byName = new Map(names.map((n, i) => [n, props![i]!]));
  const extra = [cart, chest, swords, hammer].map((p) => (p ? badges!.shift()! : null));
  return {
    stock: {
      prop: (n) => byName.get(n)!, puffs: puffT!, flames: flameT!, ghosts: ghostT!, confetti: confettiT!, scraps: scrapT!, cart: extra[0]!, chest: extra[1]!, swords: extra[2]!,
      hammer: extra[3]!,
    },
    free: () => {
      for (const t of textures) t.destroy();
      source.destroy();
    },
  };
}

let shared: Promise<{ stock: Stock; free(): void }> | null = null;
let users = 0;

/** À rendre avec releaseStock(), autant de fois que demandé. */
export function acquireStock(): Promise<Stock> {
  users++;
  shared ??= build();
  return shared.then((s) => s.stock);
}
export function releaseStock(): void {
  if (--users > 0) return;
  const gone = shared;
  shared = null;
  void gone?.then((s) => s.free());
}
