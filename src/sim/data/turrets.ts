import type { AgeId, LText, TurretDef, TurretType, WeaponDef, WeaponFx } from '../types';
import { AGES } from './ages';

/**
 * Tourelles : 4 familles x 6 âges.
 *  gunner  : cadence élevée, anti-infanterie
 *  mortar  : zone, tir en cloche, portée minimale
 *  breaker : lent, gros dégâts perforants, anti-blindage et anti-géant
 *  control : ralentit, enracine ou étourdit
 */
interface Row {
  name: LText;
  fx: WeaponFx;
  type: WeaponDef['type'];
  prompt: string;
}

const T: Record<TurretType, { cost: number; dmg: number; pen: number; desc: LText; weapon: Omit<WeaponDef, 'dmg' | 'pen' | 'type' | 'fx'>; rows: Row[] }> = {
  gunner: {
    cost: 140, dmg: 20, pen: 0.6,
    desc: { fr: 'Tir rapide contre l\'infanterie.', en: 'Rapid fire against infantry.' },
    weapon: { kind: 'projectile', range: 470, cooldown: 0.75, windup: 0, projSpeed: 820, knock: 14 },
    rows: [
      { name: { fr: 'Lance-caillou nerveux', en: 'Twitchy Pebble-Thrower' }, fx: 'stone', type: 'blunt', prompt: 'primitive wooden sling turret made of bent branches, bones and leather straps, loaded with pebbles' },
      { name: { fr: 'Scorpion à flèches', en: 'Arrow Scorpion' }, fx: 'arrow', type: 'pierce', prompt: 'ancient roman scorpio ballista on a bronze and wood swivel mount, loaded with arrows' },
      { name: { fr: 'Arbalète à répétition', en: 'Repeating Crossbow' }, fx: 'bolt', type: 'pierce', prompt: 'medieval multi-shot repeating crossbow turret with iron gears and a bolt magazine' },
      { name: { fr: 'Orgue à mousquets', en: 'Musket Organ' }, fx: 'musket', type: 'pierce', prompt: 'ribauldequin organ gun with a row of brass musket barrels on a wooden swivel' },
      { name: { fr: 'Mitrailleuse « Politesse »', en: '"Manners" Machine Gun' }, fx: 'bullet', type: 'pierce', prompt: 'heavy modern twin machine gun turret with ammo belts, armor shield and painted teeth' },
      { name: { fr: 'Gatling à plasma', en: 'Plasma Gatling' }, fx: 'plasma', type: 'energy', prompt: 'futuristic hovering rotary plasma gatling turret with glowing coils' },
    ],
  },
  mortar: {
    cost: 190, dmg: 38, pen: 0.8,
    desc: { fr: 'Tir en cloche qui frappe tout un groupe. Aveugle au pied du mur.', en: 'Lobbed shot that hits a whole group. Blind right below the wall.' },
    weapon: { kind: 'lob', range: 640, minRange: 170, cooldown: 2.6, windup: 0, projSpeed: 460, splash: 88, knock: 150 },
    rows: [
      { name: { fr: 'Bascule à rochers', en: 'Rock Seesaw' }, fx: 'boulder', type: 'blunt', prompt: 'primitive seesaw catapult made of a log and stones, flinging boulders' },
      { name: { fr: 'Onagre grognon', en: 'Grumpy Onager' }, fx: 'boulder', type: 'blunt', prompt: 'ancient roman onager catapult with twisted ropes and a leather sling' },
      { name: { fr: 'Mangonneau', en: 'Mangonel' }, fx: 'boulder', type: 'blunt', prompt: 'medieval mangonel catapult with iron reinforcements and a burning tar load' },
      { name: { fr: 'Mortier ventru', en: 'Potbellied Mortar' }, fx: 'cannonball', type: 'explosive', prompt: 'fat bronze 17th century siege mortar with an engraved angry face' },
      { name: { fr: 'Obusier lourd', en: 'Heavy Howitzer' }, fx: 'shell', type: 'explosive', prompt: 'modern heavy howitzer turret with hydraulic recoil and stacked shells' },
      { name: { fr: 'Lance-étoiles', en: 'Star Lobber' }, fx: 'plasma', type: 'explosive', prompt: 'futuristic gravity mortar launching glowing miniature stars' },
    ],
  },
  breaker: {
    cost: 230, dmg: 96, pen: 2.2,
    desc: { fr: 'Un seul tir, très lent, qui perce les plus gros blindages.', en: 'One very slow shot that pierces the thickest armor.' },
    weapon: { kind: 'projectile', range: 560, cooldown: 3.1, windup: 0, projSpeed: 980, knock: 190 },
    rows: [
      { name: { fr: 'Pieu à ressort', en: 'Spring Stake' }, fx: 'javelin', type: 'pierce', prompt: 'primitive turret launching huge sharpened stakes with a bent sapling' },
      { name: { fr: 'Baliste à harpon', en: 'Harpoon Ballista' }, fx: 'javelin', type: 'pierce', prompt: 'large ancient ballista firing a bronze harpoon with a rope' },
      { name: { fr: 'Perce-armure', en: 'Armor Poker' }, fx: 'bolt', type: 'pierce', prompt: 'giant medieval siege crossbow on an iron turntable with a steel bolt' },
      { name: { fr: 'Couleuvrine', en: 'Culverin' }, fx: 'cannonball', type: 'blunt', prompt: 'long bronze culverin cannon with a dragon mouth muzzle' },
      { name: { fr: 'Canon antichar', en: 'Anti-tank Gun' }, fx: 'shell', type: 'blunt', prompt: 'modern anti-tank gun with a long barrel, muzzle brake and hazard stripes' },
      { name: { fr: 'Railgun « Pardon »', en: '"Pardon Me" Railgun' }, fx: 'rail', type: 'energy', prompt: 'futuristic railgun turret with two glowing parallel rails and capacitor banks' },
    ],
  },
  control: {
    cost: 170, dmg: 16, pen: 0.6,
    desc: { fr: 'Peu de dégâts, mais ralentit ou étourdit tout ce qui approche.', en: 'Little damage, but slows or stuns whatever comes near.' },
    weapon: { kind: 'lob', range: 430, cooldown: 2.4, windup: 0, projSpeed: 520, splash: 80, knock: 20 },
    rows: [
      { name: { fr: 'Pot de boue', en: 'Mud Pot' }, fx: 'acid', type: 'blunt', prompt: 'primitive turret throwing clay pots full of sticky mud' },
      { name: { fr: 'Cracheur de poix', en: 'Pitch Spitter' }, fx: 'acid', type: 'blunt', prompt: 'ancient bronze cauldron turret spitting black sticky pitch' },
      { name: { fr: 'Chaudron d\'huile', en: 'Oil Cauldron' }, fx: 'acid', type: 'energy', prompt: 'medieval iron cauldron with boiling oil on a tilting chain mechanism' },
      { name: { fr: 'Boîte à mitraille gluante', en: 'Gluey Grapeshot' }, fx: 'acid', type: 'blunt', prompt: 'gunpowder era brass pump cannon spraying green alchemical glue' },
      { name: { fr: 'Bobine Tesla', en: 'Tesla Coil' }, fx: 'lightning', type: 'energy', prompt: 'crackling tesla coil tower with copper rings, sparks and warning signs' },
      { name: { fr: 'Projecteur cryo', en: 'Cryo Projector' }, fx: 'plasma', type: 'energy', prompt: 'futuristic cryo projector turret with frozen blue crystals and coolant tanks' },
    ],
  },
};

export const TURRET_TYPES: readonly TurretType[] = ['gunner', 'mortar', 'breaker', 'control'];

const CONTROL_EFFECT = [
  { k: 'slow', dur: 2.6, p: 0.4 }, { k: 'slow', dur: 2.8, p: 0.45 }, { k: 'slow', dur: 3, p: 0.5 },
  { k: 'root', dur: 1.1, p: 1 }, { k: 'stun', dur: 0.7, p: 1 }, { k: 'stun', dur: 0.95, p: 1 },
] as const;

export const TURRETS: Record<TurretType, TurretDef[]> = Object.fromEntries(
  TURRET_TYPES.map((type) => {
    const t = T[type];
    return [type, t.rows.map((r, i): TurretDef => {
      const a = AGES[i]!;
      return {
        type,
        age: i as AgeId,
        name: r.name,
        desc: t.desc,
        cost: Math.round((t.cost * a.costMul) / 5) * 5,
        weapon: {
          ...t.weapon, fx: r.fx, type: r.type,
          dmg: Math.round(t.dmg * a.dmgMul * 10) / 10,
          pen: Math.round(t.pen * a.armor * 10) / 10,
        },
        ...(type === 'control' ? { effect: { ...CONTROL_EFFECT[i]! } } : {}),
        prompt: r.prompt,
      };
    })];
  }),
) as Record<TurretType, TurretDef[]>;
