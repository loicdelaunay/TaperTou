import type { AgeId, UnitDef, UnitRole } from '../../types';
import { unit } from '../templates';

/** PROVISOIRE : remplacé par le vrai roster. */
const roles: UnitRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special', 'giant'];
export const UNDEAD: UnitDef[] = [
  ...[0, 1, 2, 3, 4, 5].flatMap((age) => roles.map((role) => unit({
    race: 'undead', age: age as AgeId, role,
    name: { fr: `undead ${age} ${role}`, en: `undead ${age} ${role}` }, flavor: { fr: '', en: '' },
    look: { rig: 'biped', scale: 1, prompt: '' },
  }))),
  unit({ race: 'undead', age: 0, role: 'champion', name: { fr: 'Champion', en: 'Champion' }, flavor: { fr: '', en: '' }, look: { rig: 'brute', scale: 1.4, prompt: '' } }),
];

/** Invocations de la race (ids libres, préfixés par la race). Elles suivent l'âge de leur propriétaire. */
export const UNDEAD_SUMMONS: UnitDef[] = [
  unit({
    id: 'undead_risen', race: 'undead', age: 0, role: 'summon',
    name: { fr: 'Relevé du matin', en: 'Early Riser' }, flavor: { fr: 'Pas du matin.', en: 'Not a morning person.' },
    look: { rig: 'biped', scale: 0.95, prompt: 'a crooked skeleton fresh out of the ground, dirt falling from its bones, clawing hands' },
  }),
];
