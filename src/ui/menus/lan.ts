import { signal } from '@preact/signals';
import type { LanCloseReason, LanConnection } from '../../app/contracts';
import { favouriteRace } from '../../app/profile';
import { lobby, profile, route } from '../../app/store';
import { connectLan, LAN_PORT, LanError } from '../../net/index';
import { actions } from './actions';
import { identity } from './local';
import { missionOptions } from './missions';

/** Partie en réseau local vue des menus : connexion, discussion, et ce qui a mal tourné. Survit aux changements d'écran. */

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
  /** Explication déjà rédigée par le processus principal (impossible d'ouvrir un port). */
  text?: string;
}
export const trouble = signal<Trouble | null>(null);
/** Adresse qu'on est en train d'appeler, ou 'host' pendant l'ouverture de sa propre partie. */
export const dialing = signal<string | null>(null);
/** Après une partie : l'hôte a-t-il rouvert le salon ? */
export const reopened = signal(false);

let line = 0;

/** Affiche le salon d'une connexion ouverte et suit ce qui s'y passe. */
export function enter(conn: LanConnection, addresses: string[] = []): void {
  room.value = { conn, addresses };
  chat.value = [];
  trouble.value = null;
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
  conn.onClosed((why, hostVersion) => {
    if (room.value?.conn !== conn) return;
    room.value = null;
    trouble.value = { why, ...(hostVersion ? { hostVersion } : {}) };
    // Sur l'écran de fin, on laisse lire les statistiques : seul le bouton « Retour au salon » disparaît.
    if (route.value.k !== 'lobby') return;
    lobby.value = null;
    route.value = { k: 'browse' };
  });
  route.value = { k: 'lobby' };
  conn.onStart((s) => {
    reopened.value = false;
    // Hôte disparu en pleine partie : il n'y aura plus de salon où revenir.
    s.onNotice((n) => {
      if (n.k === 'hostLost' && room.value?.conn === conn) room.value = null;
    });
    actions.joinMatch(s);
  });
}

export async function hostGame(name: string): Promise<void> {
  const bridge = window.tapertou;
  if (!bridge || dialing.value) return;
  dialing.value = 'host';
  trouble.value = null;
  try {
    const me = identity();
    const { port, addresses } = await bridge.lan.host({ name, hostName: me.name });
    enter(await connectLan(`127.0.0.1:${port}`, me), addresses.map((a) => withPort(a, port)));
  } catch (e) {
    trouble.value = e instanceof LanError ? { why: 'host' } : { why: 'host', text: (e as Error).message };
    void bridge.lan.stop().catch(() => {});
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

/** Quitte la partie, s'il y en a une. Chez l'hôte, elle ferme pour tout le monde. */
export function leaveRoom(): void {
  const r = room.value;
  if (!r) return;
  room.value = null;
  lobby.value = null;
  const host = r.conn.isHost;
  r.conn.leave();
  if (host) void window.tapertou?.lan.stop().catch(() => {});
}
