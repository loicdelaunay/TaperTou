import { Container, type Texture, TilingSprite } from 'pixi.js';
import { art } from '../../app/assets';
import type { Settings } from '../../app/contracts';
import type { MapId } from '../../sim/types';
import type { Camera } from './camera';
import { COLS, Flat } from './flat';
import { drawEdge, drawPanel, drawPlane, PLANES, type PlaneId, THEMES } from './scenery';
import { discard, loadBitmap, sheet } from './textures';

/** Réglages d'un plan. */
interface Plane {
  /** Vitesse de défilement par rapport au sol (1 = collé au sol). */
  drift: number;
  /** Part du zoom ressentie : un plan lointain grossit peu. */
  zoom: number;
  /** px-monde par pixel d'image. */
  size: number;
  /** Position du bas de l'image sous le fond du couloir, en px-monde. */
  foot: number;
  /** Papier calque : opacité. */
  veil: number;
  /** Ombre nette : décalage en px-monde et opacité. */
  shadow: [number, number, number];
}

const SETUP: Record<Exclude<PlaneId, 'sky'>, Plane> = {
  far: { drift: 0.3, zoom: 0.4, size: 0.62, foot: 14, veil: 0.34, shadow: [9, 7, 0.26] },
  mid: { drift: 0.6, zoom: 0.72, size: 0.42, foot: 12, veil: 0.17, shadow: [8, 6, 0.24] },
  ground: { drift: 1, zoom: 1, size: 1, foot: 0, veil: 0, shadow: [0, -7, 0.2] },
  front: { drift: 1.15, zoom: 0.6, size: 0.46, foot: 3, veil: 0, shadow: [0, 0, 0] },
};

const SKY = { drift: 0.06, veil: 0.2 };

/** Rebord de la scène, en fraction de la hauteur : le premier plan y est collé, l'interface est punaisée dessous. */
const LIP = 0.8;
/** Épaisseur du carton ondulé du rebord, en px-monde au zoom 1. */
const EDGE = 21;

/** Profondeur de la déchirure en haut du sol, en pixels d'image : au-dessous, c'est plein partout. */
function tearDepth(image: CanvasImageSource, w: number, h: number): number {
  const n = 256;
  const rows = Math.min(160, h);
  const cv = document.createElement('canvas');
  cv.width = n;
  cv.height = rows;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) return 60;
  g.drawImage(image, 0, 0, w, rows, 0, 0, n, rows);
  const { data } = g.getImageData(0, 0, n, rows);
  let deep = 0;
  for (let x = 0; x < n; x++) {
    let y = 0;
    while (y < rows && data[(y * n + x) * 4 + 3]! < 230) y++;
    if (y > deep) deep = y;
  }
  return deep;
}

export class Backdrop {
  /** Derrière les troupes : ciel, lointain, plan moyen, sol. */
  readonly back = new Container({ label: 'decor' });
  /** Devant les troupes. */
  readonly front = new Container({ label: 'avant-plan' });
  private flats = new Map<PlaneId, Flat>();
  private textures: Texture[] = [];
  /** Rebord et façade de la scène. */
  private edge: TilingSprite | null = null;
  private panel: TilingSprite | null = null;
  private tear = 60;
  private time = 0;
  private world = 3860;
  /** Opacité du premier plan par tranche de terrain, fournie par la carte des combats. */
  clearing: ((x: number) => number) | null = null;

  async load(map: MapId, worldWidth: number, quality: Settings['quality'], progress: (p: number) => void): Promise<void> {
    this.world = worldWidth;
    const shrink = quality === 'low' ? 0.5 : 1;
    let done = 0;
    const images = await Promise.all(PLANES.map(async (id) => {
      const entry = art(`map_${map}_${id}`);
      const image = (entry && (await loadBitmap(entry.file, shrink))) || drawPlane(map, id, shrink);
      progress(++done / PLANES.length);
      return { id, image, scale: entry ? shrink : shrink };
    }));
    for (const { id, image, scale } of images) {
      if (id === 'ground') this.tear = tearDepth(image, image.width, image.height) / scale;
      const texture = sheet(image, { wrapU: 'mirror-repeat' });
      this.textures.push(texture);
      const flat = new Flat(texture);
      this.flats.set(id, flat);
      const theme = THEMES[map];
      flat.veil.set(theme.haze);
      flat.veil[3] = (id === 'sky' ? SKY.veil : SETUP[id].veil) * theme.veil;
      if (id !== 'front') this.back.addChild(flat.mesh);
    }
    this.scale = shrink;
    await this.buildFront();
  }
  private scale = 1;

  /** Façade sombre, rebord en carton ondulé, puis les accessoires du premier plan, collés dessus. */
  private async buildFront(): Promise<void> {
    const dark = art('tex_dark');
    const panel = sheet((dark && (await loadBitmap(dark.file))) || drawPanel(), { wrapU: 'repeat', wrapV: 'repeat' });
    const edge = sheet(drawEdge(), { wrapU: 'repeat' });
    this.textures.push(panel, edge);
    this.panel = new TilingSprite({ texture: panel, width: 64, height: 64 });
    this.edge = new TilingSprite({ texture: edge, width: 64, height: EDGE });
    this.front.addChild(this.panel, this.edge);
    const props = this.flats.get('front');
    if (props) this.front.addChild(props.mesh);
  }

  update(dt: number, cam: Camera, still: boolean): void {
    this.time += dt;
    for (const [id, flat] of this.flats) {
      if (id === 'sky') this.placeSky(flat, cam, still);
      else this.place(id, flat, SETUP[id], cam);
    }
    if (this.edge && this.panel) {
      const { front } = SETUP;
      const y = Math.round(this.lip(cam));
      const k = cam.base / 2;
      const slide = -((cam.x - this.world / 2) * front.drift + 0) * cam.base * (cam.scale / cam.base) ** front.zoom + cam.offX * front.drift;
      this.edge.position.set(0, y);
      this.edge.width = this.panel.width = cam.width;
      this.edge.height = this.edge.texture.height * k;
      this.edge.tileScale.set(k);
      this.edge.tilePosition.set(slide, 0);
      this.panel.position.set(0, y + 4);
      this.panel.height = Math.max(1, cam.height - y);
      this.panel.tileScale.set(cam.base * 0.8);
      this.panel.tilePosition.set(slide, 0);
    }
  }
  private lip(cam: Camera): number {
    return cam.height * LIP + cam.offY;
  }

  private placeSky(f: Flat, cam: Camera, still: boolean): void {
    const iw = f.texture.source.pixelWidth;
    const ih = f.texture.source.pixelHeight;
    const { width: w, height: h } = cam;
    // Assez grand pour couvrir l'image et sa course, sans jamais montrer deux soleils.
    const s = Math.max((w * 1.14) / iw, (h * 0.78) / ih);
    const travel = Math.max(1, this.world - cam.span);
    const room = Math.max(0, iw - w / s);
    const at = Math.min(1, Math.max(0, (cam.x - cam.span / 2) / travel));
    const u = room * at - (cam.offX * SKY.drift) / s;
    const bottom = cam.horizon + 40 * cam.base;
    f.quad.set([0, 0, w, bottom]);
    f.map.set([u / iw, 0, w / s / iw, bottom / s / ih]);
    f.sway.set(still ? [0, 0, 0, 0] : [2.6 / iw, this.time * 0.5, 1.2 / ih, 0]);
  }

  private place(id: PlaneId, f: Flat, p: Plane, cam: Camera): void {
    const iw = f.texture.source.pixelWidth;
    const ih = f.texture.source.pixelHeight;
    const { width: w } = cam;
    const size = p.size / this.scale;
    // Pixels CSS par px-monde de ce plan, puis par pixel d'image.
    const k = cam.base * (cam.scale / cam.base) ** p.zoom;
    const s = k * size;
    const x0 = iw / 2 + ((cam.x - this.world / 2) * p.drift) / size - (w / 2 + cam.offX * p.drift) / s;
    const foot = this.footOf(id, p, ih * size);
    const bottom = (id === 'front' ? this.lip(cam) : cam.horizon + cam.offY * p.drift) + foot * k;
    const pad = Math.max(0, -p.shadow[1] * k) + 2;
    const top = bottom - ih * s - pad;
    f.quad.set([0, top, w, bottom - top]);
    f.map.set([x0 / iw, -pad / (ih * s), w / s / iw, (bottom - top) / (ih * s)]);
    f.shadow.set([(p.shadow[0] * k) / (iw * s), (p.shadow[1] * k) / (ih * s), p.shadow[2], 0]);
    if (id === 'front' && this.clearing) for (let c = 0; c <= COLS; c++) f.fade[c] = this.clearing(cam.toWorld((c / COLS) * w, 0).x);
  }

  private footOf(id: PlaneId, p: Plane, imageHeight: number): number {
    // Le bord déchiré du sol passe au-dessus du fond du couloir : les pieds sont toujours sur du papier plein.
    if (id === 'ground') return imageHeight - this.tear * p.size - 10;
    return p.foot;
  }

  destroy(): void {
    for (const f of this.flats.values()) f.destroy();
    for (const t of this.textures) discard(t);
    this.flats.clear();
    this.textures = [];
    this.back.destroy();
    this.front.destroy();
  }
}
