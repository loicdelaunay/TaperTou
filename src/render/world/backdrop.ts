import { Container, type Texture, type TextureSource, TilingSprite } from 'pixi.js';
import { art, assetUrl } from '../../app/assets';
import type { Settings } from '../../app/contracts';
import type { MapId } from '../../sim/types';
import type { Camera } from './camera';
import { COLS, Flat, put } from './flat';
import { drawPlane, PLANES, type PlaneId, THEMES } from './scenery';
import { discard, loadBitmap, sheet } from './textures';
import { drawEdge, drawPanel } from './woodwork';

/** Réglages d'un plan. */
interface Plane {
  /** Vitesse de défilement par rapport au sol (1 = collé au sol). */
  drift: number;
  /** Part du zoom ressentie : un plan lointain grossit peu. */
  zoom: number;
  /** Largeur de l'image à l'écran, en px-monde : une image livrée plus petite est moins fine, pas plus petite. */
  span: number;
  /** Position du bas de l'image sous le fond du couloir, en px-monde. */
  foot: number;
  /** Papier calque : opacité. */
  veil: number;
  /** Ombre nette : décalage en px-monde et opacité. */
  shadow: [number, number, number];
}

const SETUP: Record<Exclude<PlaneId, 'sky'>, Plane> = {
  far: { drift: 0.3, zoom: 0.4, span: 2540, foot: 14, veil: 0.34, shadow: [9, 7, 0.26] },
  mid: { drift: 0.6, zoom: 0.72, span: 1720, foot: 12, veil: 0.17, shadow: [8, 6, 0.24] },
  ground: { drift: 1, zoom: 1, span: 4096, foot: 0, veil: 0, shadow: [0, -7, 0.2] },
  front: { drift: 1.15, zoom: 0.6, span: 1884, foot: 6, veil: 0, shadow: [0, 0, 0] },
};

const SKY = { drift: 0.06, veil: 0.15 };

/** Rebord de la scène, en fraction de la hauteur : le premier plan est planté derrière, l'interface punaisée dessous. */
const LIP = 0.8;

/** Colonnes relevées en haut d'une image. */
const SAMPLES = 256;

/** Opacité des premières lignes d'une image, sur SAMPLES colonnes. */
function topRows(image: CanvasImageSource, w: number, rows: number): (column: number, row: number) => number {
  const cv = document.createElement('canvas');
  cv.width = SAMPLES;
  cv.height = rows;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(image, 0, 0, w, rows, 0, 0, SAMPLES, rows);
  const { data } = g.getImageData(0, 0, SAMPLES, rows);
  return (column, row) => data[(row * SAMPLES + column) * 4 + 3]!;
}

/** Profondeur de la déchirure en haut du sol, en pixels d'image : au-dessous, c'est plein partout. */
function tearDepth(image: CanvasImageSource, w: number, h: number): number {
  const rows = Math.min(160, h);
  const alpha = topRows(image, w, rows);
  let deep = 0;
  for (let x = 0; x < SAMPLES; x++) {
    let y = 0;
    while (y < rows && alpha(x, y) < 230) y++;
    if (y > deep) deep = y;
  }
  return deep;
}

/**
 * Vrai si le haut de l'image tranche son sujet : la fumée d'un volcan ou un feuillage finiraient par un trait bien droit.
 * On regarde juste sous le bord ; une mesa ou un toit, plats eux aussi, sont bien moins larges.
 */
function cropped(image: CanvasImageSource, w: number, h: number): boolean {
  const row = Math.round(h * 0.01);
  const alpha = topRows(image, w, row + 1);
  let run = 0;
  for (let x = 0; x < SAMPLES; x++) {
    run = alpha(x, row) > 128 ? run + 1 : 0;
    if (run > SAMPLES * 0.06) return true;
  }
  return false;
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
  /** Déchirure en haut du sol, en fraction de la largeur de l'image. */
  private tear = 0.015;
  private time = 0;
  private world = 3860;
  private gone = false;
  /** Présence de troupes derrière le premier plan, par colonne d'écran, 0..1 : il s'efface devant elles. */
  private readonly crowd = new Float32Array(COLS + 1);

  /** `upload` envoie une texture à la carte graphique : fait pendant le chargement, le premier lever de rideau ne saccade pas. */
  async load(map: MapId, worldWidth: number, quality: Settings['quality'], upload: (s: TextureSource) => void, progress: (p: number) => void): Promise<void> {
    this.world = worldWidth;
    const shrink = quality === 'low' ? 0.5 : 1;
    let done = 0;
    const images = await Promise.all(PLANES.map(async (id) => {
      const entry = art(`map_${map}_${id}`);
      const image = (entry && (await loadBitmap(assetUrl(entry.file), shrink))) || drawPlane(map, id, shrink);
      progress(++done / PLANES.length);
      return { id, image };
    }));
    for (const { id, image } of images) {
      if (this.gone) return;
      if (id === 'ground') this.tear = tearDepth(image, image.width, image.height) / image.width;
      const texture = sheet(image, { wrapU: 'mirror-repeat', wrapV: id === 'ground' ? 'mirror-repeat' : 'clamp-to-edge' });
      this.textures.push(texture);
      const flat = new Flat(texture, (id === 'far' || id === 'mid') && cropped(image, image.width, image.height) ? 0.15 : 0);
      this.flats.set(id, flat);
      const theme = THEMES[map];
      flat.veil.set(theme.haze);
      flat.veil[3] = (id === 'sky' ? SKY.veil : SETUP[id].veil) * theme.veil;
      if (id !== 'front') this.back.addChild(flat.mesh);
      upload(texture.source);
      // Une image à la fois : l'écran de chargement reste fluide.
      await new Promise((resolve) => setTimeout(resolve));
    }
    await this.buildFront();
  }

  /** Façade sombre, accessoires du premier plan, et devant leur pied le rebord en carton ondulé : ils sont plantés dans sa fente. */
  private async buildFront(): Promise<void> {
    const dark = art('tex_dark');
    const image = (dark && (await loadBitmap(assetUrl(dark.file)))) || drawPanel();
    if (this.gone) return;
    const panel = sheet(image, { wrapU: 'repeat', wrapV: 'repeat' });
    const edge = sheet(drawEdge(), { wrapU: 'repeat' });
    this.textures.push(panel, edge);
    this.panel = new TilingSprite({ texture: panel, width: 64, height: 64 });
    this.edge = new TilingSprite({ texture: edge, width: 64, height: 64 });
    this.front.addChild(this.panel);
    const props = this.flats.get('front');
    if (props) this.front.addChild(props.mesh);
    this.front.addChild(this.edge);
  }

  update(dt: number, cam: Camera, still: boolean): void {
    this.time += dt;
    this.reveal(1 - Math.exp(-7 * dt));
    for (const [id, flat] of this.flats) {
      if (id === 'sky') this.placeSky(flat, cam, still);
      else this.place(id, flat, SETUP[id], cam);
    }
    if (this.edge && this.panel) {
      const { front } = SETUP;
      const y = Math.round(this.lip(cam));
      const k = cam.base / 2;
      const slide = -(cam.x - this.world / 2) * front.drift * cam.base * (cam.scale / cam.base) ** front.zoom + cam.offX * front.drift;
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
    const bottom = cam.horizon + cam.offY + 40 * cam.base;
    put(f.quad, 0, 0, w, bottom);
    put(f.map, u / iw, 0, w / s / iw, bottom / s / ih);
    put(f.sway, still ? 0 : 4.2 / iw, this.time * 0.55, still ? 0 : 1.6 / ih, 0);
  }

  private place(id: PlaneId, f: Flat, p: Plane, cam: Camera): void {
    const iw = f.texture.source.pixelWidth;
    const ih = f.texture.source.pixelHeight;
    const { width: w } = cam;
    // Px-monde par pixel d'image, pixels CSS par px-monde de ce plan, puis par pixel d'image.
    const size = p.span / iw;
    const k = cam.base * (cam.scale / cam.base) ** p.zoom;
    const s = k * size;
    const x0 = iw / 2 + ((cam.x - this.world / 2) * p.drift) / size - (w / 2 + cam.offX * p.drift) / s;
    const foot = this.footOf(id, p, ih * size);
    const bottom = (id === 'front' ? this.lip(cam) : cam.horizon + cam.offY * p.drift) + foot * k;
    const pad = Math.max(0, -p.shadow[1] * k) + 2;
    const top = bottom - ih * s - pad;
    // Vu de loin, l'image du sol n'atteint pas le rebord de la scène : ses dernières strates continuent en miroir.
    const end = id === 'ground' ? Math.max(bottom, this.lip(cam) + 4) : bottom;
    put(f.quad, 0, top, w, end - top);
    put(f.map, x0 / iw, -pad / (ih * s), w / s / iw, (end - top) / (ih * s));
    put(f.shadow, (p.shadow[0] * k) / (iw * s), (p.shadow[1] * k) / (ih * s), p.shadow[2], id === 'ground' ? 9 : 1);
  }

  /** Nouveau relevé des troupes : le premier plan revient partout où personne n'est signalé. */
  cover(): void {
    this.crowd.fill(0);
  }
  /** Annonce une troupe qui passerait derrière le premier plan. x et rayon en pixels CSS. */
  uncover(x: number, reach: number, w: number): void {
    const from = Math.max(0, Math.ceil(((x - reach) / w) * COLS));
    const to = Math.min(COLS, Math.floor(((x + reach) / w) * COLS));
    for (let c = from; c <= to; c++) this.crowd[c] = 1;
  }

  /** Applique le relevé sans transition. */
  settle(): void {
    this.reveal(1);
  }

  private reveal(ease: number): void {
    const f = this.flats.get('front');
    if (f) for (let c = 0; c <= COLS; c++) f.fade[c]! += (1 - 0.86 * this.crowd[c]! - f.fade[c]!) * ease;
  }

  private footOf(id: PlaneId, p: Plane, imageHeight: number): number {
    // Le bord déchiré du sol passe au-dessus du fond du couloir : les pieds sont toujours sur du papier plein.
    if (id === 'ground') return imageHeight - this.tear * p.span - 10;
    return p.foot;
  }

  destroy(): void {
    this.gone = true;
    for (const f of this.flats.values()) f.destroy();
    for (const t of this.textures) discard(t);
    this.flats.clear();
    this.textures = [];
    this.back.destroy();
    this.front.destroy();
  }
}
