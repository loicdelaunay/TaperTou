import type { MutatorId, Pace, RaceDef, RaceId } from '../types';

export const RACES: Record<RaceId, RaceDef> = {
  humans: {
    id: 'humans',
    name: { fr: 'Humains', en: 'Humans' },
    people: { fr: 'La Coalition', en: 'The Coalition' },
    motto: { fr: 'On a un plan. Enfin, on a un stylo.', en: 'We have a plan. Well, we have a pen.' },
    perks: [
      { fr: 'Meilleure économie : +12 % de revenus', en: 'Best economy: +12% income' },
      { fr: 'Recherche 15 % plus rapide', en: '15% faster research' },
      { fr: 'Formation : plus solides côte à côte', en: 'Formation: tougher side by side' },
    ],
    traits: [{ id: 'formation', armor: 0.075, max: 4 }],
    mods: [
      { stat: 'goldPassive', op: 'mul', value: 1.12 },
      { stat: 'goldMine', op: 'mul', value: 1.12 },
      { stat: 'researchTime', op: 'mul', value: 0.85 },
    ],
    tags: ['organic'],
  },
  reptiles: {
    id: 'reptiles',
    name: { fr: 'Reptiliens', en: 'Reptilians' },
    people: { fr: 'Les Écailleux', en: 'The Scalies' },
    motto: { fr: 'Sang froid. Bagarre chaude.', en: 'Cold blood. Hot brawl.' },
    perks: [
      { fr: 'Régénération permanente', en: 'Permanent regeneration' },
      { fr: 'Écailles : ricochets bien plus fréquents', en: 'Scales: far more ricochets' },
      { fr: 'Poison et montures dinosaures', en: 'Poison and dinosaur mounts' },
    ],
    traits: [
      { id: 'regen', rate: 0.007 },
      { id: 'shell', ricochet: 0.16, reduce: 0.05 },
    ],
    mods: [],
    tags: ['organic'],
  },
  machines: {
    id: 'machines',
    name: { fr: 'Machines', en: 'Machines' },
    people: { fr: 'Les Rouages', en: 'The Cogs' },
    motto: { fr: 'Pièces détachées : les vôtres.', en: 'Spare parts: yours.' },
    perks: [
      { fr: 'Blindage énorme, mais lents et chers', en: 'Huge armor, but slow and expensive' },
      { fr: 'Ni peur ni poison : au pire, elles rouillent', en: 'No fear, no poison: at worst, they rust' },
      { fr: 'Explosent en mourant', en: 'Explode on death' },
    ],
    traits: [{ id: 'deathblast', radius: 78, dmg: 0.095, type: 'explosive' }],
    mods: [],
    tags: ['mech'],
  },
  undead: {
    id: 'undead',
    name: { fr: 'Morts-vivants', en: 'Undead' },
    people: { fr: 'Les Refroidis', en: 'The Late Ones' },
    motto: { fr: 'Mourir ? Déjà fait, merci.', en: 'Die? Been there, thanks.' },
    perks: [
      { fr: 'Hordes bon marché et rapides à produire', en: 'Cheap, quickly raised hordes' },
      { fr: '25 % de chances de se relever', en: '25% chance to rise again' },
      { fr: 'Volent la vie de leurs victimes', en: 'Steal life from their victims' },
    ],
    traits: [
      { id: 'reanimate', chance: 0.25, hp: 0.34 },
      { id: 'lifesteal', ratio: 0.055 },
    ],
    mods: [],
    tags: ['undead'],
  },
};
export const RACE_IDS: readonly RaceId[] = ['humans', 'reptiles', 'machines', 'undead'];

/**
 * Correctifs d'escarmouche, sur les PV et les dégâts. Un rythme ou un défi change ce qui compte : une partie rapide pénalise les lents,
 * la Ruée vers l'or remplit la population et avantage les troupes chères, « Sans filet » avantage les hordes. Mesurés entre IA
 * (docs/BALANCE.md) : sans eux, une race y gagnerait de sept à neuf parties sur dix.
 */
export const RACE_FIT: Partial<Record<Pace | MutatorId, Record<RaceId, number>>> = {
  fast: { humans: 1.005, reptiles: 1.01, machines: 0.99, undead: 0.99 },
  epic: { humans: 0.995, reptiles: 1.01, machines: 0.985, undead: 1.01 },
  goldRush: { humans: 1.045, reptiles: 0.98, machines: 0.975, undead: 1.005 },
  noTurrets: { humans: 1.01, reptiles: 1.02, machines: 0.993, undead: 0.977 },
  meleeOnly: { humans: 1.06, reptiles: 1, machines: 0.96, undead: 0.98 },
  glassCannons: { humans: 0.96, reptiles: 1.01, machines: 1.025, undead: 1.005 },
};
