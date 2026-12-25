import { Container, ImageSource, Rectangle, Sprite, Texture } from 'pixi.js';
import { AGES, dirOf, GATE_OFFSET, sec, WALL_OFFSET, WALL_TIME, type AgeId, type PlayerState, type SimState, type Team } from '../../sim/index';
import { groundY } from '../contracts';
import { oneOf, rand, type Bits } from './bits';
import { clamp01, easeIn, phase, pop, Spring, toward } from './motion';
import { canvas, chance, dice, flutes, snip, type Pen, type Pt } from './paper';
import type { Rgb } from './plate';
import { acquireWall, releasePrints, wallName, type Print } from './prints';
import type { Stock } from './stock';
import { imageSource } from '../source';
import { COURSES, piecesLaid, Works } from './works';

/** Rangs de profondeur : le mur traverse tout le couloir. */
const RANKS = [8, 46, 84, 122] as const;
/** Demi-épaisseur d'un rang, en profondeur : de quoi savoir quel pan une troupe franchit. */
const REACH = 24;
const SIZE = 0.92;
/** Le mur est dessiné un peu en retrait de la ligne d'arrêt : les assaillants tapent dedans, pas à côté. */
const SETBACK = 20;
/** Fuite vers la base, par rang : un mur vu de face serait une simple pile. */
const SLANT = 13;
/** Abscisse du mur dans le repère de la base. */
const AT = GATE_OFFSET + WALL_OFFSET - SETBACK;
/** Intact, abîmé ou à bout ; deux dessins pour les deux derniers. */
const STATES = 3;
const VARIANTS = 2;
const PAD = 8;
/** Ticks entre deux coups de maillet : à la fin des travaux, toutes les pièces sont posées. Le bruitage suit (HAMMER_BEAT, dans audio/director.ts). */
export const BEAT = sec(WALL_TIME) / (RANKS.length * (COURSES - 1));

interface Panel {
  readonly node: Container;
  /** Ce qui bouge d'un bloc : le pan entier, ou ses pièces pendant les travaux. */
  readonly leaf: Container;
  readonly body: Sprite;
  /** Ombre au sol, et ombre du pan sur celui de derrière. */
  readonly shadow: Sprite;
  readonly cast: Sprite;
  /** Éclairage du rang : le fond du couloir est plus sombre. */
  readonly light: number;
  readonly size: number;
  readonly sway: Spring;
  /** Usure propre : tous les pans ne cèdent pas au même moment. */
  readonly bias: number;
  readonly variant: number;
  open: number;
  opening: number;
  /** Secondes depuis l'apparition ou la chute ; négatif : attend son tour. */
  clock: number;
}

/** Âge d'un mur : il n'est pas dans l'état, mais ses PV le trahissent (voir wallHpAt). */
export function wallAge(p: Pick<PlayerState, 'base' | 'mods' | 'age'>): AgeId {
  const { level, maxHp } = p.base.wall;
  let best: AgeId = p.age;
  let gap = Infinity;
  for (const a of AGES) {
    if (a.id > p.age) break;
    const d = Math.abs(maxHp - (700 + 800 * level) * a.hpMul * p.mods.wallHp) / maxHp;
    if (d < gap - 0.02) {
      gap = d;
      best = a.id;
    }
  }
  return best;
}

/** Pans qu'une troupe amie est en train de franchir : ils s'ouvrent devant elle. */
export function crossings(s: Pick<SimState, 'units'>, team: number, x: number): boolean[] {
  const open = RANKS.map(() => false);
  for (const u of s.units) {
    if (u.team !== team || Math.abs(u.x - x) > 74 || u.act === 'spawn') continue;
    RANKS.forEach((y, i) => {
      if (Math.abs(u.y - y) < REACH) open[i] = true;
    });
  }
  return open;
}

/** Le mur, pan par pan. Chaque pan est un objet du décor, glissé parmi les troupes à sa profondeur. */
export class Wall {
  readonly pieces: readonly { readonly node: Container; readonly y: number }[];
  private readonly panels: Panel[];
  private set: Paint | null = null;
  private works: Works | null = null;
  /** Ticks de travaux restants, au tick précédent ; 0 : aucun chantier. */
  private work = 0;
  /** Secondes depuis la fin des travaux. */
  private done = 9;
  private key = '';
  private mode: 'none' | 'stand' | 'fall' = 'none';
  private readonly x: number;
  private readonly dir: 1 | -1;
  private dead = false;
  private ratio = 1;
  private stock!: Stock;
  private bits!: Bits;

  /** Les pans existent dès la création : le moteur les range parmi les troupes avant que les images soient là. */
  constructor(private readonly color: Rgb, team: Team, gate: number, seed: number) {
    this.dir = dirOf(team);
    this.x = gate + this.dir * WALL_OFFSET;
    this.panels = RANKS.map((y, i) => {
      const node = new Container({ label: 'mur' });
      const near = i / (RANKS.length - 1);
      node.position.set(this.x - this.dir * (SETBACK + (i - 1.5) * SLANT - (chance(seed, i) - 0.5) * 7), groundY(y));
      node.visible = false;
      const inner = new Container();
      inner.scale.x = this.dir;
      const shadow = new Sprite();
      shadow.scale.set(0.6, 0.62);
      const cast = new Sprite();
      cast.tint = 0x1a1126;
      const body = new Sprite();
      const leaf = new Container();
      leaf.addChild(body);
      inner.addChild(shadow, cast, leaf);
      node.addChild(inner);
      return { node, leaf, body, shadow, cast, light: 0.72 + 0.28 * near, size: SIZE * (0.94 + 0.1 * near), sway: new Spring(300, 9, 0.24), bias: (chance(seed + 7, i) - 0.5) * 0.24, variant: i % VARIANTS, open: 0, opening: 0, clock: 0 };
    });
    this.pieces = this.panels.map((q, i) => ({ node: q.node, y: RANKS[i]! }));
  }

  equip(stock: Stock, bits: Bits): void {
    this.stock = stock;
    this.bits = bits;
    for (const q of this.panels) {
      q.shadow.texture = stock.prop('shadow');
      q.shadow.anchor.set(0.5);
    }
  }

  sync(s: SimState, p: PlayerState, built: boolean, fell: boolean, first: boolean): void {
    const { wall } = p.base;
    if (this.mode === 'stand' && (fell || wall.level === 0)) this.collapse(fell);
    if (wall.level === 0) return;
    this.ratio = wall.maxHp > 0 ? wall.hp / wall.maxHp : 0;
    const going = (wall.work ?? 0) !== this.work;
    this.work = wall.work ?? 0;
    const key = `${wallAge(p)}:${wall.level}`;
    if (key !== this.key || (built && this.mode !== 'stand')) this.raise(wallAge(p), wall.level, key, first);
    else if (built) this.stand(first); // remis à neuf au même niveau
    if (this.work) this.works?.sync(piecesLaid(this.ratio, RANKS.length), going && this.work % BEAT === 0, going);
    else if (this.works) {
      this.works.finish(this.color.reduce((n, v) => n * 256 + Math.round(v * 255), 0));
      this.closeWorks();
      this.done = 0;
    }
    const open = crossings(s, p.team, this.x);
    this.panels.forEach((q, i) => (q.opening = open[i] ? 1 : 0));
  }

  private raise(age: AgeId, level: number, key: string, instant: boolean): void {
    this.key = key;
    void acquireWall(age).then((prints) => {
      if (!this.dead && this.key === key) {
        this.free();
        this.set = paintSet(prints[Math.min(prints.length, level) - 1]!, this.color);
        this.stand(instant);
      }
      releasePrints(wallName(age));
    });
  }

  /** Dresse les pans : pièce par pièce si les maçons sont à l'ouvrage, d'un coup sinon. */
  private stand(instant: boolean): void {
    this.mode = 'stand';
    this.panels.forEach((q, i) => {
      q.clock = instant || this.work ? 9 : -i * 0.07;
      q.open = q.opening = 0;
      q.sway.rest();
      q.node.visible = true;
      q.node.alpha = 1;
    });
    this.closeWorks();
    if (this.work && this.set) this.openWorks(this.set, instant);
    this.dress();
  }

  private openWorks(set: Paint, instant: boolean): void {
    const plots = this.panels.map((q, i) => {
      q.body.visible = false;
      return { leaf: q.leaf, x: (q.node.x - this.x) * this.dir + GATE_OFFSET + WALL_OFFSET, y: RANKS[i]!, tint: Math.round(255 * q.light) * 0x010101 };
    });
    this.works = new Works(this.stock, this.bits, set.slabs, { w: set.w, h: set.h, pad: PAD }, plots, piecesLaid(this.ratio, RANKS.length), instant);
  }

  private closeWorks(): void {
    this.works?.destroy();
    this.works = null;
    for (const q of this.panels) q.body.visible = true;
  }

  /** Choisit l'image de chaque pan selon son usure. */
  private dress(): void {
    const { set } = this;
    if (!set) return;
    for (const q of this.panels) {
      const r = this.ratio + q.bias;
      const state = r > 0.68 ? 0 : r > 0.34 ? 1 : 2;
      q.body.texture = q.cast.texture = set.textures[state && 1 + (state - 1) * VARIANTS + q.variant]!;
      q.body.anchor.set(0.5, 1 - PAD / (set.h + PAD * 2));
      q.cast.anchor.copyFrom(q.body.anchor);
    }
  }

  /** Coup reçu à la profondeur y : le pan touché encaisse, ses voisins tremblent. */
  hit(y: number, force: number): void {
    this.panels.forEach((q, i) => {
      const d = Math.abs(RANKS[i]! - y) / 30;
      if (d < 2.4) q.sway.kick(-(0.7 + 3.4 * force) * Math.max(0.15, 1 - d * 0.5));
    });
    if (force > 0.25) this.scraps(Math.round(1 + force * 4), y, 60);
  }

  /** Sursaut de la base : l'onde passe au travers et couche les pans vers l'ennemi. */
  brace(): void {
    for (const q of this.panels) q.sway.kick(4.2);
  }

  private scraps(n: number, y: number, high: number): void {
    for (let i = 0; i < n; i++) {
      this.bits.add(oneOf(this.stock.scraps), {
        x: AT + rand(-20, 20), z: rand(20, high) - groundY(y), vx: rand(-150, 60), vz: rand(120, 330), gravity: 900, drag: 0.7,
        spin: rand(-7, 7), flip: rand(4, 12), life: rand(0.8, 1.4), size: rand(0.55, 0.95), floor: -groundY(y),
      });
    }
  }

  private collapse(loud: boolean): void {
    this.mode = 'fall';
    this.key = '';
    this.work = 0;
    this.panels.forEach((q, i) => {
      q.clock = -Math.abs(i - 2) * 0.09;
      if (!loud) q.clock = 9;
    });
    if (!loud) return;
    for (const y of RANKS) {
      this.scraps(3, y, 120);
      this.bits.add(oneOf(this.stock.puffs), {
        x: AT - 40, z: 14 - groundY(y), vx: rand(-60, 60), vz: rand(20, 60), drag: 1.6, life: rand(0.8, 1.3), size: rand(0.7, 1.1), grow: 1.9,
        spin: rand(-0.6, 0.6), delay: 0.22 + rand(0, 0.12),
      });
    }
  }

  animate(dt: number): void {
    if (this.mode === 'none') return;
    if (this.mode === 'stand') {
      this.dress();
      this.works?.animate(dt);
    }
    this.done += dt;
    let busy = false;
    for (const [i, q] of this.panels.entries()) {
      q.clock += dt;
      q.sway.step(dt);
      if (this.mode === 'fall') {
        // Le carton bascule vers la base, claque au sol, puis s'efface.
        const a = easeIn(phase(q.clock, 0, 0.3));
        const slap = q.clock > 0.3 ? Math.sin((q.clock - 0.3) * 26) * Math.exp(-(q.clock - 0.3) * 9) * 0.09 : 0;
        q.leaf.rotation = -a * 1.45 + slap;
        q.leaf.scale.set(q.size, q.size * (1 - 0.12 * a));
        q.shadow.alpha = 0.3 * (1 - a);
        q.cast.visible = false;
        q.node.alpha = 1 - phase(q.clock, 1.1, 0.5);
        q.node.visible = q.node.alpha > 0;
        busy ||= q.node.visible;
        continue;
      }
      busy = true;
      q.open = toward(q.open, q.opening, dt * (q.opening ? 7 : 3.2));
      const o = q.open * q.open * (3 - 2 * q.open);
      const up = pop(phase(q.clock, 0, 0.42), 2);
      const worn = 1 - clamp01(this.ratio + q.bias);
      // Un pan est une porte : il pivote sur son bord côté base quand un ami arrive.
      // Fini : les pans sautent de joie l'un après l'autre, en mesure avec les deux derniers coups de maillet.
      const hop = phase(this.done, 0.26 + i * 0.05, 0.24);
      q.leaf.scale.set(q.size * (1 - 0.84 * o) * (0.7 + 0.3 * up), q.size * up);
      q.leaf.position.set(-34 * o, -72 * hop * (1 - hop));
      q.leaf.skew.y = -0.1 * o;
      q.leaf.rotation = q.sway.x - (this.works ? 0 : worn * worn * 0.07 * (q.variant ? 1 : -0.6));
      q.body.tint = Math.round(255 * q.light * (1 - 0.2 * o)) * 0x010101;
      q.shadow.alpha = 0.3 * clamp01(up) * (1 - 0.6 * o);
      q.cast.visible = !this.works;
      q.cast.alpha = 0.34 * (1 - o);
      q.cast.position.set(q.leaf.x + 8, q.leaf.y + 3);
      q.cast.scale.copyFrom(q.leaf.scale);
      q.cast.rotation = q.leaf.rotation;
    }
    if (!busy) {
      this.mode = 'none';
      this.free();
    }
  }

  private free(): void {
    this.closeWorks();
    if (!this.set) return;
    for (const q of this.panels) q.body.texture = q.cast.texture = Texture.EMPTY;
    for (const t of [...this.set.textures, ...this.set.slabs]) t.destroy();
    this.set.source.destroy();
    this.set = null;
  }

  destroy(): void {
    this.dead = true;
    this.free();
    for (const q of this.panels) q.node.destroy({ children: true });
  }
}

/* ───────── Peinture ───────── */

interface Paint {
  /** Pan entier : intact, puis les deux dessins de chaque état d'usure. */
  textures: Texture[];
  /** Le même, coupé en assises, de bas en haut. */
  slabs: Texture[];
  source: ImageSource;
  w: number;
  h: number;
}

/** Peint les états d'un pan et ses pièces détachées. Le tissu est teinté une fois pour toutes. */
function paintSet(print: Print, color: Rgb): Paint {
  const { sheet, w, h } = print;
  const k = Math.min(2, sheet.k);
  const looks = 1 + (STATES - 1) * VARIANTS;
  const cw = Math.ceil((w + PAD * 2) * k);
  const tall = h / COURSES;
  const { canvas: c, g } = canvas(cw * (looks + 1), Math.ceil((h + PAD * 2 * COURSES) * k));
  const dyed = sheet.cloth ? dye(sheet.image, sheet.cloth, color) : null;
  /** Dans la colonne `at`, peint la bande du pan comprise entre `top` et `top + high`, à `y` du haut. */
  const paint = (at: number, y: number, top: number, high: number, finish: () => void): void => {
    g.save();
    g.scale(k, k);
    g.translate((at * cw) / k + PAD, y + PAD);
    g.beginPath();
    g.rect(-PAD, top ? 0 : -PAD, w + PAD * 2, high + (top ? 0 : PAD) + (top + high < h - 1 ? 0 : PAD));
    g.clip();
    g.translate(0, -top);
    g.drawImage(sheet.image, sheet.body.x, sheet.body.y, sheet.body.w, sheet.body.h, 0, 0, w, h);
    if (dyed) g.drawImage(dyed, 0, 0, w, h);
    finish();
    g.restore();
  };
  for (let i = 0; i < looks; i++) {
    const state = i && 1 + Math.floor((i - 1) / VARIANTS);
    paint(i, 0, 0, h, () => state && wear(g, w, h, state, 16 + i * 5));
  }
  const at = (course: number): number => (COURSES - 1 - course) * (tall + PAD * 2);
  for (let i = 0; i < COURSES; i++) {
    const top = h - (i + 1) * tall;
    // La coupe montre la tranche du carton ondulé, en haut et en bas de chaque pièce.
    paint(looks, at(i), top, tall, () => {
      g.globalCompositeOperation = 'source-atop';
      if (i < COURSES - 1) flutes(g, ...solid(print, top + 3), 6.5);
      if (i > 0) flutes(g, ...solid(print, top + tall - 2), 4);
    });
  }
  const source = imageSource({ resource: c, alphaMode: 'premultiply-alpha-on-upload', autoGenerateMipmaps: true, scaleMode: 'linear', resolution: k });
  const cell = (column: number, y: number, high: number): Texture => new Texture({ source, frame: new Rectangle((column * cw) / k, y, cw / k, high + PAD * 2) });
  return {
    textures: Array.from({ length: looks }, (_, i) => cell(i, 0, h)), slabs: Array.from({ length: COURSES }, (_, i) => cell(looks, at(i), tall)), source, w, h,
  };
}

/** Tranche d'un pan coupé à cette distance de son sommet, [x, y, largeur] : son plus long morceau plein, sans le ruban qui flotte à côté. */
function solid({ sheet, w, h }: Print, y: number): [number, number, number] {
  const n = Math.ceil(w);
  const { g } = canvas(n, 1, true);
  g.drawImage(sheet.image, sheet.body.x, sheet.body.y + (y / h) * sheet.body.h, sheet.body.w, 1, 0, 0, n, 1);
  const { data } = g.getImageData(0, 0, n, 1);
  let from = 0;
  let at = 0;
  let long = 0;
  for (let x = 0; x <= n; x++) {
    if (x < n && data[x * 4 + 3]! > 128) continue;
    if (x - from > long) {
      at = from;
      long = x - from;
    }
    from = x + 1;
  }
  return [at, y - 3, long];
}

/** Couche de tissu grise → couleur du joueur. */
function dye(image: CanvasImageSource, s: { x: number; y: number; w: number; h: number }, color: Rgb): HTMLCanvasElement {
  const { canvas: c, g } = canvas(s.w, s.h);
  g.drawImage(image, s.x, s.y, s.w, s.h, 0, 0, s.w, s.h);
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = `rgb(${color.map((v) => Math.round(v * 255)).join(' ')})`;
  g.fillRect(0, 0, s.w, s.h);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(image, s.x, s.y, s.w, s.h, 0, 0, s.w, s.h);
  return c;
}

/** Brûlures, morsures au bord et ruban adhésif, peints à même le carton. */
function wear(g: Pen, w: number, h: number, state: number, seed: number): void {
  const rnd = dice(seed);
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 2 + state * 2; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = 16 + rnd() * 20 + state * 5;
    const f = g.createRadialGradient(x, y, 1, x, y, r);
    f.addColorStop(0, 'rgba(24, 14, 20, 0.78)');
    f.addColorStop(0.55, 'rgba(48, 26, 18, 0.5)');
    f.addColorStop(1, 'rgba(96, 52, 24, 0)');
    g.fillStyle = f;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const bite = (x: number, y: number, r: number): Path2D => {
    const pts = Array.from({ length: 9 }, (_, i): Pt => {
      const a = (i / 9) * Math.PI * 2;
      const d = r * (0.6 + rnd() * 0.55);
      return [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8];
    });
    return snip(pts, seed, 1.4, 6);
  };
  const bites = [bite(w * 0.97, h * (0.35 + rnd() * 0.3), 13 + state * 5)];
  if (state > 1) bites.push(bite(w * (0.3 + rnd() * 0.4), h * 0.05, 20), bite(w * 0.06, h * (0.45 + rnd() * 0.3), 15));
  g.lineJoin = 'round';
  for (const b of bites) {
    g.globalCompositeOperation = 'source-atop';
    g.strokeStyle = '#efe6d3';
    g.lineWidth = 7;
    g.stroke(b);
    g.globalCompositeOperation = 'destination-out';
    g.fill(b);
  }
  g.globalCompositeOperation = 'source-atop';
  g.translate(w * (0.4 + rnd() * 0.2), h * (0.35 + rnd() * 0.3));
  g.rotate((rnd() - 0.5) * 1.2);
  g.fillStyle = state > 1 ? 'rgba(200, 64, 47, 0.92)' : 'rgba(230, 213, 164, 0.94)';
  g.fillRect(-26, -7, 52, 14);
  g.fillStyle = 'rgba(255, 255, 255, 0.28)';
  g.fillRect(-26, -7, 52, 4);
  g.globalCompositeOperation = 'source-over';
}
