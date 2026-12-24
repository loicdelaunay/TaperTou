import { Container, ImageSource, Sprite, Texture } from 'pixi.js';
import type { BaseState } from '../../sim/types';
import { rand, type Bits } from './bits';
import { clamp01, phase, pop, toward } from './motion';
import { canvas, chance, cut, poly, slab, snip, type Pt } from './paper';
import type { Stock } from './stock';
import { imageSource } from '../source';

/** Demi-largeur au sol, en px-monde. */
export const HALF = 345;

/**
 * Bouclier à montrer, 0..1. Le champ de force d'une mission est un dôme toujours plein : rien ne l'entame, il cède d'un
 * coup quand l'histoire le veut.
 */
export const domeLevel = (b: Pick<BaseState, 'shield' | 'maxShield' | 'portal'>): number => (b.portal?.field ? 1 : b.maxShield > 0 ? b.shield / b.maxShield : 0);
const HIGH = 655;
const K = 1;
/** Champ de force : toujours de ce bleu, qu'on ne confond ni avec un bouclier de base ni avec un décor. */
const FIELD_TINT = 0x86e4ff;

/** Un dôme de cellophane agrafé au sol, à facettes. Blanc : il est teinté à l'affichage. */
function paint(): ImageSource {
  const { canvas: c, g } = canvas((HALF * 2 + 20) * K, (HIGH + 24) * K);
  g.scale(K, K);
  g.translate(HALF + 10, HIGH + 8);
  const at = (u: number, v: number): Pt => [Math.sin((u * Math.PI) / 2) * HALF * Math.cos((v * Math.PI) / 2) ** 0.72, -Math.sin((v * Math.PI) / 2) * HIGH];
  const cols = 8;
  const rows = 6;
  for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
    const u0 = -1 + (i * 2) / cols;
    const u1 = -1 + ((i + 1) * 2) / cols;
    const [a, b, d, e] = [at(u0, r / rows), at(u1, r / rows), at(u1, (r + 1) / rows), at(u0, (r + 1) / rows)];
    for (const [k, t] of [[a!, b!, d!], [a!, d!, e!]].entries()) {
      g.fillStyle = `rgba(255, 255, 255, ${(0.08 + 0.36 * chance(6 + k, r * cols + i) ** 2).toFixed(3)})`;
      g.fill(poly(t));
    }
  }
  g.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  g.lineWidth = 2.2;
  for (let i = 1; i < cols; i++) {
    g.beginPath();
    for (let r = 0; r <= 24; r++) g.lineTo(...at(-1 + (i * 2) / cols, r / 24));
    g.stroke();
  }
  for (let r = 1; r < rows; r++) {
    g.beginPath();
    for (let i = 0; i <= 16; i++) g.lineTo(...at(-1 + i / 8, r / rows));
    g.stroke();
  }
  const rim = Array.from({ length: 49 }, (_, i): Pt => (i <= 24 ? at(-1, i / 24) : at(1, (48 - i) / 24)));
  g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.beginPath();
  rim.forEach((p) => g.lineTo(...p));
  g.stroke();
  // Reflets.
  g.fillStyle = 'rgba(255, 255, 255, 0.6)';
  for (const [u0, u1, v0, v1] of [[-0.74, -0.6, 0.3, 0.72], [-0.54, -0.49, 0.36, 0.66]] as const) g.fill(poly([at(u0, v0), at(u1, v0 + 0.02), at(u1 + 0.04, v1), at(u0 + 0.06, v1 + 0.02)]));
  // Ourlet de papier, agrafé.
  cut(g, snip([[-HALF, -12], [HALF, -12], [HALF, 4], [-HALF, 4]], 5, 1.4, 30), 'rgba(255, 255, 255, 0.92)');
  for (let i = 0; i < 9; i++) {
    g.fillStyle = 'rgba(26, 17, 38, 0.5)';
    g.fill(slab(-HALF + 40 + i * 78, -6, 16, 2.6, i, 0.2));
  }
  return imageSource({ resource: c, resolution: K, alphaMode: 'premultiply-alpha-on-upload', autoGenerateMipmaps: true, scaleMode: 'linear' });
}

/** Bouclier de base : se gonfle, luit quand il encaisse, éclate quand il cède. */
export class Dome {
  readonly node = new Container({ label: 'dôme' });
  private source: ImageSource | null = null;
  private texture: Texture | null = null;
  private shell: Sprite | null = null;
  private readonly spark: Sprite;
  private flash = 0;
  private shown = 0;
  private time = 0;
  private level = 0;
  private field = false;

  constructor(private readonly stock: Stock, private readonly bits: Bits, private readonly tint: number) {
    this.node.x = -30;
    this.node.visible = false;
    this.spark = new Sprite(stock.prop('halo'));
    this.spark.blendMode = 'add';
    this.spark.tint = tint;
  }

  /** ratio : bouclier restant, 0..1. struck : dégâts absorbés à ce tick, en part du bouclier. field : champ de force d'une mission. */
  sync(ratio: number, struck: number, instant: boolean, field = false): void {
    if (ratio > 0 && !this.shell) {
      this.source = paint();
      this.texture = new Texture({ source: this.source });
      this.shell = new Sprite(this.texture);
      this.shell.anchor.set(0.5, (HIGH + 8) / (HIGH + 24));
      this.shell.tint = this.tint;
      this.node.addChild(this.shell, this.spark);
    }
    // Tombé, il garde sa couleur le temps de voler en éclats.
    if (ratio > 0 && this.shell && field !== this.field) {
      this.field = field;
      this.shell.tint = this.spark.tint = this.glass;
    }
    if (struck > 0 && this.shell) {
      this.flash = Math.min(1, this.flash + 0.35 + struck * 5);
      this.spark.position.set(HALF - 26, -rand(60, 240));
      if (ratio <= 0 && this.level > 0) this.shatter();
    }
    this.level = ratio;
    if (instant) this.shown = ratio > 0 ? 1 : 0;
  }

  private get glass(): number {
    return this.field ? FIELD_TINT : this.tint;
  }

  private shatter(): void {
    this.shown = 0;
    for (let i = 0; i < (this.field ? 60 : 26); i++) {
      const a = rand(-1.4, 1.4);
      this.bits.add(this.stock.confetti[i % 3]!, {
        x: -30 + Math.sin(a) * HALF, z: Math.cos(a) * HIGH * rand(0.35, 1), vx: Math.sin(a) * rand(60, 260), vz: rand(20, 260), gravity: 620, drag: 0.9, spin: rand(-6, 6),
        flip: rand(6, 14), life: rand(0.9, 1.7), size: rand(1.4, 3.2), alpha: 0.75, tint: this.glass, floor: -8,
      });
    }
  }

  animate(dt: number): void {
    const { shell } = this;
    if (!shell) return;
    this.time += dt;
    this.shown = toward(this.shown, this.level > 0 ? 1 : 0, dt * 1.8);
    this.flash = Math.max(0, this.flash - dt * 3.4);
    this.node.visible = this.shown > 0;
    const up = pop(this.shown, 1.2);
    const breath = Math.sin(this.time * 1.6) * 0.006;
    shell.scale.set(1 + this.flash * 0.018 - breath, up * (1 + this.flash * 0.012 + breath));
    shell.alpha = clamp01(this.shown * 2) * Math.min(1, (this.field ? 0.92 : 0.5 + 0.18 * this.level) + 0.4 * this.flash);
    this.spark.alpha = this.flash * 0.9;
    this.spark.scale.set(1.4 + 2.2 * phase(1 - this.flash, 0, 1));
  }

  destroy(): void {
    this.node.destroy({ children: true });
    this.texture?.destroy();
    this.source?.destroy();
  }
}
