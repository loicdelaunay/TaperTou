import type { MatchConfig, PlayerCommand, SimEvent, SimState } from '../sim/types';
import type { Identity, LobbyAction, LobbyState } from '../net/lobby';
import type { LanGame, RejectReason } from '../net/protocol';

/* ───────────────────────── Session de jeu ───────────────────────── */

export type SessionNotice =
  | { k: 'waiting'; names: string[] }
  | { k: 'go' }
  /** player === me : c'est notre propre liaison qui est coupée, et skipWait() renonce à la rétablir. */
  | { k: 'pause'; player: number; name: string; seconds: number; votes: number; needed: number }
  | { k: 'resume' }
  | { k: 'chat'; player: number; name: string; text: string; team: boolean }
  | { k: 'resync' }
  | { k: 'latency'; ms: number }
  /** L'hôte a disparu : on propose de continuer seul contre des IA. */
  | { k: 'hostLost'; /** Jeu en ligne : c'est notre liaison qui est perdue. */ online?: boolean; /** L'état de la partie est abîmé : on ne peut même pas la finir seul. */ broken?: boolean }
  | { k: 'backToLobby' };

/**
 * Une partie en cours, locale ou réseau. Le rendu, le son et l'interface ne connaissent que ça.
 * update() est appelé à chaque image ; il exécute zéro, un ou plusieurs ticks et prévient les abonnés.
 * En réseau, le premier update() annonce aux autres que le chargement est fini.
 */
export interface GameSession {
  readonly kind: 'local' | 'lan';
  readonly config: MatchConfig;
  /** Joueur local, -1 = spectateur. */
  readonly me: number;
  readonly state: SimState;
  /** Avancement vers le prochain tick, 0..1, pour interpoler les positions. */
  readonly alpha: number;
  update(nowMs: number): void;
  send(cmd: PlayerCommand): void;
  onTick(cb: (state: SimState, events: readonly SimEvent[]) => void): () => void;
  onNotice(cb: (n: SessionNotice) => void): () => void;
  chat(text: string, team: boolean): void;
  /** Local : pause et vitesse. En réseau : sans effet. */
  setPaused(paused: boolean): void;
  readonly paused: boolean;
  setSpeed(x: number): void;
  readonly speed: number;
  /** Réseau : ce joueur héberge la partie. S'il la quitte, elle s'arrête pour tout le monde. */
  readonly host?: boolean;
  /** Vote pour ne plus attendre un joueur déconnecté. */
  skipWait(): void;
  /** En réseau, quitte aussi le salon, sauf si la partie est finie : on y revient alors avec les autres. */
  leave(): void;
  /** Réseau, après « hostLost » : la même partie, poursuivie ici ; des IA remplacent les autres humains. */
  continueAlone?(): GameSession;
}

/* ───────────────────────── Pont natif (Electron, Android) ───────────────────────── */

export interface UpdateInfo {
  version: string;
  notes: string;
  /** Mo, 0 si inconnu. */
  size: number;
  /** Mac sans certificat Apple : le jeu ne peut pas se remplacer lui-même, on ouvre la page de téléchargement. */
  manual?: boolean;
}

/** Exposé sous window.tapertou par le preload d'Electron ou par src/app/android.ts ; absent dans un simple navigateur. */
export interface NativeBridge {
  readonly platform: 'desktop' | 'android';
  readonly version: string;
  readonly packaged: boolean;
  /** Parties en réseau local. Absent sur Android, où l'on joue ensemble en ligne. */
  lan?: {
    /** Démarre le serveur de partie. L'hôte s'y connecte ensuite comme les autres, sur 127.0.0.1. */
    host(opts: { name: string; hostName: string }): Promise<{ port: number; addresses: string[] }>;
    stop(): Promise<void>;
    /** Secret de la partie servie ici sur ce port, null sinon. connectLan s'en sert pour se présenter en hôte. */
    hostSecret?(port: number): Promise<string | null>;
    /** Écoute les parties annoncées. Renvoie la fonction d'arrêt. */
    discover(cb: (games: LanGame[]) => void): () => void;
  };
  updater: {
    /** null = déjà à jour, ou version de développement. Rejette si GitHub n'a pas répondu. */
    check(): Promise<UpdateInfo | null>;
    download(onProgress: (p: { percent: number; mbPerSec: number }) => void): Promise<void>;
    /** Installe et relance le jeu. Rejette avec une explication si l'installation n'a pas pu commencer. */
    install(): Promise<void>;
  };
  window: {
    setFullscreen(on: boolean): void;
    isFullscreen(): Promise<boolean>;
    /** Prévient quand le mode change, y compris par F11 ou Alt+Entrée. Renvoie la fonction d'arrêt. */
    onFullscreen?(cb: (on: boolean) => void): () => void;
    quit(): void;
  };
  /** Feuille de partage du téléphone. */
  share?(text: string): void;
  openExternal(url: string): void;
}

declare global {
  interface Window {
    tapertou?: NativeBridge;
  }
  const __APP_VERSION__: string;
  /** Vrai seulement dans le serveur de jeu en ligne, une fois construit : c'est lui qu'on lance. */
  const __SERVER_MAIN__: boolean;
}

/* ───────────────────────── Réglages et profil ───────────────────────── */

export interface Settings {
  lang: 'fr' | 'en';
  master: number;
  music: number;
  sfx: number;
  voices: boolean;
  /** 0 = aucun sang, 1 = encre noire, 2 = tout. */
  gore: 0 | 1 | 2;
  shake: number;
  damageNumbers: boolean;
  onomatopoeia: boolean;
  healthBars: 'always' | 'hurt' | 'never';
  edgeScroll: boolean;
  fullscreen: boolean;
  /** Effets, finesse des images et contours lissés. */
  quality: 'low' | 'medium' | 'high';
  /** La résolution de la bataille suit ce que la machine peut tenir. Sinon, elle vaut `resolution`. */
  autoResolution: boolean;
  /** Part des pixels de l'écran, en largeur et en hauteur : 1 = tous. Sans effet quand `autoResolution` est vrai. */
  resolution: number;
  /** Images par seconde et résolution, affichées pendant la bataille. */
  showFps: boolean;
  uiScale: number;
  /** Serveur de jeu en ligne, « wss://… ». Vide : celui de TaperTou. */
  server: string;
}

export interface Profile {
  name: string;
  color: number;
  title: string;
  xp: number;
  stats: {
    games: number;
    wins: number;
    kills: number;
    losses: number;
    ages: number;
    crits: number;
    ricochets: number;
    bestWave: number;
    byRace: Record<string, { games: number; wins: number }>;
  };
  unlockedTitles: string[];
  /** Missions terminées : id -> étoiles (1..3). */
  missions: Record<string, number>;
  tutorialDone: boolean;
}

/* ───────────────────────── Salon réseau (src/net/client.ts) ───────────────────────── */

export type LanCloseReason = RejectReason | 'lost' | 'unreachable';

/** Connexion à une partie en réseau, côté client. L'hôte l'utilise aussi : vers 127.0.0.1 en local, comme les autres en ligne. */
export interface LanConnection {
  readonly clientId: string;
  readonly isHost: boolean;
  /** Code de la partie en ligne à donner aux amis, null en réseau local. */
  readonly code: string | null;
  readonly lobby: LobbyState;
  onLobby(cb: (l: LobbyState) => void): () => void;
  onChat(cb: (m: { name: string; text: string }) => void): () => void;
  /** La partie démarre (ou reprend après une reconnexion). */
  onStart(cb: (s: GameSession) => void): () => void;
  /** Fin de la connexion. Pas appelé pendant une partie : c'est la session qui émet « hostLost ». */
  onClosed(cb: (reason: LanCloseReason, hostVersion?: string) => void): () => void;
  /** En ligne, au salon : la liaison est tombée (faux) et on essaie de revenir, ou la voilà rétablie (vrai). */
  onLink(cb: (up: boolean) => void): () => void;
  /** En ligne : l'hôte est parti en pleine partie, et c'est nous qui prenons la suite. */
  onLead(cb: () => void): () => void;
  act(a: LobbyAction): void;
  /** Hôte : lance la partie si rien ne l'empêche (voir lobbyBlocker). */
  start(): void;
  /** Hôte, partie finie : ramène tout le monde au salon. Chaque session émet « backToLobby ». */
  backToLobby?(): void;
  chat(text: string): void;
  leave(): void;
}

/** Entre dans une partie en ligne, ou en crée une. Rejette avec { reason, hostVersion }. */
export type ConnectOnline = (server: string, ask: OnlineAsk, me: Identity) => Promise<LanConnection>;
export type OnlineAsk = { k: 'create'; name: string; open: boolean } | { k: 'join'; code: string };

/** `connectLan(address, me)` : address = "192.168.1.20" ou "192.168.1.20:47800". Rejette avec { reason, hostVersion }. */
export type ConnectLan = (address: string, me: Identity) => Promise<LanConnection>;
