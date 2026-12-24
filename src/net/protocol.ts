import type { CommandEnvelope, MatchConfig, PlayerCommand } from '../sim/types';
import type { LobbyAction, LobbyState } from './lobby';

/**
 * Protocole réseau (JSON sur WebSocket).
 *
 * L'hôte est un simple relais : il ne simule rien. Toutes les 50 ms il ferme le tick courant et
 * diffuse les commandes reçues (`frame`). Chaque client exécute la même simulation déterministe.
 * Toutes les 2 secondes chacun envoie l'empreinte de son état ; en cas d'écart, le client fautif
 * reçoit un instantané complet du client de l'hôte et repart de là.
 */
export const PROTOCOL = 1;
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
}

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

export type RejectReason = 'version' | 'full' | 'started' | 'kicked' | 'closed' | 'protocol';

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
  | { t: 'resync'; tick: number; state: string; frames: { tick: number; cmds: CommandEnvelope[] }[]; me: number; config: MatchConfig }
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
