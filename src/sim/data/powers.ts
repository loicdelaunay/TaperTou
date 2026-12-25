import type { LText, PowerDef, RaceId } from '../types';

const STRIKE_NAMES: LText[] = [
  { fr: 'Pluie de météorites', en: 'Meteor Shower' },
  { fr: 'Volée enflammée', en: 'Flaming Volley' },
  { fr: 'Rochers du ciel', en: 'Rocks From Above' },
  { fr: 'Tapis de mortiers', en: 'Mortar Carpet' },
  { fr: 'Frappe aérienne', en: 'Air Strike' },
  { fr: 'Laser orbital', en: 'Orbital Laser' },
];

const strike = (race: RaceId): PowerDef => ({
  id: `${race}_strike`, race, slot: 0, kind: 'strike', names: STRIKE_NAMES,
  desc: { fr: 'Le ciel tombe sur la zone choisie. Change de forme à chaque âge.', en: 'The sky falls on the chosen area. Changes with every age.' },
  cd: 110, radius: 190, delay: 1.1, minAge: 0, icon: 'strike',
});

export const POWERS: Record<RaceId, [PowerDef, PowerDef, PowerDef]> = {
  humans: [
    strike('humans'),
    {
      id: 'humans_supply', race: 'humans', slot: 1, kind: 'supply',
      names: [{ fr: 'Ravitaillement', en: 'Resupply' }],
      desc: { fr: 'Largue une caisse : soigne 35 % des PV des alliés et renforce leur blindage.', en: 'Drops a crate: heals allies for 35% HP and hardens their armor.' },
      cd: 100, radius: 190, delay: 0.7, minAge: 1, icon: 'supply',
    },
    {
      id: 'humans_ambush', race: 'humans', slot: 2, kind: 'drop',
      names: [{ fr: 'Embuscade générale', en: 'Full Ambush' }],
      desc: { fr: 'Cinq volontaires désignés d\'office surgissent sur la zone pendant 30 s.', en: 'Five "volunteers" pop up in the area for 30 s.' },
      cd: 190, radius: 130, delay: 0.8, minAge: 2, icon: 'ambush',
    },
  ],
  reptiles: [
    strike('reptiles'),
    {
      id: 'reptiles_swamp', race: 'reptiles', slot: 1, kind: 'swamp',
      names: [{ fr: 'Marais toxique', en: 'Toxic Swamp' }],
      desc: { fr: 'Le sol devient un bain de poison : dégâts continus et ralentissement pendant 8 s. Les machines y rouillent.', en: 'The ground turns to poison soup: damage over time and slow for 8 s. Machines rust in it.' },
      cd: 104, radius: 200, delay: 0.7, minAge: 1, icon: 'swamp',
    },
    {
      id: 'reptiles_stampede', race: 'reptiles', slot: 2, kind: 'stampede',
      names: [{ fr: 'Ruée de dinosaures', en: 'Dino Stampede' }],
      desc: { fr: 'Un troupeau furieux traverse la zone et piétine tout ce qui n\'a pas d\'écailles.', en: 'A furious herd tramples everything without scales.' },
      cd: 190, radius: 430, delay: 0.9, minAge: 2, icon: 'stampede',
    },
  ],
  machines: [
    strike('machines'),
    {
      id: 'machines_emp', race: 'machines', slot: 1, kind: 'emp',
      names: [{ fr: 'Surtension', en: 'Power Surge' }],
      desc: { fr: 'Étourdit les ennemis de la zone, grille leurs boucliers et accélère tes machines.', en: 'Stuns enemies, fries their shields and overclocks your machines.' },
      cd: 100, radius: 190, delay: 0.7, minAge: 1, icon: 'emp',
    },
    {
      id: 'machines_colossus', race: 'machines', slot: 2, kind: 'colossus',
      names: [{ fr: 'Livraison Colosse', en: 'Colossus Delivery' }],
      desc: { fr: 'Une sentinelle blindée tombe du ciel, écrase la zone et tire pendant 24 s.', en: 'An armored sentinel drops from the sky, crushes the area and shoots for 24 s.' },
      cd: 190, radius: 120, delay: 1.1, minAge: 2, icon: 'colossus',
    },
  ],
  undead: [
    strike('undead'),
    {
      id: 'undead_raise', race: 'undead', slot: 1, kind: 'raise',
      names: [{ fr: 'Réveil des troupes', en: 'Wake-up Call' }],
      desc: { fr: 'Relève jusqu\'à 8 cadavres de la zone, des deux camps, pendant 25 s.', en: 'Raises up to 8 corpses in the area, from both sides, for 25 s.' },
      cd: 100, radius: 230, delay: 0.7, minAge: 1, icon: 'raise',
    },
    {
      id: 'undead_reap', race: 'undead', slot: 2, kind: 'reap',
      names: [{ fr: 'La Faucheuse passe', en: 'The Reaper Drops By' }],
      desc: { fr: 'Fauche tout ennemi de la zone sous 35 % de PV, blesse les autres et soigne tes troupes.', en: 'Reaps every enemy below 35% HP, wounds the rest and heals your troops.' },
      cd: 190, radius: 200, delay: 1.0, minAge: 2, icon: 'reap',
    },
  ],
};
