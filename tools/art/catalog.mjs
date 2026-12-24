/** Catalogue de toutes les images hors personnages : bases, tourelles, décors, icônes, effets, logo... */
import { TURRETS } from '../../src/sim/data/turrets.ts';
import { CLEAN, PAPER, TEAM } from './style.mjs';

const MARGIN = 'A thin, regular off-white cut paper margin runs around the whole silhouette.';
export const list = [];
const add = (id, prompt, o = {}) => list.push({ id, prompt, size: '2K', aspect: '1:1', transparent: true, refs: [], ...o });

/* ───────── Bases : 4 races x 6 âges, puis leurs ruines (d'après l'image intacte) ───────── */
const BASES = {
  humans: [
    'a prehistoric tribal stronghold: palisade of sharpened logs, patched leather tents, two giant crossed mammoth tusks framing the gate, skull totems, wooden lookout platform',
    'an ancient temple-fortress: white marble columns, terracotta tile roofs, bronze braziers, a heavy studded bronze double gate, a small watchtower',
    'a crooked medieval castle: grey stone towers with pointed roofs, wooden hoardings, a portcullis gate, chains, arrow slits',
    'a gunpowder-age brick bastion: angled walls, cannon ports, powder barrels, a windmill tower, a clock, an iron-bound wooden gate',
    'a modern military bunker: raw concrete, sandbags, radar dish, antenna, floodlights, a garage gate with hazard stripes, barbed wire',
    'a futuristic command citadel: white and gold armored hull, energy pylons, landing pad, satellite array, sliding hexagonal gate',
  ],
  reptiles: [
    'a giant prehistoric lizard nest: piled boulders, huge speckled eggs, ferns, dinosaur bones, a cave mouth gate lined with teeth',
    'a jungle stepped pyramid temple: mossy stone blocks, vines, torches, a gate shaped like an open snake mouth',
    'a swamp castle made of giant turtle shells and tarred logs: lizard gargoyles, lily pads, a gate shaped like crocodile jaws',
    'a swamp pirate fort: a beached wooden galleon standing on stilts, patched sails, lanterns, brass cannons, a gate in the hull',
    'a camouflaged jungle military base: dinosaur skull shaped hangar gate, bamboo watchtowers, pipes, netting, searchlights',
    'a bio-tech hive fortress: chrome dinosaur skull gate, glowing green tubes, incubator pods, plasma vents',
  ],
  machines: [
    'a stone-age golem workshop: megaliths, huge stone gears, log cranes with ropes, a gate made of two standing stones with carved eyes',
    'an ancient bronze forge temple: a giant bronze face whose mouth is the gate, water wheels, gears, smoking crucibles',
    'a clockwork castle: iron towers, an enormous clock face, chains and counterweights, chimneys, a gear-shaped gate',
    'a steam-powered factory fortress: riveted copper boilers, tall chimneys, pistons, pressure gauges, a furnace door gate',
    'an automated war factory: assembly line gate with rubber curtain, robot arms, cooling towers, antennas, warning lights',
    'a black monolithic AI citadel: smooth dark panels, one huge glowing red eye sensor above the gate, floating modules, cyan circuits',
  ],
  undead: [
    'a fossil graveyard lair: a giant ribcage forming the gate, half-buried dinosaur skulls, amber lumps, tar pits, dead trees',
    'a cursed pyramid: sandstone blocks, cracked statues, a sarcophagus-shaped gate, eerie green torches, bandages hanging everywhere',
    'a crooked gothic crypt-cathedral: broken stained glass, tilted gravestones, bats, a coffin-shaped gate, candles',
    'a ghost ship fortress: a rotten shipwreck standing upright, tattered sails, green lanterns, a skull figurehead above the gate',
    'an abandoned zombie hospital bunker: boarded windows, barricades, a wrecked ambulance as the gate, flickering lamps, drips',
    'a cyber-necropolis: server racks stacked like crypts, holographic tombstones, cables like roots, cyan and acid green lights',
  ],
};
for (const [race, ages] of Object.entries(BASES)) {
  ages.forEach((desc, age) => {
    const id = `base_${race}_${age}`;
    add(id, `One building for a 2D side-view strategy game: ${desc}. It faces RIGHT: the gate is on the right side at ground level, large enough for soldiers to walk out. Compact, tall, asymmetrical and characterful, about as tall as it is wide, with a flat base aligned to the bottom of the image. Two big team-colored flags on the roof and one team-colored banner hanging next to the gate. A few flat empty platforms on the roofs where cannons could be placed. No characters.
${PAPER} ${MARGIN} Many stacked cardboard layers give depth.
${TEAM}
${CLEAN}`);
    add(`ruin_${race}_${age}`, `Same building, same viewpoint, same style, same size and position, but completely destroyed after a battle: collapsed, torn and crumpled cardboard, burnt paper edges, broken towers lying on the ground, the flags torn. Much lower than before, a wide heap of ruins with a flat base aligned to the bottom of the image. Keep the team-colored parts in pure magenta (#FF00FF).
${CLEAN}`, { refs: [id] });
  });
}

/* ───────── Tourelles ───────── */
for (const [type, defs] of Object.entries(TURRETS)) {
  defs.forEach((d) => add(`turret_${type}_${d.age}`, `One defensive turret for a 2D side-view strategy game: ${d.prompt}. Strict side view, the weapon points horizontally to the RIGHT, standing on a small sturdy round mount. One clearly visible team-colored painted plate or cloth. Big chunky readable shapes, funny character. The whole turret fills most of the image and its mount touches the bottom.
${PAPER} ${MARGIN}
${TEAM}
${CLEAN}`, { size: '1K' }));
}

/* ───────── Murs, pièges, avant-poste ───────── */
const WALLS = [
  'prehistoric: thorn bushes, then sharpened logs, then boulders with mammoth tusks',
  'ancient: wicker fence, then bronze-plated wooden wall, then marble blocks with bronze spikes',
  'medieval: wooden barricade, then stone wall, then crenellated stone wall with iron spikes',
  'gunpowder age: barrels and planks, then gabions and brick, then thick brick bastion with small cannons',
  'modern: sandbags, then concrete blocks with barbed wire, then steel armored wall with hazard stripes',
  'futuristic: light energy fence, then hexagonal force panels, then massive white armored gate with glowing cores',
];
WALLS.forEach((w, age) => add(`wall_${age}`, `Exactly 3 separate defensive walls side by side, on one row of 3 equal cells, seen from the side for a 2D game, from the weakest on the left to the strongest on the right, ${w}. Each wall is a narrow upright obstacle, taller than wide, growing in size from left to right, standing on the same baseline at the bottom, with a small team-colored ribbon. Clear empty space between them.
${PAPER} ${MARGIN}
${TEAM}
${CLEAN}`, { size: '1K', aspect: '16:9' }));
add('traps', `Exactly 6 ground traps for a 2D side-view game on a grid of 3 columns and 2 rows, one per age: (1) pit with sharpened stakes and leaves, (2) bronze bear trap, (3) row of iron spikes on a wooden plank, (4) powder barrel with a lit fuse, (5) anti-personnel landmine with a red lamp, (6) glowing blue electric floor tile. Low, wide objects lying on the ground, seen from the side.
${PAPER} ${MARGIN}
${CLEAN}`, { size: '1K', aspect: '4:3' });
add('outposts', `Exactly 3 small neutral watch outposts side by side on one row of 3 equal cells, seen from the side for a 2D game: (1) primitive wooden lookout tower with bones and ropes, (2) medieval stone turret with a brazier and a crossbow, (3) futuristic metal tower with a rotating beacon. Each has a tall flagpole with a big team-colored flag, stands on the same baseline at the bottom, and is taller than wide.
${PAPER} ${MARGIN}
${TEAM}
${CLEAN}`, { aspect: '16:9' });

/* ───────── Décors : cinq théâtres, chacun en plans de carton ───────── */
const MAPS = {
  canyon: {
    sky: 'a warm desert sky in teal and orange paper, a big round paper sun with cut-out rays, layered torn-paper clouds hanging from thin threads',
    far: 'distant mesas, rock arches and a gigantic half-buried skeleton, in dusty orange and rust paper, slightly faded',
    mid: 'red rock pillars, cactus, broken signposts, a crooked water tower, an old wagon wheel, dry bushes',
    ground: 'dusty ochre desert ground with small stones, cracks and bones',
    front: 'dark rust-colored rocks, dry grass tufts and a cow skull',
  },
  jungle: {
    sky: 'a humid jungle sky in yellow-green and turquoise paper, volcano smoke, paper pterosaurs hanging from threads, torn-paper mist',
    far: 'a smoking volcano, waterfalls and giant tree silhouettes in faded green and blue paper',
    mid: 'huge ferns, twisted trunks, mossy stone idols, giant mushrooms, hanging vines, a dinosaur skull',
    ground: 'dark green mossy jungle ground with leaves, roots, small mushrooms and footprints',
    front: 'big dark green fern leaves and tropical flowers in orange and yellow',
  },
  scrapyard: {
    sky: 'a rusty industrial sunset sky in mustard and brick paper, thick cardboard smoke, a broken moon, tiny satellites hanging from threads',
    far: 'mountains of scrap, cranes, broken rockets and factory chimneys in faded brown and grey-blue paper, only full round gears, no emblem and no symbol of any kind',
    mid: 'piles of car wrecks, washing machines, pipes, a crooked crane magnet, barrels, old robots half buried',
    ground: 'grey-brown metal and dirt ground with bolts, plates, tire tracks and oil stains',
    front: 'dark silhouettes of gears, pipes and tires',
  },
  tundra: {
    sky: 'a cold night-blue and mint paper sky with a paper aurora borealis, a pale moon, snowflakes cut like lace hanging from threads',
    far: 'jagged ice mountains and a frozen giant mammoth inside a glacier, pale blue and white paper',
    mid: 'snowy pine trees, icicles, a frozen shipwreck, wooden sled, igloo ruins, frozen spears',
    ground: 'white and pale blue snow ground with ice cracks, footprints and small rocks',
    front: 'dark blue snowy rocks and pine branches',
  },
  necropolis: {
    sky: 'a spooky night sky in deep blue-green paper, a huge yellow moon, crooked clouds, paper bats hanging from threads',
    far: 'a crooked city of tombs, leaning mausoleums and a giant sleeping skeleton, in faded blue-green paper',
    mid: 'tilted gravestones without any text, dead twisted trees with owls, lanterns, broken statues, iron fences, a funny open coffin',
    ground: 'dark grey-green cemetery ground with bones, dead leaves, puddles and roots',
    front: 'dark iron fence pieces, thorn bushes and candles',
  },
};
const WIDE = 'Very wide horizontal strip for a side-scrolling game.';
for (const [map, m] of Object.entries(MAPS)) {
  add(`map_${map}_sky`, `${WIDE} Painted theatre backdrop: ${m.sky}. The lower third is calm and simple. Fills the whole image. No characters, no text.
${PAPER}`, { size: '4K', aspect: '21:9', transparent: false });
  add(`map_${map}_far`, `${WIDE} One single stage flat cut out of cardboard: ${m.far}. Continuous along the whole width, irregular skyline occupying the lower two thirds, solid paper down to the bottom edge, empty above the skyline. Low contrast, simple shapes, calm enough to stay in the background. No characters, no text. ${PAPER}
Transparent background above the skyline.`, { size: '4K', aspect: '4:1' });
  add(`map_${map}_mid`, `${WIDE} One row of separate cut-out stage props standing on the same bottom line, with wide empty gaps between groups: ${m.mid}. Medium contrast. No characters, no text. ${PAPER}
${CLEAN}`, { size: '4K', aspect: '4:1' });
  add(`map_${map}_ground`, `${WIDE} The floor of a paper theatre stage, seen from slightly above: ${m.ground}. The top edge is a gently wavy torn paper edge running along the whole width, below it several long horizontal layers of torn paper fill the image down to the bottom, darker toward the bottom. Few details, calm, so that characters stand out on it. No characters, no plants taller than the edge, no text. ${PAPER}
Transparent only above the torn top edge.`, { size: '4K', aspect: '8:1' });
  add(`map_${map}_front`, `${WIDE} Foreground stage props very close to the camera, standing on the bottom edge, low, with very wide empty gaps between them: ${m.front}. Dark, low detail. No characters, no text. ${PAPER}
${CLEAN}`, { size: '2K', aspect: '8:1' });
}

/* ───────── Théâtre, couverture, logo ───────── */
add('stage_curtain', `A closed theatre curtain filling the whole image: heavy pleated deep red paper curtain with golden paper fringes and tassels at the bottom, wooden stage floor edge below, cardboard spotlights at the top. Perfectly frontal and symmetrical. No text. ${PAPER}`, { size: '4K', aspect: '16:9', transparent: false });
add('stage_frame', `The front frame of a handmade cardboard puppet theatre, perfectly frontal, filling the edges of the image, with one large empty rectangular opening in the middle showing nothing: painted wooden pillars left and right, a scalloped red paper valance with golden fringe along the top, funny carved faces in the upper corners, small cardboard footlights along the bottom edge. The frame is thin: the opening takes 88 percent of the width and 80 percent of the height. No text. ${PAPER}
The opening and the outside are fully transparent.`, { size: '4K', aspect: '16:9' });
const COVER = `Epic and funny cover illustration for a video game about a chaotic brawl across the ages, seen as a paper puppet theatre: in the center a towering woman warrior in battered plate armor holding an oversized sword that is also a gun, a huge crocodile gentleman-brawler with a monocle and a cleaver, a boxing robot with giant piston fists, and an elegant thin vampire count with a red-lined cape, all charging toward the viewer in a dust cloud of torn paper. Behind them a caveman, a knight, a musketeer, a tank and a laser mecha made of cardboard fight in all directions. Paper explosions, flying confetti, wooden stage edges and red curtains on both sides.`;
add('cover_a', `${COVER} The upper third is calmer sky, left empty for a title. No text. ${PAPER}`, { size: '4K', aspect: '16:9', transparent: false });
add('cover_b', `${COVER} The left third of the image is calmer and darker, left empty for a menu, the heroes are gathered on the right. Dramatic warm spotlight. No text. ${PAPER}`, { size: '4K', aspect: '16:9', transparent: false });
const LOGO = 'Video game logo, the single word "TAPERTOU" in huge chunky wobbly capital letters cut out of thick layered cardboard and colored paper, each letter a different height and tilt, held with brass split pins, staples and tape';
add('logo_a', `${LOGO}, warm yellow letters with thick dark aubergine cardboard sides, one letter O shaped like a boxing glove hitting the T. The word must be spelled exactly T A P E R T O U. ${MARGIN} Fully transparent background, nothing else. ${PAPER}`, { aspect: '16:9' });
add('logo_b', `${LOGO}, red and yellow letters bursting out of a paper impact star, on a dark aubergine cardboard shape. The word must be spelled exactly T A P E R T O U. ${MARGIN} Fully transparent background, nothing else. ${PAPER}`, { aspect: '16:9' });
add('app_icon', `App icon: a big cardboard fist with brass split-pin knuckles punching straight out of a round red and yellow paper impact star. Very simple, very bold, readable at 32 pixels. Centered, fills the image. No text. ${PAPER} Fully transparent background.`, { size: '1K' });

/* ───────── Changement d'âge : une affiche par race et par âge ───────── */
const AGE_NAMES = ['Stone Age', 'Antiquity', 'Middle Ages', 'gunpowder and pirates age', 'modern 20th century military age', 'far future age'];
const PEOPLE = {
  humans: 'human warriors', reptiles: 'reptilian warriors (lizards, crocodiles, turtles, dinosaurs)', machines: 'walking war machines and automatons', undead: 'undead warriors (skeletons, mummies, ghosts, zombies)',
};
for (const race of Object.keys(BASES)) {
  AGE_NAMES.forEach((name, age) => add(`era_${race}_${age}`, `Wide heroic group shot of ${PEOPLE[race]} of the ${name} posing proudly and ridiculously in front of ${BASES[race][age]}. Low angle, spotlight from above, paper confetti falling, theatrical and funny. Team-colored cloth on several of them. No text. ${PAPER}
${TEAM}`, { aspect: '21:9', transparent: false }));
}

/* ───────── Icônes, en planches de 16 ───────── */
const ICONS = {
  icons_1: ['a sharp blade with a sparkle', 'a clenched fist', 'an eagle eye', 'a riveted armor plate', 'a bullet piercing a plate', 'a broken shield with a big star crack', 'a medal star', 'a war hammer', 'a lightning bolt', 'two bricks', 'a cannon turret', 'a spyglass', 'a round stone pedestal', 'a bear trap', 'a wall with spikes', 'a wrench'],
  icons_2: ['a glass dome over a tower', 'a red-hot cannon barrel', 'a pickaxe', 'a wanted poster without text with a coin', 'a stack of gold coins', 'a stopwatch', 'a price tag with a down arrow', 'an open book with a gear', 'an upward arrow with a star', 'a treasure chest full of gold', 'two interlocking gears', 'three shields side by side', 'a heart with a bandage', 'a winged badge', 'a rifle with a bayonet', 'two parallel bullets'],
  icons_3: ['a planted flag on a hill', 'a skull with a tiny helmet', 'a field radio', 'a green poison bottle', 'overlapping lizard scales', 'a crocodile bite', 'a cut-off lizard tail', 'a speckled egg hatching', 'a dinosaur head', 'an acid drop burning metal', 'a big steel bolt', 'a mechanical explosion with a gear', 'three recycling arrows', 'a small factory', 'a red laser beam', 'a crossed pair of bones'],
  icons_4: ['a red blood drop with fangs', 'a cold green breath cloud', 'a gravestone without text', 'a scythe', 'a cracked glass cannon', 'falling flaming meteors', 'a volley of flaming arrows', 'boulders falling from the sky', 'mortar shells falling', 'a bomber plane dropping bombs', 'a giant laser from a satellite', 'a supply crate with a parachute and a red cross-free heart symbol', 'soldiers jumping out of a bush', 'a bubbling green swamp', 'three charging triceratops', 'an electromagnetic pulse ring'],
  icons_5: ['an armored robot falling from the sky', 'a skeleton hand coming out of the ground', 'the grim reaper hood', 'crossed swords', 'a bow with an arrow', 'a heavy shield with a hammer', 'a galloping horse', 'a magic staff', 'a huge foot crushing the ground', 'a golden crown', 'a machine gun', 'a mortar', 'a harpoon', 'a snowflake with a lightning bolt', 'a stone wall', 'a mine cart full of gold'],
  icons_6: ['one gold coin', 'three little heads', 'an hourglass', 'a settings gear', 'a loudspeaker', 'a music note', 'four outward arrows', 'a speech bubble', 'a red target', 'a blue shield', 'a padlock', 'a green check mark', 'a red cross mark', 'a trophy cup', 'three computers connected by cables', 'a circular refresh arrow'],
  icons_7: ['a slashing sword with a cut', 'a pointed spear tip', 'a stone club', 'a round bomb', 'an energy orb', 'a pink piece of skin with a bandage painted beige', 'a brown leather jacket', 'a piece of chain mail', 'a steel plate', 'a blue energy shield', 'a green skull bubble', 'a flame', 'dizzy stars', 'a snail', 'a spider web', 'a red cracked armor'],
  icons_8: ['a play triangle', 'a pause symbol', 'a double fast-forward arrow', 'a magnifying glass', 'an eye', 'a house', 'a map with a cross', 'a crossed out loudspeaker', 'a keyboard key', 'a computer mouse', 'a robot head', 'a human head silhouette', 'a wave of tiny monsters', 'a scroll', 'a palette with a brush', 'a door with an arrow'],
};
for (const [id, names] of Object.entries(ICONS)) {
  add(id, `Exactly 16 game icons on a strict invisible grid of 4 columns and 4 rows of equal cells, one object per cell, centered, same visual size, clear empty space between them. In reading order: ${names.map((n, i) => `(${i + 1}) ${n}`).join('; ')}. Very bold simple shapes readable at 40 pixels, strong contrast, two or three paper colors per icon.
${PAPER} ${MARGIN}
${CLEAN}`);
}

/* ───────── Effets de combat ───────── */
const FX = {
  fx_explosion: ['4 columns and 2 rows', 'the 8 successive frames of one big explosion made of layered torn paper stars: (1) tiny white flash star, (2) growing yellow star, (3) large orange and yellow star, (4) huge star with red spikes and black cardboard debris, (5) star breaking apart into smoke rolls, (6) brown paper smoke curls, (7) thin smoke curls, (8) a few last scraps'],
  fx_smoke: ['4 columns and 2 rows', '8 different fluffy smoke puffs made of layered grey, white and beige paper curls and cotton, from large and dense to small and thin'],
  fx_impact: ['4 columns and 3 rows', '12 different hit impact stars cut from bright yellow, orange, white and red paper, spiky and dynamic, with a white center, varied shapes'],
  fx_words: ['4 columns and 3 rows', '12 comic onomatopoeia words in chunky wobbly cut-out paper letters, each on its own jagged colored paper burst, one word per cell, spelled exactly: "BAM!", "CLANG!", "PAF!", "BOUM!", "CRAC!", "SPLOTCH!", "ZAP!", "VLAN!", "TCHAK!", "BING!", "OUILLE!", "POUF!"'],
  fx_words2: ['3 columns and 3 rows', '9 words in chunky wobbly cut-out paper letters, each on its own jagged paper burst, one per cell, spelled exactly: "CRITIQUE!", "CRITICAL!", "ESQUIVE!", "DODGE!", "PARADE!", "PARRY!", "NIVEAU +1", "LEVEL UP!", "K.O.!"'],
  fx_confetti: ['4 columns and 3 rows', '12 different splashes of small torn red paper scraps and curled red paper ribbons flying to the right, like cartoon blood made of confetti, from small to large'],
  fx_debris: ['5 columns and 4 rows', '20 different small flying pieces: torn cardboard scraps, wooden splinters, brass split pins, gears, bolts, bones, a tooth, a boot, a helmet, a spring, stones, bent nails, a feather, a crumpled paper ball'],
  fx_slash: ['4 columns and 2 rows', '8 different curved sword slash arcs cut from white and pale yellow paper with sharp tips, sweeping from upper left to lower right, crescent shaped, dynamic'],
  fx_muzzle: ['4 columns and 2 rows', '8 different muzzle flashes pointing to the right, cut from white, yellow and orange paper, from small pistol to huge cannon'],
  fx_flames: ['4 columns and 2 rows', '8 successive frames of a looping flame made of layered red, orange and yellow paper, standing on the bottom of each cell'],
  fx_magic: ['4 columns and 4 rows', '16 magic and tech effects cut in paper: a green healing cross-free leaf spiral, a golden star burst, a blue bubble shield, a cyan lightning bolt, a second different lightning bolt, a green poison bubble cloud, a pale green ghost soul, a purple-free dark skull smoke, an ice crystal burst, a swirl of stars, a white wing pair, a yellow up arrow, a red angry vein symbol, a grey anvil, a spiral of dizziness, a glowing cyan ring'],
  fx_ground: ['4 columns and 2 rows', '8 flat ground decals seen from slightly above, wide ellipses: a crater with cracks, burnt paper hole with brown edges, a green toxic puddle, a dark oil stain, long ground cracks, a golden light circle, scattered bones, scorched track marks'],
  projectiles: ['5 columns and 4 rows', '20 projectiles all pointing or flying to the RIGHT in strict side view: grey stone, wooden javelin, feathered arrow, steel crossbow bolt, bone, big boulder, blowgun dart, lead musket ball with a small tail, iron cannonball, golden bullet with a paper streak, brass tank shell, red rocket with fins and flame, round grenade, blue plasma ball, green acid glob, pale green ghost skull, white rail slug with cyan streak, flaming arrow, flaming boulder, throwing axe'],
};
for (const [id, [grid, desc]] of Object.entries(FX)) {
  add(id, `Sprite sheet for a 2D game on a strict invisible grid of ${grid} of equal cells, one element per cell, centered, clear empty space between them: ${desc}.
${PAPER}
Fully transparent background, no grid lines, no frame, no shadow on the background.`, { aspect: grid.startsWith('4 columns and 2') ? '16:9' : grid.startsWith('4 columns and 3') || grid.startsWith('5') ? '5:4' : '1:1' });
}
add('power_props', `Sprite sheet for a 2D game on a strict invisible grid of 4 columns and 2 rows of equal cells, one object per cell, centered: (1) a flaming meteor diving toward the lower right, (2) a wooden supply crate with a white parachute, (3) a propeller bomber plane, its nose and propeller on the RIGHT side, flying to the right, plain mustard paint with a painted grinning shark mouth, no star, no roundel, no insignia, (4) an armored drop capsule with flames under it, (5) a falling bomb with fins pointing down, (6) a satellite with a big lens pointing down, (7) a bush with several pairs of angry eyes, (8) a giant bony hand coming out of the ground.
${PAPER} ${MARGIN}
${CLEAN}`, { aspect: '16:9' });
add('power_stampede', `Sprite sheet on a strict invisible grid of 4 columns and 1 row of equal cells: the same furious herd of three triceratops galloping to the RIGHT in strict side view, in 4 successive frames of a gallop cycle, same size and position in every cell, dust of torn paper at their feet.
${PAPER} ${MARGIN}
${CLEAN}`, { aspect: '21:9' });
add('power_reaper', `A giant funny grim reaper paper puppet seen from the side, facing RIGHT, hooded, swinging an enormous scythe in a wide horizontal sweep close to the ground, half body emerging from curled paper smoke, brass split-pin joints. ${PAPER} ${MARGIN}
${CLEAN}`, { aspect: '3:2' });

/* ───────── Matières et petites pièces pour l'interface ───────── */
const FLAT = 'Perfectly flat, evenly lit, seen from straight above, uniform from edge to edge, no object, no text, no vignette, no shadow. Seamless repeating texture.';
add('tex_kraft', `Texture of plain kraft brown cardboard with fine paper fibers. ${FLAT}`, { size: '1K', transparent: false });
add('tex_paper', `Texture of thick off-white construction paper with visible grain. ${FLAT}`, { size: '1K', transparent: false });
add('tex_dark', `Texture of thick dark aubergine construction paper (#1A1126) with subtle visible grain. ${FLAT}`, { size: '1K', transparent: false });
add('tex_wood', `Texture of horizontal old wooden theatre stage planks, warm brown, with nails. ${FLAT}`, { size: '1K', transparent: false });
add('ui_bits', `Sprite sheet on a strict invisible grid of 4 columns and 4 rows of equal cells, one craft supply per cell, centered, seen from straight above: (1) strip of beige masking tape with torn ends, (2) strip of transparent yellowish sticky tape, (3) strip of red tape, (4) brass split pin head, (5) red push pin, (6) metal staple, (7) metal paper clip, (8) wooden clothespin, (9) round blank price tag with a string, (10) blank cardboard sign on a wooden stick, (11) blank torn paper note, (12) blank paper ribbon banner, (13) round blank paper seal with scalloped edge, (14) blank paper arrow pointing right, (15) blank paper speech bubble, (16) curled paper corner.
${PAPER}
${CLEAN}`);
