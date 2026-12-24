import type { AgeId, UnitDef, UnitRole } from '../../types';
import { unit } from '../templates';

/** PROVISOIRE : remplacé par le vrai roster. */
const roles: UnitRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special', 'giant'];
export const REPTILES: UnitDef[] = [
  ...[0, 1, 2, 3, 4, 5].flatMap((age) => roles.map((role) => unit({
    race: 'reptiles', age: age as AgeId, role,
    name: { fr: `reptiles ${age} ${role}`, en: `reptiles ${age} ${role}` }, flavor: { fr: '', en: '' },
    look: { rig: 'biped', scale: 1, prompt: '' },
  }))),
  unit({ race: 'reptiles', age: 0, role: 'champion', name: { fr: 'Champion', en: 'Champion' }, flavor: { fr: '', en: '' }, look: { rig: 'brute', scale: 1.4, prompt: '' } }),
];

/** Invocations de la race (ids libres, préfixés par la race). */
export const REPTILES_SUMMONS: UnitDef[] = [];
