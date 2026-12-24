import { Container, type Geometry, GlProgram, Mesh, MeshGeometry, Shader, Sprite, type Texture } from 'pixi.js';
import { art, assetUrl } from '../../app/assets';
import { discard, loadBitmap, sheet } from './textures';
import { drawCurtain, drawSign } from './woodwork';

/**
 * Le rideau de scène. L'image montre un théâtre fermé ; on la sépare en deux : le cadre (arche, lambrequin, drapés, plancher),
 * percé d'une ouverture, et les deux pans du rideau, qui coulissent derrière lui en se plissant. Une fois ouvert, la caméra
 * traverse le cadre pour entrer dans la scène.
 */

/** Dimensions de référence des relevés ci-dessous, en pixels de l'image. */
const W = 2560;
const H = 1440;

/** Contour de l'ouverture, relevé sur stage_curtain : sous le lambrequin et ses glands, entre les deux drapés, au ras du plancher. */
const OPENING: readonly number[] = [
  // Gland, puis premier feston
  493, 376, 486, 330, 483, 302, 481, 290, 472, 278, 471, 254, 484, 257, 520, 284, 560, 311, 600, 327, 650, 342, 700, 351, 740, 350, 800, 338, 850, 316, 900, 286,
  // Deuxième gland, grand feston central
  936, 255, 938, 274, 932, 290, 933, 303, 921, 371, 947, 375, 974, 371, 964, 303, 965, 290, 957, 274, 957, 254, 1000, 278, 1050, 307, 1100, 333, 1150, 353, 1200, 366, 1250,
  372, 1290, 372, 1340, 367, 1400, 352, 1450, 340, 1500, 321, 1550, 289, 1592, 254,
  // Troisième gland, feston de droite
  1617, 250, 1617, 272, 1610, 284, 1609, 303, 1600, 368, 1625, 373, 1651, 370, 1642, 303, 1642, 284, 1633, 272, 1632, 250, 1680, 291, 1700, 304, 1750, 327, 1800, 345, 1850,
  352, 1900, 350, 1950, 339, 2000, 323, 2050, 291, 2086, 257,
  // Dernier gland, puis le drapé de droite, son nœud et ses franges
  2094, 255, 2092, 278, 2085, 290, 2085, 312, 2073, 375, 2100, 380, 2113, 385, 2115, 400, 2127, 450, 2143, 500, 2156, 550, 2173, 600, 2193, 650, 2215, 700, 2245, 750, 2280,
  800, 2310, 838, 2310, 866, 2320, 876, 2301, 932, 2298, 962, 2275, 1030, 2281, 1039, 2269, 1095, 2261, 1106, 2243, 1190, 2289, 1200, 2289, 1207, 2309, 1218, 2307, 1262,
  2320, 1271, 2372, 1300,
  // Plancher, puis le drapé de gauche en remontant
  2372, 1304, 206, 1304, 236, 1283, 253, 1266, 248, 1241, 269, 1213, 269, 1204, 313, 1191, 302, 1108, 296, 1098, 285, 1030, 270, 950, 256, 890, 248, 873, 250, 868, 250, 844,
  244, 838, 270, 800, 300, 760, 342, 700, 366, 650, 385, 600, 402, 560, 418, 500, 433, 450, 446, 405, 452, 381,
];

/** Bord du pan de gauche : le grand pli central recouvre le pan de droite. [y, x] */
const SEAM: readonly (readonly [number, number])[] = [
  [384, 1304], [500, 1310], [600, 1314], [700, 1320], [850, 1333], [1000, 1340], [1080, 1343], [1192, 1347], [1300, 1361],
];
/** Pli du dessus, caché par le lambrequin : la rangée 384 y est étirée vers le haut. */
const TOP = 150;
const BOTTOM = 1303;
const LEFT = 96;
const RIGHT = 2466;
const COLS = 40;
/** Ce qui reste visible d'un pan ramassé sur le côté. */
const BUNCH = 0.135;

const OPEN_TIME = 2.5;
const CLOSE_TIME = 2.2;
/** L'écriteau « FIN » descend quand les pans se touchent, puis on le laisse lire. */
const SIGN_FROM = CLOSE_TIME * 0.8;
const SIGN_TIME = 1.5;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
const easeIn = (v: number): number => clamp01(v) ** 3;

/** Un programme à soi : celui de PixiJS, partagé, resterait accroché à la texture une fois le rideau parti. */
const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUv;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUv = aUV;
}`;
const FRAGMENT = `
in vec2 vUv;
out vec4 finalColor;
uniform sampler2D uTexture;
void main() {
  finalColor = texture(uTexture, vUv);
}`;

class Half {
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly pos: Float32Array;
  private readonly geometry: MeshGeometry;
  private readonly shader: Shader;

  constructor(texture: Texture, private readonly side: -1 | 1) {
    const rows = SEAM.length + 1;
    const n = (COLS + 1) * rows;
    const uvs = new Float32Array(n * 2);
    this.pos = new Float32Array(n * 2);
    const index = new Uint32Array(COLS * (rows - 1) * 6);
    let p = 0;
    for (let r = 0; r < rows; r++) {
      const [y, seam] = SEAM[Math.max(0, r - 1)]!;
      for (let c = 0; c <= COLS; c++) {
        // Colonne 0 : contre le montant ; dernière colonne : au bord du pan.
        const m = c / COLS;
        const from = side < 0 ? LEFT + 140 : RIGHT - 140;
        const to = side < 0 ? seam : seam + 3;
        uvs[p++] = (from + (to - from) * m) / W;
        uvs[p++] = y / H;
      }
    }
    p = 0;
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < COLS; c++) {
      const a = r * (COLS + 1) + c;
      index.set([a, a + 1, a + COLS + 2, a, a + COLS + 2, a + COLS + 1], p);
      p += 6;
    }
    this.geometry = new MeshGeometry({ positions: this.pos, uvs, indices: index });
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'rideau' }), resources: { uTexture: texture.source, uSampler: texture.source.style },
    });
    this.mesh = new Mesh<Geometry, Shader>({ geometry: this.geometry, shader: this.shader });
  }

  /** gather(retard) : 0 = fermé, 1 = ramassé. Le bas du tissu suit le haut avec un temps de retard. */
  place(gather: (lag: number) => number, flutter: number, time: number): void {
    const wall = this.side < 0 ? LEFT : RIGHT;
    let p = 0;
    for (let r = 0; r <= SEAM.length; r++) {
      const [y, seam] = SEAM[Math.max(0, r - 1)]!;
      const down = r === 0 ? 0 : (y - TOP) / (BOTTOM - TOP);
      const g = gather(down * 0.16);
      const full = Math.abs(seam - wall);
      const width = full * (1 - (1 - BUNCH) * g);
      const py = r === 0 ? TOP : y;
      for (let c = 0; c <= COLS; c++) {
        const m = c / COLS;
        // Tiré par le bord : les plis se tassent d'abord de ce côté.
        const pull = m + 0.22 * g * m * (1 - m);
        const wave = Math.sin(m * 34 + time * 3) * (5 * g + 5 * flutter) * (0.3 + 0.7 * down) + Math.sin(m * 9 - time * 7) * 16 * flutter * down;
        this.pos[p++] = wall - this.side * (pull * width + wave * m);
        this.pos[p++] = py - (r === SEAM.length ? Math.abs(Math.sin(m * 17 + time * 5)) * 7 * flutter : 0);
      }
    }
    this.geometry.getBuffer('aPosition').update();
  }

  destroy(): void {
    this.mesh.destroy();
    this.shader.destroy();
    this.geometry.destroy(true);
  }
}

type Phase = 'gone' | 'shut' | 'opening' | 'closing';

export class Curtain {
  readonly root = new Container({ label: 'rideau', visible: false });
  private readonly stage = new Container();
  private halves: Half[] = [];
  private frame: Sprite | null = null;
  private shade: Sprite | null = null;
  private sign: Sprite | null = null;
  private textures: Texture[] = [];
  private phase: Phase = 'gone';
  /** Secondes écoulées dans le mouvement en cours. */
  private at = 0;
  private time = 0;
  private done: (() => void) | null = null;
  private building: Promise<void> | null = null;
  /** Obscurité de la salle, 0 = pleine lumière, 1 = noir. Lue par l'éclairage de la scène. */
  dark = 0;
  /** Recul de la caméra pendant qu'elle traverse le cadre, 0..1. */
  back = 0;
  still = false;
  /** Avancée de la caméra à travers le cadre, 0..1. */
  private through = 0;

  constructor() {
    this.root.addChild(this.stage);
  }

  /** Part du cadre encore visible autour de la scène, 0..1. */
  get framed(): number {
    return this.phase === 'gone' ? 0 : 1 - smooth(this.through * 1.6);
  }
  /** Vrai quand le rideau cache toute la scène : inutile de la dessiner. */
  get covers(): boolean {
    return this.phase === 'shut' && this.halves.length > 0;
  }

  /** Lever de rideau. Part toujours du rideau fermé, qu'il ait été montré avant ou non. */
  async open(): Promise<void> {
    if (this.phase === 'opening') return;
    if (!this.halves.length) await this.prepare();
    if (this.halves.length) await this.play('opening');
  }

  /** Tomber de rideau ; `word` s'affiche sur un écriteau une fois les pans fermés. */
  async close(word = ''): Promise<void> {
    if (this.phase === 'shut' || this.phase === 'closing') return;
    await this.prepare();
    if (word) await this.paint(word);
    if (this.halves.length) await this.play('closing');
  }

  /** Rideau fermé d'un coup, sans animation. */
  shut(): void {
    this.settle();
    this.phase = 'shut';
    this.pose();
  }

  /** Fait disparaître le rideau sans le lever. */
  dismiss(): void {
    this.phase = 'gone';
    this.root.visible = false;
    this.dark = this.back = 0;
    this.release();
    this.settle();
  }

  private play(phase: 'opening' | 'closing'): Promise<void> {
    this.settle();
    this.phase = phase;
    this.at = 0;
    this.pose();
    return new Promise((resolve) => {
      this.done = resolve;
    });
  }

  /** Tient la promesse du mouvement en cours, fini ou interrompu. */
  private settle(): void {
    this.done?.();
    this.done = null;
  }

  /** Découpe les images. Elles sont rendues à la mémoire une fois le rideau parti. */
  prepare(): Promise<void> {
    this.building ??= (async () => {
      const entry = art('stage_curtain');
      const image = (entry && (await loadBitmap(assetUrl(entry.file)))) || drawCurtain(W / 2, H / 2);
      if (this.root.destroyed) return;
      const cv = document.createElement('canvas');
      cv.width = image.width;
      cv.height = image.height;
      const g = cv.getContext('2d')!;
      g.drawImage(image, 0, 0);
      g.scale(image.width / W, image.height / H);
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      for (let i = 0; i < OPENING.length; i += 2) g.lineTo(OPENING[i]!, OPENING[i + 1]!);
      g.closePath();
      g.fill();
      const cloth = sheet(image);
      const wood = sheet(cv, { mipmaps: false });
      this.textures.push(cloth, wood);
      this.halves = [new Half(cloth, 1), new Half(cloth, -1)];
      this.shade = new Sprite(wood);
      this.shade.tint = 0x000000;
      this.shade.alpha = 0.34;
      this.shade.position.set(14, 18);
      this.frame = new Sprite(wood);
      for (const s of [this.shade, this.frame]) s.scale.set(W / image.width);
      this.stage.addChild(this.halves[0]!.mesh, this.halves[1]!.mesh, this.shade, this.frame);
    })();
    return this.building;
  }

  private async paint(word: string): Promise<void> {
    await document.fonts?.load('400 100px "Protest Strike"').catch(() => []);
    if (!this.shade) return;
    const texture = sheet(drawSign(word));
    this.textures.push(texture);
    this.sign = new Sprite({ texture, visible: false });
    // Accroché par le haut de ses ficelles : il tourne autour de ce point.
    this.sign.anchor.set(0.5, 0);
    this.stage.addChildAt(this.sign, this.stage.getChildIndex(this.shade));
  }

  private release(): void {
    for (const h of this.halves) h.destroy();
    this.frame?.destroy();
    this.shade?.destroy();
    this.sign?.destroy();
    for (const t of this.textures) discard(t);
    this.halves = [];
    this.textures = [];
    this.frame = this.shade = this.sign = null;
    this.building = null;
  }

  update(dt: number, w: number, h: number): void {
    if (this.phase === 'gone') return;
    this.time += dt;
    this.at += dt * (this.still ? 2.2 : 1);
    if (this.phase === 'opening' && this.at >= OPEN_TIME) return this.dismiss();
    if (this.phase === 'closing' && this.at >= (this.sign ? SIGN_FROM + SIGN_TIME : CLOSE_TIME)) {
      this.phase = 'shut';
      this.settle();
    }
    this.pose();
    // Le cadre couvre tout l'écran. Le point de fuite, au milieu de l'ouverture, ne bouge pas pendant la traversée.
    const fit = Math.max(w / W, h / H);
    const s = fit * (1 + 1.7 * this.through);
    const eye = H * 0.56;
    this.stage.scale.set(s);
    this.stage.position.set(w / 2 - (W / 2) * s, h / 2 + (eye - H / 2) * fit - eye * s);
  }

  private pose(): void {
    this.root.visible = this.phase !== 'gone';
    if (!this.halves.length) return;
    const { phase, still } = this;
    let gather: (lag: number) => number = () => 0;
    let flutter = 0.12;
    if (phase === 'opening') {
      const t = this.at / OPEN_TIME;
      // Un petit élan vers le centre, puis les pans filent sur les côtés pendant que la caméra avance.
      gather = (lag) => smooth((t - 0.05 - lag * 0.5) / 0.55) - 0.02 * Math.sin(clamp01(t / 0.08) * Math.PI);
      flutter = 0.12 + 0.88 * Math.sin(clamp01(t / 0.75) * Math.PI);
      this.through = still ? 0 : easeIn((t - 0.42) / 0.58);
      this.dark = 0.62 * (1 - smooth((t - 0.3) / 0.16)) * (t > 0.24 && t < 0.28 ? 0.35 : 1);
      this.back = 1 - smooth((t - 0.25) / 0.75);
    } else if (phase === 'closing') {
      const t = this.at / CLOSE_TIME;
      // Les pans se referment vite, se cognent au milieu et rebondissent un peu.
      const shut = (v: number): number => {
        const k = clamp01(v);
        return k < 0.72 ? 1 - (k / 0.72) ** 2 : 0.05 * Math.sin(((k - 0.72) / 0.28) * Math.PI) * (1 - (k - 0.72) / 0.28);
      };
      gather = (lag) => shut((t - 0.3 - lag * 0.4) / 0.62);
      flutter = 0.12 + 0.88 * Math.sin(clamp01((t - 0.25) / 0.75) * Math.PI);
      this.through = still ? 0 : (1 - clamp01(t / 0.42)) ** 3;
      this.dark = 0.5 * smooth((t - 0.45) / 0.4);
      this.back = smooth(t / 0.5) * 0.6;
      this.lower(this.at - SIGN_FROM);
    } else {
      this.through = 0;
      this.dark = 0.62;
      this.back = 1;
    }
    for (const h of this.halves) h.place(gather, still ? flutter * 0.3 : flutter, this.time);
  }

  /** L'écriteau tombe du cintre, rebondit au bout de ses ficelles et se balance. */
  private lower(t: number): void {
    const { sign } = this;
    if (!sign) return;
    sign.visible = t > 0;
    if (t <= 0) return;
    const k = clamp01(t / 0.32);
    const bounce = t < 0.32 ? -(1 - k * k) * 1.05 : -0.09 * Math.exp(-5.5 * (t - 0.32)) * Math.abs(Math.sin((t - 0.32) * 13));
    sign.position.set(W / 2, 130 + bounce * sign.height);
    sign.rotation = this.still ? 0 : 0.045 * Math.exp(-1.6 * t) * Math.sin(t * 7.5);
  }

  destroy(): void {
    this.dismiss();
    this.root.destroy({ children: true });
  }
}
