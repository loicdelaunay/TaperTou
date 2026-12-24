import type { LText, UnitDef } from '../../types';
import { unit, type UnitSpec } from '../templates';

/**
 * LES REFROIDIS : nombreux, bon marché, ils se relèvent une fois sur quatre et volent un peu de vie (traits de race).
 * Humour pince-sans-rire : la mort est une formalité, les vivants en font toute une histoire.
 *
 * Lecture des fiches : `weapon.dmg` compense la cadence, les rafales et le nombre de cibles touchées, pour rester
 * près des dégâts par seconde du gabarit ; `tune` règle ensuite le budget de l'unité, plus bas quand ses
 * compétences sont fortes, plus haut quand son type de dégâts est mal servi à son âge.
 * L'armure « shield » est celle des spectres : les lames et les balles passent mal, l'énergie passe très bien.
 */
const L = (fr: string, en: string): LText => ({ fr, en });
const undead = (s: Omit<UnitSpec, 'race'>): UnitDef => unit({ ...s, race: 'undead' });

/* ───────────────────────── Préhistoire : fossiles animés ───────────────────────── */

const STONE_AGE: UnitDef[] = [
  undead({
    age: 0, role: 'melee', name: L('Sac d\'os', 'Bag of Bones'),
    flavor: L('Il n\'a que la peau sur les os. Moins la peau.', 'All skin and bones. Minus the skin.'),
    armorType: 'mail', tune: { hp: 0.65, dmg: 0.75, cost: 0.92, train: 0.9 },
    weapon: { type: 'blunt', fx: 'club' },
    skills: [{ id: 'dodge', name: L('Entre les côtes', 'Between the Ribs'), chance: 0.12 }],
    technique: { id: 'bash', name: L('Huile de coude', 'Elbow Grease'), cd: 8, dmg: 1.5, stun: 0.9 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Scrawny prehistoric skeleton with a heavy brow skull and a loose grin, yellowed cracked bones held together by dried sinew, nothing inside the wide open ribcage, scraps of fur around the hips, thick femur club raised in the right hand, left hand missing two fingers, hunched eager stance, team-colored cloth strip tied around the skull.',
    },
  }),
  undead({
    age: 0, role: 'ranged', name: L('Joueur d\'osselets', 'Knucklebone Player'),
    flavor: L('Il joue avec ses os. Bientôt avec les vôtres.', 'Plays with his own bones. Would like to try yours.'),
    armorType: 'leather', tune: { hp: 0.9, dmg: 0.96 },
    weapon: { type: 'pierce', fx: 'bone', range: 285, projSpeed: 540 },
    melee: { fx: 'club' },
    skills: [{ id: 'grenade', name: L('Œuf pas frais', 'Vintage Egg'), cd: 11, range: 300, dmg: 0.5, radius: 54, type: 'explosive', fx: 'grenade', effect: 'poison', dur: 3, p: 0.08 }],
    technique: { id: 'volley', name: L('Partie d\'osselets', 'Roll the Bones'), cd: 10, count: 5, dmg: 0.5 },
    look: {
      rig: 'biped', scale: 0.95,
      prompt: 'Skinny fossil caveman skeleton missing half of its own ribs, gambler\'s squint in hollow glowing eye sockets, leather pouch full of small bones at the hip, right arm winding up to throw a sharp shin bone, left hand juggling three knucklebones, one leg replaced by a stick, team-colored fur scarf around the neck.',
    },
  }),
  undead({
    age: 0, role: 'heavy', name: L('Os des cavernes', 'Cave Bare'),
    flavor: L('C\'était un ours. Il a perdu deux lettres et la fourrure.', 'Used to be a cave bear. Now it\'s just bare.'),
    armorType: 'plate', tune: { hp: 0.88, dmg: 0.94 },
    weapon: { type: 'slash', fx: 'claw', cooldown: 1.3, windup: 0.4, dmg: 0.81, knock: 60 },
    skills: [{ id: 'bash', name: L('Câlin d\'ours', 'Bear Hug'), cd: 7, dmg: 2.8, stun: 1.5 }],
    technique: { id: 'rage', name: L('Réveillé trop tôt', 'Woken Too Early'), dmg: 0.8, haste: 0.5 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Huge cave bear skeleton standing upright on its hind legs, massive fossilized gray bones with moss and rock fused into the shoulders, broad skull with worn fangs and tiny blue flames in the sockets, long curved claws on both open paws ready to hug, last tufts of brown fur, team-colored torn hide around the waist.',
    },
  }),
  undead({
    age: 0, role: 'fast', name: L('Chat à neuf morts', 'Cat of Nine Deaths'),
    flavor: L('Neuf vies, neuf morts. Il attaque la dixième.', 'Used up all nine lives. Nobody told the cat.'),
    armorType: 'leather', tune: { hp: 0.61, dmg: 0.68 },
    weapon: { type: 'pierce', fx: 'bite', knock: 40 },
    skills: [{ id: 'reanimate', name: L('Dixième vie', 'Tenth Life'), chance: 0.5, hp: 0.5 }],
    technique: { id: 'leap', name: L('Retombe sur ses pattes', 'Lands on Its Feet'), cd: 8, min: 70, max: 240, dmg: 1.5, radius: 48, stun: 0.3 },
    look: {
      rig: 'beast', scale: 1.05,
      prompt: 'Lean saber-toothed cat skeleton mid-prowl, long curved fangs, arched spine with rattling vertebrae, crooked tail bones, patched mismatched ribs and one wrong-sized leg from another animal, pale green glow inside the skull, nine scratch marks carved on its shoulder blade, sly bored look, team-colored collar with a small stone bell.',
    },
  }),
  undead({
    age: 0, role: 'special', name: L('Chaman os-culte', 'Spare-Rib Shaman'),
    flavor: L('Un os en moins ? Il en retrouve toujours un.', 'Missing a bone? He always has a spare.'),
    armorType: 'leather', tune: { hp: 0.9, dmg: 0.94 },
    weapon: { type: 'energy', fx: 'soul' },
    skills: [{ id: 'raise', name: L('Debout les morts !', 'Up and At \'Em'), cd: 11, radius: 260, count: 2, unit: 'undead_risen', life: 16 }],
    technique: { id: 'heal', name: L('Colle d\'os', 'Bone Glue'), cd: 9, range: 290, amount: 0.18, count: 2 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Stooped skeletal shaman under a big moth-eaten animal hide, deer antlers on a painted skull mask, necklace of teeth, spare ribs and small bones hanging from the belt, tall staff topped with a glowing green fish skeleton in the right hand, left hand beckoning something out of the ground, team-colored hide cloak.',
    },
  }),
  undead({
    age: 0, role: 'giant', name: L('Pièce de musée', 'Museum Piece'),
    flavor: L('Prière de ne pas toucher. Elle, elle a le droit.', 'Please do not touch the exhibit. It touches back.'),
    armorType: 'plate', tune: { hp: 0.85, dmg: 0.88 },
    weapon: { type: 'blunt', fx: 'stomp' },
    skills: [
      { id: 'cleave', name: L('Visite guidée', 'Guided Tour'), cd: 9, dmg: 0.7, radius: 120 },
      { id: 'dread', name: L('Silence dans la galerie', 'Quiet, Please'), radius: 170, weak: 0.1 },
    ],
    technique: { id: 'stomp', name: L('Fin de l\'exposition', 'Exhibit Closed'), cd: 11, radius: 160, dmg: 0.9, stun: 1.1, knock: 220 },
    look: {
      rig: 'beast', scale: 2.8,
      prompt: 'Gigantic long-necked dinosaur skeleton walking out of an exhibition, polished brown fossil bones held by iron support rods and screws, small skull with a haughty expression, broken display plinth still stuck to one foot, velvet rope dragging from the tail, dust falling from the ribs, team-colored museum banner draped over its back.',
    },
  }),
];

/* ───────────────────────── Antiquité : momies et scarabées ───────────────────────── */

const ANTIQUITY: UnitDef[] = [
  undead({
    age: 1, role: 'melee', name: L('Momie emballée', 'Wrap Artist'),
    flavor: L('Emballée à l\'idée de vous rencontrer.', 'Gift-wrapped. The gift is a beating.'),
    armorType: 'leather', tune: { hp: 0.84, dmg: 0.83 },
    weapon: { type: 'slash', fx: 'sword' },
    skills: [{ id: 'cleave', name: L('Déballage', 'Unboxing'), cd: 8, dmg: 1.4, radius: 72 }],
    technique: { id: 'dread', name: L('Malédiction ancestrale', 'Family Curse'), radius: 110, weak: 0.14 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Lanky mummy wrapped in neat cream linen bandages tied with a big gift-like bow on its head, one glowing turquoise eye between the strips, dry brown toes sticking out, curved bronze sickle sword in the right hand, loose bandages whirling around the left arm like streamers, enthusiastic pose, team-colored linen loincloth.',
    },
  }),
  undead({
    age: 1, role: 'ranged', name: L('Donneur d\'organes', 'Organ Donor'),
    flavor: L('Il lance son foie. Il ne s\'en servait plus.', 'Throws his own liver. He wasn\'t using it.'),
    armorType: 'flesh', tune: { hp: 0.8, dmg: 0.84 },
    weapon: { kind: 'lob', type: 'explosive', fx: 'poison', range: 300, minRange: 60, cooldown: 1.9, windup: 0.45, dmg: 0.9, projSpeed: 400, splash: 32, knock: 40 },
    melee: { fx: 'fist' },
    skills: [{ id: 'grenade', name: L('Estomac noué', 'Knotted Stomach'), cd: 11, range: 300, dmg: 0.3, radius: 65, type: 'blunt', fx: 'acid', effect: 'slow', dur: 3, p: 0.35 }],
    technique: { id: 'cloud', name: L('Crise de foie', 'Liver Delivery'), cd: 12, range: 300, radius: 90, dps: 0.4, dur: 4, effect: 'poison' },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Thin dusty mummy with an open empty chest cavity full of cobwebs, relaxed lopsided grin under loose bandages, leather harness carrying four painted clay funeral jars with animal-head lids, right arm swinging back to lob a jar leaking green fumes, left hand resting on its hollow belly, team-colored sash across the shoulders.',
    },
  }),
  undead({
    age: 1, role: 'heavy', name: L('Videur de pyramide', 'Pyramid Bouncer'),
    flavor: L('Vous n\'êtes pas sur la liste. Pas encore.', 'You\'re not on the list. Yet.'),
    armorType: 'plate', tune: { hp: 1.01, dmg: 0.94, speed: 0.95 },
    weapon: { type: 'blunt', fx: 'club', cooldown: 1.5, windup: 0.45, dmg: 0.94 },
    skills: [{ id: 'taunt', name: L('Soirée privée', 'Private Party'), cd: 11, radius: 150, dur: 3, armor: 0.9 }],
    technique: { id: 'bash', name: L('Dehors !', 'Out!'), cd: 8, dmg: 2.2, stun: 1.2 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Massive walking stone sarcophagus with thick bandaged arms and short legs poking out, painted gold and blue funeral mask face frowning like a nightclub bouncer, arms crossed over the lid, heavy bronze club hanging from the right wrist, dark shades painted over the mask eyes, team-colored velvet rope worn as a belt.',
    },
  }),
  undead({
    age: 1, role: 'fast', name: L('Scarabée de course', 'Racing Scarab'),
    flavor: L('Six pattes motrices, zéro airbag.', 'Six-leg drive. Zero airbags.'),
    armorType: 'mail', tags: ['mounted'], tune: { hp: 0.73, dmg: 0.76, speed: 1.05 },
    weapon: { type: 'pierce', fx: 'spear' },
    skills: [{ id: 'leap', name: L('Saut d\'obstacles', 'Hurdles'), cd: 9, min: 80, max: 250, dmg: 1.8, radius: 55, stun: 0.6 }],
    technique: { id: 'shell', name: L('Carapace cirée', 'Waxed Shell'), ricochet: 0.18, reduce: 0.35 },
    look: {
      rig: 'rider', scale: 1.35,
      prompt: 'Giant glossy scarab beetle galloping on six spiny legs, iridescent green-black shell patched with linen strips and a long curved horn in front, ridden by a tiny hunched mummy jockey with racing goggles and a short whip in the right hand, reins in the left, dust trail, team-colored saddle blanket and jockey cap.',
    },
  }),
  undead({
    age: 1, role: 'special', name: L('Embaumeur à domicile', 'House-Call Embalmer'),
    flavor: L('Il met du baume au cœur. Puis il range le cœur.', 'He\'ll warm your heart. Then he\'ll jar it.'),
    armorType: 'leather', tags: ['support'], tune: { hp: 1.05, dmg: 1.11 },
    weapon: { type: 'pierce', fx: 'dart', range: 220, projSpeed: 620 },
    skills: [{ id: 'heal', name: L('Baume au cœur', 'Under Wraps'), cd: 7, range: 280, amount: 0.13, count: 3 }],
    technique: { id: 'net', name: L('Bande-annonce', 'That\'s a Wrap'), cd: 8, range: 270, dur: 2 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Dignified elderly mummy in a clean linen apron, small round copper spectacles on a dried smiling face, tool belt of bandage rolls and balm pots, long bronze embalming needle in the right hand, steaming jar of glowing turquoise balm in the left, gentle house-call doctor posture with a wicker bag, team-colored shawl over the shoulders.',
    },
  }),
  undead({
    age: 1, role: 'giant', name: L('Sphinx impatient', 'Impatient Sphinx'),
    flavor: L('Pose une énigme. N\'attend pas la réponse.', 'Asks a riddle. Doesn\'t wait for the answer.'),
    armorType: 'plate', tune: { hp: 0.89, dmg: 0.89 },
    weapon: { type: 'blunt', fx: 'claw', cooldown: 1.9, windup: 0.6, dmg: 0.86 },
    skills: [
      { id: 'leap', name: L('Temps écoulé !', 'Time\'s Up!'), cd: 11, min: 90, max: 260, dmg: 0.85, radius: 115, stun: 0.7 },
      { id: 'grenade', name: L('Question piège', 'Trick Question'), cd: 11, range: 330, dmg: 0.3, radius: 105, type: 'energy', fx: 'soul', effect: 'stun', dur: 1, p: 1 },
    ],
    technique: { id: 'cleave', name: L('Mauvaise réponse', 'Wrong Answer'), cd: 9, dmg: 1.2, radius: 130 },
    look: {
      rig: 'beast', scale: 2.7,
      prompt: 'Colossal crumbling sandstone sphinx walking like a grumpy cat, lion body wrapped in torn bandages, human stone face with a chipped nose and an impatient raised eyebrow, glowing turquoise eyes, huge cracked paws with claws, one paw tapping the ground, sand pouring from the joints, team-colored cloth headdress and wide collar.',
    },
  }),
];

/* ───────────────────────── Moyen Âge : squelettes en armure et liches ───────────────────────── */

const MIDDLE_AGES: UnitDef[] = [
  undead({
    age: 2, role: 'melee', name: L('Squelette en kit', 'Flat-Pack Skeleton'),
    flavor: L('Livré en 206 pièces. Il en reste toujours une.', 'Comes in 206 parts. There\'s always one left over.'),
    armorType: 'mail', tune: { hp: 0.97, dmg: 1.03 },
    weapon: { type: 'slash', fx: 'sword' },
    skills: [{ id: 'laststand', name: L('Pièce en trop', 'Leftover Part'), hp: 0.25 }],
    technique: { id: 'bleed', name: L('Vis qui dépasse', 'Loose Screw'), dps: 0.22, dur: 4 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Skeleton soldier in mismatched rusty medieval armor that clearly came in pieces, dented kettle helmet, one shoulder plate on backwards, an extra leftover bone tucked in the belt, nicked longsword in the right hand, round wooden shield with loose screws on the left arm, confident grin, team-colored torn tabard.',
    },
  }),
  undead({
    age: 2, role: 'ranged', name: L('Archer os-tensible', 'Bow Marrow'),
    flavor: L('Vise avec l\'orbite gauche. La droite est à louer.', 'Aims with the left socket. The right one is for rent.'),
    armorType: 'leather', tune: { hp: 1.03, dmg: 1.06 },
    weapon: { type: 'pierce', fx: 'arrow', range: 350, cooldown: 1.7, windup: 0.45, dmg: 1.17, projSpeed: 680 },
    melee: { type: 'slash', fx: 'claw' },
    skills: [{ id: 'aimed', name: L('Jusqu\'à la moelle', 'Straight to the Marrow'), cd: 11, dmg: 1.1, pen: 0.8 }],
    technique: { id: 'venom', name: L('Pointe moisie', 'Moldy Tip'), dps: 0.15, dur: 4 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Tall thin skeleton archer in a patched leather hood, drawing a longbow made from a giant curved rib, left eye socket glowing bright green, right socket boarded up with two tiny planks, quiver of moldy arrows at the hip, bowstring pulled by the right hand, arched tense spine, team-colored hooded cape.',
    },
  }),
  undead({
    age: 2, role: 'heavy', name: L('Casse-tête', 'Headbanger'),
    flavor: L('Il a perdu la tête. Elle lui sert de fléau.', 'Lost his head. Now swings it on a chain.'),
    armorType: 'plate', tune: { hp: 1.02, dmg: 1.04 },
    weapon: { type: 'blunt', fx: 'hammer', range: 42, cooldown: 1.8, windup: 0.55, dmg: 1.13 },
    skills: [{ id: 'cleave', name: L('La tête qui tourne', 'Head Spin'), cd: 9, dmg: 1, radius: 92 }],
    technique: { id: 'execute', name: L('Perdre la tête', 'Heads Will Roll'), cd: 9, threshold: 0.28 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Huge headless knight in heavy blackened plate armor, empty gorget with a wisp of blue flame where the neck should be, right gauntlet swinging a long chain with his own helmeted skull at the end, the skull laughing, left hand feeling around for something, worn team-colored surcoat and short ragged cape.',
    },
  }),
  undead({
    age: 2, role: 'fast', name: L('Cheval de retour', 'Dead Horse Rider'),
    flavor: L('Le cheval est mort aussi. Depuis, ils s\'entendent bien.', 'Go on, beat the dead horse. It beats back.'),
    armorType: 'mail', tags: ['mounted'], tune: { hp: 1.04, dmg: 1.06 },
    weapon: { type: 'pierce', fx: 'spear', range: 38, cooldown: 1.05, windup: 0.3, dmg: 1.1 },
    skills: [{ id: 'charge', name: L('Au galop, au tombeau', 'Gallop to the Grave'), cd: 9, min: 80, max: 255, speed: 520, dmg: 2.1, stun: 0.4, knock: 200 }],
    technique: { id: 'dread', name: L('Ça sent l\'écurie', 'Stable Smell'), radius: 110, weak: 0.15 },
    look: {
      rig: 'rider', scale: 1.4,
      prompt: 'Skeletal warhorse galloping with exposed ribs and glowing green hooves, rusty horse armor on the skull, ragged tail, ridden by a thin skeleton knight leaning forward in a dented closed helmet with a broken feather, long splintered lance couched under the right arm, reins in the left hand, both grinning together, team-colored torn horse cloth.',
    },
  }),
  undead({
    age: 2, role: 'special', name: L('Liche-bottes', 'Bootlich'),
    flavor: L('Relève les morts. Jamais les erreurs du chef.', 'Raises the dead. Never raises an objection.'),
    armorType: 'shield', tune: { hp: 1.05, dmg: 1.02 },
    weapon: { type: 'energy', fx: 'soul', range: 285 },
    melee: { fx: 'club' },
    skills: [{ id: 'raise', name: L('Relève de la garde', 'Rise and Grind'), cd: 11, radius: 270, count: 2, unit: 'undead_risen', life: 15 }],
    technique: { id: 'drain', name: L('Avantages en nature', 'Fringe Benefits'), cd: 8, range: 260, dmg: 2, heal: 0.8 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Gaunt servile lich bowing low with clasped bony hands, flattering smile on a long skull, small crooked gold crown, dusty purple velvet courtier robe with a huge lace collar, twisted staff with a glowing green skull in the right hand, boot-polishing rag in the left, team-colored sash and robe lining.',
    },
  }),
  undead({
    age: 2, role: 'giant', name: L('Dragon à jeun', 'Fasting Dragon'),
    flavor: L('N\'a rien mangé depuis 400 ans. Ça se voit.', 'Hasn\'t eaten in 400 years. It shows.'),
    armorType: 'mail', tune: { hp: 0.98, dmg: 0.92 },
    weapon: { kind: 'cone', type: 'energy', fx: 'soul', range: 120, cooldown: 1.7, windup: 0.55, dmg: 0.6, knock: 60, structMul: 2 },
    skills: [
      { id: 'barrage', name: L('Remontées acides', 'Acid Reflux'), cd: 13, range: 420, count: 6, dmg: 0.32, radius: 60, fx: 'acid' },
      { id: 'grenade', name: L('Ventre qui gargouille', 'Rumbling Stomach'), cd: 12, range: 240, dmg: 0.2, radius: 135, type: 'energy', fx: 'soul', effect: 'fear', dur: 1.4, p: 1 },
    ],
    technique: { id: 'rage', name: L('Hypoglycémie', 'Hangry'), dmg: 0.6, haste: 0.4 },
    look: {
      rig: 'beast', scale: 2.8,
      prompt: 'Enormous starving skeletal dragon walking on four bony legs, empty stomach cage under a long crooked spine, torn useless wing membranes, sagging jaw dripping glowing green acid, sunken blue flame eyes staring with hunger, empty knight helmets rattling between its teeth, team-colored ragged napkin tied around its neck.',
    },
  }),
];

/* ───────────────────────── Âge de la poudre : pirates fantômes et peste ───────────────────────── */

const GUNPOWDER_AGE: UnitDef[] = [
  undead({
    age: 3, role: 'melee', name: L('Pirate transparent', 'Transparent Pirate'),
    flavor: L('Très transparent sur ses intentions.', 'Very transparent about his intentions.'),
    armorType: 'shield', tune: { hp: 1.06, dmg: 1.09 },
    weapon: { type: 'slash', fx: 'sword' },
    skills: [{ id: 'dodge', name: L('Ça passe au travers', 'Right Through Him'), chance: 0.2 }],
    technique: { id: 'blink', name: L('À travers la cloison', 'Through the Bulkhead'), cd: 11, range: 220, dmg: 1.2 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Translucent teal ghost pirate, visible coins and a small fish floating inside his see-through body, legs fading into mist, wide tricorn hat, grinning gaunt face with a spectral eyepatch, curved cutlass in the right hand, left hand open to show he hides nothing, tattered long coat, solid bright team-colored waist sash and bandana.',
    },
  }),
  undead({
    age: 3, role: 'ranged', name: L('Habitué du casse-pipe', 'Working Stiff'),
    flavor: L('Il a cassé sa pipe. Il l\'a recollée.', 'Great aim. No pulse. Very long smoke breaks.'),
    armorType: 'leather', tune: { hp: 1.06, dmg: 1.12 },
    weapon: { type: 'pierce', fx: 'musket', range: 375, cooldown: 2.1, windup: 0.5, dmg: 1.45, pen: 1.15, projSpeed: 950, knock: 50 },
    melee: { fx: 'club' },
    skills: [{ id: 'smoke', name: L('Poudre d\'escampette', 'Smoke Break'), cd: 13, radius: 260, dodge: 0.2, dur: 4 }],
    technique: { id: 'aimed', name: L('Tir posthume', 'Parting Shot'), cd: 11, dmg: 1.2, pen: 0.7 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Lazy skeleton musketeer leaning on one hip, battered wide-brimmed hat with a drooping feather, unbuttoned moth-eaten uniform coat, broken clay pipe patched with string smoking between his teeth, very long flintlock musket aimed lazily with the right hand on the trigger, left hand holding the barrel, powder horn at the belt, team-colored coat cuffs and sash.',
    },
  }),
  undead({
    age: 3, role: 'heavy', name: L('Vieux loup de mort', 'Dead in the Water'),
    flavor: L('Il a du coffre. Il chante fort et cogne avec.', 'Drowned years ago. Still won\'t stop singing.'),
    armorType: 'plate', tune: { hp: 1.19, dmg: 1.19 },
    weapon: { type: 'blunt', fx: 'hammer', cooldown: 1.9, windup: 0.6, dmg: 1.19, knock: 90 },
    skills: [{ id: 'aura', name: L('Chant de marins', 'Sea Shanty'), radius: 150, dmg: 0.06, haste: 0.08 }],
    technique: { id: 'bash', name: L('Coffre-fort', 'Chest Bump'), cd: 8, dmg: 1.5, stun: 1.2 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Big drowned sailor with swollen blue-green skin covered in barnacles and mussels, seaweed beard, mouth wide open singing, brass diving collar, torn striped shirt stretched over a huge belly, heavy iron-bound treasure chest raised in both hands above the right shoulder like a club, coins and seawater spilling out, team-colored knitted cap and belt.',
    },
  }),
  undead({
    age: 3, role: 'fast', name: L('Rat-de-marée', 'The Rat Race'),
    flavor: L('La mer monte. Elle a des dents.', 'Everybody\'s in it. Nobody wins.'),
    armorType: 'flesh', dodge: 0.14, tune: { hp: 1.1, dmg: 1.19 },
    weapon: { type: 'pierce', fx: 'bite', cooldown: 0.6, windup: 0.18, dmg: 0.63, knock: 15 },
    skills: [{ id: 'venom', name: L('La peste ou le choléra', 'Pick Your Plague'), dps: 0.24, dur: 4 }],
    technique: { id: 'frenzy', name: L('Grande marée', 'Spring Tide'), haste: 0.4, dur: 4 },
    look: {
      rig: 'beast', scale: 1.15,
      prompt: 'Rolling wave made of dozens of plague rats piled on each other, red eyes and yellow teeth everywhere, greasy gray fur with bald green patches, tails curling like sea foam, the biggest rat surfing on top with a tiny pirate hat, front rats leaping forward, team-colored rags and scarves tied on several rats.',
    },
  }),
  undead({
    age: 3, role: 'special', name: L('Docteur Peste-Soit', 'Dr. Get-Worse-Soon'),
    flavor: L('Un nuage matin, midi et mort.', 'Take two clouds and don\'t call me in the morning.'),
    armorType: 'leather', tune: { hp: 0.75, dmg: 0.72 },
    weapon: { kind: 'lob', type: 'explosive', fx: 'acid', range: 290, minRange: 50, projSpeed: 430, splash: 36, dmg: 0.95 },
    skills: [{ id: 'cloud', name: L('Ordonnance illisible', 'Illegible Prescription'), cd: 10, range: 290, radius: 95, dps: 0.6, dur: 5, effect: 'poison' }],
    technique: { id: 'heal', name: L('Remède de cheval', 'Kill-or-Cure'), cd: 9, range: 300, amount: 0.18, count: 2 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Tall plague doctor in a long waxed black coat, leather beak mask with round green glass lenses, wide flat hat, belt of corked flasks and a giant syringe, right hand holding up a bubbling flask of yellow-green gas, left skeletal hand scribbling on a long medical scroll, hunched cheerful posture, team-colored coat lining and scarf.',
    },
  }),
  undead({
    age: 3, role: 'giant', name: L('Kraken avarié', 'Expired Kraken'),
    flavor: L('Servi dans son encre. Avec votre équipage.', 'Served in its own ink. With a side of you.'),
    armorType: 'leather', tune: { hp: 1.37, dmg: 1.33 },
    weapon: { type: 'blunt', fx: 'whip', range: 84, cooldown: 1.7, windup: 0.55, dmg: 0.77, splash: 84, knock: 180 },
    skills: [
      { id: 'cleave', name: L('Bras dessus, bras dessous', 'Arms Race'), cd: 9, dmg: 1.1, radius: 140 },
      { id: 'smoke', name: L('Encre sympathique', 'Invisible Ink'), cd: 13, radius: 220, dodge: 0.28, dur: 4 },
    ],
    technique: { id: 'regen', name: L('Ça repousse', 'It Grows Back'), rate: 0.012 },
    look: {
      rig: 'beast', scale: 2.8,
      prompt: 'Colossal undead kraken walking on thick rotting purple tentacles, patchy translucent skin showing bones and shipwreck debris, one huge milky eye and one sewn shut, tiny captain hat on the enormous head, rusty cutlasses, an oar and a lantern gripped in the raised front tentacles, black ink dripping, team-colored torn sail knotted around the head like a bandana.',
    },
  }),
];

/* ───────────────────────── Âge moderne : zombies soldats ───────────────────────── */

const MODERN_AGE: UnitDef[] = [
  undead({
    age: 4, role: 'melee', name: L('Zombie à bout de bras', 'Unarmed Zombie'),
    flavor: L('Il a perdu un bras. Il a gagné une matraque.', 'Lost an arm. Found a weapon.'),
    armorType: 'flesh', tune: { hp: 1.18, dmg: 1.19 },
    weapon: { type: 'blunt', fx: 'club', cooldown: 1.1, windup: 0.32, dmg: 1.1 },
    skills: [{ id: 'bash', name: L('Coup de main', 'Lending a Hand'), cd: 8, dmg: 1.7, stun: 1 }],
    technique: { id: 'parry', name: L('Bras de fer', 'At Arm\'s Length'), chance: 0.24, counter: 1.1 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Goofy zombie infantryman with gray-green skin and a crooked steel helmet, torn olive uniform with an empty flapping left sleeve, his own torn-off left arm held like a club in the right hand with the fingers still waving, tongue hanging out, proud lopsided stance, boots on the wrong feet, team-colored neck scarf and armband.',
    },
  }),
  undead({
    age: 4, role: 'ranged', name: L('Engagé à vie', 'Lifetime Enlistee'),
    flavor: L('Le contrat disait « à vie ». L\'armée a insisté.', 'Signed up for life. The army wanted more.'),
    armorType: 'leather', tune: { hp: 0.89, dmg: 0.95 },
    weapon: { type: 'pierce', fx: 'bullet', range: 405, cooldown: 1.6, windup: 0.35, dmg: 0.37, burst: 3, burstDelay: 0.1, projSpeed: 1100, knock: 8 },
    melee: { fx: 'club' },
    skills: [{ id: 'grenade', name: L('Cadeau de départ', 'Parting Gift'), cd: 12, range: 380, dmg: 2, radius: 70, type: 'explosive', fx: 'grenade' }],
    technique: { id: 'laststand', name: L('Tacite reconduction', 'Auto-Renewal'), hp: 0.35 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Exhausted zombie soldier with sunken eyes and a stitched jaw, oversized steel helmet, faded khaki combat jacket covered in old service medals and bullet holes, worn assault rifle with a grenade launcher tube held in both hands, right finger on the trigger, long rolled contract sticking out of a pocket, slouching march, team-colored shoulder patches and scarf.',
    },
  }),
  undead({
    age: 4, role: 'heavy', name: L('Démineur malchanceux', 'Unlucky Bomb Tech'),
    flavor: L('Il a coupé le fil rouge. C\'était le bleu.', 'Cut the red wire. It was the blue one.'),
    armorType: 'plate',
    tune: { hp: 1.4, dmg: 1.5 },
    weapon: { type: 'slash', fx: 'claw' },
    skills: [{ id: 'deathblast', name: L('Erreur de fil', 'Wrong Wire'), radius: 115, dmg: 0.3, type: 'explosive' }],
    technique: { id: 'shell', name: L('Combinaison rembourrée', 'Padded Suit'), ricochet: 0.15, reduce: 0.4 },
    look: {
      rig: 'brute', scale: 1.35,
      prompt: 'Bulky zombie in an oversized padded bomb disposal suit, thick olive armor plates, huge collar, cracked round visor showing a worried green face, giant red-handled wire cutters snapping open in the right hand, ticking bundle with two dangling wires strapped to the chest, left hand crossing its fingers, singed patches, team-colored painted chest plate.',
    },
  }),
  undead({
    age: 4, role: 'fast', name: L('Urgence dépassée', 'ICU Later'),
    flavor: L('Patient décédé. Brancardier aussi. Ils gardent le rythme.', 'Patient deceased. Orderly deceased. Still on schedule.'),
    armorType: 'leather', tags: ['mounted'], tune: { hp: 1.06, dmg: 1.1 },
    weapon: { type: 'pierce', fx: 'spear', range: 36 },
    skills: [{ id: 'charge', name: L('Dégagez le couloir !', 'Clear the Hallway!'), cd: 9, min: 80, max: 255, speed: 540, dmg: 2.1, stun: 0.4, knock: 220 }],
    technique: { id: 'venom', name: L('Perfusion douteuse', 'Dubious Drip'), dps: 0.26, dur: 4 },
    look: {
      rig: 'vehicle', scale: 1.35,
      prompt: 'Runaway hospital stretcher on squeaky wheels, zombie patient in a flapping gown sitting upright on it and holding a long metal drip stand like a lance in the right hand, left hand gripping the rail, second zombie orderly in green scrubs pushing from behind at full sprint, papers flying, team-colored blanket streaming over the side.',
    },
  }),
  undead({
    age: 4, role: 'special', name: L('Sergent recruteur', 'Recruiting Sergeant'),
    flavor: L('Il recrute chez l\'ennemi. Juste après.', 'Recruits from the enemy. Slightly after.'),
    armorType: 'leather', tune: { hp: 1.37, dmg: 1.36 },
    weapon: { type: 'pierce', fx: 'bullet', range: 280, cooldown: 1.2, windup: 0.3, dmg: 0.75, projSpeed: 1000 },
    melee: { fx: 'fist' },
    skills: [{ id: 'raise', name: L('Levée en masse', 'Mass Enlistment'), cd: 14, radius: 290, count: 3, unit: 'undead_risen', life: 13 }],
    technique: { id: 'warcry', name: L('Garde à vous !', 'Ten-Hut!'), cd: 12, radius: 250, dmg: 0.12, haste: 0.18, dur: 6 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Stern zombie drill sergeant with a flat-brimmed campaign hat, thick gray mustache on a rotting green face, mouth wide open shouting, crisp but moldy dress uniform with rows of medals, old service pistol in the right hand, left hand holding out a clipboard and pen toward the ground, team-colored sash across the chest.',
    },
  }),
  undead({
    age: 4, role: 'giant', name: L('Esprit de corps', 'Esprit de Corpse'),
    flavor: L('Toute la section, en un seul morceau.', 'The whole platoon, in one piece.'),
    armorType: 'flesh', tune: { hp: 1.55, dmg: 1.41 },
    weapon: { type: 'blunt', fx: 'fist', cooldown: 2, windup: 0.65, dmg: 0.91 },
    skills: [
      { id: 'stomp', name: L('Rompez les rangs !', 'Dismissed!'), cd: 11, radius: 160, dmg: 0.9, stun: 1.1, knock: 240 },
      { id: 'regen', name: L('Travail d\'équipe', 'Teamwork'), rate: 0.009 },
    ],
    technique: { id: 'leap', name: L('Parachute en option', 'Parachute Optional'), cd: 12, min: 90, max: 260, dmg: 0.9, radius: 125, stun: 0.7 },
    look: {
      rig: 'brute', scale: 2.7,
      prompt: 'Gigantic hunched zombie abomination sewn together from a whole platoon, several helmeted heads arguing on the shoulders, thick patchwork arms of mixed green and gray skin in different uniform sleeves, big crude stitches, dog tags jingling, enormous right fist dragging on the ground, left hand saluting, team-colored regimental flag tied around the waist.',
    },
  }),
];

/* ───────────────────────── Âge futuriste : cyber-liches, néons et spectres ───────────────────────── */

const FUTURE_AGE: UnitDef[] = [
  undead({
    age: 5, role: 'melee', name: L('Revenant minimum garanti', 'Guaranteed Return'),
    flavor: L('Versé tous les mois, et chaque fois qu\'on le tue.', 'The only investment that always comes back.'),
    armorType: 'shield', tune: { hp: 1.1, dmg: 1.23 },
    weapon: { type: 'energy', fx: 'sword' },
    skills: [{ id: 'reanimate', name: L('Intérêts composés', 'Compound Interest'), chance: 0.55, hp: 0.5 }],
    technique: { id: 'dodge', name: L('Fonds volatils', 'Volatile Assets'), chance: 0.15 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Glitchy neon ghost in a sharp business suit made of flickering violet and cyan light, hollow smiling face with coin-shaped glowing eyes, lower body dissolving into pixels, humming energy short sword in the right hand, spectral briefcase in the left, caught halfway through fading back into place, solid bright team-colored necktie and shoulder lines.',
    },
  }),
  undead({
    age: 5, role: 'ranged', name: L('Spectre lumineux', 'Visible Spectre'),
    flavor: L('Visible à l\'œil nu. Pas longtemps.', 'Visible to the naked eye. Briefly.'),
    armorType: 'shield', tune: { hp: 0.84, dmg: 0.57 },
    weapon: { kind: 'beam', type: 'energy', fx: 'laser', range: 440, cooldown: 1.6, windup: 0.4, dmg: 1.1, projSpeed: 1000, knock: 0 },
    melee: { type: 'energy', fx: 'claw' },
    skills: [{ id: 'volley', name: L('Décomposition spectrale', 'Prism Break'), cd: 11, count: 7, dmg: 0.28 }],
    technique: { id: 'mark', name: L('Coup de surligneur', 'Highlighter'), cd: 10, range: 420, amp: 0.32, dur: 6 },
    look: {
      rig: 'hover', scale: 1.05,
      prompt: 'Slender floating specter made of layered bands of rainbow light, smooth dark hood with a single prism-shaped eye, thin long arms, sleek laser rifle with a glass prism barrel in the right hand supported by the left, tail of light instead of legs, calm distant attitude, solid team-colored scarf with glowing edges.',
    },
  }),
  undead({
    age: 5, role: 'heavy', name: L('Tombe en panne', 'Tomb It May Concern'),
    flavor: L('Essayez de l\'enterrer, puis de la déterrer.', 'Have you tried burying it and digging it up again?'),
    armorType: 'plate', tune: { hp: 1.41, dmg: 1.47 },
    weapon: { type: 'blunt', fx: 'hammer' },
    skills: [{ id: 'stomp', name: L('Minute de silence', 'Moment of Silence'), cd: 9, radius: 135, dmg: 1.3, stun: 1.4, knock: 80 }],
    technique: { id: 'bash', name: L('Ci-gît : vous', 'Here Lies You'), cd: 8, dmg: 1.6, stun: 1 },
    look: {
      rig: 'brute', scale: 1.4,
      prompt: 'Hulking walking tombstone machine, massive cracked dark granite slab for a torso with flickering violet neon tubes and a small glitching screen showing a sad skull, sparks and loose cables, two big hydraulic stone arms with square fists, pale zombie face peeking from a hatch at the base, wilted flowers on top, team-colored funeral ribbon across the slab.',
    },
  }),
  undead({
    age: 5, role: 'fast', name: L('Tombeau ouvert', 'Breakneck Hearse'),
    flavor: L('Roule à tombeau ouvert. C\'est de série.', 'Goes at breakneck speed. The necks are yours.'),
    armorType: 'mail', tags: ['mounted'], tune: { hp: 1.11, dmg: 1.19, speed: 1.05 },
    weapon: { type: 'pierce', fx: 'spear', range: 34, knock: 110 },
    skills: [
      { id: 'charge', name: L('Excès de vitesse', 'Speeding Violation'), cd: 10, min: 80, max: 255, speed: 620, dmg: 2.1, stun: 0.3, knock: 200 },
      { id: 'trample', name: L('Cortège funèbre', 'Funeral Procession'), dmg: 0.6, knock: 30 },
    ],
    technique: { id: 'execute', name: L('Dernier clou', 'Final Nail'), cd: 8, threshold: 0.35 },
    look: {
      rig: 'hover', scale: 1.35,
      prompt: 'Sleek open black coffin turned into a hovering racing speeder, violet neon strips along the polished wood, long chrome spike at the front, twin blue jet flames behind, piloted by a laughing skeleton lying back in dark sunglasses, right hand on a steering lever, left bony hand hanging out, team-colored satin lining and small flag.',
    },
  }),
  undead({
    age: 5, role: 'special', name: L('Liche en direct', 'Lich Streamer'),
    flavor: L('Likez, partagez, trépassez.', 'Like, share, expire.'),
    armorType: 'leather', tune: { hp: 0.95, dmg: 0.94 },
    weapon: { type: 'explosive', fx: 'plasma', range: 320, projSpeed: 640, splash: 34 },
    melee: { fx: 'fist' },
    skills: [{ id: 'summon', name: L('Nouveaux abonnés', 'New Followers'), cd: 10, unit: 'undead_follower', count: 3, max: 6, life: 16 }],
    technique: { id: 'emp', name: L('Coupure de réseau', 'Connection Lost'), cd: 12, range: 300, radius: 100, stun: 1.4, dmg: 0.9 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Skinny cyber-lich in an oversized hoodie over a ragged robe, skull with glowing cyan eyes and a neon jaw implant, headphones with a small microphone, floating ring light like a halo behind the head, camera drone shaped like a skull hovering nearby, right hand casting violet hologram sparks, left hand giving a thumbs up, team-colored hoodie.',
    },
  }),
  undead({
    age: 5, role: 'giant', name: L('Faucheuse-batteuse', 'Combine Reaper'),
    flavor: L('Elle récolte ce que vous avez semé. Et vous avec.', 'You reap what you sow. It reaps you.'),
    armorType: 'plate', tune: { hp: 1.38, dmg: 1.38 },
    weapon: { type: 'slash', fx: 'saw', range: 46, cooldown: 1.1, windup: 0.35, dmg: 0.6, splash: 85, knock: 90, structMul: 2.3 },
    skills: [
      { id: 'cleave', name: L('Moisson annuelle', 'Annual Harvest'), cd: 9, dmg: 1.8, radius: 135 },
      { id: 'barrage', name: L('Mise en bottes', 'Baling Out'), cd: 13, range: 440, count: 6, dmg: 0.5, radius: 70, fx: 'plasma' },
    ],
    technique: { id: 'lifesteal', name: L('Récolte bio', 'Certified Organic'), ratio: 0.24 },
    look: {
      rig: 'vehicle', scale: 2.8,
      prompt: 'Colossal black harvesting machine driven from the top by a hooded spectral reaper visible from the waist up, tall spiked wheels, wide front reel of spinning violet neon scythe blades, glowing exhaust pipes like organ tubes, bone-white cab shaped like a skull, giant scythe raised in the reaper\'s right hand, long team-colored hood and ragged cloak.',
    },
  }),
];

/* ───────────────────────── Champion ───────────────────────── */

const CHAMPION: UnitDef = undead({
  age: 0, role: 'champion', name: L('Le Comte Goutte', 'Count Drip'),
  flavor: L('Boit avec modération : une goutte à la fois.', 'Drinks responsibly. One drop at a time.'),
  armorType: 'leather', dodge: 0.12, tune: { hp: 1.59, dmg: 1.57 },
  weapon: { type: 'pierce', fx: 'sword', cooldown: 0.9, windup: 0.26, dmg: 0.82, pen: 1.1, knock: 70, splash: 30 },
  skills: [
    { id: 'drain', name: L('Compte-gouttes', 'Drop by Drop'), cd: 7, range: 230, dmg: 2.6, heal: 1.2 },
    { id: 'blink', name: L('Chauve qui peut !', 'Right Off the Bat'), cd: 10, range: 255, dmg: 2.2 },
    { id: 'summon', name: L('Chauves-souriantes', 'Fang Club'), cd: 13, unit: 'undead_bat', count: 3, max: 6, life: 12 },
  ],
  technique: { id: 'lifesteal', name: L('La dernière goutte', 'The Last Drop'), ratio: 0.22 },
  look: {
    rig: 'biped', scale: 1.5,
    prompt: 'Tall elegant vampire count with pale gray skin, slicked silver hair, pointed ears and a refined fanged smile, fitted black tailcoat with a high collar and white lace jabot, slim rapier in the right hand, small crystal dropper glass with a single red drop raised in the left, aristocratic straight posture, long cape with a team-colored lining.',
  },
});

export const UNDEAD: UnitDef[] = [...STONE_AGE, ...ANTIQUITY, ...MIDDLE_AGES, ...GUNPOWDER_AGE, ...MODERN_AGE, ...FUTURE_AGE, CHAMPION];

/* ───────────────────────── Invocations ───────────────────────── */

/** Ids libres, préfixés par la race. Leurs statistiques suivent l'âge du propriétaire. */
export const UNDEAD_SUMMONS: UnitDef[] = [
  // Pouvoir « Réveil des troupes » et compétences de relève, à tous les âges.
  undead({
    id: 'undead_risen', age: 0, role: 'summon', name: L('Relevé du matin', 'Early Riser'),
    flavor: L('Levé du mauvais pied. Ce n\'est même pas le sien.', 'Got up on the wrong foot. It isn\'t even his.'),
    look: {
      rig: 'biped', scale: 0.95,
      prompt: 'Crooked skeleton fresh out of the ground, clods of dirt and roots falling from its brown bones, sleepy half-lidded glow in the eye sockets, jaw hanging in a yawn, one foot clearly borrowed from someone else, both clawed hands reaching forward, worm on the skull, torn team-colored shroud hanging from the shoulders.',
    },
  }),
  undead({
    id: 'undead_bat', age: 0, role: 'summon', name: L('Chauve-souriante', 'Fang Club Member'),
    flavor: L('Toujours le sourire. Surtout les canines.', 'Big fan. Bigger fangs.'),
    dodge: 0.2, tune: { hp: 0.75, dmg: 0.9, radius: 0.75, speed: 1.3 },
    weapon: { type: 'pierce', fx: 'bite', cooldown: 0.8, windup: 0.22, dmg: 0.73, knock: 0 },
    skills: [{ id: 'lifesteal', name: L('Pompette', 'Tipsy'), ratio: 0.25 }],
    look: {
      rig: 'hover', scale: 0.6,
      prompt: 'Round fluffy black bat with a huge cheerful grin full of oversized white fangs, big pink ears, small sharp wings spread wide, tiny claws tucked in, bright yellow eyes full of admiration, slightly crooked monocle, caught in a playful dive, team-colored little bow tie around the neck.',
    },
  }),
  undead({
    id: 'undead_follower', age: 5, role: 'summon', name: L('Abonné fidèle', 'Loyal Follower'),
    flavor: L('Il a activé la cloche. Elle a sonné pour lui.', 'He hit the bell. The bell tolled.'),
    armorType: 'shield', tune: { hp: 0.95 },
    weapon: { type: 'energy', fx: 'claw' },
    look: {
      rig: 'biped', scale: 0.85,
      prompt: 'Small see-through hologram ghost of a devoted fan, flickering cyan silhouette with a skull face and star-shaped glowing eyes, faint scan lines, hood up, holding a glowing phone in the left hand and swinging a small energy blade with the right, running with excitement, solid team-colored headband and wristbands.',
    },
  }),
];
