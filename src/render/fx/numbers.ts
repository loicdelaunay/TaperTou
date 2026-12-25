import { Container, Sprite } from 'pixi.js';
import { popCurve } from './bits';
import { clamp, lerp, wide } from './random';
import type { Sheets } from './sheets';

/** Couleur du chiffre selon ce qu'il raconte. Le signe et la taille disent la même chose, pour ceux qui voient mal les couleurs. */
const TINT = { hit: 0xffffff, weak: 0xbdb7c6, strong: 0xffb648, crit: 0xffd23c, heal: 0x9be35f, poison: 0xb9e36a, burn: 0xff9a4a, bleed: 0xff7f6e, gold: 0xffd23c };
export type Tally = keyof typeof TINT;

/** Au-delà, un nouveau coup ouvre une nouvelle étiquette au lieu d'ajouter à l'ancienne. */
const MERGE = 0.5;
const LONGEST = 1.7;
const HOLD = 0.62;
const OUT = 0.15;
const SLOTS = 7;
/** Hauteur visible d'un chiffre à la taille 1, et recouvrement de deux chiffres voisins. */
const TALL = 34;
const KERN = 8.5;
/** Blanc entre deux étiquettes côte à côte : sans lui, « 6 » et « 2 » se lisent « 62 ». */
const GAP = 13;
/** Étiquettes qu'on arrive à lire d'un coup d'œil, au calme puis au plus fort de la mêlée. La qualité d'image n'y change rien. */
const READABLE = [28, 12] as const;
/** Étiquettes nées au même instant, au plus : une bombe qui tombe sur vingt troupes n'empile pas vingt fois son chiffre. */
const VOLLEY = 5;

class Label {
  readonly root = new Container({ label: 'chiffre' });
  readonly digits: Sprite[] = [];
  key = 0;
  kind: Tally = 'hit';
  value = 0;
  size = 1;
  /** Poids du plus gros coup compté, 0..1. */
  big = 0;
  /** Point d'attache : le milieu du bas de l'étiquette, juste au-dessus de la barre de vie. En grossissant, elle pousse vers le haut. */
  x = 0;
  y = 0;
  /** Demi-largeur et hauteur affichées. */
  half = 0;
  tall = 0;
  /** Montée au-dessus du point d'attache, pour que deux victimes côte à côte n'écrivent pas l'une sur l'autre ; lift la rejoint en douceur. */
  up = 0;
  lift = 0;
  /** Secondes depuis le premier coup compté, et depuis le dernier. */
  born = 0;
  age = 0;
  text = '';

  constructor() {
    for (let i = 0; i < SLOTS; i++) {
      const s = new Sprite();
      s.anchor.set(0.5);
      // Chaque chiffre est découpé à part, donc jamais tout à fait droit.
      s.rotation = wide(0.055);
      this.digits.push(s);
      this.root.addChild(s);
    }
  }
}

/** Texte d'une étiquette : entier, sans séparateur, court. */
export function tallyText(kind: Tally, value: number): string {
  const n = Math.max(1, Math.round(value));
  const short = n >= 100000 ? 99999 : n;
  return kind === 'heal' || kind === 'gold' ? `+${short}` : kind === 'crit' ? `${short}!` : String(short);
}

/** Étiquettes de dégâts : une seule par cible, qui grossit au lieu de se multiplier. */
export class Numbers {
  max = 36;
  legible = 1;
  /** Agitation du combat, 0..1 : elle relève le seuil des chiffres affichés et raccourcit leur vie. */
  busy = 0;
  readonly root: Container;
  private readonly live: Label[] = [];
  private readonly free: Label[] = [];

  constructor(parent: Container, private readonly sheets: () => Sheets) {
    this.root = new Container({ label: 'chiffres' });
    parent.addChild(this.root);
  }

  get count(): number {
    return this.live.length;
  }

  /**
   * key = cible (les soins et les dégâts d'une même cible se comptent à part) ; big = 0..1, poids du coup pour la victime.
   */
  add(key: number, kind: Tally, value: number, x: number, y: number, big: number): void {
    if (value < 0.5) return;
    const known = this.live.find((o) => o.key === key && o.age < MERGE && o.born < LONGEST);
    // Dans la cohue, les coups ordinaires s'écrivent plus petit ; un critique garde toute sa taille.
    const weight = 0.58 + 0.72 * Math.sqrt(clamp(big, 0, 1));
    const size = kind === 'crit' ? weight + 0.24 : (kind === 'weak' ? weight - 0.06 : weight) * (1 - 0.2 * this.busy);
    if (known) {
      known.value += value;
      known.big = Math.max(known.big, big);
      known.size = Math.min(1.5, Math.max(known.size, size) + 0.03);
      if (kind === 'crit' || known.kind === 'weak' || (kind === 'strong' && known.kind === 'hit')) known.kind = kind;
      known.age = 0;
      known.x += (x - known.x) * 0.4;
      known.y = y;
      this.write(known);
      // Elle a grossi ou suivi sa cible : si elle déborde sur une autre, elle change d'étage.
      if (!this.blocker(known, known.x, y - known.up, known.half, known.tall, 0.84)) return;
      const up = this.room(known, known.x, y, known.half, known.tall);
      if (up <= this.reach(1)) known.up = up;
      else this.push(known);
      return;
    }
    // Dans la cohue, un coup d'épingle ne mérite pas son étiquette ; un critique, si.
    if (big + (kind === 'crit' ? 0.1 : 0) < this.busy * 0.17) return;
    const k = size * this.legible;
    const up = this.room(null, x, y, (this.width(tallyText(kind, value)) * k) / 2, TALL * k);
    // Plus de place près de la tête : les petits chiffres se taisent, on ne les envoie pas dans le ciel.
    if (up > this.reach(big)) return;
    const l = this.take(big);
    if (!l) return;
    l.key = key;
    l.kind = kind;
    l.value = value;
    l.size = size;
    l.big = big;
    l.born = l.age = 0;
    l.x = x + wide(4);
    l.y = y;
    l.up = l.lift = up;
    l.text = '';
    this.root.addChild(l.root);
    this.write(l);
  }

  /** Jusqu'où une étiquette peut monter, selon l'importance du coup. */
  private reach(big: number): number {
    return (big < 0.05 ? 38 : big < 0.3 ? 78 : 125) * this.legible;
  }

  /**
   * De combien monter pour ne plus rien cacher. (x, y) = milieu de ce qu'on veut poser, half et tall = sa demi-largeur et
   * sa hauteur : un mot du souffleur laisse toujours les chiffres se lire.
   */
  clearance(x: number, y: number, half: number, tall: number): number {
    let up = 0;
    for (let i = 0; i < 8; i++) {
      let top = Infinity;
      for (const o of this.live) {
        const low = o.y - o.up;
        if (Math.abs(o.x - x) >= o.half + half || low <= y - up - tall / 2 || low - o.tall >= y - up + tall / 2) continue;
        top = Math.min(top, low - o.tall);
      }
      if (top === Infinity) break;
      up = y + tall / 2 - top + 1;
    }
    return up;
  }

  /** Voisine qui occupe déjà cette place ; near < 1 tolère qu'elles se frôlent. */
  private blocker(self: Label | null, x: number, y: number, half: number, tall: number, near: number): Label | undefined {
    const gap = GAP * this.legible;
    return this.live.find((o) => o !== self && Math.abs(o.x - x) < (o.half + half + gap) * near && Math.abs(o.y - o.up - y + (tall - o.tall) / 2) < ((o.tall + tall) / 2) * near);
  }

  /** De combien monter pour n'écrire sur personne : juste au-dessus de la voisine qui gêne, et ainsi de suite. */
  private room(self: Label | null, x: number, y: number, half: number, tall: number): number {
    let up = 0;
    for (let i = 0; i < 6; i++) {
      const o = this.blocker(self, x, y - up, half, tall, 0.98);
      if (!o) break;
      up = y - (o.y - o.up - o.tall);
    }
    return up;
  }

  /**
   * Pile déjà haute : l'étiquette garde sa place, et c'est à celles du dessus de se décaler de ce qui manque, de proche
   * en proche. Tout ne fait que monter, donc cela s'arrête ; la limite n'est qu'un garde-fou.
   */
  private push(from: Label): void {
    const moved = [from];
    for (let i = 0; i < moved.length && i < 24; i++) {
      const l = moved[i]!;
      const o = this.blocker(l, l.x, l.y - l.up, l.half, l.tall, 0.84);
      if (!o) continue;
      const [low, high] = l.y - l.up >= o.y - o.up ? [l, o] : [o, l];
      high.up = high.y - (low.y - low.up - low.tall);
      // La plus basse peut encore en gêner une autre, et celle qui vient de monter aussi.
      moved.push(low, high);
    }
  }

  /** Largeur d'un texte à la taille 1. */
  private width(text: string): number {
    const { digit } = this.sheets();
    let w = 0;
    for (const c of text) w += digit.get(c)!.w - KERN;
    return w;
  }

  /** Plein : l'étiquette la moins importante cède sa place, si le nouveau coup compte plus qu'elle. Une étiquette déjà lue compte de moins en moins. */
  private take(big: number): Label | undefined {
    const volley = this.live.filter((o) => o.born === 0);
    if (volley.length < VOLLEY && this.live.length < Math.min(this.max, lerp(READABLE[0], READABLE[1], this.busy))) {
      const l = this.free.pop() ?? new Label();
      this.live.push(l);
      return l;
    }
    const worth = (o: Label): number => o.big * (1 - o.age / (HOLD + OUT));
    const rivals = volley.length < VOLLEY ? this.live : volley;
    let least = rivals[0]!;
    for (const o of rivals) if (worth(o) < worth(least)) least = o;
    return big > worth(least) ? least : undefined;
  }

  private write(l: Label): void {
    const text = tallyText(l.kind, l.value);
    const total = this.width(text);
    l.half = (total * l.size * this.legible) / 2;
    l.tall = TALL * l.size * this.legible;
    if (text === l.text) return;
    l.text = text;
    const { digit } = this.sheets();
    let x = -total / 2;
    for (let i = 0; i < SLOTS; i++) {
      const s = l.digits[i]!;
      const on = i < text.length;
      if (s.visible !== on) s.visible = on;
      if (!on) continue;
      const cell = digit.get(text[i]!)!;
      s.texture = cell.tex;
      s.scale.set(cell.s);
      const w = cell.w - KERN;
      s.position.set(x + w / 2, i % 2 ? 1.2 : -1);
      s.tint = TINT[l.kind];
      x += w;
    }
  }

  update(dt: number, calm: boolean): void {
    const hold = HOLD * (1 - 0.35 * this.busy);
    for (let i = 0; i < this.live.length; ) {
      const l = this.live[i]!;
      l.age += dt;
      l.born += dt;
      if (l.age >= hold + OUT) {
        this.live[i] = this.live.at(-1)!;
        this.live.pop();
        l.root.removeFromParent();
        this.free.push(l);
        continue;
      }
      const k = l.size * this.legible * (calm ? 1 : popCurve(l.age / 0.12));
      const t = l.age > hold ? Math.max(0, 1 - (l.age - hold) / OUT) : 1;
      // Sort en se retournant, comme une fiche.
      l.root.scale.set(k * t, k);
      l.lift += (l.up - l.lift) * (1 - Math.exp(-16 * dt));
      l.root.position.set(l.x, l.y + 12 / (1 + 20 * l.born) - l.lift - l.tall / 2);
      i++;
    }
  }

  clear(): void {
    for (const l of this.live.splice(0)) {
      l.root.removeFromParent();
      this.free.push(l);
    }
  }
}
