import type { AudioEngine } from './contracts';
import { type AudioOptions, GameAudio } from './engine';

/** Sans WebAudio (tests, serveur, vieux navigateur), le jeu tourne en silence. */
const MUTE: AudioEngine = {
  unlock: () => Promise.resolve(),
  setSettings: () => undefined,
  ui: () => undefined,
  onTick: () => undefined,
  music: () => undefined,
  intensity: () => undefined,
  update: () => undefined,
  slowmo: () => undefined,
};

export const createAudio = (options?: AudioOptions): AudioEngine => (typeof AudioContext === 'undefined' ? MUTE : new GameAudio(options));

/** Le moteur son du jeu. Rien n'est joué avant le premier appel à unlock(). */
export const audio: AudioEngine = createAudio();

export type { AudioEngine, MusicScene, UiSound } from './contracts';
export { battleScene } from './music/scene';
