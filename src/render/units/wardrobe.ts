import { CanvasSource, type Renderer, Texture, type TextureSource } from 'pixi.js';
import { assetUrl, fetchAsset, loadManifests, type UnitSheet } from '../../app/assets';
import type { Settings } from '../../app/contracts';
import { UNITS } from '../../sim/index';
import type { UnitDef } from '../../sim/types';
import { drawDoll } from './doll';
import type { Sheet } from './drape';
import { Mask } from './mask';
import { type Figure, figureOf, HUMAN, mirroredIn, sheetFor } from './sheets';
import { imageSource } from '../source';

/** Planche d'une unité, partagée par tous les joueurs : le tissu est teinté au moment d'afficher. */
export class Costume {
  /** null tant que l'image n'est pas prête. */
  texture: Texture | null = null;
  figures: readonly Figure[] = [];
  /** Bouche de l'arme, en px-monde. */
  muzzle: readonly [number, number] = [40, 60];
  /** Où il y a vraiment du papier dans la planche. */
  mask: Mask = Mask.FULL;
  /** Marionnettes qui le portent en ce moment, et dernière utilisation. */
  users = 0;
  last = 0;
  loading: Promise<void> | null = null;
  /** Habillée d'un pantin dessiné parce que sa planche reste hors d'atteinte : on la redemandera. */
  makeshift = false;
  private chests: ([number, number] | undefined)[] = [];
  private readonly hearts = new Map<number, Float32Array>();
  private foot: { x: number; half: number } | null = null;

  /** h : hauteur du corps en px-monde. */
  constructor(readonly id: string, readonly h: number) {}

  /** Endroit du torse où épingler une décoration dans une pose, 0..1 depuis le coin haut gauche du dessin. */
  chest(frame: number): [number, number] {
    const f = this.figures[frame] ?? this.figures[0]!;
    return (this.chests[frame] ??= this.mask.flesh(f, 0, this.h * 0.57, this.h * 0.1));
  }

  /** Ce qui touche le sol dans la pose de repos : milieu et demi-largeur, en px-monde. Donne sa taille à l'ombre. */
  get footing(): { x: number; half: number } {
    if (!this.foot) {
      const f = this.figures[0]!;
      let low = 1;
      let high = 0;
      for (let s = 0.01; s < 1; s += 0.02) {
        if (Math.max(this.mask.at(f, s, 0.97), this.mask.at(f, s, 0.93), this.mask.at(f, s, 0.88)) < 0.5) continue;
        low = Math.min(low, s);
        high = Math.max(high, s);
      }
      if (high <= low) [low, high] = [0.25, 0.75];
      const w = f.x1 - f.x0;
      this.foot = { x: f.x0 + ((low + high) / 2) * w, half: ((high - low) / 2) * w };
    }
    return this.foot;
  }

  /** Épaisseur de papier autour de chaque sommet d'une feuille, 0..1 : le feu prend d'abord là où il y en a peu. */
  heart(frame: number, sheet: Sheet): Float32Array {
    const key = frame * 100000 + sheet.n;
    let h = this.hearts.get(key);
    if (!h) {
      const f = this.figures[frame] ?? this.figures[0]!;
      h = Float32Array.from({ length: sheet.n }, (_, i) => this.mask.around(f, sheet.st[i * 2]!, sheet.st[i * 2 + 1]!, this.h * 0.16));
      this.hearts.set(key, h);
    }
    return h;
  }

  /** Les poses viennent d'être (re)chargées. */
  fit(texture: Texture, figures: readonly Figure[], muzzle: readonly [number, number], mask: Mask): void {
    this.texture = texture;
    this.figures = figures;
    this.muzzle = muzzle;
    this.mask = mask;
    this.chests = [];
    this.hearts.clear();
    this.foot = null;
  }
}

interface Loaded {
  source: TextureSource;
  mask: Mask;
  /** Taille de l'image d'origine, en pixels. */
  w: number;
  h: number;
}

/** Finesse des images selon la qualité choisie : la moitié des pixels en largeur, c'est quatre fois moins de mémoire. */
const DETAIL: Record<Settings['quality'], number> = { low: 0.5, medium: 0.75, high: 1 };
/** Planches sans porteur gardées prêtes : deux âges complets pour quatre peuples. Au-delà, les plus anciennes sont rendues. */
const SPARE = 48;
/** Temps laissé à une planche en retard, en ms, une fois sa troupe en scène : une armée invisible serait injuste. */
const UNDERSTUDY_MS = 1500;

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
      c = new Costume(def.id, HUMAN * def.look.scale);
      this.all.set(def.id, c);
    }
    c.last = ++this.clock;
    if (!c.texture || c.makeshift) c.loading ??= this.load(c, def);
    return c;
  }

  /** Costume d'une troupe qui entre en scène. Si la connexion flanche, elle joue en pantin dessiné jusqu'à l'arrivée du vrai. */
  wear(def: UnitDef): Costume {
    const c = this.get(def);
    if (!c.texture) setTimeout(() => !this.gone && !c.texture && this.improvise(c, def), UNDERSTUDY_MS);
    return c;
  }

  async ready(def: UnitDef): Promise<void> {
    await this.get(def).loading;
  }

  private async load(c: Costume, def: UnitDef): Promise<void> {
    const { units } = await loadManifests();
    const sheet = sheetFor(def, units);
    let lost = false;
    const image = sheet ? await this.fetch(sheet).catch(() => void (lost = true)) : null;
    if (this.gone) return image?.source.destroy();
    if (sheet && image) this.fit(c, def, sheet, image);
    else if (!c.texture) this.improvise(c, def);
    c.makeshift = lost;
    c.loading = null;
    this.tidy();
  }

  private improvise(c: Costume, def: UnitDef): void {
    const { canvas, sheet } = drawDoll(def);
    const source = new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear', label: `pantin ${def.id}` });
    this.fit(c, def, sheet, { source, mask: Mask.of(canvas, canvas.width, canvas.height), w: canvas.width, h: canvas.height });
  }

  private fit(c: Costume, def: UnitDef, sheet: UnitSheet, image: Loaded): void {
    // La planche d'une cousine est remise à la taille de l'unité qui l'emprunte.
    const scale = (HUMAN * def.look.scale) / sheet.h;
    const flipped = mirroredIn(sheet.file);
    const figures = sheet.frames.map((f, i) => figureOf(f, sheet.k, scale, image.w, image.h, flipped.includes(i)));
    const before = c.texture;
    c.fit(new Texture({ source: image.source }), figures, [sheet.muzzle[0] * scale, sheet.muzzle[1] * scale], image.mask);
    before?.destroy(true);
  }

  /** null si la planche n'existe pas. */
  private async fetch(sheet: UnitSheet): Promise<Loaded | null> {
    const blob = await fetchAsset(assetUrl(sheet.file));
    if (!blob) return null;
    const detail = DETAIL[this.quality()];
    let bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' });
    // Les coordonnées du manifeste sont celles de l'image d'origine, même si on la réduit.
    const { width: w, height: h } = bitmap;
    const mask = Mask.of(bitmap, w, h);
    if (detail < 1) {
      const small = await createImageBitmap(bitmap, {
        premultiplyAlpha: 'premultiply', resizeWidth: Math.round(w * detail), resizeHeight: Math.round(h * detail), resizeQuality: 'high',
      });
      bitmap.close();
      bitmap = small;
    }
    const source = imageSource({
      resource: bitmap, alphaMode: 'premultiplied-alpha', autoGenerateMipmaps: true, scaleMode: 'linear', label: sheet.file,
    });
    await this.upload(source, bitmap);
    return { source, mask, w, h };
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
    const idle = [...this.all.values()].filter((c) => c.users === 0 && c.texture && !c.loading);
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
