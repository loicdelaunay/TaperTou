import type { AgeId, RaceId, ShopRole, UnitDef } from '../types';
import { HUMANS } from './units/humans';
import { REPTILES } from './units/reptiles';
import { MACHINES } from './units/machines';
import { UNDEAD } from './units/undead';
import { SUMMONS } from './units/summons';

export { AGES } from './ages';
export { RACES, RACE_IDS } from './races';
export { TECHS, TECH_BY_ID, techTree } from './techs';
export { TURRETS, TURRET_TYPES } from './turrets';
export { POWERS } from './powers';
export { MAPS, MUTATORS, DIFFICULTIES, PERSONALITIES } from './misc';
export { MISSIONS, getMission } from './missions';
export type { MissionDef, MissionFoe, ObjectiveDef } from './missions';

/** Toutes les fiches, par id. */
export const UNITS: Readonly<Record<string, UnitDef>> = Object.fromEntries(
  [...HUMANS, ...REPTILES, ...MACHINES, ...UNDEAD, ...SUMMONS].map((u) => [u.id, u]),
);

export function getUnit(id: string): UnitDef {
  const d = UNITS[id];
  if (!d) throw new Error(`Unité inconnue : ${id}`);
  return d;
}

export const SHOP_ROLES = ['melee', 'ranged', 'heavy', 'fast', 'special', 'giant', 'champion'] as const satisfies readonly ShopRole[];

export const unitFor = (race: RaceId, age: AgeId, role: Exclude<ShopRole, 'champion'>): UnitDef => getUnit(`${race}_${age}_${role}`);

export const CHAMPIONS: Readonly<Record<RaceId, UnitDef>> = {
  humans: getUnit('humans_champion'),
  reptiles: getUnit('reptiles_champion'),
  machines: getUnit('machines_champion'),
  undead: getUnit('undead_champion'),
};
