import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameSession, LanCloseReason, LanConnection, SessionNotice } from '../../src/app/contracts';
import { lobby, patchProfile, route } from '../../src/app/store';
import { createLobby, joinLobby, reduceLobby, type LobbyAction, type LobbyState } from '../../src/net/lobby';
import { actions } from '../../src/ui/menus/actions';
import { chat, enter, joinGame, leaveRoom, reopened, room, trouble } from '../../src/ui/menus/lan';
import { salon } from '../../src/ui/menus/salon';

/** Connexion jouée à la main : on déclenche soi-même ce que l'hôte enverrait. */
function fake() {
  const l = joinLobby(createLobby('hote', { name: 'Loïc', title: 'rookie', color: 0 }), 'moi', { name: 'Léa', title: 'rookie', color: 4 })!;
  const on: { lobby?: (l: LobbyState) => void; chat?: (m: { name: string; text: string }) => void; start?: (s: GameSession) => void; closed?: (r: LanCloseReason, v?: string) => void } = {};
  const sent: LobbyAction[] = [];
  const leave = vi.fn();
  const conn: LanConnection = {
    clientId: 'moi', isHost: false, code: null, lobby: l, onLink: () => () => {}, onLead: () => () => {},
    onLobby: (cb) => ((on.lobby = cb), () => {}), onChat: (cb) => ((on.chat = cb), () => {}), onStart: (cb) => ((on.start = cb), () => {}), onClosed: (cb) => ((on.closed = cb), () => {}),
    act: (a) => void sent.push(a), start: () => {}, chat: () => {}, leave,
  };
  return { conn, on, sent, leave };
}
function match(): { session: GameSession; notify: (n: SessionNotice) => void } {
  let cb: (n: SessionNotice) => void = () => {};
  return { session: { onNotice: (f: typeof cb) => ((cb = f), () => {}) } as unknown as GameSession, notify: (n) => cb(n) };
}

describe('réseau local vu des menus', () => {
  let f: ReturnType<typeof fake>;
  beforeEach(() => {
    room.value = null;
    trouble.value = { why: 'full' };
    f = fake();
    enter(f.conn);
  });

  it('ouvre le salon, oublie l’ancien problème et annonce son peuple habituel', () => {
    expect(route.value.k).toBe('lobby');
    expect(trouble.value).toBeNull();
    expect(salon()).toMatchObject({ me: 'moi', host: false });
    expect(f.sent).toEqual([{ k: 'race', race: 'humans' }]);
  });
  it('garde les derniers messages seulement', () => {
    for (let i = 0; i < 90; i++) f.on.chat!({ name: 'Loïc', text: `n° ${i}` });
    expect(chat.value).toHaveLength(60);
    expect(chat.value.at(-1)!.text).toBe('n° 89');
    expect(new Set(chat.value.map((m) => m.id)).size).toBe(60);
  });
  it('explique une fermeture et ramène à la liste', () => {
    f.on.closed!('kicked');
    expect(route.value.k).toBe('browse');
    expect(trouble.value).toEqual({ why: 'kicked' });
    expect(lobby.value).toBeNull();
    expect(room.value).toBeNull();
  });
  it('laisse lire l’écran de fin si l’hôte part à ce moment-là', () => {
    route.value = { k: 'end' };
    f.on.closed!('closed');
    expect(route.value.k).toBe('end');
    expect(room.value).toBeNull();
    // Le salon connu dit encore que c'était une partie en réseau.
    expect(lobby.value!.hostId).toBe('hote');
  });
  it('passe la partie à l’application et sait quand l’hôte rouvre le salon', () => {
    const join = vi.fn();
    actions.joinMatch = join;
    const { session } = match();
    f.on.start!(session);
    expect(join).toHaveBeenCalledWith(session);
    expect(reopened.value).toBe(false);
    f.on.lobby!(f.conn.lobby);
    expect(reopened.value).toBe(true);
  });
  it('montre à tous le titre mis à l’écran de fin, une fois le salon rouvert', () => {
    f.on.start!(match().session);
    f.sent.length = 0;
    patchProfile({ title: 'goodSport' });
    // L'hôte n'a pas encore rouvert : le relais ignore cette demande, mais le salon suivant montre toujours l'ancien titre.
    f.sent.length = 0;
    f.on.lobby!(structuredClone(f.conn.lobby));
    expect(f.sent).toEqual([{ k: 'title', title: 'goodSport' }]);
    // Le relais a compris : plus rien à dire.
    f.on.lobby!(reduceLobby(f.conn.lobby, 'moi', f.sent[0]!));
    expect(f.sent).toHaveLength(1);
    patchProfile({ title: 'rookie' });
  });
  it('oublie le salon quand l’hôte disparaît en pleine partie', () => {
    const { session, notify } = match();
    f.on.start!(session);
    notify({ k: 'resume' });
    expect(room.value).not.toBeNull();
    notify({ k: 'hostLost' });
    expect(room.value).toBeNull();
  });
  it('ne quitte qu’une fois', () => {
    leaveRoom();
    leaveRoom();
    expect(f.leave).toHaveBeenCalledTimes(1);
    f.on.closed!('lost');
    expect(trouble.value).toBeNull();
  });
  it('dit au revoir quand le joueur ferme la fenêtre : personne ne l’attendra', async () => {
    const heard = new Map<string, () => void>();
    vi.stubGlobal('addEventListener', (event: string, cb: () => void) => heard.set(event, cb));
    vi.resetModules();
    const fresh = await import('../../src/ui/menus/lan');
    vi.unstubAllGlobals();
    const { conn, leave } = fake();
    fresh.enter(conn);
    heard.get('beforeunload')!();
    expect(leave).toHaveBeenCalledTimes(1);
  });
  it('ignore les adieux d’une ancienne connexion', () => {
    const next = fake();
    enter(next.conn);
    f.on.closed!('lost');
    expect(room.value!.conn).toBe(next.conn);
    expect(route.value.k).toBe('lobby');
  });
  it('dit clairement qu’une adresse n’en est pas une', async () => {
    await joinGame('bonjour !');
    expect(trouble.value).toEqual({ why: 'unreachable', address: 'bonjour !' });
  });
});
