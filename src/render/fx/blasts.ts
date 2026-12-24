import type { SimEvent, WeaponFx } from '../../sim/index';
import { groundY } from '../contracts';
import type { Fx } from './context';
import type { Impacts } from './impacts';
import { LOOKS } from './looks';
import { between, clamp, wide } from './random';
import { TINT, clap, crackle, decal, dust, explosion, ring, scraps, sparkle, splotch, thud, volutes } from './recipes';
import type { Shots } from './shots';

/** Explosions de zone. Le rayon dessiné est celui qui blesse. */
export class Blasts {
  constructor(private readonly c: Fx, private readonly shots: Shots, private readonly impacts: Impacts) {}

  blast(e: Extract<SimEvent, { k: 'blast' }>): void {
    if (!this.c.seen(e.x, e.r + 160)) return;
    this.burst(e.fx, e.x, groundY(e.y), e.r, e.team === 0 ? 1 : -1);
  }

  burst(fx: WeaponFx, x: number, floor: number, R: number, dir: 1 | -1): void {
    const { c } = this;
    const { piece, sheet } = c.sheets;
    const y = floor - R * 0.32 - 8;
    // Le mot ne vient qu'avec les grosses déflagrations ; les petites se contentent de leur étoile.
    const weight = clamp((R - 20) / 40, 0.2, 2.3);
    switch (LOOKS[fx].blast) {
      case 'fire':
        explosion(c, x, y, floor, R);
        if (R > 64) c.shake(clamp((R - 40) / 170, 0.1, 0.45), x);
        c.words.say('boum', x, y - R * 0.6, weight, dir);
        return;
      case 'rock':
        thud(c, x, floor, R, fx === 'bone' ? 'bone' : 'stone');
        if (R > 64) c.shake(clamp((R - 40) / 200, 0.08, 0.35), x);
        c.words.say(['vlan', 'bam'], x, y - R * 0.6, weight - 0.2, dir);
        return;
      case 'stomp':
        this.stomp(x, floor, R);
        return;
      case 'goo':
        splotch(c, x, y + 6, floor, R);
        c.words.say('splotch', x, y - R * 0.6, weight - 0.1, dir);
        return;
      case 'plasma':
        this.orb(x, y, floor, R);
        c.words.say('zap', x, y - R * 0.6, weight - 0.2, dir);
        if (R > 64) c.shake(clamp((R - 40) / 200, 0.08, 0.35), x);
        return;
      case 'zap':
        this.surge(x, floor, R);
        c.words.say('zap', x, y - R * 0.5, weight, dir);
        return;
      case 'soul': {
        clap(c, piece.popSoul, x, y, R * 2.1, 0.3).jig = 0.06;
        ring(c, x, floor, R * 0.4, R * 1.15, 0.4, TINT.ghost, { flat: true });
        for (let i = 0; i < 1 + c.few(3); i++) this.impacts.ghost(x + wide(R * 0.7), y + wide(R * 0.3), between(30, 48), i * 0.05);
        const skull = c.bits.add('air', sheet.fx_magic[7]!, x, y - 10, 0.55).fit(R * 1.2);
        skull.pop = 0.12;
        skull.vy = -50;
        skull.exit = 'fade';
        skull.out = 0.3;
        return;
      }
      case 'holy':
        clap(c, piece.rays, x, y, R * 3.2, 0.34, 'air').tint = TINT.gold;
        clap(c, piece.popGold, x, y, R * 2, 0.28);
        ring(c, x, floor, R * 0.4, R * 1.15, 0.36, TINT.gold, { flat: true });
        sparkle(c, 3 + c.few(6), x, y, R * 0.6, TINT.gold, { up: 140, size: 0.7, life: 0.6 });
        c.words.say('bing', x, y - R * 0.6, weight - 0.3, dir);
        return;
      case 'flame':
        this.blaze(x, floor, R);
        c.words.say('pouf', x, y - R * 0.6, weight - 0.6, dir);
        return;
      default:
        // Flèche ou javelot en cloche : il se plante, et soulève un peu de terre.
        this.shots.plant(fx, x, floor, dir);
        dust(c, 1 + c.few(2), x, floor, { size: 0.34, spread: 80 });
        clap(c, sheet.fx_impact[5]!, x, floor - 10, 40, 0.13);
    }
  }

  /** Coup de pied ou de poing dans le sol : fissures et anneau de poussière, sans feu. */
  stomp(x: number, floor: number, R: number): void {
    const { c } = this;
    thud(c, x, floor, R * 0.86, 'stone');
    ring(c, x, floor, R * 0.3, R * 1.05, 0.24, TINT.cream, { flat: true, delay: 0.05 });
    if (R > 70) c.shake(clamp(R / 420, 0.12, 0.35), x);
    c.words.say(['boum', 'bam'], x, floor - 90, clamp(R / 60, 0.4, 2), 1);
  }

  /** Boule d'énergie : deux étoiles froides et une onde. */
  orb(x: number, y: number, floor: number, R: number): void {
    const { c } = this;
    clap(c, c.sheets.piece.rays, x, y, R * 3, 0.13, 'air').tint = 0xd6fbff;
    clap(c, c.sheets.piece.popCyan2, x, y, R * 2.3, 0.32, 'air').jig = 0.08;
    clap(c, c.sheets.piece.popCyan, x, y, R * 1.6, 0.24);
    ring(c, x, floor, R * 0.4, R * 1.2, 0.3, TINT.cyan, { flat: true });
    crackle(c, 1 + c.few(4), x, y, R * 0.9, 0.2);
    scraps(c, c.few(5), x, y, floor, { tints: [TINT.cyan, TINT.blue, 0xdfe6ee], speed: 440, rest: 1.5, shapes: ['strip', 'scrapB', 'dot'] });
    if (R > 60) decal(c, 'burnt', x, floor, R * 1.5, 5);
  }

  /** Impulsion électromagnétique. */
  surge(x: number, floor: number, R: number): void {
    const { c } = this;
    const y = floor - 46;
    clap(c, c.sheets.piece.popCyan, x, y, clamp(R * 1.1, 60, 170), 0.22);
    for (const [delay, k] of [[0, 1], [0.08, 0.8]] as const) {
      const b = c.bits.add('mark', c.sheets.sheet.fx_magic[15]!, x, floor, 0.42).fit(R * 0.5);
      b.sy = 0.42;
      b.swell = 4.2 * k;
      b.delay = delay;
      b.exit = 'fade';
      b.out = 0.24;
    }
    const n = 3 + c.few(R / 18);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + wide(0.3);
      const d = R * between(0.35, 0.95);
      const b = c.bits.add('pop', c.sheets.sheet.fx_magic[i % 2 ? 3 : 4]!, x + Math.cos(a) * d, floor + Math.sin(a) * d * 0.34 - 34, between(0.12, 0.2)).fit(between(26, 42));
      b.delay = (d / R) * 0.16;
      b.jig = 0.25;
      b.pop = 0.05;
      b.exit = 'cut';
    }
  }

  /** Boule de feu : une gerbe de flammes debout, puis un trou de papier brûlé. */
  blaze(x: number, floor: number, R: number): void {
    const { c } = this;
    clap(c, c.sheets.sheet.fx_impact[3]!, x, floor - R * 0.35, R * 1.9, 0.26);
    const { fx_flames: flames } = c.sheets.sheet;
    const n = 3 + c.few(R / 18);
    for (let i = 0; i < n; i++) {
      const u = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
      const b = c.bits.add('pop', flames[2]!, x + u * R * 0.78, floor + 4 + (i % 2) * 9, between(0.42, 0.62));
      // Elles montent, puis s'éteignent dans l'ordre de la planche.
      b.run = [flames[2]!, flames[3]!, flames[4]!, flames[5]!, flames[6]!, flames[7]!];
      b.fps = b.run.length / b.life;
      b.size = between(0.6, 0.85) * clamp(R / 46, 0.6, 1.7) * (1.15 - Math.abs(u) * 0.45);
      b.rot = u * 0.3;
      b.jig = 0.06;
      b.pop = 0.1;
      b.delay = Math.abs(u) * 0.07;
      b.out = 0.14;
    }
    volutes(c, c.few(3), x, floor - R * 0.5, R * 0.6, { delay: 0.2, from: 3, up: 80 });
    if (R > 30) decal(c, 'burnt', x, floor, R * 1.8, 7);
  }
}
