import { CanvasSource, Texture } from 'pixi.js';
import type { UvRect } from './paper';
import { dice } from './random';

/**
 * La boîte à accessoires : tout ce qui s'ajoute aux marionnettes sans être dessiné sur leur planche (ombre, étoiles, attaches
 * parisiennes, ressorts, bulle, flammes, fente du plancher...). Découpée une fois au ciseau sur un seul canevas, donc une
 * seule texture pour tout le monde.
 */

export const PAPER_WHITE = 0xfbfaf4;
export const INK = 0x1a1126;
export const KRAFT = 0xd6ad78;

type Pen = CanvasRenderingContext2D;
type Pt = readonly [number, number];

/** Pixels de canevas par px-monde. */
const DENSITY = 2;

function poly(g: Pen, pts: readonly Pt[], close = true): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  if (close) g.closePath();
}

/** Découpe : marge blanc cassé, couleur, puis un filet sombre pour l'épaisseur du papier. */
function cut(g: Pen, fill: string, margin = 2.4, edge = 0.22): void {
  g.lineJoin = 'round';
  if (margin > 0) {
    g.strokeStyle = '#fbfaf4';
    g.lineWidth = margin * 2;
    g.stroke();
  }
  g.fillStyle = fill;
  g.fill();
  if (edge > 0) {
    g.strokeStyle = `rgb(26 17 38 / ${edge})`;
    g.lineWidth = 0.7;
    g.stroke();
  }
}

const ring = (n: number, r: (i: number) => number, turn = -Math.PI / 2): Pt[] =>
  Array.from({ length: n }, (_, i) => {
    const a = turn + (i * Math.PI * 2) / n;
    return [Math.cos(a) * r(i), Math.sin(a) * r(i)] as const;
  });

/** Étoile pliée : chaque branche a un pan clair et un pan sombre. */
function foldedStar(g: Pen, R: number, light: string, dark: string): void {
  const pts = ring(10, (i) => (i % 2 ? R * 0.46 : R));
  poly(g, pts);
  cut(g, light, R * 0.24, 0.35);
  for (let i = 0; i < 10; i += 2) {
    poly(g, [[0, 0], pts[i]!, pts[(i + 1) % 10]!]);
    g.fillStyle = dark;
    g.fill();
  }
}

function brass(g: Pen, r: number): void {
  g.beginPath();
  g.arc(0, 0, r, 0, 7);
  const s = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
  s.addColorStop(0, '#fff0b8');
  s.addColorStop(0.45, '#e2b04a');
  s.addColorStop(1, '#8a5c15');
  g.fillStyle = s;
  g.fill();
  g.strokeStyle = 'rgb(60 36 8 / .7)';
  g.lineWidth = 0.7;
  g.stroke();
}

function flame(g: Pen, lean: number, h: number): void {
  const tongue = (k: number, fill: string, margin: number): void => {
    g.beginPath();
    g.moveTo(0, 13);
    g.bezierCurveTo(-11 * k, 13, -11 * k, 1 * k, -5 * k + lean, -5 * k);
    g.lineTo(-3 * k + lean, 1 * k);
    g.quadraticCurveTo(0 + lean, -h * 0.5 * k, 2 * k + lean * 2, -h * k);
    g.quadraticCurveTo(4 * k + lean, -3 * k, 7 * k + lean * 0.5, -6 * k);
    g.bezierCurveTo(12 * k, 2 * k, 11 * k, 13, 0, 13);
    g.closePath();
    cut(g, fill, margin, 0.12);
  };
  tongue(1, '#ee4a1c', 2);
  tongue(0.72, '#ff8f1f', 0);
  tongue(0.42, '#ffd84a', 0);
}

function puff(g: Pen, seed: number): void {
  const rnd = dice(seed);
  const lobes = Array.from({ length: 6 }, (_, i) => [-10 + i * 4 + rnd() * 2, 2 - Math.sin((i / 5) * Math.PI) * 5 + rnd() * 2, 4 + rnd() * 3] as const);
  for (const [margin, fill] of [[1.8, '#fbfaf4'], [0, '#d9c6a4']] as const) {
    g.beginPath();
    for (const [x, y, r] of lobes) {
      g.moveTo(x + r + margin, y);
      g.arc(x, y, r + margin, 0, 7);
    }
    g.fillStyle = fill;
    g.fill();
  }
  g.beginPath();
  for (const [x, y, r] of lobes) {
    g.moveTo(x + r * 0.72 - 1, y - 1.2);
    g.arc(x - 1, y - 1.2, r * 0.72, 0, 7);
  }
  g.fillStyle = '#efe3cb';
  g.fill();
}

function bird(g: Pen, up: boolean): void {
  // Oiseau plié : corps, queue, puis l'aile de devant.
  poly(g, [[-11, 2], [-4, -1], [6, -2], [12, 1], [5, 5], [-3, 5]]);
  cut(g, '#fff7dc', 1.8, 0.35);
  poly(g, [[8, -1.4], [13.5, 1], [8, 2.6]]);
  cut(g, '#f79a1c', 0, 0.3);
  poly(g, up ? [[-4, 1], [-7, -11], [4, 0]] : [[-4, 1], [-5, 11], [4, 2]]);
  cut(g, '#ffd95e', 1.2, 0.35);
  g.beginPath();
  g.arc(6.6, 0.2, 1, 0, 7);
  g.fillStyle = '#1a1126';
  g.fill();
}

function gear(g: Pen, R: number, teeth: number, fill: string): void {
  const pts: Pt[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const w = Math.PI / teeth;
    for (const [d, r] of [[-0.55, 0.76], [-0.36, 1], [0.36, 1], [0.55, 0.76]] as const) pts.push([Math.cos(a + d * w) * R * r, Math.sin(a + d * w) * R * r]);
  }
  poly(g, pts);
  cut(g, fill, 1.8, 0.4);
  g.beginPath();
  g.arc(0, 0, R * 0.5, 0, 7);
  g.strokeStyle = 'rgb(26 17 38 / .3)';
  g.lineWidth = 1.4;
  g.stroke();
  g.beginPath();
  g.arc(0, 0, R * 0.24, 0, 7);
  g.fillStyle = '#2d2140';
  g.fill();
}

function plate(g: Pen, seed: number, fill: string): void {
  const rnd = dice(seed);
  const j = (): number => (rnd() - 0.5) * 5;
  const pts: Pt[] = [[-13 + j(), -8 + j()], [2 + j(), -10 + j()], [13 + j(), -6 + j()], [12 + j(), 8 + j()], [-3 + j(), 10 + j()], [-14 + j(), 6 + j()]];
  poly(g, pts);
  cut(g, fill, 1.8, 0.4);
  for (const [x, y] of [[-8, -3], [7, -2], [-4, 5]] as const) {
    g.save();
    g.translate(x, y);
    brass(g, 1.5);
    g.restore();
  }
}

/** Boulette de papier froissé, en gris clair : la teinte est donnée au moment de la poser. */
function ball(g: Pen): void {
  const rnd = dice(41);
  const outer = ring(13, () => 27 + rnd() * 4);
  const inner = ring(7, () => 13 + rnd() * 6, 0.3);
  poly(g, outer);
  cut(g, '#f4f1e8', 0, 0.5);
  outer.forEach((p, i) => {
    const q = outer[(i + 1) % outer.length]!;
    const m = inner[Math.floor((i / outer.length) * inner.length)]!;
    poly(g, [p, q, m]);
    const v = Math.round(186 + 62 * rnd() - 26 * Math.max(0, m[1] / 20));
    g.fillStyle = `rgb(${v} ${v - 3} ${v - 9})`;
    g.fill();
  });
  inner.forEach((p, i) => {
    poly(g, [p, inner[(i + 1) % inner.length]!, [2, -3]]);
    const v = Math.round(200 + 52 * rnd());
    g.fillStyle = `rgb(${v} ${v - 2} ${v - 7})`;
    g.fill();
  });
  g.strokeStyle = 'rgb(26 17 38 / .16)';
  g.lineWidth = 0.8;
  for (const p of inner) {
    poly(g, [[2, -3], p], false);
    g.stroke();
  }
}

function bubble(g: Pen): void {
  // Papier calque tendu : un voile, un bord net, quelques plis et deux reflets.
  const pts = ring(22, (i) => 58 + (i % 2 ? 0.8 : -0.4));
  poly(g, pts);
  const veil = g.createRadialGradient(-14, -18, 10, 0, 0, 60);
  veil.addColorStop(0, 'rgb(236 250 255 / .10)');
  veil.addColorStop(0.72, 'rgb(190 232 250 / .20)');
  veil.addColorStop(1, 'rgb(150 214 244 / .46)');
  g.fillStyle = veil;
  g.fill();
  g.strokeStyle = 'rgb(255 255 255 / .22)';
  g.lineWidth = 1;
  for (const [a, b] of [[2, 9], [5, 16], [13, 20], [0, 14]] as const) {
    poly(g, [pts[a]!, pts[b]!], false);
    g.stroke();
  }
  poly(g, pts);
  g.strokeStyle = 'rgb(255 255 255 / .85)';
  g.lineWidth = 2.6;
  g.stroke();
  g.strokeStyle = 'rgb(23 163 184 / .5)';
  g.lineWidth = 0.9;
  poly(g, ring(22, () => 54.5));
  g.stroke();
  g.fillStyle = 'rgb(255 255 255 / .8)';
  poly(g, [[-41, -26], [-27, -42], [-20, -40], [-37, -19]]);
  g.fill();
  poly(g, [[-45, -14], [-41, -18], [-40, -8], [-45, -5]]);
  g.fill();
}

function halo(g: Pen): void {
  const n = 16;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const w = 0.13;
    const R = i % 2 ? 62 : 74;
    poly(g, [[Math.cos(a - w) * 46, Math.sin(a - w) * 46], [Math.cos(a) * R, Math.sin(a) * R], [Math.cos(a + w) * 46, Math.sin(a + w) * 46]]);
    cut(g, i % 2 ? '#fff0b4' : '#ffcf33', 1.6, 0.25);
  }
}

function zigzag(g: Pen, w: number, h: number, folds: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= folds; i++) pts.push([i % 2 ? w : -w, -h + (i / folds) * h * 2]);
  poly(g, pts, false);
  return pts;
}

interface Sketch {
  /** Taille en px-monde. */
  w: number;
  h: number;
  draw(g: Pen): void;
}

const SKETCHES = {
  white: { w: 6, h: 6, draw: (g) => { g.fillStyle = '#fff'; g.fillRect(-4, -4, 8, 8); } },
  shadow: { w: 128, h: 40, draw: (g) => { g.beginPath(); g.ellipse(0, 0, 63, 19, 0, 0, 7); g.fillStyle = '#fff'; g.fill(); } },
  slot: {
    w: 128, h: 26,
    draw: (g) => {
      // Fente découpée dans le plancher : tranche de carton éclairée en bas, vide au milieu.
      g.beginPath();
      g.ellipse(0, 0.6, 63, 11.6, 0, 0, 7);
      g.fillStyle = '#e6c493';
      g.fill();
      g.beginPath();
      g.ellipse(0, -0.8, 61, 9.4, 0, 0, 7);
      g.fillStyle = '#7d5630';
      g.fill();
      g.beginPath();
      g.ellipse(0, 0, 59.5, 8.2, 0, 0, 7);
      g.fillStyle = '#150d20';
      g.fill();
    },
  },
  star: { w: 26, h: 26, draw: (g) => { foldedStar(g, 9.4, '#ffd94a', '#e0a010'); brass(g, 1.9); } },
  pin: { w: 11, h: 11, draw: (g) => brass(g, 4.4) },
  pinOpen: {
    w: 20, h: 22,
    draw: (g) => {
      g.strokeStyle = '#c8922e';
      g.lineWidth = 2;
      g.lineCap = 'round';
      poly(g, [[0, -4], [-3.4, 4], [-7.6, 8]], false);
      g.stroke();
      poly(g, [[0, -4], [3, 5], [6.6, 9]], false);
      g.stroke();
      g.translate(0, -5);
      brass(g, 4.4);
    },
  },
  spring: {
    w: 22, h: 40,
    draw: (g) => {
      g.lineJoin = g.lineCap = 'round';
      zigzag(g, 6.5, 15, 9);
      g.strokeStyle = '#fbfaf4';
      g.lineWidth = 6.4;
      g.stroke();
      g.strokeStyle = '#7f8794';
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = '#c9d0da';
      g.lineWidth = 1;
      g.stroke();
    },
  },
  gear: { w: 34, h: 34, draw: (g) => gear(g, 14, 9, '#c07c3c') },
  gearSmall: { w: 24, h: 24, draw: (g) => gear(g, 9.4, 7, '#a9b0bb') },
  nut: {
    w: 18, h: 18,
    draw: (g) => {
      poly(g, ring(6, () => 6.6, 0.2));
      cut(g, '#9aa2af', 1.5, 0.45);
      g.beginPath();
      g.arc(0, 0, 2.6, 0, 7);
      g.fillStyle = '#2d2140';
      g.fill();
    },
  },
  plateA: { w: 36, h: 28, draw: (g) => plate(g, 5, '#8f98a6') },
  plateB: { w: 36, h: 28, draw: (g) => plate(g, 12, '#b8743a') },
  edge: {
    w: 8, h: 64,
    draw: (g) => {
      // Tranche de carton ondulé, visible quand la figure se présente de profil.
      g.fillStyle = '#c89a62';
      g.fillRect(-3, -32, 6, 64);
      g.strokeStyle = '#8a6136';
      g.lineWidth = 1;
      g.beginPath();
      for (let y = -32; y <= 32; y += 1) g.lineTo(Math.sin(y * 1.1) * 1.7, y);
      g.stroke();
      g.fillStyle = '#fbfaf4';
      g.fillRect(-4, -32, 1.4, 64);
      g.fillRect(2.6, -32, 1.4, 64);
    },
  },
  bubble: { w: 124, h: 124, draw: bubble },
  halo: { w: 158, h: 158, draw: halo },
  flameA: { w: 32, h: 42, draw: (g) => flame(g, -1.5, 17) },
  flameB: { w: 32, h: 42, draw: (g) => flame(g, 1.8, 14) },
  venom: {
    w: 18, h: 18,
    draw: (g) => {
      g.beginPath();
      g.arc(0, 0, 6, 0, 7);
      cut(g, '#86c92e', 1.6, 0.3);
      g.beginPath();
      g.arc(1.4, 1.6, 4, 0, 7);
      g.fillStyle = '#5f9d1c';
      g.fill();
      g.beginPath();
      g.arc(-2.1, -2.2, 1.7, 0, 7);
      g.fillStyle = '#f4ffd8';
      g.fill();
    },
  },
  snow: {
    w: 20, h: 20,
    draw: (g) => {
      // Flocon de papier plié et découpé.
      g.lineCap = 'round';
      for (const [w, c] of [[4, '#7fc4e8'], [2.2, '#f4fcff']] as const) {
        g.strokeStyle = c;
        g.lineWidth = w;
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI + 0.3;
          poly(g, [[Math.cos(a) * 7, Math.sin(a) * 7], [-Math.cos(a) * 7, -Math.sin(a) * 7]], false);
          g.stroke();
        }
      }
    },
  },
  tape: {
    w: 50, h: 18,
    draw: (g) => {
      const pts: Pt[] = [];
      for (let i = 0; i <= 5; i++) pts.push([-22 + (i % 2 ? 2.4 : 0), -6 + i * 2.4]);
      for (let i = 0; i <= 5; i++) pts.push([22 - (i % 2 ? 2.4 : 0), 6 - i * 2.4]);
      poly(g, pts);
      g.fillStyle = 'rgb(243 226 168 / .88)';
      g.fill();
      g.strokeStyle = 'rgb(150 118 50 / .45)';
      g.lineWidth = 0.8;
      g.stroke();
      g.fillStyle = 'rgb(255 255 255 / .35)';
      g.fillRect(-19, -4.2, 38, 2.6);
    },
  },
  target: {
    w: 30, h: 30,
    draw: (g) => {
      for (const [r, c, m] of [[11, '#e23a2a', 2], [7.6, '#fbfaf4', 0], [4.4, '#e23a2a', 0]] as const) {
        poly(g, ring(18, (i) => r + (i % 3 ? 0 : 0.5)));
        cut(g, c, m, 0.2);
      }
      brass(g, 1.6);
    },
  },
  puffA: { w: 38, h: 26, draw: (g) => puff(g, 3) },
  puffB: { w: 38, h: 26, draw: (g) => puff(g, 8) },
  ashA: { w: 14, h: 12, draw: (g) => { poly(g, [[-5, -1], [-1, -4], [4, -3], [5, 1], [1, 4], [-3, 3]]); cut(g, '#2a2024', 0, 0); g.strokeStyle = '#ff7a26'; g.lineWidth = 0.9; poly(g, [[4, -3], [5, 1], [1, 4]], false); g.stroke(); } },
  ashB: { w: 14, h: 12, draw: (g) => { poly(g, [[-5, 1], [-3, -3], [1, -4], [5, -1], [3, 3], [-1, 2]]); cut(g, '#6d6468', 0, 0); } },
  scrap: { w: 16, h: 14, draw: (g) => { poly(g, [[-6, -2], [-1, -5], [5, -3], [6, 2], [0, 5], [-5, 3]]); cut(g, '#fbfaf4', 0, 0.25); } },
  pile: {
    w: 72, h: 20,
    draw: (g) => {
      const rnd = dice(23);
      g.beginPath();
      g.moveTo(-32, 7);
      g.bezierCurveTo(-22, 2, -12, -5, 2, -6);
      g.bezierCurveTo(14, -5, 24, 2, 32, 7);
      g.closePath();
      g.fillStyle = '#332a2e';
      g.fill();
      for (let i = 0; i < 26; i++) {
        const x = (rnd() - 0.5) * 56;
        const y = 6 - rnd() * 11 * (1 - Math.abs(x) / 32);
        g.save();
        g.translate(x, y);
        g.rotate(rnd() * 6);
        g.fillStyle = ['#4b4045', '#1c1518', '#7b7176', '#ff7a26'][i % 13 === 0 ? 3 : i % 3]!;
        g.fillRect(-2.4, -1.3, 4.8, 2.6);
        g.restore();
      }
    },
  },
  ball: { w: 64, h: 64, draw: ball },
  birdA: { w: 32, h: 30, draw: (g) => bird(g, true) },
  birdB: { w: 32, h: 30, draw: (g) => bird(g, false) },
  drop: { w: 12, h: 14, draw: (g) => { poly(g, [[0, -5], [3, 0], [2, 4], [-2, 4], [-3, 0]]); cut(g, '#fff', 0, 0.3); } },
  rod: {
    w: 6, h: 64,
    draw: (g) => {
      g.fillStyle = '#c99a5b';
      g.fillRect(-2.4, -32, 4.8, 64);
      g.fillStyle = '#e8c48c';
      g.fillRect(-1.6, -32, 1.5, 64);
      g.fillStyle = '#8a6136';
      g.fillRect(1.6, -32, 0.9, 64);
    },
  },
  loop: {
    w: 14, h: 14,
    draw: (g) => {
      g.beginPath();
      g.arc(0, 1, 3.6, 0, 7);
      g.strokeStyle = '#8f8570';
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = '#fbfaf4';
      g.lineWidth = 1.7;
      g.stroke();
    },
  },
} satisfies Record<string, Sketch>;

export type PropName = keyof typeof SKETCHES;

export interface Prop extends UvRect {
  /** Demi-taille en px-monde. */
  hw: number;
  hh: number;
}

export interface Props {
  texture: Texture;
  at: Record<PropName, Prop>;
}

export function drawProps(): Props {
  const W = 1024;
  const gap = 6;
  const names = (Object.keys(SKETCHES) as PropName[]).sort((a, b) => SKETCHES[b].h - SKETCHES[a].h);
  const cells: { name: PropName; x: number; y: number; w: number; h: number }[] = [];
  let x = gap;
  let y = gap;
  let row = 0;
  for (const name of names) {
    const w = SKETCHES[name].w * DENSITY;
    const h = SKETCHES[name].h * DENSITY;
    if (x + w + gap > W) {
      x = gap;
      y += row + gap;
      row = 0;
    }
    cells.push({ name, x, y, w, h });
    x += w + gap;
    row = Math.max(row, h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = y + row + gap;
  const g = canvas.getContext('2d')!;
  const at = {} as Record<PropName, Prop>;
  for (const c of cells) {
    const s = SKETCHES[c.name];
    g.save();
    g.beginPath();
    g.rect(c.x, c.y, c.w, c.h);
    g.clip();
    g.translate(c.x + c.w / 2, c.y + c.h / 2);
    g.scale(DENSITY, DENSITY);
    s.draw(g);
    g.restore();
    at[c.name] = { u: c.x / W, v: c.y / canvas.height, du: c.w / W, dv: c.h / canvas.height, hw: s.w / 2, hh: s.h / 2 };
  }
  // Le carré blanc sert de couleur unie : on n'en prend que le cœur, loin des bords.
  const w = at.white;
  at.white = { ...w, u: w.u + w.du * 0.35, v: w.v + w.dv * 0.35, du: w.du * 0.3, dv: w.dv * 0.3 };
  const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear', label: 'accessoires' });
  return { texture: new Texture({ source }), at };
}
