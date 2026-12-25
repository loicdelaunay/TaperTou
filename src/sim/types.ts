/**
 * CONTRAT DE LA SIMULATION
 *
 * Règles absolues :
 *  - L'état (SimState) est 100 % sérialisable en JSON : ni classe, ni Map/Set, ni undefined
 *    significatif, ni NaN/Infinity. On peut faire JSON.parse(JSON.stringify(state)) et continuer
 *    la partie exactement au même point (reconnexion réseau, resynchronisation).
 *  - La simulation est déterministe : seulement + - * / Math.sqrt/floor/ceil/round/abs/min/max/imul.
 *    Interdits dans src/sim : Math.random, Date, performance, sin/cos/pow/exp/log/atan2,
 *    et tout ordre d'itération non garanti. L'aléatoire passe par src/sim/rng.ts.
 *  - Distances en pixels-monde, durées de l'état en ticks (20 par seconde), durées des
 *    données (defs) en secondes.
 */

/* ───────────────────────── Identifiants ───────────────────────── */

export type Team = 0 | 1; // 0 = gauche, 1 = droite
export type AgeId = 0 | 1 | 2 | 3 | 4 | 5;
export type RaceId = 'humans' | 'reptiles' | 'machines' | 'undead';

export type DamageType = 'slash' | 'pierce' | 'blunt' | 'explosive' | 'energy';
export type ArmorType = 'flesh' | 'leather' | 'mail' | 'plate' | 'shield' | 'structure';

export type BaseRole = 'melee' | 'ranged' | 'heavy' | 'fast' | 'special';
export type ShopRole = BaseRole | 'giant' | 'champion';
export type UnitRole = ShopRole | 'summon';

export type TurretType = 'gunner' | 'mortar' | 'breaker' | 'control';
export type Difficulty = 'easy' | 'normal' | 'hard' | 'brutal';
export type Personality = 'rusher' | 'turtle' | 'economist' | 'balanced';
export type GameMode = 'skirmish' | 'survival' | 'campaign';
export type Pace = 'fast' | 'normal' | 'epic';
export type MapId = 'canyon' | 'jungle' | 'scrapyard' | 'tundra' | 'necropolis';
export type MutatorId =
  | 'meleeOnly' // tout le monde au corps à corps
  | 'goldRush' // or x2
  | 'giants' // toutes les unités sont énormes
  | 'critFest' // 50 % de critiques
  | 'glassCannons' // dégâts x2, PV / 2
  | 'noTurrets' // pas de défenses
  | 'volatile' // tout le monde explose en mourant
  | 'storm' // frappes aléatoires régulières sur le champ de bataille
  | 'ageLock' // bloqué à un âge (config.maxAge)
  | 'turbo'; // unités 50 % plus rapides

/** Texte localisé. */
export interface LText {
  fr: string;
  en: string;
}

/* ───────────────────────── Armes ───────────────────────── */

/** Famille visuelle et sonore d'une attaque (choisit projectile, traînée, impact et bruitage). */
export type WeaponFx =
  // mêlée
  | 'fist' | 'claw' | 'bite' | 'club' | 'spear' | 'sword' | 'axe' | 'hammer' | 'whip' | 'saw' | 'drill' | 'stomp'
  // projectiles primitifs
  | 'stone' | 'javelin' | 'arrow' | 'bolt' | 'bone' | 'boulder' | 'dart'
  // poudre et moderne
  | 'musket' | 'cannonball' | 'bullet' | 'shotgun' | 'sniper' | 'shell' | 'rocket' | 'grenade' | 'flame'
  // énergie et magie
  | 'laser' | 'plasma' | 'rail' | 'lightning' | 'acid' | 'poison' | 'soul' | 'holy';

export interface WeaponDef {
  /**
   * melee : au contact · projectile : tir tendu (peut ricocher) · lob : tir en cloche avec zone
   * beam : instantané, ne ricoche pas · cone : souffle devant soi
   */
  kind: 'melee' | 'projectile' | 'lob' | 'beam' | 'cone';
  dmg: number;
  type: DamageType;
  /** Pénétration : retranchée du blindage de la cible. */
  pen: number;
  /** Portée en px-monde, mesurée de bord à bord. */
  range: number;
  minRange?: number;
  /** Secondes entre deux débuts d'attaque. */
  cooldown: number;
  /** Secondes entre le début du geste et le coup / tir (doit être < cooldown). */
  windup: number;
  /** px-monde par seconde (projectile, lob). */
  projSpeed?: number;
  /** Rayon de zone à l'impact. */
  splash?: number;
  /** Nombre de tirs par attaque et secondes entre chacun. */
  burst?: number;
  burstDelay?: number;
  /** Nombre d'ennemis supplémentaires traversés. */
  pierce?: number;
  /** Impulsion de recul, 0 à 400. */
  knock?: number;
  /** Multiplicateur contre murs et bases (en plus de la table des armures). */
  structMul?: number;
  fx: WeaponFx;
}

/* ───────────────────────── Compétences ───────────────────────── */

export type EffectKind =
  // négatifs
  | 'poison' | 'burn' | 'bleed' // dégâts par seconde (p = dps)
  | 'slow' // p = fraction de vitesse perdue
  | 'stun' | 'root'
  | 'sunder' // p = blindage perdu
  | 'weak' // p = fraction de dégâts perdue
  | 'fear' // recule, p inutilisé
  | 'mark' // p = fraction de dégâts subis en plus
  | 'taunted' // sid = provocateur
  // positifs
  | 'haste' // p = fraction de vitesse d'attaque et de course en plus
  | 'might' // p = fraction de dégâts en plus
  | 'guard' // p = blindage en plus
  | 'regen' // p = PV par seconde
  | 'evade' // p = esquive en plus (0..1)
  | 'invuln';

/** Paramètres de chaque compétence. cd et dur en secondes ; dmg = multiplicateur des dégâts d'arme sauf mention. */
export interface SkillParams {
  // ── Actives (lancées automatiquement quand la situation s'y prête) ──
  /** Fonce sur une cible entre min et max px ; premier coup x dmg. */
  charge: { cd: number; min: number; max: number; speed: number; dmg: number; stun?: number; knock?: number };
  /** Coup étourdissant au contact. */
  bash: { cd: number; dmg: number; stun: number };
  /** Coup circulaire devant soi. */
  cleave: { cd: number; dmg: number; radius: number };
  /** Bond avec impact de zone. */
  leap: { cd: number; min: number; max: number; dmg: number; radius: number; stun?: number };
  /** Rafale répartie sur plusieurs cibles à portée. */
  volley: { cd: number; count: number; dmg: number };
  /** Tir visé : critique garanti, pénétration en plus. */
  aimed: { cd: number; dmg: number; pen: number };
  /** Lancer de zone sur un groupe. */
  grenade: { cd: number; range: number; dmg: number; radius: number; type: DamageType; fx: WeaponFx; effect?: EffectKind; dur?: number; p?: number };
  /** Soigne les alliés organiques les plus blessés ; amount = fraction des PV max. */
  heal: { cd: number; range: number; amount: number; count: number };
  /** Répare machines alliées, murs et base ; amount = fraction des PV max (÷10 sur les structures). */
  repair: { cd: number; range: number; amount: number };
  /** Cri de guerre : bonus aux alliés proches. */
  warcry: { cd: number; radius: number; dmg: number; haste: number; dur: number };
  /** Provocation : les ennemis proches l'attaquent, blindage en plus. */
  taunt: { cd: number; radius: number; dur: number; armor: number };
  /** Onde de choc autour de soi. */
  stomp: { cd: number; radius: number; dmg: number; stun: number; knock: number };
  /** Souffle en cône ; dur = durée de la brûlure. */
  flame: { cd: number; range: number; dmg: number; dur: number };
  /** Immobilise une cible. */
  net: { cd: number; range: number; dur: number };
  /** Invoque des unités (id de SUMMONS). max = nombre vivant simultané, pour tout le joueur. life = secondes. */
  summon: { cd: number; unit: string; count: number; max: number; life: number };
  /** Bouclier temporaire aux alliés proches ; amount = fraction des PV max. Il s'effiloche et disparaît au bout de dur. */
  barrier: { cd: number; radius: number; amount: number; dur: number };
  /** Impulsion : étourdit les machines (x0.4 sur les autres), détruit les boucliers. */
  emp: { cd: number; range: number; radius: number; stun: number; dmg: number };
  /** Fumigène : les alliés proches esquivent. */
  smoke: { cd: number; radius: number; dodge: number; dur: number };
  /** Achève une cible au contact sous le seuil de PV. */
  execute: { cd: number; threshold: number };
  /** Aspire la vie à distance ; heal = fraction des dégâts rendue. */
  drain: { cd: number; range: number; dmg: number; heal: number };
  /** Relève des cadavres proches en unité invoquée. */
  raise: { cd: number; radius: number; count: number; unit: string; life: number };
  /** Zone persistante sur un groupe ennemi. dps = fraction des dégâts d'arme par seconde. */
  cloud: { cd: number; range: number; radius: number; dps: number; dur: number; effect: 'poison' | 'burn' };
  /** Pluie de tirs de zone. */
  barrage: { cd: number; range: number; count: number; dmg: number; radius: number; fx: WeaponFx };
  /** Apparaît dans le dos d'une cible lointaine et frappe. */
  blink: { cd: number; range: number; dmg: number };
  /** Marque une cible : elle subit plus de dégâts. */
  mark: { cd: number; range: number; amp: number; dur: number };
  /** Surchauffe : bonus sur soi, puis dégâts sur soi (fraction des PV max). */
  overcharge: { cd: number; haste: number; dmg: number; dur: number; self: number };

  // ── Passives ──
  /** Chance de bloquer un coup de mêlée et de contre-attaquer (x counter). */
  parry: { chance: number; counter: number };
  dodge: { chance: number };
  /** Fraction des PV max par seconde. */
  regen: { rate: number };
  /** Fraction des dégâts de mêlée renvoyée. */
  thorns: { ratio: number };
  lifesteal: { ratio: number };
  /** Effets à l'impact. dps = fraction des dégâts du coup par seconde. */
  venom: { dps: number; dur: number };
  ignite: { dps: number; dur: number };
  bleed: { dps: number; dur: number };
  /** Réduit le blindage touché. */
  sunder: { armor: number; dur: number };
  /** Sous 50 % de PV : bonus proportionnels aux PV perdus (valeurs au maximum). */
  rage: { dmg: number; haste: number };
  /** Explose en mourant ; dmg = fraction de ses PV max. */
  deathblast: { radius: number; dmg: number; type: DamageType };
  /** Chance de se relever à la mort avec hp (fraction). */
  reanimate: { chance: number; hp: number };
  /** Blindage par allié proche (max compté), en fraction du blindage de référence de l'âge. */
  formation: { armor: number; max: number };
  /** Aura sur les alliés proches. */
  aura: { radius: number; dmg?: number; armor?: number; haste?: number; regen?: number };
  /** Multiplicateur contre structures. */
  siege: { mul: number };
  /** Multiplicateur contre lourds, géants, champions. */
  hunter: { mul: number };
  /** Blesse ce qu'il traverse en marchant. */
  trample: { dmg: number; knock: number };
  /** Les ennemis proches font moins de dégâts. */
  dread: { radius: number; weak: number };
  /** Chaque élimination accélère ses attaques pendant dur. */
  frenzy: { haste: number; dur: number };
  /** Bonus de ricochet et réduction des dégâts de projectile. */
  shell: { ricochet: number; reduce: number };
  /** Survit une fois à un coup mortel avec hp (fraction). */
  laststand: { hp: number };
}

export type SkillId = keyof SkillParams;
export type SkillSpec = { [K in SkillId]: { id: K; name?: LText } & SkillParams[K] }[SkillId];
export type SkillOf<K extends SkillId> = Extract<SkillSpec, { id: K }>;

/* ───────────────────────── Unités ───────────────────────── */

export type UnitTag = 'organic' | 'mech' | 'undead' | 'large' | 'mounted' | 'support' | 'siege';

/** Ce que le rendu et la génération d'images ont besoin de savoir. Aucun effet sur la simulation. */
export interface UnitLook {
  rig: 'biped' | 'brute' | 'beast' | 'rider' | 'vehicle' | 'mech' | 'hover' | 'serpent';
  /** 1 = humain standard, environ 120 px de haut à l'écran au zoom 1. */
  scale: number;
  /** Description visuelle précise en anglais (silhouette, tenue, arme, attitude). */
  prompt: string;
}

export interface UnitDef {
  id: string; // `${race}_${age}_${role}`, `${race}_champion`, ou id libre pour les invocations
  race: RaceId;
  age: AgeId;
  role: UnitRole;
  name: LText;
  /** Une phrase drôle façon carte Borderlands. */
  flavor: LText;
  cost: number;
  /** Secondes de production. */
  train: number;
  pop: number;
  hp: number;
  armor: number;
  armorType: ArmorType;
  /** px-monde par seconde. */
  speed: number;
  /** Rayon au sol, pour les contacts et l'écartement (humain = 22). */
  radius: number;
  weapon: WeaponDef;
  /** Arme de corps à corps de secours des unités à distance. */
  melee?: WeaponDef;
  crit: number;
  critMult: number;
  dodge: number;
  /** Chance de ricochet en plus de la formule (0..1). */
  ricochet: number;
  tags: UnitTag[];
  /** Compétences actives dès le niveau 1 (2 maximum pour les troupes, 3 pour les champions). */
  skills: SkillSpec[];
  /** Technique débloquée au niveau 3. */
  technique?: SkillSpec;
  look: UnitLook;
}

/** Statistiques effectives (def x technologies x améliorations x niveau), recalculées quand elles changent. */
export interface UnitStats {
  dmg: number; // multiplicateur appliqué aux dégâts d'arme
  meleeDmg: number; // multiplicateur en plus pour l'arme de mêlée de secours
  pen: number; // multiplicateur
  armor: number;
  range: number; // multiplicateur
  speed: number; // px par tick
  haste: number; // multiplicateur de vitesse d'attaque
  crit: number;
  critMult: number;
  dodge: number;
  parry: number;
  ricochet: number;
  lifesteal: number;
  regen: number; // PV par tick
  skillCd: number; // multiplicateur
  structMul: number;
}

export type UnitAction =
  | 'spawn' // sort de la base, intouchable
  | 'walk'
  | 'idle'
  | 'windup' // arme son coup ; il part à la fin
  | 'recover'
  | 'cast' // prépare la compétence `skill`
  | 'dash' // charge ou bond en cours
  | 'stun'
  | 'rise'; // se relève (réanimation), intouchable

export interface Effect {
  k: EffectKind;
  /** Ticks restants. */
  t: number;
  p: number;
  /** Joueur à l'origine (-1 = environnement). */
  src: number;
  /** Unité à l'origine (provocation). */
  sid: number;
}

/**
 * Origine d'un coup qu'aucune unité ne porte elle-même. effect : poison, feu, saignement, épines · blast : explosion de mort ·
 * crumble : base qui s'effrite en mort subite.
 */
export type HitCause = 'turret' | 'trap' | 'power' | 'effect' | 'blast' | 'outpost' | 'crumble';

/** 0 aucune · 1 unité (id) · 2 mur (id joueur) · 3 base (id joueur) */
export type TargetKind = 0 | 1 | 2 | 3;

export interface Unit {
  id: number;
  def: string;
  owner: number;
  team: Team;
  x: number;
  /** Profondeur : 0 = fond, LANE_DEPTH = premier plan. */
  y: number;
  /** Hauteur (bonds, projections). */
  z: number;
  vx: number;
  vy: number;
  vz: number;
  face: 1 | -1;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  /** Bouclier temporaire (au-delà de maxShield) perdu à chaque tick. */
  wane?: number;
  stats: UnitStats;
  level: number; // 1..5
  xp: number;
  kills: number;
  act: UnitAction;
  /** Ticks écoulés dans l'action et durée totale prévue. */
  actT: number;
  actDur: number;
  /** Index de compétence en cours (skills, puis technique = skills.length), -1 sinon. */
  skill: number;
  /** 0 = arme principale, 1 = mêlée de secours. */
  weapon: 0 | 1;
  tk: TargetKind;
  tid: number;
  /** Ticks avant la prochaine attaque. */
  cd: number;
  /** Ticks avant chaque compétence (skills + technique). */
  scd: number[];
  fx: Effect[];
  /** Ticks de vie restants pour les invocations, 0 = permanente. */
  life: number;
  /** Nombre de réanimations déjà utilisées ; laststand utilisé. */
  risen: number;
  stood: boolean;
  /** Couloir de profondeur préféré. */
  row: number;
  /** Ticks depuis le dernier coup donné ou reçu. */
  calm: number;
  /** Compteur libre (rafales, tirs doublés). */
  n: number;
  /** Point visé par la compétence en cours. */
  ax: number;
  ay: number;
  /** Nom donné par un scénario ou une vague (boss, personnage à protéger, renfort), pour retrouver l'unité. */
  key?: string;
  /** Boss : multiplicateurs de PV et de dégâts, taille à l'écran (1 = normale), âge figé à sa sortie. */
  boss?: { hp: number; dmg: number; size: number; age: AgeId };
  /** Vient d'être produite : attend devant la porte que sa bande soit au complet. */
  muster?: boolean;
  /** Consigne de scénario : aller en `to` et y rester. fight = false : ne se bat pas et ne s'arrête pas. */
  order?: { to: number; fight: boolean };
}

/* ───────────────────────── Autres entités ───────────────────────── */

export interface Projectile {
  id: number;
  owner: number;
  team: Team;
  /** Unité tireuse, ou -1. */
  src: number;
  kind: 'straight' | 'lob';
  fx: WeaponFx;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  tk: TargetKind;
  tid: number;
  /** Ticks de vol écoulés et prévus. */
  t: number;
  dur: number;
  dmg: number;
  type: DamageType;
  pen: number;
  crit: number;
  critMult: number;
  splash: number;
  knock: number;
  structMul: number;
  /** Ennemis encore traversables. */
  pierce: number;
  hits: number[];
  /** Effet appliqué à l'impact. */
  ek: EffectKind | null;
  et: number;
  ep: number;
  /** Multiplicateur contre les unités 'large'. */
  hunter: number;
}

export interface Zone {
  id: number;
  owner: number;
  team: Team;
  kind: 'poison' | 'burn' | 'supply' | 'swamp';
  x: number;
  y: number;
  r: number;
  t: number;
  dur: number;
  p: number;
}

export interface Corpse {
  id: number;
  def: string;
  owner: number;
  team: Team;
  x: number;
  y: number;
  t: number;
  level: number;
}

/** Actions retardées : impacts de pouvoirs, relèves, largages. */
export interface Scheduled {
  at: number; // tick
  k: 'strike' | 'stampede' | 'drop' | 'raise' | 'reap' | 'emp' | 'zone' | 'shot' | 'rise';
  owner: number;
  team: Team;
  x: number;
  y: number;
  r: number;
  p: number;
  age: AgeId;
  /** Donnée libre : id d'unité, index d'impact... */
  a: number;
  b: string;
}

export interface TurretState {
  type: TurretType;
  age: AgeId;
  cd: number;
  tid: number;
  /** Inclinaison visuelle, -1..1. */
  aim: number;
  spent: number;
}

export interface BaseState {
  /** Centre du bâtiment et position de la porte (face à l'ennemi). */
  x: number;
  gate: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  /** Ticks depuis le dernier dégât. */
  calm: number;
  /** work : ticks de travaux restants. Ils s'arrêtent tant que l'ennemi est au pied du mur. */
  wall: { level: number; hp: number; maxHp: number; work?: number };
  trap: { level: number; cd: number };
  /** Sursauts déjà déclenchés (voir rally, dans fight.ts). */
  rallies?: number;
  /** Longueur = nombre de socles débloqués. */
  sockets: (TurretState | null)[];
  /**
   * Portail de la horde : ni dégâts, ni ciblage. Les troupes d'en face ne dépassent jamais `gate` et attendent
   * vers `line` tant que rien n'approche. field = true : ce n'est pas un portail mais une vraie base sous un champ de
   * force, qui tombera en cours de mission (à dessiner comme une base, sous une bulle).
   */
  portal?: { line: number; field?: boolean };
}

export interface Outpost {
  x: number;
  /** -1 = neutre. */
  owner: Team | -1;
  /** -1 (équipe 0) .. +1 (équipe 1). */
  prog: number;
  cd: number;
}

/* ───────────────────────── Joueurs ───────────────────────── */

export type Controller =
  | { kind: 'human' }
  | { kind: 'ai'; difficulty: Difficulty; personality: Personality }
  | { kind: 'horde' }; // camp des vagues en survie, ou figurant de campagne

export interface QueueItem {
  role: ShopRole;
  def: string;
  paid: number;
  t: number; // ticks restants
  total: number;
}

export interface PlayerStats {
  trained: number;
  kills: number;
  losses: number;
  dmgUnits: number;
  dmgStructs: number;
  goldEarned: number;
  goldSpent: number;
  crits: number;
  ricochets: number;
  parries: number;
  powers: number;
  techs: number;
  bestUnit: { def: string; kills: number; level: number };
  /** Tick d'arrivée à chaque âge (index = âge), -1 sinon. */
  ageAt: number[];
}

/** Modificateurs cumulés d'un joueur (race + technologies + mutateurs + difficulté). */
export interface PlayerMods {
  /** Multiplicateurs par rôle : hp, dmg, armor, pen, range, speed, haste, cost, train. */
  role: Record<UnitRole, RoleMods>;
  goldPassive: number;
  goldMine: number;
  bounty: number;
  xpGain: number;
  unitXp: number;
  researchCost: number;
  researchTime: number;
  baseHp: number;
  baseRegen: number; // fraction des PV max par seconde, au calme
  turretDmg: number;
  turretRange: number;
  turretHaste: number;
  turretPen: number;
  wallHp: number;
  trapDmg: number;
  trapCd: number;
  powerCd: number;
  popCap: number; // ajout
  sockets: number; // ajout
  championRespawn: number;
  /** Chance de réanimation en plus (morts-vivants). */
  reanimate: number;
  /** Capacités spéciales débloquées (voir TechFlag). */
  flags: TechFlag[];
}

export interface RoleMods {
  hp: number;
  dmg: number;
  armor: number;
  pen: number;
  range: number;
  speed: number;
  haste: number;
  cost: number;
  train: number;
  crit: number; // ajout
  critMult: number; // ajout
  dodge: number; // ajout
  parry: number; // ajout
  ricochet: number; // ajout
  lifesteal: number; // ajout
  regen: number; // ajout, fraction des PV max par seconde
  skillCd: number;
}

export type TechFlag =
  // communs
  | 'startLevel2' // les unités sortent au niveau 2
  | 'wallThorns' // le mur renvoie 40 % des dégâts de mêlée
  | 'baseShield' // bouclier de base de 12 % des PV max, se recharge au calme
  | 'goldInterest' // intérêts sur l'or stocké
  | 'extraUnit' // 12 % de chance de doubler une unité produite
  // humains
  | 'tightFormation' // bonus de formation doublé
  | 'bayonet' // mêlée de secours x2 et parade 15 %
  | 'doubleShot' // un tir sur cinq est doublé
  | 'outpostPlus' // avant-poste deux fois plus rentable
  | 'lastSquare' // une chance sur deux de survivre à un coup mortel (25 % des PV + 1,5 s invulnérable), une fois
  // reptiles
  | 'venomAll' // toutes les attaques empoisonnent un peu
  | 'killHeal' // tuer rend 12 % des PV max
  | 'tailDrop' // 20 % d'esquiver un coup mortel et de revenir à 30 % PV, une fois
  | 'twins' // 10 % de jumeaux
  | 'sunderAll' // toutes les attaques rongent le blindage
  // machines
  | 'coreOverload' // explosions de mort +25 % rayon et dégâts
  | 'reactiveArmor' // -30 % de dégâts de zone (explosions, rayons, pouvoirs, compétences)
  | 'faraday' // bouclier d'énergie de 15 % PV à la sortie, se recharge au calme
  | 'recycle' // 20 % du coût rendu à la mort
  // morts-vivants
  | 'graveBreath' // les ennemis proches perdent 8 % de dégâts et de vitesse
  | 'plagueKill' // les éliminations lâchent un nuage de poison
  | 'boneArmor' // les réanimés reviennent à 60 % PV
  | 'eternalLegion' // jusqu'à deux réanimations, le niveau est gardé
  | 'harvest'; // chaque élimination recharge un peu les pouvoirs

export interface PlayerState {
  id: number;
  team: Team;
  /** Place dans la file des bases : 0 = devant, puis 1, 2 vers l'arrière. */
  slot: number;
  name: string;
  title: string;
  /** Index dans PLAYER_COLORS. */
  color: number;
  race: RaceId;
  controller: Controller;
  /** false quand la base est détruite (spectateur). */
  alive: boolean;
  gold: number;
  xp: number;
  age: AgeId;
  evolving: { t: number; total: number } | null;
  mine: number;
  queue: QueueItem[];
  /** Améliorations payantes par type de troupe (0..5). */
  roleLevel: Record<BaseRole, number>;
  techs: string[];
  research: { tech: string; t: number; total: number; paid: number } | null;
  /** Coup de pouce : part d'or en plus tant que les bases de l'équipe vont plus mal que celles d'en face. */
  aid?: number;
  /** Ticks avant disponibilité de chaque pouvoir. */
  powers: [number, number, number];
  champion: { status: 'ready' | 'queued' | 'alive' | 'dead'; t: number; level: number; xp: number; unit: number };
  base: BaseState;
  mods: PlayerMods;
  stats: PlayerStats;
  ai: AiMemory | null;
}

/** Mémoire de l'IA. Sérialisable, comme le reste. */
export interface AiMemory {
  nextThink: number;
  plan: string;
  save: number;
  vars: Record<string, number>;
}

/* ───────────────────────── Configuration de partie ───────────────────────── */

export interface PlayerSetup {
  name: string;
  title: string;
  team: Team;
  slot: number;
  race: RaceId;
  color: number;
  controller: Controller;
  /** Portail indestructible à la place de la base (survie, certaines missions). */
  portal?: boolean;
  /** Âge de départ, s'il diffère de celui de la partie. */
  age?: AgeId;
}

export interface MatchConfig {
  mode: GameMode;
  seed: number;
  pace: Pace;
  map: MapId;
  mutators: MutatorId[];
  startAge: AgeId;
  maxAge: AgeId;
  players: PlayerSetup[];
  missionId: string | null;
}

/* ───────────────────────── États de mode ───────────────────────── */

export interface SurvivalState {
  wave: number;
  phase: 'prep' | 'fight';
  /** Préparation : ticks restants. Combat : ticks écoulés depuis la dernière sortie du portail. */
  t: number;
  toSpawn: { def: string; at: number; level: number; boss?: Unit['boss'] }[];
  /** Unité du boss en jeu, -1 sinon. */
  bossId: number;
  /** Vagues repoussées : le score de la partie. */
  cleared: number;
  /** Joueurs debout au départ de la vague : si l'un d'eux tombe en route, ni l'effectif annoncé ni la prime ne changent. */
  team?: number;
  /** Bonus de PV et de dégâts de la vague en cours, 0.2 = +20 %. */
  fury?: number;
}

export interface ObjectiveState {
  id: string;
  status: 'active' | 'done' | 'failed';
  progress: number;
  target: number;
}

export interface CampaignState {
  missionId: string;
  /** Objectifs révélés jusqu'ici, dans l'ordre. */
  objectives: ObjectiveState[];
  /** Déclencheurs déjà partis. */
  fired: string[];
  /** Compteurs et horloges du scénario. */
  vars: Record<string, number>;
  /** Renforts annoncés par le scénario, pas encore sortis. */
  toSpawn?: { def: string; at: number; level: number; owner: number; key?: string; x?: number; life?: number; boss?: Unit['boss']; order?: Unit['order'] }[];
  /** Groupes de répliques en attente. `until` : consigne, inutile une fois cet objectif rempli. */
  talk?: { since: number; urgent: boolean; until?: string; lines: { portrait: string; name: LText; text: LText }[] }[];
}

/* ───────────────────────── État complet ───────────────────────── */

export interface SimState {
  v: 1;
  tick: number;
  rng: number;
  nextId: number;
  config: MatchConfig;
  width: number;
  players: PlayerState[];
  units: Unit[];
  projectiles: Projectile[];
  zones: Zone[];
  corpses: Corpse[];
  outposts: Outpost[];
  scheduled: Scheduled[];
  survival: SurvivalState | null;
  campaign: CampaignState | null;
  /** Tick de début de la mort subite, -1 avant. */
  suddenDeath: number;
  /** null tant que la partie dure ; -1 = égalité ou défaite collective en survie. */
  winner: Team | -1 | null;
  endTick: number;
}

/* ───────────────────────── Commandes ───────────────────────── */

export type PingKind = 'attack' | 'defend' | 'gold' | 'look';

export type PlayerCommand =
  | { k: 'train'; role: ShopRole }
  | { k: 'cancel'; index: number }
  | { k: 'evolve' }
  | { k: 'research'; tech: string }
  | { k: 'cancelResearch' }
  | { k: 'upgradeRole'; role: BaseRole }
  | { k: 'buildTurret'; socket: number; turret: TurretType }
  | { k: 'upgradeTurret'; socket: number }
  | { k: 'sellTurret'; socket: number }
  | { k: 'upgradeWall' }
  | { k: 'upgradeTrap' }
  | { k: 'upgradeMine' }
  | { k: 'power'; slot: 0 | 1 | 2; x: number }
  | { k: 'giveGold'; to: number; amount: number }
  | { k: 'ping'; x: number; kind: PingKind }
  | { k: 'emote'; id: number }
  | { k: 'surrender' };

/** Émises par l'hôte (déconnexion, retour d'un joueur). */
export type SystemCommand = { k: 'setController'; target: number; controller: Controller };

export interface CommandEnvelope {
  /** Joueur émetteur, -1 pour l'hôte. */
  player: number;
  cmd: PlayerCommand | SystemCommand;
}

/* ───────────────────────── Événements (pour le rendu, le son et l'interface) ───────────────────────── */

export type DenyReason =
  | 'gold' | 'pop' | 'queue' | 'age' | 'xp' | 'max' | 'cooldown' | 'busy' | 'locked' | 'dead' | 'mutator' | 'invalid';

export type SimEvent =
  /** Nouvelle unité : sortie de base, invocation, largage. Une unité relevée est annoncée par 'rise'. */
  | { k: 'spawn'; unit: number; def: string; owner: number; x: number; y: number }
  /** Début d'un geste d'attaque (weapon : 0 principale, 1 secours). */
  | { k: 'attack'; unit: number; weapon: 0 | 1; dur: number }
  | {
      k: 'hit'; x: number; y: number; z: number;
      src: number; dst: number; dstKind: TargetKind;
      dmg: number; type: DamageType; fx: WeaponFx; crit: boolean; lethal: boolean; dir: 1 | -1;
      /** Efficacité du type de dégâts : -1 faible, 0 normal, 1 fort. */
      eff: -1 | 0 | 1;
      /** Absent : une unité a frappé ou tiré. */
      by?: HitCause;
    }
  | { k: 'ricochet'; x: number; y: number; z: number; dst: number; dstKind: TargetKind; dir: 1 | -1; fx: WeaponFx }
  | { k: 'dodge'; dst: number; x: number; y: number }
  | { k: 'parry'; dst: number; src: number; x: number; y: number }
  /** Tir : src = unité, ou -1 et socket/joueur pour une tourelle. */
  | { k: 'shot'; proj: number; src: number; player: number; socket: number; fx: WeaponFx; x: number; y: number; z: number; dir: 1 | -1 }
  /** Rayon instantané. */
  | { k: 'beam'; src: number; player: number; socket: number; fx: WeaponFx; x: number; y: number; z: number; tx: number; ty: number; tz: number }
  | { k: 'blast'; x: number; y: number; r: number; fx: WeaponFx; type: DamageType; team: Team }
  | {
      k: 'death'; unit: number; def: string; owner: number; team: Team; x: number; y: number; z: number; level: number;
      type: DamageType; fx: WeaponFx; dir: 1 | -1; face: 1 | -1;
      /** 0..3 : violence de la mort (dégâts en trop / PV max). */
      power: number; crit: boolean; killer: number;
    }
  | { k: 'rise'; unit: number; x: number; y: number }
  | { k: 'save'; unit: number; why: 'laststand' | 'tailDrop' | 'lastSquare' }
  | { k: 'level'; unit: number; level: number; x: number; y: number }
  | { k: 'skill'; unit: number; skill: SkillId; x: number; y: number; tx: number; ty: number; r: number }
  | { k: 'heal'; unit: number; amount: number; x: number; y: number }
  | { k: 'effect'; unit: number; effect: EffectKind }
  | { k: 'gold'; player: number; amount: number; x: number; y: number; why: 'kill' | 'outpost' | 'gift' | 'recycle' | 'sell' | 'wave' }
  | { k: 'evolveStart'; player: number }
  | { k: 'evolve'; player: number; age: AgeId }
  | { k: 'research'; player: number; tech: string; done: boolean }
  | { k: 'build'; player: number; what: 'turret' | 'wall' | 'trap' | 'mine' | 'role' | 'sell'; socket: number; level: number }
  | { k: 'trap'; player: number; x: number; y: number }
  | { k: 'wallDown'; player: number; x: number }
  /** Sursaut d'une base très abîmée : onde de choc, pouvoirs rechargés, un peu d'or. */
  | { k: 'rally'; player: number; x: number; r: number }
  | { k: 'baseDown'; player: number; x: number; by: number }
  /** Annonce d'un pouvoir (cercle au sol), puis chaque impact. player = -1 : frappe du défi « Ciel capricieux ». */
  | { k: 'power'; player: number; slot: 0 | 1 | 2; power: string; age: AgeId; x: number; r: number; delay: number }
  | { k: 'powerHit'; power: string; age: AgeId; team: Team; x: number; y: number; r: number }
  | { k: 'outpost'; index: number; team: Team | -1; x: number }
  | { k: 'wave'; n: number; boss: boolean }
  | { k: 'waveClear'; n: number }
  | { k: 'objective'; id: string; status: 'active' | 'done' | 'failed' }
  | { k: 'dialog'; portrait: string; name: LText; text: LText }
  | { k: 'ping'; player: number; x: number; kind: PingKind }
  | { k: 'emote'; player: number; id: number }
  | { k: 'controller'; player: number; controller: Controller }
  | { k: 'suddenDeath' }
  | { k: 'end'; winner: Team | -1 }
  | { k: 'deny'; player: number; reason: DenyReason };

/* ───────────────────────── Données statiques ───────────────────────── */

export interface AgeDef {
  id: AgeId;
  name: LText;
  /** XP cumulée depuis l'âge précédent et or pour ATTEINDRE cet âge. */
  xp: number;
  gold: number;
  /** Secondes de transition. */
  time: number;
  /** Multiplicateurs de l'échelle technologique. */
  hpMul: number;
  dmgMul: number;
  costMul: number;
  /** Blindage et pénétration de référence de l'âge. */
  armor: number;
  passive: number;
  baseHp: number;
}

export interface RaceDef {
  id: RaceId;
  name: LText;
  people: LText; // surnom ("Les Refroidis")
  motto: LText;
  /** Trois points forts/faibles affichés au choix de la race. */
  perks: LText[];
  /** Compétences passives ajoutées à toutes les troupes de la race. */
  traits: SkillSpec[];
  mods: TechMod[];
  tags: UnitTag[];
}

export interface TechMod {
  stat:
    | keyof RoleMods
    | 'goldPassive' | 'goldMine' | 'bounty' | 'xpGain' | 'unitXp' | 'researchCost' | 'researchTime'
    | 'baseHp' | 'baseRegen' | 'turretDmg' | 'turretRange' | 'turretHaste' | 'turretPen'
    | 'wallHp' | 'trapDmg' | 'trapCd' | 'powerCd' | 'popCap' | 'sockets' | 'championRespawn' | 'reanimate';
  /** mul : multiplie (1.1 = +10 %) · add : ajoute. */
  op: 'mul' | 'add';
  value: number;
  /** Rôles concernés ; absent = tous. */
  roles?: UnitRole[];
}

export type TechBranch = 'war' | 'defense' | 'economy' | 'race';

export interface TechDef {
  id: string;
  branch: TechBranch;
  /** Uniquement pour la branche 'race'. */
  race?: RaceId;
  /** 1..6 : le palier t demande l'âge t-1 et une technologie du palier précédent de la branche. */
  tier: 1 | 2 | 3 | 4 | 5 | 6;
  /** Paliers à choix : prendre A interdit B. */
  choice?: 'A' | 'B';
  name: LText;
  desc: LText;
  cost: number;
  /** Secondes. */
  time: number;
  mods: TechMod[];
  flags?: TechFlag[];
  icon: string;
}

export interface TurretDef {
  type: TurretType;
  age: AgeId;
  name: LText;
  desc: LText;
  cost: number;
  weapon: WeaponDef;
  /** Effet appliqué (type 'control'). */
  effect?: { k: EffectKind; dur: number; p: number };
  prompt: string;
}

export type PowerKind = 'strike' | 'supply' | 'drop' | 'swamp' | 'stampede' | 'emp' | 'colossus' | 'raise' | 'reap';

export interface PowerDef {
  id: string;
  race: RaceId;
  slot: 0 | 1 | 2;
  kind: PowerKind;
  /** Un nom par âge (longueur 6) ou un seul nom (longueur 1). */
  names: LText[];
  desc: LText;
  cd: number;
  radius: number;
  /** Secondes entre le clic et le premier impact. */
  delay: number;
  minAge: AgeId;
  icon: string;
}

export interface MutatorDef {
  id: MutatorId;
  name: LText;
  desc: LText;
  icon: string;
}

export interface MapDef {
  id: MapId;
  name: LText;
}
