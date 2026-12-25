import { ImageSource, Rectangle, Texture } from 'pixi.js';
import { art, assetUrl, fetchAsset, type ArtEntry } from '../../app/assets';
import type { AgeId, RaceId } from '../../sim/types';
import { blobs, contentBounds, findCloth, floodDark, footprint, guessWindows, hsv, poleEdge, soften, thicken, type Cloth, type Raster } from './analyse';
import { plainSite, RIGHT_EDGE, SITES, type Site } from './data';
import { clamp01 } from './motion';
import { canvas, chance, cut, dice, flutes, pin, plank, shelve, slab, snip, type Pen, type Pt, type Slot } from './paper';
import { paintBuilding } from './understudy';
import { imageSource } from '../source';

/**
 * Un bâtiment prêt à être animé. L'image d'origine est un seul carton : on y découpe les drapeaux et la bannière pour les
 * faire flotter, on la teinte à la couleur du joueur, et on relève ses fenêtres. Le tout tient dans une seule texture par
 * base, donc un seul appel de dessin.
 *
 * Repère d'un bâtiment : x = 0 au centre de la base, vers l'ennemi ; z = hauteur. En px-monde.
 */
export interface Plate {
  readonly source: ImageSource;
  readonly width: number;
  readonly height: number;
  /** Pixels d'atlas par px-monde. */
  readonly k: number;
  /** Cadre du dessin. */
  readonly left: number;
  readonly right: number;
  readonly top: number;
  /** Rectangles de l'atlas, en pixels. */
  readonly body: Slot;
  readonly ruin: boolean;
  /** Carte des lumières : R = lampe, V = rang d'allumage, B = brille de sa propre couleur. */
  readonly light: Slot;
  readonly inside: Slot;
  readonly flags: readonly FlagPiece[];
  /** Scotch, planche clouée, rustine. */
  readonly decals: readonly Slot[];
  readonly site: Site;
  /** Le carton est-il plein à cet endroit ? */
  solid(x: number, z: number): boolean;
  /** Bouts du bâtiment qui tombent sous les gros coups. */
  readonly chips: readonly Texture[];
  release(): void;
}

export interface FlagPiece {
  readonly kind: Cloth['kind'];
  readonly side: 1 | -1;
  readonly slot: Slot;
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
  readonly top: number;
}

/** Marge vide autour de chaque morceau : l'ombre portée est lue à côté du dessin. */
export const PAD = 14;

export type Rgb = readonly [number, number, number];
export const rgbOf = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];

/* ───────── Images brutes ───────── */

export async function loadBitmap(file: string, waits?: readonly number[]): Promise<ImageBitmap | null> {
  try {
    const blob = await fetchAsset(assetUrl(file), waits);
    return blob && (await createImageBitmap(blob));
  } catch {
    return null;
  }
}

/** Image d'un bâtiment : le dessin et, à demi-taille, sa couche de tissu. */
export interface Sheet {
  readonly image: ImageBitmap | HTMLCanvasElement;
  readonly k: number;
  readonly body: Slot;
  readonly cloth: Slot | null;
}

async function loadSheet(entry: ArtEntry | null, waits?: readonly number[]): Promise<Sheet | null> {
  const f = entry?.frames?.[0];
  if (!entry || !f) return null;
  const image = await loadBitmap(entry.file, waits);
  if (!image) return null;
  return {
    image, k: entry.k ?? 1, body: { x: f[0], y: f[1], w: f[2], h: f[3] },
    cloth: f.length > 6 ? { x: f[6]!, y: f[7]!, w: f[8]!, h: f[9]! } : null,
  };
}

/** Rend la main au navigateur : une évolution se prépare en pleine bataille, par petites tranches. */
const pause = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/* ───────── Cache ───────── */

const cache = new Map<string, { plate: Promise<Plate | null>; users: number }>();

/** Même image et même couleur : même texture. À rendre avec plate.release(). */
export function acquirePlate(name: string, race: RaceId, age: AgeId, color: string, waits?: readonly number[]): Promise<Plate | null> {
  const key = `${name}:${color}`;
  let e = cache.get(key);
  if (!e) {
    const fresh = { plate: Promise.resolve<Plate | null>(null), users: 0 };
    fresh.plate = make(name, race, age, color, () => {
      if (--fresh.users > 0) return false;
      cache.delete(key);
      return true;
    }, waits).catch(() => null);
    cache.set(key, fresh);
    e = fresh;
  }
  e.users++;
  return e.plate;
}

async function make(name: string, race: RaceId, age: AgeId, color: string, leave: () => boolean, waits?: readonly number[]): Promise<Plate | null> {
  const ruin = name.startsWith('ruin_');
  const sheet = (await loadSheet(art(name), waits)) ?? (ruin ? null : paintBuilding(race, age));
  if (!sheet) return null;
  const measured = SITES[`${race}_${age}`];
  const site = !ruin && measured && measured.size[0] === sheet.body.w && measured.size[1] === sheet.body.h ? measured : plainSite(race, age);
  return assemble(sheet, site, measured !== site && !ruin, ruin, rgbOf(color), leave);
}

/* ───────── Assemblage ───────── */

const read = (g: Pen, x: number, y: number, w: number, h: number): ImageData => g.getImageData(x, y, w, h);

async function assemble(s: Sheet, base: Site, guess: boolean, ruin: boolean, color: Rgb, leave: () => boolean): Promise<Plate> {
  const { k } = s;
  // 1. Relevé à demi-résolution.
  const hw = s.body.w >> 1;
  const hh = s.body.h >> 1;
  const half = canvas(hw, hh, true);
  half.g.drawImage(s.image, s.body.x, s.body.y, s.body.w, s.body.h, 0, 0, hw, hh);
  const small: Raster = { data: read(half.g, 0, 0, hw, hh).data, w: hw, h: hh };
  const b = contentBounds(small);
  await pause();
  let cloth: Raster | null = null;
  if (s.cloth) {
    half.g.clearRect(0, 0, hw, hh);
    half.g.drawImage(s.image, s.cloth.x, s.cloth.y, s.cloth.w, s.cloth.h, 0, 0, hw, hh);
    cloth = { data: read(half.g, 0, 0, hw, hh).data, w: hw, h: hh };
  }
  const world = (area: number): number => (area * k * k) / 4;
  const pieces = cloth ? findCloth(cloth, small, world(14)) : [];
  const isFlag = (c: Cloth): boolean => !ruin && c.area > world(420);
  const site = guess ? { ...base, windows: guessWindows(small, k / 2).map((p) => [toX(p.x * 2), toZ(p.y * 2)] as const) } : base;
  await pause();

  // 2. Rangement : le bâtiment, puis en dessous la carte des lumières et les petites pièces.
  const cx = b.left * 2;
  const cw = Math.min(s.body.w, b.right * 2) - cx;
  const cy = b.top * 2;
  const ch = Math.min(s.body.h, b.ground * 2) - cy;
  function toX(px: number): number {
    return RIGHT_EDGE - (b.right * 2 - px) / k;
  }
  function toZ(py: number): number {
    return (b.ground * 2 - py) / k;
  }
  const grown = pieces.map((c) => around(c, s));
  const moving = grown.filter((r) => isFlag(r.c));
  const lw = Math.ceil(cw / 2);
  const lh = Math.ceil(ch / 2);
  const decalSizes = DECALS.map((d): [number, number] => [Math.ceil(d.w * k), Math.ceil(d.h * k)]);
  const sizes: [number, number][] = [...moving.map((r): [number, number] => [r.w, r.h]), [64, 64], ...decalSizes];
  const width = cw + PAD * 2;
  const shelf = shelve(sizes, width - lw - PAD, PAD);
  const low = PAD * 2 + ch;
  const height = low + Math.max(lh + PAD, shelf.height);
  const at = (i: number): Slot => {
    const o = shelf.slots[i]!;
    return { ...o, x: o.x + lw + PAD, y: o.y + low };
  };
  const { canvas: sheetCanvas, g } = canvas(width, height, true);
  const body: Slot = { x: PAD, y: PAD, w: cw, h: ch };
  g.drawImage(s.image, s.body.x + cx, s.body.y + cy, cw, ch, body.x, body.y, cw, ch);
  await pause();

  // 3. Tissu : teinté, et détaché quand il doit flotter.
  const flags: FlagPiece[] = [];
  for (const r of grown) {
    const { loose } = lift(g, body.x + r.x - cx, body.y + r.y - cy, r, s, color, isFlag(r.c));
    if (!loose) continue;
    const slot = at(moving.indexOf(r));
    g.putImageData(loose, slot.x, slot.y);
    flags.push({ kind: r.c.kind, side: r.c.side, slot, left: toX(r.x), right: toX(r.x + r.w), bottom: toZ(r.y + r.h), top: toZ(r.y) });
  }
  await pause();

  // 4. Lumières, intérieur de la porte, réparations.
  const light: Slot = { x: PAD, y: low, w: lw, h: lh };
  if (!ruin) g.putImageData(lightMap(small, b, site, k, lw, lh), light.x, light.y);
  const inside = at(moving.length);
  paintInside(g, inside, site.lamp);
  const decals = DECALS.map((d, i) => {
    const o = at(moving.length + 1 + i);
    g.save();
    g.translate(o.x, o.y);
    g.scale(k, k);
    d.draw(g);
    g.restore();
    return o;
  });

  const source = paperSource(sheetCanvas);
  const left = toX(cx);
  const top = toZ(cy);
  // Le plein se lit une fois les drapeaux détachés : rien ne s'accroche à un bout de tissu, et rien ne s'y déchire.
  const CELL = 8;
  half.g.clearRect(0, 0, hw, hh);
  half.g.drawImage(sheetCanvas, body.x, body.y, cw, ch, 0, 0, cw / 2, ch / 2);
  const print = footprint({ data: read(half.g, 0, 0, hw, hh).data, w: hw, h: hh }, CELL);
  const solid = (x: number, z: number): boolean => {
    const col = Math.floor(((x - left) * k) / 2 / CELL);
    const row = Math.floor(((top - z) * k) / 2 / CELL);
    return col >= 0 && row >= 0 && col < print.cols && row < print.rows && print.solid[row * print.cols + col] === 1;
  };
  const chips = pickChips(solid, left, top).map(([x, z]) => new Texture({
    source, frame: new Rectangle(body.x + (x - left) * k, body.y + (top - z) * k, 30 * k, 24 * k),
  }));
  return {
    source, width: sheetCanvas.width, height: sheetCanvas.height, k, left, right: RIGHT_EDGE, top, body, ruin, light, inside, flags, decals, site, solid, chips,
    release: () => {
      if (!leave()) return;
      for (const t of chips) t.destroy();
      source.destroy();
    },
  };
}

/** Pièce de tissu et le papier qui l'entoure, en pixels de l'image d'origine. */
interface Region extends Slot {
  c: Cloth;
}
function around(c: Cloth, s: Sheet): Region {
  const margin = Math.round(15 * s.k);
  const x = Math.max(0, c.x * 2 - margin);
  const y = Math.max(0, c.y * 2 - margin);
  return { c, x, y, w: Math.min(s.body.w, (c.x + c.w) * 2 + margin) - x, h: Math.min(s.body.h, (c.y + c.h) * 2 + margin) - y };
}

let bench: ReturnType<typeof canvas> | null = null;

/** Teinte une pièce de tissu dans le dessin posé en (ox, oy) ; moves : la détache et la renvoie. */
function lift(g: Pen, ox: number, oy: number, r: Region, s: Sheet, color: Rgb, moves: boolean): { loose: ImageData | null; ink: ImageData } {
  bench ??= canvas(1, 1, true);
  bench.canvas.width = r.w;
  bench.canvas.height = r.h;
  const c = s.cloth!;
  const sx = c.w / s.body.w;
  const sy = c.h / s.body.h;
  bench.g.drawImage(s.image, c.x + r.x * sx, c.y + r.y * sy, r.w * sx, r.h * sy, 0, 0, r.w, r.h);
  const ink = read(bench.g, 0, 0, r.w, r.h);
  const paper = read(g, ox, oy, r.w, r.h);
  const loose = moves ? bench.g.createImageData(r.w, r.h) : null;
  detach(paper, ink, loose, color, r.c, s.k);
  g.putImageData(paper, ox, oy);
  return { loose, ink };
}

/** Un dessin dont le drapeau a été séparé, pour qu'on puisse le hisser et changer sa couleur. */
export interface Unflagged {
  readonly source: ImageSource;
  readonly k: number;
  readonly tower: Slot;
  /** Drapeau avec sa marge, tissu blanc ; puis le tissu seul, à teinter. Position depuis le coin bas gauche, en px-monde. */
  readonly flag: { readonly paper: Slot; readonly cloth: Slot; readonly left: number; readonly top: number; readonly side: 1 | -1 } | null;
}

export function unflag(s: Sheet): Unflagged {
  const { k } = s;
  const hw = s.body.w >> 1;
  const hh = s.body.h >> 1;
  const half = canvas(hw, hh, true);
  const shrink = (b: Slot): Raster => {
    half.g.clearRect(0, 0, hw, hh);
    half.g.drawImage(s.image, b.x, b.y, b.w, b.h, 0, 0, hw, hh);
    return { data: read(half.g, 0, 0, hw, hh).data, w: hw, h: hh };
  };
  const found = s.cloth ? findCloth(shrink(s.cloth), shrink(s.body), 80 * k * k).sort((a, b) => b.area - a.area)[0] : undefined;
  const r = found && found.kind === 'flag' ? around(found, s) : null;
  const { canvas: c, g } = canvas(s.body.w + PAD * 2 + (r ? r.w + PAD : 0), Math.max(s.body.h, r ? r.h * 2 + PAD : 0) + PAD * 2, true);
  const tower: Slot = { x: PAD, y: PAD, w: s.body.w, h: s.body.h };
  g.drawImage(s.image, s.body.x, s.body.y, s.body.w, s.body.h, tower.x, tower.y, tower.w, tower.h);
  let flag: Unflagged['flag'] = null;
  if (r) {
    const { loose, ink } = lift(g, tower.x + r.x, tower.y + r.y, r, s, [1, 1, 1], true);
    const paper: Slot = { x: tower.w + PAD * 2, y: PAD, w: r.w, h: r.h };
    const cloth: Slot = { ...paper, y: PAD * 2 + r.h };
    g.putImageData(loose!, paper.x, paper.y);
    g.putImageData(ink, cloth.x, cloth.y);
    flag = { paper, cloth, left: r.x / k, top: (s.body.h - r.y) / k, side: r.c.side };
  }
  return { source: paperSource(c), k, tower, flag };
}

const paperSource = (resource: HTMLCanvasElement): ImageSource => imageSource({
  resource, alphaMode: 'premultiply-alpha-on-upload', scaleMode: 'linear', autoGenerateMipmaps: true,
});

/**
 * Teinte le tissu et nettoie le liseré rose laissé par la génération. Un drapeau quitte le carton avec sa marge blanche ;
 * une bannière y laisse une copie sombre, qui devient l'ombre de celle qui bouge.
 */
function detach(paper: ImageData, ink: ImageData, loose: ImageData | null, color: Rgb, c: Cloth, k: number): void {
  const { width: w, height: h } = paper;
  const p = paper.data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = ink.data[i * 4 + 3]! > 90 ? 1 : 0;
  const near = thicken(mask, w, h, Math.round(2.2 * k));
  const wide = thicken(mask, w, h, Math.round(11 * k));
  const edge = poleEdge(mask, w, h, c.side);
  for (let i = 0; i < mask.length; i++) {
    const o = i * 4;
    const a = p[o + 3]!;
    if (!wide[i] || a === 0) continue;
    const r = p[o]!;
    const gr = p[o + 1]!;
    const b = p[o + 2]!;
    // Reflet magenta sur le papier : on le ramène à un gris neutre de même clarté.
    if (r > gr + 5 && b > gr + 5) p[o] = p[o + 1] = p[o + 2] = Math.round((r + b) * 0.46 + gr * 0.08);
    const cover = ink.data[o + 3]! / 255;
    const v = ink.data[o]!;
    const x = i % w;
    const flag = loose && c.kind === 'flag' && (x - edge((i - x) / w)) * c.side >= -1;
    const light = Math.min(r, gr, b) > 170;
    const goes = flag ? near[i] || light || a < 200 : loose && c.kind === 'banner' && cover > 0.08;
    if (loose && goes) {
      const keep = c.kind === 'banner' ? 0 : 1 - cover;
      loose.data[o] = p[o]! * keep + v * color[0] * (1 - keep);
      loose.data[o + 1] = p[o + 1]! * keep + v * color[1] * (1 - keep);
      loose.data[o + 2] = p[o + 2]! * keep + v * color[2] * (1 - keep);
      loose.data[o + 3] = c.kind === 'banner' ? Math.round(255 * cover) : a;
    }
    if (flag && goes) p[o + 3] = 0;
    else if (cover > 0) {
      const shade = loose && c.kind === 'banner' ? 0.42 : 1;
      for (let j = 0; j < 3; j++) p[o + j] = p[o + j]! * (1 - cover) + v * color[j]! * shade * cover;
    }
  }
  if (loose && c.kind === 'flag') sweep(paper, w, h, 60 * k * k);
}

/** Miettes de marge restées autour d'un drapeau détaché. */
function sweep(paper: ImageData, w: number, h: number, small: number): void {
  const left = new Uint8Array(w * h);
  for (let i = 0; i < left.length; i++) left[i] = paper.data[i * 4 + 3]! > 8 ? 1 : 0;
  const label = new Int32Array(w * h);
  const list = blobs(left, w, h, label);
  for (let i = 0; i < left.length; i++) if (label[i] && list[label[i]! - 1]!.area < small) paper.data[i * 4 + 3] = 0;
}

function lightMap(px: Raster, b: { left: number; right: number; top: number; ground: number }, site: Site, k: number, w: number, h: number): ImageData {
  const lamp = new Float32Array(px.w * px.h);
  const rank = new Uint8Array(px.w * px.h);
  const self = new Float32Array(px.w * px.h);
  const kk = k / 2;
  const X = (x: number): number => Math.round(b.right - (RIGHT_EDGE - x) * kk);
  const Y = (z: number): number => Math.round(b.ground - z * kk);
  const stamp = (x: number, y: number, r: number, value: number): void => {
    for (let j = Math.max(0, y - r); j < Math.min(px.h, y + r); j++) for (let i = Math.max(0, x - r); i < Math.min(px.w, x + r); i++) rank[j * px.w + i] = value;
  };
  const door = site.door.rows;
  (site.windows ?? []).forEach(([x, z, reach = 30], i) => {
    const list = floodDark(px, X(x), Y(z), Math.round(reach * kk), site.dark);
    if (!list.length) return;
    // Ce qui donne sur la porte s'allume en premier.
    const gate = x > door[0]![1] && x < door[0]![2] && z < door[door.length - 1]![0];
    stamp(X(x), Y(z), Math.round((reach + 8) * kk), gate ? 12 : 40 + Math.round(chance(5, i) * 200));
    let low = 0;
    let high = px.h;
    for (const p of list) {
      const y = (p / px.w) | 0;
      low = Math.max(low, y);
      high = Math.min(high, y);
    }
    // Dans une grande ouverture, la lumière vient du sol et se perd en montant.
    const fade = clamp01(((low - high) / kk - 45) / 40) * 0.85;
    for (const p of list) lamp[p] = 1 - (fade * (low - ((p / px.w) | 0))) / Math.max(1, low - high);
  });
  const halo = soften(soften(lamp, px.w, px.h, Math.round(5 * kk)), px.w, px.h, Math.round(5 * kk));
  for (let i = 0; i < lamp.length; i++) lamp[i] = Math.max(lamp[i]!, halo[i]! * 0.75);
  const spot = (into: Float32Array, x: number, z: number, rx: number, rz: number, power: number, value: number): void => {
    const cx = X(x);
    const cy = Y(z);
    const ax = Math.ceil(rx * kk);
    const ay = Math.ceil(rz * kk);
    stamp(cx, cy, Math.max(ax, ay), value);
    for (let j = Math.max(0, cy - ay); j < Math.min(px.h, cy + ay); j++) for (let i = Math.max(0, cx - ax); i < Math.min(px.w, cx + ax); i++) {
      const d = Math.hypot((i - cx) / ax, (j - cy) / ay);
      if (d < 1) into[j * px.w + i] = Math.max(into[j * px.w + i]!, power * (1 - d) ** (into === self ? 0.5 : 1.6));
    }
  };
  (site.lamps ?? []).forEach(([x, z, r], i) => spot(lamp, x, z, r, r, 0.85, 20 + Math.round(chance(9, i) * 60)));
  (site.fires ?? []).forEach(([x, z, r], i) => spot(lamp, x, z + r * 0.4, r * 1.5, r * 1.5, 0.6, 4 + i));
  (site.glass ?? []).forEach(([x, z, rx, rz], i) => spot(self, x, z, rx, rz, 1, 60 + i * 40));
  if (site.glow) {
    for (let i = 0; i < self.length; i++) {
      if (px.data[i * 4 + 3]! < 128) continue;
      const [hue, sat, val] = hsv(px.data[i * 4]!, px.data[i * 4 + 1]!, px.data[i * 4 + 2]!);
      if (sat < 0.5 || val < 0.55) continue;
      if (site.glow.some(([a, z]) => (hue >= a && hue <= z) || (hue + 360 >= a && hue + 360 <= z))) self[i] = Math.min(1, (sat - 0.4) * 2.2);
    }
    // Un liseré de lumière déborde sur le carton voisin.
    const spill = soften(self, px.w, px.h, Math.round(4 * kk));
    for (let i = 0; i < lamp.length; i++) if (self[i]! < 0.3) lamp[i] = Math.max(lamp[i]!, spill[i]! * 0.4);
  }
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = Math.min(px.h - 1, y + b.top) * px.w + Math.min(px.w - 1, x + b.left);
    const o = (y * w + x) * 4;
    out.data[o] = lamp[i]! * 255;
    out.data[o + 1] = rank[i]!;
    out.data[o + 2] = self[i]! * 255;
    out.data[o + 3] = 255;
  }
  return out;
}

/** Ce qu'on voit derrière une porte ouverte : le noir des coulisses et une lumière au ras du sol. */
function paintInside(g: Pen, o: Slot, lamp: Rgb): void {
  const c = (a: number, m: number): string => `rgba(${Math.round(lamp[0] * 255 * m)}, ${Math.round(lamp[1] * 255 * m)}, ${Math.round(lamp[2] * 255 * m)}, ${a})`;
  g.fillStyle = '#1b1220';
  g.fillRect(o.x - 6, o.y - 6, o.w + 12, o.h + 12);
  const r = g.createRadialGradient(o.x + o.w / 2, o.y + o.h, 2, o.x + o.w / 2, o.y + o.h, o.h * 0.95);
  r.addColorStop(0, c(0.95, 1));
  r.addColorStop(0.45, c(0.5, 0.8));
  r.addColorStop(1, c(0, 0.6));
  g.fillStyle = r;
  g.fillRect(o.x - 6, o.y - 6, o.w + 12, o.h + 12);
}

interface Decal {
  w: number;
  h: number;
  draw(g: Pen): void;
}
const tape = (seed: number, color: string): Decal => ({
  w: 84, h: 26,
  draw: (g) => {
    const rnd = dice(seed);
    const end = (x: number, s: number): Pt[] => [0, 1, 2, 3, 4].map((i): Pt => [x + s * (rnd() * 5), 3 + (i * 20) / 4]);
    const p = snip([...end(4, 1), ...end(80, -1).reverse()], seed, 0.3, 90);
    g.globalAlpha = 0.94;
    cut(g, p, color);
    g.globalAlpha = 1;
    g.save();
    g.clip(p);
    g.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    for (let i = 0; i < 6; i++) {
      const x = 8 + rnd() * 66;
      g.beginPath();
      g.moveTo(x, 2);
      g.lineTo(x + (rnd() - 0.5) * 22, 24);
      g.stroke();
    }
    g.restore();
  },
});
/** Les réparations de fortune, dans l'ordre où elles sont tirées au sort. */
const DECALS: readonly Decal[] = [
  tape(3, '#e6d5a4'), tape(8, '#d9c48c'), tape(12, '#c8402f'),
  {
    w: 92, h: 22,
    draw: (g) => {
      plank(g, 3, 3, 86, 15, 31, '#a87443', { margin: 1.5 });
      pin(g, 11, 10.5, 2.6);
      pin(g, 81, 10.5, 2.6);
    },
  },
  {
    w: 60, h: 52,
    draw: (g) => {
      cut(g, slab(4, 4, 51, 43, 17, 2), '#c59a63', { margin: 1.5 });
      flutes(g, 8, 40, 43, 5);
      g.strokeStyle = '#d9dde2';
      g.lineWidth = 2;
      for (const [x, y, dx, dy] of [[9, 12, 9, -6], [44, 8, 7, 7], [10, 32, 7, 6], [45, 33, 8, -5]] as const) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + dx, y + dy);
        g.stroke();
      }
    },
  },
];

function pickChips(solid: (x: number, z: number) => boolean, left: number, top: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 90 && out.length < 6; i++) {
    const x = left + 20 + chance(21, i) * (RIGHT_EDGE - left - 70);
    const z = 60 + chance(22, i) * (top - 120);
    if (solid(x, z) && solid(x + 30, z) && solid(x, z - 24) && solid(x + 30, z - 24) && solid(x + 15, z - 12)) out.push([x, z]);
  }
  return out;
}
