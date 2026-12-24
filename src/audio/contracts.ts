import type { AgeId, SimEvent, SimState } from '../sim/types';
import type { Settings } from '../app/contracts';

export type UiSound =
  | 'hover' | 'click' | 'back' | 'open' | 'close' | 'error' | 'coin' | 'train' | 'build' | 'research' | 'techDone'
  | 'evolveReady' | 'evolve' | 'power' | 'chat' | 'ping' | 'countdown' | 'go' | 'unlock' | 'page';

export type MusicScene =
  | { k: 'menu' }
  | { k: 'lobby' }
  | { k: 'battle'; age: AgeId }
  | { k: 'victory' }
  | { k: 'defeat' }
  | { k: 'silence' };

export interface AudioEngine {
  /** À appeler après un premier geste du joueur (règle des navigateurs). Sans danger si répété. */
  unlock(): Promise<void>;
  setSettings(s: Settings): void;
  ui(id: UiSound): void;
  /** Bruitages de bataille ; camX et span servent au panoramique et à l'atténuation. */
  onTick(state: SimState, events: readonly SimEvent[], me: number, camX: number, span: number): void;
  music(scene: MusicScene): void;
  /** Intensité du combat, 0 (calme) à 1 (furie). Lissée par le moteur. */
  intensity(x: number): void;
  update(dtMs: number): void;
}
