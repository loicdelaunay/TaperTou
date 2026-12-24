import { Container, ImageSource, Sprite, Texture } from 'pixi.js';
import { Spring } from './motion';
import { canvas, chance, cut, flutes, grain, INK, pin, plank, snip, type Pt } from './paper';
import { rgbOf } from './plate';
import { imageSource } from '../source';

const K = 2;
const H = 40;
const STICK = 40;
const MAX = 200;

/** Le nom du joueur sur une plaque de carton à sa couleur, plantée devant sa base. Jamais écrit à l'envers. */
export class Sign {
  readonly node = new Container({ label: 'plaque' });
  private readonly source: ImageSource;
  private readonly texture: Texture;
  private readonly swing = new Spring(140, 5, 0.6);
  private fallen = 0;
  private readonly lean: number;

  constructor(name: string, color: string, dir: 1 | -1, seed: number) {
    this.lean = (chance(seed, 3) - 0.5) * 0.09;
    const font = (px: number): string => `400 ${px}px "Protest Strike", "Barlow Semi Condensed", sans-serif`;
    const probe = canvas(4, 4).g;
    let px = 25;
    probe.font = font(px);
    const text = name.trim() || '?';
    const width = probe.measureText(text).width;
    if (width > MAX) px *= MAX / width;
    const w = Math.max(74, Math.min(MAX, width) + 34);
    const { canvas: c, g } = canvas((w + 16) * K, (H + STICK + 14) * K);
    g.scale(K, K);
    g.translate(8, 6);
    plank(g, w / 2 - 5, H - 4, 10, STICK + 2, seed, '#a87443', { margin: 1.4, drop: 2 });
    const edge: Pt[] = [[0, 2], [w, 0], [w - 1, H - 1], [2, H]];
    cut(g, snip(edge, seed, 0.9), '#c79b62', { margin: 2, drop: 4 });
    flutes(g, 5, H - 6, w - 10, 5);
    const face = snip([[4, 5], [w - 5, 4], [w - 6, H - 7], [5, H - 7]], seed + 1, 0.7);
    cut(g, face, color, { drop: 1.5 });
    const [r, gr, b] = rgbOf(color);
    const pale = r * 0.3 + gr * 0.59 + b * 0.11 > 0.42;
    g.font = font(px);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    if (!pale) {
      g.strokeStyle = 'rgba(26, 17, 38, 0.55)';
      g.lineWidth = 4;
      g.strokeText(text, w / 2, H / 2);
    }
    g.fillStyle = pale ? INK : '#fffaf0';
    g.fillText(text, w / 2, H / 2);
    pin(g, 10, 10, 2.4);
    pin(g, w - 11, 9, 2.4);
    grain(g, c.width, c.height);
    this.source = imageSource({ resource: c, resolution: K, alphaMode: 'premultiply-alpha-on-upload', autoGenerateMipmaps: true, scaleMode: 'linear' });
    this.texture = new Texture({ source: this.source });
    const s = new Sprite(this.texture);
    s.anchor.set(0.5, 1);
    // Le repère du camp droit est retourné : on retourne la plaque à son tour pour que le nom se lise.
    s.scale.x = dir;
    this.node.addChild(s);
  }

  shake(force: number): void {
    this.swing.kick(-(0.5 + 2.4 * force));
  }

  fall(): void {
    this.fallen = Math.max(this.fallen, 0.001);
  }
  stand(): void {
    this.fallen = 0;
  }

  animate(dt: number): void {
    if (this.fallen > 0 && this.fallen < 1) this.fallen = Math.min(1, this.fallen + dt * 2.6);
    const f = this.fallen * this.fallen;
    this.node.rotation = this.lean + this.swing.step(dt) * (1 - f) - f * 1.32;
    this.node.alpha = 1 - 0.25 * f;
  }

  destroy(): void {
    this.node.destroy({ children: true });
    this.texture.destroy();
    this.source.destroy();
  }
}
