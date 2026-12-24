import type { Frame, UnitSheet } from '../../app/assets';
import type { RaceId, UnitDef } from '../../sim/types';

/**
 * Le pantin de secours : quand aucune planche n'existe pour une unité ni pour ses cousines, on découpe un petit personnage
 * articulé, dix poses comprises, avec sa marge blanche, ses attaches parisiennes et sa ceinture à la couleur du joueur.
 * Même format qu'une vraie planche : le reste du code ne voit pas la différence.
 */

export interface DrawnSheet {
  canvas: HTMLCanvasElement;
  sheet: UnitSheet;
}

type Pen = CanvasRenderingContext2D;

const SKIN: Record<RaceId, readonly [body: string, dark: string, head: string]> = {
  humans: ['#c99467', '#6b4a35', '#ecb98f'],
  reptiles: ['#5c9a45', '#35602c', '#74b355'],
  machines: ['#b8773f', '#6f4726', '#cf9152'],
  undead: ['#d9d0b4', '#5a5468', '#efe8d2'],
};

/** Angles en degrés, 0 = vers le bas, positif = vers l'avant. Un membre = [haut, bas]. */
interface Limbs {
  lean: number;
  legF: [number, number];
  legB: [number, number];
  armF: [number, number];
  armB: [number, number];
  weapon: number;
  drop?: number;
}

const POSES: readonly Limbs[] = [
  { lean: 2, legF: [16, -4], legB: [-18, -14], armF: [28, 78], armB: [-24, 20], weapon: 150 },
  { lean: 8, legF: [36, 14], legB: [-34, -46], armF: [4, 60], armB: [30, 58], weapon: 150 },
  { lean: 4, legF: [4, 0], legB: [10, -62], armF: [20, 72], armB: [-4, 34], weapon: 150, drop: 3 },
  { lean: 8, legF: [-32, -44], legB: [34, 12], armF: [30, 80], armB: [-26, 6], weapon: 150 },
  { lean: -6, legF: [22, 0], legB: [-26, -20], armF: [128, 164], armB: [-120, -160], weapon: 196 },
  { lean: -14, legF: [26, 6], legB: [-20, -40], armF: [-100, -148], armB: [48, 96], weapon: 232 },
  { lean: 20, legF: [46, 4], legB: [-36, -34], armF: [82, 88], armB: [-46, -20], weapon: 92 },
  { lean: 14, legF: [34, 2], legB: [-28, -30], armF: [58, 116], armB: [-60, -30], weapon: 128 },
  { lean: -24, legF: [34, 30], legB: [-6, -22], armF: [96, 60], armB: [-84, -46], weapon: 60 },
  { lean: 0, legF: [0, 0], legB: [0, 0], armF: [0, 0], armB: [0, 0], weapon: 90 },
];

const RAD = Math.PI / 180;
const CELL_W = 260;
const CELL_H = 210;
const FOOT_X = 112;
const FOOT_Y = 190;
const K = 1.5;

export function drawDoll(def: UnitDef): DrawnSheet {
  const [body, dark, head] = SKIN[def.race];
  const wide = def.look.rig === 'brute' || def.role === 'heavy' || def.role === 'giant' ? 1.35 : 1;
  const far = def.weapon.kind !== 'melee';
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * 5;
  canvas.height = CELL_H * 3;
  const g = canvas.getContext('2d')!;
  const frames: Frame[] = POSES.map((p, i) => {
    const x = (i % 5) * CELL_W;
    const y = Math.floor(i / 5) * CELL_H;
    const cx = (i * CELL_W) / 2;
    const cy = CELL_H * 2 + 2;
    const inCell = (ox: number, oy: number, s: number, fn: () => void): void => {
      g.save();
      g.beginPath();
      g.rect(ox, oy, CELL_W * s, CELL_H * s);
      g.clip();
      g.translate(ox + FOOT_X * s, oy + FOOT_Y * s);
      g.scale(K * s, K * s);
      if (i === 9) {
        // Allongé : le même pantin, couché sur le dos.
        g.translate(56, -13);
        g.rotate(-Math.PI / 2);
      }
      fn();
      g.restore();
    };
    inCell(x, y, 1, () => figure(g, p, wide, far, body, dark, head));
    inCell(cx, cy, 0.5, () => sash(g, p, wide, '#fff'));
    return [x, y, CELL_W, CELL_H, FOOT_X, FOOT_Y, cx, cy, CELL_W / 2, CELL_H / 2];
  });
  return {
    canvas,
    sheet: { file: '', k: K, h: 116, frames, muzzle: [52, 66], face: [58, 4, 112] },
  };
}

function limb(g: Pen, x: number, y: number, angles: readonly [number, number], len: readonly [number, number], w: number, fill: string): [number, number] {
  const kx = x + Math.sin(angles[0] * RAD) * len[0];
  const ky = y + Math.cos(angles[0] * RAD) * len[0];
  const ex = kx + Math.sin(angles[1] * RAD) * len[1];
  const ey = ky + Math.cos(angles[1] * RAD) * len[1];
  g.lineCap = g.lineJoin = 'round';
  for (const [color, width] of [['#fbfaf4', w + 5], ['rgb(26 17 38 / .45)', w + 1], [fill, w]] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(kx, ky);
    g.lineTo(ex, ey);
    g.stroke();
  }
  pin(g, kx, ky);
  return [ex, ey];
}

function pin(g: Pen, x: number, y: number): void {
  g.beginPath();
  g.arc(x, y, 2.1, 0, 7);
  g.fillStyle = '#dca63c';
  g.fill();
  g.strokeStyle = '#6d4d06';
  g.lineWidth = 0.7;
  g.stroke();
}

function cutout(g: Pen, fill: string, margin = 2.6): void {
  g.lineJoin = 'round';
  g.strokeStyle = '#fbfaf4';
  g.lineWidth = margin * 2;
  g.stroke();
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = 'rgb(26 17 38 / .45)';
  g.lineWidth = 1;
  g.stroke();
}

/** Épaule et hanche, une fois le buste penché. */
function frameOf(p: Limbs): { hip: number; sx: number; sy: number } {
  const hip = -44 - (p.drop ?? 0);
  return { hip, sx: Math.sin(p.lean * RAD) * 34, sy: hip - Math.cos(p.lean * RAD) * 34 };
}

function figure(g: Pen, p: Limbs, wide: number, far: boolean, body: string, dark: string, head: string): void {
  const { hip, sx, sy } = frameOf(p);
  const w = 11 * wide;
  limb(g, sx - 9 * wide, sy + 5, p.armB, [20, 20], 8 * wide, dark);
  limb(g, -6 * wide, hip, p.legB, [21, 21], 9 * wide, dark);
  limb(g, 6 * wide, hip, p.legF, [21, 21], 9 * wide, body);
  g.beginPath();
  g.moveTo(-w, hip + 4);
  g.lineTo(w, hip + 4);
  g.lineTo(sx + 15 * wide, sy + 2);
  g.lineTo(sx - 15 * wide, sy);
  g.closePath();
  cutout(g, body);
  // Tête ronde, un œil malin et un sourcil.
  const hx = sx + 4 + p.lean * 0.12;
  const hy = sy - 17;
  g.beginPath();
  g.ellipse(hx, hy, 17, 18, 0, 0, 7);
  cutout(g, head);
  g.fillStyle = '#1a1126';
  for (const dx of [3, 11]) {
    g.beginPath();
    g.arc(hx + dx, hy - 1, 2.3, 0, 7);
    g.fill();
  }
  g.strokeStyle = '#1a1126';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(hx - 1, hy - 8);
  g.lineTo(hx + 14, hy - 5);
  g.moveTo(hx + 2, hy + 8);
  g.lineTo(hx + 11, hy + 7);
  g.stroke();
  const [ax, ay] = limb(g, sx + 9 * wide, sy + 5, p.armF, [20, 20], 8 * wide, body);
  // Bâton ou tube, selon que l'on tape ou que l'on tire.
  const a = p.weapon * RAD;
  const [dx, dy] = [Math.sin(a), Math.cos(a)];
  for (const [color, width] of [['#fbfaf4', far ? 11 : 13], [far ? '#7f8794' : '#8a5a33', far ? 6 : 8]] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(ax - dx * 8, ay - dy * 8);
    g.lineTo(ax + dx * 30, ay + dy * 30);
    g.stroke();
  }
  pin(g, sx + 9 * wide, sy + 5);
  pin(g, 6 * wide, hip);
}

function sash(g: Pen, p: Limbs, wide: number, fill: string): void {
  const { hip, sx, sy } = frameOf(p);
  const w = 11.5 * wide;
  const mx = (t: number): number => sx * t;
  const my = (t: number): number => hip + (sy - hip) * t;
  g.beginPath();
  g.moveTo(-w + mx(0.05), my(0.05));
  g.lineTo(w + mx(0.05), my(0.05));
  g.lineTo(mx(0.95) + 14 * wide, my(0.72));
  g.lineTo(mx(0.95) - 14.5 * wide, my(0.95));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.strokeStyle = 'rgb(90 90 90 / .8)';
  g.lineWidth = 1.2;
  g.stroke();
}
