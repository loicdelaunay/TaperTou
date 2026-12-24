import { assetUrl, loadManifests, type UnitSheet } from '../../app/assets';
import type { UnitDef } from '../../sim/types';
import { drawDoll } from './doll';
import { sheetFor } from './sheets';

/**
 * Portraits pour la boutique, les cartes et les dialogues : le visage de la pose de repos, tissu teinté, sur fond transparent.
 * N'a besoin ni de PixiJS ni d'une partie en cours.
 */

const done = new Map<string, Promise<string>>();
/** Décoder une planche entière prend de la place : quelques-unes à la fois. */
const LANES = 3;
let busy = 0;
const waiting: (() => void)[] = [];

async function lane<T>(job: () => Promise<T>): Promise<T> {
  if (busy >= LANES) await new Promise<void>((r) => waiting.push(r));
  busy++;
  try {
    return await job();
  } finally {
    busy--;
    waiting.shift()?.();
  }
}

export function unitPortrait(def: UnitDef, color: string, size: number): Promise<string> {
  const px = Math.max(16, Math.round(size));
  const key = `${def.id}|${color}|${px}`;
  let p = done.get(key);
  if (!p) {
    p = lane(() => paint(def, color, px));
    // Un échec passager (fichier en cours d'écriture) ne doit pas rester en mémoire.
    p.catch(() => done.delete(key));
    done.set(key, p);
  }
  return p;
}

async function paint(def: UnitDef, color: string, px: number): Promise<string> {
  const { units } = await loadManifests();
  let sheet = sheetFor(def, units);
  let image: CanvasImageSource | null = null;
  if (sheet) {
    image = await fetch(assetUrl(sheet.file)).then(async (r) => (r.ok ? createImageBitmap(await r.blob()) : null)).catch(() => null);
  }
  if (!sheet || !image) {
    const doll = drawDoll(def);
    sheet = doll.sheet;
    image = doll.canvas;
  }
  const url = render(sheet, image, color, px);
  if (image instanceof ImageBitmap) image.close();
  return url;
}

function render(sheet: UnitSheet, image: CanvasImageSource, color: string, px: number): string {
  const [fx, fy, side] = sheet.face;
  const f = sheet.frames[0]!;
  const k = px / side;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  // Le cadre peut dépasser la pose : on ne dessine que la pose, le reste demeure transparent.
  const at = [-fx * k, -fy * k, f[2] * k, f[3] * k] as const;
  g.drawImage(image, f[0], f[1], f[2], f[3], ...at);
  if (f.length === 10) {
    const [cx, cy, cw, ch] = [f[6], f[7], f[8], f[9]];
    const dye = document.createElement('canvas');
    dye.width = Math.max(1, cw);
    dye.height = Math.max(1, ch);
    const d = dye.getContext('2d')!;
    d.drawImage(image, cx, cy, cw, ch, 0, 0, cw, ch);
    d.globalCompositeOperation = 'multiply';
    d.fillStyle = color;
    d.fillRect(0, 0, cw, ch);
    // Multiplier peint aussi le vide : on redécoupe le tissu.
    d.globalCompositeOperation = 'destination-in';
    d.drawImage(image, cx, cy, cw, ch, 0, 0, cw, ch);
    g.drawImage(dye, ...at);
  }
  return canvas.toDataURL('image/png');
}
