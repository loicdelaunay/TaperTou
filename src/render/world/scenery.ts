import type { MapId } from '../../sim/types';

export const PLANES = ['sky', 'far', 'mid', 'ground', 'front'] as const;
export type PlaneId = (typeof PLANES)[number];

export interface Theme {
  /** Couleur du papier calque posé devant les plans lointains (rvb 0..1). */
  haze: [number, number, number];
  /** Force du papier calque, 1 = normale. */
  veil: number;
  sky: string[];
  far: string[];
  mid: string[];
  ground: string[];
  front: string[];
}

export const THEMES: Record<MapId, Theme> = {
  canyon: { haze: [0.95, 0.88, 0.76], veil: 1, sky: ['#7fb7b8', '#c8d6c4', '#f0d9a8'], far: ['#c98a6a', '#b9694a'], mid: ['#a5502f', '#7f3a24'], ground: ['#d9a24a', '#c88f5c', '#a9562f', '#7c3a23'], front: ['#4a2219', '#3a1a16'] },
  jungle: { haze: [0.86, 0.93, 0.82], veil: 1, sky: ['#6fb7a8', '#b8d79a', '#e3e6a4'], far: ['#7fae9a', '#5f957f'], mid: ['#3f7a4a', '#2f5f3a'], ground: ['#5f8a3f', '#4a7038', '#3a5a30', '#2a4326'], front: ['#1f3a28', '#172c20'] },
  scrapyard: { haze: [0.92, 0.85, 0.72], veil: 1, sky: ['#c98a3f', '#d9a95a', '#e9c98a'], far: ['#9a8a7a', '#7f7468'], mid: ['#7a5f48', '#5f4a3c'], ground: ['#a08f7c', '#857666', '#6a5c50', '#4c423c'], front: ['#2c2830', '#221f28'] },
  tundra: { haze: [0.88, 0.94, 0.97], veil: 1, sky: ['#274a6a', '#4f8a96', '#a8d8c8'], far: ['#a9c9d9', '#88b0c6'], mid: ['#5f8aa0', '#466f88'], ground: ['#eef4f6', '#d3e3ea', '#b2cbd8', '#8caabd'], front: ['#22384f', '#1a2c40'] },
  necropolis: { haze: [0.68, 0.8, 0.77], veil: 1, sky: ['#1f3f4a', '#2f5f62', '#4f8478'], far: ['#4f7c78', '#3f6664'], mid: ['#4a5450', '#3a4242'], ground: ['#6f7d68', '#586656', '#445046', '#313a36'], front: ['#1c1f28', '#15171f'] },
};

/** PROVISOIRE : aplats, remplacés par le vrai dessin de secours. */
export function drawPlane(map: MapId, id: PlaneId, scale: number): HTMLCanvasElement {
  const dims: Record<PlaneId, [number, number]> = { sky: [3072, 1300], far: [4096, 660], mid: [4096, 800], ground: [4096, 426], front: [4096, 250] };
  const [w, h] = dims[id];
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * scale);
  cv.height = Math.round(h * scale);
  const g = cv.getContext('2d')!;
  g.scale(scale, scale);
  const colors = THEMES[map][id];
  const n = colors.length;
  colors.forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath();
    const y0 = id === 'sky' ? (i * h) / n : (i * h * (id === 'ground' ? 1 : 0.5)) / n;
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += 32) g.lineTo(x, y0 + (id === 'sky' && i === 0 ? -10 : 24 + 18 * Math.sin(x * 0.006 + i * 2) + 8 * Math.sin(x * 0.031 + i)));
    g.lineTo(w, h);
    g.fill();
  });
  return cv;
}

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext('2d')!];
};

/** Tranche de carton ondulé, raccord en largeur : deux feuilles et la cannelure entre elles. */
export function drawEdge(): HTMLCanvasElement {
  const W = 512;
  const H = 58;
  const [cv, g] = canvas(W, H);
  const step = 32;
  // Ombre courte et nette sur la façade.
  g.fillStyle = 'rgb(26 17 38 / 0.55)';
  g.fillRect(0, 40, W, 18);
  g.fillStyle = '#3b2418';
  g.fillRect(0, 8, W, 32);
  const wave = (dy: number): void => {
    g.beginPath();
    for (let x = -8; x <= W + 8; x += 2) g.lineTo(x, 24 + dy + 11 * Math.sin((x / step) * Math.PI * 2));
    g.stroke();
  };
  g.lineWidth = 9;
  g.strokeStyle = '#8a6237';
  wave(1.5);
  g.lineWidth = 6;
  g.strokeStyle = '#c4985f';
  wave(-0.5);
  g.lineWidth = 1.5;
  g.strokeStyle = '#e8cb9b';
  wave(-3);
  // Feuille du dessus, un peu mâchée, et feuille du dessous.
  const sheetAt = (y: number, h: number, light: string, body: string, seed: number): void => {
    const rough = (x: number): number => 0.9 * Math.sin(x * 0.196 + seed) + 0.7 * Math.sin(x * 0.4418 + seed * 2);
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    for (let x = W; x >= 0; x -= 4) g.lineTo(x, y + h + rough((x / W) * 512));
    g.fill();
    g.fillStyle = light;
    g.fillRect(0, y, W, 2.5);
  };
  sheetAt(0, 11, '#efd3a4', '#c89c63', 1);
  sheetAt(36, 7, '#d9b27c', '#a67b48', 4);
  return cv;
}

/** Façade de la scène, si la matière sombre manque. */
export function drawPanel(): HTMLCanvasElement {
  const [cv, g] = canvas(64, 64);
  g.fillStyle = '#211830';
  g.fillRect(0, 0, 64, 64);
  return cv;
}
