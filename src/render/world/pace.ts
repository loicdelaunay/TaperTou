/**
 * Résolution automatique. Quand l'image saccade, la bataille est dessinée avec moins de pixels, cran par cran ; quand tout est
 * redevenu fluide, un cran est rendu, à l'essai. Baisser la résolution ne soulage que la carte graphique : si rien n'y gagne
 * (processeur à la peine, écran bridé à 30 images par seconde), la netteté d'avant revient, autant qu'elle serve.
 */

/** Part de la résolution normale, en largeur et en hauteur : le dernier cran calcule quatre fois moins de pixels. */
export const STEPS = [1, 0.85, 0.72, 0.6, 0.5] as const;

/** Durée d'un relevé, et du répit après un changement : refaire la toile coûte une image ou deux. En ms. */
const WINDOW = 1000;
const REST = 600;
/** Les premières secondes, la carte graphique reçoit encore ses images : elles ne prouvent rien. */
const WARMUP = 2500;
/** Durée moyenne d'une image : au-delà de l'une, ça se voit ; en deçà de l'autre, un écran à 60 Hz ne perd rien. */
const SLOW = 1000 / 48;
const FINE = 1000 / 57;
/** Relevés lents de suite avant d'agir : une grosse explosion ne compte pas. */
const PATIENCE = 2;
/** Baisser doit rendre au moins cette part du temps d'une image, au bout de deux crans. */
const WORTH = 0.1;
/** Calme exigé avant de tenter de remonter, doublé à chaque échec ; et attente après une baisse inutile. */
const CALM = 10_000;
const CALM_MAX = 160_000;
const USELESS = 90_000;

/** Cran trouvé à la bataille précédente : la suivante ne recommence pas par saccader. */
let learned = 0;

export class Pace {
  private step: number;
  private rest = WARMUP;
  private sum = 0;
  private n = 0;
  private slow = 0;
  private fine = 0;
  /** Cran et durée d'image avant une descente en cours. */
  private descent: { step: number; ms: number } | null = null;
  /** Relevés restants avant de croire à une remontée. */
  private trial = 0;
  private calm = CALM;
  private idle = 0;

  constructor(start = learned) {
    this.step = start;
  }

  get ease(): number {
    return STEPS[this.step]!;
  }

  /** Le joueur a changé la qualité : ce qu'on savait ne vaut plus. */
  reset(): void {
    Object.assign(this, new Pace(0), { rest: REST });
    learned = 0;
  }

  /** À chaque image, avec le temps écoulé depuis la précédente. true : la résolution vient de changer. */
  frame(ms: number): boolean {
    if (this.rest > 0) {
      this.rest -= ms;
      return false;
    }
    this.sum += ms;
    this.n++;
    if (this.sum < WINDOW) return false;
    const mean = this.sum / this.n;
    const length = this.sum;
    this.sum = this.n = 0;
    this.idle = Math.max(0, this.idle - length);
    return mean > SLOW ? this.struggle(mean) : this.breathe(mean, length);
  }

  private struggle(mean: number): boolean {
    this.fine = 0;
    if (++this.slow < PATIENCE) return false;
    this.slow = 0;
    if (this.trial > 0) {
      // La remontée ne tient pas : on rend le cran, et on attendra plus longtemps avant de la retenter.
      this.calm = Math.min(CALM_MAX, this.calm * 2);
      return this.go(this.step + 1);
    }
    const from = this.descent;
    if (from && this.step - from.step >= PATIENCE && mean > from.ms * (1 - WORTH)) {
      this.idle = USELESS;
      return this.go(from.step);
    }
    if (this.idle > 0 || this.step === STEPS.length - 1) return false;
    this.descent ??= { step: this.step, ms: mean };
    return this.go(this.step + 1, this.descent);
  }

  private breathe(mean: number, length: number): boolean {
    this.slow = 0;
    this.descent = null;
    if (this.trial > 0) this.trial--;
    this.fine = mean < FINE ? this.fine + length : 0;
    if (this.step === 0 || this.fine < this.calm) return false;
    this.go(this.step - 1);
    this.trial = 5;
    return true;
  }

  private go(step: number, descent: Pace['descent'] = null): boolean {
    this.step = learned = Math.min(STEPS.length - 1, Math.max(0, step));
    this.descent = descent;
    this.trial = this.fine = 0;
    this.rest = REST;
    return true;
  }
}
