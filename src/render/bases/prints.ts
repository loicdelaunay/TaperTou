import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { art, assetUrl, fetchAsset, type ArtEntry } from '../../app/assets';
import type { AgeId, TurretType } from '../../sim/types';
import type { Slot } from './paper';
import type { Sheet } from './plate';
import { paintOutposts, paintTraps, paintTurret, paintWall } from './understudy';
import { imageSource } from '../source';

/** Planches simples (tourelles, murs, pièges, avant-postes) : partagées entre les vues, libérées avec la dernière. */

export interface Print {
  readonly body: Texture;
  /** Couche de tissu, à teinter et à superposer exactement. */
  readonly cloth: Texture | null;
  /** Taille et ancre en px-monde. */
  readonly w: number;
  readonly h: number;
  readonly ax: number;
  readonly ay: number;
  /** Largeur en pixels d'atlas : reconnaît l'image sur laquelle un relevé a été fait. */
  readonly pixels: number;
  /** De quoi redessiner l'image sur un canevas. */
  readonly sheet: Sheet;
}

async function decode(file: string): Promise<ImageBitmap | null> {
  try {
    const blob = await fetchAsset(assetUrl(file));
    return blob && (await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' }));
  } catch {
    return null;
  }
}

const cut = (source: ImageSource, s: Slot): Texture => new Texture({ source, frame: new Rectangle(s.x, s.y, s.w, s.h) });

function print(source: ImageSource, sheet: Sheet, ax: number, ay: number): Print {
  const { k, body, cloth } = sheet;
  return { body: cut(source, body), cloth: cloth ? cut(source, cloth) : null, w: body.w / k, h: body.h / k, ax: ax / k, ay: ay / k, pixels: body.w, sheet };
}

const sourceOf = (resource: ImageBitmap | HTMLCanvasElement): ImageSource => imageSource({
  resource, alphaMode: resource instanceof HTMLCanvasElement ? 'premultiply-alpha-on-upload' : 'premultiplied-alpha',
  autoGenerateMipmaps: true, scaleMode: 'linear',
});

async function open(entry: ArtEntry | null, spare: () => Sheet[]): Promise<{ list: Print[]; free(): void }> {
  const sources: ImageSource[] = [];
  let list: Print[] = [];
  const image = entry?.frames ? await decode(entry.file) : null;
  if (image && entry?.frames) {
    const source = sourceOf(image);
    sources.push(source);
    list = entry.frames.map((f) => print(source, {
      image, k: entry.k ?? 1, body: { x: f[0], y: f[1], w: f[2], h: f[3] }, cloth: f.length > 6 ? { x: f[6]!, y: f[7]!, w: f[8]!, h: f[9]! } : null,
    }, f[4], f[5]));
  } else {
    list = spare().map((s) => {
      const source = sourceOf(s.image as HTMLCanvasElement);
      sources.push(source);
      return print(source, s, s.body.w / 2, s.body.h);
    });
  }
  return {
    list,
    free: () => {
      for (const p of list) {
        p.body.destroy();
        p.cloth?.destroy();
      }
      for (const s of sources) s.destroy();
      image?.close();
    },
  };
}

const cache = new Map<string, { users: number; set: Promise<{ list: Print[]; free(): void }> }>();

function acquire(name: string, spare: () => Sheet[]): Promise<readonly Print[]> {
  let e = cache.get(name);
  if (!e) {
    e = { users: 0, set: open(art(name), spare) };
    cache.set(name, e);
  }
  e.users++;
  return e.set.then((s) => s.list);
}

/** À appeler autant de fois que la planche a été demandée. */
export function releasePrints(name: string): void {
  const e = cache.get(name);
  if (!e || --e.users > 0) return;
  cache.delete(name);
  void e.set.then((s) => s.free());
}

export const turretName = (type: TurretType, age: AgeId): string => `turret_${type}_${age}`;
export const acquireTurret = (type: TurretType, age: AgeId): Promise<Print> => acquire(turretName(type, age), () => [paintTurret(type, age)]).then((l) => l[0]!);
export const wallName = (age: AgeId): string => `wall_${age}`;
export const acquireWall = (age: AgeId): Promise<readonly Print[]> => acquire(wallName(age), () => paintWall(age));
export const acquireTraps = (): Promise<readonly Print[]> => acquire('traps', paintTraps);
export const acquireOutposts = (): Promise<readonly Print[]> => acquire('outposts', paintOutposts);
