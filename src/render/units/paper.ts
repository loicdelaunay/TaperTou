import {
  type BatchableElement, Batcher, BatcherPipe, type BatcherOptions, type BLEND_MODES, Buffer, BufferUsage, ExtensionType, extensions, Geometry,
  getBatchSamplersUniformGroup, GlProgram, type InstructionSet, type Matrix, type Renderer, type RenderPipe, Shader, type Texture, ViewContainer,
} from 'pixi.js';
import type { UvRect } from './sheets';

/**
 * Le papier : un lot de rendu maison pour PixiJS. Toutes les marionnettes à l'écran partent dans le même envoi à la carte
 * graphique, et chaque sommet porte, en plus de sa teinte, de quoi imiter une feuille : lumière du pli, éclat blanc, brûlure.
 * Avec le lot standard, il faudrait un filtre ou un envoi par personnage pour obtenir la même chose. WebGL seulement.
 */

/** Mots de 32 bits par sommet : x, y, u, v, teinte, papier, repère du bruit. Le lot y ajoute le numéro de texture. */
const WORDS = 7;

/** Morceau de feuille prêt à être posé : positions à l'écran, place dans le dessin (0..1), lumière et brûlure par sommet. */
export interface Shape {
  n: number;
  xy: Float32Array;
  st: Float32Array;
  /** 1 = éclairage normal, 0 = noir, 2 = blanc. */
  light: Float32Array;
  /** 0 = intact, 1 = en cendres ; null si rien ne brûle. */
  burn: Float32Array | null;
  tri: Uint16Array;
}

/** Une feuille et sa maille légère, pour ce qui dépasse à peine derrière la figure : une partie de ses sommets, et leurs triangles. */
export interface Backed extends Shape {
  readonly rough: { readonly at: Uint16Array; readonly tri: Uint16Array };
}

/** À donner comme `cold` à Layer.shape : la brûlure devient de la rouille. Elle tache le dessin par plaques et ne troue rien. */
export const RUST = 0.5;

/** Teinte + opacité dans l'ordre attendu par la carte graphique. rgb = 0xRRGGBB. */
export const ink = (rgb: number, alpha: number): number =>
  ((Math.max(0, Math.min(255, Math.round(alpha * 255))) << 24) | ((rgb & 0xff) << 16) | (rgb & 0xff00) | (rgb >> 16)) >>> 0;

const byte = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0);

/** Une couche de papier : des morceaux d'une même texture, réécrits à chaque image. */
export class Layer implements BatchableElement {
  readonly batcherName = 'paper';
  readonly packAsQuad = false;
  readonly topology = 'triangle-list';
  texture: Texture = null as unknown as Texture;
  attributeSize = 0;
  indexSize = 0;
  f32: Float32Array;
  u32: Uint32Array;
  idx: Uint16Array;
  _textureId = 0;
  _attributeStart = 0;
  _indexStart = 0;
  _batcher: Batcher = null as unknown as Batcher;
  _batch: BatchableElement['_batch'] = null as unknown as BatchableElement['_batch'];
  /** Empreinte de la suite de morceaux : tant qu'elle ne change pas, les index déjà envoyés restent bons. */
  private sig = 0;
  private built = -1;
  private verts = 0;
  private count = 0;

  constructor(readonly owner: Paper, verts: number, indices: number) {
    this.f32 = new Float32Array(verts * WORDS);
    this.u32 = new Uint32Array(this.f32.buffer);
    this.idx = new Uint16Array(indices);
  }

  get blendMode(): BLEND_MODES {
    return this.owner.groupBlendMode;
  }

  begin(texture: Texture | null): void {
    if (texture) this.texture = texture;
    this.verts = 0;
    this.count = 0;
    this.sig = 17;
  }

  private room(v: number, i: number): void {
    if ((this.verts + v) * WORDS > this.f32.length) {
      const next = new Float32Array(Math.max((this.verts + v) * WORDS, this.f32.length * 2));
      next.set(this.f32);
      this.f32 = next;
      this.u32 = new Uint32Array(next.buffer);
    }
    if (this.count + i > this.idx.length) {
      const next = new Uint16Array(Math.max(this.count + i, this.idx.length * 2));
      next.set(this.idx);
      this.idx = next;
    }
    this.sig = (Math.imul(this.sig, 31) + v * 997 + i) | 0;
  }

  /**
   * Pose un morceau. `solid` : 0 = dessin, 1 = silhouette pleine de la couleur `rgba` (ombre portée, éclat blanc, papier déchiré).
   * `grain` décale le bruit de la brûlure pour que deux figures ne brûlent pas pareil ; `cold` = 1 : braise verte au lieu d'orange ; RUST : rouille.
   */
  shape(s: Shape, r: UvRect, rgba: number, solid = 0, dx = 0, dy = 0, grain = 0, cold = 0): void {
    const { n, xy, st, light, burn, tri } = s;
    this.room(n, tri.length);
    const { f32, u32, idx } = this;
    let o = this.verts * WORDS;
    const flat = byte(solid) | (byte(cold) << 24);
    for (let i = 0; i < n; i++, o += WORDS) {
      f32[o] = xy[i * 2]! + dx;
      f32[o + 1] = xy[i * 2 + 1]! + dy;
      f32[o + 2] = r.u + st[i * 2]! * r.du;
      f32[o + 3] = r.v + st[i * 2 + 1]! * r.dv;
      u32[o + 4] = rgba;
      u32[o + 5] = flat | (byte(light[i]! * 0.5) << 8);
      u32[o + 6] = 0;
    }
    if (burn) {
      for (let i = 0, o = this.verts * WORDS; i < n; i++, o += WORDS) {
        u32[o + 5] |= byte(burn[i]!) << 16;
        u32[o + 6] = ((st[i * 2]! * 9000 + grain) & 0xffff) | (((st[i * 2 + 1]! * 9000 + grain) & 0xffff) << 16);
      }
    }
    for (let i = 0; i < tri.length; i++) idx[this.count + i] = this.verts + tri[i]!;
    this.verts += n;
    this.count += tri.length;
  }

  /** Pose une feuille pleine de la couleur `rgba` sous la figure. En maille légère : à 130 troupes, c'est ici que passe le plus de sommets. */
  backing(s: Backed, r: UvRect, rgba: number, dx: number, dy: number): void {
    const { xy, st, light } = s;
    const { at, tri } = s.rough;
    this.room(at.length, tri.length);
    const { f32, u32, idx, verts, count } = this;
    for (let j = 0, o = verts * WORDS; j < at.length; j++, o += WORDS) {
      const i = at[j]!;
      f32[o] = xy[i * 2]! + dx;
      f32[o + 1] = xy[i * 2 + 1]! + dy;
      f32[o + 2] = r.u + st[i * 2]! * r.du;
      f32[o + 3] = r.v + st[i * 2 + 1]! * r.dv;
      u32[o + 4] = rgba;
      u32[o + 5] = 255 | (byte(light[i]! * 0.5) << 8);
      u32[o + 6] = 0;
    }
    for (let i = 0; i < tri.length; i++) idx[count + i] = verts + tri[i]!;
    this.verts += at.length;
    this.count += tri.length;
  }

  /** Pose une petite image rectangulaire centrée en (x, y), tournée de `rot`. Taille = demi-largeur et demi-hauteur. */
  quad(r: UvRect, x: number, y: number, hw: number, hh: number, rot: number, rgba: number, light = 1, solid = 0): void {
    this.room(4, 6);
    const { f32, u32, idx } = this;
    const c = rot === 0 ? 1 : Math.cos(rot);
    const s = rot === 0 ? 0 : Math.sin(rot);
    const paper = byte(solid) | (byte(light * 0.5) << 8);
    let o = this.verts * WORDS;
    for (let i = 0; i < 4; i++, o += WORDS) {
      const right = i === 1 || i === 2;
      const px = right ? hw : -hw;
      const py = i > 1 ? hh : -hh;
      f32[o] = x + px * c - py * s;
      f32[o + 1] = y + px * s + py * c;
      f32[o + 2] = right ? r.u + r.du : r.u;
      f32[o + 3] = i > 1 ? r.v + r.dv : r.v;
      u32[o + 4] = rgba;
      u32[o + 5] = paper;
      u32[o + 6] = 0;
    }
    const b = this.verts;
    const j = this.count;
    idx[j] = b;
    idx[j + 1] = b + 1;
    idx[j + 2] = b + 2;
    idx[j + 3] = b;
    idx[j + 4] = b + 2;
    idx[j + 5] = b + 3;
    this.verts += 4;
    this.count += 6;
  }

  /** true si la composition a changé : l'ordre d'envoi doit être reconstruit. */
  get stale(): boolean {
    return this.sig !== this.built || this.count !== this.indexSize || this.verts !== this.attributeSize;
  }

  commit(): void {
    this.attributeSize = this.verts;
    this.indexSize = this.count;
    this.built = this.sig;
  }
}

/** Objet affichable : quelques couches de papier empilées (dessous, figure, dessus). */
export class Paper extends ViewContainer {
  override readonly renderPipeId = 'paper';
  readonly batched = true;
  readonly layers: Layer[];

  constructor(sizes: readonly (readonly [verts: number, indices: number])[]) {
    super({ label: 'paper' });
    this.layers = sizes.map(([v, i]) => new Layer(this, v, i));
  }

  /** À appeler quand toutes les couches ont été réécrites. Le cadre sert au tri et à la sélection. */
  flush(minX: number, minY: number, maxX: number, maxY: number): void {
    this._bounds.set(minX, minY, maxX, maxY);
    this.onViewUpdate();
  }

  protected override updateBounds(): void {
    // Le cadre est fourni par flush().
  }
}

class PaperGeometry extends Geometry {
  constructor() {
    const buffer = new Buffer({ data: new Float32Array(1), label: 'paper-vertices', usage: BufferUsage.VERTEX | BufferUsage.COPY_DST, shrinkToFit: false });
    const indexBuffer = new Buffer({ data: new Uint32Array(1), label: 'paper-indices', usage: BufferUsage.INDEX | BufferUsage.COPY_DST, shrinkToFit: false });
    const stride = (WORDS + 1) * 4;
    super({
      attributes: {
        aPosition: { buffer, format: 'float32x2', stride, offset: 0 },
        aUV: { buffer, format: 'float32x2', stride, offset: 8 },
        aColor: { buffer, format: 'unorm8x4', stride, offset: 16 },
        aPaper: { buffer, format: 'unorm8x4', stride, offset: 20 },
        aGrain: { buffer, format: 'unorm16x2', stride, offset: 24 },
        aTexture: { buffer, format: 'uint16x2', stride, offset: 28 },
      },
      indexBuffer,
    });
  }
}

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
in vec4 aColor;
in vec4 aPaper;
in vec2 aGrain;
in vec2 aTexture;
out vec4 vColor;
out vec2 vUV;
out vec4 vPaper;
out vec2 vGrain;
out float vTexture;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform vec4 uWorldColorAlpha;
uniform vec2 uResolution;
void main(void) {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vColor = vec4(aColor.rgb * aColor.a, aColor.a) * uWorldColorAlpha;
  vUV = aUV;
  vPaper = aPaper;
  vGrain = aGrain * 65535.0 / 1000.0;
  vTexture = aTexture.y;
}`;

/** Le léger décalage de niveau (-0.6) garde le trait net quand la caméra recule. */
const sample = (n: number): string =>
  Array.from({ length: n }, (_, i) => `${i ? 'else ' : ''}${i < n - 1 ? `if (vTexture < ${i}.5) ` : ''}c = texture(uTextures[${i}], vUV, -0.6);`).join('\n  ');

const fragment = (n: number): string => `
in vec4 vColor;
in vec2 vUV;
in vec4 vPaper;
in vec2 vGrain;
in float vTexture;
out vec4 finalColor;
uniform sampler2D uTextures[${n}];
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main(void) {
  vec4 c;
  ${sample(n)}
  // Silhouette pleine : éclat blanc du papier frappé, ombre portée, bord déchiré.
  c.rgb = mix(c.rgb, vec3(c.a), vPaper.x);
  // Lumière du pli.
  float l = vPaper.y * 2.0;
  c.rgb = l < 1.0 ? c.rgb * l : mix(c.rgb, vec3(c.a), (l - 1.0) * 0.8);
  vec4 tint = vColor;
  if (vPaper.z > 0.004 && abs(vPaper.w - 0.5) < 0.2) {
    // Rouille : des plaques aux bords francs, comme un papier orange collé par-dessus, plus sombres au milieu. Le dessin se devine.
    float r = vPaper.z + (noise(vGrain * 0.9) * 0.6 + noise(vGrain * 2.7) * 0.28 + noise(vGrain * 8.0) * 0.12 - 0.5) * 0.9;
    float ink = dot(c.rgb, vec3(0.3, 0.5, 0.2));
    vec3 rust = mix(vec3(0.86, 0.43, 0.15), vec3(0.55, 0.24, 0.10), smoothstep(0.60, 0.68, r));
    c.rgb = mix(c.rgb, rust * (0.3 * c.a + 0.85 * ink), smoothstep(0.48, 0.52, r) * 0.92);
  } else if (vPaper.z > 0.004) {
    // Papier qui brûle : braise au bord du trou, puis une bande roussie, puis le dessin. Le bruit découpe un front irrégulier.
    float b = vPaper.z + (noise(vGrain * 1.3) * 0.6 + noise(vGrain * 3.4) * 0.28 + noise(vGrain * 9.0) * 0.12 - 0.5) * 0.44;
    float gone = smoothstep(0.715, 0.725, b);
    float char = smoothstep(0.42, 0.62, b);
    float ember = smoothstep(0.645, 0.675, b);
    vec3 hot = mix(mix(vec3(0.96, 0.27, 0.05), vec3(1.0, 0.85, 0.30), smoothstep(0.67, 0.715, b)), vec3(0.55, 1.0, 0.35), vPaper.w);
    c.rgb = mix(c.rgb, vec3(0.13, 0.08, 0.07) * c.a, char * 0.9);
    c.rgb = mix(c.rgb, hot * c.a, ember);
    tint.rgb = mix(tint.rgb, vec3(tint.a), ember);
    c *= 1.0 - gone;
  }
  finalColor = c * tint;
}`;

const shaders = new Map<number, Shader>();
function paperShader(maxTextures: number): Shader {
  let s = shaders.get(maxTextures);
  if (!s) {
    s = new Shader({
      glProgram: GlProgram.from({ name: 'paper', vertex: VERTEX, fragment: fragment(maxTextures), preferredFragmentPrecision: 'highp' }),
      resources: { batchSamplers: getBatchSamplersUniformGroup(maxTextures) },
    });
    shaders.set(maxTextures, s);
  }
  return s;
}

class PaperBatcher extends Batcher {
  static extension = { type: [ExtensionType.Batcher], name: 'paper' } as const;
  override geometry: Geometry = new PaperGeometry();
  override shader: Shader;
  override name = 'paper';
  override vertexSize = WORDS + 1;

  constructor(options: BatcherOptions) {
    super(options);
    this.shader = paperShader(options.maxTextures ?? 16);
  }

  override packAttributes(element: BatchableElement, f32: Float32Array, u32: Uint32Array, index: number, textureId: number): void {
    const el = element as Layer;
    const m: Matrix = el.owner.groupTransform;
    const { a, b, c, d, tx, ty } = m;
    const src = el.f32;
    const raw = el.u32;
    const group = el.owner.groupColorAlpha >>> 0;
    const plain = group === 0xffffffff;
    const id = textureId << 16;
    const end = el.attributeSize * WORDS;
    for (let i = 0, o = index; i < end; i += WORDS, o += WORDS + 1) {
      const x = src[i]!;
      const y = src[i + 1]!;
      f32[o] = a * x + c * y + tx;
      f32[o + 1] = b * x + d * y + ty;
      f32[o + 2] = src[i + 2]!;
      f32[o + 3] = src[i + 3]!;
      u32[o + 4] = plain ? raw[i + 4]! : blend(raw[i + 4]!, group);
      u32[o + 5] = raw[i + 5]!;
      u32[o + 6] = raw[i + 6]!;
      u32[o + 7] = id;
    }
  }

  override packIndex(element: BatchableElement, indexBuffer: Uint16Array | Uint32Array, index: number, offset: number): void {
    const { idx, indexSize } = element as Layer;
    for (let i = 0; i < indexSize; i++) indexBuffer[index + i] = offset + idx[i]!;
  }

  override packQuadAttributes(): void {
    // Aucune couche ne se déclare en rectangle simple (packAsQuad = false).
  }
}

/** Produit de deux teintes, canal par canal : ce que la scène applique au personnage entier s'ajoute au nôtre. */
function blend(p: number, q: number): number {
  const a = (((p >>> 24) * (q >>> 24)) / 255) | 0;
  const b = ((((p >>> 16) & 255) * ((q >>> 16) & 255)) / 255) | 0;
  const g = ((((p >>> 8) & 255) * ((q >>> 8) & 255)) / 255) | 0;
  const r = (((p & 255) * (q & 255)) / 255) | 0;
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

class PaperPipe implements RenderPipe<Paper> {
  constructor(private readonly renderer: Renderer) {}

  validateRenderable(p: Paper): boolean {
    for (const l of p.layers) {
      if (l.stale) return true;
      if (l.indexSize > 0 && !l._batcher.checkAndUpdateTexture(l, l.texture)) return true;
    }
    return false;
  }

  addRenderable(p: Paper, set: InstructionSet): void {
    for (const l of p.layers) {
      l.commit();
      if (l.indexSize > 0) this.renderer.renderPipes.batch.addToBatch(l, set);
    }
  }

  updateRenderable(p: Paper): void {
    for (const l of p.layers) if (l.indexSize > 0) l._batcher.updateElement(l);
  }

  destroy(): void {
    // Les lots appartiennent au BatcherPipe de PixiJS, qui les libère lui-même.
  }
}

extensions.add(PaperBatcher);

/** Branche le papier sur un moteur de rendu déjà créé. Sans effet la deuxième fois. */
export function installPaper(renderer: Renderer): void {
  const pipes = renderer.renderPipes as unknown as Record<string, unknown>;
  pipes.paper ??= new PaperPipe(renderer);
}

/** Vrai si le lot « papier » est connu de PixiJS (utile aux tests). */
export const paperReady = (): boolean => 'paper' in BatcherPipe._availableBatchers;
