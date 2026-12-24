/**
 * Réseau local, côté natif : serveur WebSocket de la partie hébergée, annonces et découverte en UDP.
 * N'importe rien d'Electron, pour être testé avec Node seul.
 */
import { randomBytes } from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
// Le serveur relais n'est pas dans l'index du module réseau, qui est destiné à la page.
import { DISCOVERY_PORT, LAN_PORT, PROTOCOL, type LanBeacon, type LanGame } from '../src/net/protocol';
import { MAX_MESSAGE, MAX_SNAPSHOT, RelayServer, tidy, type Clock } from '../src/net/server';

const PORT_TRIES = 12;
const BEACON_MS = 1000;
/** Une partie qui ne s'annonce plus depuis ce temps disparaît de la liste. */
const GONE_MS = 4000;
/** Une partie vue par deux cartes garde sa première adresse tant qu'elle répond. */
const STICKY_MS = 2500;
const CARDS_MS = 5000;
const MAX_GAMES = 50;
const MAX_BEACON = 1024;
/** Données en attente vers un client qui ne lit plus, au-delà desquelles on le coupe. */
const MAX_BACKLOG = 32 * 1024 * 1024;
const GOODBYE_MS = 300;

/* ───────────────────────── Cartes réseau ───────────────────────── */

interface Card {
  name: string;
  address: string;
  internal: boolean;
  /** Adresse de diffusion de son sous-réseau, null pour un lien à deux (VPN). */
  broadcast: string | null;
}

export function broadcastOf(address: string, netmask: string): string | null {
  const a = address.split('.').map(Number);
  const m = netmask.split('.').map(Number);
  if (a.length !== 4 || m.length !== 4 || m[3]! >= 254) return null;
  return a.map((byte, i) => (byte & m[i]!) | (~m[i]! & 255)).join('.');
}

function cards(): Card[] {
  return Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    (list ?? []).filter((i) => i.family === 'IPv4').map(({ address, netmask, internal }) => ({ name, address, internal, broadcast: broadcastOf(address, netmask) })),
  );
}

/** Cartes créées par des logiciels : machines virtuelles, conteneurs, VPN. Une adresse valable, mais rarement la bonne. */
const VIRTUAL = /virtual|vmware|vbox|vethernet|hyper-v|wsl|docker|veth|^br-|tailscale|zerotier|hamachi|radmin|wireguard|nordlynx|vpn|\b(tap|tun|ppp)/i;

/** Adresses à donner aux amis, la plus utile d'abord. `routed` : celle que le système utilise pour sortir du PC. */
export function rankAddresses(list: readonly { name: string; address: string }[], routed: string | null): string[] {
  const cost = (c: { name: string; address: string }): number =>
    (VIRTUAL.test(c.name) ? 8 : 0) + (c.address.startsWith('169.254.') ? 4 : 0) + (c.address === routed ? 0 : 2) + (c.address.startsWith('192.168.') ? 0 : 1);
  return [...list].sort((a, b) => cost(a) - cost(b)).map((c) => c.address);
}

/** Demande au système quelle carte mène dehors. Connecter une socket UDP n'envoie rien. */
function routedAddress(): Promise<string | null> {
  return new Promise((resolve) => {
    const s = createSocket('udp4');
    const done = (address: string | null): void => {
      s.close();
      resolve(address);
    };
    s.once('error', () => done(null));
    s.connect(9, '192.0.2.1', () => done(s.address().address));
  });
}

export async function lanAddresses(): Promise<string[]> {
  return rankAddresses(cards().filter((c) => !c.internal), await routedAddress());
}

/* ───────────────────────── Annonces ───────────────────────── */

const QUERY = Buffer.from(JSON.stringify({ app: 'tapertou', who: true }));

function readDatagram(data: Buffer): Record<string, unknown> | null {
  if (data.length > MAX_BEACON) return null;
  try {
    const v = JSON.parse(data.toString('utf8')) as Record<string, unknown> | null;
    return v?.app === 'tapertou' ? v : null;
  } catch {
    return null;
  }
}

/** Relit une annonce venue du réseau : n'importe qui peut en envoyer. */
export function readBeacon(data: Buffer): LanBeacon | null {
  const v = readDatagram(data);
  const count = (n: unknown): number => (Number.isInteger(n) ? Math.min(99, Math.max(0, n as number)) : 0);
  const port = v?.port;
  if (!v || typeof v.id !== 'string' || !v.id || !Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) return null;
  return {
    app: 'tapertou', protocol: count(v.protocol), version: tidy(v.version, 20), id: tidy(v.id, 40), name: tidy(v.name, 40), host: tidy(v.host, 20),
    port: port as number, mode: tidy(v.mode, 20), players: count(v.players), max: count(v.max), inGame: v.inGame === true,
  };
}

/**
 * Parle à tout le réseau local, par chaque carte : avec une seule socket, Windows ne diffuserait que par l'une
 * d'elles, souvent celle d'une machine virtuelle. Les réponses reviennent sur la socket qui a parlé.
 */
class Radio {
  private readonly voices = new Map<string, { socket: Socket; targets: string[] }>();
  private checkedAt = -Infinity;

  constructor(private readonly port: number, private readonly onMessage: (data: Buffer, from: string) => void = () => {}) {}

  shout(data: Buffer): void {
    this.tune();
    for (const { socket, targets } of this.voices.values()) {
      // Une carte débranchée ou une diffusion interdite ne doit pas empêcher les autres : l'erreur est ignorée.
      for (const to of targets) socket.send(data, this.port, to, () => {});
    }
  }

  close(): void {
    for (const { socket } of this.voices.values()) socket.close();
    this.voices.clear();
  }

  /** Suit les cartes qui apparaissent et disparaissent (Wi-Fi rétabli, câble branché). */
  private tune(): void {
    if (performance.now() - this.checkedAt < CARDS_MS) return;
    this.checkedAt = performance.now();
    const now = new Map(cards().map((c) => [c.address, c]));
    for (const [address, { socket }] of this.voices) {
      if (now.has(address)) continue;
      socket.close();
      this.voices.delete(address);
    }
    for (const c of now.values()) {
      if (this.voices.has(c.address)) continue;
      const socket = createSocket('udp4');
      socket.on('error', () => this.drop(c.address, socket));
      socket.on('message', (data, from) => this.onMessage(data, from.address));
      socket.bind({ address: c.address, port: 0 }, () => socket.setBroadcast(true));
      // La carte interne permet à plusieurs jeux du même PC de se trouver, même sans réseau.
      const targets = c.internal ? ['127.0.0.1'] : ['255.255.255.255'];
      if (c.broadcast) targets.push(c.broadcast);
      this.voices.set(c.address, { socket, targets });
    }
  }

  private drop(address: string, socket: Socket): void {
    if (this.voices.get(address)?.socket !== socket) return;
    this.voices.delete(address);
    socket.close();
  }
}

/** Écoute le port commun. Partagé (reuseAddr) entre tous les jeux du PC ; s'il est pris, on s'en passe. */
function listenUdp(port: number, onMessage: (data: Buffer, from: { address: string; port: number }, socket: Socket) => void): Socket {
  const socket = createSocket({ type: 'udp4', reuseAddr: true });
  socket.on('error', () => {});
  socket.on('message', (data, from) => onMessage(data, from, socket));
  socket.bind(port);
  return socket;
}

/* ───────────────────────── Découverte ───────────────────────── */

/** Cherche les parties du réseau local et tient leur liste à jour. */
export class LanDiscovery {
  private readonly games = new Map<string, LanGame>();
  private readonly radio: Radio;
  private readonly ears: Socket;
  private readonly timer: ReturnType<typeof setInterval>;
  private shown = '[]';

  constructor(private readonly onGames: (games: LanGame[]) => void, port: number = DISCOVERY_PORT) {
    this.radio = new Radio(port, (data, from) => this.hear(data, from));
    this.ears = listenUdp(port, (data, from) => this.hear(data, from.address));
    this.radio.shout(QUERY);
    this.timer = setInterval(() => {
      for (const g of this.games.values()) if (performance.now() - g.seen > GONE_MS) this.games.delete(g.id);
      this.show();
      this.radio.shout(QUERY);
    }, BEACON_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.radio.close();
    this.ears.close();
  }

  private hear(data: Buffer, address: string): void {
    const b = readBeacon(data);
    if (!b) return;
    const known = this.games.get(b.id);
    if (!known && this.games.size >= MAX_GAMES) return;
    // Pas l'heure du PC : remise à l'heure, elle garderait des parties fantômes ou viderait la liste.
    const seen = performance.now();
    const keep = known && known.address !== address && seen - known.seen < STICKY_MS;
    this.games.set(b.id, { ...b, address: keep ? known.address : address, seen: keep ? known.seen : seen });
    this.show();
  }

  /** Prévient seulement quand quelque chose de visible a changé, pas à chaque annonce. */
  private show(): void {
    const list = [...this.games.values()];
    const visible = JSON.stringify(list.map(({ seen: _, ...g }) => g));
    if (visible === this.shown) return;
    this.shown = visible;
    this.onGames(list);
  }
}

/* ───────────────────────── Hébergement ───────────────────────── */

export interface HostOptions {
  /** Nom de la partie. */
  name: string;
  version: string;
  /** Pages autorisées à se connecter. Un site ouvert dans un navigateur du réseau n'en fait pas partie. */
  origins: readonly string[];
  /** La partie est terminée, par l'hôte ou par close(). */
  onClose?: () => void;
  port?: number;
  discoveryPort?: number;
  clock?: Clock;
}

/** Partie hébergée sur ce PC : le relais, son port WebSocket et ses annonces. */
export class LanHost {
  readonly secret = randomBytes(24).toString('base64url');
  private readonly id = randomBytes(8).toString('hex');
  private readonly relay: RelayServer;
  private readonly http: Server;
  private readonly sockets = new Set<WebSocket>();
  private radio: Radio | null = null;
  private ears: Socket | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private closing: Promise<void> | null = null;

  private constructor(private readonly options: HostOptions) {
    this.relay = new RelayServer({
      version: options.version, secret: this.secret, name: options.name, game: this.id, onEnd: () => void this.close(), ...(options.clock && { clock: options.clock }),
    });
    this.http = createServer((_, res) => res.writeHead(426).end());
    // Une erreur de socket tardive ne doit pas fermer le jeu.
    this.http.on('error', () => {});
    // Seul le jeu de l'hôte, sur ce PC, envoie des instantanés : les autres n'ont droit qu'à de petits messages.
    const local = new WebSocketServer({ noServer: true, maxPayload: MAX_SNAPSHOT });
    const guests = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE * 4 });
    this.http.on('upgrade', (req, socket, head) => {
      const { origin } = req.headers;
      if (origin && !options.origins.includes(origin)) return refuse(socket);
      const server = /^(::ffff:)?127\./.test(req.socket.remoteAddress ?? '') ? local : guests;
      server.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
    });
  }

  /** Ouvre le port et commence à s'annoncer. Rejette si aucun port n'est disponible. */
  static async open(options: HostOptions): Promise<LanHost> {
    const host = new LanHost(options);
    try {
      await listen(host.http, options.port ?? LAN_PORT);
    } catch (e) {
      host.relay.stop();
      throw e;
    }
    host.announce(options.discoveryPort ?? DISCOVERY_PORT);
    return host;
  }

  get port(): number {
    return (this.http.address() as AddressInfo).port;
  }

  /** Prévient les joueurs, puis ferme tout. */
  close(): Promise<void> {
    // Différé : arrêter le relais rappelle close(), qui doit alors déjà voir la fermeture en cours.
    this.closing ??= Promise.resolve().then(() => this.shut());
    return this.closing;
  }

  private async shut(): Promise<void> {
    clearInterval(this.timer);
    this.radio?.close();
    this.ears?.close();
    // Laisse partir les adieux avant de couper.
    const gone = Promise.all([...this.sockets].map((ws) => new Promise((r) => ws.once('close', r))));
    this.relay.stop();
    await Promise.race([gone, new Promise((r) => setTimeout(r, GOODBYE_MS))]);
    for (const ws of this.sockets) ws.terminate();
    this.http.close();
    this.options.onClose?.();
  }

  private accept(ws: WebSocket): void {
    this.sockets.add(ws);
    const peer = this.relay.connect({
      send: (data) => {
        if (ws.bufferedAmount > MAX_BACKLOG) ws.terminate();
        else if (ws.readyState === ws.OPEN) ws.send(data);
      },
      close: () => ws.close(),
    });
    ws.on('message', (data, binary) => peer.receive(binary ? null : data.toString()));
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      this.sockets.delete(ws);
      peer.closed();
    });
  }

  private announce(port: number): void {
    this.radio = new Radio(port);
    this.ears = listenUdp(port, (data, from, socket) => {
      const beacon = readDatagram(data)?.who === true && this.beacon();
      if (beacon) socket.send(beacon, from.port, from.address, () => {});
    });
    this.timer = setInterval(() => {
      const beacon = this.beacon();
      if (beacon) this.radio?.shout(beacon);
    }, BEACON_MS);
  }

  private beacon(): Buffer | null {
    const info = this.relay.info();
    if (!info) return null;
    const { version } = this.options;
    return Buffer.from(JSON.stringify({ app: 'tapertou', protocol: PROTOCOL, version, id: this.id, port: this.port, ...info } satisfies LanBeacon));
  }
}

/** Éconduit une page étrangère. Sans écouteur, celle qui raccroche pendant qu'on lui répond ferait tomber le processus principal. */
function refuse(socket: Duplex): void {
  socket.on('error', () => socket.destroy());
  socket.end('HTTP/1.1 403 Forbidden\r\n\r\n', () => socket.destroy());
}

/** Essaie le port voulu, les suivants, puis n'importe lequel : Windows en réserve parfois des plages entières. */
async function listen(server: Server, first: number): Promise<void> {
  const ports = [...Array.from({ length: PORT_TRIES }, (_, i) => first + i), 0];
  for (const port of ports) {
    const open = await new Promise<boolean>((resolve) => {
      const yes = (): void => {
        server.off('error', no);
        resolve(true);
      };
      const no = (): void => {
        server.off('listening', yes);
        resolve(false);
      };
      server.once('error', no).once('listening', yes).listen({ port, host: '0.0.0.0', exclusive: true });
    });
    if (open) return;
  }
  throw new Error('Aucun port disponible');
}
