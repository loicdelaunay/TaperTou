import { BufferImageSource, GlProgram, Shader, UniformGroup, type TextureSource } from 'pixi.js';
import type { Rgb } from './plate';

/**
 * Le carton d'un bâtiment, en une seule passe : plis éclairés, brûlures et trous là où il a été touché, fenêtres allumées,
 * bords déchirés et ombre nette sur ce qui est derrière. Tout suit la déformation, sans filtre ni texture de rendu.
 */

export const MARKS = 10;

/**
 * Attributs : position affichée et (éclairage, opacité) à chaque image ; uv, position au repos et distances aux quatre
 * coupes, fixes. Une première distance très négative marque une pièce rapportée, que les dégâts n'abîment pas.
 */
export const STRIDE = 4;
export const FIXED = 8;

const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aTone;
in vec2 aUV;
in vec2 aLocal;
in vec4 aEdge;
out vec2 vUV;
out vec2 vLocal;
out vec2 vTone;
out vec4 vEdge;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vLocal = aLocal;
  vTone = aTone;
  vEdge = aEdge;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
in vec2 vLocal;
in vec2 vTone;
in vec4 vEdge;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uNoise;
uniform vec4 uColor;
uniform vec4 uWorldColorAlpha;
uniform vec4 uBox;
uniform vec4 uLightAt;
uniform vec4 uShade;
uniform vec4 uMood;
uniform vec4 uLamp;
uniform vec4 uMarks[${MARKS}];
uniform vec4 uTurns[${MARKS}];
const vec3 INK = vec3(0.102, 0.067, 0.149);
const vec3 TORN = vec3(0.945, 0.91, 0.835);

void main() {
  vec4 c = texture(uTexture, vUV);
  vec3 n = texture(uNoise, vLocal * 0.0047).rgb;

  // Blessures : le point est décalé par le bruit, donc aucun contour n'est rond. Le scotch et les planches n'en ont pas.
  float bare = step(-500.0, vEdge.x);
  vec2 q = vLocal + (n.rg - 0.5) * 30.0 + (n.bb - 0.5) * vec2(11.0, -9.0);
  float scorch = 9.0;
  float hole = 9.0;
  float under = 9.0;
  float peel = 0.0;
  for (int i = 0; i < ${MARKS}; i++) {
    vec4 m = uMarks[i];
    if (m.z <= 0.0) continue;
    vec2 d = q - m.xy;
    scorch = min(scorch, length(d) / m.z);
    if (m.w <= 0.0) continue;
    // Une déchirure est plus longue que large, et le papier rebique d'un seul côté.
    vec2 t = uTurns[i].xy;
    float r = 1.0 / (m.z * m.w);
    vec2 e = vec2(dot(d, t), dot(d, vec2(-t.y, t.x)) * uTurns[i].z) * r;
    float l = length(e);
    if (l < hole) {
      hole = l;
      peel = e.y / max(l, 0.01);
    }
    vec2 s = d + vec2(5.0, -7.0);
    under = min(under, length(vec2(dot(s, t), dot(s, vec2(-t.y, t.x)) * uTurns[i].z)) * r);
  }
  float burn = smoothstep(1.3, 0.3, scorch) * bare;
  float brown = smoothstep(1.42, 1.1, scorch) * (1.0 - smoothstep(1.1, 0.75, scorch)) * bare;
  c.rgb = mix(c.rgb, c.rgb * vec3(0.2, 0.15, 0.17), burn * 0.9);
  c.rgb = mix(c.rgb, c.rgb * vec3(0.72, 0.45, 0.26), brown * 0.7);
  float open = (1.0 - smoothstep(0.96, 1.04, hole)) * bare;
  float lip = 1.07 + 0.34 * smoothstep(-0.2, 1.0, peel);
  float torn = (1.0 - smoothstep(lip, lip + 0.07, hole)) * bare;
  c.rgb = mix(c.rgb, mix(TORN, TORN * 0.8, smoothstep(1.0, lip, hole) * 0.6 + n.b * 0.25) * c.a, torn * 0.95);
  float flute = 0.5 + 0.5 * sin(vLocal.x * 1.15 + sin(vLocal.y * 0.06) * 1.2);
  vec3 inner = mix(vec3(0.33, 0.2, 0.12), vec3(0.63, 0.45, 0.27), flute) * (1.0 - 0.72 * smoothstep(0.86, 1.02, under));
  c.rgb = mix(c.rgb, inner * c.a, open);

  // Fenêtres : chacune a son rang d'allumage et son propre vacillement.
  vec2 t = clamp((vLocal - uBox.xy) / uBox.zw, 0.004, 0.996);
  vec3 l = texture(uTexture, uLightAt.xy + vec2(t.x, 1.0 - t.y) * uLightAt.zw).rgb;
  float on = smoothstep(l.g * 0.86, l.g * 0.86 + 0.1, uMood.x);
  float waver = 0.88 + 0.12 * sin(uMood.y * (4.0 + l.g * 7.0) + l.g * 61.0) * sin(uMood.y * 1.7 + l.g * 23.0);
  float dry = (1.0 - open) * (1.0 - burn * 0.8) * uLamp.a;
  c.rgb += c.a * uLamp.rgb * l.r * on * waver * dry;
  c.rgb += c.rgb * l.b * (0.35 + 0.65 * uMood.x) * (0.55 + 0.45 * sin(uMood.y * 2.4 - vLocal.y * 0.025 + vLocal.x * 0.01)) * dry * 1.15;

  // Noirci par le bas quand la base est à bout.
  c.rgb *= 1.0 - uMood.z * smoothstep(0.35 + 0.3 * n.r, 0.0, vLocal.y / max(1.0, uBox.w)) * 0.55;
  c.rgb = min(c.rgb * vTone.x, vec3(c.a));
  c.rgb = mix(c.rgb, vec3(c.a), uShade.w);

  // Bords coupés : lames du dépliage, morceaux de l'effondrement.
  float e = min(min(vEdge.x, vEdge.y), min(vEdge.z, vEdge.w)) + (n.b - 0.5) * 5.0;
  float cutting = uMood.w * bare;
  float rim = cutting * (1.0 - smoothstep(2.6, 3.8, e));
  c.rgb = mix(c.rgb, TORN * c.a, rim);
  c *= mix(1.0, smoothstep(-0.9, 0.3, e), cutting);

  float s = texture(uTexture, vUV - uShade.xy).a * uShade.z;
  finalColor = (c + vec4(INK * s, s) * (1.0 - c.a)) * vTone.y * vec4(uColor.rgb * uWorldColorAlpha.rgb, 1.0) * uColor.a * uWorldColorAlpha.a;
}`;

/* ───────── Bruit ───────── */

let noise: BufferImageSource | null = null;
let users = 0;

/** Bruit raccordable : R et V lents (contours), B rapide (fibres). */
function noisePixels(n: number): Uint8Array {
  const out = new Uint8Array(n * n * 4);
  const hash = (x: number, y: number, s: number): number => {
    let t = (Math.imul(x + 11, 374761393) ^ Math.imul(y + 7, 668265263) ^ Math.imul(s + 1, 2147483647)) >>> 0;
    t = Math.imul(t ^ (t >>> 13), 1274126177) >>> 0;
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
  };
  const value = (x: number, y: number, cells: number, s: number): number => {
    const u = (x / n) * cells;
    const v = (y / n) * cells;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const sa = a * a * (3 - 2 * a);
    const sb = b * b * (3 - 2 * b);
    const at = (p: number, q: number): number => hash(p % cells, q % cells, s);
    return (at(i, j) * (1 - sa) + at(i + 1, j) * sa) * (1 - sb) + (at(i, j + 1) * (1 - sa) + at(i + 1, j + 1) * sa) * sb;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = (y * n + x) * 4;
    out[o] = 255 * (value(x, y, 7, 1) * 0.6 + value(x, y, 15, 2) * 0.4);
    out[o + 1] = 255 * (value(x, y, 7, 3) * 0.6 + value(x, y, 15, 4) * 0.4);
    out[o + 2] = 255 * (value(x, y, 43, 5) * 0.55 + value(x, y, 64, 6) * 0.45);
    out[o + 3] = 255;
  }
  return out;
}

export class PaperShader {
  readonly shader: Shader;
  /** x, z, rayon, part trouée : 0 = simple brûlure. */
  readonly marks = new Float32Array(MARKS * 4);
  /** Direction de chaque déchirure (cosinus, sinus) et finesse. */
  readonly turns = new Float32Array(MARKS * 4);
  /** Lumières 0..1, temps, noirceur, bords coupés. */
  readonly mood = new Float32Array(4);
  /** Décalage de l'ombre en uv, opacité, éclair blanc. */
  readonly shade = new Float32Array(4);

  constructor(source: TextureSource, size: readonly [number, number], box: readonly [number, number, number, number], light: readonly [number, number, number, number], lamp: Rgb) {
    noise ??= new BufferImageSource({
      resource: noisePixels(128), width: 128, height: 128, format: 'rgba8unorm', addressMode: 'repeat', scaleMode: 'linear', alphaMode: 'no-premultiply-alpha',
      autoGarbageCollect: false,
    });
    users++;
    const [w, h] = size;
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'carton' }),
      resources: {
        uTexture: source, uNoise: noise,
        carton: new UniformGroup({
          uBox: { value: new Float32Array(box), type: 'vec4<f32>' },
          uLightAt: { value: new Float32Array([light[0] / w, light[1] / h, light[2] / w, light[3] / h]), type: 'vec4<f32>' },
          uLamp: { value: new Float32Array([lamp[0], lamp[1], lamp[2], light[2] > 0 ? 1 : 0]), type: 'vec4<f32>' },
          uShade: { value: this.shade, type: 'vec4<f32>' },
          uMood: { value: this.mood, type: 'vec4<f32>' },
          uMarks: { value: this.marks, type: 'vec4<f32>', size: MARKS },
          uTurns: { value: this.turns, type: 'vec4<f32>', size: MARKS },
        }),
      },
    });
  }

  destroy(): void {
    this.shader.destroy();
    if (--users === 0) {
      noise?.destroy();
      noise = null;
    }
  }
}
