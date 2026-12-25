/**
 * Serveur de jeu en ligne : plusieurs parties à la fois, chacune avec son code et son propre relais (server.ts).
 * Logique pure, comme le relais : server/main.ts lui apporte les connexions.
 *
 * Il est ouvert à tout Internet. Chaque provenance a donc droit à un nombre raisonnable de connexions, de parties créées et de codes
 * essayés, et il n'écrit ni ne garde rien : ni nom, ni adresse, ni message. Les comptes passent par la même porte, mais ils ont leur
 * propre bureau : une demande, une réponse, et la liaison se ferme.
 */
import {
  CODE_LENGTH, CODE_LETTERS, PROTOCOL, type OnlineGame, type RejectReason, type RoomAnswer, type RoomAsk, type ServerMessage,
} from './protocol';
import type { AccountAnswer } from './account';
import { LOBBY_NAME_MAX, MAX_MESSAGE, readWords, RelayServer, systemClock, tidy, type Clock, type Link } from './server';

/** Une connexion qui ne dit pas ce qu'elle veut est raccrochée. */
const ASK_SECONDS = 5;
const POSTERS_SECONDS = 2;
const MAX_POSTERS = 40;

export interface Limits {
  rooms: number;
  links: number;
  /** Connexions ouvertes à la fois depuis une même adresse : une famille, une salle de classe. */
  linksEach: number;
  /** Parties créées : réserve, et secondes pour en regagner une. */
  creations: number;
  creationSeconds: number;
  /** Codes inconnus essayés. C'est ce qui empêche de trouver une partie privée en essayant au hasard. */
  misses: number;
  missSeconds: number;
  /** Connexions ouvertes, l'une après l'autre : revenir sans cesse dans une partie coûte bien plus au serveur qu'à celui qui le fait. */
  calls: number;
  callSeconds: number;
}
/** Une partie peut occuper 2 Mo au pire (voir HISTORY_MAX) : cent parties tiennent dans la mémoire accordée au service. */
export const LIMITS: Limits = {
  rooms: 80, links: 400, linksEach: 30, creations: 8, creationSeconds: 60, misses: 12, missSeconds: 10, calls: 60, callSeconds: 2,
};

export interface RoomsOptions {
  clock?: Clock;
  limits?: Partial<Limits>;
  /** Nombre au hasard entre 0 compris et n exclu, impossible à deviner. */
  random?: (n: number) => number;
  newId?: () => string;
  /** Les comptes des joueurs (server/accounts.ts), si ce serveur en garde. */
  accounts?: AccountDesk;
}
/** Répond toujours, et ne rejette jamais. */
export interface AccountDesk {
  handle(v: unknown, ask: unknown, from: string): Promise<AccountAnswer>;
}

interface Room {
  code: string;
  open: boolean;
  version: string;
  relay: RelayServer;
}

/** Réserve qui se remplit avec le temps. */
interface Bucket {
  left: number;
  stamp: number;
}
/** Ce qu'on retient d'une adresse, le temps qu'elle soit reliée ou que ses réserves se remplissent. */
interface Source {
  links: number;
  creations: Bucket;
  misses: Bucket;
  calls: Bucket;
}

export interface Wire {
  receive(data: unknown): void;
  closed(): void;
}

export class Rooms {
  private readonly clock: Clock;
  private readonly limits: Limits;
  private readonly random: (n: number) => number;
  private readonly rooms = new Map<string, Room>();
  private readonly sources = new Map<string, Source>();
  /** Ceux qui regardent les affiches. */
  private readonly watchers = new Set<Link>();
  private links = 0;
  private shown = '';
  private cancelPosters: () => void;
  private stopped = false;

  constructor(private readonly options: RoomsOptions = {}) {
    this.clock = options.clock ?? systemClock;
    this.limits = { ...LIMITS, ...options.limits };
    this.random = options.random ?? secureRandom;
    this.cancelPosters = this.clock.after(POSTERS_SECONDS * 1000, () => this.turn());
  }

  /** Pour l'état de santé du serveur : des nombres, et rien sur personne. */
  get stats(): { rooms: number; players: number } {
    let players = 0;
    for (const r of this.rooms.values()) players += r.relay.crowd;
    return { rooms: this.rooms.size, players };
  }

  /** Nouvelle connexion, venue de cette adresse. */
  connect(link: Link, from: string): Wire {
    const source = this.source(from);
    const refuse = (reason: RejectReason): void => {
      link.send(JSON.stringify({ t: 'reject', reason, hostVersion: '' } satisfies ServerMessage));
      link.close();
    };
    let wire: Wire | null = null;
    let over = false;
    source.links++;
    this.links++;
    const cancel = this.clock.after(ASK_SECONDS * 1000, () => settle(() => refuse('protocol')));
    /** La demande est traitée, une seule fois. */
    const settle = (then: () => void): void => {
      if (over || wire) return;
      cancel();
      over = true;
      then();
    };
    if (this.stopped) settle(() => refuse('closed'));
    else if (this.links > this.limits.links || source.links > this.limits.linksEach || !this.take(source.calls, this.limits.calls, this.limits.callSeconds)) {
      settle(() => refuse('busy'));
    }
    return {
      receive: (data) => {
        if (wire) return wire.receive(data);
        settle(() => {
          const call = readAccountCall(data);
          if (call) {
            void this.account(call, from).then((answer) => {
              link.send(JSON.stringify(answer));
              link.close();
            });
            return;
          }
          const ask = readAsk(data);
          if (typeof ask === 'string') return refuse(ask);
          const next = this.answer(ask, link, source);
          if (typeof next === 'string') refuse(next);
          else wire = next;
        });
      },
      closed: () => {
        cancel();
        over = true;
        source.links--;
        this.links--;
        wire?.closed();
      },
    };
  }

  private async account(call: { v: unknown; ask: unknown }, from: string): Promise<AccountAnswer> {
    return (await this.options.accounts?.handle(call.v, call.ask, from)) ?? { t: 'account', problem: 'off' };
  }

  /** Prévient tout le monde et ferme. */
  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.cancelPosters();
    for (const r of [...this.rooms.values()]) r.relay.stop();
    for (const w of this.watchers) w.close();
    this.watchers.clear();
  }

  private answer(ask: RoomAsk, link: Link, source: Source): Wire | RejectReason {
    const say = (m: RoomAnswer): void => link.send(JSON.stringify(m));
    switch (ask.k) {
      case 'create': {
        if (this.rooms.size >= this.limits.rooms || !this.take(source.creations, this.limits.creations, this.limits.creationSeconds)) return 'busy';
        const code = this.newCode();
        const secret = this.newId();
        const relay = new RelayServer({
          version: ask.version, secret, name: ask.name, game: code, roaming: true, words: ask.words, clock: this.clock,
          onEnd: () => void this.rooms.delete(code), ...(this.options.newId && { newId: this.options.newId }),
        });
        this.rooms.set(code, { code, open: ask.open, version: ask.version, relay });
        say({ t: 'room', code, secret });
        return relay.connect(link);
      }
      case 'join': {
        // Une adresse qui a trop deviné n'apprend plus rien, même en tombant juste.
        if (this.peek(source.misses, this.limits.misses, this.limits.missSeconds) < 1) return 'busy';
        const room = this.rooms.get(ask.code);
        if (!room) {
          this.take(source.misses, this.limits.misses, this.limits.missSeconds);
          return 'noRoom';
        }
        say({ t: 'room', code: room.code, secret: null });
        return room.relay.connect(link);
      }
      case 'list':
        this.watchers.add(link);
        say({ t: 'rooms', rooms: this.posters() });
        return { receive: () => {}, closed: () => void this.watchers.delete(link) };
    }
  }

  private newId(): string {
    return this.options.newId?.() ?? crypto.randomUUID();
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[this.random(CODE_LETTERS.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }

  /* ── Affiches ── */

  /** D'abord celles où l'on peut entrer, les plus récentes devant. */
  private posters(): OnlineGame[] {
    const list: OnlineGame[] = [];
    for (const r of this.rooms.values()) {
      const info = r.open ? r.relay.info() : null;
      if (info) list.unshift({ code: r.code, version: r.version, ...info });
    }
    const shut = (g: OnlineGame): number => Number(g.inGame || g.players >= g.max);
    return list.sort((a, b) => shut(a) - shut(b)).slice(0, MAX_POSTERS);
  }

  private turn(): void {
    this.cancelPosters = this.clock.after(POSTERS_SECONDS * 1000, () => this.turn());
    this.forget();
    if (this.watchers.size === 0) return;
    const data = JSON.stringify({ t: 'rooms', rooms: this.posters() } satisfies RoomAnswer);
    if (data === this.shown) return;
    this.shown = data;
    for (const w of this.watchers) w.send(data);
  }

  /* ── Mesure ── */

  private source(from: string): Source {
    let s = this.sources.get(from);
    if (!s) {
      const stamp = this.clock.now();
      s = { links: 0, creations: { left: this.limits.creations, stamp }, misses: { left: this.limits.misses, stamp }, calls: { left: this.limits.calls, stamp } };
      this.sources.set(from, s);
    }
    return s;
  }

  private peek(b: Bucket, size: number, seconds: number): number {
    const now = this.clock.now();
    b.left = Math.min(size, b.left + (now - b.stamp) / 1000 / seconds);
    b.stamp = now;
    return b.left;
  }

  private take(b: Bucket, size: number, seconds: number): boolean {
    if (this.peek(b, size, seconds) < 1) return false;
    b.left--;
    return true;
  }

  /** Oublie les adresses parties et dont les réserves sont pleines : les garder n'apprendrait plus rien. */
  private forget(): void {
    const { creations, creationSeconds, misses, missSeconds, calls, callSeconds } = this.limits;
    for (const [from, s] of this.sources) {
      const full = this.peek(s.creations, creations, creationSeconds) >= creations && this.peek(s.misses, misses, missSeconds) >= misses
        && this.peek(s.calls, calls, callSeconds) >= calls;
      if (s.links === 0 && full) this.sources.delete(from);
    }
  }
}

function secureRandom(n: number): number {
  // Les restes d'une division favoriseraient les premières lettres : on retire au sort au-delà du dernier multiple de n.
  const max = Math.floor(2 ** 32 / n) * n;
  for (;;) {
    const x = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (x < max) return x % n;
  }
}

/** Une demande de compte : elle porte un profil, et pèse donc plus lourd qu'une demande de partie. */
const ACCOUNT_MESSAGE_MAX = 16 * 1024;
function readAccountCall(data: unknown): { v: unknown; ask: unknown } | null {
  if (typeof data !== 'string' || data.length > ACCOUNT_MESSAGE_MAX || !data.startsWith('{"t":"account"')) return null;
  try {
    const { v, ask } = JSON.parse(data) as Record<string, unknown>;
    return { v, ask };
  } catch {
    return null;
  }
}

/** Relit la première demande. Un texte : la raison du refus. */
function readAsk(data: unknown): RoomAsk | RejectReason {
  if (typeof data !== 'string' || data.length > MAX_MESSAGE) return 'protocol';
  let m: unknown;
  try {
    m = JSON.parse(data);
  } catch {
    return 'protocol';
  }
  const { t, protocol, ask } = (m ?? {}) as Record<string, unknown>;
  if (t !== 'room' || typeof protocol !== 'number' || typeof ask !== 'object' || ask === null) return 'protocol';
  if (protocol !== PROTOCOL) return 'server';
  const a = ask as Record<string, unknown>;
  switch (a.k) {
    case 'create': {
      const words = readWords(a.words);
      const version = tidy(a.version, 20);
      return words && version ? { k: 'create', version, name: tidy(a.name, LOBBY_NAME_MAX), open: a.open === true, words } : 'protocol';
    }
    case 'join':
      return typeof a.code === 'string' ? { k: 'join', code: a.code.slice(0, 20).toUpperCase() } : 'protocol';
    case 'list':
      return { k: 'list' };
  }
  return 'protocol';
}
