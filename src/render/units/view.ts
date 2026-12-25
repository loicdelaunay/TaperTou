import { Container } from 'pixi.js';
import type { DamageType, Unit, UnitDef } from '../../sim/types';
import type { UnitView } from '../contracts';
import { Bits } from './bits';
import { drape, type Pin, type Sheet } from './drape';
import { type Cause, endingOf, Finale, mixRgb } from './finale';
import { ink, type Layer, Paper, RUST } from './paper';
import { INK, type Props } from './props';
import { Puppeteer } from './puppeteer';
import { clamp, dice, mix } from './random';
import type { Costume } from './wardrobe';

/** Ce que l'atelier met à disposition de chaque marionnette. */
export interface Workshop {
  readonly props: Props;
  readonly quality: 'low' | 'medium' | 'high';
  /** Mouvements réduits demandés par le système. */
  readonly gentle: boolean;
  readonly crowded: boolean;
  /** Feuilles de travail partagées : fine de près, grossière de loin. */
  sheet(wide: boolean, near: boolean): Sheet;
  /** Une feuille à soi, plus fine : pour les fins de figure, qui la déchirent ou la brûlent. */
  freshSheet(wide: boolean): Sheet;
  /** Le plancher tremble autour d'un point : les voisins sautent. */
  quake(from: PuppetView, power: number): void;
  /** Une troupe se relève : on débarrasse le corps qui était là. */
  rise(from: PuppetView): void;
  forget(v: PuppetView): void;
}

const WHITE = 0xffffff;
const SHADE = ink(INK, 0.2);
/**
 * Liseré : la figure est contrecollée sur une feuille à la couleur du joueur, qui dépasse un peu de la marge claire. Dans la
 * mêlée, on voit qui est à qui. Épaisseur en pixels à l'écran, et sens où la feuille est décalée pour dépasser partout.
 */
const RIM = 1.8;
const AROUND = [[0, -1], [0.92, 0.5], [-0.92, 0.5]] as const;
/** En dessous de cette taille à l'écran (px), une feuille grossière suffit. */
const FAR = 58;
const WORN: NonNullable<UnitView['wears']> = new Set(['shield', 'invuln', 'stun', 'slow'] as const);
const pin: Pin = { x: 0, y: 0, rot: 0, light: 1 };
/** Disposition des étoiles de vétéran, en demi-écarts, selon leur nombre. */
const STARS: readonly (readonly (readonly [number, number])[])[] = [
  [], [[0, 0]], [[-1, 0], [1, 0]], [[-1, 0.5], [1, 0.5], [0, -0.9]], [[-1, -0.7], [1, -0.7], [-1, 0.9], [1, 0.9]],
];

export class PuppetView implements UnitView {
  readonly root = new Container({ label: 'marionnette' });
  readonly shadow: Paper;
  readonly wears = WORN;
  /** Position dans le monde, au dernier tick. */
  wx = 0;
  wy = 0;
  private readonly paper: Paper;
  private readonly back: Layer;
  private readonly body: Layer;
  private readonly over: Layer;
  private readonly under: Layer;
  private readonly puppet: Puppeteer;
  private readonly rnd: () => number;
  private readonly bits = new Bits();
  private readonly grain: number;
  private readonly rim: number;
  private readonly scale: number;
  private level = 0;
  private stars = 0;
  private shield = 0;
  private bubble = 0;
  private bubbleHit = 0;
  /** Secondes pendant lesquelles la bulle reste bien visible après un changement. */
  private bubbleSeen = 0;
  /** Part de la figure mangée par la rouille, 0..1 : elle gagne, puis s'en va, peu à peu. */
  private rust = 0;
  private time = 0;
  private drip = 0;
  private lastX = NaN;
  private finale: Finale | null = null;
  private done: (() => void) | null = null;
  private dead = false;

  constructor(private readonly def: UnitDef, private readonly cloth: number, private readonly costume: Costume, private readonly shop: Workshop, seed: number) {
    this.paper = new Paper([[24, 36], [160, 720], [48, 72]]);
    [this.back, this.body, this.over] = this.paper.layers as [Layer, Layer, Layer];
    this.shadow = new Paper([[8, 12]]);
    this.under = this.shadow.layers[0]!;
    this.root.addChild(this.paper);
    this.puppet = new Puppeteer(def, seed, shop.gentle);
    this.rnd = dice(seed * 31 + 7);
    this.grain = Math.floor(this.rnd() * 40000);
    this.rim = ink(cloth, 1);
    this.scale = 0.97 + this.rnd() * 0.06;
    costume.users++;
  }

  get height(): number {
    return this.costume.h * this.size + this.puppet.height;
  }
  /** Vétéran de rang 5 : un peu plus grand que les autres. */
  private get size(): number {
    return this.scale * (this.level >= 5 ? 1.07 : 1);
  }
  get dying(): boolean {
    return this.finale !== null;
  }
  get race(): string {
    return this.def.race;
  }

  sync(u: Unit): void {
    if (this.finale) return;
    const first = this.level === 0;
    this.wx = u.x;
    this.wy = u.y;
    this.puppet.sync(u);
    if (u.level !== this.level) {
      if (!first) {
        this.puppet.proud();
        this.stars = 0;
      }
      this.level = u.level;
    }
    const shield = u.maxHp > 0 ? u.shield / u.maxHp : 0;
    if (shield < this.shield - 0.004) this.bubbleHit = 1;
    if (Math.abs(shield - this.shield) > 0.004) this.bubbleSeen = 1.4;
    this.shield = shield;
    if (first && u.act === 'rise') this.shop.rise(this);
  }

  flinch(dir: 1 | -1, force: number, type: DamageType): void {
    this.puppet.flinch(dir, force, type);
  }
  hitstop(ms: number): void {
    this.puppet.hitstop(ms);
  }
  jolt(power: number): void {
    if (!this.finale) this.puppet.jolt(power);
  }

  die(why: Cause, done: () => void): void {
    if (this.finale) return;
    this.done = done;
    if (!this.costume.texture) return this.finish();
    const ending = endingOf(this.def, why, this.rnd);
    const { tr } = this.puppet;
    this.finale = new Finale({
      def: this.def, costume: this.costume, tr, size: this.size, cloth: this.cloth, from: { ...this.puppet.out }, props: this.shop.props,
      sheet: this.shop.freshSheet(tr.wide), rnd: this.rnd, crowded: this.shop.crowded, shadow: this.shop.quality !== 'low',
      flash: this.shop.gentle ? 0.4 : 1, ending,
    }, why);
  }

  /** Débarrasse le plancher tout de suite. */
  hurry(): void {
    this.finale?.hurry();
  }

  private finish(): void {
    const { done } = this;
    this.done = null;
    done?.();
  }

  muzzle(): { x: number; y: number } {
    const { out } = this.puppet;
    const way = this.puppet.way;
    const [mx, my] = this.costume.muzzle;
    return { x: way * (mx * this.size + out.x * 0.5), y: -(my * this.size + out.y) };
  }

  animate(dt: number, speed: number): void {
    if (this.dead) return;
    const slide = Number.isNaN(this.lastX) ? 0 : this.root.x - this.lastX;
    this.lastX = this.root.x;
    if (this.finale) return this.perish(this.finale, dt);
    const moved = this.puppet.animate(dt, speed);
    const { puppet } = this;
    if (puppet.thud > 0) {
      this.shop.quake(this, puppet.thud);
      puppet.thud = 0;
    }
    this.time += dt;
    this.stars = Math.min(1, this.stars + dt * 3.4);
    this.bubble = clamp(this.bubble + (this.shield > 0 ? dt * 5 : -dt * 9));
    this.bubbleHit = Math.max(0, this.bubbleHit - dt * 6);
    this.bubbleSeen = Math.max(0, this.bubbleSeen - dt);
    this.rust = clamp(this.rust + (puppet.mood.rust ? dt * 1.7 : -dt * 0.9));
    this.bits.update(dt, Math.abs(slide) > 120 ? 0 : slide);
    if (!this.root.visible) {
      puppet.puff = 0;
      return;
    }
    this.live(dt);
    // Figée par un impact et sans accessoire animé : l'image précédente reste bonne, sauf si la planche vient d'être rechargée.
    if (moved || this.bits.list.length > 0 || this.shield > 0 || this.body.texture !== this.costume.texture) this.draw();
  }

  /** Ce qui s'échappe de la figure : poussière des pas, flocons quand elle est ralentie. */
  private live(dt: number): void {
    const { puppet, bits, rnd } = this;
    const { tr, mood } = puppet;
    const h = this.costume.h * this.size;
    if (puppet.puff > 0) {
      const n = tr.heft > 0.6 ? 4 : puppet.puff > 0.45 ? 2 : 1;
      if (this.shop.quality !== 'low' || n > 2) {
        for (let i = 0; i < n; i++) {
          const a = n === 1 ? -0.7 * puppet.way : (i / (n - 1) - 0.5) * 2;
          bits.add(rnd() < 0.5 ? 'puffA' : 'puffB', {
            x: a * h * 0.3, y: 4 + rnd() * 5, vx: a * (40 + 70 * tr.heft), vy: 22 + rnd() * 26, vr: (rnd() - 0.5) * 2, size: (0.36 + 0.4 * puppet.puff) * mix(1, 2, tr.heft),
            grow: 0.7, life: 0.34 + rnd() * 0.24, gravity: 30, drag: 3, bounce: -1, floor: rnd() * 9,
          });
        }
      }
      puppet.puff = 0;
    }
    this.drip += dt * (mood.slow > 0.2 ? 1.8 : mood.rust ? 3 : 0);
    if (this.drip < 1) return;
    this.drip = 0;
    if (mood.slow <= 0.2) {
      // Des écailles de rouille tombent des jointures.
      bits.add('scrap', {
        x: (rnd() - 0.5) * h * 0.6, y: h * (0.3 + rnd() * 0.5), vx: (rnd() - 0.5) * 40, vr: (rnd() - 0.5) * 9, size: 0.45 + rnd() * 0.4, life: 0.8, gravity: 420,
        flutter: 7 + rnd() * 6, bounce: 0.2, rgb: rnd() < 0.5 ? 0xd06a2c : 0x8f4a22,
      });
      return;
    }
    bits.add('snow', { x: (rnd() - 0.5) * h * 0.7, y: h * (0.45 + rnd() * 0.6), vy: -26, vr: 2, size: 0.55, life: 0.9, gravity: 0, sway: 26, bounce: -1 });
  }

  /* ───────────────────────── Dessin ───────────────────────── */

  /** Taille à l'écran d'un px-monde, telle qu'à l'image précédente. */
  private get zoom(): number {
    const g = this.root.parentRenderGroup;
    return g ? Math.abs(g.worldTransform.a * this.root.relativeGroupTransform.a) : 1;
  }

  private draw(): void {
    const { costume, puppet, body, back, over, under, shop, bits } = this;
    const { texture } = costume;
    if (!texture) return;
    const { out, tr, mood } = puppet;
    const { props } = shop;
    const f = costume.figures[out.frame] ?? costume.figures[0]!;
    const size = this.size;
    const h = costume.h * size;
    const near = shop.quality !== 'low' && h * this.zoom > FAR;
    const sheet = shop.sheet(tr.wide, near);
    drape(sheet, out, f, size);

    const flash = puppet.flash * (shop.gentle ? 0.4 : 1);
    let rgb = WHITE;
    if (mood.slow > 0) rgb = mixRgb(rgb, 0xa4caff, clamp(0.3 + mood.slow * 0.6));
    if (mood.poison) rgb = mixRgb(rgb, 0xb8e896, 0.46);
    if (mood.burn) rgb = mixRgb(rgb, 0xffb277, 0.4 + 0.14 * Math.sin(this.time * 23));
    const alpha = mood.evade ? 0.78 : 1;
    body.begin(texture);
    if (near) body.backing(sheet, f.uv, SHADE, 5, 4);
    // Une figure transparente laisserait voir la feuille de couleur derrière elle.
    if (alpha === 1) {
      const wide = clamp(RIM / this.zoom, 1.3, 2.6);
      for (const [dx, dy] of AROUND) body.backing(sheet, f.uv, this.rim, dx * wide, dy * wide);
    }
    const rusty = this.rust > 0 && !mood.burn;
    if (rusty) {
      // De loin, des plaques ne se verraient pas : la figure entière roussit.
      if (near) this.corrode(sheet, out.frame);
      else rgb = mixRgb(rgb, 0xd98a52, 0.6 * this.rust);
    }
    if (mood.burn && near) this.smoulder(sheet, out.frame);
    body.shape(sheet, f.uv, ink(rgb, alpha), flash, 0, 0, this.grain, rusty ? RUST : 0);
    // Le tissu ne rouille pas.
    if (rusty) sheet.burn = null;
    if (f.cloth) body.shape(sheet, f.cloth, ink(mixRgb(mixRgb(this.cloth, rgb, rgb === WHITE ? 0 : 0.2), WHITE, flash), alpha), flash, 0, 0, this.grain);
    sheet.burn = null;

    back.begin(props.texture);
    over.begin(props.texture);
    under.begin(props.texture);
    const x = out.x * puppet.facing;
    this.ground(x, h);
    if (mood.invuln) this.halo(x, h);
    if (Math.abs(puppet.facing) < 0.14) this.profile(x, h);
    this.pinned(sheet, f.x1 - f.x0, out.frame);
    if (puppet.dizzy > 0.05) this.birds(x, h);
    if (puppet.thread !== 0) this.string(sheet, h);
    if (this.bubble > 0) this.calque(x, h);
    bits.draw(over, props);

    const wide = Math.max(Math.abs(f.x0), Math.abs(f.x1)) * size + 12;
    this.paper.flush(x - wide, -(f.y1 * size + out.y) - 8, x + wide, 10);
    this.shadow.flush(x - wide, -14, x + wide, 14);
  }

  /** En feu : les bords du papier roussissent et la braise y palpite, sans jamais trouer la figure. */
  private smoulder(sheet: Sheet, frame: number): void {
    const heart = this.costume.heart(frame, sheet);
    const burn = sheet.kindle();
    const pulse = 0.59 + 0.03 * Math.sin(this.time * 9) + 0.02 * Math.sin(this.time * 23);
    for (let i = 0; i < sheet.n; i++) burn[i] = clamp(pulse - heart[i]! * 0.42, 0.01, 0.585);
  }

  /** Rouille : elle part des bords et des arêtes, là où la peinture s'use, et gagne le milieu. */
  private corrode(sheet: Sheet, frame: number): void {
    const heart = this.costume.heart(frame, sheet);
    const burn = sheet.kindle();
    const level = 0.04 + 0.47 * this.rust;
    for (let i = 0; i < sheet.n; i++) burn[i] = clamp(level - heart[i]! * 0.1, 0.005, 1);
  }

  private ground(x: number, h: number): void {
    const { out, tr } = this.puppet;
    // Un petit qui saute quitte son ombre ; elle pâlit et rétrécit.
    const lift = clamp(out.y / (h * 1.1 + 40));
    const { footing } = this.costume;
    const turn = Math.abs(this.puppet.facing);
    const half = (footing.half * 1.06 + 7) * this.size * (1 - 0.42 * lift) * (0.6 + 0.4 * turn);
    this.under.quad(this.shop.props.at.shadow, x * 0.6 + footing.x * this.size * this.puppet.facing, 1, half, Math.min(half * 0.3, 7 + half * 0.12), 0,
      ink(INK, (0.29 - 0.15 * lift) * (tr.lift ? 0.8 : 1)));
  }

  /** Vue par la tranche, au milieu d'un demi-tour : on aperçoit le carton ondulé. */
  private profile(x: number, h: number): void {
    const { edge } = this.shop.props.at;
    const { out } = this.puppet;
    this.over.quad(edge, x, -(h * 0.46 * out.sy + out.y), 2.1, h * 0.44 * out.sy, out.lean * 0.5, 0xffffffff);
  }

  /** Étoiles de vétéran, épinglées sur le torse : elles suivent chaque pli de la feuille. */
  private pinned(sheet: Sheet, width: number, frame: number): void {
    const n = clamp(this.level - 1, 0, 4);
    if (n === 0) return;
    const { star } = this.shop.props.at;
    const [s, t] = this.costume.chest(frame);
    const face = 0.3 + 0.7 * Math.abs(this.puppet.facing);
    const tall = this.costume.h;
    const big = (this.level >= 5 ? 0.74 : 0.56) * Math.max(1, tall / 150) ** 0.5;
    const land = 1 + 2.2 * (1 - this.stars) ** 2;
    const gap = 7.2 * (big / 0.56);
    for (const [dx, dy] of STARS[n]!) {
      sheet.at(s + (dx * gap) / width, t + (dy * gap) / tall, pin);
      this.over.quad(star, pin.x, pin.y, star.hw * big * land * face, star.hh * big * land, pin.rot + (1 - this.stars) * 2, 0xffffffff, pin.light);
    }
  }

  /** Étourdie : trois oiseaux de papier plié tournent autour de la tête. */
  private birds(x: number, h: number): void {
    const { at } = this.shop.props;
    const { dizzy, out } = this.puppet;
    const k = (h / 120) ** 0.5 * 0.92 * dizzy;
    for (let i = 0; i < 3; i++) {
      const a = this.time * 4.6 + (i / 3) * Math.PI * 2;
      const s = Math.sin(a);
      const front = s > 0;
      const p = Math.floor(this.time * 9 + i) % 2 ? at.birdA : at.birdB;
      const size = k * (0.86 + 0.2 * s);
      const lean = Math.sin(out.lean + out.bend * 0.5) * h * this.puppet.way;
      (front ? this.over : this.back).quad(p, x + lean + Math.cos(a) * h * 0.27, -(h * 1.02 + out.y) + s * h * 0.075, p.hw * size * (front ? -1 : 1), p.hh * size, 0, 0xffffffff, 0.9 + 0.12 * s);
    }
  }

  /** Relève : un fil descend des cintres, tire la tête, puis remonte d'un coup. */
  private string(sheet: Sheet, h: number): void {
    const { white, loop } = this.shop.props.at;
    const { thread, out } = this.puppet;
    sheet.at(0.5, 0.07, pin);
    const y = pin.y - (thread < 0 ? thread * thread * 900 : 0);
    // Accroché très haut : le fil penche à peine quand le corps se balance.
    const long = 900;
    const tilt = thread < 0 ? 0 : -out.rot * 0.05 * this.puppet.way;
    const cx = pin.x + (Math.sin(tilt) * long) / 2;
    const cy = y - (Math.cos(tilt) * long) / 2;
    this.over.quad(white, cx, cy, 1.5, long / 2, tilt, ink(0x7a6546, 1));
    this.over.quad(white, cx - 0.4, cy, 0.6, long / 2, tilt, ink(0xf4ecd4, 1));
    const k = clamp(h / 120, 0.9, 2);
    this.over.quad(loop, pin.x, y, loop.hw * k, loop.hh * k, 0, 0xffffffff);
  }

  private halo(x: number, h: number): void {
    const { halo } = this.shop.props.at;
    const k = (h * 0.47) / 60;
    const beat = 1 + 0.05 * Math.sin(this.time * 9);
    this.back.quad(halo, x, -(h * 0.52 + this.puppet.out.y), halo.hw * k * beat, halo.hh * k * beat, this.time * 0.9, ink(WHITE, 0.92));
  }

  /** Bouclier : une bulle de papier calque, tendue autour de la figure. */
  private calque(x: number, h: number): void {
    const { bubble } = this.shop.props.at;
    const { tr, out } = this.puppet;
    // Un œuf qui épouse la figure, pas une boule qui déborde sur les voisins.
    const fit = bubble.hw / 58;
    const wide = Math.max(this.costume.footing.half * this.size * 1.12, h * (tr.wide ? 0.6 : 0.4)) * fit;
    const wob = Math.sin(this.time * 3.1) * 0.02 + this.bubbleHit * 0.1 * Math.sin(this.time * 46);
    const k = this.bubble * (2 - this.bubble) * (1 + this.bubbleHit * 0.05);
    // Au calme elle se fait oublier : une armée entière peut en porter une.
    const seen = clamp(0.55 + this.shield) * mix(0.34, 0.95, clamp(this.bubbleSeen * 1.6));
    this.over.quad(bubble, x, -(h * 0.5 + out.y), wide * k * (1 + wob), h * 0.56 * fit * k * (1 - wob), Math.sin(this.time * 0.8) * 0.05, ink(WHITE, seen), 1 + this.bubbleHit * 0.5);
  }

  private perish(end: Finale, dt: number): void {
    end.update(this.puppet.thaw(dt), dt);
    if (end.thud > 0) {
      this.shop.quake(this, end.thud);
      end.thud = 0;
    }
    if (end.done) return this.finish();
    if (!this.root.visible) return;
    const { props } = this.shop;
    this.under.begin(props.texture);
    this.back.begin(props.texture);
    this.body.begin(this.costume.texture);
    this.over.begin(props.texture);
    end.draw(this.under, this.body, this.over);
    const reach = this.costume.h * 1.5 + 200;
    this.paper.flush(-reach, -reach, reach, 30);
    this.shadow.flush(-reach, -20, reach, 20);
  }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.done = null;
    this.costume.users--;
    this.shop.forget(this);
    this.root.destroy({ children: true });
    this.shadow.destroy();
  }
}
