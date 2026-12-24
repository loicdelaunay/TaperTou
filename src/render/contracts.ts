import type { Container } from 'pixi.js';
import { dirOf } from '../sim/index';
import type { DamageType, EffectKind, MatchConfig, SimEvent, SimState, Team, Unit, UnitDef, WeaponFx } from '../sim/types';
import type { Settings } from '../app/contracts';

/**
 * REPÈRE : x monde = x simulation ; à l'écran, le sol va de la profondeur y=0 (fond) à y=LANE_DEPTH
 * (premier plan). Un point (x, y, z) s'affiche en (x, GROUND_Y + y * DEPTH_SCALE - z) dans le
 * conteneur monde, z étant la hauteur. L'origine d'une unité est entre ses pieds.
 */
export const GROUND_Y = 0;
export const DEPTH_SCALE = 1.15;
export const groundY = (y: number): number => GROUND_Y + y * DEPTH_SCALE;
/** Point que vise la caméra pour montrer une base : un peu devant sa porte, là où ses troupes sortent. */
export const doorstep = (gate: number, team: Team): number => gate + dirOf(team) * 120;

/** Vue d'une unité : possède sa propre animation, ne lit que l'état fourni. */
export interface UnitView {
  /**
   * À placer dans le calque des unités, en (x, groundY(y)) ; l'origine est au sol, entre les pieds.
   * La vue ajoute elle-même la hauteur (u.z) et dessine l'ombre au sol : ne pas retrancher z.
   */
  readonly root: Container;
  /**
   * Ombre au sol, si la vue la sépare de root : le moteur la place alors sous toutes les troupes, au même point que root.
   * Sans elle, l'ombre d'une troupe assombrit les jambes de celle qui est derrière.
   */
  readonly shadow?: Container;
  /** Hauteur visible, pour placer barre de vie, étoiles et chiffres. */
  readonly height: number;
  /**
   * États que la vue montre elle-même sur la figure ('shield' = bulle du bouclier) : la couche d'effets ne les habille pas
   * une deuxième fois. Les autres (flammes, filet, cible...) lui reviennent.
   */
  readonly wears?: ReadonlySet<EffectKind | 'shield'>;
  /** Après chaque tick : l'unité a changé d'action, d'orientation, d'effets... */
  sync(u: Unit): void;
  /** À chaque image. dt en secondes ; speed = vitesse réelle de déplacement à l'écran (px-monde/s), pour caler la marche. */
  animate(dt: number, speed: number): void;
  /** Réaction visuelle à un coup reçu. force 0..1. */
  flinch(dir: 1 | -1, force: number, type: DamageType): void;
  /** Fige l'animation quelques millisecondes (arrêt sur impact). */
  hitstop(ms: number): void;
  /** Lance la mort ; la vue appelle done() quand elle peut être détruite. */
  die(opts: { dir: 1 | -1; power: number; type: DamageType; fx: WeaponFx }, done: () => void): void;
  /** Point de sortie du tir dans le repère de root. */
  muzzle(): { x: number; y: number };
  destroy(): void;
}

export interface UnitViewFactory {
  /** Prépare (dessine ou charge) les images d'une unité dans une couleur de joueur. Mis en cache. */
  preload(def: UnitDef, color: string): Promise<void>;
  create(def: UnitDef, color: string, team: Team): UnitView;
  /** Portrait carré pour la boutique et les cartes (data URL ou URL). */
  portrait(def: UnitDef, color: string, size: number): Promise<string>;
}

/** Couche d'effets : impacts, explosions, onomatopées, sang, pouvoirs, chiffres. */
export interface FxLayer {
  /** Derrière les unités (décalcomanies, cercles au sol) et devant (étincelles, texte). */
  readonly back: Container;
  readonly front: Container;
  /**
   * Chiffres, mots et pancartes, dans le repère du monde : à afficher par-dessus les barres de vie, qui les rayeraient.
   * Tant que l'hôte ne leur donne pas de parent, ils restent dans front.
   */
  readonly signs?: Container;
  /** Tenue quand les planches d'effets et les polices sont prêtes ; à attendre pendant le chargement. Avant, rien ne s'affiche. */
  readonly ready?: Promise<void>;
  onEvents(state: SimState, events: readonly SimEvent[], view: FxHost): void;
  /**
   * À chaque image, après la mise en place des unités. dt en secondes ; alpha = avancement vers le prochain tick, 0..1
   * (GameSession.alpha), pour que les projectiles touchent à l'image près. Sans lui, il est estimé.
   */
  update(dt: number, alpha?: number): void;
  setSettings(s: Settings): void;
  clear(): void;
}

/** Ce que la couche d'effets peut demander au moteur de rendu. */
export interface FxHost {
  unitView(id: number): UnitView | null;
  /** Position monde lissée d'une unité, telle qu'affichée à cet instant. */
  unitPos(id: number): { x: number; y: number; z: number } | null;
  /**
   * Secousse de caméra, power 0..1 (0.15 gros coup, 0.4 explosion, 1 base détruite), atténuée si x est loin de l'image.
   * Explosions, pouvoirs et bases : à demander par la couche d'effets. Le moteur s'occupe seul de flinch, hitstop, die
   * et du petit à-coup de caméra des gros coups.
   */
  shake(power: number, x: number): void;
  /** Ralenti général de l'image, 0..1, pendant ms (visuel seulement). */
  slowmo(factor: number, ms: number): void;
  flash(color: string, alpha: number, ms: number): void;
  playerColor(player: number): string;
  /** Joueur local, -1 = spectateur : seules ses primes sont chiffrées. Absent, on montre celles de tout le monde. */
  readonly me?: number;
  /** Bouche d'une tourelle (BaseView.muzzle). Absent ou null : on part de la position du socle dans la simulation. */
  turretMuzzle?(player: number, socket: number): { x: number; z: number } | null;
}

export type Pick =
  | { k: 'unit'; id: number }
  | { k: 'turret'; player: number; socket: number }
  | { k: 'base'; player: number }
  | { k: 'outpost'; index: number }
  | null;

/**
 * Base d'un joueur : bâtiment, drapeaux, mur, piège, mine, tourelles sur leurs socles.
 * `back` passe derrière les unités, `front` devant (montants de porte, débris). Repère monde.
 */
export interface BaseView {
  readonly back: Container;
  readonly front: Container;
  /**
   * Pans du mur, un par rang de profondeur, déjà placés en (x, groundY(y)). Le moteur peut les glisser dans le calque des
   * unités, triés par y comme elles : amis et ennemis passent alors vraiment devant et derrière. Sinon, ils restent dans
   * back et front. La vue les anime et les détruit, où qu'ils soient.
   */
  readonly pieces?: readonly { readonly node: Container; readonly y: number }[];
  /** Tenue quand les images sont prêtes ; à attendre pendant le chargement. Avant, la base n'est pas affichée. */
  readonly ready?: Promise<void>;
  /** Après chaque tick. */
  sync(state: SimState, events: readonly SimEvent[]): void;
  /** À chaque image. dt en secondes. */
  animate(dt: number): void;
  /** Bouche de la tourelle, en px-monde affichés (x, hauteur z). */
  muzzle(socket: number): { x: number; z: number };
  /** Zone cliquable du bâtiment et des socles. */
  hit(x: number, z: number): { k: 'turret'; socket: number } | { k: 'base' } | null;
  destroy(): void;
}

export interface OutpostView {
  readonly root: Container;
  /** Tenue quand les images sont prêtes ; à attendre pendant le chargement. */
  readonly ready?: Promise<void>;
  sync(state: SimState, events: readonly SimEvent[]): void;
  /** À chaque image. dt en secondes. */
  animate(dt: number): void;
  destroy(): void;
}

/** Points d'entrée attendus :
 *  src/render/index.ts        export async function createRenderer(host: HTMLElement, settings: Settings): Promise<BattleRenderer>
 *                             Commence par import 'pixi.js/unsafe-eval' : dans Electron, la page n'a pas le droit d'évaluer
 *                             du code généré, et PixiJS refuse alors de démarrer (cela ne se voit pas dans un navigateur).
 *  src/render/units/index.ts  export function createUnitFactory(renderer: Renderer): UnitViewFactory
 *  src/render/fx/index.ts     export function createFxLayer(renderer: Renderer, settings: Settings): FxLayer
 *  src/render/bases/index.ts  export function createBaseView(renderer: Renderer, config: MatchConfig, player: number): BaseView
 *                             export function createOutpostView(renderer: Renderer, index: number): OutpostView
 *  (Renderer = import type { Renderer } from 'pixi.js')
 */
export interface BattleRenderer {
  /** Charge décor, bases et troupes de la partie. progress 0..1. */
  load(config: MatchConfig, me: number, progress: (p: number) => void): Promise<void>;
  /** Après chaque tick de simulation. */
  onTick(state: SimState, events: readonly SimEvent[]): void;
  /** À chaque image affichée. */
  frame(dtMs: number, alpha: number): void;
  readonly camera: {
    /** Abscisse monde au centre de l'image : on voit de x - span / 2 à x + span / 2. */
    x: number;
    /** 1 = un px-monde par pixel sur un écran de 1080 px de haut. */
    zoom: number;
    /** Largeur visible en px-monde. */
    readonly span: number;
    moveTo(x: number, instant?: boolean): void;
    /** Déplacement en px-monde (pour une souris : pixels * span / largeur de l'image). L'élan est géré ici. */
    pan(dx: number): void;
    /** factor > 1 rapproche ; screenX = point fixe, en pixels CSS depuis le bord gauche de l'hôte. */
    zoomBy(factor: number, screenX: number): void;
  };
  /** Coordonnées écran : pixels CSS depuis le coin haut gauche de l'hôte. */
  screenToWorld(sx: number, sy: number): { x: number; y: number };
  worldToScreen(x: number, y: number, z: number): { x: number; y: number };
  pick(sx: number, sy: number): Pick;
  /** Cercle de visée d'un pouvoir, suivi de la souris ; null pour quitter la visée. */
  setAim(aim: { x: number; radius: number; color: string } | null): void;
  setHighlight(p: Pick): void;
  setSettings(s: Settings): void;
  resize(): void;
  destroy(): void;
  readonly units: UnitViewFactory;
  /**
   * Rideau. Il est fermé pendant load() ; openCurtain(), appelé avant la première image, le lève, sinon il s'efface.
   * closeCurtain() le fait tomber avec un écriteau « FIN », closeCurtain(true) le ferme d'un coup. Les promesses sont tenues
   * quand le mouvement est fini.
   */
  openCurtain?(): Promise<void>;
  closeCurtain?(instant?: boolean): Promise<void>;
  /** Abscisse du combat principal, null quand tout est calme (touche « aller au combat »). */
  readonly hotspot?: number | null;
  /** Partie déjà commencée (reconnexion) : après load(), attend les images de tout ce qui est en jeu. Immédiat sinon. */
  prepare?(state: SimState): Promise<void>;
}
