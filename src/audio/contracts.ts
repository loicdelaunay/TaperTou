import type { AgeId, SimEvent, SimState } from '../sim/types';
import type { Settings } from '../app/contracts';

export type UiSound =
  | 'hover' | 'click' | 'back' | 'open' | 'close' | 'error' | 'coin' | 'train' | 'build' | 'research' | 'techDone'
  | 'evolveReady' | 'evolve' | 'power' | 'chat' | 'ping' | 'countdown' | 'go' | 'unlock' | 'page';

/** Musiques enregistrées si elles existent (format du manifeste : music/manifest.ts), de synthèse sinon. */
export type MusicScene =
  | { k: 'menu' }
  | { k: 'lobby' }
  | { k: 'battle'; age: AgeId }
  /** Un boss est en scène. Sans piste à lui, la bataille de cet âge continue, au plus fort. */
  | { k: 'boss'; age: AgeId }
  | { k: 'victory' }
  | { k: 'defeat' }
  | { k: 'silence' };

export interface AudioEngine {
  /** À appeler après un premier geste du joueur (règle des navigateurs). Sans danger si répété. */
  unlock(): Promise<void>;
  /** true : plus un bruit, jusqu'à false. Sans effet tant que rien n'a encore été joué. */
  hush?(on: boolean): void;
  setSettings(s: Settings): void;
  ui(id: UiSound): void;
  /** Bruitages de bataille ; camX et span servent au panoramique et à l'atténuation. */
  onTick(state: SimState, events: readonly SimEvent[], me: number, camX: number, span: number): void;
  music(scene: MusicScene): void;
  /**
   * Intensité du combat, 0 (calme) à 1 (furie). Lissée par le moteur. Sans aucun appel, il l'estime
   * lui-même d'après les coups échangés près de la caméra.
   */
  intensity(x: number): void;
  update(dtMs: number): void;
  /**
   * Ralenti sonore : tout devient sourd et grave pendant `ms`, `factor` = vitesse apparente (0..1).
   * Déclenché tout seul à la fin d'une partie ; disponible pour d'autres coups d'éclat.
   */
  slowmo?(factor: number, ms: number): void;
}
