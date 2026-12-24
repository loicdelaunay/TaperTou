import type { SimEvent } from '../../sim/index';
import { groundY } from '../contracts';
import type { Beams } from './beams';
import type { Fx, Point } from './context';
import type { Impacts } from './impacts';
import { between, clamp, wide } from './random';
import { FLAT, TINT, clap, crackle, dust, ring, rise, scraps, sparkle, sparks, spikes, splotch, star, volutes } from './recipes';
import type { Shots } from './shots';

type SkillEvent = Extract<SimEvent, { k: 'skill' }>;

/** Compétences : un signe court et clair pour chacune, au moment où elle prend effet. */
export class Skills {
  private readonly a: Point = { x: 0, y: 0 };
  private readonly b: Point = { x: 0, y: 0 };
  /** Troupes en pleine charge : elles soulèvent la poussière tant qu'elles courent. */
  private readonly dashing = new Map<number, number>();

  constructor(private readonly c: Fx, private readonly shots: Shots, private readonly impacts: Impacts, private readonly beams: Beams) {}

  play(e: SkillEvent): void {
    const { c, a, b } = this;
    if (!c.seen(e.x) && !c.seen(e.tx)) return;
    const t = c.tracks.get(e.unit);
    if (!c.spot(e.unit, 0.55, a)) {
      a.x = e.x;
      a.y = groundY(e.y) - 60;
    }
    const h = t?.height ?? 120;
    const head = a.y - h * 0.5;
    const floor = groundY(e.y);
    const aim = groundY(e.ty);
    const dir = e.tx >= e.x ? 1 : -1;
    const face = t?.unit.face ?? dir;
    const { piece, sheet } = c.sheets;
    // Point visé : la cible de la troupe si elle en a une, sinon l'endroit donné.
    const foe = t?.unit.tk === 1 && c.spot(t.unit.tid, 0.5, b);
    if (!foe || Math.abs(b.x - e.tx) > 60) {
      b.x = e.tx;
      b.y = aim - 50;
    }
    switch (e.skill) {
      case 'charge':
        this.dashing.set(e.unit, 0);
        dust(c, 3 + c.few(4), e.x, floor, { dir: -dir as 1 | -1, spread: 190, size: 0.6, up: 90 });
        this.streaks(a.x - dir * 20, a.y, dir, h, 4);
        return;
      case 'leap':
        this.dashing.set(e.unit, 0);
        dust(c, 3 + c.few(4), e.x, floor, { spread: 150, size: 0.55, up: 60 });
        ring(c, e.x, floor, 14, 60, 0.22, TINT.cream, { flat: true });
        return;
      case 'bash': {
        clap(c, star(c, 'loud'), b.x, b.y - 18, 96, 0.24);
        for (let i = 0; i < 3; i++) rise(c, piece.star5, b.x + (i - 1) * 20, b.y - 40, 22, { tint: TINT.gold, up: 90, delay: i * 0.03, life: 0.5, tilt: 0.6 });
        c.words.say('bing', b.x, b.y - 90, 1.5, dir);
        return;
      }
      case 'cleave':
        for (const [k, delay] of [[2.3, 0], [1.7, 0.045]] as const) {
          const s = c.bits.add('pop', sheet.fx_slash[delay ? 4 : 0]!, e.x + face * e.r * 0.12, a.y + h * 0.08, 0.24).fit(e.r * k);
          s.dir = face;
          s.rot = -1;
          s.spin = 8.5;
          s.pop = 0.05;
          s.out = 0.09;
          s.delay = delay;
        }
        dust(c, 1 + c.few(4), e.x + face * e.r * 0.6, floor, { dir: face, spread: e.r * 1.6, size: 0.45 });
        return;
      case 'execute': {
        // La lame tombe de haut.
        const s = c.bits.add('pop', sheet.fx_slash[1]!, b.x, b.y, 0.26).fit(170);
        s.dir = dir;
        s.rot = -1.5;
        s.spin = 9;
        s.pop = 0.05;
        s.out = 0.1;
        const skull = c.bits.add('air', sheet.fx_magic[7]!, b.x, b.y - 30, 0.6).fit(92);
        skull.pop = 0.1;
        skull.vy = -60;
        skull.exit = 'fade';
        skull.out = 0.3;
        c.words.say('tchak', b.x, b.y - 70, 2.1, dir);
        return;
      }
      case 'volley':
        spikes(c, 5, a.x + face * 26, a.y, 14, 44, TINT.cream, { dir: face, spread: 0.8, life: 0.16 });
        return;
      case 'aimed':
        this.sight(a.x + face * 20, a.y, b.x, b.y);
        this.lock(b.x, b.y);
        return;
      case 'mark':
        this.lock(b.x, b.y);
        return;
      case 'grenade':
      case 'barrage': {
        const r = c.bits.add('mark', piece.ring, e.tx, aim, 0.5).fit(e.r * 2.6);
        r.sy = FLAT;
        r.grow = -0.5;
        r.tint = t ? c.color(t.owner) : TINT.red;
        r.alpha = 0.7;
        r.exit = 'fade';
        r.out = 0.2;
        return;
      }
      case 'heal':
        this.leaves(a.x, a.y, h);
        ring(c, e.x, floor, 16, 70, 0.4, 0x8fdc6a, { flat: true });
        return;
      case 'repair': {
        const g = clap(c, sheet.fx_debris[3]!, e.tx, aim - 60, 58, 0.5);
        g.spin = 9;
        g.jig = 0;
        sparks(c, 2 + c.few(4), e.tx, aim - 50, aim, dir, TINT.gold, 360);
        sparkle(c, c.few(3), e.tx, aim - 60, 30, TINT.gold);
        return;
      }
      case 'warcry':
        for (let i = 0; i < 3; i++) ring(c, e.x, floor, 26, e.r, 0.42, i % 2 ? TINT.cream : TINT.orange, { flat: true, delay: i * 0.08, alpha: 0.85 });
        clap(c, piece.rays, a.x + face * 14, head + 14, h * 1.5, 0.34, 'air').tint = 0xffc27a;
        spikes(c, 5, a.x + face * 30, head + 18, 10, 46, TINT.orange, { dir: face, spread: 0.8, life: 0.24 });
        return;
      case 'taunt': {
        const v = rise(c, sheet.fx_magic[12]!, a.x + face * 16, head - 14, 62, { up: 26, life: 0.75 });
        v.jig = 0.16;
        ring(c, e.x, floor, 30, e.r, 0.38, TINT.red, { flat: true });
        spikes(c, 3 + c.few(5), a.x, head + 6, 34, 34, TINT.red, { life: 0.22 });
        return;
      }
      case 'flame':
        this.shots.mouth({ src: e.unit, player: -1, socket: -1, x: e.x, y: e.y, z: 50 }, a);
        this.beams.breath(a.x, a.y, e.tx, aim - 34, aim);
        return;
      case 'net': {
        const n = c.bits.add('shot', piece.net, a.x, a.y - 10, 0.17).fit(34);
        n.gx = b.x - a.x;
        n.gy = b.y - a.y + 20;
        n.glide = 0.17;
        n.grow = 10;
        n.spin = 7;
        n.exit = 'cut';
        return;
      }
      case 'summon':
        volutes(c, 2 + c.few(3), e.x + face * 40, floor - 34, 54, { from: 1, up: 40 });
        sparkle(c, 2 + c.few(5), e.x + face * 40, floor - 44, 40, TINT.gold, { up: 90 });
        c.words.say('pouf', e.x + face * 40, floor - 110, 1, face);
        return;
      case 'barrier': {
        ring(c, e.x, floor, 30, e.r, 0.4, 0x8fe0f4, { flat: true });
        const d = c.bits.add('pop', sheet.fx_magic[2]!, a.x, a.y, 0.4).fit(h * 0.7);
        d.grow = 2.4;
        d.alpha = 0.8;
        d.exit = 'fade';
        d.out = 0.26;
        return;
      }
      case 'emp':
        this.beams.lightning(a.x, a.y - h * 0.2, e.tx, aim - 40, 1.2);
        return;
      case 'smoke': {
        const n = 3 + c.few(6);
        for (let i = 0; i < n; i++) {
          const u = (i / n) * 6.28;
          volutes(c, 1, e.x + Math.cos(u) * e.r * 0.55, floor - 20 + Math.sin(u) * e.r * 0.2, 56, { from: 0, up: 24, push: 0.5, delay: i * 0.02 });
        }
        c.words.say('pouf', e.x, head - 20, 1.1, face);
        return;
      }
      case 'drain':
        this.siphon(b.x, b.y, a.x, a.y);
        return;
      case 'raise':
        clap(c, piece.popSoul, a.x, head, 76, 0.24);
        ring(c, e.x, floor, 30, e.r, 0.5, TINT.ghost, { flat: true });
        for (let i = 0; i < 1 + c.few(3); i++) this.impacts.ghost(e.x + wide(e.r * 0.6), floor - 20, 34, i * 0.07);
        return;
      case 'cloud':
        splotch(c, e.tx, aim - 24, aim, clamp(e.r * 0.5, 30, 60), { puddle: false });
        return;
      case 'blink': {
        for (const [x, y] of [[e.x, floor], [e.tx, aim]] as const) {
          volutes(c, 1 + c.few(2), x, y - h * 0.4, h * 0.34, { from: 3, up: 30, tint: 0xb9a5d6 });
          const s = clap(c, sheet.fx_magic[7]!, x, y - h * 0.5, h * 0.9, 0.26, 'air');
          s.rot = wide(0.2);
        }
        this.streaks(e.x, floor - h * 0.5, dir, h, 3);
        c.words.say('pouf', e.tx, aim - h - 10, 1, dir);
        return;
      }
      case 'overcharge':
        clap(c, piece.popCyan, a.x, a.y, h * 0.9, 0.24, 'air');
        crackle(c, 3 + c.few(4), a.x, a.y, h * 0.45, 0.3);
        dust(c, 1 + c.few(3), a.x, a.y - h * 0.2, { tint: 0xf1ede6, up: 160, spread: 60, size: 0.5 });
        c.words.say('zap', a.x, head - 16, 0.9, face);
        return;
      default:
        // 'stomp' a son explosion ; les compétences passives n'annoncent rien.
    }
  }

  /** Traits de vitesse. */
  private streaks(x: number, y: number, dir: 1 | -1, h: number, n: number): void {
    const { c } = this;
    for (let i = 0; i < n; i++) {
      const b = c.bits.add('air', c.sheets.piece.strip, x - dir * between(0, 40), y + (i / (n - 1 || 1) - 0.5) * h * 0.8, between(0.16, 0.26));
      b.dir = dir;
      b.sx = between(1.4, 2.4);
      b.sy = 0.8;
      b.vx = dir * 260;
      b.tint = TINT.cream;
      b.out = 0.14;
    }
  }

  /** Fil rouge entre le tireur et sa cible. */
  private sight(x0: number, y0: number, x1: number, y1: number): void {
    const b = this.c.bits.add('air', this.c.sheets.piece.core, x0, y0, 0.2);
    b.sx = Math.hypot(x1 - x0, y1 - y0) / 128;
    b.sy = 0.2;
    b.rot = Math.atan2(y1 - y0, x1 - x0);
    b.tint = TINT.red;
    b.exit = 'fade';
    b.out = 0.14;
  }

  /** Le viseur se resserre sur la cible. */
  private lock(x: number, y: number): void {
    const b = this.c.bits.add('talk', this.c.sheets.piece.reticle, x, y, 0.36).fit(150);
    b.grow = -1.75;
    b.spin = 2.4;
    b.exit = 'fade';
    b.out = 0.12;
  }

  /** Vie aspirée : des confettis rouges et verts remontent de la victime vers le buveur. */
  private siphon(x0: number, y0: number, x1: number, y1: number): void {
    const { c } = this;
    const n = 4 + c.few(7);
    for (let i = 0; i < n; i++) {
      const b = c.bits.add('pop', c.sheets.piece[i % 3 ? 'dot' : 'heart'], x0 + wide(16), y0 + wide(22), 0.4);
      b.gx = x1 - b.x + wide(8);
      b.gy = y1 - b.y + wide(10);
      b.glide = 0.36;
      b.delay = (i / n) * 0.2;
      b.size = i % 3 ? between(0.9, 1.7) : 0.7;
      if (i % 3) b.tint = i % 2 ? TINT.blood : TINT.lime;
      b.pop = 0.08;
    }
  }

  private leaves(x: number, y: number, h: number): void {
    const b = this.c.bits.add('pop', this.c.sheets.sheet.fx_magic[0]!, x, y, 0.55).fit(h * 0.8);
    b.pop = 0.12;
    b.spin = 4;
    b.vy = -46;
    b.exit = 'fade';
    b.out = 0.25;
  }

  heal(e: Extract<SimEvent, { k: 'heal' }>): void {
    const { c, a } = this;
    if (!c.seen(e.x, 40) || e.amount < 0.5 || !c.spot(e.unit, 0.5, a)) return;
    const t = c.tracks.get(e.unit);
    const h = t?.height ?? 120;
    if (c.settings.damageNumbers) c.numbers.add(2e8 + e.unit, 'heal', e.amount, a.x, a.y - h * 0.5 - 15 * c.legible, t ? e.amount / t.unit.maxHp : 0.1);
    if (t && e.amount > t.unit.maxHp * 0.06) this.leaves(a.x, a.y, h);
    for (let i = 0; i < 1 + c.few(3); i++) {
      const b = c.bits.add('pop', c.sheets.piece.plus, a.x + wide(h * 0.24), a.y + wide(h * 0.2), 0.6);
      b.vy = -between(60, 120);
      b.size = between(0.55, 0.95);
      b.pop = 0.1;
      b.delay = i * 0.06;
      b.out = 0.16;
    }
  }

  /** Une main sort de terre, puis son propriétaire. */
  rise(e: Extract<SimEvent, { k: 'rise' }>): void {
    if (!this.c.seen(e.x, 40)) return;
    this.hand(e.x, groundY(e.y), 78, 0);
  }

  hand(x: number, floor: number, width: number, delay: number): void {
    const { c } = this;
    const b = c.bits.add('behind', c.sheets.sheet.power_props[7]!, x, floor + 4, 0.85).fit(width);
    b.pop = 0.16;
    b.jig = 0.05;
    b.out = 0.2;
    b.delay = delay;
    b.dir = wide(1) > 0 ? 1 : -1;
    dust(c, 1 + c.few(2), x, floor, { tint: 0x9a7a55, size: 0.42 });
    scraps(c, c.few(2), x, floor - 12, floor, { tints: [0x7a5a3a, 0x9a7a55, TINT.ghost], speed: 260, size: 0.6, rest: 3 });
    this.impacts.ghost(x + wide(14), floor - 50, 30, delay + 0.1);
  }

  update(dt: number): void {
    const { c } = this;
    for (const [id, wait] of this.dashing) {
      const t = c.tracks.get(id);
      const p = c.locate(id);
      if (!t || !p || t.unit.act !== 'dash') {
        this.dashing.delete(id);
        continue;
      }
      const left = wait - dt;
      this.dashing.set(id, left > 0 ? left : 0.055);
      if (left > 0 || t.unit.z > 4 || !c.seen(p.x, 40)) continue;
      const dir = t.unit.face;
      dust(c, 1, p.x - dir * t.def.radius, p.y, { dir: -dir as 1 | -1, spread: 90, size: 0.42 * Math.sqrt(t.height / 120) });
      if (c.few(2) > 0) this.streaks(p.x - dir * t.def.radius, p.y - t.height * 0.5, dir, t.height * 0.7, 1);
    }
  }

  clear(): void {
    this.dashing.clear();
  }
}
