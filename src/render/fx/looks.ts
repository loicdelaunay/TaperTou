import type { WeaponFx } from '../../sim/index';
import type { PieceName } from './pieces';
import { TINT } from './recipes';
import type { Noise } from './words';

/**
 * L'allure de chaque famille d'arme : projectile, traîne, bouche, impact et bruit. Une ligne par famille ; TypeScript
 * refuse d'en oublier une.
 */

/** Façon dont un coup marque sa cible. */
export type Impact =
  | 'slash' | 'claw' | 'bite' | 'punch' | 'smash' | 'thrust' | 'grind' | 'whip' | 'stomp'
  | 'prick' | 'bullet' | 'blast' | 'fire' | 'laser' | 'plasma' | 'zap' | 'goo' | 'soul' | 'holy';
/** Façon dont une zone explose. */
export type Blast = 'fire' | 'rock' | 'goo' | 'plasma' | 'zap' | 'soul' | 'holy' | 'flame' | 'stomp' | 'prick';
/** Traîne : ruban d'un seul tenant, languettes semées le long de la courbe, ou bouffées. */
export type Trail = 'ribbon' | 'strips' | 'smoke' | 'drops' | 'glitter';

export interface WeaponLook {
  /** Case de la planche « projectiles », ou pièce de l'atelier. */
  shot: number | PieceName;
  size: number;
  /** Vrille en rad/s ; 0 = dans l'axe de la trajectoire. */
  spin: number;
  trail: Trail;
  /** Couleur de la traîne, null = celle du joueur. */
  tint: number | null;
  /** Longueur du ruban, en px-monde. */
  tail: number;
  /** Case de fx_muzzle, -1 = pas de flamme à la bouche. */
  flash: number;
  /** Fumée à la bouche, et douille éjectée. */
  smoke?: boolean;
  casing?: boolean;
  /** Reste planté dans ce qu'il touche. */
  sticks?: boolean;
  impact: Impact;
  blast: Blast;
  noise: readonly Noise[];
}

const melee = (impact: Impact, noise: readonly Noise[], blast: Blast = 'rock'): WeaponLook =>
  ({ shot: 0, size: 1, spin: 13, trail: 'ribbon', tint: null, tail: 40, flash: -1, impact, blast, noise });
const thrown = (shot: number, o: Partial<WeaponLook>): WeaponLook =>
  ({ shot, size: 1, spin: 0, trail: 'ribbon', tint: null, tail: 64, flash: -1, impact: 'prick', blast: 'prick', noise: ['tchak'], ...o });
const fired = (shot: number, flash: number, o: Partial<WeaponLook>): WeaponLook =>
  ({ shot, size: 1, spin: 0, trail: 'ribbon', tint: TINT.gold, tail: 110, flash, impact: 'bullet', blast: 'fire', noise: ['paf', 'tchak'], ...o });
const magic = (shot: number | PieceName, o: Partial<WeaponLook>): WeaponLook =>
  ({ shot, size: 1, spin: 0, trail: 'ribbon', tint: TINT.cyan, tail: 90, flash: -1, impact: 'plasma', blast: 'plasma', noise: ['zap'], ...o });

export const LOOKS: Record<WeaponFx, WeaponLook> = {
  fist: melee('punch', ['paf', 'bam']),
  claw: melee('claw', ['ouille', 'tchak']),
  bite: melee('bite', ['crac', 'ouille']),
  club: melee('smash', ['bam', 'vlan']),
  spear: { ...melee('thrust', ['tchak'], 'prick'), shot: 1, spin: 0, sticks: true },
  sword: melee('slash', ['tchak', 'vlan']),
  axe: { ...melee('slash', ['tchak', 'crac']), shot: 19, spin: 15 },
  hammer: melee('smash', ['bam', 'vlan', 'boum']),
  whip: melee('whip', ['vlan', 'tchak']),
  saw: melee('grind', ['crac']),
  drill: melee('grind', ['crac', 'tchak']),
  stomp: melee('stomp', ['boum', 'bam'], 'stomp'),

  stone: thrown(0, { spin: 13, tail: 40, impact: 'punch', blast: 'rock', noise: ['bing', 'paf'] }),
  javelin: thrown(1, { size: 1.1, tail: 80, sticks: true }),
  arrow: thrown(2, { tail: 78, sticks: true }),
  bolt: thrown(3, { tail: 70, sticks: true }),
  bone: thrown(4, { spin: 15, tail: 44, impact: 'punch', blast: 'rock', noise: ['crac', 'paf'] }),
  boulder: thrown(5, { size: 1.15, spin: 4.5, trail: 'strips', impact: 'smash', blast: 'rock', noise: ['vlan', 'bam'] }),
  dart: thrown(6, { size: 0.95, tail: 48, sticks: true }),

  musket: fired(7, 2, { tint: TINT.cream, tail: 120, smoke: true }),
  cannonball: fired(8, 5, { size: 0.95, trail: 'smoke', smoke: true, impact: 'blast', noise: ['boum'] }),
  bullet: fired(9, 0, { size: 0.72, tail: 84, casing: true }),
  shotgun: fired(9, 4, { size: 0.5, tail: 56, casing: true }),
  sniper: fired(9, 3, { size: 0.9, tail: 190, casing: true }),
  shell: fired(10, 6, { size: 0.95, tail: 130, smoke: true, casing: true, impact: 'blast', noise: ['boum'] }),
  rocket: fired(11, 5, { size: 1.05, trail: 'smoke', smoke: true, impact: 'blast', noise: ['boum'] }),
  grenade: fired(12, -1, { size: 0.95, spin: 9, trail: 'strips', tint: null, impact: 'blast', noise: ['boum'] }),
  flame: fired(18, -1, { size: 0.85, trail: 'glitter', tint: TINT.orange, impact: 'fire', blast: 'flame', noise: ['pouf'] }),

  laser: magic('foil', { size: 0.62, tint: null, tail: 0, impact: 'laser' }),
  plasma: magic(13, { spin: 7, tail: 70 }),
  rail: magic(16, { size: 1.15, tail: 260, impact: 'laser' }),
  lightning: magic('crackle', { size: 1.1, tail: 0, impact: 'zap', blast: 'zap' }),
  acid: magic(14, { trail: 'drops', tint: TINT.lime, impact: 'goo', blast: 'goo', noise: ['splotch'] }),
  poison: magic(14, { size: 0.85, trail: 'drops', tint: TINT.green, impact: 'goo', blast: 'goo', noise: ['splotch'] }),
  soul: magic(15, { tint: TINT.ghost, impact: 'soul', blast: 'soul', noise: ['bing', 'pouf'] }),
  holy: magic('popGold', { size: 0.36, spin: 6, trail: 'glitter', tint: TINT.gold, impact: 'holy', blast: 'holy', noise: ['bing'] }),
};
