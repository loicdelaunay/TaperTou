import { Geometry, GlProgram, Mesh, Shader, type Texture, UniformGroup } from 'pixi.js';

/**
 * Un panneau de carton du décor : un seul rectangle couvre l'écran, l'image s'y répète en miroir (la carte graphique
 * s'en charge) et son ombre nette sur ce qui est derrière est calculée dans la même passe. Un appel de dessin par plan,
 * quelle que soit la largeur du terrain.
 */

/** Grille de sommets : le ciel ondule et le premier plan s'efface par zones, colonne par colonne. */
export const COLS = 48;
const ROWS = 6;

function grid(): Geometry {
  const pos = new Float32Array((COLS + 1) * (ROWS + 1) * 2);
  const idx = new Uint16Array(COLS * ROWS * 6);
  let p = 0;
  for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
    pos[p++] = c / COLS;
    pos[p++] = r / ROWS;
  }
  p = 0;
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const a = r * (COLS + 1) + c;
    idx.set([a, a + 1, a + COLS + 2, a, a + COLS + 2, a + COLS + 1], p);
    p += 6;
  }
  return new Geometry({ attributes: { aPosition: { buffer: pos, format: 'float32x2' } }, indexBuffer: idx });
}

const VERTEX = `
in vec2 aPosition;
out vec2 vUv;
out float vFade;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uQuad;
uniform vec4 uMap;
uniform vec4 uSway;
uniform float uFade[${COLS + 1}];
void main() {
  vec2 p = uQuad.xy + aPosition * uQuad.zw;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(p, 1.0)).xy, 0.0, 1.0);
  vec2 uv = uMap.xy + aPosition * uMap.zw;
  // Suspendu à des fils : plus on est bas, plus on se balance, et chaque morceau à son rythme.
  float hang = clamp(uv.y, 0.0, 1.0);
  uv.x += uSway.x * hang * (sin(uSway.y + uv.x * 11.0) + 0.5 * sin(uSway.y * 1.7 + uv.x * 23.0));
  uv.y += uSway.z * hang * sin(uSway.y * 0.8 + uv.x * 17.0);
  vUv = uv;
  vFade = uFade[int(aPosition.x * ${COLS}.0 + 0.5)];
}`;

const FRAGMENT = `
in vec2 vUv;
in float vFade;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uVeil;
uniform vec4 uShadow;
uniform float uTop;
vec4 pick(vec2 uv) {
  return texture(uTexture, uv) * clamp(uv.y * uTop, 0.0, 1.0) * step(uv.y, uShadow.w);
}
void main() {
  vec4 c = pick(vUv);
  c.rgb = mix(c.rgb, uVeil.rgb * c.a, uVeil.a);
  float s = pick(vUv - uShadow.xy).a * uShadow.z;
  finalColor = (c + vec4(vec3(0.102, 0.067, 0.149) * s, s) * (1.0 - c.a)) * vFade;
}`;

const vec4 = (x = 0, y = 0, z = 0, w = 0): Float32Array => new Float32Array([x, y, z, w]);
/** Remplit un vecteur sans rien allouer : appelé des dizaines de fois par image. */
export function put(v: Float32Array, x: number, y: number, z: number, w: number): void {
  v[0] = x;
  v[1] = y;
  v[2] = z;
  v[3] = w;
}

let shared: Geometry | null = null;
let users = 0;

export class Flat {
  readonly mesh: Mesh<Geometry, Shader>;
  /** Rectangle à l'écran, en pixels CSS. */
  readonly quad = vec4();
  /** u, v au coin haut gauche du rectangle, puis étendue en u et v. */
  readonly map = vec4();
  /** Amplitude en u, phase, amplitude en v. */
  readonly sway = vec4();
  /** Papier calque posé devant : couleur et opacité. Éloigne les plans du fond. */
  readonly veil = vec4(1, 1, 1, 0);
  /** Décalage de l'ombre en u, v, et opacité ; puis bas de l'image en v (au-delà de 1, elle continue en miroir). */
  readonly shadow = vec4(0, 0, 0, 1);
  /** Opacité par colonne. */
  readonly fade = new Float32Array(COLS + 1).fill(1);
  private readonly shader: Shader;

  /** top : hauteur, en v, sur laquelle le haut de l'image se perd dans la brume ; 0 = découpe nette. */
  constructor(readonly texture: Texture, top = 0) {
    shared ??= grid();
    users++;
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'flat' }),
      resources: {
        uTexture: texture.source,
        uSampler: texture.source.style,
        flat: new UniformGroup({
          uQuad: { value: this.quad, type: 'vec4<f32>' }, uMap: { value: this.map, type: 'vec4<f32>' }, uSway: { value: this.sway, type: 'vec4<f32>' },
          uVeil: { value: this.veil, type: 'vec4<f32>' }, uShadow: { value: this.shadow, type: 'vec4<f32>' }, uTop: { value: 1 / Math.max(top, 1e-4), type: 'f32' },
          uFade: { value: this.fade, type: 'f32', size: COLS + 1 },
        }),
      },
    });
    this.mesh = new Mesh({ geometry: shared, shader: this.shader });
  }

  destroy(): void {
    this.mesh.destroy();
    this.shader.destroy();
    if (--users === 0) {
      shared?.destroy(true);
      shared = null;
    }
  }
}
