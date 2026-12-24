/**
 * Répartition des voix : décide quels sons ont le droit d'être joués quand tout arrive en même temps.
 * Logique pure, sans WebAudio, donc testable.
 */

export type Category = 'ui' | 'event' | 'power' | 'blast' | 'star' | 'death' | 'hit' | 'shot' | 'skill' | 'swing' | 'voice' | 'misc';

export interface Rule {
  /** Voix simultanées. */
  max: number;
  /** Écart minimal entre deux départs du MÊME son, en secondes. */
  gap: number;
  /** Départs permis dans une même fenêtre de 50 ms (un tick). */
  burst: number;
}

/**
 * Une mêlée doit rester lisible : peu d'élans et de détails, beaucoup de place pour ce qui raconte le
 * combat (critiques, ricochets, morts, explosions).
 */
export const RULES: Record<Category, Rule> = {
  ui: { max: 6, gap: 0.03, burst: 3 },
  event: { max: 5, gap: 0.25, burst: 3 },
  power: { max: 10, gap: 0.03, burst: 4 },
  blast: { max: 5, gap: 0.07, burst: 2 },
  star: { max: 6, gap: 0.06, burst: 2 },
  death: { max: 6, gap: 0.05, burst: 3 },
  hit: { max: 14, gap: 0.028, burst: 10 },
  shot: { max: 9, gap: 0.04, burst: 4 },
  skill: { max: 5, gap: 0.09, burst: 2 },
  swing: { max: 5, gap: 0.06, burst: 2 },
  voice: { max: 3, gap: 0.3, burst: 1 },
  misc: { max: 5, gap: 0.12, burst: 2 },
};
const TOTAL_VOICES = 44;
const WINDOW = 0.05;
/** Un son qui vient de partir n'est pas coupé avant d'avoir donné son attaque... */
const YOUNG = 0.08;
/** ... sauf par bien plus important que lui. */
const MUCH = 15;
/** Écart de priorité à partir duquel couper vaut le coup : deux sons proches ne se volent pas la place. */
const MARGIN = 3;

interface Voice {
  id: number;
  cat: Category;
  prio: number;
  start: number;
  end: number;
}

export class VoiceLimiter {
  private voices: Voice[] = [];
  private last = new Map<string, number>();
  private starts = new Map<Category, { from: number; n: number }>();
  private nextId = 1;

  constructor(private readonly rules: Readonly<Record<Category, Rule>> = RULES, private readonly total = TOTAL_VOICES) {}

  /**
   * Demande une voix de `dur` secondes. Rend null si le son est refusé, sinon son numéro et, s'il a fallu
   * faire de la place, celui de la voix à couper : la moins importante, si elle l'est nettement et
   * qu'elle a déjà donné son attaque.
   * `gap` allonge l'écart minimal entre deux départs de ce son précis.
   */
  request(cat: Category, key: string, prio: number, now: number, dur: number, gap = 0): { id: number; steal: number | null } | null {
    const rule = this.rules[cat];
    this.sweep(now);
    if (now - (this.last.get(key) ?? -1e9) < Math.max(gap, rule.gap)) return null;
    let w = this.starts.get(cat);
    if (!w || now - w.from >= WINDOW) this.starts.set(cat, (w = { from: now, n: 0 }));
    if (w.n >= rule.burst) return null;

    let steal: Voice | null = null;
    const full = this.count(cat) >= rule.max;
    if (full || this.voices.length >= this.total) {
      steal = this.weakest(full ? cat : null, prio, now);
      if (!steal) return null;
      const gone = steal;
      this.voices = this.voices.filter((v) => v !== gone);
    }
    w.n++;
    this.last.set(key, now);
    const id = this.nextId++;
    this.voices.push({ id, cat, prio, start: now, end: now + dur });
    return { id, steal: steal ? steal.id : null };
  }

  /** Voix actives d'une famille (ou de toutes). */
  count(cat?: Category): number {
    if (!cat) return this.voices.length;
    let n = 0;
    for (const v of this.voices) if (v.cat === cat) n++;
    return n;
  }

  private sweep(now: number): void {
    if (this.voices.some((v) => v.end <= now)) this.voices = this.voices.filter((v) => v.end > now);
  }

  /** La voix la moins utile parmi celles qu'un son de priorité `prio` a le droit de couper. */
  private weakest(cat: Category | null, prio: number, now: number): Voice | null {
    let w: Voice | null = null;
    for (const v of this.voices) {
      if ((cat && v.cat !== cat) || v.prio + MARGIN > prio) continue;
      if (now - v.start < YOUNG && prio - v.prio < MUCH) continue;
      if (!w || v.prio < w.prio || (v.prio === w.prio && v.end < w.end)) w = v;
    }
    return w;
  }
}
