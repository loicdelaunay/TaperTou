import { lobby } from '../../app/store';
import { lobbyBlocker, type LobbyAction, type LobbySlot, type LobbyState, type RaceChoice } from '../../net/lobby';
import { getMission } from '../../sim/index';
import { room, type Room } from './lan';
import { ME, actLocal, inPlay, isRight, startLocal } from './local';

/** Un salon vu par l'écran, qu'il soit joué sur ce PC ou servi par l'hôte. L'affichage n'a pas à savoir lequel. */
export interface Salon {
  l: LobbyState;
  /** Identifiant du joueur dans ce salon. */
  me: string;
  host: boolean;
  room: Room | null;
  act: (a: LobbyAction) => void;
  start: () => void;
}

/** Réactif : à appeler pendant le rendu. */
export function salon(): Salon | null {
  const l = lobby.value;
  const r = room.value;
  if (!l) return null;
  if (l.hostId === ME) return { l, me: ME, host: true, room: null, act: actLocal, start: () => startLocal() };
  return r && { l, me: r.conn.clientId, host: r.conn.isHost, room: r, act: (a) => r.conn.act(a), start: () => r.conn.start() };
}

export const busy = (s: LobbySlot): boolean => s.kind === 'human' || s.kind === 'ai';

/**
 * Peuple joué à cette place. En campagne, l'histoire est celle d'un peuple : la simulation le donne au premier allié,
 * quoi qu'il ait choisi.
 */
export function raceOf(l: LobbyState, slot: LobbySlot): RaceChoice {
  const lead = l.mode === 'campaign' && l.missionId ? l.slots.find((s) => busy(s) && inPlay(l, s.id)) : undefined;
  return lead?.id === slot.id ? getMission(l.missionId!).race : slot.race;
}

/** Places d'un camp, de gauche à droite sur la scène : la base de devant est toujours la plus proche du centre. */
export function row(l: LobbyState, right: boolean): LobbySlot[] {
  const list = l.slots.filter((s) => isRight(s.id) === right && inPlay(l, s.id));
  return right ? list : list.reverse();
}

/** Ce joueur peut-il amener `from` à la place `to` ? L'hôte échange qui il veut, les autres ne déplacent qu'eux-mêmes. */
export function canMove({ l, me, host }: Salon, from: number, to: number): boolean {
  const a = l.slots[from];
  const b = l.slots[to];
  if (!a || !b || from === to || !inPlay(l, to) || !busy(a)) return false;
  return host || (a.clientId === me && (b.kind === 'open' || b.kind === 'ai'));
}
export function move(s: Salon, from: number, to: number): void {
  if (canMove(s, from, to)) s.act(s.host ? { k: 'swap', a: from, b: to } : { k: 'move', slot: to });
}

/** Place voisine vers l'avant (-1) ou l'arrière (+1), ou la même en face. */
export const beside = (from: number, by: -1 | 1): number => (Math.floor((from + by) / 3) === Math.floor(from / 3) ? from + by : -1);
export const across = (from: number): number => (from + 3) % 6;

/** Ce qui empêche de lancer la partie, avec les noms à attendre. */
export function blocker(l: LobbyState): { why: NonNullable<ReturnType<typeof lobbyBlocker>>; names: string[] } | null {
  const why = lobbyBlocker(l);
  return why && { why, names: l.slots.filter((s) => s.kind === 'human' && !s.ready && inPlay(l, s.id)).map((s) => s.name) };
}
