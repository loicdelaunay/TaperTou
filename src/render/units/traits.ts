import type { SkillId, UnitDef, WeaponDef, WeaponFx } from '../../sim/types';
import { clamp, mix } from './random';

/** Démarche : comment la baguette du marionnettiste fait avancer la figure. */
export type Gait = 'hop' | 'stomp' | 'gallop' | 'roll' | 'float' | 'slither';

/** Geste d'un coup. swing : fend vers l'avant · slam : écrase · throw : lance · shoot : tire, donc recule · spray : arrose · cheer : bras en l'air. */
export type Style = 'swing' | 'slam' | 'throw' | 'shoot' | 'spray' | 'cheer';

/** Tempérament d'une figure, tiré de sa fiche : rien ici ne change pendant la partie. */
export interface Traits {
  gait: Gait;
  /** Hauteur du corps en px-monde. */
  h: number;
  /** 0 = un humain, 1 = un géant : tout devient plus lent, plus bas et plus lourd. */
  heft: number;
  /** Longueur d'un pas et hauteur d'un petit saut, en px-monde. */
  step: number;
  hop: number;
  /** Balancement d'un pas à l'autre, en radians. */
  sway: number;
  /** Part du pas passée au sol. */
  dwell: number;
  /** Souplesse du carton : la tôle plie à peine. */
  flex: number;
  /** Figure plus longue que haute : elle bascule sur ses pattes au lieu de plier. */
  wide: boolean;
  /** Moteur qui tremble à l'arrêt. */
  engine: boolean;
  /** Hauteur de vol. */
  lift: number;
  organic: boolean;
  mech: boolean;
  undead: boolean;
}

const RIGID: Record<UnitDef['look']['rig'], number> = { biped: 1, brute: 0.8, beast: 0.75, rider: 0.8, vehicle: 0.4, mech: 0.4, hover: 0.7, serpent: 1.25 };

export function traitsOf(def: UnitDef): Traits {
  const { rig, scale } = def.look;
  const h = 120 * scale;
  const heft = clamp((def.radius - 22) / 42);
  const mech = def.tags.includes('mech');
  const quick = def.speed / h > 0.75;
  let gait: Gait;
  if (rig === 'hover') gait = 'float';
  else if (rig === 'serpent') gait = 'slither';
  else if (rig === 'vehicle') gait = 'roll';
  else if (rig === 'rider' || (rig === 'beast' && quick)) gait = 'gallop';
  else gait = heft > 0.6 || (rig === 'beast' && !quick) ? 'stomp' : 'hop';
  const stride: Record<Gait, number> = { hop: mix(0.4, 0.34, heft), stomp: 0.21, gallop: 0.42, roll: 0.3, float: 0.6, slither: 0.5 };
  const rise: Record<Gait, number> = { hop: mix(0.062, 0.03, heft * 2), stomp: 0.016, gallop: 0.075, roll: 0.01, float: 0, slither: 0.012 };
  return {
    gait, h, heft, mech,
    step: h * stride[gait],
    hop: h * rise[gait],
    sway: gait === 'stomp' ? 0.045 : gait === 'gallop' ? 0.075 : mix(0.1, 0.06, heft * 2),
    dwell: mix(0.1, 0.24, heft),
    flex: RIGID[rig] * (mech ? 0.6 : 1) * mix(1, 0.6, heft),
    wide: rig === 'beast' || rig === 'rider' || rig === 'vehicle',
    engine: rig === 'vehicle' && def.age >= 3 && def.race !== 'reptiles',
    lift: rig === 'hover' ? Math.min(26, 10 + h * 0.07) : 0,
    organic: def.tags.includes('organic'),
    undead: def.tags.includes('undead'),
  };
}

const THROWN: ReadonlySet<WeaponFx> = new Set(['stone', 'javelin', 'bone', 'boulder', 'dart', 'grenade', 'poison', 'acid', 'soul', 'holy']);
const CRUSHING: ReadonlySet<WeaponFx> = new Set(['hammer', 'club', 'stomp']);

/** Force du recul (tir) ou de l'élan (lancer) selon l'arme. */
const KICK: Partial<Record<WeaponFx, number>> = {
  arrow: 0.35, bolt: 0.6, musket: 1.1, cannonball: 1.5, bullet: 0.5, shotgun: 1.3, sniper: 1.2, shell: 1.5, rocket: 1, laser: 0.35, plasma: 0.7, rail: 1.2,
  lightning: 0.45, flame: 0.5, stone: 1, javelin: 1.3, bone: 1, boulder: 1.2, dart: 0.7, grenade: 1.1, poison: 0.6, acid: 0.6, soul: 0.5, holy: 0.5,
};

export interface Gesture {
  style: Style;
  gain: number;
}

export function gestureOf(def: UnitDef, w: WeaponDef): Gesture {
  // Un engin de siège ne lance pas avec le bras : même un rocher le fait reculer sur ses roues.
  const arm = def.look.rig !== 'vehicle' && def.look.rig !== 'beast';
  if (w.kind === 'melee') return { style: CRUSHING.has(w.fx) && def.radius >= 28 ? 'slam' : 'swing', gain: 1 };
  if (w.kind === 'cone') return { style: w.fx === 'shotgun' ? 'shoot' : 'spray', gain: 1 };
  return { style: THROWN.has(w.fx) && arm ? 'throw' : 'shoot', gain: KICK[w.fx] ?? 0.7 };
}

/** Geste qui conclut une compétence, une fois l'incantation finie. pose = null : on reste bras levés. */
export function skillGesture(id: SkillId, def: UnitDef): Gesture & { strike: boolean } {
  switch (id) {
    case 'bash':
    case 'cleave':
    case 'execute':
      return { style: 'swing', gain: 1.35, strike: true };
    case 'stomp':
      return { style: 'slam', gain: 1.4, strike: true };
    case 'volley':
    case 'aimed':
      return { ...gestureOf(def, def.weapon), gain: 1.3, strike: true };
    case 'grenade':
    case 'net':
    case 'cloud':
      return { style: 'throw', gain: 1.2, strike: true };
    case 'barrage':
      return { style: def.weapon.kind === 'melee' ? 'cheer' : 'shoot', gain: 1.1, strike: def.weapon.kind !== 'melee' };
    case 'flame':
      return { style: 'spray', gain: 1.2, strike: true };
    default:
      return { style: 'cheer', gain: 1, strike: false };
  }
}
