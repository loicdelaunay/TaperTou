import type {
  AgeId, Difficulty, EffectKind, LText, MapId, MutatorId, Personality, RaceId, TechMod, TurretType, UnitRole,
} from '../types';

/* ───────────────────────── Format d'une mission ───────────────────────── */

/**
 * Une mission est une fiche : un camp adverse, des objectifs, et des déclencheurs « quand ceci, alors cela ».
 * Le moteur (src/sim/modes/campaign.ts) ne connaît aucune mission en particulier : pour en créer une, on ajoute une
 * fiche à MISSIONS. Les effectifs et les PV sont écrits pour un joueur seul, le moteur les adapte à deux ou trois.
 */
export interface MissionDef {
  id: string;
  /** Race imposée au premier joueur ; les suivants choisissent la leur. */
  race: RaceId;
  /** Place dans l'histoire, de 1 à 12. */
  order: number;
  /** Place dans le chapitre de la race. */
  chapter: 1 | 2 | 3;
  title: LText;
  briefing: LText;
  /** Règles particulières, à afficher en clair avant de lancer. */
  rules: readonly LText[];
  map: MapId;
  startAge: AgeId;
  maxAge: AgeId;
  /** Défis imposés, en plus de ceux du salon. */
  mutators?: readonly MutatorId[];
  /** Or de départ de chaque joueur ; absent = celui de l'âge. */
  gold?: number;
  /** Avantages et handicaps des joueurs. */
  mods?: readonly TechMod[];
  /** Population maximale de chaque joueur. */
  pop?: number;
  /** Défenses déjà en place chez les joueurs. */
  fort?: Fort;
  foes: readonly MissionFoe[];
  /** Multiplie l'effectif des troupes qui sortent du camp ennemi, mais ni les personnages (avec une clé) ni les embuscades. 1 par défaut. */
  horde?: number;
  /** Avant-postes, placés comme un Spot. */
  outposts?: readonly number[];
  /** Face à un portail : où les troupes attendent. 0,5 par défaut ; une clé = cette unité, qu'elles escortent. */
  line?: number | string;
  /** Jauges propres à la mission, lues par `var:nom`. */
  meters?: readonly Meter[];
  objectives: readonly ObjectiveDef[];
  triggers: readonly Trigger[];
  /** Répliques de fin. */
  outro: { win: readonly Line[]; lose: readonly Line[] };
}

export interface MissionFoe {
  /** Nom propre, le même dans toutes les langues. */
  name: string;
  race: RaceId;
  /** Une vraie IA, ou `script` : ses troupes ne viennent que des déclencheurs. */
  brain: { difficulty: Difficulty; personality: Personality } | 'script';
  /** Portail indestructible à la place d'une base. */
  portal?: true;
  age?: AgeId;
  /** Or de départ en plus. */
  gold?: number;
  mods?: readonly TechMod[];
  fort?: Fort;
  /** Son champion est un personnage du scénario : l'IA ne peut pas l'acheter. */
  noChampion?: true;
  /** Camp ajouté seulement à partir de ce nombre de joueurs. */
  from?: 2 | 3;
}
export interface Fort {
  wall?: 1 | 2 | 3;
  turrets?: readonly TurretType[];
}

/** Une réplique. `who` = unité qui sert de portrait ; sans `name`, c'est aussi son nom qui s'affiche. */
export interface Line {
  who: string;
  name?: LText;
  text: LText;
}

/** Ce qu'une mission sait mesurer. Les clés désignent les unités d'un scénario (champ `key`). */
export type Measure =
  | 'time' // secondes depuis le début
  | 'baseHp' // % de PV de la base alliée la plus abîmée
  | 'siege' // % de destruction des bases adverses, 100 quand tout est rasé
  | 'age' // âge allié le plus avancé, 0 à 5
  | 'kills' // unités abattues par les joueurs
  | 'losses' | 'falls' // troupes perdues et K.-O. du champion, en moyenne par joueur
  | 'bought' | 'mine' | 'turrets' | 'techs' | 'powers' // achats, niveau de mine, tourelles debout, recherches, pouvoirs lancés
  | 'gold' // or du joueur le moins riche
  | 'heroes' // sorties des champions des joueurs
  | 'outpost' | 'grip' | 'foeOutpost' // secondes tenues par les joueurs (total, sans interruption), par l'adversaire (total)
  | 'broke' // secondes passées sans troupe et sans de quoi en acheter
  | `kills:${UnitRole}`
  | `held:${number}` // 1 si les joueurs tiennent cet avant-poste
  | `base:${number}` // % de destruction de cette base adverse
  | `hp:${string}` // % de PV de ces unités : 100 avant leur arrivée, 0 après leur chute
  | `ko:${string}` // l'inverse : 0 avant leur arrivée, 100 quand elles sont toutes tombées
  | `left:${string}` // combien sont debout ou en route
  | `down:${string}` // combien sont tombées
  | `trip:${string}` // % du chemin parcouru entre les deux camps
  | `since:${string}` // secondes depuis le dernier départ de ce déclencheur, -1 avant
  | `done:${string}` // 1 si l'objectif est rempli
  | `var:${string}`; // jauge ou compteur de la mission
export type Cond = readonly [what: Measure, op: '>=' | '<=', value: number];
export type When = Cond | readonly Cond[]; // une liste = toutes à la fois

/** 0 = porte de la base alliée de devant, 1 = porte de l'adversaire. Ou près d'une unité du scénario. */
export type Spot = number | { by: string; off: number };

export interface ObjectiveDef {
  id: string;
  /** Les objectifs principaux donnent la victoire, les autres une étoile chacun (deux au plus). */
  main: boolean;
  text: LText;
  track: Measure;
  target: number;
  /** Cible multipliée par le nombre de joueurs. */
  each?: true;
  /** `keep` : à respecter jusqu'au bout, rempli à la victoire. `final` : `target` est vérifié à la victoire. */
  mode?: 'keep' | 'final';
  /** Raté si la condition arrive avant. */
  fail?: When;
  /** Raté après ce délai, en secondes depuis le début (à afficher en compte à rebours). */
  deadline?: number;
  /** Révélé quand cet objectif est rempli ; absent = connu dès le début. */
  after?: string;
  /** Comment afficher la progression. */
  show: 'count' | 'percent' | 'time' | 'none';
}

export interface Trigger {
  id: string;
  when: When;
  /** Se répète toutes les `every` secondes tant que la condition est vraie, `times` fois au plus. */
  every?: number;
  times?: number;
  do: readonly Action[];
}

export type Action =
  /**
   * Sans `urgent`, un groupe attend 40 s de silence et disparaît s'il a trop attendu : l'action passe avant les bons mots.
   * `until` : une consigne, qui ne se dit plus une fois cet objectif rempli.
   */
  | { a: 'say'; lines: readonly Line[]; urgent?: true; until?: string }
  | {
      a: 'spawn';
      units: Readonly<Record<string, number>>;
      /**
       * ally = offert à chaque joueur debout (un personnage unique, avec `boss`, ne l'est qu'au premier).
       * Sinon, camp ennemi d'où sortent les troupes : le premier debout par défaut.
       */
      side?: 'ally' | number;
      key?: string;
      level?: number;
      /** Secondes entre deux sorties. */
      gap?: number;
      /** Apparition directe sur le terrain plutôt que par la porte. */
      at?: Spot;
      /** Poste à tenir. */
      post?: Spot;
      /** Effectif en plus à chaque répétition du déclencheur (0,2 = +20 % de l'effectif de départ). */
      grow?: number;
      /** Secondes avant de repartir. */
      life?: number;
      /** Personnage unique. Un champion est à l'échelle de l'âge de son camp, sauf si `age` est précisé. */
      boss?: { hp: number; dmg: number; size: number; age?: AgeId };
    }
  | { a: 'gold'; amount: number }
  /** En part de l'expérience à réunir pour l'âge suivant : 0,8 = il ne manque presque plus rien. */
  | { a: 'xp'; share: number }
  | { a: 'unlockAge'; age: AgeId }
  /** Âge d'un camp ennemi scripté (change la force de ses champions et de ses pouvoirs). */
  | { a: 'foeAge'; age: AgeId; foe?: number }
  | { a: 'power'; race: RaceId; slot: 0 | 1 | 2; at: 'crowd' | Spot; side?: 'ally' }
  | { a: 'effect'; key: string; k: EffectKind; dur: number; p: number }
  /** Fractions des PV max. */
  | { a: 'heal' | 'shield'; key: string; amount: number }
  /** Envoie des unités quelque part ; to = null leur rend leur liberté. */
  | { a: 'order'; key: string; to: Spot | null; fight?: boolean }
  /** Champ de force d'une base ennemie : intouchable tant qu'il est fermé. */
  | { a: 'field'; foe: number; up: boolean }
  | { a: 'add'; what: string; n: number };

/** Jauge qui monte et descend toute seule, bornée entre 0 et 100. */
export interface Meter {
  name: string;
  /** Par seconde, et en plus par seconde et par ennemi debout. */
  rate: number;
  perFoe: number;
  /** En plus par seconde et par unité de cette clé. */
  perKey?: Readonly<Record<string, number>>;
  perKill: number;
}


/* ───────────────────────── Distribution ───────────────────────── */

const L = (fr: string, en: string): LText => ({ fr, en });
/** Une voix : le portrait est une unité, dont le nom sert par défaut. */
const voice = (who: string, name?: LText) => (fr: string, en: string): Line => ({ who, text: L(fr, en), ...(name ? { name } : {}) });

const jeanne = voice('humans_champion');
const croc = voice('reptiles_champion');
const torgnole = voice('machines_champion');
const comte = voice('undead_champion');
const gadin = voice('humans_0_melee', L('Caporal Gadin', 'Corporal Tumble'));
const kiki = voice('reptiles_0_fast', L('Kiki', 'Kiki'));
const mamie = voice('reptiles_0_giant', L('Mamie Tricote', 'Granny Purl'));
const notice = voice('machines_0_special', L('La Notice', 'The Manual'));
const hotline = voice('machines_1_special', L('Service après-vente', 'Customer Service'));
const suaire = voice('undead_2_special', L('Maître Suaire', 'Mr. Shroud'));

const say = (...lines: Line[]): Action => ({ a: 'say', lines });
/** Répliques qui portent l'histoire ou expliquent un objectif : elles ne sont jamais sautées. */
const tell = (...lines: Line[]): Action => ({ a: 'say', lines, urgent: true });
/** Consigne d'un objectif : un joueur en avance sur la leçon ne l'entend pas. */
const teach = (goal: string, ...lines: Line[]): Action => ({ a: 'say', lines, urgent: true, until: goal });
const between = (from: number, to: number): Cond[] => [['time', '>=', from], ['time', '<=', to]];
const mul = (stat: TechMod['stat'], value: number, roles?: UnitRole[]): TechMod => ({ stat, op: 'mul', value, ...(roles ? { roles } : {}) });
/** Économie d'un camp dirigé par une IA : 0,7 = 30 % de revenus en moins. */
const purse = (k: number): TechMod[] => [mul('goldPassive', k), mul('goldMine', k)];

/*
 * L'HISTOIRE. Les quatre peuples veulent signer la paix, mais le seul stylo du monde change sans cesse de mains, et
 * chacun y voit autre chose : un stylo (Jeanne), un cure-dent (Croc-Monsieur), la pièce 47-B (T0RGN0L3), un pieu (le Comte).
 * Chaque chapitre raconte la même journée dans la version de son héros, et le héros suivant en est le boss.
 */

/* ───────────────────────── Humains : la version de Jeanne ───────────────────────── */

const HUMANS: MissionDef[] = [
  {
    id: 'humans_1', race: 'humans', order: 1, chapter: 1, map: 'canyon', startAge: 0, maxAge: 1, gold: 260,
    title: L('Leçon de baffes', 'Slapping 101'),
    briefing: L(
      'Demain, les quatre peuples signent enfin la paix. Ce soir, Jeanne entraîne le service d\'ordre. Au programme : acheter, miner, viser, réfléchir un peu, taper beaucoup.',
      'Tomorrow, the four peoples finally sign a peace treaty. Tonight, Joan trains the security team. On the menu: buying, mining, aiming, a little thinking, a lot of hitting.',
    ),
    rules: [
      L('Mission d\'initiation : suis les objectifs un par un.', 'Training mission: follow the objectives one by one.'),
      L('Tes troupes gardent le milieu du terrain jusqu\'à l\'assaut final.', 'Your troops hold the middle of the field until the final assault.'),
    ],
    // Des adversaires pour rire et une base solide : on ne rate pas sa première leçon.
    mods: [mul('baseHp', 1.5)],
    foes: [{ name: 'Kiki & Co', race: 'reptiles', brain: 'script', mods: [mul('baseHp', 0.9), mul('dmg', 0.5)] }],
    objectives: [
      { id: 'troops', main: true, text: L('Achète 3 troupes', 'Buy 3 troops'), track: 'bought', target: 3, show: 'count' },
      { id: 'mine', main: true, after: 'troops', text: L('Améliore ta mine', 'Upgrade your mine'), track: 'mine', target: 1, show: 'none' },
      { id: 'turret', main: true, after: 'mine', text: L('Installe une tourelle', 'Build a turret'), track: 'turrets', target: 1, show: 'none' },
      { id: 'power', main: true, after: 'turret', text: L('Lance ton pouvoir sur les reptiles', 'Cast your power on the reptiles'), track: 'powers', target: 1, show: 'none' },
      { id: 'tech', main: true, after: 'power', text: L('Lance une recherche', 'Research a technology'), track: 'techs', target: 1, show: 'none' },
      { id: 'age', main: true, after: 'tech', text: L('Passe à l\'Antiquité', 'Reach Antiquity'), track: 'age', target: 1, show: 'none' },
      { id: 'camp', main: true, after: 'age', text: L('Rase le camp des reptiles', 'Flatten the reptile camp'), track: 'siege', target: 100, show: 'percent' },
      { id: 'hero', main: false, text: L('Envoie ton champion au combat', 'Send your champion into battle'), track: 'heroes', target: 1, show: 'none' },
      {
        id: 'tidy', main: false, mode: 'keep', text: L('Garde ta base au-dessus de 75 % de PV', 'Keep your base above 75% HP'),
        track: 'baseHp', target: 100, fail: ['baseHp', '<=', 75], show: 'percent',
      },
    ],
    triggers: [
      // Le camp reste fermé pendant les leçons : sans adversaires, plus rien à apprendre.
      { id: 'closed', when: ['time', '>=', 0], do: [{ a: 'field', foe: 0, up: true }] },
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          jeanne('Demain, on signe la paix. Ce soir, on apprend à taper. Au cas où.', 'Tomorrow we sign the treaty. Tonight we practise punching. Just in case.'),
          gadin('Chef, j\'ai perdu mon gourdin.', 'Chief, I lost my club.'),
          jeanne('Achète trois troupes. Elles se battent toutes seules, elles ont l\'habitude.', 'Buy three troops. They fight on their own. They\'re used to it.'),
        )],
      },
      { id: 'scouts', when: ['time', '>=', 40], every: 44, do: [{ a: 'spawn', units: { reptiles_0_melee: 2 }, grow: 0.12 }] },
      { id: 'bonus', when: ['done:troops', '>=', 1], do: [{ a: 'gold', amount: 160 }] },
      {
        id: 'mine', when: [['done:troops', '>=', 1], ['mine', '<=', 0]], do: [teach('mine',
          jeanne('Une armée, ça mange. Améliore la mine : l\'or rentre tout seul, et plus vite.', 'Armies eat. Upgrade the mine: gold comes in by itself, only faster.'),
        )],
      },
      {
        id: 'turret', when: [['done:mine', '>=', 1], ['turrets', '<=', 0]], do: [{ a: 'gold', amount: 150 }, teach('turret',
          jeanne('Pose une tourelle sur un socle de ta base. Elle, au moins, ne dort jamais.', 'Put a turret on one of your base sockets. That one, at least, never sleeps.'),
          gadin('Je ne dormais pas. Je surveillais mes paupières.', 'I wasn\'t sleeping. I was guarding my eyelids.'),
        )],
      },
      {
        id: 'pack', when: [['done:mine', '>=', 1], ['turrets', '>=', 1]], do: [{ a: 'spawn', units: { reptiles_0_melee: 5 }, gap: 0.1 }, teach('power',
          gadin('Chef ! Ils arrivent en paquet !', 'Chief! They\'re coming in bulk!'),
          jeanne('Parfait. Choisis ton pouvoir et vise le milieu du paquet.', 'Perfect. Pick your power and aim for the middle of the bulk.'),
        )],
      },
      {
        id: 'tech', when: [['done:power', '>=', 1], ['techs', '<=', 0]], do: [{ a: 'gold', amount: 120 }, teach('tech',
          jeanne('Ça, c\'était le ciel. Au tour du cerveau : ouvre les Technologies et lance une recherche.', 'That was the sky\'s turn. Now for the brain: open Technologies and start some research.'),
        )],
      },
      {
        id: 'age', when: [['done:tech', '>=', 1], ['age', '<=', 0]], do: [{ a: 'gold', amount: 400 }, { a: 'xp', share: 0.8 }, teach('age',
          jeanne('Se battre donne de l\'expérience. Jauge pleine ? Paie, et change d\'âge : tout s\'améliore.', 'Fighting earns experience. Gauge full? Pay up and change age: everything gets better.'),
          gadin('On aura des sandales ?', 'Will we get sandals?'),
        )],
      },
      {
        id: 'assault', when: ['done:age', '>=', 1], do: [{ a: 'field', foe: 0, up: false }, tell(
          jeanne('Des sandales pour tout le monde ! Et maintenant, on rase ce camp de chapardeurs.', 'Sandals for everyone! Now let\'s flatten that den of thieves.'),
          jeanne('Achète des troupes tant que tu peux : elles foncent toutes seules.', 'Buy as many troops as you can: they charge all by themselves.'),
        )],
      },
    ],
    outro: {
      win: [
        gadin('Victoire ! On signe où ?', 'Victory! Where do we sign?'),
        jeanne('Juste ici, avec mon sty… Où est mon stylo ?', 'Right here, with my pe… Where is my pen?'),
        kiki('Grrouik ! (Traduction : « Un bâton ! »)', 'Screeonk! (Translation: "Stick!")'),
      ],
      lose: [jeanne('On reprend depuis le début. Gadin, lâche ce caillou.', 'Let\'s take it from the top. Tumble, drop that rock.')],
    },
  },
  {
    id: 'humans_2', race: 'humans', order: 2, chapter: 2, map: 'jungle', startAge: 0, maxAge: 2,
    title: L('Avant midi pile', 'High Noon, Sharp'),
    briefing: L(
      'Un raptor s\'est sauvé avec le stylo de Jeanne, le seul du monde. Or la cérémonie commence à midi. Il reste douze minutes pour fouiller le village des Écailleux, poliment ou non.',
      'A raptor ran off with Joan\'s pen, the only one in the world. The ceremony starts at noon. You have twelve minutes to search the Scalies\' village, politely or otherwise.',
    ),
    rules: [
      L('Rase la base ennemie avant la fin du compte à rebours.', 'Flatten the enemy base before the countdown ends.'),
      L('L\'avant-poste du milieu rapporte de l\'or à celui qui le tient.', 'The outpost in the middle pays gold to whoever holds it.'),
    ],
    foes: [
      { name: 'Croqueville', race: 'reptiles', brain: { difficulty: 'easy', personality: 'balanced' }, noChampion: true, mods: [mul('baseHp', 0.75), ...purse(0.55)] },
      { name: 'Marigot-les-Bains', race: 'reptiles', brain: { difficulty: 'easy', personality: 'economist' }, noChampion: true, mods: [mul('baseHp', 0.75), ...purse(0.55)], from: 2 },
      { name: 'Vase-sur-Mer', race: 'reptiles', brain: { difficulty: 'easy', personality: 'balanced' }, noChampion: true, mods: [mul('baseHp', 0.75), ...purse(0.55)], from: 3 },
    ],
    outposts: [0.5],
    objectives: [
      { id: 'village', main: true, text: L('Rase le village avant midi', 'Flatten the village before noon'), track: 'siege', target: 100, deadline: 720, show: 'percent' },
      { id: 'post', main: false, text: L('Tiens l\'avant-poste 2 minutes en tout', 'Hold the outpost for 2 minutes in total'), track: 'outpost', target: 120, show: 'time' },
      { id: 'early', main: false, text: L('Termine avec 3 minutes d\'avance', 'Finish 3 minutes early'), track: 'siege', target: 100, deadline: 540, show: 'percent' },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          jeanne('Pas de stylo, pas de signature. Pas de signature, pas de paix. En avant !', 'No pen, no signature. No signature, no peace. Forward!'),
          gadin('On pourrait signer au crayon ?', 'Couldn\'t we sign in pencil?'),
          jeanne('Gadin.', 'Tumble.'),
        )],
      },
      {
        id: 'sun', when: ['time', '>=', 170], do: [say(
          gadin('Il est presque midi, chef. J\'ai regardé le soleil. Maintenant, je ne vois plus rien.', 'It\'s nearly noon, chief. I checked the sun. Now I can\'t see a thing.'),
        )],
      },
      {
        id: 'knock', when: ['siege', '>=', 30], do: [tell(
          croc('On frappe, à cette heure-ci ? Un dimanche ?', 'Knocking, at this hour? On a Sunday?'),
          jeanne('Rends-moi mon stylo !', 'Give me back my pen!'),
          croc('Quel stylo, très chère ?', 'What pen, my dear?'),
        )],
      },
      {
        id: 'hurry', when: ['time', '>=', 480], do: [say(
          jeanne('Midi dans quatre minutes. On accélère, avec les pieds et avec les poings.', 'Noon in four minutes. Speed up, feet and fists alike.'),
        )],
      },
      {
        id: 'almost', when: ['time', '>=', 660], do: [tell(
          gadin('Midi moins une ! J\'entends déjà les trompettes !', 'One minute to noon! I can hear the trumpets already!'),
        )],
      },
    ],
    outro: {
      win: [
        jeanne('Je l\'ai ! Mâchouillé, mais je l\'ai.', 'Got it! A bit chewed, but I\'ve got it.'),
        croc('Mon cure-dent ! Madame, vous aurez de mes nouvelles.', 'My toothpick! Madam, you shall hear from me.'),
      ],
      lose: [gadin('C\'est fini, chef. Tout le monde est parti déjeuner.', 'It\'s over, chief. Everybody\'s gone to lunch.')],
    },
  },
  {
    id: 'humans_3', race: 'humans', order: 3, chapter: 3, map: 'canyon', startAge: 1, maxAge: 3, gold: 520, fort: { wall: 2, turrets: ['gunner'] }, line: 0.2,
    title: L('Le siège de Fort-Gribouille', 'The Siege of Fort Scribble'),
    briefing: L(
      'Jeanne a récupéré son stylo. Croc-Monsieur veut récupérer son cure-dent, et il arrive avec tout le marais. Évidemment, c\'est le même objet. Fort-Gribouille doit tenir.',
      'Joan got her pen back. Lord Chompion wants his toothpick back, and he is bringing the whole swamp. Naturally, it is the same object. Fort Scribble must hold.',
    ),
    rules: [
      L('L\'ennemi sort d\'un portail indestructible : ici, on défend, il n\'y a rien à raser.', 'The enemy pours out of an indestructible portal: you defend, there is nothing to flatten.'),
      L('Le fort commence avec un mur et une tourelle.', 'The fort starts with a wall and a turret.'),
    ],
    foes: [{ name: 'Croqueville', race: 'reptiles', brain: 'script', portal: true }],
    horde: 3,
    objectives: [
      { id: 'hold', main: true, text: L('Tiens le fort jusqu\'à l\'arrivée de Croc-Monsieur', 'Hold the fort until Lord Chompion arrives'), track: 'time', target: 390, show: 'time' },
      { id: 'croc', main: true, after: 'hold', text: L('Mets Croc-Monsieur K.-O.', 'Knock out Lord Chompion'), track: 'ko:croc', target: 100, show: 'percent' },
      {
        id: 'half', main: false, mode: 'keep', text: L('Garde le fort au-dessus de 60 % de PV', 'Keep the fort above 60% HP'),
        track: 'baseHp', target: 100, fail: ['baseHp', '<=', 60], show: 'percent',
      },
      {
        id: 'quick', main: false, after: 'hold', text: L('K.-O. en moins de 60 secondes', 'Knock him out within 60 seconds'),
        track: 'ko:croc', target: 100, fail: ['since:boss', '>=', 60], show: 'percent',
      },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          jeanne('Le fort tiendra. Je l\'ai dessiné moi-même.', 'The fort will hold. I drew it myself.'),
          gadin('Au crayon, chef ?', 'In pencil, chief?'),
          jeanne('À l\'encre. Avec MON stylo.', 'In ink. With MY pen.'),
        )],
      },
      { id: 'w1', when: ['time', '>=', 24], do: [{ a: 'spawn', units: { reptiles_1_melee: 4 } }] },
      { id: 'w2', when: ['time', '>=', 62], do: [{ a: 'spawn', units: { reptiles_1_melee: 4, reptiles_1_ranged: 3 } }] },
      { id: 'w3', when: ['time', '>=', 102], do: [{ a: 'spawn', units: { reptiles_1_fast: 5 } }] },
      { id: 'w4', when: ['time', '>=', 142], do: [{ a: 'spawn', units: { reptiles_1_heavy: 1, reptiles_1_melee: 4, reptiles_1_ranged: 2, reptiles_1_special: 1 } }] },
      {
        id: 'demand', when: ['time', '>=', 160], do: [say(
          croc('Rendez-moi ce cure-dent, et personne ne sera mordu sans serviette.', 'Return the toothpick, and nobody gets bitten without a napkin.'),
        )],
      },
      { id: 'w5', when: ['time', '>=', 188], do: [{ a: 'foeAge', age: 2 }, { a: 'spawn', units: { reptiles_2_heavy: 1, reptiles_2_melee: 3 } }] },
      { id: 'w6', when: ['time', '>=', 236], do: [{ a: 'spawn', units: { reptiles_2_fast: 3, reptiles_2_ranged: 2 } }] },
      {
        id: 'w7', when: ['time', '>=', 284], do: [{ a: 'spawn', units: { reptiles_2_giant: 1 }, key: 'castle', boss: { hp: 0.6, dmg: 0.6, size: 1 } }, say(
          gadin('Chef, ils ont amené un donjon. Avec des pattes.', 'Chief, they brought a castle. It has legs.'),
        )],
      },
      { id: 'w8', when: ['time', '>=', 330], do: [{ a: 'spawn', units: { reptiles_2_heavy: 1, reptiles_2_melee: 2, reptiles_2_ranged: 2 } }] },
      {
        id: 'relief', when: ['since:boss', '>=', 5], do: [{ a: 'spawn', side: 'ally', units: { humans_2_melee: 4, humans_2_ranged: 3, humans_2_heavy: 1 } }, tell(
          gadin('Chef ! J\'ai retrouvé des renforts. Et mon gourdin !', 'Chief! I found reinforcements. And my club!'),
        )],
      },
      {
        id: 'boss', when: ['done:hold', '>=', 1], do: [
          { a: 'spawn', units: { reptiles_champion: 1 }, key: 'croc', level: 2, boss: { hp: 1.8, dmg: 0.7, size: 1.45, age: 2 } },
          { a: 'spawn', units: { reptiles_2_melee: 2, reptiles_2_ranged: 2 } },
          tell(croc('Puisqu\'il faut tout faire soi-même… Serviette !', 'If one must do everything oneself… Napkin!')),
        ],
      },
      { id: 'pressure', when: [['since:boss', '>=', 30], ['ko:croc', '<=', 99]], every: 38, do: [{ a: 'spawn', units: { reptiles_2_melee: 2, reptiles_2_ranged: 1 } }] },
      { id: 'snack', when: ['ko:croc', '>=', 30], do: [{ a: 'heal', key: 'croc', amount: 0.1 }, tell(croc('Un petit creux. Vous permettez ?', 'Feeling peckish. Do you mind?'))] },
      {
        id: 'dinner', when: ['ko:croc', '>=', 55], do: [
          { a: 'spawn', units: { reptiles_2_fast: 4 }, gap: 0.1 },
          { a: 'effect', key: 'croc', k: 'haste', dur: 12, p: 0.4 },
          tell(croc('Les enfants, à table !', 'Children, dinner is served!')),
        ],
      },
      { id: 'stampede', when: ['ko:croc', '>=', 78], do: [{ a: 'power', race: 'reptiles', slot: 2, at: 'crowd' }, { a: 'effect', key: 'croc', k: 'might', dur: 20, p: 0.35 }] },
    ],
    outro: {
      win: [
        croc('Soit. Gardez-le. Il pique les gencives.', 'Very well. Keep it. It is murder on the gums.'),
        jeanne('La paix est sauvée ! … Pourquoi mon stylo s\'envole ?', 'Peace is saved! … Why is my pen flying away?'),
        torgnole('Bip. Aimant activé.', 'Beep. Magnet engaged.'),
      ],
      lose: [jeanne('Fort-Gribouille est gommé.', 'Fort Scribble has been erased.')],
    },
  },
];

/* ───────────────────────── Reptiliens : la version de Croc-Monsieur ───────────────────────── */

const REPTILES: MissionDef[] = [
  {
    id: 'reptiles_1', race: 'reptiles', order: 4, chapter: 1, map: 'jungle', startAge: 0, maxAge: 0,
    title: L('C\'est dimanche', 'It\'s Sunday'),
    briefing: L(
      'Version de Croc-Monsieur. Dimanche, jour de sieste. Kiki lui rapporte un bâton : le cure-dent parfait. Et voilà que des humains débarquent en hurlant « stylo ». Quel stylo ?',
      'Lord Chompion\'s version. Sunday, nap day. Kiki fetches him a stick: the perfect toothpick. Then humans barge in, shouting "pen". What pen?',
    ),
    rules: [
      L('On n\'évolue pas le dimanche : tu restes à la Préhistoire jusqu\'au bout.', 'No evolving on Sundays: you stay in the Stone Age to the end.'),
      L('L\'ennemi, lui, change d\'âge. Tiens jusqu\'au dîner.', 'The enemy does change ages. Hold out until dinner.'),
    ],
    foes: [{ name: 'Fort-Gribouille', race: 'humans', brain: 'script', portal: true }],
    horde: 1,
    line: 0.35,
    outposts: [0.35],
    objectives: [
      { id: 'dinner', main: true, text: L('Tiens 7 min 30, jusqu\'au dîner', 'Hold out for 7:30, until dinner'), track: 'time', target: 450, show: 'time' },
      {
        id: 'nap', main: false, mode: 'keep', text: L('Garde ta base au-dessus de 60 % de PV', 'Keep your base above 60% HP'),
        track: 'baseHp', target: 100, fail: ['baseHp', '<=', 60], show: 'percent',
      },
      { id: 'sarge', main: false, text: L('Mets les 3 sergents K.-O.', 'Knock out the 3 sergeants'), track: 'down:sgt', target: 3, show: 'count' },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          croc('Oubliez la version de Jeanne. Moi, je faisais la sieste.', 'Forget Joan\'s version. I was having a nap.'),
          kiki('Grrouik ! (Traduction : « Cadeau ! »)', 'Screeonk! (Translation: "Present!")'),
          croc('Un cure-dent ! Brave petit.', 'A toothpick! Good boy.'),
        )],
      },
      { id: 'a', when: between(16, 140), every: 28, do: [{ a: 'spawn', units: { humans_0_melee: 2, humans_0_ranged: 1 }, grow: 0.3 }] },
      {
        id: 'pen', when: ['time', '>=', 42], do: [say(
          jeanne('RENDS-MOI CE STYLO !', 'GIVE ME BACK THAT PEN!'),
          croc('Un dimanche ? Mais enfin, madame.', 'On a Sunday? Madam, please.'),
        )],
      },
      { id: 'riders', when: ['time', '>=', 100], do: [{ a: 'spawn', units: { humans_0_fast: 3 } }] },
      {
        id: 'sgt1', when: ['time', '>=', 125], do: [{ a: 'spawn', units: { humans_0_heavy: 1 }, key: 'sgt', level: 3 }, tell(
          jeanne('Premier sergent ! Montrez-leur comment on réveille quelqu\'un.', 'First sergeant! Show them how we wake people up.'),
        )],
      },
      {
        id: 'sandals', when: ['time', '>=', 165], do: [{ a: 'foeAge', age: 1 }, say(
          croc('Des sandales. Avec des chaussettes. Quelle horreur.', 'Sandals. With socks. Ghastly.'),
        )],
      },
      { id: 'b', when: between(166, 300), every: 29, do: [{ a: 'spawn', units: { humans_1_melee: 2, humans_1_ranged: 1, humans_0_melee: 1 }, grow: 0.25 }] },
      {
        id: 'sgt2', when: ['time', '>=', 235], do: [{ a: 'spawn', units: { humans_1_heavy: 1 }, key: 'sgt', level: 2 }, tell(
          jeanne('Deuxième sergent ! Et cette fois, on ne prend pas le thé.', 'Second sergeant! And no stopping for tea this time.'),
        )],
      },
      {
        id: 'evolve', when: ['time', '>=', 255], do: [say(
          croc('Évoluer ? Un dimanche ? Et pourquoi pas travailler, tant qu\'on y est ?', 'Evolve? On a Sunday? Why not work, while we\'re at it?'),
        )],
      },
      { id: 'c', when: between(306, 425), every: 30, do: [{ a: 'spawn', units: { humans_1_melee: 4, humans_1_ranged: 3 }, grow: 0.15 }] },
      {
        id: 'friends', when: ['time', '>=', 322], do: [{ a: 'spawn', side: 'ally', units: { reptiles_0_fast: 3 } }, tell(
          kiki('Grrouik ! (Traduction : « J\'ai ramené des copains ! »)', 'Screeonk! (Translation: "I brought friends!")'),
        )],
      },
      {
        id: 'sgt3', when: ['time', '>=', 345], do: [{ a: 'spawn', units: { humans_1_melee: 3, humans_1_special: 1 } }, { a: 'spawn', units: { humans_1_heavy: 1 }, key: 'sgt', level: 3 }, tell(
          jeanne('Dernier sergent. Après lui, il ne me reste que Gadin.', 'Last sergeant. After him, all I have left is Tumble.'),
        )],
      },
      { id: 'rescue', when: ['baseHp', '<=', 40], do: [{ a: 'power', race: 'reptiles', slot: 2, side: 'ally', at: 'crowd' }] },
      { id: 'last', when: ['time', '>=', 408], do: [{ a: 'spawn', units: { humans_1_fast: 5 }, gap: 0.1 }] },
      {
        id: 'table', when: ['time', '>=', 418], do: [say(
          croc('Encore trente secondes. Quelqu\'un met la table ?', 'Thirty seconds to go. Would somebody set the table?'),
        )],
      },
    ],
    outro: {
      win: [
        croc('Dix-huit heures. On dîne. Kiki, mon cure-dent.', 'Six o\'clock. Dinner time. Kiki, my toothpick.'),
        kiki('Grrouik… (Traduction : « Il s\'est envolé. »)', 'Screeonk… (Translation: "It flew away.")'),
        croc('Un aimant. Les Machines. Quel manque de savoir-vivre.', 'A magnet. The Machines. No manners whatsoever.'),
      ],
      lose: [croc('Ils ont piétiné ma sieste.', 'They trampled my nap.')],
    },
  },
  {
    id: 'reptiles_2', race: 'reptiles', order: 5, chapter: 2, map: 'tundra', startAge: 1, maxAge: 3, line: 'granny', gold: 700,
    title: L('Traversée de mamie', 'Granny Crossing'),
    briefing: L(
      'Pour entrer chez les Machines, il faut une clé. Ou Mamie Tricote : trois cornes, quatre genoux et un faible pour les portes fermées. Elle avance doucement. Escorte-la.',
      'To get into the Machines\' place you need a key. Or Granny Purl: three horns, four knees and a soft spot for locked doors. She walks slowly. Escort her.',
    ),
    rules: [
      L('Mamie Tricote ne se bat pas. Tes troupes l\'escortent d\'elles-mêmes.', 'Granny Purl does not fight. Your troops escort her on their own.'),
      L('Si elle tombe, la mission est perdue.', 'If she falls, the mission is lost.'),
    ],
    foes: [{ name: 'Boulonville', race: 'machines', brain: 'script', portal: true }],
    horde: 1.1,
    objectives: [
      {
        id: 'granny', main: true, text: L('Amène Mamie Tricote à la casse', 'Bring Granny Purl to the scrapyard'),
        track: 'trip:granny', target: 88, fail: [['since:start', '>=', 1], ['hp:granny', '<=', 0]], show: 'percent',
      },
      { id: 'fresh', main: false, mode: 'final', text: L('Mamie arrive avec plus de 60 % de ses PV', 'Granny arrives with more than 60% HP'), track: 'hp:granny', target: 60, show: 'percent' },
      { id: 'scrap', main: false, each: true, text: L('Abats 40 machines par joueur', 'Destroy 40 machines per player'), track: 'kills', target: 40, show: 'count' },
    ],
    triggers: [
      {
        id: 'start', when: ['time', '>=', 0], do: [
          { a: 'spawn', side: 'ally', units: { reptiles_0_giant: 1 }, key: 'granny', at: 0.02, boss: { hp: 16.5, dmg: 1, size: 1.15 } },
        ],
      },
      { id: 'calm', when: ['since:start', '>=', 1], do: [{ a: 'order', key: 'granny', to: 0.05 }, { a: 'effect', key: 'granny', k: 'slow', dur: 3600, p: 0.7 }] },
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          croc('Mamie, nous sommes un peu pressés.', 'Granny, we are in a bit of a hurry.'),
          mamie('On n\'est jamais pressé quand on tricote, mon petit.', 'Nobody is ever in a hurry when they knit, dear.'),
        )],
      },
      {
        id: 'go', when: ['time', '>=', 58], do: [{ a: 'order', key: 'granny', to: 0.97 }, tell(
          mamie('Bon, j\'y vais. Quelqu\'un porte mon sac ?', 'Right, off I go. Would someone carry my bag?'),
        )],
      },
      { id: 'flow', when: ['time', '>=', 32], every: 29, times: 5, do: [{ a: 'spawn', units: { machines_1_melee: 2 }, grow: 0.35 }] },
      { id: 'flow2', when: ['time', '>=', 172], every: 30, do: [{ a: 'spawn', units: { machines_2_melee: 1, machines_2_ranged: 1, machines_1_melee: 2 }, grow: 0.2 }] },
      {
        id: 'stop1', when: ['trip:granny', '>=', 25], do: [
          { a: 'order', key: 'granny', to: { by: 'granny', off: 0 } },
          { a: 'spawn', units: { machines_1_fast: 3 }, at: { by: 'granny', off: 430 } },
          tell(mamie('Stop ! J\'ai perdu une maille.', 'Stop! I dropped a stitch.'), croc('Mamie, on nous tire dessus.', 'Granny, they are shooting at us.')),
        ],
      },
      { id: 'go1', when: ['since:stop1', '>=', 24], do: [{ a: 'order', key: 'granny', to: 0.97 }] },
      {
        id: 'stop2', when: ['trip:granny', '>=', 50], do: [
          { a: 'order', key: 'granny', to: { by: 'granny', off: 0 } },
          { a: 'foeAge', age: 2 },
          { a: 'spawn', units: { machines_1_fast: 3 }, at: { by: 'granny', off: -380 } },
          { a: 'spawn', units: { machines_2_heavy: 1, machines_1_melee: 2 }, at: { by: 'granny', off: 460 } },
          tell(
            mamie('Il fait frais. Mets ton écharpe, Croquinou.', 'It is chilly. Put your scarf on, Chompykins.'),
            croc('Pas devant les Machines, Mamie.', 'Not in front of the Machines, Granny.'),
          ),
        ],
      },
      { id: 'go2', when: ['since:stop2', '>=', 26], do: [{ a: 'order', key: 'granny', to: 0.97 }] },
      {
        id: 'stop3', when: ['trip:granny', '>=', 75], do: [
          { a: 'order', key: 'granny', to: { by: 'granny', off: 0 } },
          { a: 'spawn', units: { machines_2_fast: 3 }, at: { by: 'granny', off: -380 } },
          { a: 'spawn', units: { machines_2_heavy: 1, machines_2_ranged: 3 }, at: { by: 'granny', off: 470 } },
          tell(mamie('Je repose mes genoux. J\'en ai quatre, c\'est long.', 'Let me rest my knees. I have four of them, it takes a while.')),
        ],
      },
      { id: 'go3', when: ['since:stop3', '>=', 26], do: [{ a: 'order', key: 'granny', to: 0.97 }] },
      { id: 'hip', when: ['hp:granny', '<=', 45], do: [say(mamie('Aïe. C\'était ma bonne hanche.', 'Ouch. That was my good hip.'))] },
    ],
    outro: {
      win: [
        mamie('C\'est cette porte ? Poussez-vous, les enfants.', 'This door, is it? Stand back, children.'),
        croc('Merci, Mamie.', 'Thank you, Granny.'),
        mamie('Et rapporte-moi mon aiguille à tricoter !', 'And bring me back my knitting needle!'),
      ],
      lose: [mamie('Je m\'assois cinq minutes. Continuez sans moi.', 'I shall sit down for five minutes. Go on without me.')],
    },
  },
  {
    id: 'reptiles_3', race: 'reptiles', order: 6, chapter: 3, map: 'scrapyard', startAge: 2, maxAge: 4,
    title: L('La casse du siècle', 'The Scrap of the Century'),
    briefing: L(
      'La porte de la casse n\'existe plus, merci Mamie. Reste T0RGN0L3 : il s\'est vissé le cure-dent sur le crâne et prétend que c\'est une antenne. Tant qu\'il tient debout, un champ de force protège son usine.',
      'The scrapyard door is no more, thank you Granny. That leaves W4LL0P: he screwed the toothpick onto his skull and claims it is an antenna. As long as he stands, a force field protects his factory.',
    ),
    rules: [
      L('Un champ de force protège la base ennemie jusqu\'au K.-O. de T0RGN0L3.', 'A force field protects the enemy base until W4LL0P is knocked out.'),
      L('Il ne sort qu\'au bout de 3 min 30 : prépare ton armée et prends l\'avant-poste.', 'He only comes out after 3:30: build your army and take the outpost.'),
      L('En surchauffe, il tape plus fort, puis il s\'arrête : c\'est le moment.', 'When he overheats he hits harder, then he shuts down: that is your chance.'),
    ],
    foes: [
      { name: 'Boulonville', race: 'machines', brain: { difficulty: 'easy', personality: 'balanced' }, noChampion: true, mods: [mul('baseHp', 0.6), ...purse(0.6)], fort: { wall: 1, turrets: ['gunner'] } },
      { name: 'Rivet-Plage', race: 'machines', brain: { difficulty: 'easy', personality: 'turtle' }, noChampion: true, mods: [mul('baseHp', 0.5), ...purse(0.5)], from: 2 },
      { name: 'Clé-de-Douze', race: 'machines', brain: { difficulty: 'easy', personality: 'balanced' }, noChampion: true, mods: [mul('baseHp', 0.5), ...purse(0.5)], from: 3 },
    ],
    outposts: [0.5],
    objectives: [
      { id: 'boss', main: true, text: L('Mets T0RGN0L3 K.-O.', 'Knock out W4LL0P'), track: 'ko:boss', target: 100, show: 'percent' },
      { id: 'plant', main: true, after: 'boss', text: L('Rase l\'usine', 'Flatten the factory'), track: 'siege', target: 100, show: 'percent' },
      { id: 'post', main: false, text: L('Tiens l\'avant-poste 4 minutes en tout', 'Hold the outpost for 4 minutes in total'), track: 'outpost', target: 240, show: 'time' },
      {
        id: 'half', main: false, mode: 'keep', text: L('Garde ta base au-dessus de 50 % de PV', 'Keep your base above 50% HP'),
        track: 'baseHp', target: 100, fail: ['baseHp', '<=', 50], show: 'percent',
      },
    ],
    triggers: [
      { id: 'field', when: ['time', '>=', 0], do: [{ a: 'field', foe: 0, up: true }, { a: 'field', foe: 1, up: true }, { a: 'field', foe: 2, up: true }] },
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          croc('Cher monsieur, vous avez mon cure-dent sur la tête.', 'My good sir, you have my toothpick on your head.'),
          torgnole('Négatif. Pièce 47-B. Antenne.', 'Negative. Part 47-B. Antenna.'),
        )],
      },
      { id: 'patrol', when: ['time', '>=', 45], every: 32, times: 14, do: [{ a: 'spawn', units: { machines_2_melee: 5, machines_2_ranged: 3 }, grow: 0.12 }] },
      {
        id: 'manual', when: ['time', '>=', 95], do: [say(
          notice('Étape 1 : accueillir les visiteurs. Étape 2 : voir étape 1, mais plus fort.', 'Step 1: greet the visitors. Step 2: see step 1, but harder.'),
        )],
      },
      {
        id: 'enter', when: ['time', '>=', 210], do: [
          { a: 'spawn', units: { machines_champion: 1 }, side: 0, key: 'boss', level: 2, boss: { hp: 4.5, dmg: 0.65, size: 1.45, age: 2 } },
          tell(torgnole('Bip. Trois réglages disponibles : taper, taper, redémarrer.', 'Beep. Three settings available: hit, hit, restart.')),
        ],
      },
      {
        id: 'called', when: ['since:enter', '>=', 9], do: [{ a: 'spawn', side: 'ally', units: { reptiles_2_fast: 3, reptiles_2_heavy: 1 } }, tell(
          kiki('Grrouik ! (Traduction : « On m\'a appelé ? »)', 'Screeonk! (Translation: "Did somebody call me?")'),
        )],
      },
      { id: 'plating', when: [['since:enter', '>=', 14], ['ko:boss', '<=', 99]], every: 20, do: [{ a: 'shield', key: 'boss', amount: 0.08 }] },
      {
        id: 'heat1', when: ['ko:boss', '>=', 35], do: [
          { a: 'effect', key: 'boss', k: 'haste', dur: 6, p: 0.5 },
          { a: 'effect', key: 'boss', k: 'might', dur: 6, p: 0.35 },
          tell(torgnole('Surchauffe. Merci de patienter.', 'Overheating. Please hold.')),
        ],
      },
      { id: 'cool1', when: ['since:heat1', '>=', 6], do: [{ a: 'effect', key: 'boss', k: 'stun', dur: 10, p: 1 }] },
      {
        id: 'heat2', when: ['ko:boss', '>=', 70], do: [
          { a: 'effect', key: 'boss', k: 'haste', dur: 6, p: 0.6 },
          { a: 'effect', key: 'boss', k: 'might', dur: 6, p: 0.5 },
          { a: 'power', race: 'machines', slot: 1, at: 'crowd' },
          tell(torgnole('Erreur 47-B. Sourire introuvable.', 'Error 47-B. Smile not found.')),
        ],
      },
      { id: 'cool2', when: ['since:heat2', '>=', 6], do: [{ a: 'effect', key: 'boss', k: 'stun', dur: 10, p: 1 }] },
      {
        id: 'open', when: ['done:boss', '>=', 1], do: [
          { a: 'field', foe: 0, up: false }, { a: 'field', foe: 1, up: false }, { a: 'field', foe: 2, up: false },
          tell(croc('Le champ de force est tombé ! Kiki, va chercher !', 'The force field is down! Kiki, fetch!')),
        ],
      },
    ],
    outro: {
      win: [
        croc('Mon cure-dent ! Il a un goût de boulon.', 'My toothpick! It tastes of bolts.'),
        kiki('Grrouik. (Traduction : « Il fait nuit, et une chauve-souris vient de le prendre. »)', 'Screeonk. (Translation: "It\'s dark, and a bat just took it.")'),
        croc('Une chauve-souris qui se cure les dents. J\'aurai tout vu.', 'A bat that picks its teeth. Now I have seen everything.'),
      ],
      lose: [torgnole('Visite terminée. Merci de noter votre expérience.', 'Visit over. Please rate your experience.')],
    },
  },
];

/* ───────────────────────── Machines : la version de T0RGN0L3 ───────────────────────── */

const MACHINES: MissionDef[] = [
  {
    id: 'machines_1', race: 'machines', order: 7, chapter: 1, map: 'scrapyard', startAge: 2, maxAge: 2, gold: 2300,
    title: L('Notice incomplète', 'Some Assembly Required'),
    briefing: L(
      'Version de T0RGN0L3. Unité assemblée il y a 3 000 ans. Pièce manquante : 47-B, retrouvée ce matin grâce à un aimant. Problème : des reptiles squattent le dépôt, et la comptabilité a gelé le budget.',
      'W4LL0P\'s version. Unit assembled 3,000 years ago. Missing part: 47-B, found this morning thanks to a magnet. Problem: reptiles are squatting in the depot, and accounting has frozen the budget.',
    ),
    rules: [
      L('Aucun revenu : l\'or de départ, les primes et les dépôts, c\'est tout.', 'No income: your starting gold, bounties and depots are all you get.'),
      L('Chaque dépôt capturé contient des pièces d\'or.', 'Every depot you capture holds gold.'),
      L('Sans troupe et sans or pour en acheter, c\'est perdu.', 'No troops and no gold to buy any means defeat.'),
    ],
    mods: [mul('goldPassive', 0), mul('goldMine', 0), mul('bounty', 3.5)],
    foes: [{ name: 'Croqueville', race: 'reptiles', brain: 'script', mods: [mul('baseHp', 0.9), mul('dmg', 0.87)], fort: { wall: 1, turrets: ['gunner'] } }],
    outposts: [0.25, 0.5, 0.75],
    objectives: [
      { id: 'nest', main: true, text: L('Rase le nid des reptiles', 'Flatten the reptile nest'), track: 'siege', target: 100, show: 'percent' },
      {
        id: 'solvent', main: true, mode: 'keep', text: L('Garde de quoi te battre', 'Keep enough to fight with'),
        track: 'broke', target: 10, fail: ['broke', '>=', 10], show: 'none',
      },
      { id: 'save', main: false, mode: 'final', text: L('Termine avec 800 pièces d\'or en caisse', 'Finish with 800 gold in the bank'), track: 'gold', target: 800, show: 'count' },
      {
        id: 'thrift', main: false, mode: 'keep', text: L('Ne perds pas plus de 25 machines', 'Lose no more than 25 machines'),
        track: 'losses', target: 25, fail: ['losses', '>=', 25.01], show: 'count',
      },
    ],
    triggers: [
      {
        id: 'guards', when: ['time', '>=', 0], do: [
          { a: 'spawn', units: { reptiles_2_melee: 4, reptiles_2_ranged: 3 }, at: 0.26, post: 0.26 },
          { a: 'spawn', units: { reptiles_2_heavy: 1, reptiles_2_melee: 3, reptiles_2_ranged: 4, reptiles_2_special: 1 }, at: 0.52, post: 0.52 },
          { a: 'spawn', units: { reptiles_2_heavy: 2, reptiles_2_melee: 4, reptiles_2_ranged: 4, reptiles_2_special: 1 }, at: 0.78, post: 0.78 },
        ],
      },
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          notice('Étape 1 : vérifier le budget. Budget : gelé. Étape 2 : se débrouiller.', 'Step 1: check the budget. Budget: frozen. Step 2: improvise.'),
          torgnole('Bip. Se débrouiller : fonction installée.', 'Beep. Improvise: function installed.'),
        )],
      },
      { id: 'raid', when: ['time', '>=', 55], every: 45, do: [{ a: 'spawn', units: { reptiles_2_fast: 2 }, grow: 0.1 }] },
      ...[0, 1, 2].map((i): Trigger => ({ id: `take${i}`, when: [`held:${i}`, '>=', 1], do: [{ a: 'add', what: 'depots', n: 1 }] })),
      {
        id: 'depot1', when: ['var:depots', '>=', 1], do: [{ a: 'gold', amount: 700 }, tell(
          torgnole('Dépôt récupéré. Contenu : 700 pièces et une chaussette.', 'Depot recovered. Contents: 700 gold and one sock.'),
        )],
      },
      {
        id: 'depot2', when: ['var:depots', '>=', 2], do: [{ a: 'gold', amount: 900 }, tell(
          notice('Étape 5 : ne pas perdre la chaussette.', 'Step 5: do not lose the sock.'),
        )],
      },
      {
        id: 'depot3', when: ['var:depots', '>=', 3], do: [{ a: 'gold', amount: 1300 }, { a: 'xp', share: 1 }, { a: 'unlockAge', age: 3 }, tell(
          torgnole('Troisième dépôt. Deuxième chaussette. Mise à jour « Âge de la poudre » disponible.', 'Third depot. Second sock. "Gunpowder Age" update available.'),
        )],
      },
      {
        id: 'wages', when: ['time', '>=', 150], do: [say(
          notice('Rappel : toute machine détruite est déduite de votre salaire.', 'Reminder: destroyed machines are deducted from your wages.'),
          torgnole('Recherche du salaire… Salaire introuvable.', 'Searching for wages… Wages not found.'),
        )],
      },
      { id: 'garrison', when: ['siege', '>=', 8], do: [{ a: 'spawn', units: { reptiles_2_heavy: 1, reptiles_2_melee: 4, reptiles_2_ranged: 2 }, gap: 0.6 }] },
      { id: 'wrath', when: ['siege', '>=', 45], do: [{ a: 'spawn', units: { reptiles_2_giant: 1, reptiles_2_melee: 2 } }] },
    ],
    outro: {
      win: [
        torgnole('Dépôt libéré. Pièce 47-B vissée. Elle fait antenne.', 'Depot cleared. Part 47-B screwed on. It doubles as an antenna.'),
        notice('Étape 47 : appeler le service après-vente.', 'Step 47: call customer service.'),
      ],
      lose: [notice('Étape 6 : faire faillite. Étape terminée avec succès.', 'Step 6: go bankrupt. Step completed successfully.')],
    },
  },
  {
    id: 'machines_2', race: 'machines', order: 8, chapter: 2, map: 'tundra', startAge: 2, maxAge: 4,
    title: L('Ne quittez pas', 'Please Hold'),
    briefing: L(
      'T0RGN0L3 n\'a qu\'une question : à quoi sert la pièce 47-B ? Le service après-vente veut bien répondre, à condition de garder la ligne. L\'antenne est au milieu du terrain. Jeanne aussi.',
      'W4LL0P has just one question: what is part 47-B for? Customer service will answer, provided you hold the line. The antenna is in the middle of the field. So is Joan.',
    ),
    rules: [
      L('Tiens l\'antenne 3 min 30 en tout pour gagner.', 'Hold the antenna for 3:30 in total to win.'),
      L('Si l\'ennemi y arrive avant toi, c\'est perdu.', 'If the enemy gets there first, you lose.'),
    ],
    foes: [
      { name: 'Fort-Gribouille', race: 'humans', brain: { difficulty: 'hard', personality: 'economist' }, mods: purse(0.92), fort: { wall: 2, turrets: ['gunner', 'mortar'] } },
      { name: 'Croqueville', race: 'reptiles', brain: { difficulty: 'hard', personality: 'balanced' }, mods: purse(0.92), from: 2 },
      { name: 'Gribouille-les-Bains', race: 'humans', brain: { difficulty: 'hard', personality: 'balanced' }, mods: purse(0.92), from: 3 },
    ],
    outposts: [0.5],
    objectives: [
      { id: 'line', main: true, text: L('Tiens l\'antenne 3 min 30 en tout', 'Hold the antenna for 3:30 in total'), track: 'outpost', target: 210, show: 'time' },
      {
        id: 'cut', main: true, mode: 'keep', text: L('Ne laisse pas l\'ennemi la tenir 3 min 30', 'Do not let the enemy hold it for 3:30'),
        track: 'foeOutpost', target: 210, fail: ['foeOutpost', '>=', 210], show: 'time',
      },
      { id: 'grip', main: false, text: L('Garde la ligne 2 minutes sans coupure', 'Keep the line open for 2 minutes straight'), track: 'grip', target: 120, show: 'time' },
      { id: 'quick', main: false, text: L('Termine en moins de 5 minutes', 'Finish within 5 minutes'), track: 'outpost', target: 210, deadline: 300, show: 'time' },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          torgnole('Appel du service après-vente.', 'Calling customer service.'),
          hotline('Tous nos conseillers sont occupés. Attente estimée : trois minutes trente.', 'All our agents are busy. Estimated wait: three minutes thirty.'),
        )],
      },
      {
        id: 'call1', when: ['outpost', '>=', 35], do: [say(
          hotline('Votre appel est important. Pas très, mais un peu.', 'Your call is important to us. Not very, but a little.'),
        )],
      },
      {
        id: 'call2', when: ['outpost', '>=', 95], do: [say(
          hotline('Pour taper, tapez 1. Pour taper plus fort, tapez plus fort.', 'To hit, press 1. To hit harder, press harder.'),
        )],
      },
      {
        id: 'call3', when: ['outpost', '>=', 160], do: [say(
          hotline('Vous êtes deuxième dans la file. Le premier est très bavard.', 'You are second in the queue. The first one is very chatty.'),
        )],
      },
      {
        id: 'joan', when: ['foeOutpost', '>=', 45], do: [say(
          jeanne('Allô ? Oui, je voudrais signaler un vol de stylo.', 'Hello? Yes, I would like to report a stolen pen.'),
        )],
      },
      { id: 'warn', when: ['foeOutpost', '>=', 160], do: [tell(torgnole('Alerte. Jeanne est bientôt première dans la file.', 'Alert. Joan is nearly first in the queue.'))] },
    ],
    outro: {
      win: [
        hotline('Bonjour ! La pièce 47-B sert à… bip, bip, bip.', 'Hello! Part 47-B is used for… beep, beep, beep.'),
        torgnole('Qui a coupé la ligne ?', 'Who cut the line?'),
        comte('Moi. Il est trois heures du matin.', 'I did. It is three in the morning.'),
      ],
      lose: [hotline('Votre appel a été transféré à Jeanne. Bonne journée.', 'Your call has been transferred to Joan. Have a nice day.')],
    },
  },
  {
    id: 'machines_3', race: 'machines', order: 9, chapter: 3, map: 'necropolis', startAge: 3, maxAge: 5, line: 0.4, outposts: [0.4],
    title: L('Un comte à régler', 'Down for the Count'),
    briefing: L(
      'Le Comte Goutte a coupé le téléphone et emporté l\'antenne dans sa crypte. Le jour, il boude à l\'abri du soleil, intouchable. C\'est donc la nuit qu\'il faut régler ce comte.',
      'Count Drip cut the phone line and took the antenna down to his crypt. By day he sulks out of the sun, untouchable. So this Count has to be settled at night.',
    ),
    rules: [
      L('Le Comte n\'est vulnérable que la nuit. Il ne guérit qu\'un peu pendant la journée.', 'The Count can only be hurt at night. He heals only a little during the day.'),
      L('À la troisième nuit, il ne rentre plus se coucher.', 'On the third night, he no longer goes back to bed.'),
    ],
    foes: [{ name: 'Crypte Goutte', race: 'undead', brain: 'script', portal: true }],
    horde: 1.8,
    objectives: [
      { id: 'count', main: true, text: L('Mets le Comte Goutte K.-O.', 'Knock out Count Drip'), track: 'ko:count', target: 100, show: 'percent' },
      {
        id: 'early', main: false, text: L('K.-O. avant la troisième nuit', 'Knock him out before the third night'),
        track: 'ko:count', target: 100, fail: ['since:night3', '>=', 0], show: 'percent',
      },
      {
        id: 'half', main: false, mode: 'keep', text: L('Garde ta base au-dessus de 60 % de PV', 'Keep your base above 60% HP'),
        track: 'baseHp', target: 100, fail: ['baseHp', '<=', 60], show: 'percent',
      },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          torgnole('Signal 47-B détecté. Direction : sous terre.', 'Signal 47-B detected. Direction: underground.'),
          suaire('Maître Suaire, notaire. Mon client ne reçoit que la nuit.', 'Mr. Shroud, notary. My client only receives at night.'),
        )],
      },
      { id: 'dusk', when: ['time', '>=', 20], every: 32, do: [{ a: 'spawn', units: { undead_3_melee: 3, undead_3_ranged: 1 }, grow: 0.12 }] },
      {
        id: 'night1', when: ['time', '>=', 75], do: [
          { a: 'spawn', units: { undead_champion: 1 }, key: 'count', level: 3, boss: { hp: 9, dmg: 0.85, size: 1.45 } },
          { a: 'spawn', units: { undead_3_heavy: 1, undead_3_fast: 3 } },
          tell(comte('Qui sonne à ma crypte ? J\'avais presque fermé l\'œil. Depuis 1347.', 'Who rings at my crypt? I had almost nodded off. Since 1347.')),
        ],
      },
      {
        id: 'dawn1', when: [['since:night1', '>=', 72], ['ko:count', '<=', 99]], do: [
          { a: 'order', key: 'count', to: 1 },
          { a: 'effect', key: 'count', k: 'invuln', dur: 48, p: 1 },
          { a: 'effect', key: 'count', k: 'regen', dur: 48, p: 0.002 },
          tell(comte('Le soleil. Quelle vulgarité. Je retourne me coucher.', 'The sun. How vulgar. I am going back to bed.')),
        ],
      },
      {
        id: 'night2', when: [['since:dawn1', '>=', 48], ['ko:count', '<=', 99]], do: [
          { a: 'order', key: 'count', to: null },
          { a: 'foeAge', age: 4 },
          { a: 'spawn', units: { undead_4_melee: 3, undead_3_special: 1, undead_3_heavy: 2 } },
          tell(
            comte('Encore vous ? Vous n\'avez donc pas de chez-vous ?', 'You again? Have you no home to go to?'),
            torgnole('Domicile : ici, après démolition.', 'Home: here, after demolition.'),
          ),
        ],
      },
      {
        id: 'dawn2', when: [['since:night2', '>=', 72], ['ko:count', '<=', 99]], do: [
          { a: 'order', key: 'count', to: 1 },
          { a: 'effect', key: 'count', k: 'invuln', dur: 48, p: 1 },
          { a: 'effect', key: 'count', k: 'regen', dur: 48, p: 0.002 },
          tell(suaire('Mon client vous prie de repasser demain. Il prie aussi pour qu\'il pleuve.', 'My client asks you to call again tomorrow. He also asks for rain.')),
        ],
      },
      {
        id: 'night3', when: [['since:dawn2', '>=', 48], ['ko:count', '<=', 99]], do: [
          { a: 'order', key: 'count', to: null },
          { a: 'effect', key: 'count', k: 'might', dur: 600, p: 0.3 },
          { a: 'spawn', units: { undead_4_giant: 1, undead_4_melee: 4, undead_4_ranged: 3 } },
          tell(comte('Cette fois, j\'ai mis de la crème solaire.', 'This time, I put on sunscreen.')),
        ],
      },
      { id: 'wake1', when: [['since:night1', '>=', 12], ['since:dawn1', '<=', -1], ['ko:count', '<=', 99]], every: 20, do: [{ a: 'power', race: 'undead', slot: 1, at: { by: 'count', off: -60 } }] },
      { id: 'wake2', when: [['since:night2', '>=', 10], ['since:dawn2', '<=', -1], ['ko:count', '<=', 99]], every: 20, do: [{ a: 'power', race: 'undead', slot: 1, at: { by: 'count', off: -60 } }] },
      { id: 'wake3', when: [['since:night3', '>=', 10], ['ko:count', '<=', 99]], every: 18, do: [{ a: 'power', race: 'undead', slot: 1, at: { by: 'count', off: -60 } }] },
      { id: 'reap', when: ['ko:count', '>=', 60], do: [{ a: 'power', race: 'undead', slot: 2, at: 'crowd' }] },
    ],
    outro: {
      win: [
        comte('Un pieu ! Vous vouliez me planter avec ce pieu !', 'A stake! You meant to stake me with this!'),
        torgnole('Négatif. Pièce 47-B.', 'Negative. Part 47-B.'),
        comte('Attendez… Ça écrit ?', 'Hold on… Does it write?'),
      ],
      lose: [suaire('Mon client garde la pièce. Et votre caution.', 'My client is keeping the part. And your deposit.')],
    },
  },
];

/* ───────────────────────── Morts-vivants : la version du Comte Goutte ───────────────────────── */

const UNDEAD: MissionDef[] = [
  {
    id: 'undead_1', race: 'undead', order: 10, chapter: 1, map: 'necropolis', startAge: 2, maxAge: 4, mutators: ['noTurrets'], gold: 1200,
    title: L('Tapage diurne', 'Disturbing the Peace'),
    briefing: L(
      'Version du Comte Goutte. Un vampire dort le jour. Or, depuis ce matin, la Coalition creuse au-dessus de sa crypte pour retrouver un stylo, au marteau-piqueur. Fais fermer ce chantier avant qu\'il ne se réveille pour de bon.',
      'Count Drip\'s version. A vampire sleeps by day. But since this morning, the Coalition has been digging above his crypt to find a pen, with jackhammers. Shut that site down before he wakes up for good.',
    ),
    rules: [
      L('Le bruit monte sans arrêt ; chaque ennemi abattu le fait baisser. À 100 décibels, c\'est perdu.', 'Noise keeps rising; every enemy you drop lowers it. At 100 decibels, you lose.'),
      L('Les sapeurs au marteau-piqueur font le plus de vacarme.', 'The sappers with jackhammers make the worst racket.'),
      L('La crypte est classée monument historique : ni tourelle, ni mur, ni piège.', 'The crypt is a listed monument: no turrets, no walls, no traps.'),
    ],
    foes: [{ name: 'Chantier Gadin', race: 'humans', brain: 'script', mods: [mul('baseHp', 0.6)] }],
    horde: 1.1,
    outposts: [0.5],
    meters: [{ name: 'noise', rate: 0.055, perFoe: 0.006, perKey: { drill: 0.12 }, perKill: -0.65 }],
    objectives: [
      { id: 'site', main: true, text: L('Rase le chantier', 'Flatten the building site'), track: 'siege', target: 100, show: 'percent' },
      {
        id: 'noise', main: true, mode: 'keep', text: L('Garde le bruit sous 100 décibels', 'Keep the noise below 100 decibels'),
        track: 'var:noise', target: 100, fail: ['var:noise', '>=', 100], show: 'count',
      },
      {
        id: 'calm', main: false, mode: 'keep', text: L('Ne dépasse jamais 50 décibels', 'Never go above 50 decibels'),
        track: 'var:noise', target: 50, fail: ['var:noise', '>=', 50], show: 'count',
      },
      { id: 'sappers', main: false, text: L('Fais taire 5 sapeurs', 'Silence 5 sappers'), track: 'down:drill', target: 5, show: 'count' },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          comte('Il est midi. MIDI. Il y a des gens qui essaient de dormir !', 'It is noon. NOON. Some of us are trying to sleep!'),
          suaire('Tapage diurne caractérisé. Je note.', 'A clear case of daytime disturbance. Noted.'),
        )],
      },
      { id: 'crew', when: ['time', '>=', 15], every: 26, times: 8, do: [{ a: 'spawn', units: { humans_2_melee: 3, humans_2_ranged: 1 }, grow: 0.15 }] },
      { id: 'crew2', when: ['time', '>=', 220], every: 25, do: [{ a: 'spawn', units: { humans_3_melee: 3, humans_3_ranged: 2 }, grow: 0.1 }] },
      {
        id: 'drill', when: ['time', '>=', 45], every: 45, do: [{ a: 'spawn', units: { humans_3_heavy: 1 }, key: 'drill', post: 0.62, grow: 0.25 }],
      },
      { id: 'riders', when: ['time', '>=', 120], every: 70, do: [{ a: 'spawn', units: { humans_2_fast: 3 } }] },
      {
        id: 'dig', when: ['time', '>=', 48], do: [say(
          gadin('Chef, je creuse où ?', 'Where do I dig, chief?'),
          jeanne('Partout !', 'Everywhere!'),
        )],
      },
      { id: 'loud', when: ['var:noise', '>=', 40], do: [say(comte('Quarante décibels ! Mon cercueil vibre !', 'Forty decibels! My coffin is buzzing!'))] },
      { id: 'louder', when: ['var:noise', '>=', 80], do: [tell(comte('Je vais me lever. Et vous n\'aimerez pas ma coiffure.', 'I am about to get up. And you will not like my hair.'))] },
      {
        id: 'bone', when: ['siege', '>=', 45], do: [{ a: 'spawn', units: { humans_3_giant: 1 }, key: 'cannon', boss: { hp: 0.7, dmg: 0.7, size: 1 } }, { a: 'spawn', units: { humans_3_melee: 2 } }, say(
          gadin('J\'ai trouvé un os !', 'I found a bone!'),
          suaire('C\'est le mien.', 'That one is mine.'),
        )],
      },
    ],
    outro: {
      win: [
        comte('Enfin le silence. Maître Suaire, je veux porter plainte.', 'Silence at last. Mr. Shroud, I wish to file a complaint.'),
        suaire('Formulaire 13-B. À signer à l\'encre.', 'Form 13-B. To be signed in ink.'),
        comte('Où est ce fichu stylo ?', 'Where is that blasted pen?'),
      ],
      lose: [comte('Je suis réveillé. Plus personne ne dormira jamais.', 'I am awake. Nobody shall ever sleep again.')],
    },
  },
  {
    id: 'undead_2', race: 'undead', order: 11, chapter: 2, map: 'canyon', startAge: 3, maxAge: 3, pop: 10, line: 0.45,
    title: L('Duel à l\'aube, ou presque', 'Duel at Dawn-ish'),
    briefing: L(
      'Trois peuples réclament le même objet. Le Comte propose de régler l\'affaire entre gens du monde : un duel, à l\'aube. Enfin, au crépuscule. Il a une allergie.',
      'Three peoples claim the same object. The Count suggests settling the matter like civilised folk: a duel, at dawn. Well, at dusk. He has a condition.',
    ),
    rules: [
      L('Un duel n\'est pas une guerre : 10 places de population, témoins compris.', 'A duel is not a war: 10 population, seconds included.'),
      L('Ton champion coûte trois fois moins cher et revient vite.', 'Your champion costs a third of the price and comes back fast.'),
      L('Au quatrième K.-O. de ton champion, l\'honneur est perdu.', 'When your champion falls for the fourth time, honour is lost.'),
    ],
    mods: [mul('cost', 0.33, ['champion']), mul('championRespawn', 0.25), mul('goldPassive', 0.8)],
    foes: [{ name: 'Les Plaignants', race: 'humans', brain: 'script', portal: true }],
    horde: 3,
    objectives: [
      { id: 'd1', main: true, text: L('Bats Croc-Monsieur', 'Beat Lord Chompion'), track: 'ko:croc', target: 100, show: 'percent' },
      { id: 'd2', main: true, after: 'd1', text: L('Bats T0RGN0L3', 'Beat W4LL0P'), track: 'ko:torgnole', target: 100, show: 'percent' },
      { id: 'd3', main: true, after: 'd2', text: L('Bats Jeanne d\'Arme', 'Beat Joan-at-Arms'), track: 'ko:jeanne', target: 100, show: 'percent' },
      {
        id: 'honor', main: true, mode: 'keep', text: L('Ton champion tombe 3 fois au plus', 'Your champion falls 3 times at most'),
        track: 'falls', target: 3, fail: ['falls', '>=', 4], show: 'count',
      },
      {
        id: 'style', main: false, mode: 'keep', text: L('Ton champion tombe une fois au plus', 'Your champion falls once at most'),
        track: 'falls', target: 1, fail: ['falls', '>=', 2], show: 'count',
      },
      { id: 'brisk', main: false, text: L('Termine en moins de 8 minutes', 'Finish within 8 minutes'), track: 'ko:jeanne', target: 100, deadline: 480, show: 'none' },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          suaire('Règles du duel : un champion, quelques témoins, et on ne mord pas.', 'Rules of the duel: one champion, a few seconds, and no biting.'),
          comte('On ne mord pas ? Alors à quoi bon ?', 'No biting? Then what is the point?'),
        )],
      },
      {
        id: 'enter1', when: ['time', '>=', 40], do: [
          { a: 'spawn', units: { reptiles_champion: 1 }, key: 'croc', level: 3, boss: { hp: 4, dmg: 1.2, size: 1.3 } },
          { a: 'spawn', units: { reptiles_3_melee: 2 } },
          tell(croc('En garde, cher comte. J\'ai apporté ma serviette.', 'On guard, dear Count. I brought my napkin.')),
        ],
      },
      { id: 'snack', when: ['ko:croc', '>=', 50], do: [{ a: 'heal', key: 'croc', amount: 0.15 }] },
      { id: 'purse1', when: ['done:d1', '>=', 1], do: [{ a: 'gold', amount: 500 }] },
      {
        id: 'enter2', when: ['since:purse1', '>=', 22], do: [
          { a: 'spawn', units: { machines_champion: 1 }, key: 'torgnole', level: 3, boss: { hp: 4.6, dmg: 1.2, size: 1.3 } },
          { a: 'spawn', units: { machines_3_melee: 2, machines_3_ranged: 1 } },
          tell(torgnole('Duel accepté. Mode politesse : désactivé.', 'Duel accepted. Politeness mode: off.')),
        ],
      },
      { id: 'plating', when: [['since:enter2', '>=', 16], ['ko:torgnole', '<=', 99]], every: 16, do: [{ a: 'shield', key: 'torgnole', amount: 0.07 }] },
      { id: 'purse2', when: ['done:d2', '>=', 1], do: [{ a: 'gold', amount: 700 }] },
      {
        id: 'enter3', when: ['since:purse2', '>=', 22], do: [
          { a: 'spawn', units: { humans_champion: 1 }, key: 'jeanne', level: 3, boss: { hp: 5.4, dmg: 1.2, size: 1.3 } },
          { a: 'spawn', units: { humans_3_melee: 2, humans_3_ranged: 2 } },
          tell(
            jeanne('Un contre un ! Enfin, un contre un et mes amis.', 'One on one! Well, one on one and my friends.'),
            suaire('C\'est irrégulier.', 'This is irregular.'),
            jeanne('C\'est un plan.', 'This is a plan.'),
          ),
        ],
      },
      { id: 'friends', when: ['ko:jeanne', '>=', 45], do: [{ a: 'spawn', units: { humans_3_melee: 2, humans_3_special: 1 } }, { a: 'effect', key: 'jeanne', k: 'might', dur: 10, p: 0.3 }] },
      { id: 'pause', when: ['falls', '>=', 1], do: [say(suaire('Mon client demande une pause. Et un pansement.', 'My client requests a break. And a bandage.'))] },
      { id: 'edge', when: ['falls', '>=', 3], do: [tell(suaire('Encore un, et l\'honneur est à terre. À côté de mon client.', 'One more, and honour is on the floor. Next to my client.'))] },
    ],
    outro: {
      win: [
        comte('Trois à zéro. Le stylo reste ici.', 'Three-nil. The pen stays here.'),
        jeanne('Alors on signe chez toi !', 'Then we sign at your place!'),
        comte('Chez moi ? Avec vos chaussures ?', 'My place? With your shoes on?'),
      ],
      lose: [suaire('Mon client a perdu son honneur. Il le cherche sous un banc.', 'My client has lost his honour. He is looking for it under a bench.')],
    },
  },
  {
    id: 'undead_3', race: 'undead', order: 12, chapter: 3, map: 'necropolis', startAge: 4, maxAge: 5, gold: 2000, horde: 1.2,
    title: L('La paix royale', 'Rest in Peace Treaty'),
    briefing: L(
      'Le traité est prêt : la paix, un jour férié, et le silence de huit heures à vingt heures. Il manque trois signatures. Les autres peuples veulent bien signer, mais ils négocient avec les poings.',
      'The treaty is ready: peace, a public holiday, and silence from eight to eight. Three signatures are missing. The other peoples would love to sign, but they negotiate with their fists.',
    ),
    rules: [
      L('Trois bases à prendre l\'une après l\'autre. Quand une base vacille, son champion sort.', 'Three bases to take, one after the other. When a base falters, its champion comes out.'),
      L('Devant la dernière, ils reviennent tous les trois.', 'In front of the last one, all three come back.'),
    ],
    foes: [
      { name: 'Croqueville', race: 'reptiles', brain: 'script', mods: [mul('baseHp', 0.6)], fort: { turrets: ['gunner', 'mortar'] } },
      { name: 'Boulonville', race: 'machines', brain: 'script', mods: [mul('baseHp', 0.75)], fort: { turrets: ['breaker'] } },
      { name: 'Fort-Gribouille', race: 'humans', brain: 'script', mods: [mul('baseHp', 1)], fort: { wall: 3, turrets: ['gunner', 'mortar', 'breaker'] } },
    ],
    outposts: [0.5],
    objectives: [
      { id: 's1', main: true, text: L('Obtiens la signature des Écailleux', 'Get the Scalies to sign'), track: 'base:0', target: 100, show: 'percent' },
      { id: 's2', main: true, after: 's1', text: L('Obtiens la signature des Rouages', 'Get the Cogs to sign'), track: 'base:1', target: 100, show: 'percent' },
      { id: 's3', main: true, after: 's2', text: L('Obtiens la signature de la Coalition', 'Get the Coalition to sign'), track: 'base:2', target: 100, show: 'percent' },
      {
        id: 'half', main: false, mode: 'keep', text: L('Garde ta base au-dessus de 60 % de PV', 'Keep your base above 60% HP'),
        track: 'baseHp', target: 100, fail: ['baseHp', '<=', 60], show: 'percent',
      },
      { id: 'brisk', main: false, text: L('Termine en moins de 10 minutes', 'Finish within 10 minutes'), track: 'siege', target: 100, deadline: 600, show: 'percent' },
    ],
    triggers: [
      {
        id: 'intro', when: ['time', '>=', 1], do: [tell(
          comte('Trois signatures. C\'est tout ce que je demande. Et le silence.', 'Three signatures. That is all I ask. And silence.'),
          suaire('Paraphez chaque page. Et chaque bosse.', 'Initial every page. And every bump.'),
        )],
      },
      { id: 'scales', when: [['time', '>=', 14], ['base:0', '<=', 99]], every: 25, do: [{ a: 'spawn', side: 0, units: { reptiles_4_melee: 4, reptiles_4_ranged: 2, reptiles_4_special: 1 }, grow: 0.2 }] },
      { id: 'bikes', when: [['time', '>=', 70], ['base:0', '<=', 99]], every: 60, do: [{ a: 'spawn', side: 0, units: { reptiles_4_fast: 3, reptiles_4_heavy: 1 } }] },
      {
        id: 'croc', when: ['base:0', '>=', 45], do: [
          { a: 'spawn', side: 0, units: { reptiles_champion: 1 }, key: 'croc', level: 3, boss: { hp: 3.6, dmg: 0.95, size: 1.4 } },
          tell(croc('Je signerai quand on me rendra mon cure-dent.', 'I shall sign when I get my toothpick back.')),
        ],
      },
      { id: 'sign1', when: ['done:s1', '>=', 1], do: [{ a: 'gold', amount: 900 }, tell(croc('Bon. Je signe. Où est le… Ah, c\'est vous qui l\'avez.', 'Fine. I sign. Where is the… Ah, you have it.'))] },
      { id: 'cogs', when: [['done:s1', '>=', 1], ['base:1', '<=', 99]], every: 22, do: [{ a: 'spawn', side: 1, units: { machines_4_melee: 4, machines_4_ranged: 2, machines_4_special: 1 }, grow: 0.2 }] },
      { id: 'mowers', when: [['since:sign1', '>=', 30], ['base:1', '<=', 99]], every: 60, do: [{ a: 'spawn', side: 1, units: { machines_4_heavy: 1, machines_4_fast: 2 } }] },
      {
        id: 'torgnole', when: ['base:1', '>=', 45], do: [
          { a: 'spawn', side: 1, units: { machines_champion: 1 }, key: 'torgnole', level: 3, boss: { hp: 3.6, dmg: 0.95, size: 1.4 } },
          { a: 'power', race: 'machines', slot: 1, at: 'crowd' },
          tell(torgnole('Signature électronique : refusée. Baffe électronique : acceptée.', 'Electronic signature: declined. Electronic slap: accepted.')),
        ],
      },
      { id: 'plating', when: [['since:torgnole', '>=', 14], ['ko:torgnole', '<=', 99]], every: 18, do: [{ a: 'shield', key: 'torgnole', amount: 0.12 }] },
      {
        id: 'sign2', when: ['done:s2', '>=', 1], do: [{ a: 'gold', amount: 1200 }, { a: 'foeAge', foe: 2, age: 5 }, tell(
          torgnole('Conditions générales lues en 0,3 seconde. J\'accepte.', 'Terms and conditions read in 0.3 seconds. I accept.'),
        )],
      },
      { id: 'troops', when: [['done:s2', '>=', 1], ['base:2', '<=', 99]], every: 23, do: [{ a: 'spawn', side: 2, units: { humans_5_melee: 4, humans_5_ranged: 3, humans_5_special: 1 }, grow: 0.2 }] },
      { id: 'tanks', when: [['since:sign2', '>=', 30], ['base:2', '<=', 99]], every: 65, do: [{ a: 'spawn', side: 2, units: { humans_4_heavy: 2, humans_5_fast: 2 } }] },
      {
        id: 'jeanne', when: ['base:2', '>=', 40], do: [
          { a: 'spawn', side: 2, units: { humans_champion: 1 }, key: 'jeanne', level: 4, boss: { hp: 3.8, dmg: 1, size: 1.4 } },
          tell(jeanne('Personne ne signe sans moi ! C\'est MON stylo !', 'Nobody signs without me! It is MY pen!')),
        ],
      },
      {
        id: 'finale', when: ['base:2', '>=', 70], do: [
          { a: 'spawn', side: 2, units: { reptiles_champion: 1 }, key: 'last', level: 3, boss: { hp: 2.4, dmg: 0.9, size: 1.3 } },
          { a: 'spawn', side: 2, units: { machines_champion: 1 }, key: 'last', level: 3, boss: { hp: 2.4, dmg: 0.9, size: 1.3 } },
          tell(
            croc('Une dernière danse ?', 'One last dance?'),
            torgnole('Danse : fonction non installée. Je tape.', 'Dance: function not installed. Hitting instead.'),
          ),
        ],
      },
    ],
    outro: {
      win: [
        comte('Parfait. Signez ici, ici et ici.', 'Perfect. Sign here, here and here.'),
        jeanne('… Il n\'écrit plus.', '… It is out of ink.'),
        croc('Quelqu\'un aurait un crayon ?', 'Would anyone have a pencil?'),
        gadin('Moi ! J\'en ai un depuis le début !', 'I do! I\'ve had one all along!'),
      ],
      lose: [suaire('Négociations suspendues. Comme le plafond, d\'ailleurs.', 'Negotiations suspended. So is the ceiling, by the way.')],
    },
  },
];

/* ───────────────────────── Accès ───────────────────────── */

/** Les douze missions, dans l'ordre de l'histoire. */
export const MISSIONS: readonly MissionDef[] = [...HUMANS, ...REPTILES, ...MACHINES, ...UNDEAD];

export function getMission(id: string): MissionDef {
  const m = MISSIONS.find((q) => q.id === id);
  if (!m) throw new Error(`Mission inconnue : ${id}`);
  return m;
}
