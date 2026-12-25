import { batch, effect, signal } from '@preact/signals';
import type { Push } from '../net/account';
import type { LobbyState } from '../net/lobby';
import type { MatchConfig, SimState } from '../sim/types';
import type { GameSession, Profile, Settings, UpdateInfo } from './contracts';
import { DEFAULT_PROFILE } from './defaults';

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

export { DEFAULT_PROFILE };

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

function forget(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Rien à oublier.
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

const ACCOUNT_KEY = 'tapertou.account';
const LOCAL_KEY = 'tapertou.profile';

/** Le compte relié à cet appareil. Sa progression est rangée avec lui, d'un seul geste : l'une sans l'autre, elle compterait double. */
export interface Linked {
  server: string;
  id: string;
  login: string;
  /** null : le serveur ne reconnaît plus cet appareil, il faut redonner le mot de passe. */
  token: string | null;
  /** Dernier état connu du compte. Ce que `profile` a de plus est à envoyer. */
  rev: number;
  base: Profile;
  /** Envoi dont on attend encore la réponse. */
  pending: Push | null;
}
function recallAccount(): (Linked & { profile: Profile }) | null {
  const saved = load<Partial<Linked> & { profile?: Profile }>(ACCOUNT_KEY, {});
  return saved.login && saved.server && saved.base && saved.profile ? (saved as Linked & { profile: Profile }) : null;
}
/** Le profil sans compte de cet appareil. Il attend là tant qu'un compte est ouvert. */
export const localProfile = (): Profile => load(LOCAL_KEY, DEFAULT_PROFILE);

const found = recallAccount();
export const linked = signal<Linked | null>(found && (({ profile: _, ...l }) => l)(found));
export const profile = signal<Profile>(found?.profile ?? localProfile());

/** Passe d'un compte à un autre, ou au profil de l'appareil, sans écrire l'un à la place de l'autre. */
export function switchTo(account: Linked | null, p: Profile): void {
  batch(() => {
    linked.value = account;
    profile.value = p;
  });
  if (!account) forget(ACCOUNT_KEY);
  seen = onDisk();
}

effect(() => keep('tapertou.settings', JSON.stringify(settings.value)));
/**
 * Deux onglets du même navigateur partagent cette mémoire, pas leurs variables. Avant de changer le profil, ou d'envoyer sa progression,
 * chacun reprend donc ce que l'autre a écrit : sans cela, une partie se perdrait ou compterait double.
 */
let seen: string | null = null;
const onDisk = (): string => `${recall(ACCOUNT_KEY)}\n${recall(LOCAL_KEY)}`;
effect(() => {
  const account = linked.value;
  if (account) keep(ACCOUNT_KEY, JSON.stringify({ ...account, profile: profile.value }));
  else keep(LOCAL_KEY, JSON.stringify(profile.value));
  // Relu, et non supposé : avec une mémoire refusée, rien n'aura changé.
  seen = onDisk();
});
export function refresh(): void {
  if (onDisk() === seen) return;
  const other = recallAccount();
  if (other) {
    const { profile: p, ...l } = other;
    switchTo(l, p);
  } else if (linked.peek()) switchTo(null, localProfile());
  else profile.value = localProfile();
}
/** Compte dont le profil de l'appareil est la copie : l'y ajouter compterait tout deux fois. */
const COPY_KEY = 'tapertou.copy';
export const copyOf = (): string | null => recall(COPY_KEY);
export const markCopy = (id: string): void => keep(COPY_KEY, id);
export function clearLocalProfile(): void {
  forget(COPY_KEY);
  keep(LOCAL_KEY, JSON.stringify(DEFAULT_PROFILE));
  seen = onDisk();
}

export const patchSettings = (p: Partial<Settings>): void => {
  settings.value = { ...settings.value, ...p };
};
export const patchProfile = (p: Partial<Profile>): void => {
  refresh();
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
