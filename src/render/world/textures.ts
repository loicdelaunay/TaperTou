import { ImageSource, Texture, type WRAP_MODE } from 'pixi.js';
import { assetUrl } from '../../app/assets';

/**
 * Images du décor : grandes, propres à une carte, libérées à la fin de la partie. On les charge donc à la main plutôt
 * que par le cache global de PixiJS. Le bitmap reste en mémoire : après une perte du contexte WebGL, PixiJS le renvoie.
 */
export interface SheetOptions {
  wrapU?: WRAP_MODE;
  wrapV?: WRAP_MODE;
  mipmaps?: boolean;
  /** Réduit l'image au chargement, en fraction de sa taille (qualité basse). */
  shrink?: number;
}

export function sheet(resource: ImageBitmap | HTMLCanvasElement | OffscreenCanvas, o: SheetOptions = {}): Texture {
  const bitmap = typeof ImageBitmap !== 'undefined' && resource instanceof ImageBitmap;
  return new Texture({
    source: new ImageSource({
      resource, alphaMode: bitmap ? 'premultiplied-alpha' : 'premultiply-alpha-on-upload', autoGenerateMipmaps: o.mipmaps ?? true, scaleMode: 'linear',
      addressModeU: o.wrapU ?? 'clamp-to-edge', addressModeV: o.wrapV ?? 'clamp-to-edge',
      // Une partie en pause longtemps ne doit pas recharger tout le décor à la reprise.
      autoGarbageCollect: false,
    }),
  });
}

/** null si le fichier manque ou est illisible : l'appelant dessine alors un décor de secours. */
export async function loadBitmap(file: string, shrink = 1): Promise<ImageBitmap | null> {
  try {
    const r = await fetch(assetUrl(file));
    if (!r.ok) return null;
    const blob = await r.blob();
    const full = await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' });
    if (shrink >= 1) return full;
    const small = await createImageBitmap(full, {
      resizeWidth: Math.round(full.width * shrink), resizeHeight: Math.round(full.height * shrink), resizeQuality: 'high', premultiplyAlpha: 'premultiply',
    });
    full.close();
    return small;
  } catch {
    return null;
  }
}

/** Détruit une texture et sa source, et rend tout de suite la mémoire du bitmap. */
export function discard(t: Texture | null | undefined): void {
  if (!t || t.destroyed) return;
  const resource: unknown = t.source.resource;
  t.destroy(true);
  if (typeof ImageBitmap !== 'undefined' && resource instanceof ImageBitmap) resource.close();
}
