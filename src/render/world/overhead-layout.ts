/**
 * Placement des étiquettes au-dessus des têtes. Dans la mêlée, tout ne tient pas : les plus importantes sont posées
 * d'abord, les suivantes montent d'un ou deux crans, et celles qui recouvriraient encore les autres s'effacent.
 * La stabilité compte autant que la place : une étiquette qui clignote ou saute se lit plus mal qu'une étiquette serrée.
 * Calcul pur, sans PixiJS.
 */
export interface Tag {
  /** Bas de l'étiquette, au centre, en pixels CSS. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Importance : la plus grande est servie en premier. */
  rank: number;
  /** Cran choisi : 0 au-dessus de la tête, puis 1, 2... ; -1 = pas de place. */
  slot: number;
  /** Secondes depuis le dernier changement de cran. */
  still: number;
}

export const SLOTS = 3;
/** Part de sa largeur qu'une étiquette peut partager avec une autre : pour s'installer, puis pour rester. */
const ENTER = 0.04;
const STAY = 0.3;
/** Avance d'une étiquette déjà affichée sur une nouvelle venue de même importance. */
const INCUMBENT = 18;
/** Durée minimale d'affichage, puis d'absence. */
const LINGER = 1;
const REST = 0.6;

const claim = (t: Tag): number => t.rank + (t.slot >= 0 ? INCUMBENT + (t.still < LINGER ? 14 : 0) : t.still < REST ? -INCUMBENT : 0);

/** Remplit `slot`. `order` est trié sur place ; `gap` = air laissé entre deux étiquettes, en pixels : on voit les visages derrière. */
export function arrange(order: Tag[], gap: number): void {
  order.sort((a, b) => claim(b) - claim(a));
  for (let i = 0; i < order.length; i++) {
    const t = order[i]!;
    const kept = t.slot;
    // Pendant la recherche, elle ne se gêne pas elle-même.
    t.slot = -1;
    t.slot = pick(order, i, t, kept, gap);
    if (t.slot !== kept) t.still = 0;
  }
}

/** Rang à partir duquel une étiquette peut en chasser d'autres : boss, champions, géants, sélection. */
const VIP = 40;

function pick(order: Tag[], i: number, t: Tag, kept: number, gap: number): number {
  const n = order.length;
  if (kept >= 0 && fits(order, i, t, kept, gap, 0.2, STAY)) {
    // Elle redescend quand même vers sa troupe, si la place d'en dessous est franchement libre depuis un moment.
    return kept > 0 && t.still > LINGER && fits(order, n, t, kept - 1, gap, 1.6, ENTER) ? kept - 1 : kept;
  }
  // D'abord une place qui ne dérange personne, même de moins important : sinon toute la mêlée se décale en cascade.
  for (let s = 0; s < SLOTS; s++) if (fits(order, n, t, s, gap, 1, ENTER)) return s;
  if (t.rank >= VIP) for (let s = 0; s < SLOTS; s++) if (fits(order, i, t, s, gap, 1, ENTER)) return s;
  return -1;
}

export const lift = (t: Tag, slot: number, gap: number): number => slot * (t.h + gap);

function fits(order: Tag[], upTo: number, t: Tag, slot: number, gap: number, air: number, share: number): boolean {
  const bottom = t.y - lift(t, slot, gap);
  const top = bottom - t.h;
  const room = gap * air * 0.9;
  for (let i = 0; i < upTo; i++) {
    const o = order[i]!;
    if (o.slot < 0) continue;
    const b = o.y - lift(o, o.slot, gap);
    if (b + room <= top || b - o.h - room >= bottom) continue;
    const cover = Math.min(t.x + t.w / 2, o.x + o.w / 2) - Math.max(t.x - t.w / 2, o.x - o.w / 2);
    if (cover > Math.min(t.w, o.w) * share) return false;
  }
  return true;
}
