import { LANE_DEPTH, UNITS, type AgeId, type SimEvent } from '../../sim/index';
import { groundY } from '../contracts';
import type { Beams } from './beams';
import type { Bit, LayerName } from './bits';
import type { Blasts } from './blasts';
import type { Fx } from './context';
import type { Impacts } from './impacts';
import { between, clamp, lerp, maybe, wide } from './random';
import { TINT, clap, crackle, debris, decal, dust, explosion, flatness, lay, ring, scraps, sparkle, sparks, splotch, star, thud, volutes } from './recipes';
import type { Cell } from './sheets';
import type { Shots } from './shots';
import type { Skills } from './skills';
import { CRATE } from './statuses';

type PowerEvent = Extract<SimEvent, { k: 'power' }>;
type HitEvent = Extract<SimEvent, { k: 'powerHit' }>;

/** Outils d'un numéro : tout ce qu'un pouvoir peut appeler. */
interface Crew {
  readonly c: Fx;
  readonly shots: Shots;
  readonly impacts: Impacts;
  readonly blasts: Blasts;
  readonly beams: Beams;
  readonly skills: Skills;
}

const MID = LANE_DEPTH / 2;
const at = (e: { y: number }): number => groundY(e.y);

/**
 * Nom du numéro. L'impact annonce tantôt l'identifiant du pouvoir (« undead_reap »), tantôt la zone créée (« swamp »),
 * tantôt l'unité larguée (« machines_sentinel ») : les trois se ramènent à la même clé.
 */
export function actOf(power: string): string {
  if (power in UNITS) return 'drop';
  const name = power.split('_').at(-1)!;
  return name === 'ambush' || name === 'colossus' ? 'drop' : name;
}

/**
 * Un pouvoir est un numéro de théâtre : une annonce au sol, puis un spectacle calé sur l'horloge de la simulation
 * (en ticks). Accéléré, ralenti ou en pause, chaque objet touche le sol à l'instant où la simulation blesse.
 */
abstract class Show {
  protected readonly props: Bit[] = [];
  protected readonly c: Fx;
  readonly player: number;
  readonly power: string;
  readonly age: AgeId;
  readonly x: number;
  readonly r: number;
  readonly dir: 1 | -1;
  /** Ticks du début, du premier impact et de la fin. */
  readonly from: number;
  readonly start: number;
  end: number;
  protected readonly floor = groundY(MID);

  constructor(protected readonly crew: Crew, e: PowerEvent) {
    const { c } = crew;
    this.c = c;
    this.player = e.player;
    this.power = e.power;
    this.age = e.age;
    this.x = e.x;
    this.r = e.r;
    this.dir = e.player >= 0 && c.state.players[e.player]?.team === 1 ? -1 : 1;
    this.from = c.state.tick;
    this.start = this.from + Math.round(e.delay * 20);
    this.end = this.start + 6;
  }

  protected hold(layer: LayerName, cell: Cell, x: number, y: number, width: number): Bit {
    const b = this.c.bits.add(layer, cell, x, y, 1).fit(width);
    b.owner = this;
    b.pop = 0.16;
    this.props.push(b);
    return b;
  }

  /** Fil de marionnette, du haut de l'image jusqu'à l'accessoire. */
  protected thread(): Bit {
    const b = this.hold('shot', this.c.sheets.piece.thread, this.x, -4000, this.c.sheets.piece.thread.w);
    b.pop = 0;
    return b;
  }
  protected pull(b: Bit, x: number, y: number): void {
    b.x = x;
    b.y = y;
    b.sy = Math.max(0.1, (y - this.c.top + 60) / 64);
  }

  /** Hauteur d'un accessoire suspendu : toujours dans l'image, quel que soit le zoom. */
  protected altitude(share: number, max: number): number {
    return clamp((this.floor - this.c.top) * share, 170, max);
  }

  abstract update(dt: number): void;
  hit(_e: HitEvent): void {}
  /** Écart entre cet impact et celui que le numéro attend : deux alliés jouent parfois le même au même moment. */
  miss(e: HitEvent): number {
    return Math.abs(e.x - this.x);
  }
  close(): void {
    for (const b of this.props) if (b.owner === this) b.end(0.2);
  }
}

/* ───────── Annonce ───────── */

/** Cible de papier déroulée au sol, avec un anneau à la couleur du joueur qui se resserre jusqu'à l'impact. */
class Target {
  private readonly disc: Bit;
  private readonly rim: Bit;
  private readonly count: Bit;

  constructor(private readonly c: Fx, private readonly e: PowerEvent, private readonly start: number, private readonly until: number, kind: 'harm' | 'help' | 'none') {
    const y = groundY(MID);
    const { piece, sheet } = c.sheets;
    const flat = (cell: Cell, width: number): Bit => {
      const b = c.bits.add('mark', cell, e.x, y, 1).fit(width);
      b.owner = this;
      b.pop = 0.2;
      return b;
    };
    this.disc = flat(kind === 'help' ? sheet.fx_ground[5]! : piece.target, e.r * 1.86);
    if (kind === 'help') lay(this.disc);
    this.disc.alpha = kind === 'none' ? 0 : 0.88;
    this.disc.jig = kind === 'help' ? 0 : 0.012;
    this.rim = flat(piece.ring, e.r * 2.08);
    this.count = flat(piece.ring, e.r * 2.08);
    if (kind !== 'help') this.disc.sy = flatness(e.r);
    for (const b of [this.rim, this.count]) {
      b.sy = flatness(e.r);
      b.tint = e.player >= 0 ? c.color(e.player) : TINT.cream;
    }
  }

  /** Renvoie false quand l'annonce est finie. */
  update(): boolean {
    const { now } = this.c;
    const left = clamp((this.start - now) / Math.max(1, this.e.delay * 20), 0, 1);
    if (this.count.owner === this) this.count.fit(this.e.r * 2.08 * lerp(0.12, 1, left));
    if (now >= this.start && this.disc.owner === this) {
      this.disc.end(0.22, 'fade');
      this.count.end(0.05, 'cut');
    }
    if (now < this.until) return true;
    this.close();
    return false;
  }

  close(): void {
    for (const b of [this.disc, this.rim, this.count]) if (b.owner === this) b.end(0.25, 'fade');
  }
}

/* ───────── Frappes ───────── */

interface Drop {
  at: number;
  x: number;
  y: number;
  body: Bit | null;
  shade: Bit | null;
  tail: Bit | null;
  walked: number;
  done: boolean;
}
interface DropLook {
  cell: Cell;
  width: number;
  /** Ticks de chute, et décalage du point de départ. */
  fall: number;
  dx: number;
  dy: number;
  spin: number;
  trail: 'fire' | 'smoke' | 'strips' | 'none';
  /** Serpentin accroché derrière, et sa couleur. */
  streamer?: number;
}

/** Ce qui tombe du ciel : météores, flèches enflammées, rochers, bombes. */
class Strike extends Show {
  protected readonly drops: Drop[];
  protected readonly look: DropLook;

  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    const { c } = this;
    this.drops = c.state.scheduled
      .filter((s) => s.k === 'strike' && s.owner === e.player && s.b === e.power && s.at >= this.start - 1)
      .map((s) => ({ at: s.at, x: s.x, y: s.y, body: null, shade: null, tail: null, walked: 0, done: false }))
      .sort((a, b) => a.at - b.at);
    this.end = (this.drops.at(-1)?.at ?? this.start) + 4;
    this.look = this.choose(e.power === 'storm' ? 0 : e.age);
  }

  private choose(age: AgeId): DropLook {
    const { sheet, icon, piece } = { sheet: this.c.sheets.sheet, icon: this.c.sheets.icon('explosive'), piece: this.c.sheets.piece };
    const { dir } = this;
    switch (age) {
      case 0:
        return { cell: sheet.power_props[0]!, width: 150, fall: 9, dx: -330 * dir, dy: -820, spin: 0, trail: 'fire', streamer: 0xff9a3c };
      case 1:
        return { cell: sheet.projectiles[17]!, width: 84, fall: 7, dx: -250 * dir, dy: -760, spin: 0, trail: 'none', streamer: TINT.orange };
      case 2:
        return { cell: sheet.projectiles[5]!, width: 124, fall: 9, dx: -120 * dir, dy: -820, spin: 5, trail: 'strips' };
      case 3:
        return { cell: icon ?? sheet.projectiles[8]!, width: 62, fall: 11, dx: -210 * dir, dy: -760, spin: 9, trail: 'smoke' };
      case 4:
        return { cell: sheet.power_props[4]!, width: 104, fall: 11, dx: -120 * dir, dy: -430, spin: 0, trail: 'none' };
      default:
        return { cell: piece.dot, width: 1, fall: 0, dx: 0, dy: 0, spin: 0, trail: 'none' };
    }
  }

  update(dt: number): void {
    const { now } = this.c;
    for (const d of this.drops) {
      if (d.done || now < d.at - this.look.fall || this.look.fall === 0) continue;
      // Impact jamais annoncé (images sautées, partie resynchronisée) : rien ne reste planté dans le décor.
      if (now > d.at + 2) this.drop(d);
      else this.fall(d, clamp(1 - (d.at - now) / this.look.fall, 0, 1), dt);
    }
  }

  /** L'objet a touché le sol : il quitte la scène. */
  private drop(d: Drop): void {
    d.done = true;
    d.body?.end(0.01, 'cut');
    d.shade?.end(0.05);
    d.tail?.end(0.12);
  }

  /** Objet qui devait tomber ici, et maintenant. */
  private due(e: HitEvent): Drop | undefined {
    return this.drops.find((o) => !o.done && o.at <= this.c.state.tick && Math.abs(o.x - e.x) < 2);
  }

  override miss(e: HitEvent): number {
    return this.due(e) ? 0 : Infinity;
  }

  private fall(d: Drop, u: number, dt: number): void {
    const { c, look } = this;
    const floor = groundY(d.y);
    if (!d.body) {
      d.shade = this.hold('mark', c.sheets.piece.shade, d.x, floor, 40);
      if (look.streamer !== undefined) {
        d.tail = this.hold('shot', c.sheets.piece.tape, d.x + look.dx, floor + look.dy, 120);
        d.tail.pop = 0;
        d.tail.tint = look.streamer;
        d.tail.sy = look.width / 95;
      }
      d.body = this.hold('shot', look.cell, d.x + look.dx, floor + look.dy, look.width);
      d.body.pop = 0;
      d.body.jig = 0.03;
    }
    const b = d.body;
    // Accélère en tombant, mais jamais immobile au départ.
    const k = 1 - (u * 0.45 + u * u * 0.55);
    const ox = b.x;
    const oy = b.y;
    b.x = d.x + look.dx * k;
    b.y = floor - 14 + look.dy * k;
    b.dir = look.dx <= 0 ? 1 : -1;
    if (look.spin > 0) b.rot += look.spin * dt;
    else b.rot = Math.atan2(-look.dy, Math.abs(look.dx));
    d.shade!.fit(lerp(24, look.width * 0.95, u)).alpha = lerp(0.3, 1, u);
    if (d.tail) {
      const back = look.width * 0.3;
      d.tail.dir = b.dir;
      d.tail.rot = b.rot;
      d.tail.x = b.x - Math.cos(b.rot) * back * b.dir;
      d.tail.y = b.y - Math.sin(b.rot) * back;
      d.tail.sx = Math.min(1.7, u * 6);
    }
    d.walked += Math.hypot(b.x - ox, b.y - oy);
    const step = 34 / Math.max(0.4, c.tier.density * (1 - 0.6 * c.bits.load));
    while (d.walked > step && look.trail !== 'none') {
      d.walked -= step;
      this.trail(b.x + wide(10), b.y - look.width * 0.24, b);
    }
  }

  private trail(x: number, y: number, body: Bit): void {
    const { c, look } = this;
    if (look.trail === 'strips') {
      const s = c.bits.add('air', c.sheets.piece.strip, x, y - 20, 0.24);
      s.rot = Math.atan2(-look.dy, -look.dx);
      s.tint = TINT.cream;
      s.sx = 1.4;
      s.out = 0.18;
      return;
    }
    const smoke = look.trail === 'smoke' || maybe(0.35);
    const b = c.bits.add('air', smoke ? c.sheets.piece.puffB : c.sheets.piece.tongueB, x, y, smoke ? 0.45 : 0.2);
    if (smoke) {
      b.tint = 0xb8b0b4;
      b.size = look.width / 220;
      b.grow = 1.2;
      b.rot = wide(3);
    } else {
      b.dir = body.dir === 1 ? -1 : 1;
      b.rot = -body.rot;
      b.size = look.width / 190;
    }
    b.vy = -30;
    b.out = b.life * 0.7;
  }

  override hit(e: HitEvent): void {
    const d = this.due(e);
    if (d) this.drop(d);
    this.land(e);
  }

  protected land(e: HitEvent): void {
    strikeLand(this.crew, e, this.power === 'storm' ? 0 : this.age, this.dir);
  }
}

/** Impact d'une frappe, avec ou sans l'annonce qui le précède (retour en cours de partie). */
function strikeLand({ c, shots, blasts }: Crew, e: HitEvent, age: AgeId, dir: 1 | -1): void {
  const floor = at(e);
  const y = floor - 24;
  switch (age) {
    case 1: {
      shots.plant('arrow', e.x, floor, dir);
      // Vingt flèches : dans la cohue, leurs petits feux s'éteignent vite, ceux des troupes suffisent.
      const f = c.bits.add('air', c.sheets.sheet.fx_flames[0]!, e.x + dir * 6, floor + 4, lerp(1.5, 0.7, c.busy) * c.tier.stay).fit(lerp(34, 26, c.busy));
      f.run = [...c.sheets.sheet.fx_flames, ...c.sheets.sheet.fx_flames];
      f.fps = 10;
      f.pop = 0.12;
      f.out = 0.2;
      clap(c, star(c, 'plain'), e.x, floor - 10, e.r * 1.35, 0.17);
      sparkle(c, c.few(3), e.x, y, 20, TINT.orange, { up: 90 });
      c.words.say('tchak', e.x, y - 30, 0.8, dir);
      c.shake(0.06, e.x);
      return;
    }
    case 2:
      thud(c, e.x, floor, e.r);
      debris(c, 2 + c.few(5), e.x, y, floor, 'stone', { power: 1.1, size: 0.85, rest: 6 });
      c.words.say(['vlan', 'bam'], e.x, y - 50, 1.8, dir);
      c.shake(0.26, e.x);
      return;
    case 5: {
      blasts.orb(e.x, y, floor, e.r * 0.62);
      const s = decal(c, 'scorch', e.x, floor, e.r * 1.5, 6);
      s.dir = dir;
      sparks(c, 2 + c.few(4), e.x, floor - 8, floor, maybe(0.5) ? 1 : -1, TINT.cyan, 620);
      c.words.say('zap', e.x, y - 60, 1.5, dir);
      c.shake(0.12, e.x);
      return;
    }
    default:
      explosion(c, e.x, y, floor, e.r * (age === 4 ? 1.12 : 1), { matter: age === 0 ? 'stone' : 'card' });
      if (age === 0) debris(c, 1 + c.few(3), e.x, y, floor, 'stone', { power: 1.2, size: 0.8, rest: 6 });
      c.words.say('boum', e.x, y - 60, age === 4 ? 2.4 : 2, dir);
      c.shake(age === 4 ? 0.36 : 0.27, e.x);
  }
}

/** Frappe aérienne : un bombardier de carton traverse la scène au bout de ses ficelles. */
class Bomber extends Strike {
  private readonly plane: Bit;
  private readonly lines: Bit[];
  private readonly speed: number;
  private smoked = 0;

  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    this.lines = [this.thread(), this.thread()];
    this.plane = this.hold('shot', this.c.sheets.sheet.power_props[2]!, -9999, 0, 265);
    this.plane.dir = this.dir;
    this.plane.pop = 0;
    const [first, last] = [this.drops[0], this.drops.at(-1)];
    this.speed = first && last && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 17 * this.dir;
    this.end += 34;
    this.look.dy = -this.altitude(0.6, 430) + 40;
    this.look.dx = -this.speed * this.look.fall * 0.62;
  }

  override update(dt: number): void {
    const { c, plane } = this;
    const first = this.drops[0]?.at ?? this.start;
    // Au-dessus de chaque bombe à l'instant où elle se décroche.
    const x = (this.drops[0]?.x ?? this.x) + this.look.dx + this.speed * (c.now - first + this.look.fall);
    const y = this.floor - this.altitude(0.6, 430) + Math.sin(c.now * 0.24) * 9;
    plane.x = x;
    plane.y = y;
    plane.rot = Math.sin(c.now * 0.17) * 0.05;
    this.lines.forEach((l, i) => this.pull(l, x + (i ? 62 : -62), y - 30));
    this.smoked -= dt;
    if (this.smoked <= 0 && c.seen(x, 100)) {
      this.smoked = 0.09;
      const p = c.bits.add('air', c.sheets.piece.puffB, x - this.dir * 120, y + 10, 0.6);
      p.tint = 0xe9e3da;
      p.size = 0.36;
      p.grow = 1.4;
      p.out = 0.45;
    }
    super.update(dt);
  }
}

/** Laser orbital : un satellite descend des cintres au bout de ses fils et balaie la zone. */
class Orbital extends Strike {
  private readonly sat: Bit;
  private readonly lines: Bit[];
  private readonly beam: Bit[];
  private hissed = 0;

  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    const { c } = this;
    this.beam = (['foil', 'core'] as const).map((n) => {
      const b = this.hold('shot', c.sheets.piece[n], this.x, -9999, 128);
      b.pop = 0;
      b.rot = Math.PI / 2;
      b.tint = n === 'foil' ? c.color(e.player) : 0xffffff;
      return b;
    });
    this.lines = [this.thread(), this.thread()];
    this.sat = this.hold('shot', c.sheets.sheet.power_props[5]!, this.x, -9999, 215);
    this.sat.pop = 0;
    this.end += 16;
  }

  override update(dt: number): void {
    const { c, sat } = this;
    const [first, last] = [this.drops[0], this.drops.at(-1)];
    if (!first || !last) return;
    const high = this.altitude(0.74, 560);
    // Descente pendant l'annonce, balayage, puis on le remonte.
    const down = clamp((c.now - this.from) / Math.max(1, this.start - this.from - 5), 0, 1);
    const up = clamp((c.now - last.at - 4) / 11, 0, 1);
    const out = (1 - down * (2 - down)) + up * up;
    const u = clamp((c.now - first.at) / Math.max(1, last.at - first.at), 0, 1);
    const x = lerp(first.x, last.x, u);
    sat.x = x;
    sat.y = this.floor - high - out * (this.floor - high - c.top + 260);
    sat.rot = Math.sin(c.now * 0.13) * 0.045;
    this.lines.forEach((l, i) => this.pull(l, x + (i ? 40 : -40), sat.y - 26));
    const on = c.now >= first.at - 1 && c.now <= last.at + 3;
    const lens = sat.y + 82;
    this.beam.forEach((b, i) => {
      b.x = x;
      b.y = lens;
      b.sx = (this.floor - lens + 10) / 128;
      b.sy = on ? (i ? 1.05 : 2.5) * between(0.84, 1.14) : 0;
    });
    this.hissed -= dt;
    if (this.hissed > 0) return;
    this.hissed = 0.05;
    if (on) {
      clap(c, c.sheets.piece.popCyan2, x + wide(8), this.floor - 10, between(90, 130), 0.1);
      sparks(c, c.few(3), x, this.floor - 12, this.floor + 20, maybe(0.5) ? 1 : -1, TINT.cyan, 560);
      dust(c, c.few(1), x, this.floor, { size: 0.5, up: 120, tint: 0xf1ede6 });
    } else if (c.now > this.start - 13 && c.now < this.start) {
      // L'œil s'allume : on a le temps de comprendre d'où ça va venir.
      clap(c, c.sheets.piece.popCyan, x, lens, between(40, 40 + 5 * (13 - this.start + c.now)), 0.09);
    }
  }
}

/* ───────── Pouvoirs de race ───────── */

/** Caisse sous parachute. La zone de soin prend le relais à l'arrivée. */
class Supply extends Show {
  private readonly crate: Bit;
  private readonly chute: Bit;

  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    const { c } = this;
    this.chute = this.hold('shot', c.sheets.chute, this.x, -9999, c.sheets.chute.w * CRATE);
    this.crate = this.hold('shot', c.sheets.crate, this.x, -9999, c.sheets.crate.w * CRATE);
    this.chute.pop = this.crate.pop = 0;
  }
  update(): void {
    if (this.crate.owner !== this) return;
    const { c } = this;
    const u = clamp((c.now - this.from) / Math.max(1, this.start - this.from), 0, 1);
    const sway = Math.sin(c.now * 0.42) * 0.13 * (1 - u);
    const y = this.floor - (1 - u) * Math.min(640, this.floor - c.top + 200);
    this.crate.x = this.x + Math.sin(c.now * 0.42) * 16 * (1 - u);
    this.crate.y = y;
    this.crate.rot = this.chute.rot = sway;
    this.chute.x = this.crate.x + Math.sin(sway) * this.crate.cell.h * this.crate.size;
    this.chute.y = y - Math.cos(sway) * this.crate.cell.h * this.crate.size;
  }
  override hit(e: HitEvent): void {
    const { c } = this;
    this.crate.end(0.02, 'cut');
    // La toile se dégonfle et glisse sur le côté.
    this.chute.y = this.floor - this.crate.cell.h * this.crate.size;
    this.chute.end(0.7, 'fade');
    this.chute.vx = 95 * this.dir;
    this.chute.vy = 34;
    this.chute.spin = 1.3;
    this.chute.grow = -0.5;
    dust(c, 3 + c.few(5), e.x, this.floor, { spread: 190, up: 90, size: 0.62 });
    ring(c, e.x, this.floor, 40, e.r, 0.36, TINT.gold, { flat: true });
    sparkle(c, 3 + c.few(6), e.x, this.floor - 60, 60, TINT.gold, { up: 140, size: 0.7, life: 0.6 });
    c.words.say('pouf', e.x, this.floor - 120, 2, this.dir);
    c.shake(0.1, e.x);
  }
}

/** Un buisson aux yeux méchants, puis cinq volontaires. */
class Ambush extends Show {
  private readonly bush: Bit;
  private rustled = 0;

  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    this.bush = this.hold('behind', this.c.sheets.sheet.power_props[6]!, this.x, groundY(LANE_DEPTH * 0.3), 205);
    this.bush.jig = 0.045;
    this.end = this.start + 22;
  }
  update(dt: number): void {
    this.rustled -= dt;
    if (this.rustled > 0 || this.c.now > this.start + 14) return;
    this.rustled = 0.12;
    this.leaves(1 + this.c.few(1), this.x + wide(70), this.bush.y - 70, 200);
  }
  private leaves(n: number, x: number, y: number, speed: number): void {
    scraps(this.c, n, x, y, this.floor, { tints: [TINT.green, 0x6fae3c, 0x2f6b32], speed, size: 1, rest: 3, shapes: ['leaf'] });
  }
  override hit(e: HitEvent): void {
    const { c } = this;
    this.leaves(2 + c.few(4), e.x, at(e) - 50, 420);
    dust(c, 1 + c.few(2), e.x, at(e), { size: 0.5 });
    clap(c, star(c, 'plain'), e.x, at(e) - 50, 78, 0.18);
    c.words.say('bam', e.x, at(e) - 120, 1.5, this.dir);
  }
}

/** Une énorme goutte tombe et s'étale : la zone de marais fait le reste. */
class Swamp extends Show {
  private readonly glob: Bit;
  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    this.glob = this.hold('shot', this.c.sheets.sheet.projectiles[14]!, this.x, -9999, 190);
    this.glob.rot = Math.PI / 2;
    this.glob.jig = 0.05;
    this.glob.pop = 0;
  }
  update(): void {
    if (this.glob.owner !== this) return;
    const u = clamp(1 - (this.start - this.c.now) / 10, 0, 1);
    this.glob.y = this.floor - 40 - (1 - u * u) * (this.floor - this.c.top + 160);
  }
  override hit(e: HitEvent): void {
    const { c } = this;
    this.glob.end(0.01, 'cut');
    splotch(c, e.x, this.floor - 50, this.floor, 120, { puddle: false });
    for (const s of [-1, 1]) splotch(c, e.x + s * e.r * 0.5, this.floor - 20, this.floor, 58, { puddle: false });
    ring(c, e.x, this.floor, 40, e.r, 0.34, TINT.lime, { flat: true });
    c.words.say('splotch', e.x, this.floor - 140, 3, this.dir);
    c.shake(0.18, e.x);
  }
}

/** Le troupeau traverse le couloir : un rang derrière les troupes, un devant. */
class Stampede extends Show {
  private readonly herds: { b: Bit; lag: number; y: number }[];
  private readonly first: number;
  private readonly speed: number;
  private dusted = 0;

  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    const run = this.c.sheets.sheet.power_stampede;
    this.first = this.x - this.dir * this.r;
    // 58 px-monde tous les 3 ticks, sur 16 étapes : le rythme de la simulation.
    this.speed = (this.dir * 58) / 3;
    this.end = this.start + 45 + 10;
    this.herds = ([['behind', 0.8, 120, 22], ['shot', 1.02, 0, LANE_DEPTH * 0.86]] as const).map(([layer, k, lag, y], i) => {
      const b = this.hold(layer, run[0]!, -9999, groundY(y), run[0]!.w * k);
      b.run = i ? run : [...run.slice(2), ...run.slice(0, 2)];
      b.fps = 11;
      b.loop = true;
      b.dir = this.dir;
      b.pop = 0;
      return { b, lag, y };
    });
  }
  private at(): number {
    return this.first + this.speed * (this.c.now - this.start) - this.dir * 60;
  }
  override miss(e: HitEvent): number {
    return Math.abs(e.x - this.first - this.speed * (this.c.state.tick - this.start));
  }
  update(dt: number): void {
    const { c } = this;
    const x = this.at();
    for (const { b, lag, y } of this.herds) {
      b.x = x - this.dir * lag;
      b.y = groundY(y) - Math.abs(Math.sin(c.now * 0.55 + lag)) * 13;
      b.rot = Math.sin(c.now * 0.55 + lag) * 0.035;
      // Il entre et sort dans un nuage : fondu court aux deux bouts.
      b.alpha = clamp(Math.min((c.now - this.start + 15) / 5, (this.end - c.now) / 7), 0, 1);
    }
    this.dusted -= dt;
    if (this.dusted > 0 || c.now < this.start - 15) return;
    this.dusted = 0.055;
    for (const { b, y } of this.herds) {
      dust(c, 1 + c.few(2), b.x - this.dir * between(20, 190), groundY(y), { dir: -this.dir as 1 | -1, spread: 150, up: 120, size: 0.8, layer: b.layer });
    }
    if (c.few(2) > 0) scraps(c, 1, x - this.dir * 100, this.floor, this.floor + 30, { tints: [TINT.kraft, TINT.sand], speed: 380, rest: 3 });
  }
  override hit(e: HitEvent): void {
    const { c } = this;
    c.shake(0.15, e.x);
    if (Math.abs(e.x - this.first) < 1) c.words.say('vlan', e.x + this.dir * 120, this.floor - 190, 3, this.dir);
    else c.words.say(['bam', 'boum'], e.x + this.dir * 60, this.floor - 170, 1.2, this.dir);
  }
}

/** Surtension : la charge se concentre, puis la foudre tombe des cintres. */
class Surge extends Show {
  private sparked = 0;
  update(dt: number): void {
    const { c } = this;
    this.sparked -= dt;
    if (this.sparked > 0 || c.now > this.start) return;
    this.sparked = 0.07;
    const u = clamp((c.now - this.from) / Math.max(1, this.start - this.from), 0, 1);
    crackle(c, 1 + c.few(1 + 2 * u), this.x, this.floor - 40, lerp(this.r * 0.9, 26, u), 0.02);
    clap(c, c.sheets.piece.popCyan, this.x, this.floor - 40, lerp(24, 92, u), 0.08);
  }
  override hit(e: HitEvent): void {
    const { c } = this;
    for (const [dx, thick] of [[-0.55, 1.6], [0.05, 2.5], [0.6, 1.6]] as const) {
      this.crew.beams.lightning(e.x + dx * e.r * 0.5 + wide(30), c.top - 40, e.x + dx * e.r, this.floor + wide(20), thick);
    }
    clap(c, c.sheets.piece.rays, e.x, this.floor - 50, e.r * 2.2, 0.2, 'air').tint = 0xc8f7ff;
    c.words.say('zap', e.x, this.floor - 150, 3, this.dir);
    c.shake(0.3, e.x);
    c.flash('#bdf3ff', 0.22, 90, e.x);
  }
}

/** Livraison Colosse : la capsule s'écrase, puis se replie pour laisser sortir la sentinelle. */
class Colossus extends Show {
  private readonly pod: Bit;
  private readonly shade: Bit;
  private burnt = 0;
  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    this.shade = this.hold('mark', this.c.sheets.piece.shade, this.x, this.floor, 60);
    this.pod = this.hold('shot', this.c.sheets.sheet.power_props[3]!, this.x, -9999, 190);
    this.pod.pop = 0;
    this.pod.jig = 0.02;
  }
  update(dt: number): void {
    if (this.pod.owner !== this) return;
    const { c } = this;
    const u = clamp(1 - (this.start - c.now) / 13, 0, 1);
    this.pod.y = this.floor - 110 - (1 - u) * (this.floor - this.c.top + 160);
    this.shade.fit(lerp(60, 210, u));
    this.burnt -= dt;
    if (u === 0 || this.burnt > 0) return;
    this.burnt = 0.035;
    volutes(c, 1, this.x + wide(24), this.pod.y - 90, 44, { from: 2, up: 40, push: 0.4 });
  }
  override hit(e: HitEvent): void {
    const { c } = this;
    this.shade.end(0.1);
    this.pod.y = this.floor - 74;
    this.pod.end(0.85, 'flip');
    this.pod.out = 0.2;
    thud(c, e.x, this.floor, 128);
    explosion(c, e.x, this.floor - 30, this.floor, 104, { matter: 'metal', scorch: false });
    decal(c, 'crater', e.x, this.floor, 300, 12);
    c.words.say('boum', e.x, this.floor - 190, 3, this.dir);
    c.shake(0.55, e.x);
    c.flash('#fff3c4', 0.2, 80, e.x);
  }
}

/** Réveil des troupes : la terre s'ouvre, des mains sortent. */
class Raise extends Show {
  private seeped = 0;
  update(dt: number): void {
    const { c } = this;
    this.seeped -= dt;
    if (this.seeped > 0 || c.now > this.start) return;
    this.seeped = 0.09;
    const x = this.x + wide(this.r * 0.8);
    dust(c, 1, x, this.floor + wide(40), { tint: TINT.ghost, size: 0.4, up: 130, spread: 30 });
  }
  override hit(e: HitEvent): void {
    const { c } = this;
    for (const d of [0, 0.1]) ring(c, e.x, this.floor, 40, e.r, 0.5, TINT.ghost, { flat: true, delay: d });
    clap(c, c.sheets.piece.popSoul, e.x, this.floor - 40, 150, 0.28);
    decal(c, 'cracks', e.x, this.floor, e.r * 1.6, 8);
    const n = 2 + c.few(3);
    for (let i = 0; i < n; i++) this.crew.skills.hand(e.x + ((i + 0.5) / n - 0.5) * e.r * 1.7 + wide(16), groundY(between(14, LANE_DEPTH - 14)), between(74, 104), i * 0.05);
    c.words.say('crac', e.x, this.floor - 130, 2.6, this.dir);
    c.shake(0.22, e.x);
  }
}

/** La Faucheuse passe : elle surgit de la brume, prend son élan et balaie toute la zone. */
class Reaper extends Show {
  private readonly body: Bit;
  private hitAt = -1;
  constructor(crew: Crew, e: PowerEvent) {
    super(crew, e);
    const { c } = this;
    const cell = c.sheets.sheet.power_reaper[0]!;
    this.body = this.hold('shot', cell, this.x - this.dir * (this.r * 0.55 + 40), this.floor + 34, cell.w * 0.8);
    this.body.dir = this.dir;
    this.body.pop = 0.22;
    volutes(c, 2 + c.few(4), this.body.x, this.floor - 40, 110, { from: 0, up: 50, tint: 0xb7a6cc });
    this.end = this.start + 20;
  }
  update(): void {
    const { c, body } = this;
    if (body.owner !== this) return;
    // Armement lent vers l'arrière, coup sec, puis elle accompagne la lame.
    const swing = (c.now - this.start + 1.6) / 3.2;
    const wind = clamp((c.now - this.from - 5) / Math.max(1, this.start - this.from - 7), 0, 1);
    body.rot = swing <= 0 ? -0.34 * wind * (2 - wind) : lerp(-0.34, 0.42, clamp(swing, 0, 1)) - 0.12 * clamp((swing - 1) / 2, 0, 1);
    body.x = this.x - this.dir * (this.r * 0.55 + 40) + this.dir * 95 * clamp(swing, 0, 1);
    if (this.hitAt >= 0 && c.now > this.hitAt + 11) body.end(0.32, 'fade');
  }
  override hit(e: HitEvent): void {
    const { c, crew } = this;
    this.hitAt = c.now;
    for (const [k, delay, i] of [[2.5, 0, 0], [2, 0.05, 5]] as const) {
      const s = c.bits.add('pop', c.sheets.sheet.fx_slash[i]!, e.x, this.floor - 62, 0.34).fit(e.r * k);
      s.dir = this.dir;
      s.rot = -0.5;
      s.spin = 4.6;
      s.sy = 0.7;
      s.pop = 0.06;
      s.out = 0.14;
      s.delay = delay;
    }
    ring(c, e.x, this.floor, 50, e.r, 0.34, TINT.violet, { flat: true });
    for (let i = 0; i < 2 + c.few(5); i++) crew.impacts.ghost(e.x + wide(e.r), this.floor - between(30, 90), between(30, 52), i * 0.05);
    dust(c, 3 + c.few(6), e.x, this.floor, { spread: e.r * 1.8, tint: 0xb7a6cc, size: 0.7 });
    c.words.say('tchak', e.x + this.dir * 40, this.floor - 190, 3, this.dir);
    c.shake(0.3, e.x);
    c.slowmo(0.4, 220, e.x, 12);
  }
}

/* ───────── Régie ───────── */

/** Ce que promet l'annonce au sol, selon le pouvoir. */
const TARGET: Record<string, 'harm' | 'help' | 'none'> = { supply: 'help', ambush: 'none', raise: 'none', swamp: 'harm' };

export class Powers {
  private shows: Show[] = [];
  private targets: Target[] = [];

  constructor(private readonly crew: Crew) {}

  get count(): number {
    return this.shows.length + this.targets.length;
  }

  announce(e: PowerEvent): void {
    const show = this.make(e);
    this.shows.push(show);
    const kind = e.power.split('_')[1] ?? 'strike';
    this.targets.push(new Target(this.crew.c, e, show.start, kind === 'strike' || kind === 'stampede' ? show.end - 8 : show.start + 4, TARGET[kind] ?? 'harm'));
  }

  private make(e: PowerEvent): Show {
    const { crew } = this;
    switch (e.power.split('_')[1]) {
      case 'supply': return new Supply(crew, e);
      case 'ambush': return new Ambush(crew, e);
      case 'swamp': return new Swamp(crew, e);
      case 'stampede': return new Stampede(crew, e);
      case 'emp': return new Surge(crew, e);
      case 'colossus': return new Colossus(crew, e);
      case 'raise': return new Raise(crew, e);
      case 'reap': return new Reaper(crew, e);
      default: return e.power === 'storm' || e.age < 4 ? new Strike(crew, e) : e.age === 4 ? new Bomber(crew, e) : new Orbital(crew, e);
    }
  }

  hit(e: HitEvent): void {
    // Le numéro du même nom qui attend cet impact ; sans annonce (reprise en cours de partie), on montre au moins l'impact.
    const { players } = this.crew.c.state;
    let show: Show | null = null;
    let least = Infinity;
    for (const s of this.shows) {
      if (actOf(s.power) !== actOf(e.power) || (s.player >= 0 && players[s.player]?.team !== e.team)) continue;
      const miss = s.miss(e);
      if (show && miss >= least) continue;
      show = s;
      least = miss;
    }
    if (show) show.hit(e);
    else if (e.power === 'storm' || actOf(e.power) === 'strike') strikeLand(this.crew, e, e.power === 'storm' ? 0 : e.age, e.team === 0 ? 1 : -1);
    else ring(this.crew.c, e.x, at(e), e.r * 0.3, e.r, 0.4, TINT.cream, { flat: true });
  }

  update(dt: number): void {
    const { now } = this.crew.c;
    if (this.shows.length > 0) {
      for (const s of this.shows) {
        s.update(dt);
        if (now > s.end) s.close();
      }
      this.shows = this.shows.filter((s) => now <= s.end);
    }
    if (this.targets.length > 0) this.targets = this.targets.filter((t) => t.update());
  }

  clear(): void {
    this.shows = [];
    this.targets = [];
  }
}
