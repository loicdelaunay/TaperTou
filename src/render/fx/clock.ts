/** Durée d'un tick à vitesse normale, en secondes. */
const TICK = 0.05;

/**
 * Où en est-on entre deux ticks ? Le moteur le dit d'habitude ; sinon on l'estime d'après le rythme des derniers ticks
 * (vitesse accélérée, réseau irrégulier).
 */
export class TickClock {
  private since = 0;
  private length = TICK;

  /** Un tick vient d'être joué. */
  beat(): void {
    if (this.since > 0) this.length += (Math.min(0.25, this.since) - this.length) * 0.25;
    this.since = 0;
  }
  /** Fraction du tick en cours, 0..1, après dt secondes de plus. */
  advance(dt: number, alpha: number | undefined): number {
    this.since += dt;
    return alpha ?? Math.min(1, this.since / Math.max(0.004, this.length));
  }
  reset(): void {
    this.since = 0;
    this.length = TICK;
  }
}
