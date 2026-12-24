import type { UnitDef } from '../../types';
import { HUMANS_SUMMONS } from './humans';
import { MACHINES_SUMMONS } from './machines';
import { REPTILES_SUMMONS } from './reptiles';
import { UNDEAD_SUMMONS } from './undead';

/** Unités qui ne s'achètent pas : invocations, largages, relevés. */
export const SUMMONS: UnitDef[] = [...HUMANS_SUMMONS, ...REPTILES_SUMMONS, ...MACHINES_SUMMONS, ...UNDEAD_SUMMONS];
