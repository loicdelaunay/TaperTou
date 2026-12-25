import { Container, Rectangle, Sprite, Texture, type Renderer } from 'pixi.js';
import { settings } from '../../app/store';
import { getUnit, OUTPOST_RADIUS, PLAYER_COLORS, type SimEvent, type SimState, type Team } from '../../sim/index';
import { groundY, type OutpostView } from '../contracts';
import { Bits, oneOf, rand } from './bits';
import { toScreen } from './frame';
import { Beat, clamp01, lerp, phase, pop, Spring, toward } from './motion';
import { rgbOf, unflag, type Unflagged } from './plate';
import { acquireOutposts, releasePrints, type Print } from './prints';
import { Puppet } from './puppet';
import { acquireStock, releaseStock, type Stock } from './stock';

/** Milieu du couloir, comme dans la simulation. */
const LANE = 65;
const TILES = 30;
const RING_Y = 66;
/** Pied de la tour : au fond du couloir, derrière les troupes. */
const FOOT = 2;

/** Trois époques : [garde x, z du canon], puis ce qui brille sur la tour : [x, z, hauteur ; 0 = phare]. */
const ERAS = [
  { gun: [34, 186], light: null },
  { gun: [62, 208], light: [-42, 208, 46] },
  { gun: [74, 194], light: [0, 224, 0] },
] as const;

export const eraOf = (s: Pick<SimState, 'players'>): 0 | 1 | 2 => {
  let age = 0;
  for (const p of s.players) age = Math.max(age, p.age);
  return age >= 4 ? 2 : age >= 2 ? 1 : 0;
};

const SIDE = ['#17a3b8', '#f2471f'] as const;
/** Couleur d'un camp : celle du joueur s'il est seul, sinon celle de l'équipe. */
export function teamColor(s: Pick<SimState, 'players'>, team: Team): string {
  const own = s.players.filter((p) => p.team === team);
  return own.length === 1 ? (PLAYER_COLORS[own[0]!.color] ?? SIDE[team]) : SIDE[team];
}

/** Camps présents autour du drapeau, comme les compte la simulation (voir tickOutposts). */
export function presence(s: Pick<SimState, 'units'>, x: number): [boolean, boolean] {
  const here: [boolean, boolean] = [false, false];
  for (const u of s.units) {
    if (u.act === 'spawn' || u.act === 'rise' || u.hp <= 0 || u.fx.some((e) => e.k === 'invuln')) continue;
    if (Math.hypot(u.x - x, u.y - LANE) <= OUTPOST_RADIUS + getUnit(u.def).radius) here[u.team] = true;
  }
  return here;
}

const hex = (c: string): number => parseInt(c.slice(1), 16);
const blend = (a: string, b: string, t: number): number => {
  const p = rgbOf(a);
  const q = rgbOf(b);
  return [0, 1, 2].reduce((n, i) => n * 256 + Math.round(lerp(p[i]!, q[i]!, t) * 255), 0);
};

interface Tower {
  era: number;
  cut: Unflagged;
  textures: Texture[];
  node: Container;
  flag: Puppet | null;
  mast: { x: number; z: number };
}

interface Tile {
  sprite: Sprite;
  /** 1 : prise. La dalle se retourne en changeant de camp. */
  flip: number;
  color: number;
  next: number;
}

/** L'avant-poste du milieu : une tour, un drapeau qu'on hisse, un anneau de dalles qui se retournent au fil de la capture. */
export class Outpost implements OutpostView {
  readonly root = new Container({ label: 'avant-poste' });
  readonly ready: Promise<void>;
  private readonly ring = new Container();
  private readonly body = new Container();
  private readonly tiles: Tile[] = [];
  private stock: Stock | null = null;
  private prints: readonly Print[] = [];
  private bits: Bits | null = null;
  private tower: Tower | null = null;
  private wanted = -1;
  private swords: Sprite | null = null;
  private flare: Sprite | null = null;
  private light: Sprite | null = null;
  private readonly sway = new Spring(260, 9, 0.12);
  private readonly bump = new Spring(500, 15, 0.16);
  private clock = 9;
  private readonly breeze = new Beat();
  private time = rand(0, 9);
  private prog = 0;
  private shown = 0;
  private busy = false;
  private clash = 0;
  private pusher: Team | -1 = -1;
  private shot = 9;
  private face = 1;
  private facing = 1;
  private colors: [string, string] = [SIDE[0], SIDE[1]];
  private first = true;
  private dead = false;

  constructor(private readonly renderer: Renderer, private readonly index: number) {
    this.root.visible = false;
    this.ring.position.y = groundY(LANE);
    this.body.position.y = groundY(FOOT);
    this.root.addChild(this.ring, this.body);
    this.ready = this.load();
  }

  private async load(): Promise<void> {
    const [stock, prints] = await Promise.all([acquireStock(), acquireOutposts()]);
    if (this.dead) {
      releaseStock();
      releasePrints('outposts');
      return;
    }
    this.stock = stock;
    this.prints = prints;
    this.bits = new Bits(settings.peek().quality === 'low' ? 24 : 60);
    for (let i = 0; i < TILES; i++) {
      const a = -Math.PI / 2 + ((i + 0.5) / TILES) * Math.PI * 2;
      const sprite = new Sprite(stock.prop('tile'));
      sprite.position.set(Math.cos(a) * OUTPOST_RADIUS, Math.sin(a) * RING_Y * 1.08);
      sprite.rotation = Math.atan2(Math.cos(a) * RING_Y, -Math.sin(a) * OUTPOST_RADIUS);
      this.ring.addChild(sprite);
      this.tiles.push({ sprite, flip: 1, color: 0xf1e8d6, next: 0xf1e8d6 });
    }
    this.flare = new Sprite(stock.prop('burst'));
    this.flare.visible = false;
    this.swords = new Sprite(stock.swords ?? stock.prop('burst'));
    this.swords.visible = false;
    this.root.addChild(this.bits.node, this.swords);
  }

  /* ───────────────────────── Tour ───────────────────────── */

  private raise(era: number): void {
    const print = this.prints[era] ?? this.prints[0];
    if (!print || !this.stock) return;
    this.lower();
    const cut = unflag(print.sheet);
    const { source, tower, flag, k } = cut;
    const crop = (r: { x: number; y: number; w: number; h: number }): Texture => new Texture({ source, frame: new Rectangle(r.x, r.y, r.w, r.h) });
    const node = new Container();
    const textures = [crop(tower)];
    const shadow = new Sprite(this.stock.prop('shadow'));
    shadow.scale.set(1.1, 0.8);
    shadow.alpha = 0.36;
    const behind = new Sprite(textures[0]);
    const front = new Sprite(textures[0]);
    for (const s of [behind, front]) {
      s.anchor.set(0.5, 1);
      s.scale.set(1 / k);
    }
    behind.tint = 0x1a1126;
    behind.alpha = 0.26;
    behind.position.set(7, 6);
    node.addChild(shadow, behind);
    let puppet: Puppet | null = null;
    const mast = { x: 0, z: 0 };
    if (flag) {
      textures.push(crop(flag.paper), crop(flag.cloth));
      const w = flag.paper.w / k;
      const h = flag.paper.h / k;
      puppet = new Puppet({ body: textures[1]!, cloth: textures[2]!, w, h, ax: 0, ay: h / 2, pixels: 0, sheet: print.sheet }, 0xffffff, flag.side === 1 ? 0 : w, 9, 3, { x: 5, y: 6, alpha: 0.24 });
      mast.x = flag.left + (flag.side === 1 ? 0 : w) - tower.w / k / 2;
      mast.z = flag.top - h / 2;
      node.addChild(puppet.node);
    }
    // Le drapeau passe derrière le toit quand on l'amène.
    node.addChild(front);
    const lit = ERAS[era]!.light;
    if (lit) {
      this.light = new Sprite(lit[2] > 0 ? this.stock.flames[0]! : this.stock.prop('halo'));
      if (lit[2] === 0) {
        this.light.blendMode = 'add';
        this.light.tint = 0xffb52e;
      }
      this.light.position.set(lit[0], -lit[1]);
      node.addChild(this.light);
    }
    this.body.addChildAt(node, 0);
    this.body.addChild(this.flare!);
    this.tower = { era, cut, textures, node, flag: puppet, mast };
  }

  private lower(): void {
    const { tower } = this;
    if (!tower) return;
    this.flare?.removeFromParent();
    tower.flag?.destroy();
    tower.node.destroy({ children: true });
    for (const t of tower.textures) t.destroy();
    tower.cut.source.destroy();
    this.tower = null;
    this.light = null;
  }

  /* ───────────────────────── Un tick ───────────────────────── */

  sync(s: SimState, events: readonly SimEvent[]): void {
    const o = s.outposts[this.index];
    if (!o || !this.stock) return;
    const { first } = this;
    this.first = false;
    this.root.visible = true;
    this.root.position.x = o.x;
    this.colors = [teamColor(s, 0), teamColor(s, 1)];
    const here = presence(s, o.x);
    this.busy = here[0] && here[1];
    const before = this.prog;
    this.prog = o.prog;
    this.pusher = o.prog === before ? -1 : o.prog < before ? 0 : 1;
    if (first) this.shown = o.prog;
    const era = eraOf(s);
    if (era !== this.wanted) {
      this.wanted = era;
      this.clock = first ? 9 : 0;
      if (first) this.raise(era);
      else this.dust(9);
    }
    for (const e of events) {
      if (e.k === 'beam' && e.src === -1 && e.player === -1 && e.socket === this.index) this.fire(e.tx >= e.x ? 1 : -1);
      else if (e.k === 'outpost' && e.index === this.index) this.celebrate(e.team);
    }
  }

  private fire(side: 1 | -1): void {
    this.facing = side;
    this.shot = 0;
    this.sway.kick(-side * 0.7);
    this.bump.kick(0.9);
  }

  private celebrate(team: Team | -1): void {
    this.bump.kick(-1.6);
    if (team < 0) {
      this.dust(5);
      return;
    }
    const own = hex(this.colors[team as Team]);
    for (let i = 0; i < 26; i++) {
      const a = rand(-0.8, 0.8);
      const v = rand(260, 640);
      this.bits!.add(oneOf(this.stock!.confetti), {
        x: rand(-30, 30), z: rand(200, 300), vx: Math.sin(a) * v, vz: Math.cos(a) * v * 0.7, gravity: 520, drag: 1.3, spin: rand(-8, 8), flip: rand(6, 15), life: rand(1.3, 2.4),
        size: rand(0.8, 1.4), tint: oneOf([own, own, 0xffcf33, 0xfbfaf4]), floor: rand(-120, -6),
      });
    }
  }

  private dust(n: number): void {
    for (let i = 0; i < n; i++) {
      this.bits!.add(oneOf(this.stock!.puffs), {
        x: rand(-80, 80), z: rand(-4, 30), vx: rand(-130, 130), vz: rand(10, 80), drag: 2.4, life: rand(0.6, 1), size: rand(0.4, 0.7), grow: 1.8, spin: rand(-1, 1),
      });
    }
  }

  /* ───────────────────────── Une image ───────────────────────── */

  animate(dt: number): void {
    if (!this.stock || dt <= 0 || !this.root.visible) return;
    this.time += dt;
    this.clock += dt;
    this.shot += dt;
    this.bits!.update(dt);
    const { x, k } = toScreen(this.root, 0);
    this.body.visible = this.ring.visible = x > -420 * k && x < this.renderer.screen.width + 420 * k;
    this.shown = toward(this.shown, this.prog, dt * 0.9);
    this.paveRing(dt);
    if (!this.body.visible) return;

    // Nouvelle époque : la tour se couche, la suivante se redresse.
    if (this.clock > 0.22 && this.tower?.era !== this.wanted) this.raise(this.wanted);
    const { tower } = this;
    if (!tower) return;
    const rise = this.clock < 0.22 ? 1 - phase(this.clock, 0, 0.22) : pop(phase(this.clock, 0.22, 0.5), 2.2);
    this.face = toward(this.face, this.facing, dt * 11);
    const b = this.bump.step(dt);
    this.body.scale.set((Math.abs(this.face) < 0.12 ? 0.12 * Math.sign(this.face || 1) : this.face) * (1 + b * 0.6), rise * (1 - b));
    this.body.rotation = this.sway.step(dt);
    this.hoist(tower, dt);

    const lit = ERAS[tower.era]!.light;
    if (this.light && lit) {
      if (lit[2] > 0) {
        const k = lit[2] / 60;
        this.light.texture = this.stock.flames[Math.floor(this.time * 9) % this.stock.flames.length]!;
        this.light.scale.set(k * 0.86, k * (0.94 + 0.08 * Math.sin(this.time * 9)));
      } else {
        const t = (this.time * 0.55) % 1;
        this.light.scale.set(0.5 + 0.9 * Math.abs(Math.cos(t * Math.PI)), 0.5);
        this.light.alpha = 0.35 + 0.65 * Math.abs(Math.cos(t * Math.PI));
      }
    }
    const gun = ERAS[tower.era]!.gun;
    this.flare!.visible = this.shot < 0.13;
    this.flare!.position.set(gun[0], -gun[1]);
    this.flare!.scale.set(0.34 + this.shot * 2.6);
    this.flare!.rotation = this.time * 3;

    this.clash = toward(this.clash, this.busy ? 1 : 0, dt * 5);
    const s = this.swords!;
    s.visible = this.clash > 0.02;
    s.position.set(0, -366 + Math.sin(this.time * 5) * 4);
    s.scale.set(pop(this.clash, 1.8) * (1.15 + 0.1 * Math.sin(this.time * 11)));
    s.rotation = Math.sin(this.time * 13) * 0.09;
  }

  /** Le drapeau monte avec la capture, dans la couleur du camp qui pousse. */
  private hoist(t: Tower, dt: number): void {
    if (!t.flag) return;
    const up = Math.abs(this.shown);
    const wind = 0.35 + 0.65 * up;
    const { node } = t.flag;
    node.position.set(t.mast.x, -t.mast.z + (1 - up) * 62);
    node.scale.set(0.62 + 0.38 * up);
    const beat = this.breeze.step(dt, 3 + wind * 4);
    const w = (t.cut.flag?.paper.w ?? 100) / t.cut.k;
    const side = t.cut.flag?.side ?? 1;
    t.flag.bend((x, z, out) => {
      const u = clamp01((x * side) / w);
      const a = u * 5.4 - beat;
      out.x = x * (1 - 0.05 * u * (1 - Math.cos(a * 2)) - 0.1 * (1 - wind) * u);
      out.z = z + Math.sin(a) * u ** 0.9 * (3 + 7 * wind) - u * u * 22 * (1 - wind);
    });
    const cloth = node.children[node.children.length - 1]!;
    cloth.tint = blend('#e9e2d3', this.colors[this.shown < 0 ? 0 : 1], clamp01(up * 3));
  }

  private paveRing(dt: number): void {
    const filled = Math.abs(this.shown) * TILES;
    const own = hex(this.colors[this.shown < 0 ? 0 : 1]);
    const rival = this.pusher >= 0 ? hex(this.colors[this.pusher as Team]) : own;
    this.tiles.forEach((t, i) => {
      const on = i < Math.floor(filled + 0.001);
      let want = on ? own : 0xf1e8d6;
      // Disputé : une dalle sur quatre passe à l'autre camp, et ça tourne.
      if (this.busy && (i + Math.floor(this.time * 6)) % 4 === 0) want = hex(this.colors[this.shown < 0 ? 1 : 0]);
      // La prochaine dalle bat dans la couleur de celui qui avance.
      else if (this.pusher >= 0 && i === Math.floor(filled) && Math.sin(this.time * 12) > 0) want = rival;
      if (want !== t.next) {
        t.next = want;
        t.flip = -1;
      }
      if (t.flip < 1) {
        t.flip = Math.min(1, t.flip + dt * 9);
        if (t.flip >= 0) t.color = t.next;
      }
      t.sprite.tint = t.color;
      const hop = 1 - Math.abs(t.flip);
      t.sprite.scale.set(0.86 + 0.14 * hop, Math.max(0.08, Math.abs(t.flip)) * 0.8);
      t.sprite.alpha = on || t.flip < 1 ? 1 : 0.82;
    });
  }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.lower();
    if (this.stock) {
      releaseStock();
      releasePrints('outposts');
    }
    this.root.destroy({ children: true });
  }
}
