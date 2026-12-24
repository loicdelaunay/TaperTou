import type { Container } from 'pixi.js';
import type { DamageType, MatchConfig, SimEvent, SimState, Team, Unit, UnitDef, WeaponFx } from '../sim/types';
import type { Settings } from '../app/contracts';

/**
 * REPÈRE : x monde = x simulation ; à l'écran, le sol va de la profondeur y=0 (fond) à y=LANE_DEPTH
 * (premier plan). Un point (x, y, z) s'affiche en (x, GROUND_Y + y * DEPTH_SCALE - z) dans le
 * conteneur monde, z étant la hauteur. L'origine d'une unité est entre ses pieds.
 */
export const GROUND_Y = 0;
export const DEPTH_SCALE = 1.15;
export const groundY = (y: number): number => GROUND_Y + y * DEPTH_SCALE;

/** Vue d'une unité : possède sa propre animation, ne lit que l'état fourni. */
export interface UnitView {
  /** À placer dans le calque des unités ; l'origine est au sol, entre les pieds. */
  readonly root: Container;
  /** Hauteur visible, pour placer barre de vie, étoiles et chiffres. */
  readonly height: number;
  /** Après chaque tick : l'unité a changé d'action, d'orientation, d'effets... */
  sync(u: Unit): void;
  /** À chaque image. speed = vitesse réelle de déplacement à l'écran (px/s), pour caler la marche. */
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
  onEvents(state: SimState, events: readonly SimEvent[], view: FxHost): void;
  update(dt: number): void;
  setSettings(s: Settings): void;
  clear(): void;
}

/** Ce que la couche d'effets peut demander au moteur de rendu. */
export interface FxHost {
  unitView(id: number): UnitView | null;
  /** Position monde lissée d'une unité, telle qu'affichée à cet instant. */
  unitPos(id: number): { x: number; y: number; z: number } | null;
  shake(power: number, x: number): void;
  /** Ralenti général de l'image, 0..1, pendant ms (visuel seulement). */
  slowmo(factor: number, ms: number): void;
  flash(color: string, alpha: number, ms: number): void;
  playerColor(player: number): string;
}

export type Pick =
  | { k: 'unit'; id: number }
  | { k: 'turret'; player: number; socket: number }
  | { k: 'base'; player: number }
  | { k: 'outpost'; index: number }
  | null;

export interface BattleRenderer {
  /** Charge décor, bases et troupes de la partie. progress 0..1. */
  load(config: MatchConfig, me: number, progress: (p: number) => void): Promise<void>;
  /** Après chaque tick de simulation. */
  onTick(state: SimState, events: readonly SimEvent[]): void;
  /** À chaque image affichée. */
  frame(dtMs: number, alpha: number): void;
  readonly camera: {
    x: number;
    zoom: number;
    /** Largeur visible en px-monde. */
    readonly span: number;
    moveTo(x: number, instant?: boolean): void;
    pan(dx: number): void;
    zoomBy(factor: number, screenX: number): void;
  };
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
}
