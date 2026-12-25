import type { CommandEnvelope, MatchConfig, PlayerCommand } from '../sim/types';
import type { LobbyAction, LobbyState } from './lobby';

/**
 * Protocole réseau (JSON sur WebSocket).
 *
 * L'hôte est un simple relais : il ne simule rien. Toutes les 50 ms il ferme le tick courant et
 * diffuse les commandes reçues (`frame`). Chaque client exécute la même simulation déterministe.
 * Toutes les 2 secondes chacun envoie l'empreinte de son état ; en cas d'écart, le client fautif
 * reçoit un instantané complet du client de l'hôte et repart de là.
 *
 * Sur Internet, le même relais tourne sur un serveur (server/main.ts). On y entre par un premier échange, `room`, qui crée une partie
 * ou en désigne une par son code. Ce serveur ne connaît pas le jeu : qui crée la partie lui donne la liste des mots permis (`Words`).
 * Ajouter une recherche ou un décor ne lui demande donc rien. Tout autre changement de ce fichier, de LobbyState ou des ordres d'un
 * joueur oblige à augmenter PROTOCOL, puis à mettre le serveur à jour.
 */
export const PROTOCOL = 2;
/** Serveur de jeu en ligne, tant que les options n'en désignent pas un autre. */
export const ONLINE_SERVER = 'wss://loicdelaunay.com/tapertou-server';
/** La version web : on y rejoint une partie en ligne en ouvrant un simple lien. */
export const WEB_GAME = 'https://loicdelaunay.com/tapertou/';
/** Ni voyelles, pour ne jamais former de mot, ni lettres qui se confondent à l'oral ou à l'écrit. */
export const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 5;
export const LAN_PORT = 47800;
export const DISCOVERY_PORT = 47801;
/** Pause accordée à un joueur déconnecté avant qu'une IA le remplace. */
export const RECONNECT_SECONDS = 60;
export const HASH_EVERY = 40;

export interface Hello {
  protocol: number;
  version: string;
  name: string;
  title: string;
  color: number;
  /** Jeton reçu lors d'une première connexion, pour reprendre sa place. L'hôte y met le secret de son serveur. */
  token: string | null;
  /** Dernier tick reçu de la partie en cours : les suivants suffiront à la reprendre. null si on ne l'a plus en mémoire. */
  at: number | null;
}

/** Tous les identifiants qu'un message peut citer, dans la version de qui crée la partie. */
export type WordList =
  | 'modes' | 'paces' | 'maps' | 'mutators' | 'races' | 'difficulties' | 'personalities' | 'roles' | 'baseRoles' | 'turrets' | 'techs' | 'pings';
export type Words = Record<WordList, readonly string[]>;

/** Première demande faite à un serveur de jeu en ligne, avant `hello`. */
export type RoomAsk =
  | { k: 'create'; version: string; name: string; /** Son affiche est montrée à tout le monde. */ open: boolean; words: Words }
  | { k: 'join'; code: string }
  /** Seulement regarder les affiches. */
  | { k: 'list' };
export interface RoomRequest {
  t: 'room';
  protocol: number;
  ask: RoomAsk;
}
/** Affiche d'une partie ouverte à tous. */
export interface OnlineGame {
  code: string;
  version: string;
  name: string;
  host: string;
  mode: string;
  players: number;
  max: number;
  inGame: boolean;
}
export type RoomAnswer =
  /** `secret` : jeton de l'hôte, donné seulement à qui vient de créer la partie. */
  | { t: 'room'; code: string; secret: string | null }
  | { t: 'rooms'; rooms: OnlineGame[] };

export type ClientMessage =
  | { t: 'hello'; hello: Hello }
  | { t: 'lobby'; action: LobbyAction }
  | { t: 'start' } // hôte
  | { t: 'loaded' }
  | { t: 'cmd'; cmd: PlayerCommand }
  /** out (hôte) : joueurs qu'il est inutile d'attendre, car éliminés ou parce que la partie est finie. */
  | { t: 'hash'; tick: number; hash: number; out?: number[] }
  | { t: 'snapshot'; forId: string; tick: number; state: string }
  | { t: 'chat'; text: string; team: boolean }
  | { t: 'skipWait' } // vote pour ne plus attendre un déconnecté
  | { t: 'backToLobby' } // hôte, après la partie
  | { t: 'pong'; n: number }
  | { t: 'leave' };

export type RejectReason =
  | 'version' | 'full' | 'started' | 'kicked' | 'closed' | 'protocol'
  // En ligne : code inconnu, serveur d'une autre époque que le jeu, serveur plein ou trop sollicité.
  | 'noRoom' | 'server' | 'busy';

export type ServerMessage =
  | { t: 'welcome'; clientId: string; token: string; /** Celui de l'annonce (LanBeacon.id). */ game: string; lobby: LobbyState }
  | { t: 'reject'; reason: RejectReason; hostVersion: string }
  | { t: 'lobby'; lobby: LobbyState }
  | { t: 'start'; config: MatchConfig; me: number }
  | { t: 'go' } // tout le monde a chargé, le tick 1 arrive
  | { t: 'waiting'; names: string[] } // chargement en cours chez ces joueurs
  | { t: 'frame'; tick: number; cmds: CommandEnvelope[] }
  | { t: 'pause'; player: number; name: string; seconds: number; votes: number; needed: number }
  | { t: 'resume' }
  | { t: 'needSnapshot'; forId: string }
  /**
   * La partie, à partir de `tick` et jusqu'à `upTo` : seuls les ticks où il s'est passé quelque chose sont dans `frames`.
   * Sans `state`, le client repart du sien, ou du début si `tick` vaut 0.
   */
  | { t: 'resync'; tick: number; state: string | null; upTo: number; frames: { tick: number; cmds: CommandEnvelope[] }[]; me: number; config: MatchConfig }
  /** L'hôte est parti en pleine partie : ce participant prend la suite. */
  | { t: 'host'; id: string }
  | { t: 'chat'; player: number; name: string; text: string; team: boolean }
  | { t: 'latency'; ms: Record<string, number> }
  | { t: 'ping'; n: number }
  | { t: 'closed'; reason: RejectReason };

/** Annonce UDP d'une partie sur le réseau local. */
export interface LanBeacon {
  app: 'tapertou';
  protocol: number;
  version: string;
  id: string;
  name: string;
  host: string;
  port: number;
  mode: string;
  players: number;
  max: number;
  inGame: boolean;
}
export interface LanGame extends LanBeacon {
  address: string;
  /** Dernière annonce reçue, en ms écoulées depuis le lancement du jeu. */
  seen: number;
}
