import type { Renderer } from 'pixi.js';
import type { Settings } from '../../app/contracts';
import type { MatchConfig } from '../../sim/types';
import type { BaseView, FxLayer, OutpostView, UnitViewFactory } from '../contracts';

/** Modules assemblés par la scène. Passés de l'extérieur : les pages d'essai et les tests en fournissent d'autres. */
export interface Parts {
  createUnitFactory(renderer: Renderer): UnitViewFactory;
  createFxLayer(renderer: Renderer, settings: Settings): FxLayer;
  createBaseView(renderer: Renderer, config: MatchConfig, player: number): BaseView;
  createOutpostView(renderer: Renderer, index: number): OutpostView;
}
