import { Container, Sprite, Texture } from 'pixi.js';
import { rnd } from './random';
import type { Cell } from './sheets';

/** Calques, du fond vers l'avant. Les quatre premiers passent derrière les troupes. */
const BACK_LAYERS = ['decal', 'litter', 'mark', 'behind'] as const;
const FRONT_LAYERS = ['air', 'shot', 'pop'] as const;
export type LayerName = (typeof BACK_LAYERS)[number] | (typeof FRONT_LAYERS)[number] | 'talk';

/** Sortie de scène : coupée net, rétrécie, fondue, ou retournée comme une feuille. */
export type Exit = 'cut' | 'shrink' | 'fade' | 'flip';

/** Images de pantin à image fixe : le papier ne bouge que douze fois par seconde quand il frémit. */
const JIG_STEP = 1 / 12;

/** Apparition : dépasse sa taille, puis se cale. L'œil voit le choc dès la première image. */
export function popCurve(t: number): number {
  if (t >= 1) return 1;
  return t < 0.45 ? 0.62 + (0.62 * t) / 0.45 : 1.24 - (0.24 * (t - 0.45)) / 0.55;
}

/**
 * Un morceau de papier en scène. Coordonnées en px-monde affichés (y vers le bas). Un seul type pour tout : étoiles,
 * fumée, chutes, projectiles, accessoires des pouvoirs. Les champs se règlent juste après la création.
 */
export class Bit {
  readonly sprite = new Sprite({ texture: Texture.EMPTY });
  cell!: Cell;
  layer: LayerName = 'pop';
  /**
   * Celui qui tient ce morceau et le déplace lui-même : ni physique, ni recyclage tant qu'il ne l'a pas lâché. Un morceau
   * lâché peut resservir ailleurs : on vérifie toujours qu'il est encore à soi avant d'y toucher.
   */
  owner: object | null = null;
  /** Change à chaque réemploi. */
  serial = 0;

  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  g = 0;
  drag = 0;
  /** Ordonnée du sol. */
  floor = Infinity;
  bounce = 0;
  /** Secondes passées au sol après la chute, 0 = disparaît en touchant terre. */
  rest = 0;
  down = false;

  /** 1 = tourné vers la droite. Rotation et vrille sont données pour ce sens. */
  dir: 1 | -1 = 1;
  rot = 0;
  spin = 0;
  /** Frémissement, en radians. */
  jig = 0;
  size = 1;
  sx = 1;
  sy = 1;
  /** Croissance par seconde, en fraction de la taille. */
  grow = 0;
  /** Taille atteinte en fin de vie, en multiple de la taille de départ : très vite au début, comme une onde. */
  swell = 1;
  /** Vitesse de retournement, pour une feuille qui tombe. */
  flutter = 0;
  alpha = 1;

  age = 0;
  life = 1;
  delay = 0;
  /** Durée de l'apparition et de la sortie. */
  pop = 0;
  out = 0.1;
  exit: Exit = 'shrink';

  run: readonly Cell[] | null = null;
  fps = 16;
  loop = false;

  follow = -1;
  ox = 0;
  oy = 0;
  /** Déplacement imposé : va de (gx, gy) en `glide` secondes, vite puis doucement, puis s'arrête là. */
  gx = 0;
  gy = 0;
  glide = 0;
  /** Couleur des languettes semées derrière soi, -1 = aucune. */
  trail = -1;
  walked = 0;

  private phase = 0;
  private jigAt = 0;
  private jigged = 0;
  private frame = -1;
  private slid = 0;
  /** Posé par terre et déjà dessiné : il ne bougera plus avant de sortir. */
  parked = false;

  reset(layer: LayerName, cell: Cell, x: number, y: number, life: number): this {
    this.layer = layer;
    this.x = x;
    this.y = y;
    this.life = life;
    this.owner = null;
    this.serial++;
    this.down = this.loop = this.parked = false;
    this.vx = this.vy = this.g = this.drag = this.bounce = this.rest = 0;
    this.floor = Infinity;
    this.dir = 1;
    this.rot = this.spin = this.jig = this.grow = this.flutter = 0;
    this.size = this.sx = this.sy = this.alpha = this.swell = 1;
    this.age = this.delay = this.pop = 0;
    this.out = 0.1;
    this.exit = 'shrink';
    this.run = null;
    this.fps = 16;
    this.follow = -1;
    this.ox = this.oy = this.walked = this.gx = this.gy = this.glide = this.slid = 0;
    this.trail = -1;
    this.phase = rnd() * 6.28;
    this.jigAt = this.jigged = 0;
    this.frame = -1;
    this.sprite.tint = 0xffffff;
    this.sprite.visible = true;
    // Invisible tant qu'il n'a pas été placé une première fois.
    this.sprite.scale.set(0);
    this.setCell(cell);
    return this;
  }

  setCell(cell: Cell): void {
    this.cell = cell;
    this.sprite.texture = cell.tex;
    this.sprite.anchor.set(cell.ax, cell.ay);
  }

  set tint(c: number) {
    this.sprite.tint = c;
  }

  /** Largeur voulue, en px-monde. */
  fit(width: number): this {
    this.size = width / this.cell.w;
    return this;
  }

  /** Lâche le morceau, qui sort de scène. */
  end(out = 0.12, exit: Exit = this.exit): void {
    this.owner = null;
    this.vx = this.vy = this.g = this.spin = 0;
    this.follow = -1;
    this.exit = exit;
    this.out = out;
    this.life = this.age + out;
  }

  /** Avance de dt. Renvoie false quand le morceau a fini. */
  step(dt: number, calm: boolean): boolean {
    if (this.delay > 0) {
      this.delay -= dt;
      this.sprite.visible = this.delay <= 0;
      if (this.delay > 0) return true;
      dt = -this.delay;
    }
    this.age += dt;
    const free = this.owner === null;
    if (free && this.age >= this.life) return false;
    if (this.run && !this.play()) return false;
    if (free && this.follow < 0 && !this.down) this.fly(dt);
    if (this.jig > 0 && !calm) {
      this.jigAt -= dt;
      if (this.jigAt <= 0) {
        this.jigAt = JIG_STEP;
        this.jigged = (rnd() - 0.5) * 2 * this.jig;
      }
    }
    if (this.parked && this.life - this.age > this.out) return true;
    this.show(calm);
    this.parked = this.down && this.age >= this.pop && this.jig === 0 && this.grow === 0 && this.swell === 1 && !this.run;
    return true;
  }

  private play(): boolean {
    const run = this.run!;
    let i = Math.floor(this.age * this.fps);
    if (i >= run.length) {
      if (!this.loop) return false;
      i %= run.length;
    }
    if (i !== this.frame) {
      this.frame = i;
      this.setCell(run[i]!);
    }
    return true;
  }

  private fly(dt: number): void {
    if (this.glide > 0) {
      const t = Math.min(1, this.age / this.glide);
      const e = t * (2 - t) - this.slid;
      this.slid += e;
      this.x += this.gx * e;
      this.y += this.gy * e;
      this.rot += this.spin * dt;
      return;
    }
    this.vy += this.g * dt;
    if (this.drag > 0) {
      const k = 1 / (1 + this.drag * dt);
      this.vx *= k;
      this.vy *= k;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.rot += this.spin * dt;
    if (this.y < this.floor || this.vy <= 0) return;
    this.y = this.floor;
    if (this.bounce > 0 && this.vy > 90) {
      this.vy *= -this.bounce;
      this.vx *= 0.55;
      this.spin *= 0.6;
      this.bounce *= 0.55;
      return;
    }
    this.down = true;
    this.vx = this.vy = this.spin = this.flutter = 0;
    this.life = this.rest > 0 ? this.age + this.rest : Math.min(this.life, this.age + this.out);
  }

  private show(calm: boolean): void {
    const { sprite, cell } = this;
    let k = this.size;
    let kx = this.sx;
    let { alpha } = this;
    if (this.grow !== 0) k *= Math.max(0, 1 + this.grow * this.age);
    if (this.swell !== 1) k *= 1 + (this.swell - 1) * (1 - (1 - Math.min(1, this.age / this.life)) ** 3);
    if (this.age < this.pop && !calm) k *= popCurve(this.age / this.pop);
    const left = this.owner ? Infinity : this.life - this.age;
    if (left < this.out && this.exit !== 'cut') {
      const t = left / this.out;
      if (this.exit === 'fade') alpha *= t;
      else if (this.exit === 'flip') kx *= t;
      else k *= t * (2 - t);
    }
    if (this.flutter !== 0) kx *= Math.cos(this.phase + this.age * this.flutter);
    const { s } = cell;
    sprite.position.set(this.x, this.y);
    sprite.rotation = this.dir * (this.rot + this.jigged + cell.turn);
    sprite.scale.set(this.dir * cell.flip * k * kx * s, k * this.sy * s);
    if (sprite.alpha !== alpha) sprite.alpha = alpha;
  }
}

/** Position affichée d'une unité, null si elle n'est plus en scène. */
export type Locate = (id: number) => { x: number; y: number } | null;

/** Réserve de morceaux de papier, avec un plafond : au-delà, les plus anciens cèdent leur place. */
export class Bits {
  readonly back = new Container({ label: 'effets-fond' });
  readonly front = new Container({ label: 'effets-devant' });
  /** Mots, chiffres et pancartes : à part, pour que l'hôte puisse les afficher devant les barres de vie. */
  readonly signs = new Container({ label: 'signes' });
  /** Morceaux en scène au plus, et chutes laissées par terre au plus. */
  cap = 700;
  litterCap = 150;
  calm = false;
  /** Languette des traînes. */
  strip: Cell | null = null;
  private readonly layers = {} as Record<LayerName, Container>;
  private readonly live: Bit[] = [];
  private readonly free: Bit[] = [];
  private litter: Bit[] = [];
  private cursor = 0;

  constructor() {
    // Les chutes par terre ne bougent plus : à part, elles ne sont pas recomptées à chaque image.
    for (const n of BACK_LAYERS) this.back.addChild((this.layers[n] = new Container({ label: n, isRenderGroup: n === 'litter' })));
    for (const n of FRONT_LAYERS) this.front.addChild((this.layers[n] = new Container({ label: n })));
    this.signs.addChild((this.layers.talk = new Container({ label: 'talk' })));
  }

  get count(): number {
    return this.live.length;
  }
  /** Encombrement, 0..1 : les effets secondaires se font plus rares quand la scène se remplit. */
  get load(): number {
    return Math.min(1, this.live.length / this.cap);
  }
  layer(name: LayerName): Container {
    return this.layers[name];
  }

  /** Toujours une réponse : si la scène est pleine, un ancien morceau est repris. */
  add(layer: LayerName, cell: Cell, x: number, y: number, life: number): Bit {
    if (this.live.length >= this.cap) this.evict();
    const b = (this.free.pop() ?? new Bit()).reset(layer, cell, x, y, life);
    this.live.push(b);
    this.layers[layer].addChild(b.sprite);
    return b;
  }

  private evict(): void {
    const old = this.litter.shift();
    if (old) {
      this.drop(this.live.indexOf(old));
      return;
    }
    for (let n = this.live.length; n > 0; n--) {
      this.cursor = (this.cursor + 1) % this.live.length;
      if (!this.live[this.cursor]!.owner) {
        this.drop(this.cursor);
        return;
      }
    }
  }

  private drop(i: number): void {
    const b = this.live[i];
    if (!b) return;
    const last = this.live.pop()!;
    if (last !== b) this.live[i] = last;
    b.sprite.removeFromParent();
    this.free.push(b);
  }

  update(dt: number, locate: Locate): void {
    const { live } = this;
    for (let i = 0; i < live.length; ) {
      const b = live[i]!;
      if (b.follow >= 0) {
        const p = locate(b.follow);
        if (p) {
          b.x = p.x + b.ox;
          b.y = p.y + b.oy;
        } else if (!b.owner) b.end();
      }
      const landed = b.down;
      const { x, y } = b;
      if (!b.step(dt, this.calm)) {
        if (b.down) this.litter = this.litter.filter((o) => o !== b);
        this.drop(i);
        continue;
      }
      if (b.down && !landed) this.settle(b);
      if (b.trail >= 0) this.sow(b, x, y);
      i++;
    }
  }

  /** Sème des languettes de papier derrière un morceau qui file. */
  private sow(b: Bit, x: number, y: number): void {
    const dx = b.x - x;
    const dy = b.y - y;
    b.walked += Math.hypot(dx, dy);
    if (b.walked < 26 || !this.strip || b.down) return;
    b.walked = 0;
    const s = this.add('shot', this.strip, x, y, 0.2);
    s.rot = Math.atan2(dy, dx);
    s.size = 0.6;
    s.tint = b.trail;
    s.out = 0.16;
  }

  /** Un morceau tombé passe sous les pieds des troupes. */
  private settle(b: Bit): void {
    if (b.rest <= 0) return;
    b.sy *= 0.68;
    b.parked = false;
    this.layers.litter.addChild(b.sprite);
    this.litter.push(b);
    if (this.litter.length > this.litterCap) this.litter.shift()!.end(0.3);
  }

  clear(): void {
    while (this.live.length > 0) this.drop(this.live.length - 1);
    this.litter = [];
    // Une partie très chargée ne laisse pas sa réserve entière à la suivante.
    for (const b of this.free.splice(200)) b.sprite.destroy();
  }
}
