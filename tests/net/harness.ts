import { vi } from 'vitest';
import { RelayServer, type Clock, type Link, type RelayOptions } from '../../src/net/server';
import { PROTOCOL, type ClientMessage, type ServerMessage } from '../../src/net/protocol';

export const VERSION = '1.2.3';
export const SECRET = 'secret-de-l-hote';

/** Horloge à la main : le temps n'avance que quand le test le décide. */
export class ManualClock implements Clock {
  /** Retard ajouté à chaque réveil, pour imiter un minuteur imprécis. */
  lateness: () => number = () => 0;
  private t = 0;
  private seq = 0;
  private jobs: { at: number; seq: number; fn: () => void }[] = [];

  now(): number {
    return this.t;
  }

  after(ms: number, fn: () => void): () => void {
    const job = { at: this.t + ms + this.lateness(), seq: this.seq++, fn };
    this.jobs.push(job);
    return () => void (this.jobs = this.jobs.filter((j) => j !== job));
  }

  advance(ms: number): void {
    const end = this.t + ms;
    for (;;) {
      const job = this.jobs.filter((j) => j.at <= end).sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (!job) break;
      this.jobs = this.jobs.filter((j) => j !== job);
      this.t = Math.max(this.t, job.at);
      job.fn();
    }
    this.t = end;
  }

  /** PC figé : le temps passe, mais aucun réveil n'a lieu avant la fin. */
  freeze(ms: number): void {
    this.t += ms;
  }
}

type Of<T extends ServerMessage['t']> = Extract<ServerMessage, { t: T }>;

type Wire = ReturnType<RelayServer['connect']>;

/** Client minimal : envoie ce qu'on lui dit et garde tout ce qu'il reçoit. */
export class RawClient {
  readonly inbox: ServerMessage[] = [];
  closed = false;
  private readonly wire: Wire;

  constructor(server: { connect(link: Link, from: string): Wire }, from = 'quelque-part') {
    this.wire = server.connect({ send: (d) => void this.inbox.push(JSON.parse(d) as ServerMessage), close: () => void (this.closed = true) }, from);
  }

  /** Envoie un message, valide ou non. Une chaîne part telle quelle. */
  say(m: ClientMessage | object | string): this {
    this.wire.receive(typeof m === 'string' ? m : JSON.stringify(m));
    return this;
  }

  hello(name: string, token: string | null = null, version = VERSION, at: number | null = null): this {
    return this.say({ t: 'hello', hello: { protocol: PROTOCOL, version, name, title: 'rookie', color: 0, token, at } });
  }

  /** La connexion tombe. */
  cut(): void {
    this.wire.closed();
  }

  all<T extends ServerMessage['t']>(t: T): Of<T>[] {
    return this.inbox.filter((m): m is Of<T> => m.t === t);
  }

  last<T extends ServerMessage['t']>(t: T): Of<T> | undefined {
    return this.all(t).at(-1);
  }

  /** Oublie ce qui a été reçu, pour n'observer que la suite. */
  forget(): this {
    this.inbox.length = 0;
    return this;
  }

  get id(): string {
    return this.last('welcome')!.clientId;
  }

  get token(): string {
    return this.last('welcome')!.token;
  }
}

export function newRelay(options: Partial<RelayOptions> = {}): { server: RelayServer; clock: ManualClock } {
  const clock = new ManualClock();
  let n = 0;
  const server = new RelayServer({ version: VERSION, secret: SECRET, name: 'Test', clock, newId: () => `id-${++n}`, newSeed: () => 42, ...options });
  return { server, clock };
}

/** Salon prêt : l'hôte puis les invités nommés, tous marqués prêts, dans des équipes de trois. */
export function openLobby(guests: string[], options: Partial<RelayOptions> = {}): { server: RelayServer; clock: ManualClock; host: RawClient; guests: RawClient[] } {
  const { server, clock } = newRelay(options);
  const host = new RawClient(server).hello('Hôte', SECRET);
  host.say({ t: 'lobby', action: { k: 'options', options: { teamSize: 3 } } });
  const list = guests.map((name) => new RawClient(server).hello(name).say({ t: 'lobby', action: { k: 'ready', ready: true } }));
  return { server, clock, host, guests: list };
}

/** Partie lancée et chargée par tout le monde. Sans invité, l'hôte affronte une IA. */
export function startGame(guests: string[], options: Partial<RelayOptions> = {}): ReturnType<typeof openLobby> {
  const g = openLobby(guests, options);
  if (guests.length === 0) g.host.say({ t: 'lobby', action: { k: 'slotKind', slot: 3, kind: 'ai' } });
  g.host.say({ t: 'start' });
  for (const c of [g.host, ...g.guests]) c.say({ t: 'loaded' });
  return g;
}

/* ───────────────────────── Réseau virtuel ───────────────────────── */

/**
 * Remplace le WebSocket du navigateur par un réseau en mémoire, avec latence et irrégularités. Le nom d'hôte de
 * l'adresse sert d'étiquette : « lea.test » désigne la liaison de Léa, que l'on peut couper ou débrancher.
 */
export class VirtualNet {
  latency = 1;
  jitter = 0;
  /** Liaisons débranchées : rien ne passe et personne n'est prévenu. */
  readonly unplugged = new Set<string>();
  readonly sockets: VirtualSocket[] = [];
  private seed = 1;

  /** Un relais, ou un serveur de jeu en ligne : ce qui reçoit les connexions. */
  constructor(readonly relay: () => { connect(link: Link, from: string): Wire } | null) {
    const net = this;
    vi.stubGlobal('WebSocket', class extends VirtualSocket {
      constructor(url: string) {
        super(net, new URL(url).hostname);
      }
    });
  }

  delay(): number {
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7fffffff;
    return this.latency + (this.seed / 0x7fffffff) * this.jitter;
  }

  /** Coupe net la liaison ouverte de ce joueur, des deux côtés. */
  cut(label: string): void {
    for (const s of this.sockets) if (s.label === label && s.readyState < 2) s.drop();
  }

  /** Le réseau tousse : ce que ce joueur devait recevoir attend, puis arrive d'un coup et dans l'ordre. */
  stall(label: string, ms: number): void {
    for (const s of this.sockets) if (s.label === label) s.hold(ms);
  }
}

export class VirtualSocket {
  static readonly OPEN = 1;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  private wire: Wire | null = null;
  /** Dernière arrivée prévue dans chaque sens : comme TCP, l'ordre est gardé. */
  private up = 0;
  private down = 0;

  constructor(private readonly net: VirtualNet, readonly label: string) {
    net.sockets.push(this);
    this.later('up', () => {
      const relay = net.relay();
      if (!relay || this.readyState !== 0) return this.fail();
      this.readyState = 1;
      this.wire = relay.connect({ send: (data) => this.later('down', () => this.onmessage?.({ data })), close: () => this.later('down', () => this.fail()) }, this.label);
      this.onopen?.();
    });
  }

  send(data: string): void {
    this.later('up', () => this.wire?.receive(data));
  }

  close(): void {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    this.later('up', () => this.wire?.closed());
  }

  drop(): void {
    this.wire?.closed();
    this.fail();
  }

  hold(ms: number): void {
    this.down = performance.now() + ms;
  }

  private fail(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }

  private later(way: 'up' | 'down', fn: () => void): void {
    if (this.net.unplugged.has(this.label)) return;
    this[way] = Math.max(this[way], performance.now() + this.net.delay());
    setTimeout(() => {
      if (!this.net.unplugged.has(this.label)) fn();
    }, this[way] - performance.now());
  }
}
