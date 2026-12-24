import { Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import { LANE_DEPTH } from '../../sim/constants';
import { DEPTH_SCALE, groundY } from '../contracts';
import { put } from './flat';
import { rgb } from './quads';

/**
 * Visée d'un pouvoir : une cible de papier posée au sol, et autour la zone exacte qui sera touchée, bordée de pointillés
 * « à découper ». Dessinée par calcul, donc nette à tous les zooms.
 */
const VERTEX = `
in vec2 aPosition;
out vec2 vPos;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uShape;
void main() {
  vPos = (aPosition * 2.0 - 1.0) * uShape.zw;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(vPos, 1.0)).xy, 0.0, 1.0);
}`;
const FRAGMENT = `
in vec2 vPos;
out vec4 finalColor;
uniform vec4 uShape;
uniform vec4 uDye;
uniform vec4 uPen;
const vec3 PAPER = vec3(0.984, 0.98, 0.957);
const vec3 INK = vec3(0.102, 0.067, 0.149);
// Cercle coupé aux ciseaux : un polygone à n côtés, vu en perspective.
float cut(vec2 p, float n, float turn) {
  float arc = 6.2831853 / n;
  float a = atan(p.y, p.x) + turn;
  return length(p) * cos(mod(a, arc) - arc * 0.5) / cos(arc * 0.5);
}
vec4 over(vec4 under, vec3 c, float a) {
  return vec4(c * a, a) + under * (1.0 - a);
}
void main() {
  float r = uShape.x;
  float half_ = uShape.y;
  float px = uPen.x;
  // Zone réellement touchée : un disque dans le plan du couloir, coupé par ses bords.
  vec2 q = vec2(vPos.x, vPos.y / ${DEPTH_SCALE.toFixed(4)});
  float edge = max(length(q) - r, abs(q.y) - half_);
  float inside = 1.0 - smoothstep(-px, px, edge);
  float stripes = smoothstep(0.42, 0.5, abs(fract((vPos.x + vPos.y * 1.3 - uPen.y * 14.0) / 26.0) - 0.5) * 2.0);
  vec4 c = over(vec4(0.0), uDye.rgb, inside * mix(0.16, 0.34, stripes));
  // Pointillés le long du contour, en gardant la même longueur sur les côtés et sur les bords.
  float along = abs(q.y) > half_ - 3.0 * px && abs(q.x) < sqrt(max(0.0, r * r - half_ * half_)) ? vPos.x : vPos.y;
  float dash = smoothstep(0.30, 0.36, abs(fract(along / 22.0 + 0.5) - 0.5) * 2.0);
  float w = max(2.2, 1.6 * px);
  c = over(c, INK, (1.0 - smoothstep(w * 0.9, w * 0.9 + px, abs(edge + w * 1.2 + 1.5))) * dash * 0.35);
  c = over(c, PAPER, (1.0 - smoothstep(w * 0.5, w * 0.5 + px, abs(edge + w))) * dash);
  // Cible de papier, écrasée par la perspective, avec son ombre courte.
  float R = min(uPen.z, r * 0.62);
  vec2 t = vec2(vPos.x, vPos.y / 0.36) / R;
  float f = px / R;
  float drop = cut(t - vec2(5.0, 14.0) / R, 22.0, 0.1);
  c = over(c, INK, (1.0 - smoothstep(1.0 - f, 1.0 + f, drop)) * 0.38);
  float d = cut(t, 22.0, 0.1);
  c = over(c, PAPER, 1.0 - smoothstep(1.0 - f, 1.0 + f, d));
  c = over(c, uDye.rgb, (1.0 - smoothstep(0.9 - f, 0.9 + f, d)));
  c = over(c, PAPER, (1.0 - smoothstep(0.62 - f, 0.62 + f, cut(t, 16.0, 0.4))));
  c = over(c, uDye.rgb, (1.0 - smoothstep(0.34 - f, 0.34 + f, cut(t, 11.0, 0.2))));
  finalColor = c * uDye.a;
}`;

export class Target {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly geometry: Geometry;
  private readonly shader: Shader;
  private readonly shape = new Float32Array(4);
  private readonly color = new Float32Array(4);
  private readonly pen = new Float32Array(4);
  private aim: { x: number; radius: number } | null = null;
  private show = 0;
  private time = 0;

  constructor() {
    this.geometry = new Geometry({
      attributes: { aPosition: { buffer: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), format: 'float32x2' } }, indexBuffer: new Uint16Array([0, 1, 2, 0, 2, 3]),
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'cible', preferredFragmentPrecision: 'highp' }),
      resources: {
        target: new UniformGroup({
          uShape: { value: this.shape, type: 'vec4<f32>' }, uDye: { value: this.color, type: 'vec4<f32>' }, uPen: { value: this.pen, type: 'vec4<f32>' },
        }),
      },
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: this.shader });
    this.mesh.visible = false;
  }

  /** Zone visée, null hors visée. */
  get zone(): { x: number; radius: number } | null {
    return this.aim;
  }

  set(aim: { x: number; radius: number; color: string } | null): void {
    this.aim = aim && { x: aim.x, radius: Math.max(20, aim.radius) };
    if (!aim) return;
    const c = rgb(aim.color);
    this.color[0] = (c >> 16) / 255;
    this.color[1] = ((c >> 8) & 255) / 255;
    this.color[2] = (c & 255) / 255;
    this.mesh.position.set(aim.x, groundY(LANE_DEPTH / 2));
    this.shape[0] = this.aim!.radius;
  }

  /** px : px-monde par pixel physique, pour des bords lisses. */
  update(dt: number, px: number, still: boolean): void {
    this.show = Math.max(0, Math.min(1, this.show + (this.aim ? dt / 0.14 : -dt / 0.1)));
    this.mesh.visible = this.show > 0;
    if (!this.mesh.visible) return;
    if (!still) this.time += dt;
    const r = this.shape[0]!;
    const half = LANE_DEPTH / 2;
    this.shape[1] = half;
    this.shape[2] = r + 12;
    this.shape[3] = half * DEPTH_SCALE + 26;
    this.color[3] = this.show;
    // La cible arrive un peu grande et se pose.
    put(this.pen, px, this.time, 118 * (1.35 - 0.35 * this.show), 0);
  }

  destroy(): void {
    this.mesh.destroy();
    this.shader.destroy();
    this.geometry.destroy(true);
  }
}
