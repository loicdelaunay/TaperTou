import { CanvasSource, ImageSource, type Renderer, Texture, type TextureSource } from 'pixi.js';
import { assetUrl, type Frame, loadManifests, type Manifests, unitSheet, type UnitSheet } from '../../app/assets';
import type { Settings } from '../../app/contracts';
import { UNITS } from '../../sim/index';
import type { UnitDef } from '../../sim/types';
import { drawDoll } from './doll';
import { MIRRORED } from './fixes';
import type { UvRect } from './paper';

/** Une pose découpée : sa place dans la texture et sa taille en px-monde autour de l'ancre, y vers le haut. */
export interface Figure {
  uv: UvRect;
  cloth: UvRect | null;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** Planche d'une unité, partagée par tous les joueurs : le tissu est teinté au moment d'afficher. */
export interface Costume {
  readonly id: string;
  /** null tant que l'image n'est pas prête. */
  texture: Texture | null;
  figures: readonly Figure[];
  /** Hauteur du corps et bouche de l'arme, en px-monde. */
  h: number;
  muzzle: readonly [number, number];
  /** Marionnettes qui le portent en ce moment, et dernière utilisation. */
  users: number;
  last: number;
  loading: Promise<void> | null;
}

interface Loaded {
  source: TextureSource;
  /** Taille de l'image d'origine, en pixels. */
  w: number;
  h: number;
}

/** Finesse des images selon la qualité choisie : la moitié des pixels en largeur, c'est quatre fois moins de mémoire. */
const DETAIL: Record<Settings['quality'], number> = { low: 0.5, medium: 0.75, high: 1 };
/** Planches sans porteur gardées prêtes : deux âges complets pour quatre peuples. Au-delà, les plus anciennes sont rendues. */
const SPARE = 48;
const HUMAN = 120;

/** Planche à utiliser : la bonne, sinon une cousine de même gabarit, sinon le repli général. */
export function sheetFor(def: UnitDef, known: Manifests['units']): UnitSheet | null {
  const own = known[def.id];
  if (own) return own;
  let best: UnitSheet | null = null;
  let gap = 1e9;
  for (const [id, sheet] of Object.entries(known)) {
    const d = UNITS[id];
    if (!d || d.race !== def.race || d.look.rig !== def.look.rig) continue;
    const far = Math.abs(d.age - def.age) + Math.abs(d.look.scale - def.look.scale) * 2 + (d.role === def.role ? 0 : 1.5);
    if (far < gap) {
      gap = far;
      best = sheet;
    }
  }
  return best ?? unitSheet(def.id);
}

/** Range une pose dans l'espace du jeu. `mirror` retourne un dessin tourné du mauvais côté. */
export function figureOf(f: Frame, k: number, scale: number, w: number, h: number, mirror: boolean): Figure {
  const [x, y, fw, fh, ax, ay] = f;
  // On rogne un cheveu : au bord exact, le lissage irait chercher la pose voisine dans la planche.
  const e = Math.min(1.25, fw / 8, fh / 8);
  const s = scale / k;
  const uv: UvRect = { u: (x + e) / w, v: (y + e) / h, du: (fw - 2 * e) / w, dv: (fh - 2 * e) / h };
  const cloth: UvRect | null = f.length === 10
    ? { u: (f[6] + (e * f[8]) / fw) / w, v: (f[7] + (e * f[9]) / fh) / h, du: (f[8] - (2 * e * f[8]) / fw) / w, dv: (f[9] - (2 * e * f[9]) / fh) / h }
    : null;
  let x0 = (e - ax) * s;
  let x1 = (fw - e - ax) * s;
  if (mirror) {
    [x0, x1] = [-x1, -x0];
    for (const r of [uv, cloth]) {
      if (!r) continue;
      r.u += r.du;
      r.du = -r.du;
    }
  }
  return { uv, cloth, x0, x1, y0: (ay - fh + e) * s, y1: (ay - e) * s };
}

/** La penderie : charge les planches à la demande, les partage, et rend la mémoire de celles qui ne servent plus. */
export class Wardrobe {
  private readonly all = new Map<string, Costume>();
  /** Les envois à la carte graphique passent un par un, pour ne pas figer l'image quand un âge entier arrive. */
  private uploads: Promise<void> = Promise.resolve();
  private clock = 0;
  private gone = false;

  constructor(private readonly renderer: Renderer, private readonly quality: () => Settings['quality']) {
    renderer.runners.contextChange.add(this);
  }

  /** Costume d'une unité, prêt ou en cours de chargement. */
  get(def: UnitDef): Costume {
    let c = this.all.get(def.id);
    if (!c) {
      c = { id: def.id, texture: null, figures: [], h: HUMAN * def.look.scale, muzzle: [40, 60], users: 0, last: 0, loading: null };
      this.all.set(def.id, c);
    }
    c.last = ++this.clock;
    if (!c.texture) c.loading ??= this.load(c, def);
    return c;
  }

  async ready(def: UnitDef): Promise<void> {
    await this.get(def).loading;
  }

  private async load(c: Costume, def: UnitDef): Promise<void> {
    const { units } = await loadManifests();
    const sheet = sheetFor(def, units);
    const image = sheet ? await this.fetch(sheet).catch(() => null) : null;
    if (this.gone) return image?.source.destroy();
    if (sheet && image) this.fit(c, def, sheet, image);
    else {
      const { canvas, sheet: drawn } = drawDoll(def);
      const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear', label: `pantin ${def.id}` });
      this.fit(c, def, drawn, { source, w: canvas.width, h: canvas.height });
    }
    c.loading = null;
    this.tidy();
  }

  private fit(c: Costume, def: UnitDef, sheet: UnitSheet, image: Loaded): void {
    // La planche d'une cousine est remise à la taille de l'unité qui l'emprunte.
    const scale = (HUMAN * def.look.scale) / sheet.h;
    const flipped = MIRRORED[sheet.file.slice(6, -5)] ?? [];
    c.figures = sheet.frames.map((f, i) => figureOf(f, sheet.k, scale, image.w, image.h, flipped.includes(i)));
    c.muzzle = [sheet.muzzle[0] * scale, sheet.muzzle[1] * scale];
    c.texture = new Texture({ source: image.source });
  }

  private async fetch(sheet: UnitSheet): Promise<Loaded> {
    const r = await fetch(assetUrl(sheet.file));
    if (!r.ok) throw new Error(`${sheet.file} : ${r.status}`);
    const blob = await r.blob();
    const detail = DETAIL[this.quality()];
    let bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' });
    // Les coordonnées du manifeste sont celles de l'image d'origine, même si on la réduit.
    const { width: w, height: h } = bitmap;
    if (detail < 1) {
      const small = await createImageBitmap(bitmap, {
        premultiplyAlpha: 'premultiply', resizeWidth: Math.round(w * detail), resizeHeight: Math.round(h * detail), resizeQuality: 'high',
      });
      bitmap.close();
      bitmap = small;
    }
    const source = new ImageSource({
      resource: bitmap, alphaMode: 'premultiplied-alpha', autoGenerateMipmaps: true, scaleMode: 'linear', autoGarbageCollect: false, label: sheet.file,
    });
    await this.upload(source, bitmap);
    return { source, w, h };
  }

  /** Envoie l'image à la carte graphique puis rend la copie en mémoire vive : elle pèse autant que la texture. */
  private upload(source: TextureSource, bitmap: ImageBitmap): Promise<void> {
    const job = this.uploads.then(async () => {
      if (!this.gone) this.renderer.texture.initSource(source);
      bitmap.close();
      await new Promise((r) => setTimeout(r, 4));
    });
    this.uploads = job.catch(() => {});
    return job;
  }

  /** Carte graphique réinitialisée (mise en veille, pilote relancé) : les textures sont perdues, on les recharge. */
  contextChange(): void {
    for (const c of this.all.values()) {
      const def = UNITS[c.id];
      if (!c.texture || !def) continue;
      c.texture.destroy(true);
      c.texture = null;
      c.loading = this.load(c, def);
    }
  }

  private tidy(): void {
    const idle = [...this.all.values()].filter((c) => c.users === 0 && c.texture);
    if (idle.length <= SPARE) return;
    idle.sort((a, b) => a.last - b.last);
    for (const c of idle.slice(0, idle.length - SPARE)) {
      c.texture!.destroy(true);
      this.all.delete(c.id);
    }
  }

  destroy(): void {
    this.gone = true;
    for (const c of this.all.values()) {
      c.texture?.destroy(true);
      c.texture = null;
    }
    this.all.clear();
  }
}
