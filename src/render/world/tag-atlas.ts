import type { Texture } from 'pixi.js';
import { icon } from '../../app/assets';
import type { EffectKind } from '../../sim/types';
import type { Region } from './quads';
import { loadBitmap, sheet } from './textures';

/**
 * Petites pièces de papier dessinées une fois pour toutes : bandes de barre de vie, étoiles, couronne, icônes d'effet,
 * cercles au sol. Une seule texture, donc un seul appel de dessin pour tout ce qui flotte au-dessus des têtes.
 */

/** Pixels d'atlas par pixel d'étiquette au zoom 1. */
const D = 3;
const W = 512;
const H = 512;

const INK = '#1a1126';
const PAPER = '#fbfaf4';

/** Effets montrés au-dessus d'une troupe, du plus urgent au moins urgent, et leur icône. */
export const EFFECT_ICONS: readonly (readonly [EffectKind, string])[] = [
  ['stun', 'stun'], ['fear', 'skull'], ['root', 'root'], ['burn', 'burn'], ['poison', 'poisoned'], ['bleed', 'drop'], ['slow', 'slow'],
  ['sunder', 'sunder'], ['mark', 'attack'], ['invuln', 'shield'], ['might', 'fist'], ['haste', 'bolt'],
];

export interface TagAtlas {
  texture: Texture;
  /** Bande de papier : embout gauche, milieu étirable, embout droit. */
  left: Region;
  middle: Region;
  right: Region;
  /** Remplissage teintable, plus sombre en bas. */
  fill: Region;
  /** Bouclier : rayures claires. */
  shield: Region;
  /** Blanc uni, pour les traits fins. */
  dot: Region;
  star: Region;
  crown: Region;
  /** Dans l'ordre de EFFECT_ICONS. */
  effects: Region[];
  /** Cercle au sol, vu en perspective, teintable. */
  ring: Region;
  /** Ombre au sol : ellipse nette. */
  blob: Region;
  /** Flèche de papier pointant vers le bas. */
  arrow: Region;
}

/** Dimensions de la bande, en pixels d'étiquette. */
export const STRIP = { cap: 7, height: 14, slotTop: 2.4, slotBottom: 9.2, inset: 2.4 };

export async function buildTagAtlas(): Promise<TagAtlas> {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const region = (x: number, y: number, w: number, h: number): Region => [x / W, y / H, (x + w) / W, (y + h) / H];

  // ── Bande : ombre, marge de papier coupée aux ciseaux, fente d'encre ──
  const sw = 34;
  const wob = [0.2, -0.35, 0.3, -0.15, 0.35, -0.3, 0.1];
  const outline = (dx: number, dy: number, grow: number): void => {
    g.beginPath();
    const top = 0.7 - grow;
    const bottom = 11.2 + grow;
    const n = wob.length - 1;
    g.moveTo((1 - grow + dx) * D, (top + 0.4 + dy) * D);
    for (let i = 1; i < n; i++) g.lineTo((1 + ((sw - 2) * i) / n + dx) * D, (top + wob[i]! * 0.5 + dy) * D);
    g.lineTo((sw - 1 + grow + dx) * D, (top - 0.1 + dy) * D);
    g.lineTo((sw - 0.7 + grow + dx) * D, (bottom - 0.3 + dy) * D);
    for (let i = n - 1; i > 0; i--) g.lineTo((1 + ((sw - 2) * i) / n + dx) * D, (bottom + wob[n - i]! * 0.5 + dy) * D);
    g.lineTo((0.8 - grow + dx) * D, (bottom + 0.2 + dy) * D);
    g.closePath();
  };
  g.save();
  g.translate(D, D);
  g.fillStyle = 'rgb(26 17 38 / 0.42)';
  outline(1.1, 1.9, 0);
  g.fill();
  g.fillStyle = PAPER;
  outline(0, 0, 0);
  g.fill();
  g.fillStyle = INK;
  g.fillRect(STRIP.inset * D, STRIP.slotTop * D, (sw - STRIP.inset * 2) * D, (STRIP.slotBottom - STRIP.slotTop) * D);
  g.restore();
  const cap = STRIP.cap * D;
  const sh = STRIP.height * D;
  const left = region(D, D, cap, sh);
  const middle = region(D + cap, D, (sw - STRIP.cap * 2) * D, sh);
  const right = region(D + (sw - STRIP.cap) * D, D, cap, sh);

  // ── Remplissages ──
  const fx = 130;
  const fh = 24;
  g.fillStyle = '#ffffff';
  g.fillRect(fx, 4, 40, fh);
  g.fillStyle = 'rgb(26 17 38 / 0.26)';
  g.fillRect(fx, 4 + fh * 0.6, 40, fh * 0.4);
  g.fillStyle = '#d8f6ff';
  g.fillRect(fx + 48, 4, 60, fh);
  g.save();
  g.beginPath();
  g.rect(fx + 48, 4, 60, fh);
  g.clip();
  g.strokeStyle = '#4fb4d8';
  g.lineWidth = 5;
  for (let x = -40; x < 100; x += 15) {
    g.beginPath();
    g.moveTo(fx + 48 + x, 4 + fh + 4);
    g.lineTo(fx + 48 + x + fh + 8, 0);
    g.stroke();
  }
  g.restore();
  // Un pixel de marge à l'intérieur : le filtrage ne va pas chercher le voisin.
  const fill = region(fx + 4, 5, 32, fh - 2);
  const shield = region(fx + 52, 5, 52, fh - 2);
  const dot = region(fx + 16, 10, 4, 4);

  // ── Étoile ──
  const star = (cx: number, cy: number, r: number, color: string): void => {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const k = i % 2 === 0 ? r : r * 0.5;
      g.lineTo(cx + Math.cos(a) * k, cy + Math.sin(a) * k);
    }
    g.closePath();
    g.fillStyle = color;
    g.fill();
  };
  const st = 42;
  star(280 + st / 2, 4 + st / 2 + 3, st * 0.5, 'rgb(26 17 38 / 0.45)');
  star(280 + st / 2, 4 + st / 2, st * 0.5, INK);
  star(280 + st / 2, 4 + st / 2, st * 0.38, '#ffcf33');
  const starR = region(280 - 1, 3, st + 2, st + 4);

  // ── Cercle, ombre, flèche : blancs, teintés à l'affichage ──
  const ringY = 70;
  g.save();
  g.translate(4 + 120, ringY + 45);
  g.scale(1, 0.36);
  g.lineWidth = 26;
  g.strokeStyle = 'rgb(26 17 38 / 0.35)';
  g.beginPath();
  g.arc(4, 12, 100, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = PAPER;
  g.beginPath();
  g.arc(0, 0, 100, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  const ring = region(2, ringY, 244, 90);
  g.fillStyle = INK;
  g.beginPath();
  g.ellipse(4 + 330, ringY + 40, 74, 24, 0, 0, Math.PI * 2);
  g.fill();
  const blob = region(4 + 330 - 76, ringY + 14, 152, 52);
  const arrowAt = 440;
  const arrowShape = (grow: number): void => {
    g.beginPath();
    g.moveTo(arrowAt + 14 - grow, ringY + 6 - grow);
    g.lineTo(arrowAt + 38 + grow, ringY + 5 - grow);
    g.lineTo(arrowAt + 37 + grow, ringY + 30 - grow * 0.4);
    g.lineTo(arrowAt + 52 + grow * 1.8, ringY + 31 - grow * 0.4);
    g.lineTo(arrowAt + 26, ringY + 62 + grow * 1.5);
    g.lineTo(arrowAt + 1 - grow * 1.8, ringY + 30 - grow * 0.4);
    g.lineTo(arrowAt + 15 - grow, ringY + 29 - grow * 0.4);
    g.closePath();
    g.fill();
  };
  g.save();
  g.translate(3, 4);
  g.fillStyle = 'rgb(26 17 38 / 0.4)';
  arrowShape(3);
  g.restore();
  g.fillStyle = PAPER;
  arrowShape(3.5);
  g.fillStyle = '#f2471f';
  arrowShape(-2);
  const arrow = region(arrowAt - 8, ringY - 2, 70, 80);

  // ── Icônes, reprises des planches de l'interface ──
  const cell = 60;
  const names = [...EFFECT_ICONS.map(([, name]) => name), 'champion'];
  const urls = new Map<string, Promise<ImageBitmap | null>>();
  const spots = names.map((name, i) => ({ name, x: 4 + (i % 8) * (cell + 3), y: 172 + Math.floor(i / 8) * (cell + 3) }));
  await Promise.all(spots.map(async ({ name, x, y }) => {
    const i = icon(name);
    if (i && !urls.has(i.url)) urls.set(i.url, loadBitmap(i.url));
    const image = i ? await urls.get(i.url) : null;
    if (i && image) {
      g.drawImage(image, i.x, i.y, i.size, i.size, x, y, cell, cell);
      return;
    }
    // Planche absente : une pastille avec l'initiale.
    g.fillStyle = PAPER;
    g.beginPath();
    g.arc(x + cell / 2, y + cell / 2, cell * 0.44, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK;
    g.font = `700 ${cell * 0.55}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText((name[0] ?? '?').toUpperCase(), x + cell / 2, y + cell / 2 + 2);
  }));
  for (const p of urls.values()) void p.then((b) => b?.close());
  const icons = spots.map(({ x, y }) => region(x, y, cell, cell));
  return { texture: sheet(cv), left, middle, right, fill, shield, dot, star: starR, crown: icons.pop()!, effects: icons, ring, blob, arrow };
}
