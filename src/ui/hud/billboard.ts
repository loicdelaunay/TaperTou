/**
 * File des grandes annonces. Deux promesses au joueur : jamais plus d'une à la fois, jamais plus de deux secondes
 * devant le combat. Une annonce qui a trop attendu son tour est jetée : une nouvelle périmée n'en est plus une.
 */
export interface Bill<T> {
  item: T;
  /** Deux annonces de même clé ne font qu'une : la plus récente gagne. */
  key: string;
  prio: number;
  /** Attente maximale avant d'être jetée, en ms. */
  patience: number;
}

/** Temps passé devant la scène, entrée et sortie comprises. */
export const ON_STAGE_MS = 2000;
/** Respiration entre deux annonces. */
export const BREATH_MS = 350;

export class Billboard<T> {
  private waiting: (Bill<T> & { at: number; order: number })[] = [];
  private current: T | null = null;
  private since = 0;
  private freeAt = 0;
  private order = 0;

  push(bill: Bill<T>, now: number): void {
    this.waiting = this.waiting.filter((b) => b.key !== bill.key);
    this.waiting.push({ ...bill, at: now, order: this.order++ });
  }

  /** À appeler régulièrement. Renvoie l'annonce à montrer maintenant, ou null. */
  tick(now: number): T | null {
    if (this.current !== null && now - this.since >= ON_STAGE_MS) {
      this.current = null;
      this.freeAt = now + BREATH_MS;
    }
    this.waiting = this.waiting.filter((b) => now - b.at <= b.patience);
    if (this.current === null && now >= this.freeAt && this.waiting.length > 0) {
      const next = this.waiting.reduce((a, b) => (b.prio > a.prio || (b.prio === a.prio && b.order < a.order) ? b : a));
      this.waiting = this.waiting.filter((b) => b !== next);
      this.current = next.item;
      this.since = now;
    }
    return this.current;
  }

  /** Le joueur a cliqué dessus : on libère la vue. */
  skip(now: number): void {
    this.since = now - ON_STAGE_MS;
  }
}
