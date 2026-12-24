import { Geometry, GlProgram, Mesh, Shader, type Texture, UniformGroup } from 'pixi.js';
import type { Camera } from './camera';
import { put } from './flat';
import type { Hotspot } from './heat';
import { discard, sheet } from './textures';

/**
 * Lumière de la scène, en une seule passe sur toute l'image : le projecteur de poursuite et son faisceau, les côtés
 * dans l'ombre, un léger vignettage et le grain du papier. Le mélange « prémultiplié » permet d'éclaircir (couleur sans
 * opacité) et d'assombrir (opacité sans couleur) dans le même rectangle.
 */
const VERTEX = `
in vec2 aPosition;
out vec2 vPos;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uView;
void main() {
  vPos = aPosition * uView.xy;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(vPos, 1.0)).xy, 0.0, 1.0);
}`;

const FRAGMENT = `
in vec2 vPos;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform vec4 uView;
uniform vec4 uSpot;
uniform vec4 uBeam;
uniform vec4 uMood;
uniform vec4 uGrain;
void main() {
  vec2 n = vPos / uView.xy;
  // Nappe au sol : une ellipse au bord presque net, plus claire au centre.
  vec2 e = (vPos - uSpot.xy) / uSpot.zw;
  float d = length(e);
  float pool = (1.0 - smoothstep(0.94, 1.0, d)) * (0.7 + 0.3 * (1.0 - d));
  // Faisceau : un cône tendu entre la lampe et la nappe, qui se perd dans l'air en montant.
  float t = clamp((vPos.y - uBeam.y) / max(1.0, uSpot.y - uBeam.y), 0.0, 1.0);
  float side = abs(vPos.x - mix(uBeam.x, uSpot.x, t)) / max(1.0, uSpot.z * t);
  float air = smoothstep(uBeam.z, 1.0, t);
  float beam = (1.0 - smoothstep(0.35, 0.98, side)) * (1.0 - smoothstep(uSpot.y - uSpot.w * 0.6, uSpot.y + uSpot.w * 0.5, vPos.y)) * air * air;
  // Autour du combat, la scène s'assombrit en douceur ; puis les côtés et les coins.
  float away = smoothstep(0.8, 2.6, abs(e.x));
  float wings = smoothstep(0.5, 1.06, abs(n.x - 0.5) * 2.0);
  float corner = smoothstep(0.55, 1.25, length((n - vec2(0.5, 0.52)) * vec2(1.5, 1.7)));
  float dark = uMood.x * wings + uMood.y * corner + uMood.z * uMood.w * away;
  dark = mix(dark, 1.0, uView.z);
  vec3 glow = vec3(1.0, 0.84, 0.52) * (pool + beam * 0.75) * uBeam.w * uMood.w * (1.0 - uView.z);
  float g = (texture(uTexture, (vPos + uGrain.xy) * uGrain.z).r - 0.5) * uGrain.w;
  float alpha = clamp(dark + max(0.0, -g), 0.0, 1.0);
  finalColor = vec4(glow + vec3(max(0.0, g)) + vec3(0.102, 0.067, 0.149) * dark, alpha);
}`;

/** Grain : bruit fin et quelques fibres couchées, neutre en moyenne. */
export function grainTile(n: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(n, n);
  let seed = 90210;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const v = new Float32Array(n * n);
  for (let i = 0; i < v.length; i++) v[i] = (rnd() + rnd() + rnd()) / 3 - 0.5;
  for (let f = 0; f < n * 1.6; f++) {
    let x = rnd() * n;
    let y = rnd() * n;
    let a = rnd() * 6.283;
    const tone = rnd() < 0.5 ? -0.32 : 0.26;
    for (let k = 0; k < 7 + rnd() * 14; k++) {
      v[(Math.floor(y) % n) * n + (Math.floor(x) % n)]! += tone;
      x = (x + Math.cos(a) + n) % n;
      y = (y + Math.sin(a) * 0.55 + n) % n;
      a += (rnd() - 0.5) * 0.7;
    }
  }
  for (let i = 0; i < v.length; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 + v[i]! * 255));
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return cv;
}

const TILE = 256;

export class Lighting {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly grain: Texture;
  private readonly geometry: Geometry;
  private readonly shader: Shader;
  private readonly view = new Float32Array(4);
  private readonly spot = new Float32Array(4);
  private readonly beam = new Float32Array(4);
  private readonly mood = new Float32Array(4);
  private readonly grainMap = new Float32Array(4);
  private x: number | null = null;
  private vx = 0;
  private spread = 420;
  private power = 0;
  /** Noir dans la salle, 0..1 : lever et tomber de rideau. */
  house = 0;
  /** Force du projecteur, selon la clarté du sol de la carte. */
  glow = 1;

  constructor() {
    this.grain = sheet(grainTile(TILE), { wrapU: 'repeat', wrapV: 'repeat', mipmaps: false });
    this.geometry = new Geometry({
      attributes: { aPosition: { buffer: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), format: 'float32x2' } }, indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'lumiere', preferredFragmentPrecision: 'highp' }),
      resources: {
        uTexture: this.grain.source,
        uSampler: this.grain.source.style,
        light: new UniformGroup({
          uView: { value: this.view, type: 'vec4<f32>' }, uSpot: { value: this.spot, type: 'vec4<f32>' }, uBeam: { value: this.beam, type: 'vec4<f32>' },
          uMood: { value: this.mood, type: 'vec4<f32>' }, uGrain: { value: this.grainMap, type: 'vec4<f32>' },
        }),
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
  }

  /** rest : où braquer le projecteur quand personne ne se bat. */
  update(dt: number, cam: Camera, fight: Hotspot | null, rest: number, resolution: number): void {
    const target = fight?.x ?? rest;
    // Caméra partie d'un coup à l'autre bout : la lumière rentre par le bord de l'image au lieu de retraverser le terrain.
    const reach = cam.span * 0.8;
    this.x = this.x === null ? target : Math.max(cam.x - reach, Math.min(cam.x + reach, this.x));
    // Un régisseur, pas un robot : il suit avec un temps de retard et arrive en douceur.
    const n = Math.max(1, Math.ceil(dt / 0.02));
    for (let i = 0; i < n; i++) {
      this.vx += ((target - this.x) * 9 - this.vx * 6) * (dt / n);
      this.x += this.vx * (dt / n);
    }
    const ease = 1 - Math.exp(-2.2 * dt);
    this.spread += ((fight ? 260 + fight.spread : 420) - this.spread) * ease;
    this.power += ((fight ? 0.7 + 0.3 * fight.power : 0.45) - this.power) * ease;

    const { width: w, height: h, scale } = cam;
    const at = cam.toScreen(this.x, 62, 0);
    const rx = Math.max(this.spread * scale, 190 * cam.base);
    put(this.view, w, h, this.house, 0);
    put(this.spot, at.x, at.y, rx, Math.max(96 * scale, rx * 0.17));
    // La lampe est accrochée au-dessus du public, un peu décalée vers le centre de la salle.
    put(this.beam, w / 2 + (at.x - w / 2) * 0.55, -h * 0.55, 0.52, 0.13 * this.glow);
    put(this.mood, 0.17, 0.1, 0.13, this.power);
    put(this.grainMap, cam.x * scale, 0, resolution / TILE, 0.075);
  }

  destroy(): void {
    this.mesh.destroy();
    this.shader.destroy();
    this.geometry.destroy(true);
    discard(this.grain);
  }
}
