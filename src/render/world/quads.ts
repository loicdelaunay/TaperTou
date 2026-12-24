import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader, type Texture } from 'pixi.js';

/**
 * Des centaines de petits rectangles texturés et teintés, en un seul appel de dessin : barres de vie, étoiles, icônes,
 * cercles au sol. Les sommets sont réécrits à chaque image dans un tampon réservé d'avance : aucune allocation.
 */
const VERTEX = `
in vec2 aPosition;
in vec2 aUv;
in vec4 aTint;
out vec2 vUv;
out vec4 vTint;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUv = aUv;
  vTint = vec4(aTint.rgb * aTint.a, aTint.a);
}`;
const FRAGMENT = `
in vec2 vUv;
in vec4 vTint;
out vec4 finalColor;
uniform sampler2D uTexture;
void main() {
  finalColor = texture(uTexture, vUv) * vTint;
}`;

/** Zone d'atlas : u0, v0, u1, v1. */
export type Region = readonly [number, number, number, number];

const FLOATS = 5;

/** Couleur « #rrggbb » et opacité, rangées comme la carte graphique les lit. */
export const tint = (rgb: number, alpha: number): number =>
  ((Math.max(0, Math.min(255, Math.round(alpha * 255))) << 24) | ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff)) >>> 0;
export const rgb = (hex: string): number => parseInt(hex.slice(1), 16);

export class QuadBatch {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly floats: Float32Array;
  private readonly ints: Uint32Array;
  private readonly vertices: Buffer;
  private readonly geometry: Geometry;
  private readonly shader: Shader;
  private count = 0;
  /** Repère local du morceau en cours : colonne x, colonne y, origine. */
  private ax = 1;
  private ay = 0;
  private bx = 0;
  private by = 1;
  private ox = 0;
  private oy = 0;

  constructor(texture: Texture, private readonly capacity: number) {
    const bytes = new ArrayBuffer(capacity * 4 * FLOATS * 4);
    this.floats = new Float32Array(bytes);
    this.ints = new Uint32Array(bytes);
    const index = new Uint16Array(capacity * 6);
    for (let i = 0; i < capacity; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    this.vertices = new Buffer({ data: this.floats, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const stride = FLOATS * 4;
    this.geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.vertices, format: 'float32x2', stride, offset: 0 },
        aUv: { buffer: this.vertices, format: 'float32x2', stride, offset: 8 },
        aTint: { buffer: this.vertices, format: 'unorm8x4', stride, offset: 16 },
      },
      indexBuffer: index,
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'etiquettes' }),
      resources: { uTexture: texture.source, uSampler: texture.source.style },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.mesh.visible = false;
  }

  begin(): void {
    this.count = 0;
  }

  /** Place le repère : origine, rotation, échelle, et `lean` qui penche les verticales (parallélogramme). */
  frame(x: number, y: number, angle = 0, scale = 1, lean = 0): void {
    const c = angle === 0 ? 1 : Math.cos(angle);
    const s = angle === 0 ? 0 : Math.sin(angle);
    this.ax = c * scale;
    this.ay = s * scale;
    this.bx = (-s + lean * c) * scale;
    this.by = (c + lean * s) * scale;
    this.ox = x;
    this.oy = y;
  }

  /** Rectangle local (x0, y0)-(x1, y1), dans le repère courant. */
  quad(x0: number, y0: number, x1: number, y1: number, r: Region, color: number): void {
    if (this.count >= this.capacity) return;
    const f = this.floats;
    let p = this.count++ * 4 * FLOATS;
    const { ax, ay, bx, by, ox, oy } = this;
    for (let i = 0; i < 4; i++) {
      const right = i === 1 || i === 2;
      const x = right ? x1 : x0;
      const y = i >= 2 ? y1 : y0;
      f[p] = ox + ax * x + bx * y;
      f[p + 1] = oy + ay * x + by * y;
      f[p + 2] = right ? r[2] : r[0];
      f[p + 3] = i >= 2 ? r[3] : r[1];
      this.ints[p + 4] = color;
      p += FLOATS;
    }
  }

  end(): void {
    this.mesh.visible = this.count > 0;
    if (this.count === 0) return;
    this.geometry.indexCount = this.count * 6;
    this.vertices.update(this.count * 4 * FLOATS * 4);
  }

  destroy(): void {
    this.mesh.destroy();
    this.shader.destroy();
    this.geometry.destroy(true);
  }
}
