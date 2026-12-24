import type { LText, RaceId, TechBranch, TechDef, TechFlag, TechMod, UnitRole } from '../types';

/**
 * Arbre de technologie : 3 branches communes + 1 branche par race, 6 paliers chacune.
 * Le palier t demande l'âge t-1 et une technologie du palier précédent. Aux paliers 2, 4 et 6,
 * choisir A interdit B.
 */
const COST = [110, 230, 500, 1000, 2000, 3900];
const TIME = [22, 28, 34, 40, 48, 56];

const mul = (stat: TechMod['stat'], value: number, roles?: UnitRole[]): TechMod => ({ stat, op: 'mul', value, ...(roles ? { roles } : {}) });
const add = (stat: TechMod['stat'], value: number, roles?: UnitRole[]): TechMod => ({ stat, op: 'add', value, ...(roles ? { roles } : {}) });

function tech(
  branch: TechBranch, tier: TechDef['tier'], choice: 'A' | 'B' | null, name: LText, desc: LText, icon: string,
  mods: TechMod[], flags: TechFlag[] = [], race?: RaceId,
): TechDef {
  return {
    id: `${race ?? branch}_${tier}${choice ?? ''}`,
    branch, tier, name, desc, icon, mods,
    cost: COST[tier - 1]!, time: TIME[tier - 1]!,
    ...(choice ? { choice } : {}),
    ...(flags.length ? { flags } : {}),
    ...(race ? { race } : {}),
  };
}
const L = (fr: string, en: string): LText => ({ fr, en });

const RANGED: UnitRole[] = ['ranged', 'special'];
const MELEE: UnitRole[] = ['melee', 'heavy', 'fast', 'champion'];

const WAR: TechDef[] = [
  tech('war', 1, null, L('Affûtage maison', 'Home Sharpening'), L('+10 % de dégâts pour toutes les troupes.', '+10% damage for all troops.'), 'blade', [mul('dmg', 1.1)]),
  tech('war', 2, 'A', L('École de la baffe', 'School of Slaps'), L('Mêlée : +13 % de dégâts et +6 % de parade.', 'Melee: +13% damage and +6% parry.'), 'fist', [mul('dmg', 1.13, MELEE), add('parry', 0.06, MELEE)]),
  tech('war', 2, 'B', L('Œil de lynx', 'Eagle Eye'), L('Tireurs et spéciaux : +15 % de portée et +35 % de dégâts.', 'Shooters and specials: +15% range and +35% damage.'), 'eye', [mul('range', 1.15, RANGED), mul('dmg', 1.35, RANGED)]),
  tech('war', 3, null, L('Plaques rivetées', 'Riveted Plates'), L('+15 % de blindage et +10 % de PV.', '+15% armor and +10% HP.'), 'armor', [mul('armor', 1.15), mul('hp', 1.1)]),
  tech('war', 4, 'A', L('Munitions perforantes', 'Piercing Rounds'), L('Pénétration doublée : bien moins de ricochets.', 'Double penetration: far fewer ricochets.'), 'pierce', [mul('pen', 2), mul('turretPen', 2)]),
  tech('war', 4, 'B', L('Acier vicieux', 'Vicious Steel'), L('+7 % de critiques, et ils font 40 % plus mal.', '+7% crits, and they hurt 40% more.'), 'crit', [add('crit', 0.07), add('critMult', 0.4)]),
  tech('war', 5, null, L('Camp d\'entraînement', 'Boot Camp'), L('Les troupes sortent au niveau 2 et apprennent 25 % plus vite.', 'Troops start at level 2 and learn 25% faster.'), 'star', [mul('unitXp', 1.25)], ['startLevel2']),
  tech('war', 6, 'A', L('Doctrine du marteau', 'Hammer Doctrine'), L('Lourds et géants : -18 % de coût, +15 % de PV.', 'Heavies and giants: -18% cost, +15% HP.'), 'hammer', [mul('cost', 0.82, ['heavy', 'giant']), mul('hp', 1.15, ['heavy', 'giant'])]),
  tech('war', 6, 'B', L('Guerre éclair', 'Blitzkrieg'), L('+18 % de cadence et +10 % de vitesse pour toutes les troupes.', '+18% attack speed and +10% speed for all troops.'), 'bolt', [mul('haste', 1.18), mul('speed', 1.1)]),
];

const DEFENSE: TechDef[] = [
  tech('defense', 1, null, L('Gros moellons', 'Chunky Bricks'), L('Base et murs : +18 % de PV.', 'Base and walls: +18% HP.'), 'brick', [mul('baseHp', 1.18), mul('wallHp', 1.18)]),
  tech('defense', 2, 'A', L('Gros calibre', 'Big Caliber'), L('Tourelles : +22 % de dégâts.', 'Turrets: +22% damage.'), 'turret', [mul('turretDmg', 1.22)]),
  tech('defense', 2, 'B', L('Longue-vue', 'Spyglass'), L('Tourelles : +22 % de portée.', 'Turrets: +22% range.'), 'scope', [mul('turretRange', 1.22)]),
  tech('defense', 3, null, L('Socle bonus', 'Bonus Socket'), L('Un emplacement de tourelle en plus.', 'One more turret socket.'), 'socket', [add('sockets', 1)]),
  tech('defense', 4, 'A', L('Fossé garni', 'Stocked Moat'), L('Pièges : +40 % de dégâts, réarmés 25 % plus vite.', 'Traps: +40% damage, rearmed 25% faster.'), 'trap', [mul('trapDmg', 1.4), mul('trapCd', 0.75)]),
  tech('defense', 4, 'B', L('Mur hérissé', 'Spiky Wall'), L('Murs : +40 % de PV, et ils renvoient 40 % des coups de mêlée.', 'Walls: +40% HP, and they reflect 40% of melee hits.'), 'spikes', [mul('wallHp', 1.4)], ['wallThorns']),
  tech('defense', 5, null, L('Réparations sauvages', 'Wild Repairs'), L('La base se répare toute seule quand on la laisse tranquille.', 'The base repairs itself when left alone.'), 'wrench', [add('baseRegen', 0.004)]),
  tech('defense', 6, 'A', L('Dôme de poche', 'Pocket Dome'), L('La base gagne un bouclier de 12 % de ses PV, qui se recharge.', 'The base gains a recharging shield worth 12% of its HP.'), 'dome', [], ['baseShield']),
  tech('defense', 6, 'B', L('Tourelles surchauffées', 'Overheated Turrets'), L('Tourelles : +45 % de cadence.', 'Turrets: +45% fire rate.'), 'heat', [mul('turretHaste', 1.45)]),
];

const ECONOMY: TechDef[] = [
  tech('economy', 1, null, L('Pioches neuves', 'New Pickaxes'), L('Mines : +25 % de revenus.', 'Mines: +25% income.'), 'pickaxe', [mul('goldMine', 1.25)]),
  tech('economy', 2, 'A', L('Taxe de guerre', 'War Tax'), L('Primes d\'élimination : +60 %.', 'Kill bounties: +60%.'), 'bounty', [mul('bounty', 1.6)]),
  tech('economy', 2, 'B', L('Rente de pépé', 'Grandpa\'s Pension'), L('Revenu régulier : +15 %.', 'Steady income: +15%.'), 'coins', [mul('goldPassive', 1.15)]),
  tech('economy', 3, null, L('Contremaître bavard', 'Chatty Foreman'), L('Production des troupes 25 % plus rapide, mines : +15 % de revenus.', 'Troops are trained 25% faster, mines: +15% income.'), 'clock', [mul('train', 0.75), mul('goldMine', 1.15)]),
  tech('economy', 4, 'A', L('Soldes sur la troupe', 'Troop Sales'), L('Toutes les troupes coûtent 8 % de moins.', 'All troops cost 8% less.'), 'sale', [mul('cost', 0.92)]),
  tech('economy', 4, 'B', L('Ingénierie inversée', 'Reverse Engineering'), L('Recherches : deux fois moins chères et deux fois plus rapides.', 'Research: half the cost, half the time.'), 'book', [mul('researchCost', 0.5), mul('researchTime', 0.5)]),
  tech('economy', 5, null, L('Vétérans bavards', 'Talkative Veterans'), L('+20 % d\'XP d\'évolution.', '+20% evolution XP.'), 'xp', [mul('xpGain', 1.2)]),
  tech('economy', 6, 'A', L('Trésor de guerre', 'War Chest'), L('+6 % de tous les revenus, et l\'or stocké rapporte des intérêts.', '+6% to all income, and banked gold earns interest.'), 'chest', [mul('goldPassive', 1.06), mul('goldMine', 1.06)], ['goldInterest']),
  tech('economy', 6, 'B', L('Production à la chaîne', 'Assembly Line'), L('12 % de chances qu\'une troupe sorte en double.', '12% chance for a troop to come out doubled.'), 'gears', [], ['extraUnit']),
];

const HUMANS: TechDef[] = [
  tech('race', 1, null, L('Formation serrée', 'Tight Formation'), L('Le bonus de formation est doublé.', 'The formation bonus is doubled.'), 'formation', [], ['tightFormation'], 'humans'),
  tech('race', 2, 'A', L('Infirmerie', 'Infirmary'), L('Les troupes récupèrent 1 % de PV par seconde.', 'Troops recover 1% HP per second.'), 'heart', [add('regen', 0.01)], [], 'humans'),
  tech('race', 2, 'B', L('Corps francs', 'Free Corps'), L('Troupes spéciales : -20 % de coût, compétences 20 % plus fréquentes.', 'Special troops: -20% cost, skills 20% more often.'), 'badge', [mul('cost', 0.8, ['special']), mul('skillCd', 0.8, ['special'])], [], 'humans'),
  tech('race', 3, null, L('Commerce florissant', 'Booming Trade'), L('+10 % de tous les revenus.', '+10% to all income.'), 'coins', [mul('goldPassive', 1.1), mul('goldMine', 1.1)], [], 'humans'),
  tech('race', 4, 'A', L('Baïonnette au canon', 'Fix Bayonets'), L('Tireurs : +30 % de PV, et au corps à corps ils frappent deux fois plus fort et parent.', 'Shooters: +30% HP, and in melee they hit twice as hard and parry.'), 'bayonet', [mul('hp', 1.3, ['ranged'])], ['bayonet'], 'humans'),
  tech('race', 4, 'B', L('Tir de barrage', 'Covering Fire'), L('Un tir sur cinq est doublé.', 'Every fifth shot is doubled.'), 'double', [], ['doubleShot'], 'humans'),
  tech('race', 5, null, L('Drapeau planté', 'Planted Flag'), L('L\'avant-poste rapporte deux fois plus.', 'The outpost pays twice as much.'), 'flag', [], ['outpostPlus'], 'humans'),
  tech('race', 6, 'A', L('Dernier carré', 'Last Stand'), L('Une chance sur deux de survivre à un coup mortel avec un quart de ses PV, une fois.', 'Even odds of surviving a killing blow with a quarter of its HP, once.'), 'skull', [], ['lastSquare'], 'humans'),
  tech('race', 6, 'B', L('Appui total', 'Full Support'), L('Les pouvoirs se rechargent 30 % plus vite.', 'Powers recharge 30% faster.'), 'radio', [mul('powerCd', 0.7)], [], 'humans'),
];

const REPTILES: TechDef[] = [
  tech('race', 1, null, L('Mue de printemps', 'Spring Molt'), L('Régénération : +0,8 % de PV par seconde.', 'Regeneration: +0.8% HP per second.'), 'heart', [add('regen', 0.008)], [], 'reptiles'),
  tech('race', 2, 'A', L('Venin corsé', 'Spicy Venom'), L('Toutes les attaques empoisonnent un peu.', 'Every attack poisons a little.'), 'poison', [], ['venomAll'], 'reptiles'),
  tech('race', 2, 'B', L('Écailles dures', 'Hard Scales'), L('+12 % de ricochets et +10 % de blindage.', '+12% ricochets and +10% armor.'), 'scales', [add('ricochet', 0.12), mul('armor', 1.1)], [], 'reptiles'),
  tech('race', 3, null, L('Sang froid', 'Cold Blood'), L('+9 % de coups critiques.', '+9% critical hits.'), 'crit', [add('crit', 0.09)], [], 'reptiles'),
  tech('race', 4, 'A', L('Frénésie alimentaire', 'Feeding Frenzy'), L('Chaque élimination rend 12 % des PV.', 'Every kill restores 12% HP.'), 'bite', [], ['killHeal'], 'reptiles'),
  tech('race', 4, 'B', L('Queue coupée', 'Dropped Tail'), L('20 % de chances de laisser sa queue plutôt que sa peau, une fois.', '20% chance to lose a tail instead of a life, once.'), 'tail', [], ['tailDrop'], 'reptiles'),
  tech('race', 5, null, L('Œufs en rab', 'Spare Eggs'), L('10 % de chances de sortir des jumeaux.', '10% chance to hatch twins.'), 'egg', [], ['twins'], 'reptiles'),
  tech('race', 6, 'A', L('Extinction ? Jamais', 'Extinction? Never'), L('Géants et champion : +40 % de PV et de dégâts, 20 % moins chers.', 'Giants and champion: +40% HP and damage, 20% cheaper.'), 'dino', [mul('hp', 1.4, ['giant', 'champion']), mul('dmg', 1.4, ['giant', 'champion']), mul('cost', 0.8, ['giant', 'champion'])], [], 'reptiles'),
  tech('race', 6, 'B', L('Salive acide', 'Acid Spit'), L('Toutes les attaques rongent le blindage.', 'Every attack eats away armor.'), 'acid', [], ['sunderAll'], 'reptiles'),
];

const MACHINES: TechDef[] = [
  tech('race', 1, null, L('Boulons renforcés', 'Reinforced Bolts'), L('+10 % de PV.', '+10% HP.'), 'bolt2', [mul('hp', 1.1)], [], 'machines'),
  tech('race', 2, 'A', L('Auto-réparation', 'Self-repair'), L('Les machines récupèrent 1,2 % de PV par seconde.', 'Machines recover 1.2% HP per second.'), 'wrench', [add('regen', 0.012)], [], 'machines'),
  tech('race', 2, 'B', L('Surcharge du noyau', 'Core Overload'), L('Explosions de mort : +25 % de rayon et de dégâts.', 'Death blasts: +25% radius and damage.'), 'blast', [], ['coreOverload'], 'machines'),
  tech('race', 3, null, L('Usinage de précision', 'Precision Machining'), L('+10 % de cadence d\'attaque.', '+10% attack speed.'), 'gears', [mul('haste', 1.1)], [], 'machines'),
  tech('race', 4, 'A', L('Blindage réactif', 'Reactive Armor'), L('Explosions, rayons, pouvoirs et compétences font 30 % de dégâts en moins.', 'Blasts, beams, powers and skills deal 30% less damage.'), 'armor', [], ['reactiveArmor'], 'machines'),
  tech('race', 4, 'B', L('Cage de Faraday', 'Faraday Cage'), L('Bouclier d\'énergie de 15 % des PV, qui se recharge au calme.', 'Energy shield worth 15% HP, recharging when calm.'), 'dome', [], ['faraday'], 'machines'),
  tech('race', 5, null, L('Recyclage', 'Recycling'), L('20 % du coût est rendu à la destruction.', '20% of the cost is refunded on destruction.'), 'recycle', [], ['recycle'], 'machines'),
  tech('race', 6, 'A', L('Production en série', 'Mass Production'), L('Production 30 % plus rapide, troupes 5 % moins chères, +4 de population.', '30% faster production, 5% cheaper troops, +4 population.'), 'factory', [mul('train', 0.7), mul('cost', 0.95), add('popCap', 4)], [], 'machines'),
  tech('race', 6, 'B', L('Arme absolue', 'Ultimate Weapon'), L('+15 % de dégâts et +25 % de pénétration.', '+15% damage and +25% penetration.'), 'laser', [mul('dmg', 1.15), mul('pen', 1.25)], [], 'machines'),
];

const UNDEAD: TechDef[] = [
  tech('race', 1, null, L('Os de rechange', 'Spare Bones'), L('+10 % de chances de se relever.', '+10% chance to rise again.'), 'bone', [add('reanimate', 0.1)], [], 'undead'),
  tech('race', 2, 'A', L('Soif de sang', 'Bloodthirst'), L('+10 % de vol de vie.', '+10% lifesteal.'), 'drop', [add('lifesteal', 0.1)], [], 'undead'),
  tech('race', 2, 'B', L('Haleine de tombe', 'Grave Breath'), L('Les ennemis proches perdent 8 % de dégâts et de vitesse.', 'Nearby enemies lose 8% damage and speed.'), 'breath', [], ['graveBreath'], 'undead'),
  tech('race', 3, null, L('Cimetière plein', 'Full Graveyard'), L('+6 de population.', '+6 population.'), 'grave', [add('popCap', 6)], [], 'undead'),
  tech('race', 4, 'A', L('Peste portative', 'Portable Plague'), L('Chaque élimination lâche un petit nuage de poison.', 'Every kill releases a small poison cloud.'), 'poison', [], ['plagueKill'], 'undead'),
  tech('race', 4, 'B', L('Armure d\'os', 'Bone Armor'), L('+20 % de blindage ; les relevés reviennent à 60 % de PV.', '+20% armor; the risen come back at 60% HP.'), 'armor', [mul('armor', 1.2)], ['boneArmor'], 'undead'),
  tech('race', 5, null, L('Fosse commune', 'Mass Grave'), L('Toutes les troupes coûtent 8 % de moins.', 'All troops cost 8% less.'), 'sale', [mul('cost', 0.92)], [], 'undead'),
  tech('race', 6, 'A', L('Légion éternelle', 'Eternal Legion'), L('Peuvent se relever deux fois, en gardant leur niveau.', 'Can rise twice, keeping their level.'), 'skull', [], ['eternalLegion'], 'undead'),
  tech('race', 6, 'B', L('Moisson', 'Harvest'), L('Chaque élimination recharge un peu les pouvoirs.', 'Every kill recharges powers a little.'), 'scythe', [], ['harvest'], 'undead'),
];

export const TECHS: readonly TechDef[] = [...WAR, ...DEFENSE, ...ECONOMY, ...HUMANS, ...REPTILES, ...MACHINES, ...UNDEAD];
export const TECH_BY_ID: Readonly<Record<string, TechDef>> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

/** Les 4 branches visibles par une race. */
export function techTree(race: RaceId): Record<TechBranch, TechDef[]> {
  return {
    war: WAR,
    defense: DEFENSE,
    economy: ECONOMY,
    race: TECHS.filter((t) => t.race === race),
  };
}
