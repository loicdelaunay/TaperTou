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

export const DEFAULT_SETTINGS: Settings = {
  lang: 'fr', master: 0.8, music: 0.6, sfx: 0.9, voices: true, gore: 2, shake: 1, damageNumbers: true, onomatopoeia: true,
  healthBars: 'hurt', edgeScroll: true, fullscreen: true, quality: 'high', uiScale: 1,
};

export const DEFAULT_PROFILE: Profile = {
  name: '', color: 0, title: 'rookie', xp: 0,
  stats: { games: 0, wins: 0, kills: 0, losses: 0, ages: 0, crits: 0, ricochets: 0, bestWave: 0, byRace: {} },
  unlockedTitles: ['rookie'], missions: {}, tutorialDone: false,
};

function load<T extends object>(key: string, base: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return structuredClone(base);
    // Fusion superficielle : un réglage ajouté par une mise à jour prend sa valeur par défaut.
    return { ...structuredClone(base), ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return structuredClone(base);
  }
}

export const settings = signal<Settings>(load('tapertou.settings', DEFAULT_SETTINGS));
export const profile = signal<Profile>(load('tapertou.profile', DEFAULT_PROFILE));

if (typeof globalThis.localStorage !== 'undefined') {
  effect(() => localStorage.setItem('tapertou.settings', JSON.stringify(settings.value)));
  effect(() => localStorage.setItem('tapertou.profile', JSON.stringify(profile.value)));
}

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

export const appVersion = (): string => (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0');
