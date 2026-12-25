import type { Difficulty, MapDef, MutatorDef, Personality, LText } from '../types';

export const MAPS: readonly MapDef[] = [
  { id: 'canyon', name: { fr: 'Canyon rouillé', en: 'Rusty Canyon' } },
  { id: 'jungle', name: { fr: 'Jungle fossile', en: 'Fossil Jungle' } },
  { id: 'scrapyard', name: { fr: 'Casse galactique', en: 'Galactic Scrapyard' } },
  { id: 'tundra', name: { fr: 'Toundra qui pique', en: 'Prickly Tundra' } },
  { id: 'necropolis', name: { fr: 'Nécropole à louer', en: 'Necropolis For Rent' } },
];

export const MUTATORS: readonly MutatorDef[] = [
  { id: 'meleeOnly', name: { fr: 'À mains nues', en: 'Bare Hands' }, desc: { fr: 'Tout le monde se bat au corps à corps.', en: 'Everybody fights in melee.' }, icon: 'fist' },
  { id: 'goldRush', name: { fr: 'Ruée vers l\'or', en: 'Gold Rush' }, desc: { fr: 'Tous les revenus sont doublés.', en: 'All income is doubled.' }, icon: 'coins' },
  { id: 'giants', name: { fr: 'Taille XXL', en: 'Size XXL' }, desc: { fr: 'Des troupes énormes : plus solides, plus lentes et plus chères.', en: 'Huge troops: tougher, slower and pricier.' }, icon: 'dino' },
  { id: 'critFest', name: { fr: 'Fête du critique', en: 'Crit Fest' }, desc: { fr: 'Un coup sur deux est critique.', en: 'Every other hit is a crit.' }, icon: 'crit' },
  { id: 'glassCannons', name: { fr: 'Canons de verre', en: 'Glass Cannons' }, desc: { fr: 'Dégâts doublés, points de vie divisés par deux.', en: 'Double damage, half health.' }, icon: 'glass' },
  { id: 'noTurrets', name: { fr: 'Sans filet', en: 'No Safety Net' }, desc: { fr: 'Ni tourelles, ni murs, ni pièges.', en: 'No turrets, walls or traps.' }, icon: 'socket' },
  { id: 'volatile', name: { fr: 'Instables', en: 'Volatile' }, desc: { fr: 'Tout le monde explose en mourant.', en: 'Everybody explodes on death.' }, icon: 'blast' },
  { id: 'storm', name: { fr: 'Ciel capricieux', en: 'Moody Sky' }, desc: { fr: 'Des frappes tombent au hasard sur le champ de bataille.', en: 'Random strikes hit the battlefield.' }, icon: 'strike' },
  { id: 'ageLock', name: { fr: 'Bloqués dans le temps', en: 'Stuck In Time' }, desc: { fr: 'Impossible de dépasser l\'âge choisi.', en: 'Nobody can go past the chosen age.' }, icon: 'clock' },
  { id: 'turbo', name: { fr: 'Turbo', en: 'Turbo' }, desc: { fr: 'Les troupes courent 50 % plus vite.', en: 'Troops run 50% faster.' }, icon: 'bolt' },
];

export const DIFFICULTIES: Record<Difficulty, { name: LText; desc: LText }> = {
  easy: { name: { fr: 'Facile', en: 'Easy' }, desc: { fr: 'Rêvasse beaucoup et oublie la moitié de son or.', en: 'Daydreams a lot and forgets half its gold.' } },
  normal: { name: { fr: 'Normal', en: 'Normal' }, desc: { fr: 'Joue correctement, mais laisse traîner de l\'or.', en: 'Plays decently, but leaves gold lying around.' } },
  hard: { name: { fr: 'Difficile', en: 'Hard' }, desc: { fr: 'S\'adapte à ton armée et gaspille peu.', en: 'Counters your army and wastes little.' } },
  brutal: { name: { fr: 'Brutal', en: 'Brutal' }, desc: { fr: 'Joue à peine mieux que Difficile, mais touche 25 % d\'or en plus.', en: 'Plays barely better than Hard, but gets 25% more gold.' } },
};

export const PERSONALITIES: Record<Personality, { name: LText }> = {
  rusher: { name: { fr: 'Fonceur', en: 'Rusher' } },
  turtle: { name: { fr: 'Tortue', en: 'Turtle' } },
  economist: { name: { fr: 'Radin', en: 'Miser' } },
  balanced: { name: { fr: 'Malin', en: 'Schemer' } },
};
