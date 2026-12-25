import { effect, signal } from '@preact/signals';
import type { LobbyState } from '../net/lobby';
import type { MatchConfig, SimState } from '../sim/types';
import type { GameSession, Profile, Settings, UpdateInfo } from './contracts';

/** État global de l'application. Tout ce qui est persistant est relu et réécrit dans localStorage. */

export type Route =
  | { k: 'boot' }
  | { k: 'menu' }
  | { k: 'skirmish' } // salon local
  | { k: 'mission' } // salon local d'une mission, avec des IA alliées
  | { k: 'browse' } // parties du réseau local
  | { k: 'lobby' } // salon réseau
  | { k: 'survival' }
  | { k: 'campaign' }
  | { k: 'profile' }
  | { k: 'options' }
  | { k: 'credits' }
  | { k: 'match' }
  | { k: 'end' };

export const route = signal<Route>({ k: 'boot' });

/** On joue avec les doigts : ni survol, ni clic droit, ni clavier. Suit le dernier geste, car certains ordinateurs ont aussi un écran tactile. */
export const touch = signal(globalThis.matchMedia?.('(pointer: coarse)').matches ?? false);
globalThis.addEventListener?.('pointerdown', (e) => (touch.value = e.pointerType === 'touch'), true);

export const DEFAULT_SETTINGS: Settings = {
  lang: 'fr', master: 0.8, music: 0.6, sfx: 0.9, voices: true, gore: 2, shake: 1, damageNumbers: true, onomatopoeia: true,
  healthBars: 'hurt', edgeScroll: true, fullscreen: true, uiScale: 1, server: '', autoResolution: true, resolution: 1, showFps: false,
  // Une tablette ou un téléphone a moins de mémoire, et un écran assez fin pour cacher la différence.
  quality: touch.peek() && globalThis.window.tapertou?.platform !== 'desktop' ? 'medium' : 'high',
};

export const DEFAULT_PROFILE: Profile = {
  name: '', color: 0, title: 'rookie', xp: 0,
  stats: { games: 0, wins: 0, kills: 0, losses: 0, ages: 0, crits: 0, ricochets: 0, bestWave: 0, byRace: {} },
  unlockedTitles: ['rookie'], missions: {}, tutorialDone: false,
};

/** Mémoire du navigateur. Avec les cookies bloqués, y toucher lève une erreur : on joue quand même, sans rien retenir. */
export function recall(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
export function keep(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Refusé, ou plus de place : la prochaine visite repartira de ce qui avait été gardé.
  }
}

function load<T extends object>(key: string, base: T): T {
  try {
    const raw = recall(key);
    if (!raw) return structuredClone(base);
    // Fusion superficielle : un réglage ajouté par une mise à jour prend sa valeur par défaut.
    return { ...structuredClone(base), ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return structuredClone(base);
  }
}

export const settings = signal<Settings>(load('tapertou.settings', DEFAULT_SETTINGS));
export const profile = signal<Profile>(load('tapertou.profile', DEFAULT_PROFILE));

effect(() => keep('tapertou.settings', JSON.stringify(settings.value)));
effect(() => keep('tapertou.profile', JSON.stringify(profile.value)));

export const patchSettings = (p: Partial<Settings>): void => {
  settings.value = { ...settings.value, ...p };
};
export const patchProfile = (p: Partial<Profile>): void => {
  profile.value = { ...profile.value, ...p };
};

/** Salon affiché (local ou réseau). */
export const lobby = signal<LobbyState | null>(null);
/** Partie en cours. */
export const session = signal<GameSession | null>(null);

export interface MatchResult {
  config: MatchConfig;
  state: SimState;
  me: number;
  /** true : victoire du joueur local ; null : spectateur ou égalité. */
  won: boolean | null;
  xp: number;
  levelBefore: number;
  levelAfter: number;
  unlocked: string[];
}
export const result = signal<MatchResult | null>(null);

export type UpdateState =
  | { k: 'none' }
  | { k: 'offer'; info: UpdateInfo }
  | { k: 'downloading'; info: UpdateInfo; percent: number; mbPerSec: number }
  | { k: 'ready'; info: UpdateInfo }
  | { k: 'failed'; info: UpdateInfo; message: string };
export const update = signal<UpdateState>({ k: 'none' });

/** Ce que la bataille dessine vraiment, relevé chaque seconde. share : part des pixels de l'écran, en largeur et en hauteur. */
export const drawn = signal<{ fps: number; share: number } | null>(null);

export const appVersion = (): string => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0');
