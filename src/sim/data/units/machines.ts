import type { LText, UnitDef } from '../../types';
import { unit, type UnitSpec } from '../templates';

/**
 * LES ROUAGES : lents, chers, très blindés, et ils explosent en mourant (trait de race).
 * Leur humour est celui d'un guichet : tout est conforme, tout est noté, rien n'est de leur faute.
 *
 * Lecture des fiches : `weapon.dmg` compense la cadence, les rafales et le nombre de cibles touchées, pour rester
 * près des dégâts par seconde du gabarit ; `tune` règle ensuite le budget de l'unité, plus bas quand ses
 * compétences sont fortes, plus haut quand son type de dégâts est mal servi à son âge.
 */
const L = (fr: string, en: string): LText => ({ fr, en });
const machine = (s: Omit<UnitSpec, 'race'>): UnitDef => unit({ ...s, race: 'machines' });

/* ───────────────────────── Préhistoire : golems de pierre et de bois ───────────────────────── */

const STONE_AGE: UnitDef[] = [
  machine({
    age: 0, role: 'melee', name: L('Golem de série', 'Standard-Issue Golem'),
    flavor: L('Identique au précédent. Et au suivant. Et à celui d\'après.', 'Same as the last one. And the next. And the one behind you.'),
    armorType: 'mail', tune: { hp: 0.82, dmg: 0.83 },
    weapon: { type: 'slash', fx: 'axe', cooldown: 1.2, windup: 0.36, dmg: 1.2, knock: 60 },
    skills: [{ id: 'bash', name: L('Coup de tampon', 'Rubber Stamp'), cd: 8, dmg: 1.2, stun: 0.7 }],
    technique: { id: 'shell', name: L('Peau de caillou', 'Rock Solid'), ricochet: 0.15, reduce: 0.3 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Stocky golem built from stacked gray river stones tied with vines around a rough log torso, square pebble head with two glowing amber eye slots, patches of moss, chipped flint axe in the right hand, left fist a flat square slab like a rubber stamp, stiff clerk-like stance, team-colored woven sash across the chest.',
    },
  }),
  machine({
    age: 0, role: 'ranged', name: L('Langue de bois', 'Board Member'),
    flavor: L('Parle pour ne rien dire. Mais ça pique.', 'Speaks on behalf of the board. Is the board.'),
    armorType: 'leather', tune: { hp: 0.91, dmg: 0.96 },
    weapon: { type: 'pierce', fx: 'dart', range: 300, projSpeed: 600 },
    melee: { fx: 'club' },
    skills: [{ id: 'volley', name: L('Éléments de langage', 'Talking Points'), cd: 10, count: 4, dmg: 0.6 }],
    technique: { id: 'aimed', name: L('Petite phrase', 'Sound Bite'), cd: 10, dmg: 1.7, pen: 0.6 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Tall skinny ventriloquist-dummy golem assembled from flat sawn planks, crates and barrel staves held with nails and rope, wide flat plank head like a wooden sign with two mismatched button eyes, painted politician side-parting and rosy cheeks, huge hinged box jaw with a long springy plank for a tongue flinging sharp splinters, left hand on the hip like a public speaker, right hand raised in a solemn gesture, team-colored cloth scarf around the neck.',
    },
  }),
  machine({
    age: 0, role: 'heavy', name: L('Mur porteur', 'Load-Bearing Golem'),
    flavor: L('Ne pas abattre. Le plafond y tient beaucoup.', 'Please do not knock down. The sky is resting on it.'),
    armorType: 'plate', tune: { hp: 0.85, dmg: 0.81, speed: 0.95 },
    weapon: { type: 'blunt', fx: 'hammer', cooldown: 1.9, windup: 0.6, dmg: 1.19, splash: 40, knock: 95 },
    skills: [{ id: 'taunt', name: L('Défense d\'afficher', 'Post No Bills'), cd: 11, radius: 150, dur: 3.5, armor: 1.2 }],
    technique: { id: 'thorns', name: L('Crépi qui gratte', 'Rough Finish'), ratio: 0.35 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Massive dolmen-shaped golem, two thick upright stone slabs for legs and a wide flat capstone for shoulders, tiny grumpy pebble head sunk in the middle, lichen and ocher handprints on the rock, dragging a heavy stone pillar as a club in the right hand, team-colored woven banner hanging from the capstone.',
    },
  }),
  machine({
    age: 0, role: 'fast', name: L('Pierre Quiroule', 'Rock \'n\' Roller'),
    flavor: L('N\'amasse pas mousse. Amasse les plaintes.', 'Gathers no moss. Gathers momentum.'),
    armorType: 'mail', tune: { hp: 0.64, dmg: 0.68, speed: 1.05 },
    weapon: { type: 'blunt', fx: 'stomp', knock: 100 },
    skills: [{ id: 'charge', name: L('Effet boule de neige', 'Snowball Effect'), cd: 9, min: 80, max: 250, speed: 430, dmg: 2.2, stun: 0.3, knock: 190 }],
    technique: { id: 'trample', name: L('Rouleau compresseur', 'Steamroller'), dmg: 0.6, knock: 40 },
    look: {
      rig: 'vehicle', scale: 1,
      prompt: 'Round boulder golem rolling at full speed, a wide stone wheel of a body ringed with blunt rock knobs, angry carved face staying upright in the center with two glowing amber eyes, short wooden arms sticking out for balance, torn grass and dust behind it, team-colored leather belt wrapped around its middle.',
    },
  }),
  machine({
    age: 0, role: 'special', name: L('Totem sous garantie', 'Warranty Totem'),
    flavor: L('Garanti 10 000 ans. Les coups ne sont pas couverts.', 'Ten-thousand-year warranty. Voided by fighting.'),
    armorType: 'leather', tags: ['support'], tune: { hp: 0.94, dmg: 0.95 },
    weapon: { type: 'energy', fx: 'holy', range: 200 },
    skills: [
      { id: 'repair', name: L('Rafistolage', 'Quick Fix'), cd: 6, range: 260, amount: 0.18 },
      { id: 'aura', name: L('Bonnes ondes', 'Good Vibes'), radius: 220, regen: 0.009 },
    ],
    technique: { id: 'barrier', name: L('Extension de garantie', 'Extended Warranty'), cd: 11, radius: 220, amount: 0.18, dur: 4 },
    look: {
      rig: 'biped', scale: 1.15,
      prompt: 'Walking carved wooden totem pole with three stacked grinning faces, stubby root legs, small plank arms, painted in ocher, white and black, owl wings on top, glowing golden eyes on the middle face, vine-wrapped mallet in the left hand and a glowing amber stone in the right, team-colored feather crown.',
    },
  }),
  machine({
    age: 0, role: 'giant', name: L('Gros œuvre', 'The Groundbreaker'),
    flavor: L('Chauffage central inclus. C\'est un volcan.', 'Central heating included. It\'s a volcano.'),
    armorType: 'plate', tune: { hp: 0.6, dmg: 0.58 },
    weapon: { type: 'blunt', fx: 'fist', cooldown: 2.4, windup: 0.8, dmg: 1.09 },
    skills: [
      { id: 'barrage', name: L('Chauffage central', 'Central Heating'), cd: 13, range: 420, count: 5, dmg: 0.2, radius: 62, fx: 'boulder' },
      { id: 'cloud', name: L('Fuite au sous-sol', 'Basement Leak'), cd: 12, range: 220, radius: 110, dps: 0.06, dur: 5, effect: 'burn' },
    ],
    technique: { id: 'regen', name: L('Ravalement de façade', 'Facelift'), rate: 0.012 },
    look: {
      rig: 'brute', scale: 2.6,
      prompt: 'Colossal golem of black basalt and cracked granite, a small smoking volcano crater between its hunched shoulders, lava glowing through the chest cracks like a furnace, tiny square head with ember eyes, huge boulder fists nearly touching the ground, ferns growing on its back, team-colored painted stripes across both forearms.',
    },
  }),
];

/* ───────────────────────── Antiquité : automates de bronze ───────────────────────── */

const ANTIQUITY: UnitDef[] = [
  machine({
    age: 1, role: 'melee', name: L('Bronzé intégral', 'Perfectly Bronzed'),
    flavor: L('Aucune trace de maillot. On a vérifié les plans.', 'Not one tan line. We checked the blueprints.'),
    armorType: 'plate', tune: { hp: 0.96, dmg: 0.94 },
    weapon: { type: 'slash', fx: 'sword' },
    skills: [{ id: 'parry', name: L('Poli mais ferme', 'Polished Refusal'), chance: 0.22, counter: 1 }],
    technique: { id: 'bash', name: L('Coup de soleil', 'Sunstroke'), cd: 9, dmg: 1.4, stun: 1.2 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Gleaming polished bronze automaton shaped like an athletic warrior statue, smooth mask face with a smug closed-mouth smile, visible rivets and shoulder joints, round mirror-bright shield on the left arm, short curved bronze sword in the right hand, proud chest-out pose, team-colored crest on the helmet and matching short cloth kilt.',
    },
  }),
  machine({
    age: 1, role: 'ranged', name: L('Arc réflexe', 'Knee-Jerk Archer'),
    flavor: L('Tire d\'abord. La réflexion est vendue séparément.', 'Shoots first. Thinking is sold separately.'),
    armorType: 'mail', tune: { hp: 0.93, dmg: 0.99 },
    weapon: { type: 'pierce', fx: 'arrow', range: 325, cooldown: 1.2, windup: 0.3, dmg: 0.83 },
    melee: { fx: 'fist' },
    skills: [{ id: 'frenzy', name: L('Réflexe conditionné', 'Conditioned Reflex'), haste: 0.4, dur: 4 }],
    technique: { id: 'aimed', name: L('Moment de réflexion', 'Moment of Reflection'), cd: 10, dmg: 1.8, pen: 0.6 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Slim bronze automaton whose chest opens into a built-in horizontal bow, a row of arrows feeding from a cylinder on its back, single round lens eye on a narrow helmet head, jittery bent knees, right hand pulling the string by pure reflex, left hand raised in surprise, team-colored ribbon tied to the arrow cylinder.',
    },
  }),
  machine({
    age: 1, role: 'heavy', name: L('Statue quo', 'Statutory Statue'),
    flavor: L('Immobile depuis 300 ans. Vous venez de l\'agacer.', 'Hadn\'t moved in 300 years. Then you came along.'),
    armorType: 'plate', tune: { hp: 0.87, dmg: 0.81, speed: 0.95 },
    weapon: { type: 'blunt', fx: 'hammer', cooldown: 1.7, windup: 0.55, dmg: 1.06 },
    skills: [{ id: 'stomp', name: L('Que personne ne bouge !', 'Nobody Move'), cd: 10, radius: 120, dmg: 1, stun: 1.1, knock: 90 }],
    technique: { id: 'shell', name: L('Patine d\'époque', 'Period Patina'), ricochet: 0.15, reduce: 0.35 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Broad white marble statue reinforced with bronze plates and joints, solemn bearded stone face with one raised eyebrow, cracked draped toga carved in stone, square pedestal pieces still stuck under its feet like heavy boots, two-handed bronze maul resting on the right shoulder, pigeon on its head, team-colored sash tied across the chest.',
    },
  }),
  machine({
    age: 1, role: 'fast', name: L('Chien méchanique', 'Wound-Up Watchdog'),
    flavor: L('Attention, chien méchanique. Il a déjà mangé le panneau.', 'Beware of the dog. He already ate the sign.'),
    armorType: 'mail', tune: { hp: 0.81, dmg: 0.83 },
    weapon: { type: 'pierce', fx: 'bite', cooldown: 0.85, windup: 0.24, dmg: 0.9, knock: 40 },
    skills: [{ id: 'leap', name: L('Va chercher !', 'Fetch!'), cd: 8, min: 70, max: 240, dmg: 1.3, radius: 48, stun: 0.3 }],
    technique: { id: 'execute', name: L('Rapporte !', 'Drop It!'), cd: 7, threshold: 0.3 },
    look: {
      rig: 'beast', scale: 1.05,
      prompt: 'Muscular bronze guard dog automaton, barrel chest of riveted plates, big toothed jaw like a bear trap, glowing orange eyes, spiked collar with a snapped chain, large wind-up key turning on its back, coiled spring legs ready to pounce, chewed piece of wooden sign between its teeth, team-colored collar and tail ribbon.',
    },
  }),
  machine({
    age: 1, role: 'special', name: L('Oracle automatique', 'Automated Oracle'),
    flavor: L('Pour connaître votre fin, tapez 1. Ou attendez.', 'To hear your doom, press 1. Or simply wait.'),
    armorType: 'leather', tags: ['support'], tune: { hp: 0.92, dmg: 0.94 },
    weapon: { kind: 'beam', type: 'energy', fx: 'holy', range: 220, dmg: 0.9 },
    melee: { fx: 'fist' },
    skills: [{ id: 'barrier', name: L('Bonne étoile', 'Lucky Star'), cd: 10, radius: 230, amount: 0.16, dur: 4 }],
    technique: { id: 'mark', name: L('Destin scellé', 'Sealed Fate'), cd: 8, range: 300, amp: 0.25, dur: 5 },
    look: {
      rig: 'mech', scale: 1.1,
      prompt: 'Huge solemn bronze theater mask mounted on a small walking tripod, hollow eyes glowing gold, mouth open like a speaking horn, crown of copper laurel leaves, smoke curling from the top, two thin jointed arms, the right one raised with a pointing finger, bored expression, team-colored drape hanging under the chin.',
    },
  }),
  machine({
    age: 1, role: 'giant', name: L('Colosse 2.0', 'Colossus 2.0'),
    flavor: L('Les pieds d\'argile ? Un bug, corrigé depuis.', 'Feet of clay? Fixed in this version.'),
    armorType: 'plate', tune: { hp: 0.67, dmg: 0.66 },
    weapon: { type: 'blunt', fx: 'fist' },
    skills: [
      { id: 'cleave', name: L('Grand ménage', 'Spring Cleaning'), cd: 9, dmg: 0.85, radius: 115 },
      { id: 'grenade', name: L('Appel de phares', 'High Beams'), cd: 11, range: 380, dmg: 0.45, radius: 95, type: 'explosive', fx: 'flame', effect: 'burn', dur: 3, p: 0.08 },
    ],
    technique: { id: 'laststand', name: L('Retour à la version 1.0', 'Rollback to 1.0'), hp: 0.2 },
    look: {
      rig: 'brute', scale: 2.7,
      prompt: 'Towering bronze colossus like a harbor statue come alive, calm noble face with short curly metal hair and a plain headband, green patina in the creases, brand new steel boots bolted over its old cracked feet, flaming lighthouse brazier held high in the left hand, massive clenched right fist, team-colored cloth draped from shoulder to hip.',
    },
  }),
];

/* ───────────────────────── Moyen Âge : armures mécaniques et horloges ───────────────────────── */

const MIDDLE_AGES: UnitDef[] = [
  machine({
    age: 2, role: 'melee', name: L('Chevalier clé en main', 'Turnkey Knight'),
    flavor: L('Prêt à l\'emploi. Et très remonté contre vous.', 'Ready to use. Extremely wound up about it.'),
    armorType: 'plate', tune: { hp: 1.12, dmg: 1.1 },
    weapon: { type: 'slash', fx: 'sword' },
    skills: [{ id: 'overcharge', name: L('Un tour de clé', 'One More Turn'), cd: 11, haste: 0.6, dmg: 0.2, dur: 5, self: 0.02 }],
    technique: { id: 'cleave', name: L('Les douze coups de minuit', 'Stroke of Midnight'), cd: 9, dmg: 1.7, radius: 70 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Clockwork knight in slim polished steel armor with brass gears visible at the joints, closed helmet with a narrow slit and a small ticking dial on the forehead, large brass wind-up key slowly turning in its back, longsword in the right hand, gear-shaped shield on the left arm, team-colored plume and tabard.',
    },
  }),
  machine({
    age: 2, role: 'ranged', name: L('Horloge à coups-coups', 'Cuckoo Clocker'),
    flavor: L('Sonne une fois. Personne n\'a entendu la deuxième.', 'Rings once. Nobody has ever heard the second one.'),
    armorType: 'leather', tune: { hp: 1.07, dmg: 1.11 },
    weapon: { type: 'pierce', fx: 'bolt', range: 345, cooldown: 2, windup: 0.5, dmg: 1.38, projSpeed: 760, knock: 40 },
    melee: { fx: 'club' },
    skills: [{ id: 'aimed', name: L('Coucou !', 'Cuckoo!'), cd: 11, dmg: 1, pen: 0.6 }],
    technique: { id: 'grenade', name: L('Réveil en fanfare', 'Snooze This'), cd: 12, range: 345, dmg: 0.8, radius: 75, type: 'explosive', fx: 'grenade' },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Walking wooden cuckoo clock with a steep shingled roof, carved leaves and a round clock dial for a face, clock hands pointing up like angry eyebrows, two thin iron legs with pine-cone weights as feet, open shutters firing a sharp iron cuckoo bird on a spring, crank held in the left hand, team-colored pennant on the roof.',
    },
  }),
  machine({
    age: 2, role: 'heavy', name: L('Jacque-Marteau', 'Jack o\' the Clock'),
    flavor: L('Frappe les heures, les quarts et les gens.', 'Strikes the hours, the halves and the bystanders.'),
    armorType: 'plate', tune: { hp: 0.9, dmg: 0.92 },
    weapon: { type: 'blunt', fx: 'hammer', cooldown: 2.1, windup: 0.65, dmg: 1.31, knock: 105 },
    skills: [{ id: 'bash', name: L('Midi pile', 'Noon Sharp'), cd: 8, dmg: 1.4, stun: 1.3 }],
    technique: { id: 'stomp', name: L('Treizième coup', 'Thirteenth Stroke'), cd: 11, radius: 130, dmg: 1, stun: 0.9, knock: 200 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Big bell-striker automaton from a town clock tower, broad painted iron body with a round belly and puffed metal sleeves, rosy-cheeked wooden face with a stern mustache, huge two-handed bell hammer raised over the right shoulder, cracked bronze bell worn as a hat, visible gears at the elbows, plain team-colored tabard.',
    },
  }),
  machine({
    age: 2, role: 'fast', name: L('Cheval à bascule', 'Rocking Warhorse'),
    flavor: L('C\'était un jouet. L\'enfant a préféré un livre.', 'Slightly off its rocker.'),
    armorType: 'leather', tags: ['mounted'], tune: { hp: 0.88, dmg: 0.89 },
    weapon: { type: 'pierce', fx: 'spear', range: 38, cooldown: 1.1, windup: 0.3, dmg: 1.16, pen: 1.2 },
    skills: [{ id: 'trample', name: L('Aller-retour', 'Back and Forth'), dmg: 0.7, knock: 30 }],
    technique: { id: 'charge', name: L('Galop sur place', 'Galloping in Place'), cd: 9, min: 80, max: 255, speed: 480, dmg: 2.2, stun: 0.5, knock: 200 },
    look: {
      rig: 'rider', scale: 1.35,
      prompt: 'Life-size wooden rocking horse on curved iron runners edged with blades, chipped white paint, wild painted eyes and real horsehair mane, ridden by a small stiff tin knight with a round bucket helmet, long steel lance couched under the right arm, tiny shield in the left hand, leaning far forward, team-colored saddle cloth and lance pennant.',
    },
  }),
  machine({
    age: 2, role: 'special', name: L('Pointeuse royale', 'Royal Punch Clock'),
    flavor: L('Vous avez trois secondes de retard. C\'est noté.', 'You are three seconds late. This has been noted.'),
    armorType: 'mail', tags: ['support'], tune: { hp: 1.26, dmg: 1.2 },
    weapon: { type: 'slash', fx: 'dart', range: 215, dmg: 1.35, pen: 1.3, projSpeed: 620 },
    melee: { fx: 'club' },
    skills: [
      { id: 'warcry', name: L('Prime de rendement', 'Performance Bonus'), cd: 12, radius: 240, dmg: 0.18, haste: 0.24, dur: 6 },
      { id: 'repair', name: L('Pause syndicale', 'Union Break'), cd: 7, range: 260, amount: 0.15 },
    ],
    technique: { id: 'net', name: L('Retenue à la source', 'Withholding Tax'), cd: 9, range: 260, dur: 1.6 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Tall narrow walking cabinet clock in dark carved oak with brass trim, disapproving dial face with drooping clock hands like a frown, small crown on top, pendulum swinging in the glass chest, right arm a slot spitting stiff punched cards, little brass bell in the left hand, team-colored ribbon and wax seal on the chest.',
    },
  }),
  machine({
    age: 2, role: 'giant', name: L('Beffroi d\'effroi', 'The Dread Belfry'),
    flavor: L('Sonne les heures, puis les passants.', 'Rings on the hour. Then rings your bell.'),
    armorType: 'plate', tune: { hp: 0.74, dmg: 0.72 },
    weapon: { type: 'blunt', fx: 'hammer', cooldown: 2.5, windup: 0.85, dmg: 1.14, range: 62 },
    skills: [
      { id: 'stomp', name: L('Sonner les cloches', 'Bell Shock'), cd: 11, radius: 165, dmg: 0.6, stun: 0.9, knock: 160 },
      { id: 'barrage', name: L('Volée de cloches', 'Peal Out'), cd: 13, range: 420, count: 6, dmg: 0.18, radius: 62, fx: 'cannonball' },
    ],
    technique: { id: 'aura', name: L('Carillon entraînant', 'Catchy Chimes'), radius: 220, haste: 0.12 },
    look: {
      rig: 'mech', scale: 2.8,
      prompt: 'Enormous stone and timber clock tower walking on four thick iron-bound legs, pointed slate roof, giant cracked dial as a single glaring eye, huge bronze bell swinging in the open belfry, gears grinding through broken walls, massive bell clapper swung as a mace by the right mechanical arm, long team-colored banner hanging down the front.',
    },
  }),
];

/* ───────────────────────── Âge de la poudre : vapeur, pistons et cuivre ───────────────────────── */

const GUNPOWDER_AGE: UnitDef[] = [
  machine({
    age: 3, role: 'melee', name: L('Soupape au lait', 'Blown Gasket'),
    flavor: L('Monte vite en pression. Ne redescend que sur vous.', 'Builds up pressure fast. Takes it out on you.'),
    armorType: 'mail', tune: { hp: 1.08, dmg: 0.99 },
    weapon: { type: 'pierce', fx: 'drill', cooldown: 0.5, windup: 0.15, dmg: 0.5, pen: 1.3, knock: 14 },
    skills: [{ id: 'rage', name: L('Sous pression', 'Boiling Over'), dmg: 1, haste: 0.6 }],
    technique: { id: 'flame', name: L('Jet de vapeur', 'Letting Off Steam'), cd: 9, range: 90, dmg: 2, dur: 2 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Round-bellied copper steam automaton shaped like an old milk boiler, rattling lid for a hat with steam whistling out, furious red-hot cheeks around two gauge eyes, leather hoses, right arm ending in a steam-powered jackhammer drill, left hand clenched in a riveted fist, stomping forward, team-colored apron tied around the belly.',
    },
  }),
  machine({
    age: 3, role: 'ranged', name: L('Moulin à café', 'Espresso Gunner'),
    flavor: L('Un café ? Ça fera quarante balles.', 'The coffee is free. The forty shots are extra.'),
    armorType: 'leather', tune: { hp: 1.16, dmg: 1.18 },
    weapon: { type: 'pierce', fx: 'musket', range: 365, cooldown: 1.9, windup: 0.4, dmg: 0.33, burst: 4, burstDelay: 0.1, projSpeed: 900, knock: 8 },
    melee: { fx: 'hammer' },
    skills: [{ id: 'volley', name: L('Double expresso', 'Double Shot'), cd: 11, count: 6, dmg: 1 }],
    technique: { id: 'overcharge', name: L('Trop de caféine', 'Over-Caffeinated'), cd: 12, haste: 0.7, dmg: 0, dur: 5, self: 0.04 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Brass automaton built around a giant antique coffee grinder, dark wooden box torso with a funnel hopper head full of round bullets, tired half-closed lamp eyes, six-barrel rotating gun held at the hip in the right hand, left hand cranking the handle, espresso steam rising, team-colored neckerchief and waist apron.',
    },
  }),
  machine({
    age: 3, role: 'heavy', name: L('Loco motivée', 'Loco Motive'),
    flavor: L('Ce train ne prend pas de voyageurs. Il les emporte.', 'This train takes no passengers. It takes them out.'),
    armorType: 'plate', tune: { hp: 0.99, dmg: 0.99 },
    weapon: { type: 'blunt', fx: 'hammer', cooldown: 1.4, windup: 0.45, dmg: 0.88, knock: 85 },
    skills: [
      { id: 'charge', name: L('Entrée en gare', 'Now Arriving'), cd: 11, min: 80, max: 255, speed: 340, dmg: 1.5, stun: 0.7, knock: 280 },
      { id: 'trample', name: L('Direct jusqu\'au terminus', 'Express Service'), dmg: 0.45, knock: 60 },
    ],
    technique: { id: 'stomp', name: L('Tout le monde descend !', 'Everybody Off!'), cd: 11, radius: 125, dmg: 0.9, stun: 0.6, knock: 280 },
    look: {
      rig: 'vehicle', scale: 1.4,
      prompt: 'Stout black and copper steam locomotive golem, round boiler front with a determined face, headlamp on the forehead, tall smokestack puffing sparks, iron cowcatcher jutting like a jaw, big piston arms ending in steel buffers, four spoked wheels, rivets everywhere, leaning forward at full steam, team-colored painted band around the boiler and a small flag.',
    },
  }),
  machine({
    age: 3, role: 'fast', name: L('Cycle infernal', 'Vicious Cycle'),
    flavor: L('Sans les mains. Sans les dents. Sans les freins.', 'Look, no hands! Look, no brakes! Look out!'),
    armorType: 'mail', tags: ['mounted'], tune: { hp: 0.97, dmg: 0.99, speed: 1.08 },
    weapon: { type: 'slash', fx: 'saw', cooldown: 0.6, windup: 0.18, dmg: 0.63, knock: 30 },
    skills: [{ id: 'charge', name: L('En roue libre', 'Freewheeling'), cd: 9, min: 80, max: 255, speed: 520, dmg: 3.6, stun: 0.3, knock: 180 }],
    technique: { id: 'frenzy', name: L('Cercle vicieux', 'What Goes Around'), haste: 0.45, dur: 5 },
    look: {
      rig: 'rider', scale: 1.35,
      prompt: 'Giant copper penny-farthing velocipede with a huge front wheel edged with saw teeth and a tiny rear wheel, small steam engine puffing behind the saddle, ridden by a skinny brass automaton with goggles, curled wire mustache and both arms thrown up in panic, no brakes in sight, long team-colored scarf flying behind.',
    },
  }),
  machine({
    age: 3, role: 'special', name: L('Coup de foudre', 'Love at First Volt'),
    flavor: L('Entre vous, le courant passe. Dix mille volts.', 'You two will feel a spark. Ten thousand volts.'),
    armorType: 'leather', tune: { hp: 0.96, dmg: 0.89 },
    weapon: { kind: 'beam', type: 'energy', fx: 'lightning', range: 290, dmg: 0.95 },
    melee: { type: 'energy', fx: 'lightning' },
    skills: [{ id: 'emp', name: L('Premier rendez-vous', 'First Date'), cd: 11, range: 270, radius: 95, stun: 1.2, dmg: 0.8 }],
    technique: { id: 'net', name: L('Charme magnétique', 'Magnetic Personality'), cd: 9, range: 270, dur: 1.8 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Elegant slender automaton wrapped in copper coils, glass bulb head with a heart-shaped glowing filament, electric arcs jumping between two brass antennae, porcelain chest with a pressure gauge, black riveted tailcoat panels, lightning rod held like a rose in the right hand, left hand on the heart, charming bow, team-colored bow tie and lapels.',
    },
  }),
  machine({
    age: 3, role: 'giant', name: L('Usine à gaz', 'Overengineered Thing'),
    flavor: L('Personne ne sait comment ça marche. Mais ça marche. Vers vous.', 'Nobody knows how it works. It\'s working its way to you.'),
    armorType: 'plate', tags: ['siege'], tune: { hp: 0.62, dmg: 0.63 },
    weapon: {
      kind: 'lob', type: 'explosive', fx: 'cannonball', range: 410, minRange: 120, cooldown: 2.6, windup: 0.7, dmg: 1.18, projSpeed: 430, splash: 95, knock: 160,
      structMul: 1.6,
    },
    melee: { fx: 'stomp', range: 40, dmg: 0.8, splash: 50, knock: 140 },
    skills: [
      { id: 'cloud', name: L('Gaz à tous les étages', 'Gas on Every Floor'), cd: 11, range: 300, radius: 115, dps: 0.1, dur: 5, effect: 'poison' },
      { id: 'deathblast', name: L('Soupape coincée', 'Stuck Valve'), radius: 145, dmg: 0.22, type: 'explosive' },
    ],
    technique: { id: 'overcharge', name: L('Pleine pression', 'Full Pressure'), cd: 14, haste: 0.55, dmg: 0.15, dur: 5, self: 0.03 },
    look: {
      rig: 'mech', scale: 2.7,
      prompt: 'Gigantic walking steam factory, a mess of mismatched copper boilers, brass pipes, red valves, gauges and three crooked chimneys stacked on four thick piston legs, two round furnace windows like confused eyes, fat mortar barrel sticking up from the roof, leaking green gas and steam everywhere, team-colored canvas tarp strapped over the front boiler.',
    },
  }),
];

/* ───────────────────────── Âge moderne : robots, drones et chenilles ───────────────────────── */

const MODERN_AGE: UnitDef[] = [
  machine({
    age: 4, role: 'melee', name: L('Robot d\'accueil', 'Reception Bot'),
    flavor: L('Bienvenue. Prenez un ticket, puis une baffe.', 'Welcome. Please take a number, then a beating.'),
    armorType: 'mail', tune: { hp: 0.95, dmg: 0.96 },
    weapon: { type: 'blunt', fx: 'club' },
    skills: [{ id: 'grenade', name: L('Prenez un ticket', 'Take a Number'), cd: 11, range: 230, dmg: 1, radius: 72, type: 'explosive', fx: 'grenade' }],
    technique: { id: 'bash', name: L('Au suivant !', 'Next!'), cd: 8, dmg: 1.4, stun: 1 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Boxy white and gray reception robot with a rounded desk-like torso, flat screen face showing a polite fixed smile, hazard stripes on the shins, crackling riot baton in the right hand, left forearm a ticket dispenser holding a round grenade, neat upright posture, team-colored tie and painted shoulder plates.',
    },
  }),
  machine({
    age: 4, role: 'ranged', name: L('Imprimante à balles', 'Bullet Point Printer'),
    flavor: L('Plus de cyan. Plus de papier. Plein de balles.', 'Out of cyan. Out of paper. Never out of bullets.'),
    armorType: 'leather', tune: { hp: 0.95 },
    weapon: { type: 'pierce', fx: 'bullet', range: 405, cooldown: 1.8, windup: 0.35, dmg: 0.25, burst: 5, burstDelay: 0.08, projSpeed: 1100, knock: 6 },
    melee: { fx: 'hammer' },
    skills: [{ id: 'sunder', name: L('Perforé pour classeur', 'Hole-Punched'), armor: 0.16, dur: 3 }],
    technique: { id: 'volley', name: L('Recto verso', 'Double-Sided'), cd: 10, count: 6, dmg: 0.9 },
    look: {
      rig: 'mech', scale: 1.05,
      prompt: 'Bulky beige office printer standing on two hydraulic legs, open paper tray like a grumpy mouth, blinking orange error light as a single eye, twin machine gun barrels sticking out of the paper slot on its right side, long belt of ammunition feeding from the top like continuous paper, ink stains, team-colored painted side panel.',
    },
  }),
  machine({
    age: 4, role: 'heavy', name: L('Chenille aigrie', 'Sore Crawler'),
    flavor: L('Ne sera jamais papillon. Elle le vit très mal.', 'Will never be a butterfly. Is not over it.'),
    armorType: 'plate', tags: ['siege'], tune: { hp: 0.54, dmg: 0.57 },
    weapon: { kind: 'projectile', type: 'explosive', fx: 'shell', range: 240, cooldown: 2.4, windup: 0.5, dmg: 1.5, projSpeed: 720, splash: 55, knock: 85, structMul: 1.8 },
    melee: { fx: 'stomp', range: 28, dmg: 1.1, knock: 130 },
    skills: [{ id: 'shell', name: L('Cocon blindé', 'Armored Cocoon'), ricochet: 0.15, reduce: 0.3 }],
    technique: { id: 'laststand', name: L('Chrysalide', 'Chrysalis'), hp: 0.3 },
    look: {
      rig: 'vehicle', scale: 1.35,
      prompt: 'Long segmented armored robot crawling on wide steel tracks like a bitter iron caterpillar, dull olive plates with yellow hazard edges, round glowing green eyes and a permanent frown, two short antennae, stubby cannon mounted on its back pointing forward, tiny useless decorative wings welded on, team-colored painted front segment.',
    },
  }),
  machine({
    age: 4, role: 'fast', name: L('Tondeuse autonome', 'Rogue Mower'),
    flavor: L('Coupe tout ce qui dépasse. Vous dépassez.', 'Trims anything that sticks out. You stick out.'),
    armorType: 'mail', tune: { hp: 1.03, dmg: 1.07 },
    weapon: { type: 'slash', fx: 'saw', cooldown: 0.55, windup: 0.16, dmg: 0.58, knock: 20 },
    skills: [{ id: 'bleed', name: L('Lames neuves', 'Fresh Blades'), dps: 0.24, dur: 4 }],
    technique: { id: 'cleave', name: L('Bordures nettes', 'Clean Edges'), cd: 8, dmg: 2.2, radius: 78 },
    look: {
      rig: 'vehicle', scale: 0.95,
      prompt: 'Low sleek robotic lawnmower turned predator, flat domed shell in white and charcoal, two angry narrow headlights, oversized spinning saw blade sticking out in front, grass clippings and sparks flying, rugged rubber wheels, little antenna whipping backward, trimmed helmets stuck as trophies on the rear, team-colored racing stripe across the shell.',
    },
  }),
  machine({
    age: 4, role: 'special', name: L('Apiculteur numérique', 'Digital Beekeeper'),
    flavor: L('Ses abeilles ne font pas de miel. Elles font mal.', 'His bees make no honey. They make holes.'),
    armorType: 'leather', tune: { hp: 1.02, dmg: 1.01 },
    weapon: { type: 'energy', fx: 'laser', range: 300, projSpeed: 700 },
    skills: [{ id: 'summon', name: L('Essaimage', 'Release the Bees'), cd: 12, unit: 'machines_drone', count: 2, max: 4, life: 12 }],
    technique: { id: 'repair', name: L('Gelée royale', 'Royal Jelly'), cd: 8, range: 310, amount: 0.13 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Lanky maintenance robot dressed like a beekeeper, wide-brimmed metal hat with a mesh veil over a single calm blue eye, padded white plates, honeycomb drone hive strapped on its back with small round drones peeking out, smoke-spray gun in the right hand, left hand raised to guide them, team-colored gloves and hat band.',
    },
  }),
  machine({
    age: 4, role: 'giant', name: L('Avis d\'expulsion', 'Eviction Notice'),
    flavor: L('Vous avez huit secondes pour quitter les lieux.', 'You have eight seconds to vacate the premises.'),
    armorType: 'plate', tags: ['siege'], tune: { hp: 0.8, dmg: 0.8 },
    weapon: { type: 'blunt', fx: 'hammer', range: 78, cooldown: 2.6, windup: 0.9, dmg: 1.18, splash: 90, knock: 220, structMul: 2 },
    skills: [
      { id: 'cleave', name: L('Table rase', 'Clean Slate'), cd: 10, dmg: 0.75, radius: 135 },
      { id: 'barrage', name: L('Dernier rappel', 'Final Reminder'), cd: 13, range: 460, count: 6, dmg: 0.21, radius: 75, fx: 'rocket' },
    ],
    technique: { id: 'siege', name: L('Vice de construction', 'Structural Defect'), mul: 1.5 },
    look: {
      rig: 'mech', scale: 2.7,
      prompt: 'Huge demolition robot on two heavy hydraulic legs, yellow and black industrial armor, square cabin head with four searchlights and a flat administrative stare, crane right arm swinging an iron wrecking ball on a chain, left arm a giant concrete-crusher claw, rocket pods on the back, team-colored painted cabin and warning flag.',
    },
  }),
];

/* ───────────────────────── Âge futuriste : intelligences artificielles ───────────────────────── */

const FUTURE_AGE: UnitDef[] = [
  machine({
    age: 5, role: 'melee', name: L('Assistant vocal', 'Voice Assistant'),
    flavor: L('Je n\'ai pas compris. Je frappe quand même.', 'Sorry, I didn\'t catch that. Hitting it again.'),
    armorType: 'shield', tune: { hp: 1.1, dmg: 1.13, armor: 0.9 },
    weapon: { type: 'blunt', fx: 'fist', cooldown: 0.9, windup: 0.26, dmg: 0.9, knock: 80 },
    skills: [{ id: 'bash', name: L('Volume maximum', 'Maximum Volume'), cd: 7, dmg: 1.7, stun: 1 }],
    technique: { id: 'mark', name: L('C\'est bien noté', 'Duly Noted'), cd: 8, range: 160, amp: 0.25, dur: 5 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Sleek white ceramic android with a smooth faceless oval head crossed by one pulsing light line, round speaker mesh in the chest, slim black joints, two oversized gauntlets shaped like loudspeakers glowing cyan, slight polite bow with the left hand open and the right fist cocked, team-colored glowing collar and short cape.',
    },
  }),
  machine({
    age: 5, role: 'ranged', name: L('Mise à jour critique', 'Critical Update'),
    flavor: L('Installation à 99 %. Merci de ne pas bouger.', 'Installing: 99%. Please remain still.'),
    armorType: 'mail', crit: 0.2, critMult: 2.2, tune: { hp: 0.71, dmg: 0.46 },
    weapon: { type: 'pierce', fx: 'rail', range: 490, cooldown: 2.3, windup: 0.6, dmg: 0.95, pen: 1.15, pierce: 1, projSpeed: 1300, knock: 60 },
    melee: { fx: 'fist' },
    skills: [{ id: 'aimed', name: L('Installation forcée', 'Forced Install'), cd: 12, dmg: 1.1, pen: 0.6 }],
    technique: { id: 'grenade', name: L('Redémarrage requis', 'Restart Required'), cd: 13, range: 470, dmg: 0.6, radius: 80, type: 'explosive', fx: 'rocket', effect: 'stun', dur: 0.7, p: 1 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Tall thin sniper android in matte white and graphite armor, narrow head with a circular loading ring for an eye, almost complete, long slender railgun replacing the right forearm and steadied by the left hand, coolant fins on the back, one knee slightly bent, perfectly still, team-colored translucent shoulder cape.',
    },
  }),
  machine({
    age: 5, role: 'heavy', name: L('Pare-feu', 'Firewall'),
    flavor: L('Votre intrusion a été bloquée. Et brûlée.', 'Your intrusion has been blocked. And burned.'),
    armorType: 'plate', tune: { hp: 0.57, dmg: 0.57 },
    weapon: { kind: 'cone', type: 'energy', fx: 'flame', range: 95, cooldown: 0.8, windup: 0.22, dmg: 0.32, knock: 0 },
    skills: [{ id: 'taunt', name: L('Accès refusé', 'Access Denied'), cd: 11, radius: 160, dur: 3.5, armor: 1.1 }],
    technique: { id: 'barrier', name: L('Zone démilitarisée', 'Demilitarized Zone'), cd: 12, radius: 170, amount: 0.2, dur: 4 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Wide hulking android shaped like a fortress gate, thick white and black armor slabs, glowing orange grid over the chest, small visor head behind a high collar, both forearms built as rectangular flamethrower vents breathing fire, large hard-light panel hovering on the left side, feet planted, team-colored painted shoulder blocks.',
    },
  }),
  machine({
    age: 5, role: 'fast', name: L('Cookie traceur', 'Tracking Cookie'),
    flavor: L('Vous avez cliqué sur « Tout accepter ».', 'You clicked "Accept all". I\'m the "all".'),
    armorType: 'shield', tune: { hp: 1.06, dmg: 1.1 },
    weapon: { type: 'slash', fx: 'saw', cooldown: 0.75, windup: 0.2, dmg: 0.79, knock: 30 },
    skills: [{ id: 'blink', name: L('Fenêtre surgissante', 'Pop-Up'), cd: 9, range: 255, dmg: 1.1 }],
    technique: { id: 'dodge', name: L('Navigation privée', 'Private Browsing'), chance: 0.22 },
    look: {
      rig: 'hover', scale: 0.95,
      prompt: 'Flat round hovering disc robot looking like a thick golden-brown biscuit with dark glowing sensor chips, spinning ring of hard-light saw blades around its edge, one wide curious camera eye peeking out in front, thin antenna trailing, tilted in pursuit, faint afterimages behind, team-colored glowing underside and rim lights.',
    },
  }),
  machine({
    age: 5, role: 'special', name: L('Nuage privé', 'Private Cloud'),
    flavor: L('Vos données sont dessus. Vous, vous êtes dessous.', 'Your data is up there. You are down here.'),
    armorType: 'leather', tags: ['support'], tune: { hp: 0.6, dmg: 0.59 },
    weapon: { kind: 'beam', type: 'energy', fx: 'lightning', range: 250, dmg: 0.9 },
    melee: { type: 'energy', fx: 'lightning' },
    skills: [
      { id: 'barrier', name: L('Copie de secours', 'Backup Copy'), cd: 11, radius: 230, amount: 0.13, dur: 4 },
      { id: 'emp', name: L('Déni de service', 'Denial of Service'), cd: 12, range: 280, radius: 95, stun: 1.1, dmg: 0.8 },
    ],
    technique: { id: 'repair', name: L('Point de restauration', 'Restore Point'), cd: 8, range: 280, amount: 0.12 },
    look: {
      rig: 'hover', scale: 1.1,
      prompt: 'Floating puffy cloud-shaped robot made of smooth white spheres, server racks with blinking blue lights visible inside, sleepy pixel eyes on a dark visor, small lightning arcs crackling underneath, dangling cables like rain, two tiny detached hands, the right one holding a glowing shield emblem, team-colored soft scarf of light wrapped around it.',
    },
  }),
  machine({
    age: 5, role: 'giant', name: L('Cheval de Troie', 'Trojan Horse'),
    flavor: L('Pièce jointe : un cheval (40 tonnes).', 'Attachment: one (1) horse, 40 tons.'),
    armorType: 'plate', tune: { hp: 1.04, dmg: 1.03 },
    weapon: { type: 'blunt', fx: 'stomp', cooldown: 2, windup: 0.65, dmg: 0.91, structMul: 1.7 },
    skills: [
      { id: 'summon', name: L('Ouvrir la pièce jointe', 'Open Attachment'), cd: 13, unit: 'machines_attachment', count: 3, max: 6, life: 18 },
      { id: 'barrage', name: L('Rafale de spams', 'Spam Barrage'), cd: 13, range: 460, count: 9, dmg: 0.2, radius: 62, fx: 'rocket' },
    ],
    technique: { id: 'stomp', name: L('Attaque par force brute', 'Brute-Force Attack'), cd: 11, radius: 170, dmg: 0.9, stun: 1.1, knock: 240 },
    look: {
      rig: 'beast', scale: 2.8,
      prompt: 'Monumental horse-shaped war machine in white ceramic plates over black machinery, glowing cyan seams, expressionless sculpted horse head with a red light in the eye, hatch open in the belly with small box-shaped crab bots climbing out, rocket tubes hidden in the mane, heavy piston hooves, giant team-colored gift ribbon and bow tied around its chest.',
    },
  }),
];

/* ───────────────────────── Champion ───────────────────────── */

const CHAMPION: UnitDef = machine({
  age: 0, role: 'champion', name: L('T0RGN0L3', 'W4LL0P'),
  flavor: L('Trois réglages : taper, taper, redémarrer.', 'Three settings: punch, punch, reboot.'),
  armorType: 'plate', tune: { hp: 0.92, dmg: 0.9 },
  weapon: { type: 'blunt', fx: 'fist', cooldown: 0.95, windup: 0.28, dmg: 0.86, knock: 170 },
  skills: [
    { id: 'charge', name: L('Torgnole express', 'Express Wallop'), cd: 9, min: 70, max: 255, speed: 500, dmg: 2, stun: 0.8, knock: 280 },
    { id: 'stomp', name: L('Mise à la terre', 'Grounded'), cd: 11, radius: 140, dmg: 1.2, stun: 1, knock: 240 },
    { id: 'overcharge', name: L('Surrégime', 'Overdrive'), cd: 14, haste: 0.5, dmg: 0.2, dur: 5, self: 0.04 },
  ],
  technique: { id: 'laststand', name: L('Éteindre, rallumer', 'Off and On Again'), hp: 0.4 },
  look: {
    rig: 'brute', scale: 1.5,
    prompt: 'Broad-shouldered boxing robot with a dented steel and brass barrel torso, small square head with one cracked lamp eye and a stubborn metal jaw, two enormous piston-driven iron fists bigger than its chest, steam puffing from the elbows, heavy boots, guard up with the right fist cocked back, team-colored boxing shorts and championship belt.',
  },
});

export const MACHINES: UnitDef[] = [...STONE_AGE, ...ANTIQUITY, ...MIDDLE_AGES, ...GUNPOWDER_AGE, ...MODERN_AGE, ...FUTURE_AGE, CHAMPION];

/* ───────────────────────── Invocations ───────────────────────── */

/** Ids libres, préfixés par la race. Leurs statistiques suivent l'âge du propriétaire. */
export const MACHINES_SUMMONS: UnitDef[] = [
  // Pouvoir « Livraison Colosse » : une tourelle à pattes, très blindée, qui avance à peine.
  machine({
    id: 'machines_sentinel', age: 0, role: 'summon', name: L('Sentinelle Colosse', 'Colossus Sentinel'),
    flavor: L('Livrée montée. La notice est dessous.', 'Delivered assembled. The manual is underneath it.'),
    tune: { hp: 9, armor: 6, radius: 2.4, speed: 0.12, dmg: 1.5 }, armorType: 'plate', tags: ['large'],
    weapon: { kind: 'projectile', fx: 'bullet', type: 'pierce', range: 420, cooldown: 0.5, windup: 0.12, projSpeed: 900, pen: 2, burst: 2, burstDelay: 0.1 },
    look: {
      rig: 'mech', scale: 1.9,
      prompt: 'Squat armored sentry robot dropped from the sky, four stubby hydraulic legs dug into cracked ground, rounded gunmetal turret body with hazard stripes, twin short cannons mounted on both sides, single wide red visor, torn parachute cords and a shipping crate plank still attached, immovable stance, team-colored painted armor plate on the front.',
    },
  }),
  machine({
    id: 'machines_drone', age: 4, role: 'summon', name: L('Abeille sans miel', 'Honeyless Bee'),
    flavor: L('Butine tout ce qui porte un casque.', 'Pollinates anything wearing a helmet.'),
    armorType: 'leather', dodge: 0.15, tune: { hp: 0.7, dmg: 0.7, radius: 0.75, speed: 1.3 },
    weapon: { kind: 'projectile', type: 'pierce', fx: 'dart', range: 130, cooldown: 0.9, windup: 0.2, dmg: 0.82, projSpeed: 700, knock: 0 },
    look: {
      rig: 'hover', scale: 0.55,
      prompt: 'Tiny round flying drone shaped like a chubby mechanical bee, black and brass striped body, two fast rotor wings, big glossy sensor eyes, thin needle gun as a stinger under the belly, little folded landing legs, grumpy buzzing attitude, team-colored painted tail segment glowing softly.',
    },
  }),
  machine({
    id: 'machines_attachment', age: 5, role: 'summon', name: L('Pièce jointe', 'Attachment'),
    flavor: L('Ne pas ouvrir. Elle s\'ouvre toute seule.', 'Do not open. It opens by itself.'),
    armorType: 'leather', tune: { hp: 1, radius: 0.9, speed: 1.3 },
    weapon: { type: 'blunt', fx: 'claw' },
    skills: [{ id: 'deathblast', name: L('Contenu suspect', 'Suspicious Content'), radius: 85, dmg: 0.6, type: 'explosive' }],
    look: {
      rig: 'mech', scale: 0.7,
      prompt: 'Small square crab robot shaped like a white parcel box on four nervous metal legs, large metal paperclip bent over its back, one blinking red light as an eye, lid half open showing a glowing round charge inside, running forward eagerly with raised pincers, team-colored packing ribbon tied around the box.',
    },
  }),
];
