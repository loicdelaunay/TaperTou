import { Sprite, Texture } from 'pixi.js';
import type { Camera } from './camera';

/** Secondes entre deux ralentis, et entre deux à-coups de caméra. */
const SLOW_REST = 3.5;
const JOLT_REST = 0.22;
/** Un ralenti finit en douceur. */
const SLOW_FADE = 0.12;

/** Les grands moments : ralenti, éclair, à-coup de caméra. Dosés ici, pour qu'une mêlée reste regardable. */
export class Drama {
  /** Éclair plein écran, à poser au-dessus de la scène. */
  readonly flash = new Sprite({ texture: Texture.WHITE, visible: false });
  private slow = 1;
  private slowLeft = 0;
  private sinceSlow = 99;
  private glare = 0;
  private glareLeft = 0;
  private glareTotal = 1;
  private jolt = 0;
  private way = 1;
  private sinceJolt = 99;

  constructor(private readonly camera: Camera) {}

  /** Un ralenti est un événement : pas deux de suite, sauf si le nouveau est plus fort que celui en cours. */
  slowmo(factor: number, ms: number): void {
    const allowed = this.slowLeft > 0 ? factor < this.slow : this.sinceSlow > SLOW_REST;
    if (this.camera.still || factor >= 1 || !allowed) return;
    this.slow = Math.max(0.05, factor);
    this.slowLeft = Math.max(this.slowLeft, Math.min(1.2, ms / 1000));
    this.sinceSlow = 0;
  }

  /** Un éclair plein écran reste toujours modéré : confort visuel d'abord. */
  light(color: string, alpha: number, ms: number): void {
    const a = Math.min(this.camera.still ? 0.12 : 0.55, alpha);
    if (this.glareLeft > 0 && a <= this.flash.alpha) return;
    this.flash.tint = color;
    this.glare = a;
    this.glareLeft = this.glareTotal = Math.max(0.01, ms / 1000);
  }

  /** Coup porté pendant ce tick : seul le plus gros compte. */
  blow(force: number, dir: number): void {
    if (force <= this.jolt) return;
    this.jolt = force;
    this.way = dir;
  }

  /** Fin du tick : la caméra sent le plus gros coup, s'il en vaut la peine. */
  settle(): void {
    if (this.jolt > 0.06 && this.sinceJolt > JOLT_REST) {
      this.camera.kick(this.way, Math.min(1, this.jolt * 1.5));
      this.sinceJolt = 0;
    }
    this.jolt = 0;
  }

  /** Avance d'une image et renvoie la vitesse du temps, 0..1. */
  update(dt: number): number {
    this.sinceJolt += dt;
    this.sinceSlow += dt;
    if (this.glareLeft > 0) {
      this.glareLeft -= dt;
      this.flash.visible = this.glareLeft > 0;
      this.flash.alpha = this.glare * Math.max(0, this.glareLeft / this.glareTotal) ** 1.6;
      this.flash.width = this.camera.width;
      this.flash.height = this.camera.height;
    }
    if (this.slowLeft <= 0) return 1;
    this.slowLeft -= dt;
    if (this.slowLeft <= 0) return 1;
    return this.slowLeft < SLOW_FADE ? 1 + (this.slow - 1) * (this.slowLeft / SLOW_FADE) : this.slow;
  }

  reset(): void {
    this.slowLeft = this.glareLeft = this.jolt = 0;
    this.flash.visible = false;
  }
}
