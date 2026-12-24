import type { UnitDef } from '../../types';
import { unit } from '../templates';

/** Unités qui ne s'achètent pas : invocations, largages, relevés. Elles suivent l'âge de leur propriétaire. */
export const SUMMONS: UnitDef[] = [
  unit({
    id: 'undead_risen', race: 'undead', age: 0, role: 'summon',
    name: { fr: 'Relevé du matin', en: 'Early Riser' }, flavor: { fr: 'Pas du matin.', en: 'Not a morning person.' },
    look: { rig: 'biped', scale: 0.95, prompt: 'a crooked skeleton fresh out of the ground, dirt falling from its bones, clawing hands' },
  }),
  unit({
    id: 'machines_sentinel', race: 'machines', age: 0, role: 'summon',
    name: { fr: 'Sentinelle Colosse', en: 'Colossus Sentinel' }, flavor: { fr: 'Livrée sans montage.', en: 'Delivered assembled.' },
    tune: { hp: 9, armor: 6, radius: 2.4, speed: 0.12, dmg: 1.5 }, armorType: 'plate', tags: ['large'],
    weapon: { kind: 'projectile', fx: 'bullet', type: 'pierce', range: 420, cooldown: 0.5, windup: 0.12, projSpeed: 900, pen: 2, burst: 2, burstDelay: 0.1 },
    look: { rig: 'mech', scale: 1.9, prompt: 'a squat armored sentry robot dropped from the sky, four stubby legs, twin cannons, hazard stripes' },
  }),
];
