import { DT } from '../../sim/constants';

/** Vitesses qu'on s'attend à rencontrer : on s'y cale, sinon les animations trembleraient avec la mesure. */
const STEPS = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8];
const WINDOW = 0.5;

/**
 * Mesure la vitesse de la partie d'après les ticks reçus. Le moteur de rendu ne connaît que des images et des ticks ;
 * sans cette mesure, une partie accélérée montrerait des coups portés au ralenti.
 */
export class Tempo {
  value = 1;
  private ticks = 0;
  private time = 0;

  tick(): void {
    this.ticks++;
  }

  update(dt: number): number {
    this.time += dt;
    if (this.time >= WINDOW) {
      const raw = (this.ticks * DT) / this.time;
      // En pause, les marionnettes continuent de respirer.
      this.value = raw === 0 ? 1 : STEPS.reduce((best, s) => (Math.abs(Math.log(raw / s)) < Math.abs(Math.log(raw / best)) ? s : best));
      this.ticks = 0;
      this.time = 0;
    }
    return this.value;
  }
}
