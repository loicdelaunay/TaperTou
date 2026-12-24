import { Container, Mesh, MeshGeometry, type Texture } from 'pixi.js';
import type { Print } from './prints';

export interface Bent {
  x: number;
  z: number;
}

/**
 * Une image souple : le carton, son tissu teinté et son ombre partagent la même grille. Peu de sommets, donc regroupée
 * avec les autres sprites par PixiJS. Origine au pied de l'image, z vers le haut, en px-monde.
 */
export class Puppet {
  readonly node = new Container();
  private readonly rest: Float32Array;
  private readonly live: Float32Array;
  private readonly sheets: Mesh<MeshGeometry>[] = [];
  private readonly out: Bent = { x: 0, z: 0 };

  constructor(print: Print, color: number, foot: number, private readonly cols: number, private readonly rows: number, shadow: { x: number; y: number; alpha: number } | null) {
    const n = (cols + 1) * (rows + 1);
    this.rest = new Float32Array(n * 2);
    this.live = new Float32Array(n * 2);
    const uvs = new Float32Array(n * 2);
    for (let r = 0, i = 0; r <= rows; r++) for (let c = 0; c <= cols; c++, i += 2) {
      uvs[i] = c / cols;
      uvs[i + 1] = r / rows;
      this.rest[i] = (c / cols) * print.w - foot;
      this.rest[i + 1] = print.ay - (r / rows) * print.h;
      this.live[i] = this.rest[i]!;
      this.live[i + 1] = -this.rest[i + 1]!;
    }
    if (shadow) {
      const m = this.sheet(print.body, uvs, 0x1a1126);
      m.alpha = shadow.alpha;
      m.position.set(shadow.x, shadow.y);
    }
    this.sheet(print.body, uvs, 0xffffff);
    if (print.cloth) this.sheet(print.cloth, uvs, color);
  }

  private sheet(texture: Texture, uvs: Float32Array, tint: number): Mesh<MeshGeometry> {
    const { cols, rows } = this;
    const indices = new Uint32Array(cols * rows * 6);
    for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i += 6) {
      const a = r * (cols + 1) + c;
      indices.set([a, a + 1, a + cols + 2, a, a + cols + 2, a + cols + 1], i);
    }
    const m = new Mesh({ geometry: new MeshGeometry({ positions: this.live, uvs, indices }), texture });
    m.tint = tint;
    this.sheets.push(m);
    this.node.addChild(m);
    return m;
  }

  bend(fn: (x: number, z: number, out: Bent) => void): void {
    const { rest, live, out } = this;
    for (let i = 0; i < rest.length; i += 2) {
      fn(rest[i]!, rest[i + 1]!, out);
      live[i] = out.x;
      live[i + 1] = -out.z;
    }
    for (const m of this.sheets) m.geometry.getBuffer('aPosition').update();
  }

  destroy(): void {
    for (const m of this.sheets) {
      const { geometry } = m;
      m.destroy();
      geometry.destroy(true);
    }
    this.node.destroy();
  }
}
