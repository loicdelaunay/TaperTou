/**
 * Un écran qui change sous une souris immobile glisse de nouveaux éléments sous elle : le navigateur annonce un survol,
 * mais le joueur n'a rien demandé. L'infobulle attend alors que la souris bouge vraiment.
 */
export class Hover {
  private x = NaN;
  private y = NaN;
  private idle = false;
  private waiting: (() => void) | null = null;

  /** Un élément passe sous la souris. Au même endroit que le dernier geste, c'est lui qui est venu, pas elle. */
  over(x: number, y: number): void {
    this.idle = Math.abs(x - this.x) < 1 && Math.abs(y - this.y) < 1;
  }
  /** Vrai geste du joueur. */
  move(x: number, y: number): void {
    this.press(x, y);
    this.idle = false;
    const show = this.waiting;
    this.waiting = null;
    show?.();
  }
  /** Un clic dit où est la souris, sans rien demander de plus. */
  press(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }
  /** Montre tout de suite ce que le joueur est venu survoler, ou au prochain mouvement. */
  ask(show: () => void): void {
    if (this.idle) this.waiting = show;
    else show();
  }
  forget(): void {
    this.waiting = null;
  }
}
