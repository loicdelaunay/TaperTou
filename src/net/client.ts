/**
 * Connexion à une partie en réseau, côté jeu. N'utilise que le WebSocket du navigateur : ce code tourne dans la page.
 * En réseau local, l'hôte passe par ici lui aussi, vers 127.0.0.1. En ligne, tout le monde passe par le serveur de jeu.
 */
import type { ConnectLan, ConnectOnline, GameSession, LanCloseReason, LanConnection } from '../app/contracts';
import { createMatch, deserialize, hashState, serialize, step, type SimState } from '../sim/index';
import { fill, LanSession, type Frame, type SessionLink } from './lan-session';
import type { Identity, LobbyAction, LobbyState } from './lobby';
import {
  CODE_LENGTH, CODE_LETTERS, LAN_PORT, PROTOCOL, RECONNECT_SECONDS, type ClientMessage, type OnlineGame, type RoomAnswer, type RoomAsk,
  type RoomRequest, type ServerMessage,
} from './protocol';
import { AWAY_SECONDS, readMessage, WORDS } from './server';

const OPEN_MS = 4000;
/** Un serveur au bout du monde, un téléphone qui se réveille : on laisse plus de temps qu'à la maison. */
const OPEN_ONLINE_MS = 8000;
const RETRY_MS = 1000;
const TIMER_MS = 100;
/** Le relais parle au moins toutes les deux secondes : au-delà de ce silence, la liaison est morte. */
const SILENCE_SECONDS = 6;

/** Refus ou échec de connexion. `reason` et `hostVersion` disent quoi afficher. */
export class LanError extends Error {
  constructor(readonly reason: LanCloseReason, readonly hostVersion?: string) {
    super(`Connexion impossible : ${reason}`);
    this.name = 'LanError';
  }
}

/** "192.168.1.20", "192.168.1.20:47800" ou "PC-DE-LEO". null si ce n'est pas une adresse. */
export function parseAddress(text: string): { host: string; port: number } | null {
  const m = /^(?:ws:\/\/)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?\/?$/i.exec(text.trim());
  if (!m) return null;
  const port = m[2] ? Number(m[2]) : LAN_PORT;
  return port > 0 && port < 65536 ? { host: m[1]!.toLowerCase(), port } : null;
}

/**
 * Rejoint un salon. `secret` désigne l'hôte ; sans lui, une adresse locale le demande au processus principal,
 * si bien que l'hôte se connecte exactement comme les autres.
 */
export const connectLan = (async (address: string, me: Identity, secret?: string): Promise<LanConnection> => {
  const at = parseAddress(address);
  if (!at) throw new LanError('unreachable');
  const url = `ws://${at.host}:${at.port}`;
  // Un hôte qui ne connaît pas notre ancien jeton l'ignore et nous reçoit comme un nouveau venu.
  const c = new Connection(url, me, secret ?? (await hostSecret(at.host, at.port)) ?? recallSeat()?.token ?? null, null);
  await c.open();
  return c;
}) satisfies ConnectLan;

/** Entre dans une partie en ligne, ou en crée une. Un code qu'on vient de quitter sans le vouloir rend sa place. */
export const connectOnline = (async (server, ask, me): Promise<LanConnection> => {
  const seat = ask.k === 'join' ? recallOnline() : null;
  const gate: RoomAsk = ask.k === 'create' ? { ...ask, version: __APP_VERSION__, words: WORDS } : { k: 'join', code: ask.code };
  const c = new Connection(server, me, seat && seat.game === (ask as { code: string }).code ? seat.token : null, gate);
  await c.open();
  return c;
}) satisfies ConnectOnline;

/** « bk trm » ou un lien d'invitation entier donnent BKTRM. null si ce n'est pas un code. */
export function parseCode(text: string): string | null {
  const code = (/[?&]partie=([a-z]+)/i.exec(text)?.[1] ?? text.replace(/[\s.-]/g, '')).toUpperCase();
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_LETTERS.includes(c)) ? code : null;
}

/** « jeu.exemple.fr/relais » devient « wss://jeu.exemple.fr/relais ». Sans chiffrement, seulement sur ce PC. null si l'adresse est inutilisable. */
export function parseServer(text: string): string | null {
  const bare = text.trim().replace(/^(wss|https):\/\//i, '');
  try {
    const local = /^ws:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(bare);
    const url = new URL(local ? bare : `wss://${bare}`);
    return bare && !bare.includes('://', local ? 5 : 0) && !url.username && !url.hash ? url.href.replace(/\/$/, '') : null;
  } catch {
    return null;
  }
}

/** Suit les affiches des parties ouvertes à tous. `cb(null)` : le serveur ne répond pas ; on réessaie tout seul. */
export function watchRooms(server: string, cb: (games: OnlineGame[] | null, why?: LanCloseReason) => void): () => void {
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const open = (): void => {
    ws = dial(server);
    const again = (why: LanCloseReason): void => {
      clearTimeout(timer);
      if (ws) hush(ws);
      if (stopped) return;
      cb(null, why);
      timer = setTimeout(open, WATCH_RETRY_MS);
    };
    if (!ws) return cb(null, 'unreachable');
    timer = setTimeout(() => again('unreachable'), OPEN_ONLINE_MS);
    ws.onerror = ws.onclose = () => again('unreachable');
    ws.onopen = () => ws!.send(JSON.stringify({ t: 'room', protocol: PROTOCOL, ask: { k: 'list' } } satisfies RoomRequest));
    ws.onmessage = (e) => {
      const m = parse(e.data);
      if (m?.t === 'reject') return again(m.reason);
      if (m?.t !== 'rooms' || !Array.isArray(m.rooms)) return;
      clearTimeout(timer);
      cb(m.rooms);
    };
  };
  open();
  return () => {
    stopped = true;
    clearTimeout(timer);
    if (ws) hush(ws);
  };
}
const WATCH_RETRY_MS = 5000;

async function hostSecret(host: string, port: number): Promise<string | null> {
  if (typeof window === 'undefined' || (host !== '127.0.0.1' && host !== 'localhost')) return null;
  return (await window.tapertou?.lan?.hostSecret?.(port)) ?? null;
}

/* ───────────────────────── Place réservée ───────────────────────── */

/**
 * Gardée pendant une partie : si le jeu plante ou se ferme, rejoindre la même partie rend sa place au joueur. On retient
 * la partie et non son adresse, qui change quand l'hôte est relié par plusieurs réseaux.
 */
interface SavedSeat { game: string; token: string; at: number }
const SEAT_KEY = 'tapertou.lan';
const SEAT_MS = 3 * 3600 * 1000;

function recallSeat(): SavedSeat | null {
  try {
    const s = JSON.parse(globalThis.localStorage?.getItem(SEAT_KEY) ?? 'null') as SavedSeat | null;
    return s && Date.now() - s.at < SEAT_MS ? s : null;
  } catch {
    return null;
  }
}

/** Cette partie commencée nous garde-t-elle une place ? */
export const seatKept = (game: string): boolean => game !== '' && recallSeat()?.game === game;

function saveSeat(seat: { game: string; token: string } | null): void {
  try {
    if (seat) globalThis.localStorage?.setItem(SEAT_KEY, JSON.stringify({ ...seat, at: Date.now() } satisfies SavedSeat));
    else globalThis.localStorage?.removeItem(SEAT_KEY);
  } catch {
    // Stockage indisponible ou plein : on perd seulement la reprise après un plantage.
  }
}

/**
 * En ligne, la place est gardée dès le salon : un téléphone ferme la page sans prévenir. Dans un navigateur, elle reste dans l'onglet :
 * deux onglets sont deux joueurs.
 */
const ONLINE_KEY = 'tapertou.online';
const onlineStore = (): Storage | undefined => (globalThis.window?.tapertou ? globalThis.localStorage : globalThis.sessionStorage);

function recallOnline(): SavedSeat | null {
  try {
    const s = JSON.parse(onlineStore()?.getItem(ONLINE_KEY) ?? 'null') as SavedSeat | null;
    return s && Date.now() - s.at < SEAT_MS ? s : null;
  } catch {
    return null;
  }
}
/** Code de la partie en ligne où une place nous attend peut-être encore. */
export const onlineSeat = (): string | null => recallOnline()?.game ?? null;

function saveOnline(seat: { game: string; token: string } | null): void {
  try {
    if (seat) onlineStore()?.setItem(ONLINE_KEY, JSON.stringify({ ...seat, at: Date.now() } satisfies SavedSeat));
    else onlineStore()?.removeItem(ONLINE_KEY);
  } catch {
    // Comme plus haut : on perd seulement la reprise après une fermeture.
  }
}

/* ───────────────────────── Connexion ───────────────────────── */

class Hub<A extends unknown[]> {
  private readonly set = new Set<(...args: A) => void>();
  add(cb: (...args: A) => void): () => void {
    this.set.add(cb);
    return () => this.set.delete(cb);
  }
  emit(...args: A): void {
    for (const cb of [...this.set]) cb(...args);
  }
}

class Connection implements LanConnection, SessionLink {
  clientId = '';
  lobby!: LobbyState;
  private ws: WebSocket | null = null;
  private game = '';
  private session: LanSession | null = null;
  private ended = false;
  private verdict: [LanCloseReason, string?] | null = null;
  private silence = 0;
  private beats = 0;
  private readonly timer = setInterval(() => this.beat(), TIMER_MS);
  private readonly lobbies = new Hub<[LobbyState]>();
  private readonly chats = new Hub<[{ name: string; text: string }]>();
  private readonly starts = new Hub<[GameSession]>();
  private readonly closings = new Hub<[LanCloseReason, string?]>();
  private readonly links = new Hub<[boolean]>();
  private readonly leads = new Hub<[]>();
  code: string | null = null;

  /** `gate` : ce qu'on demande au serveur de jeu en ligne avant de se présenter, null en réseau local. */
  constructor(private readonly url: string, private readonly me: Identity, private token: string | null, private gate: RoomAsk | null) {}

  get isHost(): boolean {
    return this.clientId === this.lobby.hostId;
  }

  get online(): boolean {
    return this.ws !== null;
  }

  /* ── Liaison ── */

  /** Ouvre la liaison et se présente. Résolue quand l'hôte nous accepte, sinon rejette avec un LanError. */
  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = dial(this.url);
      const fail = (reason: LanCloseReason, hostVersion?: string): void => {
        clearTimeout(timer);
        if (ws) hush(ws);
        // Jamais entré : rien à faire revivre.
        if (!this.clientId) clearInterval(this.timer);
        reject(new LanError(reason, hostVersion));
      };
      const timer = setTimeout(() => fail('unreachable'), this.gate ? OPEN_ONLINE_MS : OPEN_MS);
      if (!ws) return fail('unreachable');
      ws.onerror = ws.onclose = () => fail('unreachable');
      const introduce = (): void => {
        const { name, title, color } = this.me;
        const at = this.session?.active ? this.session.received : null;
        const hello = { protocol: PROTOCOL, version: __APP_VERSION__, name, title, color, token: this.token, at };
        ws.send(JSON.stringify({ t: 'hello', hello } satisfies ClientMessage));
      };
      ws.onopen = () => {
        if (this.gate) ws.send(JSON.stringify({ t: 'room', protocol: PROTOCOL, ask: this.gate } satisfies RoomRequest));
        else introduce();
      };
      ws.onmessage = (e) => {
        const m = parse(e.data);
        if (m?.t === 'room' && this.gate) {
          this.code = m.code;
          this.token = m.secret ?? this.token;
          this.gate = { k: 'join', code: m.code };
          return introduce();
        }
        if (m?.t === 'welcome' && this.ended) {
          // Le joueur a renoncé pendant qu'on revenait : on le dit, pour que personne ne l'attende.
          ws.send(JSON.stringify({ t: 'leave' } satisfies ClientMessage));
          return fail('closed');
        }
        if (m?.t === 'reject') return fail(m.reason, m.hostVersion);
        if (m?.t !== 'welcome') return fail('protocol');
        clearTimeout(timer);
        this.clientId = m.clientId;
        this.token = m.token;
        this.game = m.game;
        this.lobby = m.lobby;
        this.ws = ws;
        this.silence = 0;
        ws.onerror = null;
        ws.onclose = () => this.dropped();
        ws.onmessage = (next) => this.receive(parse(next.data) as ServerMessage | null);
        if (this.code) saveOnline({ game: this.code, token: this.token });
        resolve();
      };
    });
  }

  private beat(): void {
    this.session?.keepAlive();
    // On compte les secondes vécues, pas l'heure : un PC qui sort de veille a d'abord ses messages à lire.
    if (++this.beats % (1000 / TIMER_MS) === 0 && this.ws && ++this.silence >= SILENCE_SECONDS) this.dropped();
  }

  /** Liaison coupée sans au revoir. En partie, on essaie de revenir ; en ligne, l'hôte et le salon aussi. */
  private dropped(): void {
    this.unplug();
    if (this.ended) return;
    if (this.session && (this.code || !this.isHost)) void this.recover(this.session);
    else if (this.code) void this.recoverLobby();
    else this.end('lost');
  }

  private async recoverLobby(): Promise<void> {
    const until = performance.now() + AWAY_SECONDS * 1000;
    this.links.emit(false);
    while (!this.ended && performance.now() < until) {
      try {
        await this.open();
        this.links.emit(true);
        return this.lobbies.emit(this.lobby);
      } catch (e) {
        // Le serveur a répondu : la partie n'existe plus, ou a commencé sans nous.
        const { reason } = e as LanError;
        if (reason !== 'unreachable') return this.end(reason);
      }
      await new Promise((r) => setTimeout(r, RETRY_MS));
    }
    this.end('lost');
  }

  private async recover(s: LanSession): Promise<void> {
    const until = performance.now() + RECONNECT_SECONDS * 1000;
    const name = s.state.players[s.me]?.name ?? this.me.name;
    const tell = (): void => {
      // Une fois la partie finie, rien ne presse : on revient au salon sans déranger l'écran de fin. Et si le joueur a
      // renoncé pendant une tentative, le décompte ne doit pas recouvrir ce qu'on lui propose à la place.
      if (s.over || this.ended) return;
      const seconds = Math.max(0, Math.ceil((until - performance.now()) / 1000));
      s.notify({ k: 'pause', player: s.me, name, seconds, votes: 0, needed: 1 });
    };
    tell();
    const ticker = setInterval(tell, 1000);
    try {
      while (!this.ended && performance.now() < until) {
        try {
          return await this.open();
        } catch (e) {
          // L'hôte a répondu, mais notre place n'existe plus : inutile d'insister.
          if ((e as LanError).reason !== 'unreachable') break;
        }
        await new Promise((r) => setTimeout(r, RETRY_MS));
      }
    } finally {
      clearInterval(ticker);
    }
    this.end('lost');
  }

  private unplug(): void {
    const ws = this.ws;
    this.ws = null;
    if (ws) hush(ws);
  }

  /** Fin de la connexion, subie. Une partie en cours l'apprend par sa session, qui peut continuer seule. */
  private end(reason: LanCloseReason): void {
    if (this.ended) return;
    this.close();
    if (reason !== 'lost') this.forget();
    if (this.session?.active && !this.session.over) return this.session.notify({ k: 'hostLost', ...(this.code && { online: true }) });
    this.session?.stop();
    this.verdict = [reason];
    this.closings.emit(reason);
  }

  private forget(): void {
    if (this.code) saveOnline(null);
    else saveSeat(null);
  }

  private close(): void {
    this.ended = true;
    clearInterval(this.timer);
    this.unplug();
  }

  /* ── Messages ── */

  /** Relu comme le fera le serveur : une valeur absurde venue de l'interface se perd ici au lieu de nous faire exclure. */
  send(m: ClientMessage): void {
    const clean = readMessage(m);
    if (clean && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(clean));
  }

  private receive(m: ServerMessage | null): void {
    this.silence = 0;
    const s = this.session;
    switch (m?.t) {
      case 'lobby':
        this.lobby = m.lobby;
        // Le relais n'envoie jamais le salon pendant une partie : elle est finie.
        if (s) {
          this.session = null;
          if (!this.code) saveSeat(null);
          s.conclude();
        }
        return this.lobbies.emit(m.lobby);
      case 'start':
        return this.begin(new LanSession(m.config, m.me, this));
      case 'resync':
        // Partie finie et déjà quittée : on attend seulement le retour au salon.
        if (s && !s.active) return;
        return this.resync(m, fill(m.tick, m.upTo, m.frames));
      case 'host':
        this.lobby = { ...this.lobby, hostId: m.id };
        if (this.isHost) this.leads.emit();
        return;
      case 'frame':
        if (s && !s.frame(m)) this.dropped();
        return;
      case 'needSnapshot':
        if (s) this.send({ t: 'snapshot', forId: m.forId, tick: s.state.tick, state: serialize(s.state) });
        return;
      case 'go':
      case 'resume':
        return s?.notify({ k: m.t });
      case 'waiting':
        return s?.notify({ k: 'waiting', names: m.names });
      case 'pause':
        return s?.notify({ k: 'pause', player: m.player, name: m.name, seconds: m.seconds, votes: m.votes, needed: m.needed });
      case 'chat':
        if (s?.active) s.notify({ k: 'chat', player: m.player, name: m.name, text: m.text, team: m.team });
        else this.chats.emit({ name: m.name, text: m.text });
        return;
      case 'latency': {
        const ms = m.ms[this.clientId];
        if (ms !== undefined) s?.notify({ k: 'latency', ms });
        return;
      }
      case 'ping':
        return this.send({ t: 'pong', n: m.n });
      case 'closed':
        return this.end(m.reason);
    }
  }

  private resync(m: Extract<ServerMessage, { t: 'resync' }>, frames: Frame[]): void {
    const s = this.session;
    const same = s && s.me === m.me && s.config.seed === m.config.seed;
    if (same && m.state === null && s.received === m.tick) return s.resume(frames);
    // Sans état joint, la partie se rejoue depuis son premier tick.
    const state = m.state === null ? createMatch(m.config) : revive(m.state, m);
    if (!state) return this.end('protocol');
    if (same) return s.resync(state, frames);
    this.begin(new LanSession(m.config, m.me, this, state));
    this.session!.preload(frames);
  }

  private begin(s: LanSession): void {
    this.session?.stop();
    this.session = s;
    if (!this.code && !this.isHost) saveSeat({ game: this.game, token: this.token! });
    this.starts.emit(s);
  }

  /* ── LanConnection ── */

  onLobby(cb: (l: LobbyState) => void): () => void {
    return this.lobbies.add(cb);
  }

  onChat(cb: (m: { name: string; text: string }) => void): () => void {
    return this.chats.add(cb);
  }

  onStart(cb: (s: GameSession) => void): () => void {
    // Reprise d'une partie : l'instantané a pu arriver avant que l'interface s'abonne.
    if (this.session?.active) cb(this.session);
    return this.starts.add(cb);
  }

  onClosed(cb: (reason: LanCloseReason, hostVersion?: string) => void): () => void {
    if (this.verdict) cb(...this.verdict);
    return this.closings.add(cb);
  }

  onLink(cb: (up: boolean) => void): () => void {
    return this.links.add(cb);
  }

  onLead(cb: () => void): () => void {
    return this.leads.add(cb);
  }

  act(action: LobbyAction): void {
    this.send({ t: 'lobby', action });
  }

  start(): void {
    this.send({ t: 'start' });
  }

  backToLobby(): void {
    this.send({ t: 'backToLobby' });
  }

  chat(text: string): void {
    this.send({ t: 'chat', text, team: false });
  }

  giveUp(): void {
    this.end('lost');
  }

  leave(): void {
    if (this.ended) return;
    this.send({ t: 'leave' });
    // Au salon, la place est rendue tout de suite. En partie, elle reste à nous si l'on change d'avis.
    if (this.code && !this.session) saveOnline(null);
    this.close();
    this.session?.stop();
  }
}

/**
 * L'état de la partie vient d'un autre joueur, pas du serveur : on le fait avancer d'un tick à part avant d'y croire. Un état abîmé,
 * par accident ou par malveillance, ferait sinon planter le jeu à chaque image.
 */
function revive(json: string, m: { tick: number; config: { seed: number; players: unknown[] } }): SimState | null {
  try {
    const probe = deserialize(json);
    if (probe.tick !== m.tick || probe.config.seed !== m.config.seed || probe.players.length < m.config.players.length) return null;
    step(probe, []);
    hashState(probe);
    return deserialize(json);
  } catch {
    return null;
  }
}

/** null si l'adresse n'en est pas une, comme 999.1.1.1 : le navigateur lève alors une erreur. */
function dial(url: string): WebSocket | null {
  try {
    return new WebSocket(url);
  } catch {
    return null;
  }
}

/** Ferme sans plus rien écouter. */
function hush(ws: WebSocket): void {
  ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
  ws.close();
}

function parse(data: unknown): ServerMessage | RoomAnswer | null {
  try {
    return JSON.parse(String(data)) as ServerMessage | RoomAnswer | null;
  } catch {
    return null;
  }
}
