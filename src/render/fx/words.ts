import type { Settings } from '../../app/contracts';
import type { Bit, Bits } from './bits';
import { clamp, pick, wide } from './random';
import type { Sheets } from './sheets';

/** Bruits de la planche fx_words, dans l'ordre. */
const NOISES = ['bam', 'clang', 'paf', 'boum', 'crac', 'splotch', 'zap', 'vlan', 'tchak', 'bing', 'ouille', 'pouf'] as const;
export type Noise = (typeof NOISES)[number];
/** Pancartes de fx_words2 : une version française, puis une anglaise, sauf la dernière. */
const SIGNS = ['crit', 'dodge', 'parry', 'level', 'ko'] as const;
export type Sign = (typeof SIGNS)[number];
export type Word = Noise | Sign;

interface Said {
  id: Word;
  x: number;
  at: number;
  weight: number;
}

/** Secondes pendant lesquelles un mot occupe sa place. */
const STAY = 0.7;
/** Distance minimale entre deux mots simultanés, en px-monde. */
const ROOM = 165;

/**
 * Le souffleur : il ne laisse passer que les bruits qui comptent, pour qu'ils ponctuent la bagarre au lieu de la couvrir.
 * Chaque mot coûte un crédit ; plus la réserve est basse, plus il faut être important (0..3) pour parler.
 */
export class Prompter {
  /** Crédits regagnés par seconde, et mots affichés ensemble au plus. */
  rate = 1.7;
  max = 6;
  private credit = 3;
  private now = 0;
  private said: Said[] = [];

  update(dt: number): void {
    this.now += dt;
    this.credit = Math.min(3, this.credit + dt * this.rate);
    if (this.said.length > 0 && this.now - this.said[0]!.at > STAY) this.said.shift();
  }

  allow(id: Word, x: number, weight: number): boolean {
    let w = weight;
    for (const o of this.said) {
      // Le même bruit deux fois de suite lasse ; deux mots au même endroit sont illisibles.
      if (o.id === id) w -= 0.8;
      if (Math.abs(o.x - x) < ROOM && this.now - o.at < STAY * 0.75 && o.weight > weight - 0.9) return false;
    }
    const full = this.said.length >= this.max + (weight >= 3 ? 2 : 0);
    if (full || this.credit < Math.max(0, (3 - w) * 0.8)) return false;
    this.credit = Math.max(0, this.credit - 1);
    this.said.push({ id, x, at: this.now, weight });
    return true;
  }

  clear(): void {
    this.said = [];
    this.credit = 3;
  }
}

/** Place des lettres dans l'image d'un mot, en fraction de sa taille : le reste n'est qu'une étoile, qu'un chiffre peut mordre. */
const LETTERS = { half: 0.46, tall: 0.46 };
/** Vitesse à laquelle un chiffre qui arrive repousse un mot, et montée au-delà de laquelle un petit mot s'efface, en px-monde. */
const SHOVE = 620;
const TOO_HIGH = 130;
/** Écarts essayés sur les côtés quand la place est prise, et ce qu'ils coûtent par rapport à une montée. */
const ASIDE = [0, 60, -60, 120, -120] as const;
const DETOUR = 0.7;

interface Line {
  id: Word;
  x: number;
  y: number;
  weight: number;
  dir: 1 | -1;
}

export class Words {
  readonly gate = new Prompter();
  /** Mots proposés pendant le tick : le plus important parle d'abord. */
  private queue: Line[] = [];
  /** Mots affichés : ils cèdent la place aux chiffres qui arrivent. */
  private live: { b: Bit; serial: number; weight: number }[] = [];
  /** Grossissement quand la caméra est loin. */
  legible = 1;

  /** clearance : de combien monter, à cet endroit, pour ne cacher aucun chiffre (voir Numbers). */
  constructor(
    private readonly bits: Bits, private readonly sheets: () => Sheets, private readonly settings: () => Settings,
    private readonly clearance: (x: number, y: number, half: number, tall: number) => number = () => 0,
  ) {}

  /** Propose un mot. (x, y) = point d'où il jaillit ; dir = sens du coup ; weight = importance, 0..3. */
  say(id: Word | readonly Word[], x: number, y: number, weight: number, dir: 1 | -1 = 1): void {
    const { onomatopoeia, lang } = this.settings();
    let word = typeof id === 'string' ? id : pick(id);
    // Le passage de niveau est une information, pas un bruit : il reste affiché sans les onomatopées.
    if (!onomatopoeia && word !== 'level') return;
    // « OUILLE » est le seul mot français de la planche de bruits.
    if (word === 'ouille' && lang === 'en') word = 'paf';
    this.queue.push({ id: word, x, y, weight, dir });
  }

  update(dt: number): void {
    this.gate.update(dt);
    this.live = this.live.filter(({ b, serial, weight }) => {
      if (b.serial !== serial || b.age >= b.life - b.out) return false;
      const up = this.lift(b);
      if (up <= 0) return true;
      // Un mot chassé trop loin de son coup ne raconte plus rien. Un grand moment, lui, grimpe autant qu'il faut.
      if (up > TOO_HIGH * this.legible && weight < 3) b.end(0.1);
      b.y -= Math.min(up, SHOVE * dt);
      if (b.vy > 0) b.vy = 0;
      return true;
    });
    if (this.queue.length === 0) return;
    this.queue.sort((a, b) => b.weight - a.weight);
    for (const l of this.queue) if (this.gate.allow(l.id, l.x, l.weight)) this.show(l);
    this.queue.length = 0;
  }

  /** Fait claquer un mot accepté. */
  private show({ id: word, x, y, weight, dir }: Line): void {
    const { lang } = this.settings();
    const { sheet } = this.sheets();
    const sign = SIGNS.indexOf(word as Sign);
    const cell = sign < 0 ? sheet.fx_words[NOISES.indexOf(word as Noise)]! : sheet.fx_words2[word === 'ko' ? 8 : sign * 2 + (lang === 'en' ? 1 : 0)]!;
    const width = (sign < 0 ? 92 : 104) * (1 + 0.27 * clamp(weight, 0, 3.4)) * this.legible;
    // Un bruit se met de côté, pour laisser au chiffre la place au-dessus de la tête ; la pancarte du critique, elle, passe au-dessus de lui.
    const side = word === 'crit' ? 40 : width * 0.44 + 20 * this.legible;
    const b = this.bits.add('talk', cell, x + dir * (side + wide(8)), y - 26 * this.legible + wide(8), 0.52 + 0.09 * clamp(weight, 0, 3));
    b.fit(width);
    b.pop = 0.1;
    b.rot = -0.05 + wide(0.13);
    b.jig = 0.022;
    b.out = 0.13;
    b.exit = 'shrink';
    // Les chiffres du même coup sont déjà là : il jaillit à l'endroit libre le plus proche.
    const { x: x0, y: y0 } = b;
    let best = Infinity;
    for (const dx of ASIDE) {
      const x1 = x0 + dir * dx * this.legible;
      const up = this.lift(b, x1, y0);
      const cost = up + Math.abs(dx) * DETOUR * this.legible + (this.crowded(x1, y0 - up, b) ? 400 : 0);
      if (cost >= best) continue;
      best = cost;
      b.x = x1;
      b.y = y0 - up;
    }
    this.live.push({ b, serial: b.serial, weight });
    if (this.bits.calm) {
      // Mouvements réduits : il apparaît déjà à sa place, au-dessus du chiffre.
      b.y -= 30 * this.legible;
      return;
    }
    // Il saute, plane un instant, puis retombe comme une feuille.
    b.vx = dir * 34;
    b.vy = -250;
    b.g = 620;
    b.drag = 2.2;
    b.spin = dir * 0.3;
  }

  /** De combien ce mot doit monter en (x, y) pour laisser lire les chiffres. */
  private lift(b: Bit, x = b.x, y = b.y): number {
    return this.clearance(x, y, b.cell.w * b.size * LETTERS.half, b.cell.h * b.size * LETTERS.tall);
  }

  /** Un autre mot est déjà là. */
  private crowded(x: number, y: number, self: Bit): boolean {
    const half = self.cell.w * self.size * LETTERS.half;
    const tall = self.cell.h * self.size * LETTERS.tall;
    return this.live.some(({ b }) => Math.abs(b.x - x) < half + b.cell.w * b.size * LETTERS.half && Math.abs(b.y - y) < (tall + b.cell.h * b.size * LETTERS.tall) / 2);
  }

  clear(): void {
    this.gate.clear();
    this.queue.length = this.live.length = 0;
  }
}
