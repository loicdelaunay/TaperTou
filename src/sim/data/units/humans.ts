import type { LText, UnitDef } from '../../types';
import { unit } from '../templates';

const L = (fr: string, en: string): LText => ({ fr, en });

/**
 * La Coalition : des touche-à-tout disciplinés. Un soignant presque à chaque âge, des orateurs et des
 * cantinières qui dopent la troupe, et la meilleure artillerie du jeu à partir du Moyen Âge.
 */
export const HUMANS: UnitDef[] = [
  /* ───────────── Préhistoire ───────────── */
  unit({
    race: 'humans', age: 0, role: 'melee',
    name: L('Cro-Cognon', 'Club Member'),
    flavor: L('Il a inventé la roue, puis la baffe. Il a gardé la baffe.', 'Membership is free. Leaving costs a few teeth.'),
    weapon: { type: 'blunt', fx: 'club', dmg: 1.1, cooldown: 1.15, windup: 0.36, knock: 55 },
    tune: { hp: 0.88, dmg: 0.81 },
    skills: [{ id: 'bash', name: L('Bosse de bienvenue', 'Welcome Bump'), cd: 9, dmg: 1.3, stun: 0.7 }],
    technique: { id: 'rage', name: L('Mauvais perdant', 'Sore Loser'), dmg: 0.35, haste: 0.25 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Stocky caveman with a huge jaw, bushy unibrow and wild tangled brown hair, barrel chest, short bowed legs and bare feet, wearing a spotted fur tunic tied with a team-colored woven sash, gripping an oversized knotty wooden club with both hands over his right shoulder, grinning with two missing teeth.',
    },
  }),
  unit({
    race: 'humans', age: 0, role: 'ranged',
    name: L('Jette-pierre', 'Stone Thrower'),
    flavor: L('Il s\'appelle Pierre. Il jette des pierres. Sa mère est fière.', 'Does not live in a glass house. He checked.'),
    tune: { hp: 1.12, dmg: 1.22 },
    weapon: { type: 'blunt', fx: 'stone', dmg: 0.96, range: 290, cooldown: 1.35, windup: 0.38, projSpeed: 560, knock: 24 },
    skills: [{
      id: 'grenade', name: L('Le gros caillou', 'The Big One'),
      cd: 13, range: 280, dmg: 0.8, radius: 42, type: 'blunt', fx: 'boulder', effect: 'stun', dur: 0.4,
    }],
    technique: { id: 'aimed', name: L('En plein front', 'Right Between the Eyes'), cd: 12, dmg: 1.2, pen: 0.8 },
    look: {
      rig: 'biped', scale: 0.92,
      prompt: 'Lanky young cave dweller with a long nose, freckles and a messy ponytail held by a small bone, short fur skirt, team-colored cloth headband and wrist wraps, right arm cocked far back to throw a fist-sized grey stone, left hand holding a leather pouch bulging with pebbles, one eye closed in concentration.',
    },
  }),
  unit({
    race: 'humans', age: 0, role: 'heavy',
    name: L('Néandertaquin', 'Neanderthug'),
    flavor: L('Il tire la langue, puis les oreilles, puis tout le reste.', 'Insults your mother, your cave, and your mother\'s cave.'),
    weapon: { fx: 'axe', cooldown: 1.65, windup: 0.52 },
    tune: { hp: 1.08, dmg: 1.03 },
    skills: [{ id: 'taunt', name: L('Nananère !', 'Neener Neener!'), cd: 10, radius: 150, dur: 2.5, armor: 3 }],
    technique: { id: 'bash', name: L('Doigt dans l\'œil', 'Poke in the Eye'), cd: 9, dmg: 1.3, stun: 1 },
    look: {
      rig: 'brute', scale: 1.28,
      prompt: 'Massive hunched prehistoric brute with a sloping forehead, tiny mocking eyes and his tongue stuck out, shoulders and chest covered in mammoth-bone plates lashed with rope over grey fur, team-colored war paint stripes and matching loincloth, giant jawbone axe with jagged teeth in his right hand, left thumb on his nose.',
    },
  }),
  unit({
    race: 'humans', age: 0, role: 'fast',
    name: L('Duo loup-foque', 'Wolf Gang'),
    flavor: L('Un loup, un fou. Devine lequel tient les rênes.', 'One wolf, one lunatic. Legally, that counts as a gang.'),
    weapon: { fx: 'bite', dmg: 1, range: 26, cooldown: 0.9, windup: 0.24, knock: 40 },
    tune: { hp: 0.9, dmg: 0.85 },
    tags: ['mounted'],
    skills: [{ id: 'leap', name: L('Saut de carpette', 'Rug Burn'), cd: 9, min: 70, max: 235, dmg: 1.2, radius: 40 }],
    technique: { id: 'frenzy', name: L('Appel de la meute', 'Call of the Pack'), haste: 0.35, dur: 4 },
    look: {
      rig: 'rider', scale: 1.32,
      prompt: 'Giant shaggy grey wolf running low with bared fangs and yellow eyes, ridden by a skinny wild-haired prehistoric man leaning back and laughing madly, his chest wrapped in wolf pelt, long team-colored cloth scarf tied around the wolf\'s neck and streaming behind, small flint knife raised in the rider\'s right hand.',
    },
  }),
  unit({
    race: 'humans', age: 0, role: 'special',
    name: L('Mamie Bobo', 'Boo-Boo Granny'),
    flavor: L('Un bisou sur le bobo, et on retourne se battre, mon grand.', 'Kisses it better, then kicks you back out there.'),
    tune: { hp: 1.11, dmg: 1.14 },
    weapon: { type: 'pierce', fx: 'bone', dmg: 0.95, range: 250, cooldown: 1.7, projSpeed: 500 },
    tags: ['support'],
    skills: [{ id: 'heal', name: L('Bisou magique', 'Kiss It Better'), cd: 7, range: 200, amount: 0.14, count: 4 }],
    technique: { id: 'aura', name: L('Infusion d\'orties', 'Nettle Tea'), radius: 150, regen: 0.005 },
    look: {
      rig: 'biped', scale: 0.86,
      prompt: 'Tiny round prehistoric grandmother with a white hair bun pinned by a chicken bone, wrinkled smiling face and rosy cheeks, patched fur shawl, large team-colored apron with pockets full of medicinal herbs, leaning on a gnarled walking stick in her left hand, right hand brandishing a big sharpened femur bone like a scolding finger.',
    },
  }),
  unit({
    race: 'humans', age: 0, role: 'giant',
    name: L('Trompe-la-mort', 'Mammoth Task'),
    flavor: L('Deux défenses, une trompe, aucun frein.', 'Tusk, tusk. You really should have moved.'),
    armorType: 'leather',
    weapon: { fx: 'stomp', windup: 0.7, knock: 200 },
    tune: { hp: 1.01, dmg: 0.88, speed: 1.1 },
    tags: ['mounted'],
    skills: [
      { id: 'charge', name: L('Droit devant', 'No Brakes'), cd: 11, min: 90, max: 260, speed: 300, dmg: 1.1, stun: 0.7, knock: 220 },
      { id: 'trample', name: L('Pardon, pardon', 'Coming Through'), dmg: 0.06, knock: 60 },
    ],
    technique: { id: 'stomp', name: L('Tremblement de patte', 'Mammothquake'), cd: 10, radius: 150, dmg: 0.7, stun: 0.9, knock: 240 },
    look: {
      rig: 'beast', scale: 2.5,
      prompt: 'Enormous woolly mammoth charging with its head lowered, shaggy dark brown fur, two gigantic curved tusks with painted rings, raised trunk and small furious eyes, wide team-colored striped saddle blanket tied over its back with ropes and bone charms, two terrified cavemen clinging to its fur, dust around its massive feet.',
    },
  }),

  /* ───────────── Antiquité ───────────── */
  unit({
    race: 'humans', age: 1, role: 'melee',
    name: L('Hop-hop-hoplite', 'Spear Me the Details'),
    flavor: L('Gauche, droite, gauche, pique. Il ne connaît pas d\'autre danse.', 'Left, right, left, stab. Any further questions?'),
    armorType: 'mail',
    tune: { hp: 1.03, dmg: 1.05 },
    weapon: { type: 'pierce', fx: 'spear', dmg: 1, range: 40, cooldown: 1.05 },
    skills: [{ id: 'parry', name: L('Bouclier d\'abord', 'Shield First'), chance: 0.15, counter: 0.6 }],
    technique: { id: 'formation', name: L('Phalange !', 'Phalanx!'), armor: 0.18, max: 5 },
    look: {
      rig: 'biped', scale: 1.02,
      prompt: 'Athletic ancient infantryman caught mid-step like a dancer, closed bronze helmet with a tall team-colored horsehair crest, linen cuirass with bronze scales, bronze greaves and leather sandals, large round bronze shield painted with a smiling mouth on his left arm, long spear held level in his right hand, perfectly stiff back.',
    },
  }),
  unit({
    race: 'humans', age: 1, role: 'ranged',
    name: L('Archer arc-en-ciel', 'Rain Bow'),
    flavor: L('Après la pluie, le beau temps. Après ses flèches, plus personne.', 'Today\'s forecast: pointy, with very few survivors.'),
    tune: { hp: 1.03, dmg: 1.11 },
    weapon: { fx: 'arrow', dmg: 0.94, range: 335, cooldown: 1.4, projSpeed: 680 },
    melee: { type: 'slash', fx: 'sword' },
    skills: [{ id: 'volley', name: L('Averse passagère', 'Scattered Showers'), cd: 12, count: 4, dmg: 0.5 }],
    technique: { id: 'barrage', name: L('Gros orage', 'Thunderstorm'), cd: 17, range: 340, count: 7, dmg: 0.3, radius: 38, fx: 'arrow' },
    look: {
      rig: 'biped', scale: 0.97,
      prompt: 'Slim ancient archer gazing at the sky with a weather forecaster\'s confident smile, curly black hair, short white tunic, leather bracers, quiver overflowing with arrows, long team-colored cape pinned at the shoulder, drawing a large curved bow aimed very high with the right hand, sandaled left foot forward.',
    },
  }),
  unit({
    race: 'humans', age: 1, role: 'heavy',
    name: L('Médaillé de bronze', 'Bronze Medalist'),
    flavor: L('Troisième aux jeux. Premier sur ton nez.', 'Lost the gold, lost the silver, found your jaw.'),
    tune: { hp: 1.14, dmg: 1.22 },
    weapon: { fx: 'fist', dmg: 0.66, range: 26, cooldown: 1, windup: 0.3, splash: 28 },
    crit: 0.1,
    skills: [{ id: 'bash', name: L('Crochet du podium', 'Podium Finish'), cd: 8, dmg: 1.7, stun: 0.9 }],
    technique: { id: 'laststand', name: L('Deuxième souffle', 'Second Wind'), hp: 0.22 },
    look: {
      rig: 'brute', scale: 1.3,
      prompt: 'Gigantic ancient boxer clad from neck to toe in polished bronze armor plates, bull neck, broken nose, laurel wreath squeezed over a small bronze cap, huge studded bronze boxing gloves on both fists raised in guard, oversized bronze medal hanging from a wide team-colored ribbon around his neck, proud chin up.',
    },
  }),
  unit({
    race: 'humans', age: 1, role: 'fast',
    name: L('Charivari', 'Cart Attack'),
    flavor: L('Deux chevaux, douze casseroles, aucun permis.', 'Early symptoms include hoofbeats and saucepans.'),
    weapon: { fx: 'sword', dmg: 1, cooldown: 1, windup: 0.28 },
    tune: { hp: 1.1, dmg: 1.01, speed: 1.05, radius: 1.2 },
    tags: ['mounted'],
    skills: [
      { id: 'charge', name: L('Grand galop', 'Rush Hour'), cd: 9, min: 80, max: 255, speed: 440, dmg: 1.9, stun: 0.3, knock: 100 },
      { id: 'trample', name: L('Roues à lames', 'Bladed Wheels'), dmg: 0.2, knock: 30 },
    ],
    technique: { id: 'dread', name: L('Concert de casseroles', 'Saucepan Concerto'), radius: 130, weak: 0.14 },
    look: {
      rig: 'vehicle', scale: 1.45,
      prompt: 'Two-wheeled ancient war chariot pulled by two wild-eyed brown horses, curved blades on the wheel hubs, a dozen bronze pots and pans tied behind on strings and bouncing, skinny bearded driver in a dented helmet cracking the reins and screaming, large team-colored banner flapping from a pole at the back.',
    },
  }),
  unit({
    race: 'humans', age: 1, role: 'special',
    name: L('Orateur interminable', 'Long-Winded Orator'),
    flavor: L('Son discours est si long que les troupes préfèrent charger.', 'The troops charge just to get away from the speech.'),
    tune: { hp: 1.13, dmg: 1.14 },
    weapon: { type: 'blunt', fx: 'stone', dmg: 1.1, range: 260, cooldown: 1.9, windup: 0.5, knock: 20 },
    skills: [{ id: 'warcry', name: L('Et pour conclure…', 'And In Conclusion…'), cd: 11, radius: 210, dmg: 0.24, haste: 0.2, dur: 6 }],
    technique: {
      id: 'grenade', name: L('Passage ennuyeux', 'The Boring Part'),
      cd: 13, range: 270, dmg: 0.25, radius: 85, type: 'energy', fx: 'soul', effect: 'stun', dur: 1.2,
    },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Tall skinny old orator with a white beard reaching his waist, bald head, half-closed eyes and a wide open mouth, wrapped in a white toga with a broad team-colored sash, right index finger raised to the sky, left arm hugging a towering stack of marble tablets, endless scroll unrolling on the ground behind him.',
    },
  }),
  unit({
    race: 'humans', age: 1, role: 'giant',
    name: L('Éléphantassin', 'Elephantry'),
    flavor: L('Fantassin de quatre tonnes. N\'oublie jamais un visage.', 'Like infantry, but it never forgets where you live.'),
    weapon: { fx: 'stomp', dmg: 0.92, cooldown: 2.3 },
    tune: { hp: 1.08, dmg: 1.11, speed: 0.95 },
    tags: ['mounted'],
    skills: [
      { id: 'stomp', name: L('Les pieds dans le plat', 'Put His Foot Down'), cd: 10, radius: 150, dmg: 0.55, stun: 0.8, knock: 240 },
      { id: 'barrage', name: L('Service à l\'étage', 'Upstairs Neighbors'), cd: 12, range: 380, count: 8, dmg: 0.12, radius: 48, fx: 'javelin' },
    ],
    technique: { id: 'rage', name: L('Mémoire d\'éléphant', 'Never Forgets'), dmg: 0.35, haste: 0.3 },
    look: {
      rig: 'beast', scale: 2.65,
      prompt: 'Colossal grey war elephant wearing a bronze infantry helmet with a team-colored crest and hammered bronze plates on its forehead and legs, wooden tower strapped to its back holding three javelin throwers behind round shields, big team-colored cloth hanging on its flank, tusks capped in bronze, marching in step with its trunk up.',
    },
  }),

  /* ───────────── Moyen Âge ───────────── */
  unit({
    race: 'humans', age: 2, role: 'melee',
    name: L('Deux-mains-gauches', 'All-Thumbs Swordsman'),
    flavor: L('Manie l\'épée à deux mains. Dommage, ce sont deux mains gauches.', 'Owns a two-handed sword and very few fingers.'),
    armorType: 'mail',
    tune: { hp: 1.17, dmg: 1.17 },
    weapon: { fx: 'sword', dmg: 1.26, range: 32, cooldown: 1.3, windup: 0.42, knock: 55 },
    skills: [{ id: 'bleed', name: L('Coupe approximative', 'Uneven Cut'), dps: 0.12, dur: 4 }],
    technique: { id: 'cleave', name: L('Moulinet involontaire', 'Accidental Whirlwind'), cd: 10, dmg: 1, radius: 66 },
    look: {
      rig: 'biped', scale: 1.03,
      prompt: 'Clumsy medieval footman with a kettle helmet tilted over one eye, long chainmail hauberk under a torn team-colored tabard, two big left-handed leather gauntlets, swinging an enormous two-handed sword far too long for him, tongue sticking out in concentration, feet tangled, bandages on several fingers.',
    },
  }),
  unit({
    race: 'humans', age: 2, role: 'ranged',
    name: L('As de carreau', 'Bolt From the Blue'),
    flavor: L('Il joue toujours carreau. En face, on se couche.', 'You won\'t see it coming. With that helmet, neither will he.'),
    armorType: 'leather',
    weapon: { fx: 'bolt', dmg: 1.1, pen: 1.05, range: 365, cooldown: 2.1, windup: 0.5, projSpeed: 820, knock: 28 },
    melee: { type: 'slash', fx: 'sword' },
    tune: { hp: 1.21, dmg: 1.36 },
    skills: [{ id: 'aimed', name: L('Atout maître', 'Ace Up His Sleeve'), cd: 11, dmg: 1.5, pen: 0.8 }],
    technique: { id: 'hunter', name: L('Chasse au gros', 'Big Game Hunter'), mul: 1.35 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Smug medieval crossbowman with a thin mustache and a wide iron hat falling over his eyes, quilted gambeson sewn with diamond shapes, team-colored hood and shoulder cape, heavy steel crossbow held at the shoulder with both hands, quiver of thick square-headed bolts on his hip, winding crank hanging from his belt.',
    },
  }),
  unit({
    race: 'humans', age: 2, role: 'heavy',
    name: L('Boîte de conserve', 'Tin Can Knight'),
    flavor: L('Ouvre-boîte non fourni.', 'Can opener sold separately.'),
    weapon: { dmg: 1.02, cooldown: 1.7, windup: 0.52, splash: 38 },
    tune: { hp: 0.98, dmg: 1.02, armor: 1.15, speed: 0.92 },
    skills: [
      { id: 'shell', name: L('Fermeture hermétique', 'Airtight Seal'), ricochet: 0.14, reduce: 0.15 },
      { id: 'cleave', name: L('Ouverture facile', 'Easy-Open Swing'), cd: 10, dmg: 1, radius: 78 },
    ],
    technique: { id: 'thorns', name: L('Bords coupants', 'Sharp Edges'), ratio: 0.2 },
    look: {
      rig: 'brute', scale: 1.32,
      prompt: 'Huge round knight sealed in a cylindrical riveted steel armor shaped like a food can, tiny visor slit with two worried eyes, pull-tab ring on top of the helmet, short thick legs, team-colored painted label band wrapped around the belly, spinning a heavy spiked iron flail in his right hand, left gauntlet clenched.',
    },
  }),
  unit({
    race: 'humans', age: 2, role: 'fast',
    name: L('Cavalier seul', 'Good Knight'),
    flavor: L('Il fait cavalier seul. Le cheval n\'a pas été consulté.', 'Says it politely, right before your lights go out.'),
    armorType: 'mail',
    weapon: { type: 'pierce', dmg: 1.1, range: 40, cooldown: 1.1, windup: 0.3 },
    tune: { hp: 1.23, dmg: 1.13, armor: 1.2, speed: 0.96 },
    tags: ['mounted'],
    skills: [{ id: 'charge', name: L('Lance d\'abord', 'Lance First'), cd: 10, min: 90, max: 255, speed: 460, dmg: 1.8, stun: 0.6, knock: 150 }],
    technique: { id: 'rage', name: L('Seul contre tous', 'One Against All'), dmg: 0.4, haste: 0.3 },
    look: {
      rig: 'rider', scale: 1.45,
      prompt: 'Solitary knight in shining mail and a great helm with a broken plume, charging on a reluctant armored white horse that rolls its eyes back toward the rider, long wooden lance lowered in the right hand, heater shield on the left arm, horse covered by a long team-colored caparison with diamond patterns.',
    },
  }),
  unit({
    race: 'humans', age: 2, role: 'special',
    name: L('Docteur Sangsue', 'Doctor Leech'),
    flavor: L('La saignée guérit tout, sauf l\'anémie.', 'Relax. The doctor gets very attached to his patients.'),
    tune: { hp: 1.14, dmg: 1.13 },
    weapon: { type: 'pierce', fx: 'dart', dmg: 0.92, cooldown: 1.5, windup: 0.42, projSpeed: 520 },
    tags: ['support'],
    skills: [
      { id: 'heal', name: L('Saignée gratuite', 'Free Bloodletting'), cd: 8, range: 215, amount: 0.17, count: 4 },
      { id: 'lifesteal', name: L('Sangsues affamées', 'Hungry Leeches'), ratio: 0.4 },
    ],
    technique: {
      id: 'grenade', name: L('Seau de sangsues', 'Bucket of Leeches'),
      cd: 11, range: 270, dmg: 0.5, radius: 75, type: 'pierce', fx: 'acid', effect: 'weak', dur: 4, p: 0.3,
    },
    look: {
      rig: 'biped', scale: 0.98,
      prompt: 'Hunched medieval doctor with small round glasses, greasy grey hair under a black skullcap and a polite unsettling smile, long stained dark robe with a team-colored sash, large glass jar of wriggling leeches under the left arm, right hand dangling a fat leech between two fingers ready to throw it.',
    },
  }),
  unit({
    race: 'humans', age: 2, role: 'giant',
    name: L('Trébuchet express', 'Airmail Trebuchet'),
    flavor: L('Livraison à domicile. Ne sonne jamais.', 'Same-day delivery. Please stand clear of the doorstep.'),
    armorType: 'leather',
    weapon: {
      kind: 'lob', fx: 'boulder', dmg: 1.12, range: 580, minRange: 170, cooldown: 3.4, windup: 1, projSpeed: 430, splash: 72, knock: 200, structMul: 2.1,
    },
    melee: { fx: 'club', dmg: 0.5, knock: 80 },
    tune: { hp: 0.62, dmg: 0.8, armor: 0.6, speed: 0.8 },
    tags: ['siege'],
    skills: [
      { id: 'cloud', name: L('Colis inflammable', 'Flammable Parcel'), cd: 15, range: 580, radius: 90, dps: 0.06, dur: 5, effect: 'burn' },
      { id: 'barrage', name: L('Livraison groupée', 'Bulk Order'), cd: 18, range: 580, count: 5, dmg: 0.18, radius: 60, fx: 'boulder' },
    ],
    technique: { id: 'overcharge', name: L('Heure de pointe', 'Overnight Shipping'), cd: 16, haste: 0.35, dmg: 0.1, dur: 6, self: 0.03 },
    look: {
      rig: 'vehicle', scale: 2.8,
      prompt: 'Towering wooden siege trebuchet on four creaking spoked wheels, long throwing arm bent back with a massive boulder wrapped like a parcel in string and a wax seal, heavy stone counterweight box, iron reinforcements and thick ropes, two small hooded crew members pulling levers, long team-colored pennant flying from the top beam.',
    },
  }),

  /* ───────────── Âge de la poudre ───────────── */
  unit({
    race: 'humans', age: 3, role: 'melee',
    name: L('Baïonnettoyeur', 'Bayoneat Freak'),
    flavor: L('Il pique, il balaie, il essuie. Attention, sol mouillé.', 'Stabs, sweeps, mops up. Please mind the wet floor.'),
    tune: { hp: 1.09, dmg: 1.07 },
    weapon: { type: 'pierce', fx: 'spear', dmg: 0.92, range: 36, windup: 0.28 },
    skills: [{ id: 'charge', name: L('Coup de balai', 'Clean Sweep'), cd: 9, min: 55, max: 230, speed: 360, dmg: 1.4, knock: 40 }],
    technique: { id: 'execute', name: L('Finitions soignées', 'Finishing Touches'), cd: 7, threshold: 0.35 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Obsessively clean gunpowder-era infantryman with a shaved chin and a disgusted frown, tall black shako hat, spotless white trousers, team-colored uniform coat under a frilly cleaning apron, pushing a long musket with a gleaming bayonet like a mop with both hands, feather duster tucked in his belt, soap bubbles on his boots.',
    },
  }),
  unit({
    race: 'humans', age: 3, role: 'ranged',
    name: L('Moustaquetaire', 'Mustacheteer'),
    flavor: L('C\'est la moustache qui vise. Le mousquet ne fait que suivre.', 'Two feet of mustache, two ounces of lead.'),
    tune: { hp: 1.04, dmg: 1.05 },
    weapon: { fx: 'musket', dmg: 1.47, pen: 1.05, range: 395, cooldown: 2.4, windup: 0.5, projSpeed: 950, pierce: 1, knock: 32 },
    melee: { type: 'slash', fx: 'sword', dmg: 1.2 },
    skills: [{ id: 'smoke', name: L('Nuage de poudre', 'Powder Cloud'), cd: 13, radius: 150, dodge: 0.35, dur: 4.5 }],
    technique: { id: 'volley', name: L('Salve d\'honneur', 'Courtesy Volley'), cd: 14, count: 3, dmg: 0.4 },
    look: {
      rig: 'biped', scale: 1.02,
      prompt: 'Proud musketeer with a gigantic curled black mustache wider than his shoulders, big feathered hat with a team-colored plume, short team-colored cape over a leather doublet, lace collar and folded boots, long smoking musket held forward with both hands, sparkling eyes, both mustache tips pointing at the target.',
    },
  }),
  unit({
    race: 'humans', age: 3, role: 'heavy',
    name: L('Sapeur bien sapé', 'Dapper Sapper'),
    flavor: L('Barbe taillée, gants blancs, mur par terre.', 'Brings down walls. Never brings down the dress code.'),
    weapon: { cooldown: 1.65, windup: 0.52, splash: 32, structMul: 1.6 },
    tune: { hp: 1.15, dmg: 1.17 },
    tags: ['siege'],
    skills: [{ id: 'sunder', name: L('Travail de sape', 'Undermining'), armor: 0.4, dur: 5 }],
    technique: {
      id: 'grenade', name: L('Pétard de salon', 'Parlor Firecracker'),
      cd: 10, range: 220, dmg: 1.1, radius: 85, type: 'explosive', fx: 'grenade', effect: 'stun', dur: 0.6,
    },
    look: {
      rig: 'brute', scale: 1.3,
      prompt: 'Elegant giant army sapper with a perfectly combed chest-long beard, tall bearskin hat, polished steel breastplate over a team-colored tailcoat, long white leather apron, immaculate white gloves, gigantic polished sledgehammer held across the body in both hands, axe strapped on his back, chin raised with dandy-like disdain.',
    },
  }),
  unit({
    race: 'humans', age: 3, role: 'fast',
    name: L('Hussard débraillé', 'Half-Dressed Hussar'),
    flavor: L('N\'a jamais retrouvé la deuxième manche de sa veste.', 'Left in a hurry. The other sleeve will catch up.'),
    weapon: { fx: 'sword', dmg: 0.92, range: 30, cooldown: 0.85, windup: 0.24 },
    tune: { hp: 1.3, dmg: 1.16, speed: 1.1 },
    crit: 0.2, dodge: 0.18,
    tags: ['mounted'],
    skills: [{ id: 'frenzy', name: L('Sabre au clair', 'Saber Rattling'), haste: 0.6, dur: 5 }],
    technique: { id: 'cleave', name: L('Au fil du sabre', 'Drive-By Haircut'), cd: 9, dmg: 1, radius: 70 },
    look: {
      rig: 'rider', scale: 1.42,
      prompt: 'Scruffy hussar at full gallop on a wiry brown horse, braids flying in the wind, fur-trimmed team-colored jacket worn by one sleeve only with the other flapping empty, crooked fur cap, unbuttoned shirt, curved saber raised in the right hand, reins held in his teeth, wild joyful grin.',
    },
  }),
  unit({
    race: 'humans', age: 3, role: 'special',
    name: L('Cantinière au rab', 'Seconds Officer'),
    flavor: L('« Qui reveut de la soupe ? » n\'est pas une question.', '"More soup?" is not a question. It\'s an order.'),
    tune: { hp: 1.2, dmg: 1.16 },
    weapon: { type: 'blunt', fx: 'stone', dmg: 1, range: 260, cooldown: 1.7, knock: 20 },
    melee: { dmg: 1.4, knock: 110 },
    tags: ['support'],
    skills: [
      { id: 'heal', name: L('Soupe du jour', 'Soup of the Day'), cd: 9, range: 200, amount: 0.16, count: 5 },
      { id: 'warcry', name: L('À table !', 'Dinner\'s Ready!'), cd: 14, radius: 190, dmg: 0.16, haste: 0.2, dur: 6 },
    ],
    technique: { id: 'aura', name: L('Estomac calé', 'Full Belly'), radius: 160, regen: 0.005 },
    look: {
      rig: 'biped', scale: 1.06,
      prompt: 'Broad-shouldered army canteen woman with rolled-up sleeves, red cheeks, headscarf and a commanding stare, team-colored apron over a striped skirt, steaming copper soup cauldron strapped on her back, giant iron ladle raised in the right hand like a mace, stale loaves of bread sticking out of a satchel on the left hip.',
    },
  }),
  unit({
    race: 'humans', age: 3, role: 'giant',
    name: L('Boulet de famille', 'Loose Cannon'),
    flavor: L('Chaque famille a son boulet. Celui-ci pèse deux cents kilos.', 'Unpredictable at parties. Much worse at sieges.'),
    weapon: {
      kind: 'projectile', type: 'explosive', fx: 'cannonball', dmg: 1.04, pen: 1.4, range: 520, minRange: 90, cooldown: 2.7, windup: 0.75, projSpeed: 900,
      splash: 0, pierce: 5, knock: 140,
    },
    melee: { fx: 'club', dmg: 0.6, knock: 80 },
    tune: { hp: 0.91, dmg: 1.16, armor: 0.8, speed: 0.85 },
    tags: ['siege'],
    skills: [
      { id: 'barrage', name: L('Réunion de famille', 'Family Reunion'), cd: 16, range: 520, count: 6, dmg: 0.3, radius: 68, fx: 'cannonball' },
      { id: 'overcharge', name: L('Mèche courte', 'Short Fuse'), cd: 15, haste: 0.5, dmg: 0.1, dur: 5, self: 0.03 },
    ],
    technique: { id: 'ignite', name: L('À boulets rouges', 'Red-Hot Shot'), dps: 0.08, dur: 4 },
    look: {
      rig: 'vehicle', scale: 2.4,
      prompt: 'Enormous bronze siege cannon with a grumpy family portrait engraved on the barrel, mounted on a heavy wooden carriage with iron-rimmed wheels, smoking muzzle with a team-colored painted ring, rack of huge black cannonballs, three exhausted gunners in tricorn hats pushing it, large team-colored flag draped over the carriage.',
    },
  }),

  /* ───────────── Âge moderne ───────────── */
  unit({
    race: 'humans', age: 4, role: 'melee',
    name: L('La Pelle du devoir', 'Digger Happy'),
    flavor: L('Il creuse le trou d\'abord. Il trouve quelqu\'un à y mettre ensuite.', 'Digs the hole first. Finds someone to put in it later.'),
    tune: { hp: 1.12, dmg: 1.16 },
    weapon: { type: 'blunt', fx: 'hammer', dmg: 0.98, knock: 55 },
    skills: [{
      id: 'grenade', name: L('Grenade d\'abord', 'Grenade First'),
      cd: 15, range: 230, dmg: 0.7, radius: 50, type: 'explosive', fx: 'grenade',
    }],
    technique: { id: 'shell', name: L('Trou individuel', 'Personal Foxhole'), ricochet: 0.2, reduce: 0.25 },
    look: {
      rig: 'biped', scale: 1,
      prompt: 'Muddy modern trench soldier with a dented steel helmet and a stubborn proud expression, bulletproof vest over olive fatigues, team-colored scarf and armband, match between his teeth, swinging a sharpened entrenching shovel in the right hand, left hand pulling a grenade from his belt, boots caked in earth.',
    },
  }),
  unit({
    race: 'humans', age: 4, role: 'ranged',
    name: L('Tire-au-flanc', 'Slack Shot'),
    flavor: L('Il tire au flanc. Au torse aussi, quand il est motivé.', 'A crack shot, whenever he can be bothered.'),
    armorType: 'leather',
    tune: { hp: 1.04, dmg: 1.13 },
    weapon: { fx: 'bullet', dmg: 0.335, pen: 1.1, range: 430, cooldown: 1.5, windup: 0.3, projSpeed: 1100, burst: 3, burstDelay: 0.1, knock: 7 },
    skills: [{ id: 'regen', name: L('Sieste réglementaire', 'Power Nap'), rate: 0.01 }],
    technique: { id: 'volley', name: L('Heures sup\'', 'Overtime'), cd: 12, count: 6, dmg: 0.7 },
    look: {
      rig: 'biped', scale: 1.02,
      prompt: 'Lazy modern rifleman slouching with half-closed eyes and a three-day beard, helmet on backwards, untied boots, loose khaki uniform with a team-colored neck pillow and shoulder patch, coffee mug hanging from his backpack, assault rifle held casually at the hip with the right hand, left hand covering a huge yawn.',
    },
  }),
  unit({
    race: 'humans', age: 4, role: 'heavy',
    name: L('Sergent Barbecue', 'Grill Sergeant'),
    flavor: L('Saignant, à point ou charbon ?', 'Rare, medium, or evacuated?'),
    weapon: { kind: 'cone', type: 'energy', fx: 'flame', dmg: 0.37, range: 78, cooldown: 1, windup: 0.25, splash: 0, knock: 0 },
    tune: { hp: 1.08, dmg: 1.08 },
    skills: [{ id: 'cloud', name: L('Braises de saison', 'Hot Coals'), cd: 14, range: 160, radius: 72, dps: 0.4, dur: 4, effect: 'burn' }],
    technique: { id: 'deathblast', name: L('Bouteille de gaz', 'Propane Surprise'), radius: 110, dmg: 0.14, type: 'explosive' },
    look: {
      rig: 'brute', scale: 1.3,
      prompt: 'Huge mustached drill sergeant in a thick fireproof suit with steel plates, greasy team-colored cooking apron, flat-brimmed hat, two red gas tanks on the back, flamethrower built like a grill burner held in both hands, long tongs and a string of sausages hanging from the belt, soot-covered face, delighted grin.',
    },
  }),
  unit({
    race: 'humans', age: 4, role: 'fast',
    name: L('Motard extra-fort', 'Wheelie Angry'),
    flavor: L('Il te monte au nez en moins de trois secondes.', 'Zero to furious in under three seconds.'),
    weapon: { kind: 'cone', type: 'pierce', fx: 'shotgun', dmg: 0.92, range: 46, cooldown: 1.4, windup: 0.3, knock: 40 },
    tune: { hp: 1.1, dmg: 1.07, speed: 1.15, cost: 1.05 },
    tags: ['mounted'],
    skills: [{ id: 'charge', name: L('Roue arrière', 'Wheelie'), cd: 8, min: 90, max: 255, speed: 560, dmg: 1.2, stun: 0.3, knock: 20 }],
    technique: { id: 'cloud', name: L('Gomme brûlée', 'Burnout'), cd: 10, range: 140, radius: 75, dps: 0.45, dur: 4, effect: 'burn' },
    look: {
      rig: 'vehicle', scale: 1.4,
      prompt: 'Furious red-faced biker with a bushy mustard-yellow beard and steam blowing from his nostrils, studded leather jacket, team-colored bandana and matching painted fuel tank, roaring chopper motorcycle rearing on its back wheel, spiked exhaust pipes, sawed-off shotgun in the right hand, left hand twisting the handlebar, goggles on his forehead.',
    },
  }),
  unit({
    race: 'humans', age: 4, role: 'special',
    name: L('Toubib de choc', 'Shock Doc'),
    flavor: L('« On dégage ! » Non, vraiment, dégage.', '"Clear!" No, seriously. Clear off.'),
    tune: { hp: 1.09, dmg: 1.11 },
    weapon: { kind: 'beam', type: 'energy', fx: 'lightning', dmg: 0.62, range: 260, cooldown: 1.6, windup: 0.4 },
    tags: ['support'],
    skills: [{ id: 'heal', name: L('On dégage !', 'Clear!'), cd: 7, range: 220, amount: 0.16, count: 3 }],
    technique: { id: 'emp', name: L('Décharge générale', 'General Discharge'), cd: 14, range: 240, radius: 90, stun: 1.8, dmg: 0.9 },
    look: {
      rig: 'biped', scale: 0.98,
      prompt: 'Overcaffeinated army doctor with spiky hair standing on end, cracked glasses and a manic smile, white coat over a flak jacket, team-colored armband with a white heart symbol, portable defibrillator battery on the back, crackling paddles held in both hands with electric arcs between them, bandages flying out of the pockets.',
    },
  }),
  unit({
    race: 'humans', age: 4, role: 'giant',
    name: L('Tank à faire', 'Tank You Very Much'),
    flavor: L('Tank à faire, autant raser toute la rue.', 'Always knocks before entering. Usually with a shell.'),
    weapon: {
      kind: 'projectile', type: 'explosive', fx: 'shell', dmg: 0.82, pen: 1.4, range: 280, cooldown: 2.6, windup: 0.6, projSpeed: 900, splash: 84, knock: 180, structMul: 1.1,
    },
    melee: { fx: 'stomp', dmg: 1.1, range: 40, cooldown: 1.9, windup: 0.6, splash: 72, knock: 180 },
    tune: { hp: 1.38, dmg: 1.31, speed: 1.05 },
    skills: [
      { id: 'taunt', name: L('Après vous', 'After You'), cd: 12, radius: 230, dur: 3.5, armor: 1.6 },
      { id: 'stomp', name: L('Créneau', 'Parallel Parking'), cd: 11, radius: 165, dmg: 0.45, stun: 0.8, knock: 260 },
    ],
    technique: { id: 'volley', name: L('Tirs de courtoisie', 'Courtesy Rounds'), cd: 13, count: 4, dmg: 0.45 },
    look: {
      rig: 'vehicle', scale: 2.4,
      prompt: 'Gigantic heavy battle tank with wide rattling tracks, sloped riveted steel armor, very long smoking main gun with a muzzle brake, small polite commander in a peaked cap tipping his hat from the turret hatch, welcome doormat hung on the front plate, team-colored painted stripes on the turret and matching pennant on the antenna.',
    },
  }),

  /* ───────────── Âge futuriste ───────────── */
  unit({
    race: 'humans', age: 5, role: 'melee',
    name: L('Exo-sceptique', 'Exo-Skeptic'),
    flavor: L('Il doute de tout, même de son armure. Elle aussi doute de lui.', 'Has serious doubts about the armor. It\'s mutual.'),
    armorType: 'shield',
    weapon: { type: 'energy', fx: 'fist', dmg: 0.9, cooldown: 0.95, windup: 0.28, knock: 20 },
    tune: { hp: 0.97, dmg: 1.04 },
    skills: [{ id: 'laststand', name: L('Airbag intégral', 'Full-Body Airbag'), hp: 0.25 }],
    technique: { id: 'leap', name: L('Acte de foi', 'Leap of Faith'), cd: 12, min: 70, max: 240, dmg: 0.8, radius: 40, stun: 0.4 },
    look: {
      rig: 'biped', scale: 1.1,
      prompt: 'Skeptical futuristic soldier with one raised eyebrow behind a transparent visor, bulky white and dark grey powered exoskeleton with exposed pistons, oversized energy gauntlets glowing blue on both fists, right fist pulled back to punch, translucent energy shield flickering around the torso, team-colored shoulder plates and chest stripe.',
    },
  }),
  unit({
    race: 'humans', age: 5, role: 'ranged',
    name: L('Railleur', 'Raillery Gunner'),
    flavor: L('Un trait d\'esprit, deux blessés.', 'One sharp remark, two casualties.'),
    weapon: { type: 'energy', fx: 'rail', dmg: 1.09, pen: 1.1, range: 480, cooldown: 2.6, windup: 0.55, projSpeed: 1700, pierce: 1, knock: 28 },
    tune: { hp: 0.83, dmg: 0.69, cost: 1.15 },
    crit: 0.06,
    skills: [{ id: 'mark', name: L('Moquerie ciblée', 'Targeted Mockery'), cd: 14, range: 480, amp: 0.15, dur: 4 }],
    technique: { id: 'aimed', name: L('Le mot de la fin', 'Punchline'), cd: 15, dmg: 0.9, pen: 0.8 },
    look: {
      rig: 'biped', scale: 1.05,
      prompt: 'Slim futuristic marksman with a mocking sideways smirk, slicked hair and narrow smart glasses, sleek dark tactical coat with a high team-colored collar and lining, small drone projecting a holographic speech bubble above his shoulder, extremely long railgun with two parallel glowing rails held at the hip with both hands, arrogant relaxed stance.',
    },
  }),
  unit({
    race: 'humans', age: 5, role: 'heavy',
    name: L('Armoire à glace', 'Cold Shoulder'),
    flavor: L('Grand froid, gros bras, trois étagères.', 'Two meters wide and minus forty degrees friendly.'),
    weapon: { dmg: 1.05, cooldown: 1.7, windup: 0.52, splash: 36 },
    tune: { hp: 1.09, dmg: 1.07, speed: 0.92 },
    skills: [{
      id: 'grenade', name: L('Coup de froid', 'Cold Snap'),
      cd: 11, range: 230, dmg: 0.5, radius: 80, type: 'energy', fx: 'plasma', effect: 'slow', dur: 3, p: 0.4,
    }],
    technique: { id: 'thorns', name: L('Engelures', 'Frostbite'), ratio: 0.25 },
    look: {
      rig: 'brute', scale: 1.38,
      prompt: 'Gigantic square futuristic trooper in an exo-armor shaped like an industrial refrigerator, frost and icicles on the huge rectangular shoulders, small head with a frozen beard behind a frosted visor, team-colored painted door panel on the chest, oversized cryogenic hammer fists steaming with cold mist, heavy magnetic boots, unimpressed stare.',
    },
  }),
  unit({
    race: 'humans', age: 5, role: 'fast',
    name: L('Trottinerveux', 'Hoverkill'),
    flavor: L('Interdit sur les trottoirs depuis trois siècles.', 'Banned from every sidewalk in the solar system.'),
    armorType: 'shield',
    weapon: { type: 'pierce', fx: 'lightning', dmg: 0.95, range: 34, cooldown: 0.9, windup: 0.24 },
    tune: { hp: 1.45, dmg: 1.58, speed: 1.12 },
    dodge: 0.18,
    tags: ['mounted'],
    skills: [{ id: 'overcharge', name: L('Mode sport', 'Sport Mode'), cd: 11, haste: 0.65, dmg: 0.25, dur: 5, self: 0.05 }],
    technique: { id: 'charge', name: L('Refus de priorité', 'Failure to Yield'), cd: 8, min: 90, max: 255, speed: 600, dmg: 1.7, stun: 0.5, knock: 160 },
    look: {
      rig: 'hover', scale: 1.32,
      prompt: 'Nervous courier in an aerodynamic helmet and streamlined dark bodysuit, standing on a hovering scooter with glowing blue thrusters under the deck, leaning forward aggressively, team-colored windbreaker flapping behind, long crackling shock lance held in the right hand, left hand on the handlebar, square delivery bag on the back.',
    },
  }),
  unit({
    race: 'humans', age: 5, role: 'special',
    name: L('Mutuelle premium', 'Premium Health Plan'),
    flavor: L('Rembourse les bras à 80 %. Les jambes, sur devis.', 'Covers one arm or one leg. Read the fine print.'),
    tune: { hp: 0.98 },
    weapon: { fx: 'plasma', dmg: 0.95, range: 300, windup: 0.42, projSpeed: 620 },
    tags: ['support'],
    skills: [
      { id: 'barrier', name: L('Couverture intégrale', 'Full Coverage'), cd: 14, radius: 190, amount: 0.13, dur: 6 },
      { id: 'heal', name: L('Remboursement immédiat', 'Instant Refund'), cd: 9, range: 230, amount: 0.14, count: 3 },
    ],
    technique: {
      id: 'grenade', name: L('Petits caractères', 'The Fine Print'),
      cd: 13, range: 300, dmg: 0.4, radius: 90, type: 'energy', fx: 'holy', effect: 'weak', dur: 4.5, p: 0.3,
    },
    look: {
      rig: 'biped', scale: 1.02,
      prompt: 'Impeccable futuristic insurance agent with a salesman\'s smile, shiny white suit with a team-colored tie and pocket square, headset, floating medical drone with robotic arms above the left shoulder, right hand projecting a large holographic contract covered in tiny text, left hand holding a glowing briefcase that emits a protective hexagonal shield.',
    },
  }),
  unit({
    race: 'humans', age: 5, role: 'giant',
    name: L('Mécha-mment grand', 'Mecha Big Deal'),
    flavor: L('Douze étages, un pilote, aucune place de parking.', 'Twelve stories tall, and every one is an action story.'),
    // Canon à bout portant : un géant qui tire de loin, à l'abri derrière sa ligne, ne meurt jamais.
    weapon: { kind: 'beam', type: 'energy', fx: 'laser', dmg: 0.8, range: 110, cooldown: 2.3, windup: 0.7, splash: 64, knock: 140 },
    melee: { fx: 'fist', dmg: 1.1, range: 46, cooldown: 2, windup: 0.65, splash: 72, knock: 220 },
    tune: { hp: 1.3, dmg: 1.33 },
    skills: [
      { id: 'barrage', name: L('Feu d\'artifice', 'Fireworks'), cd: 13, range: 400, count: 8, dmg: 0.2, radius: 70, fx: 'rocket' },
      { id: 'stomp', name: L('Pas feutré', 'Light Tread'), cd: 10, radius: 165, dmg: 0.7, stun: 0.9, knock: 260 },
    ],
    technique: { id: 'overcharge', name: L('Mode spectacle', 'Showtime Mode'), cd: 16, haste: 0.5, dmg: 0.3, dur: 6, self: 0.04 },
    look: {
      rig: 'mech', scale: 3,
      prompt: 'Colossal humanoid war robot as tall as a building, broad angular steel torso with lit windows like apartment floors, tiny human pilot visible in a glass cockpit head, glowing laser cannon as the right arm, rocket pods on both shoulders, left fist clenched, team-colored painted chest plate and long waist banner, heavy stomping legs.',
    },
  }),

  /* ───────────── Champion ───────────── */
  unit({
    race: 'humans', age: 0, role: 'champion',
    name: L('Jeanne d\'Arme', 'Joan-at-Arms'),
    flavor: L('Son épée tire, son cri porte, son casque a connu mieux.', 'Her sword shoots, her voice carries, and nobody sleeps in.'),
    armorType: 'plate',
    weapon: { fx: 'sword', range: 38, cooldown: 1.15, windup: 0.34, splash: 46, knock: 150 },
    tune: { hp: 0.82, dmg: 0.85 },
    skills: [
      { id: 'warcry', name: L('Debout là-dedans !', 'Rise and Shine!'), cd: 15, radius: 230, dmg: 0.13, haste: 0.1, dur: 5 },
      {
        id: 'grenade', name: L('Et en plus, elle tire', 'It Also Shoots'),
        cd: 9, range: 300, dmg: 1.1, radius: 85, type: 'explosive', fx: 'shell', effect: 'stun', dur: 0.5,
      },
      { id: 'summon', name: L('Qui m\'aime me suive !', 'Who\'s With Me?!'), cd: 22, unit: 'humans_militia', count: 3, max: 3, life: 12 },
    ],
    technique: { id: 'laststand', name: L('Même pas mal !', 'Didn\'t Even Hurt!'), hp: 0.4 },
    look: {
      rig: 'brute', scale: 1.5,
      prompt: 'Towering muscular woman warrior with short messy blond hair, a scar across the nose and a fearless shouting face, battered dented steel plate armor with missing pieces, long torn team-colored cape and sash, gigantic broad sword with a gun barrel and trigger built into the blade resting on her right shoulder, left fist raised to rally troops.',
    },
  }),
];

/** Invocations de la race (ids libres, préfixés par la race). Elles suivent l'âge de leur propriétaire. */
export const HUMANS_SUMMONS: UnitDef[] = [
  unit({
    id: 'humans_militia', race: 'humans', age: 0, role: 'summon',
    name: L('Volontaire d\'office', 'Voluntold'),
    flavor: L('Il s\'est porté volontaire. Enfin, on l\'a porté.', 'He volunteered the moment we told him to.'),
    weapon: { type: 'pierce', fx: 'spear', range: 32 },
    tune: { hp: 1.25 },
    look: {
      rig: 'biped', scale: 0.92,
      prompt: 'Reluctant skinny villager pushed into battle, cooking pot worn as a helmet, oversized patched shirt with a team-colored rag tied around the arm, wooden pitchfork held in both hands, shaking knees, wide nervous eyes, one shoe missing.',
    },
  }),
];
