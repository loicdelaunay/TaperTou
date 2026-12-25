import { effect, signal } from '@preact/signals';
import type { LanCloseReason, LanConnection, OnlineAsk } from '../../app/contracts';
import { favouriteRace } from '../../app/profile';
import { lobby, profile, route, session, settings } from '../../app/store';
import { connectLan, connectOnline, LAN_PORT, LanError, ONLINE_SERVER, parseCode, parseServer, WEB_GAME } from '../../net/index';
import { actions } from './actions';
import { identity } from './local';
import { missionOptions } from './missions';

/** Partie en réseau, en ligne ou local, vue des menus : connexion, discussion, et ce qui a mal tourné. Survit aux changements d'écran. */

export interface Room {
  conn: LanConnection;
  /** Adresses de ce PC à dicter aux amis, la plus utile d'abord. Vide chez les invités. */
  addresses: string[];
}
export const room = signal<Room | null>(null);

export interface ChatLine {
  id: number;
  name: string;
  text: string;
}
export const chat = signal<ChatLine[]>([]);
const CHAT_KEPT = 60;

export interface Trouble {
  why: LanCloseReason | 'host';
  hostVersion?: string;
  address?: string;
  /** Le problème vient du jeu en ligne, pas du réseau local. */
  online?: boolean;
  /** Explication déjà rédigée par le processus principal (impossible d'ouvrir un port). */
  text?: string;
}
export const trouble = signal<Trouble | null>(null);
/** Adresse ou code qu'on est en train d'appeler, ou 'host' pendant l'ouverture de sa propre partie. */
export const dialing = signal<string | null>(null);
/** Après une partie : l'hôte a-t-il rouvert le salon ? */
export const reopened = signal(false);
/** Devenu hôte en pleine partie : c'est maintenant à nous de rouvrir le salon. */
export const leading = signal(false);
/** En ligne, au salon : la liaison est coupée, et on essaie de revenir. */
export const adrift = signal(false);

/** Où l'on joue ensemble. Un navigateur ne connaît qu'Internet. */
export const place = signal<'online' | 'home'>('online');
const installed = (): boolean => globalThis.window?.tapertou !== undefined;
/** Le réseau local n'existe que dans le jeu installé sur un ordinateur. */
export const homeNetwork = (): boolean => globalThis.window?.tapertou?.lan !== undefined;
const online = (): boolean => !homeNetwork() || place.peek() === 'online';

/** Serveur de jeu en ligne : celui des options, ou celui de TaperTou. */
export const gameServer = (): string => parseServer(settings.value.server) ?? ONLINE_SERVER;
/** Lien qui ouvre la partie dans un navigateur, sans rien installer. null avec un autre serveur : la version web ne le connaît pas. */
export const inviteLink = (code: string): string | null => (gameServer() === ONLINE_SERVER ? `${WEB_GAME}?partie=${code}` : null);

/* Dans un navigateur, l'adresse de la page dit dans quelle partie on est : la recharger y ramène, la partager invite. */
function tagPage(code: string | null): void {
  if (installed() || typeof history === 'undefined') return;
  const url = new URL(location.href);
  if (url.searchParams.get('partie') === code) return;
  if (code) url.searchParams.set('partie', code);
  else url.searchParams.delete('partie');
  history.replaceState(null, '', url);
}
/** Partie où mène l'adresse de la page, tant qu'on n'y est pas entré. */
export const invitation = signal<string | null>(typeof location === 'undefined' || installed() ? null : parseCode(location.search));

let line = 0;

// Un titre mis à l'écran de fin suit le joueur : dès que l'hôte rouvre le salon, tout le monde le voit.
effect(() => {
  const conn = room.value?.conn;
  const mine = conn && lobby.value?.slots.find((s) => s.clientId === conn.clientId);
  const { title } = profile.value;
  if (mine && mine.title !== title) conn.act({ k: 'title', title });
});

/** Affiche le salon d'une connexion ouverte et suit ce qui s'y passe. */
export function enter(conn: LanConnection, addresses: string[] = []): void {
  room.value = { conn, addresses };
  chat.value = [];
  trouble.value = null;
  leading.value = adrift.value = false;
  tagPage(conn.code);
  lobby.value = conn.lobby;
  // On arrive avec son peuple habituel, comme dans un salon local. Sans effet si l'on revient dans une partie en cours.
  conn.act({ k: 'race', race: favouriteRace(profile.value) });
  conn.onLobby((l) => {
    lobby.value = l;
    reopened.value = true;
  });
  conn.onChat((m) => {
    chat.value = [...chat.value.slice(1 - CHAT_KEPT), { id: ++line, ...m }];
  });
  conn.onLink((up) => (adrift.value = !up));
  conn.onLead(() => (leading.value = true));
  conn.onClosed((why, hostVersion) => {
    if (room.value?.conn !== conn) return;
    room.value = null;
    adrift.value = false;
    tagPage(null);
    trouble.value = { why, ...(conn.code && { online: true }), ...(hostVersion ? { hostVersion } : {}) };
    // Sur l'écran de fin, on laisse lire les statistiques : seul le bouton « Retour au salon » disparaît.
    if (route.value.k !== 'lobby') return;
    lobby.value = null;
    route.value = { k: 'browse' };
  });
  route.value = { k: 'lobby' };
  conn.onStart((s) => {
    reopened.value = leading.value = false;
    s.onNotice((n) => {
      if (room.value?.conn !== conn) return;
      // Hôte disparu en pleine partie, ou serveur injoignable : il n'y aura plus de salon où revenir.
      if (n.k === 'hostLost') {
        room.value = null;
        tagPage(null);
      }
      // Partie finie sans nous, pendant une coupure : sa fin n'arrivera jamais, et les autres sont déjà au salon.
      if (n.k === 'backToLobby' && s.state.winner === null) {
        session.value = null;
        route.value = { k: 'lobby' };
      }
    });
    actions.joinMatch(s);
  });
}

/** Ouvre une partie là où l'on joue. `open` : en ligne, la montrer à tout le monde. */
export async function hostGame(name: string, open = false): Promise<void> {
  if (online()) return goOnline({ k: 'create', name, open });
  const lan = window.tapertou?.lan;
  if (!lan || dialing.value) return;
  dialing.value = 'host';
  trouble.value = null;
  try {
    const me = identity();
    const { port, addresses } = await lan.host({ name, hostName: me.name });
    enter(await connectLan(`127.0.0.1:${port}`, me), addresses.map((a) => withPort(a, port)));
  } catch (e) {
    trouble.value = e instanceof LanError ? { why: 'host' } : { why: 'host', text: (e as Error).message };
    void lan.stop().catch(() => {});
  } finally {
    dialing.value = null;
  }
}

export const joinOnline = (code: string): Promise<void> => goOnline({ k: 'join', code });

async function goOnline(ask: OnlineAsk): Promise<void> {
  if (dialing.value) return;
  const code = ask.k === 'join' ? ask.code : null;
  dialing.value = code ?? 'host';
  trouble.value = null;
  try {
    enter(await connectOnline(gameServer(), ask, identity()));
  } catch (e) {
    const { reason, hostVersion } = e as LanError;
    tagPage(null);
    trouble.value = { why: reason ?? 'unreachable', online: true, ...(code ? { address: code } : {}), ...(hostVersion ? { hostVersion } : {}) };
  } finally {
    dialing.value = null;
  }
}

/** Ouvre une partie en réseau déjà réglée sur une mission : les amis n'ont plus qu'à entrer. */
export async function hostMission(id: string, title: string): Promise<void> {
  await hostGame(title);
  const r = room.value;
  if (r) r.conn.act({ k: 'options', options: missionOptions(id) });
  // En cas d'échec, l'explication s'affiche sur la palissade.
  else route.value = { k: 'browse' };
}

/** Le port habituel est sous-entendu : une adresse dictée au téléphone doit rester courte. */
const withPort = (address: string, port: number): string => (port === LAN_PORT ? address : `${address}:${port}`);

export async function joinGame(address: string): Promise<void> {
  if (dialing.value) return;
  dialing.value = address;
  trouble.value = null;
  try {
    enter(await connectLan(address, identity()));
  } catch (e) {
    const { reason, hostVersion } = e as LanError;
    trouble.value = { why: reason ?? 'unreachable', address, ...(hostVersion ? { hostVersion } : {}) };
  } finally {
    dialing.value = null;
  }
}

// Fenêtre fermée en pleine partie : on dit au revoir, sinon les autres attendraient une minute quelqu'un qui est parti exprès.
// Un plantage ne passe pas par ici : lui, on l'attend. Pas « pagehide » : le message ne partirait pas toujours à temps.
// Dans un navigateur, la page est peut-être seulement rechargée : on attend aussi, et l'adresse y ramènera.
globalThis.addEventListener?.('beforeunload', () => {
  const conn = room.value?.conn;
  if (conn && (installed() || conn.code === null)) conn.leave();
});

/** Quitte la partie, s'il y en a une. Chez l'hôte, elle ferme pour tout le monde. */
export function leaveRoom(): void {
  const r = room.value;
  if (!r) return;
  room.value = null;
  lobby.value = null;
  adrift.value = false;
  tagPage(null);
  const host = r.conn.isHost && r.conn.code === null;
  r.conn.leave();
  if (host) void window.tapertou?.lan?.stop().catch(() => {});
}
