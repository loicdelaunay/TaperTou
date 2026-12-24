import type { Renderer } from 'pixi.js';
import type { MatchConfig } from '../../sim/types';
import type { BaseView, OutpostView } from '../contracts';
import { Outpost } from './outpost';
import { Base } from './view';

/** Base d'un joueur. S'affiche quand ses images sont prêtes (voir `ready`). Prévu pour le rendu WebGL. */
export const createBaseView = (renderer: Renderer, config: MatchConfig, player: number): BaseView => new Base(renderer, config, player);

/** Avant-poste d'indice `index` dans SimState.outposts. */
export const createOutpostView = (renderer: Renderer, index: number): OutpostView => new Outpost(renderer, index);
