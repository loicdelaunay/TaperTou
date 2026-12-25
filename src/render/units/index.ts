import type { Renderer } from 'pixi.js';
import { settings } from '../../app/store';
import type { Team, UnitDef } from '../../sim/types';
import type { UnitView, UnitViewFactory } from '../contracts';
import { Sheet } from './drape';
import { installPaper } from './paper';
import { unitPortrait } from './portrait';
import { drawProps, type Props } from './props';
import { PuppetView, type Workshop } from './view';
import { Wardrobe } from './wardrobe';

export { unitPortrait } from './portrait';

/** Au-delà, les corps restent moins longtemps au sol et les feuilles ont moins de colonnes. */
const CROWD = 90;
/** Portée d'un tremblement de plancher, en px-monde. */
const QUAKE = 260;

class PuppetWorkshop implements Workshop, UnitViewFactory {
  readonly props: Props = drawProps();
  readonly gentle = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private readonly wardrobe: Wardrobe;
  private readonly live = new Set<PuppetView>();
  private readonly near = new Sheet(4, 6);
  private readonly nearWide = new Sheet(6, 4);
  /** Dans la cohue. Autant de rangées : c'est de haut en bas que les figures plient. */
  private readonly packed = new Sheet(2, 6);
  private readonly packedWide = new Sheet(4, 4);
  private readonly far = new Sheet(2, 3);
  private count = 0;

  constructor(renderer: Renderer) {
    installPaper(renderer);
    this.wardrobe = new Wardrobe(renderer, () => this.quality);
    renderer.runners.destroy.add(this);
  }

  get quality(): 'low' | 'medium' | 'high' {
    return settings.peek().quality;
  }
  get crowded(): boolean {
    return this.live.size > CROWD;
  }

  sheet(wide: boolean, near: boolean): Sheet {
    if (!near) return this.far;
    if (this.crowded) return wide ? this.packedWide : this.packed;
    return wide ? this.nearWide : this.near;
  }
  freshSheet(wide: boolean): Sheet {
    return wide ? new Sheet(8, 6) : new Sheet(6, 8);
  }

  preload(def: UnitDef): Promise<void> {
    return this.wardrobe.ready(def);
  }

  create(def: UnitDef, color: string, _team: Team): UnitView {
    const v = new PuppetView(def, Number.parseInt(color.slice(1), 16), this.wardrobe.wear(def), this, ++this.count);
    this.live.add(v);
    return v;
  }

  portrait(def: UnitDef, color: string, size: number): Promise<string> {
    return unitPortrait(def, color, size);
  }

  quake(from: PuppetView, power: number): void {
    for (const v of this.live) {
      if (v === from) continue;
      const d = Math.hypot(v.wx - from.wx, (v.wy - from.wy) * 1.5);
      if (d < QUAKE) v.jolt(power * (1 - d / QUAKE));
    }
  }

  rise(from: PuppetView): void {
    for (const v of this.live) if (v.dying && v.race === from.race && Math.hypot(v.wx - from.wx, v.wy - from.wy) < 70) v.hurry();
  }

  forget(v: PuppetView): void {
    this.live.delete(v);
  }

  /** Fin de la partie : appelé par PixiJS quand le moteur de rendu est détruit. */
  destroy(): void {
    this.wardrobe.destroy();
    this.props.texture.destroy(true);
  }
}

export function createUnitFactory(renderer: Renderer): UnitViewFactory {
  return new PuppetWorkshop(renderer);
}
