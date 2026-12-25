/** Point d'entrée public de la simulation. Le reste de l'application n'importe que d'ici. */
export * from './types';
export * from './constants';
export { computeStats, createMatch, refreshPlayer, spawnUnit } from './state';
export { step } from './step';
export { wearOf } from './fight';
export { hashState } from './rng';
export * from './queries';
export { baseCenter, dirOf, gateOf, worldWidth } from './layout';
export { socketPos } from './structures';
export * from './data/index';
export * from './modes/index';

import type { SimState } from './types';
export const serialize = (s: SimState): string => JSON.stringify(s);
export const deserialize = (json: string): SimState => JSON.parse(json) as SimState;
