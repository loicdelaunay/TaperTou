import type { AgeId, UnitDef, UnitRole } from '../../types';
import { unit } from '../templates';

/** PROVISOIRE : remplacé par le vrai roster. */
const roles: UnitRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special', 'giant'];
export const MACHINES: UnitDef[] = [
  ...[0, 1, 2, 3, 4, 5].flatMap((age) => roles.map((role) => unit({
    race: 'machines', age: age as AgeId, role,
    name: { fr: `machines ${age} ${role}`, en: `machines ${age} ${role}` }, flavor: { fr: '', en: '' },
    look: { rig: 'biped', scale: 1, prompt: '' },
  }))),
  unit({ race: 'machines', age: 0, role: 'champion', name: { fr: 'Champion', en: 'Champion' }, flavor: { fr: '', en: '' }, look: { rig: 'brute', scale: 1.4, prompt: '' } }),
];

/** Invocations de la race (ids libres, préfixés par la race). Elles suivent l'âge de leur propriétaire. */
export const MACHINES_SUMMONS: UnitDef[] = [
  unit({
    id: 'machines_sentinel', race: 'machines', age: 0, role: 'summon',
    name: { fr: 'Sentinelle Colosse', en: 'Colossus Sentinel' }, flavor: { fr: 'Livrée sans montage.', en: 'Delivered assembled.' },
    tune: { hp: 9, armor: 6, radius: 2.4, speed: 0.12, dmg: 1.5 }, armorType: 'plate', tags: ['large'],
    weapon: { kind: 'projectile', fx: 'bullet', type: 'pierce', range: 420, cooldown: 0.5, windup: 0.12, projSpeed: 900, pen: 2, burst: 2, burstDelay: 0.1 },
    look: { rig: 'mech', scale: 1.9, prompt: 'a squat armored sentry robot dropped from the sky, four stubby legs, twin cannons, hazard stripes' },
  }),
];
