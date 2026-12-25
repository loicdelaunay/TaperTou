import type { Settings } from '../../app/contracts';
import type { LText } from '../../sim/index';
import { CREAM, INK, KRAFT, type Piece, cut, letters, piece, strip } from './paper';
import { type Cell, discard, drawCell } from './sheets';

/** Textes affichés dans le monde et absents des planches. L'espace avant « ! » est insécable. */
export const SIGNS = {
  laststand: { fr: 'OUF\u00a0!', en: 'PHEW!' },
  lastSquare: { fr: 'MÊME PAS MORT\u00a0!', en: 'NOT DEAD YET!' },
  tailDrop: { fr: 'GARDE LA QUEUE\u00a0!', en: 'KEEP THE TAIL!' },
  taken: { fr: 'PRIS\u00a0!', en: 'TAKEN!' },
  rally: { fr: 'DEHORS\u00a0!', en: 'GET OUT!' },
  rallyAgain: { fr: 'ENCORE VOUS\u00a0?!', en: 'YOU AGAIN?!' },
  wave: { fr: 'VAGUE {n}', en: 'WAVE {n}' },
  boss: { fr: 'VAGUE {n}, UN BOSS\u00a0!', en: 'WAVE {n}, A BOSS!' },
  clear: { fr: 'VAGUE REPOUSSÉE', en: 'WAVE REPELLED' },
  sudden: { fr: 'MORT SUBITE', en: 'SUDDEN DEATH' },
} as const satisfies Record<string, LText>;
export type SignId = keyof typeof SIGNS;

const NOISE = '400 46px Bangers, "Protest Strike", sans-serif';
const TITLE = '400 50px "Protest Strike", "Barlow Semi Condensed", sans-serif';
const KEPT = 10;

const width = (text: string, font: string): number => {
  const g = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!g) return text.length * 20;
  g.font = font;
  return g.measureText(text).width;
};

/** Lettres découpées, sans fond. Blanches : elles se teintent. */
const noise = (text: string): Piece => piece(width(text, NOISE) + 34, 74, (g) => void letters(g, text, NOISE, 46, '#ffffff', INK, { edge: 7, seed: text.length }));

/** Pancarte de carton, à suspendre par ses deux coins du haut. */
const board = (text: string, alarm: boolean): Piece => {
  const w = width(text, TITLE) + 76;
  return piece(w + 16, 104, (g) => {
    cut(g, strip(w, 80, 23), alarm ? '#d9342b' : KRAFT, { margin: 5 });
    cut(g, strip(w - 18, 62, 41), alarm ? '#b92c0d' : '#c99a63', { lift: 1.2 });
    letters(g, text, TITLE, 50, alarm ? CREAM : INK, alarm ? INK : CREAM, { edge: 4, seed: 7, swing: 0.6 });
  });
};

/** Pancartes découpées à la demande, dans la langue du joueur. Les dernières sont gardées. */
export class Signs {
  private readonly cache = new Map<string, Cell>();

  constructor(private readonly settings: () => Settings) {}

  text(id: SignId, n = 0): string {
    return SIGNS[id][this.settings().lang].replace('{n}', String(n));
  }

  get(id: SignId, style: 'noise' | 'board' | 'alarm', n = 0): Cell {
    const text = this.text(id, n);
    const key = `${style}:${text}`;
    const old = this.cache.get(key);
    if (old) return old;
    const cell = drawCell(style === 'noise' ? noise(text) : board(text, style === 'alarm'));
    this.cache.set(key, cell);
    return cell;
  }

  /** À appeler quand plus aucune pancarte n'est en scène. */
  trim(): void {
    if (this.cache.size <= KEPT) return;
    this.clear();
  }

  clear(): void {
    for (const c of this.cache.values()) discard(c);
    this.cache.clear();
  }
}
