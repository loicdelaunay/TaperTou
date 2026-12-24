import type { LText, UnitDef } from '../../types';
import { unit } from '../templates';

const L = (fr: string, en: string): LText => ({ fr, en });

/**
 * Les Écailleux : ça mord, ça bondit, ça empoisonne. Les tortues font ricocher, les caméléons surgissent
 * dans le dos, et les dinosaures servent de monture ou de bulldozer.
 */
export const REPTILES: UnitDef[] = [
  /* ───────────── Préhistoire ───────────── */
  unit({
    race: 'reptiles', age: 0, role: 'melee',
    name: L('Croc-Mitaine', 'Boogeygator'),
    flavor: L('Se cache sous ton lit. On n\'a pas encore inventé le lit.', 'Check under your bed. Step one: invent the bed.'),
    tune: { hp: 0.84, dmg: 0.87 },
    weapon: { fx: 'claw', dmg: 0.95, cooldown: 0.95, windup: 0.28 },
    skills: [{ id: 'dread', name: L('Bouh !', 'Boo!'), radius: 85, weak: 0.12 }],
    technique: { id: 'bash', name: L('Mitaine dans la figure', 'Mitten to the Face'), cd: 9, dmg: 1.5, stun: 0.9 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Young upright crocodile man with a short toothy snout, glowing yellow eyes and a sneaky hunched tiptoe posture, rough green scales, ragged cloak of leaves, thick woolly team-colored mittens with claws poking through the wool, both hands raised high like a bogeyman about to pounce, long tail curled behind him.',
    },
  }),
  unit({
    race: 'reptiles', age: 0, role: 'ranged',
    name: L('Os-Secours', 'Bone Appétit'),
    flavor: L('Il crie son nom en lançant. Personne ne vient l\'aider.', 'Serves ribs all day. Delivery is airborne.'),
    tune: { hp: 1.11, dmg: 1.22 },
    weapon: { type: 'blunt', fx: 'bone', dmg: 1, range: 290, cooldown: 1.5, projSpeed: 520, knock: 20 },
    melee: { type: 'pierce', fx: 'bite' },
    skills: [{ id: 'net', name: L('Croche-patte', 'Trip Hazard'), cd: 9, range: 280, dur: 1.4 }],
    technique: { id: 'volley', name: L('Côtelettes à volonté', 'All-You-Can-Eat Ribs'), cd: 12, count: 3, dmg: 0.7 },
    look: {
      rig: 'biped', scale: 0.93,
      prompt: 'Skinny brown lizard man with bulging panicked eyes and a wide open screaming mouth, rib-cage bones worn as a chest piece, team-colored loincloth and headband, basket of assorted bones on his back, right arm winding up to throw a large curved femur like a boomerang, left hand waving frantically for help.',
    },
  }),
  unit({
    race: 'reptiles', age: 0, role: 'heavy',
    name: L('Carapasse-Pas', 'Shell No'),
    flavor: L('On ne passe pas. C\'est écrit dessus, en tout petit.', '"May I come through?" See name.'),
    weapon: { fx: 'club', dmg: 1, cooldown: 1.75, windup: 0.55 },
    tune: { hp: 0.97, dmg: 0.88, armor: 1.2, speed: 0.9 },
    skills: [{ id: 'shell', name: L('Livré avec le toit', 'Comes With a Roof'), ricochet: 0.14, reduce: 0.2 }],
    technique: { id: 'taunt', name: L('Route barrée', 'Road Closed'), cd: 11, radius: 150, dur: 3, armor: 1.5 },
    look: {
      rig: 'brute', scale: 1.28,
      prompt: 'Massive upright tortoise warrior with an enormous cracked rocky shell covered in moss, wrinkled stubborn face, thick stumpy legs planted wide, crude barrier symbol painted on the belly plate in team-colored paint with a matching neck scarf, huge stone-headed club in the right hand, left palm held out to stop everyone.',
    },
  }),
  unit({
    race: 'reptiles', age: 0, role: 'fast',
    name: L('T\'as Raptort', 'Raptorney at Claw'),
    flavor: L('Il gagne tous les débats. Par morsure.', 'Has never lost an argument. Has bitten several.'),
    weapon: { fx: 'claw', dmg: 0.96, cooldown: 0.85, windup: 0.22 },
    tune: { hp: 0.75, dmg: 0.72, speed: 1.08, radius: 0.9 },
    skills: [{ id: 'leap', name: L('Objection !', 'Objection!'), cd: 7, min: 70, max: 245, dmg: 1.4, radius: 46 }],
    technique: { id: 'bleed', name: L('Frais de dossier', 'Legal Fees'), dps: 0.14, dur: 4 },
    look: {
      rig: 'beast', scale: 1.22,
      prompt: 'Lean feathered raptor in mid-sprint on two legs, smug intelligent face with small bone-rimmed spectacles, curly white fur wig like a courtroom judge, team-colored neck bib, orange and brown striped scales, long sickle claws spread forward, stiff tail straight behind for balance, jaw open as if pleading a case.',
    },
  }),
  unit({
    race: 'reptiles', age: 0, role: 'special',
    name: L('Serpent à sornettes', 'Prattlesnake'),
    flavor: L('Ses histoires sont du poison. Ses crocs aussi.', 'Tells endless tall tales. Bites whoever yawns.'),
    tune: { hp: 0.92, dmg: 0.96 },
    weapon: { type: 'pierce', fx: 'poison', dmg: 1, range: 265, windup: 0.42, projSpeed: 500 },
    melee: { type: 'pierce', fx: 'bite' },
    skills: [{
      id: 'grenade', name: L('Histoire à dormir debout', 'Bedtime Story'),
      cd: 10, range: 265, dmg: 0.3, radius: 92, type: 'energy', fx: 'soul', effect: 'stun', dur: 1.3,
    }],
    technique: { id: 'cloud', name: L('Langue de vipère', 'Venomous Gossip'), cd: 12, range: 265, radius: 80, dps: 0.6, dur: 5, effect: 'poison' },
    look: {
      rig: 'serpent', scale: 1,
      prompt: 'Plump rattlesnake storyteller coiled on itself with the upper body raised high, half-closed malicious eyes and flicking forked tongue, team-colored fringed shawl around the neck, bead necklaces, tail rattle decorated with feathers and tiny bones shaking in the air, purple poisonous smoke rising from a small clay pot held in its coils.',
    },
  }),
  unit({
    race: 'reptiles', age: 0, role: 'giant',
    name: L('Tricéra-Trop', 'Triceratopple'),
    flavor: L('Trois cornes. Deux auraient largement suffi.', 'Three horns: one hello, one goodbye, one spare.'),
    armorType: 'leather',
    weapon: { fx: 'stomp', windup: 0.7 },
    tune: { hp: 0.88, dmg: 0.83 },
    skills: [
      { id: 'charge', name: L('Corne de brume', 'Blow the Horn'), cd: 10, min: 90, max: 260, speed: 340, dmg: 1.6, stun: 0.9, knock: 260 },
      { id: 'shell', name: L('Collerette pare-tout', 'Frill Seeker'), ricochet: 0.1, reduce: 0.2 },
    ],
    technique: { id: 'stomp', name: L('Pas de danse', 'Tap Dance'), cd: 11, radius: 150, dmg: 0.7, stun: 0.8, knock: 240 },
    look: {
      rig: 'beast', scale: 2.5,
      prompt: 'Enormous grumpy triceratops pawing the ground, thick grey-green hide with rough scales, three gigantic horns in different sizes with one absurdly oversized, wide bony frill painted with team-colored circles, team-colored cloth tied around the middle horn, chipped beak snorting steam, heavy round feet and short whipping tail.',
    },
  }),

  /* ───────────── Antiquité ───────────── */
  unit({
    race: 'reptiles', age: 1, role: 'melee',
    name: L('Lézard martial', 'Tail-Kwon-Do Master'),
    flavor: L('Ceinture noire. Tout le reste est vert.', 'Two kicks, then the tail. Nobody expects the tail.'),
    weapon: { type: 'blunt', fx: 'whip', dmg: 0.92, range: 30, cooldown: 0.85, windup: 0.24, knock: 20 },
    tune: { hp: 0.88, dmg: 0.87 },
    dodge: 0.1,
    skills: [{ id: 'cleave', name: L('Coup de fouet retourné', 'Roundhouse Tail'), cd: 10, dmg: 0.8, radius: 60 }],
    technique: { id: 'leap', name: L('Coup de pied sauté', 'Flying Kick'), cd: 11, min: 60, max: 210, dmg: 1, radius: 34, stun: 0.4 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Agile green lizard fighter balanced on one leg in a high kick pose, white sleeveless training robe with a black belt, team-colored headband with very long flowing ends, wrapped hands and feet, bronze anklets, long muscular tail whipping around like a weapon, narrowed eyes full of concentration.',
    },
  }),
  unit({
    race: 'reptiles', age: 1, role: 'ranged',
    name: L('Cobra cassé', 'Spitting Image'),
    flavor: L('Pas de bras, pas de javelot. Alors il crache.', 'No arms, no javelin, no manners.'),
    tune: { hp: 1.17, dmg: 1.25 },
    weapon: { fx: 'poison', dmg: 1, range: 320, cooldown: 1.5, projSpeed: 560, knock: 8 },
    melee: { type: 'pierce', fx: 'bite' },
    skills: [{ id: 'venom', name: L('Postillons toxiques', 'Toxic Spittle'), dps: 0.25, dur: 4 }],
    technique: {
      id: 'grenade', name: L('Crachat corrosif', 'Corrosive Spit'),
      cd: 12, range: 320, dmg: 0.6, radius: 52, type: 'energy', fx: 'acid', effect: 'sunder', dur: 5, p: 0.5,
    },
    look: {
      rig: 'serpent', scale: 0.98,
      prompt: 'Upright king cobra with no arms at all and a wide spread hood, offended expression, golden brown scales, bronze temple collar with a long team-colored cloth hanging from it, unused bronze javelin uselessly strapped to its back, cheeks puffed up and a jet of green venom spurting from its long fangs.',
    },
  }),
  unit({
    race: 'reptiles', age: 1, role: 'heavy',
    name: L('Croc-Mort', 'Underbiter'),
    flavor: L('Il prend tes mesures avant. Question de politesse.', 'Nine feet tall. He\'ll put you six feet under.'),
    weapon: { dmg: 1.06, cooldown: 1.7, windup: 0.55, splash: 36 },
    tune: { hp: 0.91, dmg: 0.89 },
    skills: [{ id: 'execute', name: L('Mise en bière', 'Final Measurements'), cd: 9, threshold: 0.28 }],
    technique: { id: 'dread', name: L('Tête d\'enterrement', 'Funeral Face'), radius: 135, weak: 0.12 },
    look: {
      rig: 'brute', scale: 1.32,
      prompt: 'Huge solemn crocodile temple guard walking on two legs, long grey-green snout, striped team-colored cloth headdress, black ceremonial collar, bronze plates on the shoulders and belly, carrying a heavy painted stone sarcophagus lid with both hands like a giant hammer, measuring rope hanging from the belt, mournful polite expression.',
    },
  }),
  unit({
    race: 'reptiles', age: 1, role: 'fast',
    name: L('Basilic frais', 'Basil Risk'),
    flavor: L('Court sur l\'eau. Se marie très bien avec la tomate.', 'Runs on water. High risk, great with mozzarella.'),
    weapon: { fx: 'claw', dmg: 1.04, cooldown: 0.9, windup: 0.24 },
    tune: { hp: 1.01, dmg: 0.95, speed: 1.18 },
    dodge: 0.12,
    tags: ['mounted'],
    skills: [{ id: 'net', name: L('Regard qui fige', 'Staring Contest'), cd: 8, range: 240, dur: 2 }],
    technique: { id: 'venom', name: L('Pesto', 'Pesto'), dps: 0.16, dur: 4 },
    look: {
      rig: 'rider', scale: 1.35,
      prompt: 'Bright green basilisk lizard running upright at full speed on long hind legs and splashing drops of water, tall crest shaped like fresh basil leaves on its head and back, huge hypnotic staring eyes, ridden by a tiny gecko messenger in a bronze helmet, team-colored saddle cloth and pennant, claws spread forward.',
    },
  }),
  unit({
    race: 'reptiles', age: 1, role: 'special',
    name: L('Charmeur d\'humains', 'Human Charmer'),
    flavor: L('Il joue de la flûte, et c\'est toi qui sors du panier.', 'He plays the flute. You come out of the basket.'),
    tune: { hp: 0.86, dmg: 0.89 },
    weapon: { dmg: 1, range: 280, windup: 0.42, projSpeed: 460 },
    skills: [{
      id: 'grenade', name: L('Air entêtant', 'Catchy Tune'),
      cd: 9, range: 280, dmg: 0.6, radius: 105, type: 'energy', fx: 'soul', effect: 'weak', dur: 5, p: 0.4,
    }],
    technique: { id: 'warcry', name: L('Rappel !', 'Encore!'), cd: 13, radius: 180, dmg: 0.18, haste: 0.15, dur: 5 },
    look: {
      rig: 'serpent', scale: 1.05,
      prompt: 'Elegant tall snake musician swaying upright, violet and cream scales, embroidered team-colored vest and long sash, half-closed eyes, playing a long wooden flute held by the tip of its tail, open wicker basket at its side with a tiny hypnotized human soldier peeking out, glowing musical notes floating around.',
    },
  }),
  unit({
    race: 'reptiles', age: 1, role: 'giant',
    name: L('Boa constructeur', 'Boa Deconstructor'),
    flavor: L('Devis gratuit. Commence toujours par la démolition.', 'Hugs buildings until they give up.'),
    armorType: 'mail',
    weapon: { fx: 'stomp', dmg: 1, range: 70, cooldown: 2.3, splash: 70, structMul: 2.1 },
    tune: { hp: 1.35, dmg: 1.31, speed: 0.95 },
    tags: ['siege'],
    skills: [
      { id: 'net', name: L('Câlin de chantier', 'Group Hug'), cd: 9, range: 170, dur: 2.4 },
      { id: 'execute', name: L('Avale tout rond', 'Swallows Whole'), cd: 10, threshold: 0.3 },
    ],
    technique: { id: 'stomp', name: L('Permis de démolir', 'Demolition Permit'), cd: 11, radius: 160, dmg: 0.7, stun: 0.8, knock: 240 },
    look: {
      rig: 'serpent', scale: 2.6,
      prompt: 'Gigantic muscular boa constrictor with yellow and black hazard-like scale bands, small bronze builder\'s helmet on its heavy flat head raised and ready to slam down, massive coils squeezing a cracked stone column, wooden mallet and measuring string hanging from a wide team-colored cloth belt around its body, smug foreman\'s smile.',
    },
  }),

  /* ───────────── Moyen Âge ───────────── */
  unit({
    race: 'reptiles', age: 2, role: 'melee',
    name: L('Lézard ménager', 'Panhandler'),
    flavor: L('Batterie de cuisine complète : casque, plastron, baffe.', 'Doesn\'t want your change. Wants to change your face.'),
    armorType: 'mail',
    weapon: { type: 'blunt', fx: 'hammer', dmg: 1.05, cooldown: 1.1, windup: 0.32, knock: 55 },
    tune: { hp: 1.05, dmg: 0.99 },
    skills: [{ id: 'parry', name: L('Revêtement antiadhésif', 'Non-Stick Coating'), chance: 0.16, counter: 0.8 }],
    technique: { id: 'bash', name: L('Coup de gong', 'Dinner Gong'), cd: 9, dmg: 1.5, stun: 1 },
    look: {
      rig: 'biped', scale: 1.02,
      prompt: 'Stout lizard squire wearing cookware as armor, upside-down cooking pot helmet with its handle sticking out, pot lids strapped on the shoulders over chainmail, team-colored kitchen apron, heavy cast-iron frying pan raised in the right hand, large round lid used as a shield on the left arm, determined angry glare.',
    },
  }),
  unit({
    race: 'reptiles', age: 2, role: 'ranged',
    name: L('Arbalézard', 'Cross-Eyed Crossbow'),
    flavor: L('Un œil sur toi, l\'autre sur ton voisin. Un carreau chacun.', 'He\'s aiming at you. Or behind you. Duck anyway.'),
    armorType: 'leather',
    tune: { hp: 1.21, dmg: 1.27 },
    weapon: { fx: 'bolt', dmg: 0.96, pen: 1.3, range: 355, cooldown: 1.7, windup: 0.45, projSpeed: 800 },
    melee: { type: 'pierce', fx: 'bite' },
    skills: [{ id: 'volley', name: L('Un œil chacun', 'One Eye Each'), cd: 8, count: 3, dmg: 0.7 }],
    technique: { id: 'aimed', name: L('Les deux yeux dessus', 'Both Eyes on You'), cd: 14, dmg: 1.1, pen: 0.8 },
    look: {
      rig: 'biped', scale: 0.98,
      prompt: 'Lanky green lizard crossbowman with two large conical eyes pointing in completely different directions, leather hood and jerkin with a team-colored shoulder cape, heavy double crossbow held with both hands, quiver of thick bolts on the hip, tongue sticking out sideways, curled tail, slightly confused but confident stance.',
    },
  }),
  unit({
    race: 'reptiles', age: 2, role: 'heavy',
    name: L('Ankylosé', 'Ankle-osaurus'),
    flavor: L('Raide comme une porte. Frappe comme le château derrière.', 'Goes for the ankles, then for whatever they were holding up.'),
    weapon: { dmg: 1, cooldown: 1.7, windup: 0.54, splash: 38 },
    tune: { hp: 1.01, dmg: 1.05, armor: 1.1, speed: 0.88 },
    skills: [
      { id: 'thorns', name: L('Qui s\'y frotte…', 'Do Not Hug'), ratio: 0.15 },
      { id: 'cleave', name: L('Fauche-chevilles', 'Ankle Breaker'), cd: 10, dmg: 1.1, radius: 82 },
    ],
    technique: { id: 'laststand', name: L('Trop raide pour tomber', 'Too Stiff to Fall'), hp: 0.18 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Broad ankylosaur knight standing stiffly upright like a door, back and shoulders covered in thick spiked bone plates and riveted steel, tiny grumpy horned head, short thick arms held rigid, huge club tail swinging low with an iron mace head bolted on it, team-colored tabard hanging from the chest, spiked knee guards.',
    },
  }),
  unit({
    race: 'reptiles', age: 2, role: 'fast',
    name: L('Wyverne à pied', 'Grounded Wyvern'),
    flavor: L('Permis de vol suspendu. Du coup, elle court.', 'Grounded until it says sorry. It won\'t.'),
    weapon: { fx: 'bite', dmg: 1.02, cooldown: 1, windup: 0.28 },
    tune: { hp: 1.31, dmg: 1.12 },
    tags: ['mounted'],
    skills: [{ id: 'flame', name: L('Renvoi enflammé', 'Flaming Burp'), cd: 11, range: 105, dmg: 0.4, dur: 3 }],
    technique: { id: 'leap', name: L('Atterrissage d\'urgence', 'Emergency Landing'), cd: 12, min: 80, max: 250, dmg: 1.5, radius: 56, stun: 0.4 },
    look: {
      rig: 'rider', scale: 1.48,
      prompt: 'Long-legged copper-red wyvern sprinting on the ground with its wings folded and bandaged in rope and wooden splints, embarrassed angry face, toothy jaw wide open and glowing with fire inside, spiked tail, team-colored caparison on the flanks, ridden by a small annoyed lizard knight in mail pulling the reins with both hands.',
    },
  }),
  unit({
    race: 'reptiles', age: 2, role: 'special',
    name: L('Apothicobra', 'Apothecobra'),
    flavor: L('Un flacon guérit, l\'autre non. Les étiquettes sont tombées.', 'Take two of these. Don\'t bother calling in the morning.'),
    tune: { hp: 1.15, dmg: 1.16 },
    weapon: { fx: 'acid', dmg: 0.95, range: 280, cooldown: 1.65, windup: 0.42, projSpeed: 500 },
    melee: { type: 'pierce', fx: 'bite' },
    tags: ['support'],
    skills: [
      { id: 'heal', name: L('Le bon flacon', 'The Right Vial'), cd: 8, range: 220, amount: 0.08, count: 3 },
      {
        id: 'grenade', name: L('Le mauvais flacon', 'The Wrong Vial'),
        cd: 11, range: 280, dmg: 0.35, radius: 72, type: 'energy', fx: 'acid', effect: 'poison', dur: 5, p: 0.32,
      },
    ],
    technique: { id: 'cloud', name: L('Erreur de dosage', 'Dosage Error'), cd: 13, range: 280, radius: 95, dps: 0.6, dur: 5, effect: 'poison' },
    look: {
      rig: 'serpent', scale: 1.05,
      prompt: 'Hooded cobra apothecary with small round spectacles on its snout, long dark robe draped over the coils with a team-colored stole, belt loaded with bubbling glass vials whose labels are missing, curl of its tail balancing one glowing green flask and one glowing pink flask, tiny mortar strapped on the back, absent-minded smile.',
    },
  }),
  unit({
    race: 'reptiles', age: 2, role: 'giant',
    name: L('Iguanodonjon', 'Iguanodungeon'),
    flavor: L('Donjon à louer. Vue imprenable, loyer mordant.', 'Dungeon for rent. The landlord bites.'),
    weapon: { fx: 'stomp', dmg: 0.98, cooldown: 2.4, structMul: 2.1 },
    tune: { hp: 1.08, dmg: 1.05, speed: 0.88 },
    tags: ['siege'],
    skills: [
      { id: 'barrage', name: L('Locataires bruyants', 'Noisy Tenants'), cd: 12, range: 400, count: 9, dmg: 0.12, radius: 50, fx: 'arrow' },
      { id: 'stomp', name: L('Pont-levis', 'Drawbridge Drop'), cd: 11, radius: 160, dmg: 0.65, stun: 0.8, knock: 240 },
    ],
    technique: { id: 'summon', name: L('Portes ouvertes', 'Open House'), cd: 16, unit: 'reptiles_hatchling', count: 3, max: 4, life: 18 },
    look: {
      rig: 'beast', scale: 2.8,
      prompt: 'Gigantic iguanodon walking on four legs with a complete stone castle keep built on its back, crenellated tower with arrow slits and tiny lizard archers at the windows, wooden drawbridge hanging on the side, big team-colored banner and a blank wooden rental sign on the tower, thick brown scales, spiked thumbs, tired landlord expression.',
    },
  }),

  /* ───────────── Âge de la poudre ───────────── */
  unit({
    race: 'reptiles', age: 3, role: 'melee',
    name: L('Marin d\'eau douce', 'Freshwater Pirate'),
    flavor: L('N\'a jamais vu la mer. Il la menace quand même.', 'The terror of all seven ponds.'),
    weapon: { fx: 'sword', dmg: 1, cooldown: 0.95, windup: 0.27, knock: 18 },
    tune: { hp: 1.18, dmg: 1.03 },
    crit: 0.12,
    skills: [{ id: 'leap', name: L('À l\'abordage !', 'Boarding Party!'), cd: 11, min: 70, max: 235, dmg: 0.9, radius: 36 }],
    technique: { id: 'lifesteal', name: L('Part du butin', 'Cut of the Loot'), ratio: 0.3 },
    look: {
      rig: 'biped', scale: 0.98,
      prompt: 'Scrawny swamp pirate lizard with an eyepatch and a fierce bragging grin, team-colored bandana and wide waist sash, striped sleeveless shirt, patched knee-length trousers, wooden float belt around the hips, rusty curved cutlass in the right hand, hook made from a bent fork on the left, reeds and moss stuck on the shoulders.',
    },
  }),
  unit({
    race: 'reptiles', age: 3, role: 'ranged',
    name: L('Gavial au long cours', 'Sharpsnouter'),
    flavor: L('Son mousquet tient sur son nez. Il reste même de la place.', 'His nose arrives first. The bullet comes right after.'),
    armorType: 'leather',
    weapon: { fx: 'musket', dmg: 1.24, pen: 1.5, range: 415, cooldown: 2.5, windup: 0.55, projSpeed: 1000, knock: 32 },
    melee: { type: 'pierce', fx: 'bite', dmg: 1.2 },
    tune: { hp: 1.16, dmg: 1.29 },
    crit: 0.14,
    skills: [{ id: 'aimed', name: L('Nez pour ça', 'Nose for Trouble'), cd: 14, dmg: 1.2, pen: 0.8 }],
    technique: { id: 'venom', name: L('Balles marinées', 'Marinated Bullets'), dps: 0.12, dur: 4 },
    look: {
      rig: 'biped', scale: 1.08,
      prompt: 'Tall thin gharial sailor with an extremely long narrow snout used as a gun rest, very long flintlock musket laid along it and held with both hands, captain\'s bicorne hat with a team-colored cockade, salt-stained dark coat with a wide team-colored sash, brass spyglass on the belt, one eye squinting behind the sight.',
    },
  }),
  unit({
    race: 'reptiles', age: 3, role: 'heavy',
    name: L('L\'Ancre et la manière', 'Anchor Management'),
    flavor: L('Il y met les formes. Surtout celle d\'une ancre.', 'He\'s working on his temper. With an anchor.'),
    tune: { hp: 1.12, dmg: 1.13 },
    weapon: { dmg: 1.14, range: 38, cooldown: 1.85, windup: 0.58, splash: 38, knock: 85 },
    skills: [{ id: 'net', name: L('Jeter l\'ancre', 'Drop Anchor'), cd: 10, range: 210, dur: 1.6 }],
    technique: { id: 'cleave', name: L('Virement de bord', 'Hard to Port'), cd: 9, dmg: 1.4, radius: 95 },
    look: {
      rig: 'brute', scale: 1.36,
      prompt: 'Huge scarred caiman boatswain with a thick neck and tattooed arms, team-colored bandana and rolled sleeves, iron breastplate made of riveted ship plating with barnacles, swinging an enormous rusty ship anchor by its shaft with the right hand, heavy chain wrapped around the left arm and dragging behind, one little finger raised delicately.',
    },
  }),
  unit({
    race: 'reptiles', age: 3, role: 'fast',
    name: L('Passager clandestin', 'Stowaway Chameleon'),
    flavor: L('Personne ne l\'a vu monter à bord. Ni frapper.', 'Not on the passenger list. Not on deck. Behind you.'),
    weapon: { fx: 'sword', dmg: 0.9, range: 24, cooldown: 0.8, windup: 0.2, knock: 20 },
    tune: { hp: 1.01, dmg: 1.07, radius: 0.74 },
    crit: 0.22, dodge: 0.18,
    skills: [{ id: 'blink', name: L('Coucou, derrière', 'Peekaboo'), cd: 8, range: 255, dmg: 1.2 }],
    technique: { id: 'bleed', name: L('Coup en traître', 'Dirty Stab'), dps: 0.24, dur: 4 },
    look: {
      rig: 'biped', scale: 0.94,
      prompt: 'Small sneaky chameleon stowaway crouching on tiptoe, skin half blending into wooden plank texture, big round eyes looking in two directions, tightly curled tail, bright team-colored bandana and scarf that completely give him away, worn sailor vest, two short curved daggers in reverse grip, barrel lid tied on his back.',
    },
  }),
  unit({
    race: 'reptiles', age: 3, role: 'special',
    name: L('Tord-boyaux', 'Bog Brewer'),
    flavor: L('Son jus de marais décape les ponts et les moustaches.', 'Notes of peat, frog and imminent regret.'),
    tune: { hp: 1.06, dmg: 1.05 },
    weapon: { kind: 'lob', fx: 'flame', dmg: 0.88, range: 290, cooldown: 1.9, windup: 0.5, projSpeed: 420, splash: 36, knock: 20 },
    skills: [{ id: 'cloud', name: L('Cocktail de marais', 'Swamp Cocktail'), cd: 11, range: 290, radius: 82, dps: 0.45, dur: 5, effect: 'burn' }],
    technique: { id: 'warcry', name: L('Tournée générale', 'Next Round\'s on Me'), cd: 14, radius: 180, dmg: 0.2, haste: 0.12, dur: 5 },
    look: {
      rig: 'biped', scale: 1.06,
      prompt: 'Pot-bellied monitor lizard moonshiner with a singed straw hat, red nose and dazed smile, copper distillery still with twisting pipes strapped on the back and leaking green steam, leather apron with a large team-colored neckerchief, burning glass bottle with a rag held high in the right hand, crate of bottles on the left hip.',
    },
  }),
  unit({
    race: 'reptiles', age: 3, role: 'giant',
    name: L('Tortugalion', 'Heavy Shelling'),
    flavor: L('Vitesse de pointe : deux nœuds, bien serrés.', 'Top speed: two knots. Both are in the rigging.'),
    weapon: {
      kind: 'lob', type: 'explosive', fx: 'cannonball', dmg: 0.42, range: 500, minRange: 130, cooldown: 3.6, windup: 0.8, projSpeed: 470,
      burst: 3, burstDelay: 0.25, splash: 78, knock: 160,
    },
    melee: { type: 'pierce', fx: 'bite', dmg: 0.6 },
    tune: { hp: 0.95, dmg: 1.02, armor: 1.1, speed: 0.75 },
    tags: ['siege'],
    skills: [
      { id: 'shell', name: L('Coque renforcée', 'Reinforced Hull'), ricochet: 0.1, reduce: 0.14 },
      { id: 'barrage', name: L('Bordée de bienvenue', 'Welcome Broadside'), cd: 15, range: 500, count: 7, dmg: 0.45, radius: 66, fx: 'cannonball' },
    ],
    technique: { id: 'regen', name: L('Calfatage maison', 'Homemade Caulking'), rate: 0.005 },
    look: {
      rig: 'beast', scale: 2.7,
      prompt: 'Colossal sea turtle walking on land with a wooden galleon hull fused to its shell, row of bronze cannons sticking out of the gun ports, short mast with a large patched team-colored sail, rope rigging full of tight knots, small pirate lizards on deck, barnacles and seaweed, sleepy wrinkled face with a golden earring.',
    },
  }),

  /* ───────────── Âge moderne ───────────── */
  unit({
    race: 'reptiles', age: 4, role: 'melee',
    name: L('Caïman discret', 'Caiman Get It'),
    flavor: L('Camouflage, cagoule, et bottes qui couinent.', 'Nobody ever hears him coming, except everybody.'),
    weapon: { fx: 'sword', dmg: 1.04, cooldown: 0.95, windup: 0.27 },
    tune: { hp: 1.21, dmg: 1.11 },
    crit: 0.14,
    skills: [{ id: 'smoke', name: L('Vous n\'avez rien vu', 'You Saw Nothing'), cd: 15, radius: 130, dodge: 0.34, dur: 4.5 }],
    technique: { id: 'execute', name: L('Travail discret', 'Quiet Work'), cd: 9, threshold: 0.25 },
    look: {
      rig: 'biped', scale: 1.06,
      prompt: 'Bulky caiman commando trying to tiptoe, black balaclava stretched over a very visible toothy snout, green camouflage paint, heavy bulletproof vest, leafy branches taped to the helmet, team-colored armband and scarf, large jagged machete in the right hand, left finger pressed on the lips, oversized squeaky boots.',
    },
  }),
  unit({
    race: 'reptiles', age: 4, role: 'ranged',
    name: L('Lézard plastique', 'Demolizard'),
    flavor: L('Ses œuvres font toujours beaucoup de bruit.', 'His art always brings the house down.'),
    weapon: {
      kind: 'lob', type: 'explosive', fx: 'grenade', dmg: 0.98, range: 385, minRange: 60, cooldown: 2.2, windup: 0.5, projSpeed: 470, splash: 28, knock: 30,
    },
    tune: { hp: 1.03, dmg: 1.11, cost: 1.1 },
    skills: [{
      id: 'grenade', name: L('Installation éphémère', 'Pop-Up Exhibition'),
      cd: 16, range: 385, dmg: 0.5, radius: 54, type: 'explosive', fx: 'rocket', effect: 'stun', dur: 0.5,
    }],
    technique: { id: 'barrage', name: L('Vernissage', 'Opening Night'), cd: 17, range: 385, count: 5, dmg: 0.4, radius: 48, fx: 'grenade' },
    look: {
      rig: 'biped', scale: 0.98,
      prompt: 'Eccentric lizard demolition artist in a dramatic inspired pose, floppy team-colored beret and matching scarf, round sunglasses, camouflage jacket splattered with paint, grenade launcher shaped like a fat paint tube in both hands, belt of explosive bricks decorated with colorful brush strokes and blinking wires, paintbrush behind the ear, ringed tail.',
    },
  }),
  unit({
    race: 'reptiles', age: 4, role: 'heavy',
    name: L('Alligatling', 'Alligatling'),
    flavor: L('Six canons, quatre-vingts dents, zéro patience.', 'See you later? No. See you now, six hundred times a minute.'),
    weapon: {
      kind: 'projectile', type: 'pierce', fx: 'bullet', dmg: 0.155, pen: 1.6, range: 190, cooldown: 1.5, windup: 0.4, projSpeed: 1100, burst: 6, burstDelay: 0.08,
      splash: 0, knock: 12,
    },
    melee: { type: 'pierce', fx: 'bite', dmg: 1.2, knock: 120 },
    tune: { hp: 0.99, dmg: 0.98 },
    skills: [{ id: 'volley', name: L('Arrosage automatique', 'Sprinkler System'), cd: 11, count: 10, dmg: 0.9 }],
    technique: { id: 'overcharge', name: L('Canons rougis', 'Red-Hot Barrels'), cd: 14, haste: 0.5, dmg: 0.1, dur: 4.5, self: 0.05 },
    look: {
      rig: 'brute', scale: 1.36,
      prompt: 'Gigantic muscular alligator soldier with heavy steel plate armor on the chest and shoulders, enormous grin full of teeth, six-barreled rotary machine gun held at the hip with both hands, long ammunition belts feeding from a drum on the back, team-colored painted tooth marks on the armor and torn team-colored bandana, heavy boots, smoking barrels.',
    },
  }),
  unit({
    race: 'reptiles', age: 4, role: 'fast',
    name: L('Vélo-Ciraptor', 'Pedalociraptor'),
    flavor: L('Des mollets d\'acier et une sonnette. Crains la sonnette.', 'No engine, no brakes, no mercy at red lights.'),
    weapon: { fx: 'claw', dmg: 0.98, cooldown: 0.85, windup: 0.22 },
    tune: { hp: 1.07, dmg: 1.06, speed: 1.15 },
    dodge: 0.15,
    tags: ['mounted'],
    skills: [{ id: 'charge', name: L('Dérapage contrôlé', 'Power Slide'), cd: 7, min: 80, max: 255, speed: 560, dmg: 1.7, knock: 140 }],
    technique: { id: 'frenzy', name: L('Maillot du meilleur mordeur', 'Final Sprint'), haste: 0.5, dur: 5 },
    look: {
      rig: 'vehicle', scale: 1.3,
      prompt: 'Athletic feathered raptor pedaling furiously on a muddy military mountain bike, bulging calves, aerodynamic helmet with vents, team-colored cycling jersey with a number bib, big shiny bell on the handlebar, front claws reaching forward over the bars, tongue hanging out, tail stretched back for balance, determined racing eyes.',
    },
  }),
  unit({
    race: 'reptiles', age: 4, role: 'special',
    name: L('Larmes de crocodile', 'Crocodile Tears'),
    flavor: L('Il pleure, tu pleures, tout le monde pleure.', 'First he cries. Then everybody does.'),
    tune: { hp: 1.24, dmg: 1.26 },
    weapon: { fx: 'acid', dmg: 1, range: 310, cooldown: 1.7, projSpeed: 600 },
    melee: { type: 'pierce', fx: 'bite' },
    skills: [{ id: 'cloud', name: L('Lacrymo maison', 'Homemade Tear Gas'), cd: 9, range: 310, radius: 115, dps: 0.8, dur: 6, effect: 'poison' }],
    technique: {
      id: 'grenade', name: L('Gros chagrin', 'Ugly Crying'),
      cd: 12, range: 310, dmg: 0.3, radius: 90, type: 'energy', fx: 'acid', effect: 'weak', dur: 4.5, p: 0.35,
    },
    look: {
      rig: 'biped', scale: 1.02,
      prompt: 'Sobbing crocodile soldier with huge theatrical tears running down the snout and a quivering lower lip, gas mask hanging open around the neck, khaki raincoat, large team-colored handkerchief in the left hand, stubby tear gas launcher in the right hand trailing green smoke, canister belt across the chest, puddle at the feet.',
    },
  }),
  unit({
    race: 'reptiles', age: 4, role: 'giant',
    name: L('T-Rex à bras raccourcis', 'Small Arms Dealer'),
    flavor: L('Il te tombe dessus à bras raccourcis. Il n\'en a pas d\'autres.', 'Small arms. Enormous everything else.'),
    weapon: { fx: 'bite', dmg: 0.98, range: 56, cooldown: 2.1, windup: 0.65, splash: 60 },
    tune: { hp: 1.3, dmg: 1.2, speed: 1.1 },
    skills: [
      { id: 'barrage', name: L('Le bras long', 'Long Arm of the Claw'), cd: 12, range: 430, count: 8, dmg: 0.2, radius: 66, fx: 'rocket' },
      { id: 'dread', name: L('Haleine du matin', 'Morning Breath'), radius: 200, weak: 0.1 },
    ],
    technique: { id: 'execute', name: L('Casse-croûte', 'Light Snack'), cd: 9, threshold: 0.35 },
    look: {
      rig: 'beast', scale: 2.8,
      prompt: 'Gigantic tyrannosaur in a steel combat helmet with a chin strap, enormous open jaws, riveted armor plates on the flanks, ridiculously tiny arms holding two miniature pistols, large rocket pods strapped on both sides of the back, team-colored painted war stripes on the jaw and matching neck scarf, thick stomping legs.',
    },
  }),

  /* ───────────── Âge futuriste ───────────── */
  unit({
    race: 'reptiles', age: 5, role: 'melee',
    name: L('Lézard numérique', 'Megabyter'),
    flavor: L('Mis à jour chaque nuit. La mue est comprise.', 'His byte is much worse than his bark.'),
    armorType: 'shield',
    weapon: { type: 'energy', fx: 'plasma', dmg: 1.02, cooldown: 0.9, windup: 0.26 },
    tune: { hp: 1.17, dmg: 1.15 },
    skills: [{ id: 'summon', name: L('Copier-coller', 'Copy-Paste'), cd: 12, unit: 'reptiles_hologram', count: 1, max: 4, life: 6 }],
    technique: { id: 'laststand', name: L('Sauvegarde automatique', 'Autosave'), hp: 0.35 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Slim cybernetic lizard warrior made of dark polygonal scales with glowing cyan circuit lines, translucent energy shield shimmering over the body, two long plasma blades extending from the forearms, visor showing a loading bar, tail dissolving into pixels, bright team-colored scarf and chest light, crouched and ready to strike.',
    },
  }),
  unit({
    race: 'reptiles', age: 5, role: 'ranged',
    name: L('Chef de rayon', 'Beam Counter'),
    flavor: L('Rayon plasma, au fond de l\'allée. Impossible de le rater.', 'One beam, two beams. Nobody stays for the third.'),
    weapon: { kind: 'beam', type: 'energy', fx: 'laser', dmg: 0.6, range: 455, cooldown: 1.35, windup: 0.35 },
    tune: { hp: 1.08, dmg: 0.87, cost: 1.1 },
    skills: [{ id: 'mark', name: L('Promo du jour', 'Clearance Sale'), cd: 13, range: 455, amp: 0.12, dur: 4 }],
    technique: { id: 'aimed', name: L('Liquidation totale', 'Everything Must Go'), cd: 15, dmg: 1, pen: 0.8 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Fussy middle-aged gecko store manager with a thin tie, short-sleeved shirt, headset and name badge, team-colored vest full of pens, bald scaly head with a ridiculous comb-over crest, holding a sleek ray rifle shaped like a barcode scanner with both hands, holographic price list floating beside him, strict impatient look.',
    },
  }),
  unit({
    race: 'reptiles', age: 5, role: 'heavy',
    name: L('Stégosolaire', 'Stegosolarus'),
    flavor: L('Énergie verte, colère noire.', 'Clean energy, dirty tricks.'),
    weapon: { cooldown: 1.65, windup: 0.52, splash: 38 },
    tune: { hp: 1.37, dmg: 1.32 },
    skills: [{ id: 'overcharge', name: L('Plein soleil', 'High Noon'), cd: 13, haste: 0.45, dmg: 0.25, dur: 5, self: 0.04 }],
    technique: { id: 'flame', name: L('Éruption solaire', 'Solar Flare'), cd: 12, range: 120, dmg: 0.4, dur: 3 },
    look: {
      rig: 'brute', scale: 1.4,
      prompt: 'Massive armored stegosaurus warrior standing on two thick legs, tall diamond-shaped solar panels glowing golden along the back and tail, white and dark grey composite plate armor, team-colored painted shoulder guards and cables, tail ending in a charged energy hammer with spikes, sunglasses on a small angry head, heat haze around.',
    },
  }),
  unit({
    race: 'reptiles', age: 5, role: 'fast',
    name: L('Raptor à réaction', 'Jetrassic'),
    flavor: L('Réaction immédiate. Réflexion en option.', 'Sixty-six million years late, and in a hurry.'),
    armorType: 'mail',
    weapon: { fx: 'claw', dmg: 1.02, cooldown: 0.85, windup: 0.22 },
    tune: { hp: 1.19, dmg: 1.12, speed: 1.1 },
    dodge: 0.14,
    skills: [{ id: 'leap', name: L('Frappe en piqué', 'Dive Bomb'), cd: 7, min: 80, max: 255, dmg: 1.5, radius: 72, stun: 0.35 }],
    technique: { id: 'cloud', name: L('Postcombustion', 'Afterburner'), cd: 9, range: 150, radius: 75, dps: 0.5, dur: 4, effect: 'burn' },
    look: {
      rig: 'beast', scale: 1.3,
      prompt: 'Sleek cyber raptor leaping forward with a twin-engine jetpack strapped on its back spitting blue flames, aerodynamic metal helmet and flight goggles, titanium claws extended, riveted silver and black armor segments with glowing vents, long team-colored scarf streaming behind, legs folded for landing, crazed speed-addicted grin.',
    },
  }),
  unit({
    race: 'reptiles', age: 5, role: 'special',
    name: L('Caméléon quantique', 'Quantum Chameleon'),
    flavor: L('Il est là et pas là. Surtout derrière toi.', 'Look at it and it\'s gone. Look away and so are you.'),
    tune: { hp: 0.76, dmg: 0.78 },
    weapon: { fx: 'plasma', dmg: 0.95, range: 320, windup: 0.42, projSpeed: 640 },
    dodge: 0.12,
    skills: [
      { id: 'smoke', name: L('Flou collectif', 'Group Blur'), cd: 11, radius: 180, dodge: 0.32, dur: 4 },
      { id: 'emp', name: L('Bug quantique', 'Quantum Glitch'), cd: 12, range: 320, radius: 90, stun: 1.6, dmg: 0.8 },
    ],
    technique: { id: 'barrier', name: L('Bouclier incertain', 'Possibly a Shield'), cd: 13, radius: 175, amount: 0.15, dur: 6 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Wiry chameleon physicist whose body splits into two blurred overlapping silhouettes, skin shifting between violet and cyan, white lab coat with a team-colored collar and lining, floating metal rings around the wrists emitting distorted light, huge independent eyes with glowing pupils, curled tail holding a small plasma emitter, mysterious half-visible smile.',
    },
  }),
  unit({
    race: 'reptiles', age: 5, role: 'giant',
    name: L('Diplomatodocus', 'Diplomadocus'),
    flavor: L('Il négocie toujours. Au canon à plasma.', 'Always open to talks. Talks through a plasma cannon.'),
    // Canon à bout portant : un géant qui tire de loin, à l'abri derrière sa ligne, ne meurt jamais.
    weapon: {
      kind: 'projectile', type: 'explosive', fx: 'plasma', dmg: 0.86, pen: 1.4, range: 118, cooldown: 2.5, windup: 0.7, projSpeed: 620, splash: 76, knock: 160, structMul: 1.1,
    },
    melee: { fx: 'stomp', dmg: 1.1, range: 48, cooldown: 2, windup: 0.65, splash: 74, knock: 220 },
    tune: { hp: 1.53, dmg: 1.52, speed: 0.95 },
    skills: [
      { id: 'barrage', name: L('Ultimatum', 'Final Offer'), cd: 13, range: 420, count: 8, dmg: 0.2, radius: 70, fx: 'plasma' },
      { id: 'stomp', name: L('De pied ferme', 'Firm Stance'), cd: 11, radius: 175, dmg: 0.7, stun: 0.9, knock: 260 },
    ],
    technique: { id: 'barrier', name: L('Immunité diplomatique', 'Diplomatic Immunity'), cd: 15, radius: 250, amount: 0.12, dur: 6 },
    look: {
      rig: 'beast', scale: 3,
      prompt: 'Immense cybernetic diplodocus with a very long armored neck and a tiny dignified head wearing half-moon glasses, huge plasma cannon mounted on its back, polished white armor plates with golden trim, big team-colored diplomatic sash across the chest and matching bow tie, briefcase strapped on its side, long metallic whip tail, calm condescending look.',
    },
  }),

  /* ───────────── Champion ───────────── */
  unit({
    race: 'reptiles', age: 0, role: 'champion',
    name: L('Croc-Monsieur', 'Lord Chompion'),
    flavor: L('Des manières exquises : il ne mord jamais sans serviette.', 'Impeccable table manners. Eats the table last.'),
    tune: { hp: 0.83, dmg: 0.83 },
    weapon: { fx: 'axe', dmg: 1.05, cooldown: 1.15, windup: 0.34, splash: 42, knock: 160 },
    crit: 0.18,
    // Le repas se sert dans l'ordre : entrée, plat, dessert, digestif.
    skills: [
      { id: 'leap', name: L('Entrée fracassante', 'Grand Entrée'), cd: 9, min: 80, max: 260, dmg: 1.6, radius: 95, stun: 0.7 },
      { id: 'cleave', name: L('Plat de résistance', 'Main Course'), cd: 8, dmg: 1.7, radius: 115 },
      { id: 'execute', name: L('Dessert offert', 'Just Desserts'), cd: 9, threshold: 0.35 },
    ],
    technique: { id: 'lifesteal', name: L('Digestif', 'Doggy Bag'), ratio: 0.2 },
    look: {
      rig: 'brute', scale: 1.5,
      prompt: 'Massive broad-shouldered crocodile gentleman standing upright, gold monocle on one eye, polished top hat, elegant dark waistcoat stretched over huge muscles, team-colored bow tie and large matching napkin tucked in the collar, giant butcher\'s cleaver in the right hand, left hand holding a silver dish cover like a shield, wide courteous toothy smile.',
    },
  }),
];

/** Invocations de la race (ids libres, préfixés par la race). Elles suivent l'âge de leur propriétaire. */
export const REPTILES_SUMMONS: UnitDef[] = [
  unit({
    id: 'reptiles_hatchling', race: 'reptiles', age: 0, role: 'summon',
    name: L('Nouveau-né nerveux', 'Eggstra Angry'),
    flavor: L('Trois minutes d\'âge et déjà toutes ses dents.', 'Three minutes old and already teething on knights.'),
    weapon: { fx: 'bite', cooldown: 0.95, windup: 0.26 },
    tune: { hp: 0.8, dmg: 0.9, speed: 1.15, radius: 0.75 },
    look: {
      rig: 'beast', scale: 0.62,
      prompt: 'Tiny furious newborn dinosaur still wearing half of its eggshell as a helmet, oversized head with big watery angry eyes, first sharp little teeth, stubby clawed arms stretched forward, wobbly legs, small team-colored bib around the neck, pieces of shell stuck on the tail.',
    },
  }),
  unit({
    id: 'reptiles_hologram', race: 'reptiles', age: 0, role: 'summon',
    name: L('Copie non conforme', 'Pirated Copy'),
    flavor: L('L\'original tape plus fort. Celle-ci brille plus.', 'No refunds, no warranty, no bones.'),
    armorType: 'shield',
    weapon: { type: 'energy', fx: 'plasma' },
    tune: { hp: 0.9, dmg: 0.8 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Translucent flickering hologram copy of a slim cyber lizard warrior, body made of glowing cyan scan lines with missing blocks and glitches, two faint energy blades on the forearms, hollow eyes, team-colored light outline and scarf, feet fading into pixels, slightly offset double silhouette.',
    },
  }),
];
