/**
 * Point d'entrée du rendu : la scène (src/render/world) et les modules qu'elle assemble.
 * L'import de tête évite l'évaluation de code généré, interdite par la politique de sécurité de la page dans Electron.
 */
import 'pixi.js/unsafe-eval';
import type { Settings } from '../app/contracts';
import { createBaseView, createOutpostView } from './bases/index';
import type { BattleRenderer } from './contracts';
import { createFxLayer } from './fx/index';
import { createUnitFactory } from './units/index';
import { Engine } from './world/engine';

export type { BattleRenderer, Pick } from './contracts';

/** La carte graphique est-elle joignable ? Sans WebGL 2, createRenderer échoue. */
export const canDraw = (): boolean => document.createElement('canvas').getContext('webgl2') !== null;

export const createRenderer = (host: HTMLElement, settings: Settings): Promise<BattleRenderer> =>
  Engine.create(host, settings, { createUnitFactory, createFxLayer, createBaseView, createOutpostView });
