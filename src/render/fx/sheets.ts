import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { art, assetUrl, fetchAsset, loadManifests, type ArtEntry } from '../../app/assets';
import { type SheetName, SHEET_NAMES, drawSheet, sheetSize } from './fallback';
import { type Atlas, type Piece, buildAtlas, withMargin } from './paper';
import { DIGIT_CHARS, type PieceName, PIECE_NAMES, allPieces } from './pieces';
import { imageSource } from '../source';

/** Une image prête à coller, ramenée à une orientation connue : tournée vers la droite, ou debout. */
export interface Cell {
  readonly tex: Texture;
  /** Ancre, en fraction de l'image. */
  readonly ax: number;
  readonly ay: number;
  /** Px-monde par pixel d'atlas. */
  readonly s: number;
  /** Taille en px-monde. */
  readonly w: number;
  readonly h: number;
  /** Correction d'orientation : miroir, puis rotation. */
  readonly flip: 1 | -1;
  readonly turn: number;
}

interface Tweak {
  ax?: number;
  ay?: number;
  flip?: -1;
  turn?: number;
}

/**
 * Point d'accroche utile : la bouche d'un canon, l'origine d'une gerbe, le bas d'un buisson. L'ancre de la planche est
 * toujours au centre.
 */
function anchorOf(name: SheetName, i: number): Tweak {
  if (name === 'fx_muzzle') return { ax: i === 1 ? 0.3 : 0.03 };
  if (name === 'fx_confetti') return { ax: 0.14 };
  if (name === 'power_props' && i >= 6) return { ay: 0.97 };
  return {};
}

/** Ce qui est de travers dans les images livrées, relevé à l'œil sur chaque planche. */
const REAL: Partial<Record<SheetName, readonly (Tweak | undefined)[]>> = {
  fx_slash: Array.from({ length: 8 }, () => ({ turn: 0.61 })),
  // Météore, caisse, bombardier, capsule, bombe, satellite.
  power_props: [{ turn: -0.75 }, undefined, undefined, { turn: -0.3 }, { turn: -1.95 }, { turn: -0.83 }],
  // Un caillou et une hache tournent autour de leur masse, pas autour du milieu de l'image.
  projectiles: [{ ax: 0.66, ay: 0.53 }, ...Array.from({ length: 18 }, () => undefined), { ax: 0.72 }],
};
/** Largeur du premier bombardier livré, dessiné nez à gauche. Celui qui doit le remplacer vole vers la droite, comme tout le reste. */
const LEFTWARD_BOMBER = 295;
/** Projectiles sans marge de papier : plasma, acide, âme, rail. Ils brillent assez pour se détacher. */
const GLOWING = [13, 14, 15, 16];
const DRAWN: Partial<Record<SheetName, readonly (Tweak | undefined)[]>> = {
  fx_slash: Array.from({ length: 8 }, () => ({ turn: 0.9 })),
  power_props: [{ turn: -0.72 }, undefined, undefined, undefined, { turn: -Math.PI / 2 }],
};
/** Les flammes livrées sont posées sur un socle de carton, haut de 6,5 px-monde : on le coupe pour les coller partout. */
const PLINTH = 6.5;
/** Dans l'image du parachute, la caisse occupe le bas. */
const CRATE_FROM = 0.62;

type RawFrame = readonly [number, number, number, number, number, number, ...number[]];

function cellOf(source: ImageSource, k: number, f: RawFrame, t: Tweak = {}, cutBottom = 0): Cell {
  const [x, y, w, full, ax, ay] = f;
  const h = Math.max(1, full - cutBottom * k);
  return {
    tex: new Texture({ source, frame: new Rectangle(x, y, w, h) }),
    ax: t.ax ?? ax / w, ay: t.ay ?? Math.min(1, ay / h), s: 1 / k, w: w / k, h: h / k, flip: t.flip ?? 1, turn: t.turn ?? 0,
  };
}

function sourceOf(resource: ImageBitmap | HTMLCanvasElement): ImageSource {
  const bitmap = typeof ImageBitmap !== 'undefined' && resource instanceof ImageBitmap;
  return imageSource({
    resource, alphaMode: bitmap ? 'premultiplied-alpha' : 'premultiply-alpha-on-upload', scaleMode: 'linear',
    // Vus de loin, les effets sont réduits quatre fois : sans niveaux de détail, le papier scintille.
    autoGenerateMipmaps: true,
    // Un cercle couché au sol est écrasé dans un seul sens : sans cela, ses côtés seraient flous.
    maxAnisotropy: 4,
  });
}

const BLANK: Cell = { tex: Texture.EMPTY, ax: 0.5, ay: 0.5, s: 1, w: 60, h: 60, flip: 1, turn: 0 };

/** Toutes les images des effets. Partagées par toutes les parties, jamais détruites : leur poids ne dépend pas de la durée de jeu. */
export class Sheets {
  readonly sources: ImageSource[] = [];
  readonly sheet = {} as Record<SheetName, readonly Cell[]>;
  readonly piece = {} as Record<PieceName, Cell>;
  readonly digit = new Map<string, Cell>();
  /** Parachute et caisse, séparés pour que la toile s'affaisse à l'arrivée. */
  chute: Cell = BLANK;
  crate: Cell = BLANK;
  /** Une image est restée hors d'atteinte : la prochaine partie redemandera les planches. */
  torn = false;
  private readonly icons = new Map<string, Cell>();

  /** Sans canevas (tests), des images vides : tout le reste de la logique tourne à l'identique. */
  constructor() {
    for (const n of SHEET_NAMES) this.sheet[n] = Array.from({ length: sheetSize(n) }, () => BLANK);
    for (const n of PIECE_NAMES) this.piece[n] = BLANK;
    for (const c of DIGIT_CHARS) this.digit.set(c, { ...BLANK, w: 27, h: 42 });
  }

  /** Une planche a pu être détruite par celui qui a démonté la scène. */
  get alive(): boolean {
    return this.sources.every((s) => !s.destroyed);
  }

  /** Icône des planches de l'interface, null si la planche manque. */
  icon(name: string): Cell | null {
    return this.icons.get(name) ?? null;
  }

  async load(): Promise<this> {
    if (typeof document === 'undefined') return this;
    // Les chiffres et les mots de secours sont dessinés avec les polices du jeu.
    await Promise.all([loadManifests(), ...['700 38px "Barlow Semi Condensed"', '400 38px Bangers', '400 38px "Protest Strike"'].map((f) => document.fonts.load(f).catch(() => []))]);
    await Promise.all([...SHEET_NAMES.map((n) => this.loadSheet(n)), ...['icons_6', 'icons_7', 'icons_8'].map((n) => this.loadIcons(n))]);
    const own = buildAtlas(allPieces(), 2, 1536);
    const cells = this.adopt(own);
    PIECE_NAMES.forEach((n, i) => (this.piece[n] = cells[i]!));
    [...DIGIT_CHARS].forEach((c, i) => this.digit.set(c, cells[PIECE_NAMES.length + i]!));
    return this;
  }

  private adopt(a: Atlas, tweak?: (i: number) => Tweak): Cell[] {
    const source = sourceOf(a.canvas);
    this.sources.push(source);
    return a.frames.map((f, i) => cellOf(source, a.k, f, tweak?.(i)));
  }

  private async bitmap(file: string): Promise<ImageBitmap | null> {
    try {
      const blob = await fetchAsset(assetUrl(file));
      return blob && (await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' }));
    } catch {
      this.torn = true;
      return null;
    }
  }

  private async loadSheet(name: SheetName): Promise<void> {
    const entry = art(name);
    const bitmap = entry?.frames?.length === sheetSize(name) ? await this.bitmap(entry.file) : null;
    const fix = (bitmap ? REAL : DRAWN)[name];
    const mirrored = name === 'power_props' && bitmap !== null && entry?.frames?.[2]?.[2] === LEFTWARD_BOMBER;
    const tweak = (i: number): Tweak => ({ ...anchorOf(name, i), ...fix?.[i], ...(mirrored && i === 2 ? { flip: -1 } : null) });
    if (entry && bitmap && name === 'projectiles') {
      this.sheet[name] = this.adopt(withMargin(bitmap, entry.k ?? 1, entry.frames as readonly RawFrame[], 1.5, GLOWING), tweak);
      bitmap.close();
      return;
    }
    if (entry && bitmap) {
      const source = sourceOf(bitmap);
      this.sources.push(source);
      this.sheet[name] = entry.frames!.map((f, i) => cellOf(source, entry.k ?? 1, f as RawFrame, tweak(i), name === 'fx_flames' ? PLINTH : 0));
      if (name === 'power_props') this.unpack(source, entry.k ?? 1, entry.frames![1] as RawFrame);
      return;
    }
    const a = drawSheet(name);
    this.sheet[name] = this.adopt(a, tweak);
    if (name === 'power_props') this.unpack(this.sources.at(-1)!, a.k, a.frames[1]!);
  }

  private unpack(source: ImageSource, k: number, [x, y, w, h]: RawFrame): void {
    const at = Math.round(h * CRATE_FROM);
    this.chute = cellOf(source, k, [x, y, w, at, w / 2, at]);
    this.crate = cellOf(source, k, [x, y + at, w, h - at, w / 2, h - at]);
  }

  private async loadIcons(name: string): Promise<void> {
    const e: ArtEntry | null = art(name);
    const bitmap = e?.names ? await this.bitmap(e.file) : null;
    if (!e?.names || !bitmap) return;
    const source = sourceOf(bitmap);
    this.sources.push(source);
    const n = e.size ?? 128;
    const cols = e.cols ?? 8;
    // 32 px-monde de côté : la taille d'une icône au-dessus d'une tête.
    e.names.forEach((id, i) => this.icons.set(id, cellOf(source, n / 32, [(i % cols) * n, Math.floor(i / cols) * n, n, n, n / 2, n / 2])));
  }
}

/** Image isolée, dessinée à la demande (pancartes). À rendre avec `discard`. */
export function drawCell(p: Piece): Cell {
  if (typeof document === 'undefined') return BLANK;
  const a = buildAtlas([p], 2, 64);
  return cellOf(sourceOf(a.canvas), a.k, a.frames[0]!);
}
export function discard(c: Cell): void {
  if (c !== BLANK) c.tex.destroy(true);
}

let shared: Promise<Sheets> | null = null;

/** Les planches, chargées une seule fois pour toute la durée de l'application. */
export function openSheets(): Promise<Sheets> {
  shared = (shared ?? new Sheets().load()).then((s) => (s.alive && !s.torn ? s : new Sheets().load()));
  return shared;
}
