import type { MapId } from '../../sim/types';
import { grainTile } from './lighting';
import { canvas } from './woodwork';

export const PLANES = ['sky', 'far', 'mid', 'ground', 'front'] as const;
export type PlaneId = (typeof PLANES)[number];

export interface Theme {
  /** Couleur du papier calque posé devant les plans lointains (rvb 0..1). */
  haze: [number, number, number];
  /** Force du papier calque et du projecteur, 1 = normale. Sur la neige, la lumière brûlerait le sol. */
  veil: number;
  glow: number;
  /** Papiers du décor de secours, du plus lointain au plus proche. */
  sky: string[];
  far: string[];
  mid: string[];
  ground: string[];
  front: string[];
  /** Astre : couleur, et rayons ou non. */
  star: [string, boolean];
  cloud: string;
}

export const THEMES: Record<MapId, Theme> = {
  canyon: {
    haze: [0.95, 0.88, 0.76], veil: 1, glow: 1, star: ['#f3b53a', true], cloud: '#f4ead8',
    sky: ['#3f7f88', '#7fb3ac', '#d98a5c', '#e3ab62'], far: ['#d9a58a', '#c98766', '#b9694a'], mid: ['#a5502f', '#8a5a3a', '#4f8a4c'],
    ground: ['#d9a24a', '#c88f5c', '#a9562f', '#7c3a23'], front: ['#5a2a1c', '#8a7a3a', '#3a1a16'],
  },
  jungle: {
    haze: [0.86, 0.93, 0.82], veil: 1, glow: 1, star: ['#f1e08a', false], cloud: '#eaf1dc',
    sky: ['#3f9a94', '#7fc0a0', '#b8d79a', '#e3e6a4'], far: ['#9cc4a8', '#7fae9a', '#5f957f'], mid: ['#3f7a4a', '#6b5a3a', '#c46a3a'],
    ground: ['#6f9a44', '#557d3c', '#3d6032', '#2a4326'], front: ['#1f3a28', '#2f5f3a', '#172c20'],
  },
  scrapyard: {
    haze: [0.92, 0.85, 0.72], veil: 1, glow: 1, star: ['#e8d6a8', false], cloud: '#d8c4a0',
    sky: ['#9a4f38', '#c9793f', '#dba550', '#ead08f'], far: ['#b3a390', '#9a8a7a', '#7f7468'], mid: ['#8a5a3c', '#6f7a80', '#b5532f'],
    ground: ['#a08f7c', '#857666', '#6a5c50', '#4c423c'], front: ['#2c2830', '#4a3a34', '#221f28'],
  },
  tundra: {
    haze: [0.88, 0.94, 0.97], veil: 1, glow: 0.4, star: ['#f3f4e6', false], cloud: '#e6f1f4',
    sky: ['#1f3f63', '#33667f', '#5fa39c', '#a8d8c8'], far: ['#c4dbe6', '#a9c9d9', '#88b0c6'], mid: ['#4a7a72', '#7a5f48', '#a9c9d9'],
    ground: ['#eef4f6', '#d3e3ea', '#b2cbd8', '#8caabd'], front: ['#22384f', '#dfeaf0', '#1a2c40'],
  },
  necropolis: {
    haze: [0.5, 0.63, 0.63], veil: 1.45, glow: 1.15, star: ['#f3dd7c', false], cloud: '#6f9a92',
    sky: ['#163440', '#22505a', '#2f6b6a', '#4f8478'], far: ['#6f9a92', '#4f7c78', '#3f6664'], mid: ['#7d857e', '#5a4636', '#4a5450'],
    ground: ['#6f7d68', '#586656', '#445046', '#313a36'], front: ['#1c1f28', '#2f2a3a', '#15171f'],
  },
};

/* ───────────────────────── Décor de secours ─────────────────────────
 * Dessiné par le code si une image manque : mêmes principes que les vraies, des feuilles déchirées superposées,
 * chacune avec son bord clair et son ombre courte.
 */

type Pt = [number, number];
type Pen = CanvasRenderingContext2D;

function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917) >>> 0;
    return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
  };
}

class Paper {
  readonly rnd: () => number;
  constructor(readonly g: Pen, readonly w: number, readonly h: number, seed: number) {
    this.rnd = dice(seed);
  }
  between(a: number, b: number): number {
    return a + (b - a) * this.rnd();
  }

  /** Feuille découpée : ombre, tranche claire, couleur. torn = bord déchiré plutôt que coupé. */
  cut(points: Pt[], color: string, torn = 0, shadow = 8): void {
    const { g } = this;
    const path = (dx: number, dy: number): void => {
      g.beginPath();
      for (const [x, y] of points) g.lineTo(x + dx, y + dy);
      g.closePath();
      g.fill();
    };
    if (shadow > 0) {
      g.fillStyle = 'rgb(26 17 38 / 0.24)';
      path(shadow, shadow * 0.8);
    }
    if (torn > 0) {
      g.fillStyle = '#efe6d4';
      path(0, -torn);
    }
    g.fillStyle = color;
    path(0, 0);
    if (torn === 0) {
      g.strokeStyle = 'rgb(255 255 255 / 0.28)';
      g.lineWidth = 2.5;
      g.stroke();
    }
  }

  /** Ligne d'horizon : profile(x) donne la hauteur, un tremblement imite la déchirure. */
  ridge(profile: (x: number) => number, color: string, rough = 5, torn = 5, step = 22): void {
    const pts: Pt[] = [[0, this.h + 20]];
    for (let x = 0; x <= this.w + step; x += step) pts.push([x, profile(x) + this.between(-rough, rough)]);
    pts.push([this.w + step, this.h + 20]);
    this.cut(pts, color, torn);
  }

  disc(x: number, y: number, r: number, color: string, sides = 22, shadow = 8): void {
    const pts: Pt[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const k = r * this.between(0.97, 1.03);
      pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k]);
    }
    this.cut(pts, color, 0, shadow);
  }

  rays(x: number, y: number, r0: number, r1: number, n: number, color: string): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const d = Math.PI / n / 1.4;
      const tip = r1 * (i % 2 ? 0.86 : 1);
      this.cut([[x + Math.cos(a - d) * r0, y + Math.sin(a - d) * r0], [x + Math.cos(a) * tip, y + Math.sin(a) * tip], [x + Math.cos(a + d) * r0, y + Math.sin(a + d) * r0]], color);
    }
  }

  cloud(x: number, y: number, w: number, color: string): void {
    const { g } = this;
    g.strokeStyle = 'rgb(120 100 80 / 0.55)';
    g.lineWidth = 3;
    for (const dx of [-0.22, 0.2]) {
      g.beginPath();
      g.moveTo(x + dx * w, 0);
      g.lineTo(x + dx * w, y);
      g.stroke();
    }
    const pts: Pt[] = [];
    const n = 16;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([x - w / 2 + t * w, y - Math.sin(t * Math.PI) * w * 0.2 * (1 + 0.45 * Math.sin(t * 19 + x)) + this.between(-4, 4)]);
    }
    for (let i = n; i >= 0; i--) pts.push([x - w / 2 + (i / n) * w, y + w * 0.045 * Math.sin((i / n) * Math.PI) + this.between(-3, 3)]);
    this.cut(pts, color, 3, 14);
  }

  /** Répète un accessoire avec de grands vides irréguliers. */
  scatter(gap: [number, number], draw: (x: number, i: number) => void): void {
    let i = 0;
    for (let x = this.between(gap[0] * 0.3, gap[0]); x < this.w - gap[0] * 0.3; x += this.between(gap[0], gap[1])) draw(x, i++);
  }

  /** Grain de papier par-dessus ce qui est déjà peint, sans toucher à la transparence. */
  grain(): void {
    const { g } = this;
    const pattern = g.createPattern(grainTile(256), 'repeat');
    if (!pattern) return;
    g.save();
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = 0.09;
    g.fillStyle = pattern;
    g.fillRect(0, 0, this.w, this.h);
    g.restore();
  }
}

const wave = (x: number, a: number, b: number, c: number): number => Math.sin(x * a + c) * 0.6 + Math.sin(x * b + c * 2.3) * 0.4;

/** Silhouettes du lointain : chaque carte a son relief. */
const SKYLINE: Record<MapId, (x: number, k: number) => number> = {
  canyon: (x, k) => {
    const m = wave(x, 0.0031, 0.0083, k * 9);
    return m > 0.25 ? 1 : m > 0.1 ? 0.62 : m > -0.2 ? 0.4 : 0.28;
  },
  jungle: (x, k) => 0.5 + 0.26 * wave(x, 0.0042, 0.017, k * 7) + 0.07 * Math.abs(Math.sin(x * 0.021 + k)),
  scrapyard: (x, k) => 0.3 + 0.1 * (Math.floor((x + k * 777) / 190) % 5) + (((x + k * 411) % 610) < 60 ? 0.32 : 0),
  tundra: (x, k) => 0.35 + 0.62 * Math.abs((((x + k * 531) / 620) % 1) * 2 - 1) ** 1.3 * (0.7 + 0.3 * Math.sin(x * 0.0023 + k)),
  necropolis: (x, k) => 0.34 + ((x + k * 377) % 420 < 150 ? 0.2 + 0.24 * (1 - Math.abs(((x + k * 377) % 420) - 75) / 75) : 0.05 * wave(x, 0.01, 0.03, k)),
};

function props(p: Paper, map: MapId, c: string[], tall: number): void {
  const { h } = p;
  const [a, b, d] = c as [string, string, string];
  const slab = (x: number, w: number, y0: number, y1: number, color: string, lean = 0): void =>
    p.cut([[x - w / 2, y1], [x - w / 2 + lean, y0 + p.between(0, 8)], [x + w / 2 + lean, y0 + p.between(0, 8)], [x + w / 2, y1]], color);
  p.scatter([430, 720], (x, i) => {
    const s = tall * p.between(0.6, 1);
    const top = h - s;
    if (map === 'canyon') {
      if (i % 2) {
        slab(x, s * 0.17, top, h, d);
        for (const side of [-1, 1]) {
          slab(x + side * s * 0.24, s * 0.12, top + s * (side < 0 ? 0.3 : 0.18), h - s * 0.36, d);
          slab(x + side * s * 0.13, s * 0.3, h - s * 0.46, h - s * 0.34, d);
        }
      } else for (let k = 0; k < 4; k++) slab(x + p.between(-10, 10), s * (0.5 - k * 0.07), h - (s * (k + 1)) / 4, h - (s * k) / 4 + 6, k % 2 ? b : a);
    } else if (map === 'jungle') {
      if (i % 2) {
        slab(x, s * 0.14, top + s * 0.3, h, b, 14);
        for (let k = 0; k < 7; k++) {
          const r = -Math.PI / 2 + (k - 3) * 0.5;
          const [tx, ty] = [x + 14 + Math.cos(r) * s * 0.5, top + s * 0.34 + Math.sin(r) * s * 0.32];
          p.cut([[x + 14, top + s * 0.4], [(x + tx) / 2 - 14, ty], [tx, ty + 26], [(x + tx) / 2 + 10, ty + 44]], a);
        }
      } else {
        slab(x, s * 0.13, h - s * 0.4, h, '#e8dcc0');
        p.cut([[x - s * 0.34, h - s * 0.38], [x - s * 0.2, h - s * 0.62], [x, h - s * 0.7], [x + s * 0.2, h - s * 0.62], [x + s * 0.34, h - s * 0.38]], d);
      }
    } else if (map === 'scrapyard') {
      if (i % 2) for (let k = 0; k < 3; k++) slab(x + (k - 1) * s * 0.3, s * 0.27, h - s * (k === 1 ? 0.66 : 0.4), h, [a, b, d][k]!);
      else {
        slab(x, s * 0.09, top, h, b);
        slab(x + s * 0.24, s * 0.66, top, top + s * 0.08, b);
        slab(x + s * 0.5, s * 0.02, top + s * 0.06, top + s * 0.36, '#3a3432');
        p.disc(x + s * 0.5, top + s * 0.42, s * 0.09, d, 10);
      }
    } else if (map === 'tundra') {
      slab(x, s * 0.09, h - s * 0.2, h, b);
      for (let k = 0; k < 4; k++) {
        const w = s * (0.62 - k * 0.12);
        const y = h - s * (0.14 + k * 0.2);
        p.cut([[x - w / 2, y], [x, y - s * 0.32], [x + w / 2, y]], a);
        p.cut([[x - w * 0.22, y - s * 0.18], [x, y - s * 0.33], [x + w * 0.22, y - s * 0.18], [x, y - s * 0.14]], '#f3f8fa', 0, 0);
      }
    } else if (i % 2) {
      slab(x, s * 0.1, top + s * 0.25, h, b, 10);
      for (let k = 0; k < 6; k++) {
        const y = top + s * (0.2 + k * 0.08);
        const side = k % 2 ? 1 : -1;
        p.cut([[x + 6, y + 16], [x + side * s * 0.26, y - s * 0.12], [x + side * s * 0.4, y - s * 0.1], [x + side * s * 0.26, y - s * 0.07], [x + 10, y + 34]], b);
      }
    } else {
      const w = s * 0.42;
      const y = h - s * 0.55;
      const lean = p.between(-24, 24);
      p.cut([[x - w / 2, h], [x - w / 2 + lean, y], [x - w * 0.3 + lean, y - w * 0.34], [x + lean, y - w * 0.46], [x + w * 0.3 + lean, y - w * 0.34], [x + w / 2 + lean, y], [x + w / 2, h]], a);
      slab(x, w * 1.35, h - s * 0.08, h, d);
    }
  });
}

/** Image de secours d'un plan. `scale` réduit la taille, comme pour les vraies images. */
export function drawPlane(map: MapId, id: PlaneId, scale: number): HTMLCanvasElement {
  const size: Record<PlaneId, Pt> = { sky: [3072, 1300], far: [4096, 660], mid: [4096, 820], ground: [4096, 426], front: [4096, 240] };
  const [w, h] = size[id];
  const [cv, g] = canvas(Math.round(w * scale), Math.round(h * scale));
  g.scale(cv.width / w, cv.height / h);
  const theme = THEMES[map];
  const p = new Paper(g, w, h, 17 + PLANES.indexOf(id) * 101 + map.length * 7);
  const colors = theme[id];
  if (id === 'sky') {
    g.fillStyle = colors[0]!;
    g.fillRect(0, 0, w, h);
    const [color, rays] = theme.star;
    for (let i = 1; i < colors.length; i++) p.ridge((x) => (h * (i + 0.15)) / (colors.length + 0.6) + 46 * wave(x, 0.0016, 0.0051, i * 3), colors[i]!, 5, 7);
    const [sx, sy] = [w * 0.63, h * 0.27];
    if (rays) p.rays(sx, sy, 170, 300, 16, color);
    p.disc(sx, sy, rays ? 180 : 150, color);
    p.disc(sx, sy, rays ? 120 : 96, '#fff3c4', 18, 5);
    for (let i = 0; i < 6; i++) p.cloud(w * (0.08 + i * 0.17) + p.between(-60, 60), h * p.between(0.16, 0.38), p.between(320, 520), theme.cloud);
  } else if (id === 'far') {
    colors.forEach((c, i) => p.ridge((x) => h - h * SKYLINE[map](x, i + 1) * (0.94 - i * 0.24), c, 3, 4, 18));
  } else if (id === 'mid') {
    props(p, map, colors, h * 0.94);
  } else if (id === 'ground') {
    colors.forEach((c, i) => p.ridge((x) => 30 + (i * h) / colors.length + 18 * wave(x, 0.0046, 0.013, i * 5 + 1), c, 4, 7, 16));
    for (let i = 0; i < 60; i++) {
      const s = p.between(8, 26);
      const [x, y] = [p.between(0, w), p.between(70, h - 20)];
      p.cut([[x - s, y], [x - s * 0.5, y - s * 0.7], [x + s * 0.4, y - s * 0.8], [x + s, y - s * 0.1], [x + s * 0.3, y + s * 0.25]], i % 2 ? '#d8ccb4' : theme.ground[2]!, 0, 4);
    }
  } else {
    p.scatter([300, 620], (x) => {
      const s = p.between(70, 150);
      p.cut([[x - s, h], [x - s * 0.8, h - s * 0.7], [x - s * 0.2, h - s], [x + s * 0.5, h - s * 0.8], [x + s, h]], colors[0]!);
      for (let k = 0; k < 6; k++) {
        const at = x + s * (0.5 + k * 0.12);
        p.cut([[at - 7, h], [at + (k - 2.5) * 16, h - p.between(60, 120)], [at + 7, h]], colors[1]!, 0, 3);
      }
      p.cut([[x + s * 0.2, h], [x + s * 0.4, h - s * 0.45], [x + s * 0.9, h - s * 0.3], [x + s * 1.2, h]], colors[2]!);
    });
  }
  p.grain();
  return cv;
}
