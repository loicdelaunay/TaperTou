/**
 * Serveur relais d'une partie en réseau. Logique pure : ni socket, ni horloge, ni Electron.
 * L'appelant fournit une `Link` par connexion et transmet ce qu'elle reçoit (voir electron/lan.ts et src/net/rooms.ts).
 *
 *   salon ── start ──▶ chargement ── tout le monde a fini ──▶ partie ── backToLobby ──▶ salon
 *
 * Il ne simule rien : il ferme un tick toutes les 50 ms et diffuse les commandes reçues entre-temps.
 * Il ne croit jamais un client : chaque message est relu champ par champ, et l'auteur d'une commande
 * est toujours celui de la connexion.
 *
 * Deux usages. En réseau local, il tourne chez l'hôte : si l'hôte s'en va, tout s'arrête. Sur Internet (`roaming`), il tourne sur un
 * serveur et n'importe quelle liaison peut tomber : chacun garde sa place un moment, l'hôte compris, et un autre joueur prend la suite
 * d'un hôte parti.
 */
import {
  DIFFICULTIES, MAPS, MAX_SOCKETS, MUTATORS, PACE, PERSONALITIES, PLAYER_COLORS, QUEUE_MAX, RACE_IDS, SHOP_ROLES, TECH_BY_ID, TICK_RATE,
  TURRET_TYPES,
  type AgeId, type BaseRole, type CommandEnvelope, type Controller, type Difficulty, type GameMode, type MatchConfig, type Pace,
  type Personality, type PingKind, type PlayerCommand,
} from '../sim/index';
import {
  createLobby, joinLobby, leaveLobby, lobbyBlocker, lobbyToConfig, reduceLobby, type LobbyAction, type LobbyState, type PersonalityChoice,
  type Pools, type RaceChoice,
} from './lobby';
import {
  HASH_EVERY, PROTOCOL, RECONNECT_SECONDS, type ClientMessage, type Hello, type RejectReason, type ServerMessage, type WordList, type Words,
} from './protocol';

const TICK_MS = 1000 / TICK_RATE;
/** Un minuteur sonne parfois un peu trop tôt : à une milliseconde près, le tick est dû. */
const EARLY_MS = 1;
/** Retard rattrapé d'un coup. Au-delà (PC mis en veille), la partie reprend simplement plus tard. */
const MAX_LATE_TICKS = 10;
/** Au bout de ce délai, la partie commence sans les retardataires : ils rattraperont en route. */
const LOAD_SECONDS = 60;
const HELLO_SECONDS = 5;
/** Sans nouvelles d'un joueur pendant ce temps, sa connexion est considérée comme coupée. */
const SILENCE_SECONDS = 8;
/** Pendant un chargement, le jeu peut rester figé quelques secondes sans que ce soit une panne. */
const LOADING_SILENCE_SECONDS = 25;
const PING_SECONDS = 2;
const SNAPSHOT_RETRY_SECONDS = 3;
/** Sur Internet : au salon, place gardée à qui s'absente. Le temps d'aller envoyer le code à ses amis depuis un téléphone. */
export const AWAY_SECONDS = 180;
/** Sur Internet : une partie où il n'y a plus personne ferme au bout de ce temps, et un salon où rien ne se passe aussi. */
const EMPTY_SECONDS = 180;
const STILL_SECONDS = 3600;
/** Aucune partie ne dure trois heures : celle-là a été oubliée. */
const MAX_TICKS = 3 * 3600 * TICK_RATE;

const MAX_PEERS = 24;
export const MAX_MESSAGE = 8 * 1024;
export const MAX_SNAPSHOT = 32 * 1024 * 1024;
/** Messages par seconde et réserve. La réserve absorbe la rafale qui suit un trou du réseau. */
const RATE = 60;
const BURST = 300;
/** Messages en trop, ignorés, avant de conclure à une attaque. */
const FLOOD = 1000;
/** Sur Internet : ordres par seconde et réserve. Une rafale de clics passe, pas un robinet ouvert. */
const ORDER_RATE = 4;
const ORDER_BURST = 80;
/**
 * Place que peuvent prendre les ordres gardés d'une partie, en octets, avec ce que coûte chaque entrée. Une partie normale tient dedans
 * tout entière ; au-delà, les plus anciens s'oublient, et un revenant qui a tout perdu aura besoin de l'état d'un autre joueur.
 */
const HISTORY_MAX = 1_500_000;
const HISTORY_ENTRY = 120;
/** Sur Internet : états redemandés à un même joueur dont le jeu diverge sans cesse, et secondes pour en regagner un. Ensuite, il sort. */
const HEALS = 6;
const HEAL_SECONDS = 20;
const CHAT_BURST = 5;
const CHAT_MAX = 200;
export const NAME_MAX = 20;
const TITLE_MAX = 40;
export const LOBBY_NAME_MAX = 40;

const STAND_IN: Controller = { kind: 'ai', difficulty: 'normal', personality: 'balanced' };

/* ───────────────────────── Ce que fournit l'appelant ───────────────────────── */

/** Une connexion vue du serveur. */
export interface Link {
  send(data: string): void;
  /** Ferme après avoir envoyé ce qui est en attente. */
  close(): void;
}

export interface Clock {
  /** Millisecondes, toujours croissantes. */
  now(): number;
  /** Renvoie la fonction d'annulation. */
  after(ms: number, fn: () => void): () => void;
}

export const systemClock: Clock = {
  now: () => performance.now(),
  after: (ms, fn) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

export interface RelayOptions {
  /** Version du jeu : deux versions différentes ne simulent pas la même chose. */
  version: string;
  /** Connu du seul jeu qui héberge : la connexion qui le présente comme jeton est l'hôte. */
  secret: string;
  /** Nom de la partie. */
  name: string;
  /** Identifiant de la partie dans ses annonces : un joueur qui a planté y reconnaît la sienne. */
  game?: string;
  /** Partie sur Internet : voir en tête de ce fichier. */
  roaming?: boolean;
  /** Mots permis dans cette partie. Par défaut, ceux du jeu dont ce relais fait partie. */
  words?: Words;
  clock?: Clock;
  /** Identifiants et jetons, impossibles à deviner. */
  newId?: () => string;
  newSeed?: () => number;
  /** L'hôte est parti ou `stop` a été appelé : le serveur ne sert plus. */
  onEnd?: () => void;
}

/** Ce que l'annonce sur le réseau dit de la partie. */
export interface RelayInfo {
  name: string;
  host: string;
  mode: GameMode;
  players: number;
  max: number;
  inGame: boolean;
}

/* ───────────────────────── Participants ───────────────────────── */

/** Une connexion ouverte. */
interface Peer {
  link: Link;
  open: boolean;
  seat: Seat | null;
  /** Réserve de messages, et date de son dernier calcul. */
  tokens: number;
  stamp: number;
  /** Secondes écoulées sans rien recevoir. */
  silent: number;
}

/** Un participant. Survit à la coupure de sa connexion, le temps d'une partie. */
interface Seat {
  readonly id: string;
  readonly token: string;
  readonly name: string;
  peer: Peer | null;
  /** Index dans la partie, -1 pour un spectateur. */
  player: number;
  /** A fini de charger, ou de rattraper son retard après un instantané. */
  loaded: boolean;
  /** Reçoit les ticks. Faux tant qu'il attend un instantané. */
  live: boolean;
  /** Son état n'est plus celui des autres : lui envoyer la suite ne suffirait pas. */
  sick: boolean;
  /** À qui l'instantané qu'il attend a été demandé, et quand. */
  askedOf: Seat | null;
  askedAt: number;
  /** Fin de l'attente d'un joueur coupé, 0 = on ne l'attend pas. */
  until: number;
  /** Une IA joue à sa place. */
  replaced: boolean;
  /** Était prêt au salon avant de s'absenter. */
  keen: boolean;
  /** Vote pour ne plus attendre. */
  skip: boolean;
  lastHash: number;
  /** Empreintes reçues avant celle de l'hôte. */
  hashes: Map<number, number>;
  rtt: number;
  chatTokens: number;
  chatStamp: number;
  orderTokens: number;
  orderStamp: number;
  healTokens: number;
  healStamp: number;
}

/* ───────────────────────── Serveur ───────────────────────── */

export class RelayServer {
  private readonly clock: Clock;
  private readonly newId: () => string;
  private readonly newSeed: () => number;
  private readonly roaming: boolean;
  private readonly words: Vocabulary;
  private readonly pools: Pools | undefined;

  private phase: 'lobby' | 'loading' | 'running' = 'lobby';
  private lobby: LobbyState | null = null;
  private host: Seat | null = null;
  private readonly peers = new Set<Peer>();
  private readonly seats = new Map<string, Seat>();
  private stopped = false;

  private config: MatchConfig | null = null;
  private tick = 0;
  private pending: CommandEnvelope[] = [];
  /** Commandes des ticks non vides, déjà écrites en JSON : elles complètent un instantané un peu ancien. */
  private readonly history = new Map<number, string>();
  private historySize = 0;
  /** Les ordres de ce tick et des précédents sont peut-être oubliés. */
  private forgottenTo = 0;
  /** Empreintes de l'hôte, par tick. */
  private readonly truth = new Map<number, number>();
  /** Joueurs qu'il est inutile d'attendre : base détruite ou partie finie. */
  private out: ReadonlySet<number> = new Set();
  private loadUntil = 0;
  private paused = false;

  private origin = 0;
  private beats = 0;
  private round = 0;
  private pingAt = 0;
  private cancelBeat: () => void = () => {};
  private cancelCountdown: () => void = () => {};
  private cancelCare: () => void;
  /** Secondes écoulées sans personne, et sans que rien se passe au salon. */
  private empty = 0;
  private still = 0;

  constructor(private readonly options: RelayOptions) {
    this.clock = options.clock ?? systemClock;
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.roaming = options.roaming ?? false;
    this.words = options.words ? vocabulary(options.words) : LOCAL;
    this.pools = options.words as Pools | undefined;
    this.newSeed = options.newSeed ?? (() => crypto.getRandomValues(new Uint32Array(1))[0]!);
    this.cancelCare = this.clock.after(1000, () => this.care());
  }

  /** Nouvelle connexion. L'appelant transmet ensuite chaque message, puis la fermeture. */
  connect(link: Link): { receive(data: unknown): void; closed(): void } {
    const peer: Peer = { link, open: true, seat: null, tokens: BURST, stamp: this.clock.now(), silent: 0 };
    if (this.stopped || this.peers.size >= MAX_PEERS) this.reject(peer, this.stopped ? 'closed' : 'full');
    else this.peers.add(peer);
    return { receive: (data) => this.receive(peer, data), closed: () => this.lost(peer) };
  }

  /** Résumé pour l'annonce réseau, null tant que l'hôte n'est pas entré dans son salon. */
  info(): RelayInfo | null {
    const l = this.lobby;
    if (!l || !this.host) return null;
    const open = l.slots.filter((s) => inPlay(l, s.id) && s.kind !== 'closed');
    return {
      name: l.name, host: this.host.name, mode: l.mode, players: open.filter((s) => s.kind === 'human').length, max: open.length,
      inGame: this.phase !== 'lobby',
    };
  }

  /** Participants reliés. */
  get crowd(): number {
    return this.peers.size;
  }

  /** Prévient tout le monde et ferme. */
  stop(reason: RejectReason = 'closed'): void {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelBeat();
    this.cancelCountdown();
    this.cancelCare();
    for (const peer of [...this.peers]) this.shut(peer, { t: 'closed', reason });
    this.seats.clear();
    this.options.onEnd?.();
  }

  /* ── Connexions ── */

  private send(seat: Seat, m: ServerMessage): void {
    if (seat.peer?.open) seat.peer.link.send(JSON.stringify(m));
  }

  private broadcast(m: ServerMessage, to: (s: Seat) => boolean = () => true): void {
    const data = JSON.stringify(m);
    for (const s of this.seats.values()) if (s.peer?.open && to(s)) s.peer.link.send(data);
  }

  private shut(peer: Peer, last?: ServerMessage): void {
    if (!peer.open) return;
    if (last) peer.link.send(JSON.stringify(last));
    peer.open = false;
    this.peers.delete(peer);
    peer.link.close();
  }

  private reject(peer: Peer, reason: RejectReason): void {
    this.shut(peer, { t: 'reject', reason, hostVersion: this.options.version });
  }

  /** Message illisible ou abusif : le client est renvoyé, sans pause pour les autres. */
  private expel(peer: Peer): void {
    const seat = peer.seat;
    if (!seat) this.reject(peer, 'protocol');
    // En réseau local, l'hôte joue sur le PC qui sert la partie : le renvoyer arrêterait tout le monde. Son message est ignoré.
    else if (this.roaming || seat !== this.host) this.dismiss(seat, 'protocol');
  }

  /** Retire définitivement un participant : son jeton ne vaut plus rien. */
  private dismiss(seat: Seat, reason: RejectReason | null): void {
    this.seats.delete(seat.id);
    const peer = seat.peer;
    seat.peer = null;
    if (peer) this.shut(peer, reason ? { t: 'closed', reason } : undefined);
    if (this.phase === 'lobby') {
      this.lobby = leaveLobby(this.lobby!, seat.id);
      if (seat === this.host) this.promote();
      this.broadcastLobby();
    } else {
      this.standIn(seat);
      this.settle();
    }
    if (this.seats.size === 0) this.stop();
  }

  /** L'hôte n'est plus là : le premier participant joignable prend la suite. S'il n'y en a pas, ce sera le premier à revenir. */
  private promote(): void {
    const next = [...this.seats.values()].find((s) => s !== this.host && s.peer) ?? null;
    if (!next && this.phase !== 'lobby') return;
    this.host = next;
    this.lobby = structuredClone(this.lobby!);
    this.lobby.hostId = next?.id ?? '';
    for (const q of this.lobby.slots) if (next && q.clientId === next.id) q.ready = true;
    if (next && this.phase !== 'lobby') this.broadcast({ t: 'host', id: next.id });
  }

  /** Personne n'est relié. */
  private get deserted(): boolean {
    return ![...this.seats.values()].some((s) => s.peer);
  }

  /** La connexion est tombée. En partie, on garde la place et on attend le joueur ; sur Internet, au salon aussi. */
  private lost(peer: Peer): void {
    const seat = peer.seat;
    this.shut(peer);
    if (!seat || seat.peer !== peer || this.stopped) return;
    if (seat === this.host && !this.roaming) return this.stop();
    if (this.phase === 'lobby') {
      if (!this.roaming) return this.dismiss(seat, null);
      seat.peer = null;
      seat.until = this.clock.now() + AWAY_SECONDS * 1000;
      return this.markAway(seat, true);
    }
    this.unplug(seat);
    if (seat.player >= 0 && !seat.replaced && !this.out.has(seat.player)) {
      // Une seconde coupure pendant le retour ne relance pas le compte à rebours.
      if (!seat.until) {
        seat.until = this.clock.now() + RECONNECT_SECONDS * 1000;
        for (const s of this.seats.values()) s.skip = false;
      }
    } else this.standIn(seat);
    this.settle();
  }

  /** Montre aux autres qu'on l'attend. Un invité absent n'est plus prêt : la partie ne partira pas sans lui par surprise. */
  private markAway(seat: Seat, away: boolean): void {
    this.lobby = structuredClone(this.lobby!);
    for (const q of this.lobby.slots) {
      if (q.clientId !== seat.id) continue;
      if (away) {
        q.away = true;
        seat.keen = q.ready;
        q.ready = seat === this.host;
      } else if (q.away) {
        delete q.away;
        q.ready = seat === this.host || seat.keen;
      }
    }
    this.broadcastLobby();
  }

  private unplug(seat: Seat): void {
    seat.peer = null;
    seat.live = false;
    seat.loaded = false;
    seat.hashes.clear();
  }

  private receive(peer: Peer, data: unknown): void {
    if (!peer.open) return;
    peer.silent = 0;
    const now = this.clock.now();
    peer.tokens = Math.min(BURST, peer.tokens + ((now - peer.stamp) / 1000) * RATE) - 1;
    peer.stamp = now;
    if (peer.tokens < -FLOOD) return this.expel(peer);
    if (peer.tokens < 0) return;
    const limit = peer.seat && this.owesSnapshot(peer.seat) ? MAX_SNAPSHOT : MAX_MESSAGE;
    if (typeof data !== 'string' || data.length > limit) return this.expel(peer);
    let raw: unknown;
    try {
      raw = JSON.parse(data);
    } catch {
      return this.expel(peer);
    }
    const m = readMessage(raw, this.words);
    if (!m || (m.t === 'hello') !== (peer.seat === null)) return this.expel(peer);
    if (m.t === 'hello') this.hello(peer, m.hello);
    else this.handle(peer.seat!, m);
  }

  private hello(peer: Peer, h: Hello): void {
    if (h.protocol !== PROTOCOL || h.version !== this.options.version) return this.reject(peer, 'version');
    const known = h.token ? [...this.seats.values()].find((s) => s.token === h.token) : undefined;
    if (known) return this.comeBack(known, peer, h.at);
    const me = { name: this.uniqueName(tidy(h.name, NAME_MAX) || 'Joueur'), title: tidy(h.title, TITLE_MAX), color: h.color };
    if (h.token === this.options.secret && !this.lobby) {
      this.host = this.seat(peer, h.token, me.name);
      this.lobby = createLobby(this.host.id, me, tidy(this.options.name, LOBBY_NAME_MAX) || undefined);
    } else {
      if (!this.lobby) return this.reject(peer, 'closed');
      if (this.phase !== 'lobby') return this.reject(peer, 'started');
      const id = this.newId();
      const lobby = joinLobby(this.lobby, id, me);
      if (!lobby) return this.reject(peer, 'full');
      this.lobby = lobby;
      this.seat(peer, this.newId(), me.name, id);
      if (!this.host) this.promote();
    }
    this.welcome(peer.seat!);
    this.broadcastLobby();
  }

  private seat(peer: Peer, token: string, name: string, id = this.newId()): Seat {
    const seat: Seat = {
      id, token, name, peer, player: -1, loaded: false, live: false, sick: false, askedOf: null, askedAt: 0, until: 0, replaced: false,
      keen: false, skip: false, lastHash: 0, hashes: new Map(), rtt: -1, chatTokens: CHAT_BURST, chatStamp: this.clock.now(), orderTokens: ORDER_BURST,
      orderStamp: this.clock.now(), healTokens: HEALS, healStamp: this.clock.now(),
    };
    peer.seat = seat;
    this.seats.set(id, seat);
    return seat;
  }

  private welcome(seat: Seat): void {
    this.send(seat, { t: 'welcome', clientId: seat.id, token: seat.token, game: this.options.game ?? '', lobby: this.lobby! });
  }

  /** Retour d'un participant connu, que sa coupure ait été remarquée ou non. */
  private comeBack(seat: Seat, peer: Peer, at: number | null): void {
    // En réseau local, un second jeu qui présente le secret de l'hôte : il n'a pas l'état de la partie, il ne peut pas la mener.
    if (seat === this.host && !this.roaming) return this.reject(peer, 'started');
    const alone = this.deserted;
    const old = seat.peer;
    seat.peer = peer;
    peer.seat = seat;
    if (old) this.shut(old);
    if (this.phase === 'lobby') {
      seat.until = 0;
      if (!this.host) this.promote();
      this.welcome(seat);
      return this.markAway(seat, false);
    }
    this.welcome(seat);
    // Il a encore la partie en mémoire : il ne lui manque que la suite.
    if (at !== null && at <= this.tick && at >= this.forgottenTo && !seat.sick) this.catchUp(seat, at, null);
    else this.askSnapshot(seat);
    // Le premier à revenir quand tout le monde était coupé remet le compte à rebours en marche.
    if (alone) this.settle();
  }

  private uniqueName(name: string): string {
    const taken = new Set([...this.seats.values()].map((s) => s.name));
    let n = 1;
    let full = name;
    while (taken.has(full)) full = `${name} ${++n}`;
    return full;
  }

  /** Toutes les secondes : silences, latences, instantanés qui tardent, fin du délai de chargement. */
  private care(): void {
    this.cancelCare = this.clock.after(1000, () => this.care());
    for (const peer of [...this.peers]) {
      peer.silent++;
      const seat = peer.seat;
      // En réseau local, la liaison de l'hôte est interne au PC : si elle casse, le système le dit tout de suite.
      if (seat && seat === this.host && !this.roaming) continue;
      const patience = !seat ? HELLO_SECONDS : this.phase === 'lobby' || seat.loaded ? SILENCE_SECONDS : LOADING_SILENCE_SECONDS;
      if (peer.silent >= patience) this.lost(peer);
    }
    const now = this.clock.now();
    if (this.roaming && this.forgotten(now)) return;
    if (this.phase !== 'lobby') {
      for (const s of this.seats.values()) if (s.peer && !s.live && now - s.askedAt >= SNAPSHOT_RETRY_SECONDS * 1000) this.askSnapshot(s);
    }
    if (this.phase === 'loading' && now >= this.loadUntil) this.settle();
    if (++this.round % PING_SECONDS === 0) {
      const ms: Record<string, number> = {};
      for (const s of this.seats.values()) if (s.rtt >= 0) ms[s.id] = s.rtt;
      if (Object.keys(ms).length > 0) this.broadcast({ t: 'latency', ms });
      this.pingAt = now;
      this.broadcast({ t: 'ping', n: this.round });
    }
  }

  /** Sur Internet, personne ne ferme la fenêtre du serveur : il oublie lui-même les absents et les parties abandonnées. */
  private forgotten(now: number): boolean {
    if (this.phase === 'lobby') for (const s of [...this.seats.values()]) if (s.until && now >= s.until) this.dismiss(s, null);
    this.empty = this.deserted ? this.empty + 1 : 0;
    this.still = this.phase === 'lobby' ? this.still + 1 : 0;
    if (!this.stopped && (this.empty >= EMPTY_SECONDS || this.still >= STILL_SECONDS || this.tick >= MAX_TICKS)) this.stop();
    return this.stopped;
  }

  /* ── Messages ── */

  private handle(seat: Seat, m: Exclude<ClientMessage, { t: 'hello' }>): void {
    const isHost = seat === this.host;
    if (m.t !== 'pong') this.still = 0;
    switch (m.t) {
      case 'lobby':
        return this.lobbyAction(seat, m.action);
      case 'start':
        if (isHost && this.phase === 'lobby' && !lobbyBlocker(this.lobby!)) this.start();
        return;
      case 'loaded':
        return this.ready(seat);
      case 'cmd':
        // Tant qu'une IA joue à sa place, un revenant n'a pas encore repris la main.
        if (this.phase !== 'lobby' && seat.player >= 0 && !seat.replaced && this.allows(seat)) this.pending.push({ player: seat.player, cmd: m.cmd });
        return;
      case 'hash':
        return this.compare(seat, m.tick, m.hash, m.out);
      case 'snapshot':
        return this.resync(seat, m.forId, m.tick, m.state);
      case 'chat':
        return this.chat(seat, m.text, m.team);
      case 'skipWait':
        if (this.paused) {
          seat.skip = true;
          this.settle();
        }
        return;
      case 'backToLobby':
        if (isHost && this.phase !== 'lobby') this.backToLobby();
        return;
      case 'pong':
        if (m.n === this.round - (this.round % PING_SECONDS)) seat.rtt = Math.round(this.clock.now() - this.pingAt);
        return;
      case 'leave':
        return this.leave(seat);
    }
  }

  /** Sur Internet, un joueur qui déverserait des ordres remplirait la mémoire du serveur : au-delà d'un rythme humain, ils se perdent. */
  private allows(seat: Seat): boolean {
    if (!this.roaming) return true;
    const now = this.clock.now();
    seat.orderTokens = Math.min(ORDER_BURST, seat.orderTokens + ((now - seat.orderStamp) / 1000) * ORDER_RATE);
    seat.orderStamp = now;
    if (seat.orderTokens < 1) return false;
    seat.orderTokens--;
    return true;
  }

  /** Départ volontaire : personne n'attend. En partie la place reste réservée, au cas où il changerait d'avis. */
  private leave(seat: Seat): void {
    if (seat === this.host && !this.roaming) return this.stop();
    if (this.phase === 'lobby') return this.dismiss(seat, null);
    const peer = seat.peer;
    this.unplug(seat);
    if (peer) this.shut(peer);
    this.standIn(seat);
    // Le dernier est parti exprès : personne ne reviendra.
    if (this.deserted && ![...this.seats.values()].some((s) => s.until)) return this.stop();
    this.settle();
  }

  private chat(seat: Seat, text: string, team: boolean): void {
    const now = this.clock.now();
    seat.chatTokens = Math.min(CHAT_BURST, seat.chatTokens + (now - seat.chatStamp) / 1000);
    seat.chatStamp = now;
    const clean = tidy(text, CHAT_MAX);
    if (!clean || seat.chatTokens < 1) return;
    seat.chatTokens--;
    const player = this.phase === 'lobby' ? -1 : seat.player;
    const side = team && player >= 0 ? this.config!.players[player]!.team : null;
    this.broadcast(
      { t: 'chat', player, name: seat.name, text: clean, team: side !== null },
      (s) => side === null || (s.player >= 0 && this.config!.players[s.player]!.team === side),
    );
  }

  /* ── Salon ── */

  private lobbyAction(seat: Seat, a: LobbyAction): void {
    if (this.phase !== 'lobby') return;
    let next = reduceLobby(this.lobby!, seat.id, a);
    if (next === this.lobby) return;
    if (a.k === 'options') next = reseat(next);
    this.lobby = next;
    this.broadcastLobby();
    // Qui n'a plus de place a été exclu par l'hôte.
    for (const s of [...this.seats.values()]) if (!next.slots.some((q) => q.clientId === s.id)) this.dismiss(s, 'kicked');
  }

  private broadcastLobby(): void {
    this.broadcast({ t: 'lobby', lobby: this.lobby! });
  }

  /** Un client qui reçoit « lobby » pendant une partie sait qu'elle est terminée. */
  private backToLobby(): void {
    this.cancelBeat();
    this.cancelCountdown();
    this.paused = false;
    this.phase = 'lobby';
    this.config = null;
    let lobby = structuredClone(this.lobby!);
    for (const { clientId } of lobby.slots) {
      // Absents et exclus de la partie qui s'achève : leur place redevient libre.
      if (!clientId || this.seats.get(clientId)?.peer) continue;
      this.seats.delete(clientId);
      lobby = leaveLobby(lobby, clientId);
    }
    for (const q of lobby.slots) if (q.kind === 'human') q.ready = q.clientId === lobby.hostId;
    for (const s of this.seats.values()) s.until = 0;
    this.lobby = lobby;
    this.broadcastLobby();
  }

  /* ── Partie ── */

  private start(): void {
    const { config, owners } = lobbyToConfig(this.lobby!, this.newSeed(), this.pools);
    this.phase = 'loading';
    this.config = config;
    this.tick = 0;
    this.pending = [];
    this.history.clear();
    this.historySize = this.forgottenTo = 0;
    this.truth.clear();
    this.out = new Set();
    this.paused = false;
    this.loadUntil = this.clock.now() + LOAD_SECONDS * 1000;
    for (const s of this.seats.values()) {
      s.player = owners.indexOf(s.id);
      s.loaded = s.replaced = s.skip = s.sick = false;
      s.live = true;
      s.until = s.lastHash = 0;
      s.hashes.clear();
      this.send(s, { t: 'start', config, me: s.player });
    }
    this.settle();
  }

  /** Un client a fini de charger, ou de rattraper son retard. */
  private ready(seat: Seat): void {
    // Tant que l'instantané n'est pas parti, « loaded » parle de l'état d'avant.
    if (this.phase === 'lobby' || seat.loaded || !seat.live) return;
    seat.loaded = true;
    seat.until = 0;
    if (seat.replaced) {
      seat.replaced = false;
      this.system(seat.player, { kind: 'human' });
    }
    this.settle();
  }

  /** Réévalue la situation après une arrivée, un départ, un vote ou la fin d'un délai. */
  private settle(): void {
    if (this.phase === 'loading') {
      const late = [...this.seats.values()].filter((s) => s.peer && !s.loaded);
      if (late.length > 0 && this.clock.now() < this.loadUntil) return this.broadcast({ t: 'waiting', names: late.map((s) => s.name) });
      this.phase = 'running';
      this.broadcast({ t: 'go' });
      this.startBeat();
    }
    if (this.phase === 'running') this.wait();
  }

  /** Pause tant qu'un joueur coupé peut encore revenir ; une IA le remplace si le délai ou un vote y met fin. */
  private wait(): void {
    this.cancelCountdown();
    // Toutes les liaisons sont tombées à la fois : une partie que personne ne regarde ne doit pas avancer.
    if (this.deserted) {
      this.cancelBeat();
      this.paused = true;
      return;
    }
    const now = this.clock.now();
    const seats = [...this.seats.values()];
    const voters = seats.filter((s) => s.peer && !s.until);
    const votes = voters.filter((s) => s.skip).length;
    const needed = Math.floor(voters.length / 2) + 1;
    for (const s of seats) if (s.until && (now >= s.until || votes >= needed)) this.standIn(s);
    const missing = seats.filter((s) => s.until);
    if (missing.length === 0) {
      if (!this.paused) return;
      this.paused = false;
      this.broadcast({ t: 'resume' });
      this.startBeat();
      return;
    }
    if (!this.paused) this.cancelBeat();
    this.paused = true;
    const left = Math.max(...missing.map((s) => s.until)) - now;
    this.broadcast({
      t: 'pause', player: missing[0]!.player, name: missing.map((s) => s.name).join(', '), seconds: Math.ceil(left / 1000), votes, needed,
    });
    const next = Math.min(1000, ...missing.map((s) => s.until - now));
    this.cancelCountdown = this.clock.after(next, () => this.wait());
  }

  private standIn(seat: Seat): void {
    seat.until = 0;
    if (seat === this.host) this.promote();
    if (seat.player < 0 || seat.replaced) return;
    seat.replaced = true;
    this.system(seat.player, STAND_IN);
  }

  private system(target: number, controller: Controller): void {
    if (target >= 0) this.pending.push({ player: -1, cmd: { k: 'setController', target, controller } });
  }

  private startBeat(): void {
    this.cancelBeat();
    this.origin = this.clock.now();
    this.beats = 0;
    this.nextBeat();
  }

  /** Vise toujours l'échéance théorique : un réveil en retard ne décale pas les suivants. */
  private nextBeat(): void {
    const due = this.origin + (this.beats + 1) * TICK_MS;
    this.cancelBeat = this.clock.after(Math.max(0, due - this.clock.now()), () => {
      let late = Math.floor((this.clock.now() - this.origin + EARLY_MS) / TICK_MS) - this.beats;
      if (late > MAX_LATE_TICKS) {
        this.origin += (late - 1) * TICK_MS;
        late = 1;
      }
      const running = (): boolean => this.phase === 'running' && !this.paused && !this.stopped;
      for (; late > 0 && running(); late--) this.closeTick();
      if (running()) this.nextBeat();
    });
  }

  private closeTick(): void {
    this.beats++;
    this.tick++;
    const cmds = this.pending;
    this.pending = [];
    if (cmds.length > 0) this.remember(this.tick, JSON.stringify(cmds));
    this.broadcast({ t: 'frame', tick: this.tick, cmds }, (s) => s.live);
  }

  private remember(tick: number, cmds: string): void {
    this.history.set(tick, cmds);
    this.historySize += cmds.length + HISTORY_ENTRY;
    if (!this.roaming) return;
    for (const [old, text] of this.history) {
      if (this.historySize <= HISTORY_MAX) break;
      this.history.delete(old);
      this.historySize -= text.length + HISTORY_ENTRY;
      this.forgottenTo = old;
    }
  }

  /* ── Synchronisation ── */

  private compare(seat: Seat, tick: number, hash: number, out?: number[]): void {
    if (this.phase !== 'running' || tick > this.tick || tick <= seat.lastHash || tick % HASH_EVERY !== 0) return;
    // Avant « loaded », ce sont encore les empreintes de l'état fautif.
    if (!seat.loaded) return;
    seat.lastHash = tick;
    if (seat !== this.host) {
      const truth = this.truth.get(tick);
      if (truth === undefined) seat.hashes.set(tick, hash);
      else if (truth !== hash) this.heal(seat);
      return;
    }
    this.truth.set(tick, hash);
    if (out) this.out = new Set(out);
    for (const s of [...this.seats.values()]) {
      const theirs = s.hashes.get(tick);
      for (const t of s.hashes.keys()) if (t <= tick) s.hashes.delete(t);
      if (theirs !== undefined && theirs !== hash) this.heal(s);
    }
  }

  private heal(seat: Seat): void {
    if (this.roaming) {
      const now = this.clock.now();
      seat.healTokens = Math.min(HEALS, seat.healTokens + (now - seat.healStamp) / 1000 / HEAL_SECONDS);
      seat.healStamp = now;
      // Chaque état complet coûte à celui qui l'envoie : un jeu qui diverge à chaque contrôle n'a rien à faire ici.
      if (seat.healTokens < 1) return this.dismiss(seat, 'protocol');
      seat.healTokens--;
    }
    seat.sick = true;
    this.askSnapshot(seat);
  }

  /** Celui dont l'état fait foi : l'hôte, ou à défaut le premier joueur qui suit la partie. */
  private judge(): Seat | null {
    if (!this.roaming) return this.host;
    const fit = (s: Seat | null): boolean => s !== null && s.peer !== null && s.live && s.loaded && !s.sick;
    return fit(this.host) ? this.host : ([...this.seats.values()].find(fit) ?? null);
  }

  private owesSnapshot(seat: Seat): boolean {
    return this.roaming ? [...this.seats.values()].some((s) => s.askedOf === seat) : seat === this.host;
  }

  private askSnapshot(seat: Seat): void {
    seat.live = false;
    seat.loaded = false;
    seat.hashes.clear();
    seat.askedAt = this.clock.now();
    seat.askedOf = this.judge();
    if (seat.askedOf) this.send(seat.askedOf, { t: 'needSnapshot', forId: seat.id });
    // Plus personne n'a la partie en mémoire. Tous les ordres sont ici : il la rejouera depuis le début, en quelques secondes.
    else if (this.forgottenTo === 0) this.catchUp(seat, 0, null);
    // Même les ordres du début sont perdus : cette partie n'existe plus pour lui.
    else this.dismiss(seat, 'closed');
  }

  private resync(from: Seat, forId: string, tick: number, state: string): void {
    const seat = this.seats.get(forId);
    if (!seat?.peer || seat.live || seat.askedOf !== from || this.phase === 'lobby' || tick > this.tick || tick < this.forgottenTo) return;
    this.catchUp(seat, tick, state);
  }

  /** Envoie tout ce qui s'est passé depuis ce tick. Les ticks suivants arriveront comme aux autres. */
  private catchUp(seat: Seat, tick: number, state: string | null): void {
    const frames: string[] = [];
    for (const [t, cmds] of this.history) if (t > tick) frames.push(`{"tick":${t},"cmds":${cmds}}`);
    seat.live = true;
    seat.loaded = false;
    seat.sick = false;
    seat.askedOf = null;
    const m = { t: 'resync', tick, state, upTo: this.tick, me: seat.player, config: this.config! } satisfies Omit<Extract<ServerMessage, { t: 'resync' }>, 'frames'>;
    // Les ordres sont déjà écrits : les relire pour les réécrire figerait les autres parties du serveur.
    if (seat.peer?.open) seat.peer.link.send(`${JSON.stringify(m).slice(0, -1)},"frames":[${frames.join()}]}`);
  }
}

/* ───────────────────────── Salon : placement ───────────────────────── */

const inPlay = (l: LobbyState, id: number): boolean => id % 3 < l.teamSize && (l.mode === 'skirmish' || id < 3);

/** Un changement de mode ou de taille peut laisser un joueur hors du terrain : on lui trouve une place, s'il en reste. */
function reseat(l: LobbyState): LobbyState {
  let next = l;
  for (const { id, clientId } of l.slots) {
    if (!clientId || inPlay(l, id)) continue;
    const free = next.slots.filter((s) => inPlay(l, s.id) && (s.kind === 'open' || s.kind === 'ai'));
    const to = free.find((s) => s.kind === 'open') ?? free[0];
    if (to) next = reduceLobby(next, clientId, { k: 'move', slot: to.id });
  }
  return next;
}

/* ───────────────────────── Lecture des messages ───────────────────────── */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isNum = (v: unknown, max: number): v is number => typeof v === 'number' && Math.abs(v) <= max;
const isSlot = (v: unknown): v is number => isInt(v, 0, 5);
const isAge = (v: unknown): v is AgeId => isInt(v, 0, 5);
const isColor = (v: unknown): v is number => isInt(v, 0, PLAYER_COLORS.length - 1);

function among<T extends string>(list: readonly T[]): (v: unknown) => v is T {
  const set = new Set<unknown>(list);
  return (v): v is T => set.has(v);
}
/** Clés d'un objet exhaustif : une valeur ajoutée au type et oubliée ici ne compile pas. */
const keys = <T extends string>(all: Record<T, unknown>): T[] => Object.keys(all) as T[];

/** Les mots de cette version du jeu. */
export const WORDS: Words = {
  modes: keys<GameMode>({ skirmish: 0, survival: 0, campaign: 0 }),
  paces: keys<Pace>(PACE),
  maps: MAPS.map((m) => m.id),
  mutators: MUTATORS.map((m) => m.id),
  races: RACE_IDS,
  difficulties: keys<Difficulty>(DIFFICULTIES),
  personalities: keys<Personality>(PERSONALITIES),
  roles: SHOP_ROLES,
  baseRoles: keys<BaseRole>({ melee: 0, ranged: 0, heavy: 0, fast: 0, special: 0 }),
  turrets: TURRET_TYPES,
  techs: Object.keys(TECH_BY_ID),
  pings: keys<PingKind>({ attack: 0, defend: 0, gold: 0, look: 0 }),
};

/** De quoi reconnaître chaque mot. Les listes peuvent venir d'une version du jeu plus récente que ce relais. */
function vocabulary(w: Words) {
  const is = <T extends string>(list: WordList, ...more: T[]) => among<T>([...(w[list] as readonly T[]), ...more]);
  return {
    mode: is<GameMode>('modes'),
    pace: is<Pace>('paces'),
    map: is<LobbyState['map']>('maps', 'random'),
    mutator: is<LobbyState['mutators'][number]>('mutators'),
    race: is<RaceChoice>('races', 'random'),
    difficulty: is<Difficulty>('difficulties'),
    personality: is<PersonalityChoice>('personalities', 'random'),
    role: is<(typeof SHOP_ROLES)[number]>('roles'),
    baseRole: is<BaseRole>('baseRoles'),
    turret: is<(typeof TURRET_TYPES)[number]>('turrets'),
    tech: is<string>('techs'),
    ping: is<PingKind>('pings'),
  };
}
type Vocabulary = ReturnType<typeof vocabulary>;
const LOCAL = vocabulary(WORDS);

const WORDS_MAX = 200;
/** Relit les mots donnés par qui crée une partie en ligne. null s'il en manque une liste ou si l'un d'eux n'a pas l'air d'un identifiant. */
export function readWords(v: unknown): Words | null {
  if (!isRec(v)) return null;
  const words: Record<string, string[]> = {};
  for (const list of Object.keys(WORDS)) {
    const from = v[list];
    if (!Array.isArray(from) || from.length === 0 || from.length > WORDS_MAX) return null;
    if (!from.every((x) => typeof x === 'string' && /^[a-z][\w-]{0,39}$/i.test(x) && !(x in Object.prototype))) return null;
    words[list] = [...from] as string[];
  }
  return words as unknown as Words;
}

/** Nettoie un texte saisi : ni caractère de contrôle ou invisible, ni espaces à rallonge. */
export function tidy(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // Le liant U+200D est gardé : il assemble les emojis composés.
  const flat = v.replace(/[\p{Cc}\s]+/gu, ' ').replace(/(?!\u200d)[\p{Cf}\p{Co}\p{Cs}]/gu, '');
  return [...flat.trim()].slice(0, max).join('').trim();
}

/**
 * Relit un message venu du réseau. Le résultat est reconstruit champ par champ, jamais recopié tel quel ;
 * null = message invalide. Le client s'en sert aussi avant d'envoyer, pour ne jamais passer pour un pirate.
 */
export function readMessage(v: unknown, w: Vocabulary = LOCAL): ClientMessage | null {
  if (!isRec(v)) return null;
  switch (v.t) {
    case 'hello': {
      const h = v.hello;
      if (!isRec(h) || typeof h.protocol !== 'number' || typeof h.version !== 'string') return null;
      const token = typeof h.token === 'string' && h.token.length <= 100 ? h.token : null;
      const color = isColor(h.color) ? h.color : 0;
      const at = isInt(h.at, 0, 1e9) ? h.at : null;
      return { t: 'hello', hello: { protocol: h.protocol, version: h.version, name: tidy(h.name, NAME_MAX), title: tidy(h.title, TITLE_MAX), color, token, at } };
    }
    case 'lobby': {
      const action = readAction(v.action, w);
      return action && { t: 'lobby', action };
    }
    case 'cmd': {
      const cmd = readCommand(v.cmd, w);
      return cmd && { t: 'cmd', cmd };
    }
    case 'hash': {
      if (!isInt(v.tick, 1, 1e9) || !isInt(v.hash, 0, 0xffffffff)) return null;
      if (v.out === undefined) return { t: 'hash', tick: v.tick, hash: v.hash };
      if (!Array.isArray(v.out) || v.out.length > 16 || !v.out.every((p) => isInt(p, 0, 15))) return null;
      return { t: 'hash', tick: v.tick, hash: v.hash, out: [...v.out] };
    }
    case 'snapshot':
      if (typeof v.forId !== 'string' || !isInt(v.tick, 0, 1e9) || typeof v.state !== 'string') return null;
      return { t: 'snapshot', forId: v.forId, tick: v.tick, state: v.state };
    case 'chat':
      return typeof v.text === 'string' ? { t: 'chat', text: v.text, team: v.team === true } : null;
    case 'pong':
      return isInt(v.n, 0, 1e9) ? { t: 'pong', n: v.n } : null;
    case 'start':
    case 'loaded':
    case 'skipWait':
    case 'backToLobby':
    case 'leave':
      return { t: v.t };
  }
  return null;
}

function readCommand(v: unknown, w: Vocabulary): PlayerCommand | null {
  if (!isRec(v)) return null;
  switch (v.k) {
    case 'train':
      return w.role(v.role) ? { k: 'train', role: v.role } : null;
    case 'cancel':
      return isInt(v.index, 0, QUEUE_MAX - 1) ? { k: 'cancel', index: v.index } : null;
    case 'research':
      return w.tech(v.tech) ? { k: 'research', tech: v.tech } : null;
    case 'upgradeRole':
      return w.baseRole(v.role) ? { k: 'upgradeRole', role: v.role } : null;
    case 'buildTurret':
      return isInt(v.socket, 0, MAX_SOCKETS - 1) && w.turret(v.turret) ? { k: 'buildTurret', socket: v.socket, turret: v.turret } : null;
    case 'upgradeTurret':
    case 'sellTurret':
      return isInt(v.socket, 0, MAX_SOCKETS - 1) ? { k: v.k, socket: v.socket } : null;
    case 'power':
      return (v.slot === 0 || v.slot === 1 || v.slot === 2) && isNum(v.x, 1e5) ? { k: 'power', slot: v.slot, x: v.x } : null;
    case 'giveGold':
      return isSlot(v.to) && isNum(v.amount, 1e9) && v.amount > 0 ? { k: 'giveGold', to: v.to, amount: v.amount } : null;
    case 'ping':
      return isNum(v.x, 1e5) && w.ping(v.kind) ? { k: 'ping', x: v.x, kind: v.kind } : null;
    case 'emote':
      return isInt(v.id, 0, 99) ? { k: 'emote', id: v.id } : null;
    case 'evolve':
    case 'cancelResearch':
    case 'upgradeWall':
    case 'upgradeTrap':
    case 'upgradeMine':
    case 'surrender':
      return { k: v.k };
  }
  return null;
}

/** Lit des champs facultatifs. null si l'un d'eux est présent mais invalide. */
function readFields<T extends object>(v: Rec, tests: { [K in keyof T]-?: (x: unknown) => x is NonNullable<T[K]> | Extract<T[K], null> }): T | null {
  const res: Rec = {};
  for (const key of Object.keys(tests) as (keyof T & string)[]) {
    if (v[key] === undefined) continue;
    if (!tests[key](v[key])) return null;
    res[key] = v[key];
  }
  return res as T;
}

type AiFields = Omit<Extract<LobbyAction, { k: 'ai' }>, 'k' | 'slot'>;
type OptionFields = Extract<LobbyAction, { k: 'options' }>['options'];

function readAction(v: unknown, w: Vocabulary): LobbyAction | null {
  if (!isRec(v)) return null;
  switch (v.k) {
    case 'race':
      return w.race(v.race) ? { k: 'race', race: v.race } : null;
    case 'color':
      return isColor(v.color) ? { k: 'color', color: v.color } : null;
    case 'title':
      return typeof v.title === 'string' ? { k: 'title', title: tidy(v.title, TITLE_MAX) } : null;
    case 'ready':
      return typeof v.ready === 'boolean' ? { k: 'ready', ready: v.ready } : null;
    case 'move':
    case 'kick':
      return isSlot(v.slot) ? { k: v.k, slot: v.slot } : null;
    case 'slotKind':
      return isSlot(v.slot) && (v.kind === 'open' || v.kind === 'closed' || v.kind === 'ai') ? { k: 'slotKind', slot: v.slot, kind: v.kind } : null;
    case 'ai': {
      const f = readFields<AiFields>(v, { race: w.race, color: isColor, difficulty: w.difficulty, personality: w.personality });
      return f && isSlot(v.slot) ? { k: 'ai', slot: v.slot, ...f } : null;
    }
    case 'swap':
      return isSlot(v.a) && isSlot(v.b) ? { k: 'swap', a: v.a, b: v.b } : null;
    case 'options': {
      if (!isRec(v.options)) return null;
      const options = readFields<OptionFields>(v.options, {
        name: (x): x is string => typeof x === 'string',
        mode: w.mode,
        teamSize: (x): x is 1 | 2 | 3 => isInt(x, 1, 3),
        pace: w.pace,
        map: w.map,
        mutators: (x): x is LobbyState['mutators'] => Array.isArray(x) && x.length <= WORDS_MAX && x.every(w.mutator),
        startAge: isAge,
        maxAge: isAge,
        missionId: (x): x is string | null => x === null || (typeof x === 'string' && /^[a-z0-9][\w-]{0,63}$/i.test(x)),
      });
      if (!options) return null;
      if (options.mutators) options.mutators = [...new Set(options.mutators)];
      if (options.name !== undefined) {
        options.name = tidy(options.name, LOBBY_NAME_MAX);
        if (!options.name) delete options.name;
      }
      return { k: 'options', options };
    }
  }
  return null;
}
