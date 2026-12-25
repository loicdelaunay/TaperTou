/**
 * Serveur de jeu en ligne de TaperTou : les parties s'y ouvrent avec un code, et il relaie les ordres des joueurs.
 *
 *   node tapertou-server.mjs [--port 8790] [--host 127.0.0.1] [--origin https://mon-site.fr]... [--data DOSSIER]
 *
 * Il se place derrière nginx, qui apporte le chiffrement (voir deploy/server/README.md). Un seul fichier, aucune dépendance. Les parties
 * n'écrivent rien. Les comptes des joueurs vont dans DOSSIER, ou dans celui que prête systemd ; sans dossier, il n'y a pas de comptes.
 * Construit par « npm run build:server ».
 */
import { createServer, type IncomingMessage } from 'node:http';
import { isIPv6 } from 'node:net';
import type { Duplex } from 'node:stream';
import { parseArgs } from 'node:util';
import { WebSocketServer, type WebSocket } from 'ws';
import { PROTOCOL } from '../src/net/protocol';
import { Rooms, type RoomsOptions } from '../src/net/rooms';
import { Accounts } from './accounts';
import { Files } from './files';

/** Un instantané de partie pèse 100 à 200 Ko. */
const MAX_PAYLOAD = 1024 * 1024;
/** Données en attente vers un joueur qui ne lit plus, au-delà desquelles on le coupe : il reviendra. Une partie rejouée depuis le début passe. */
const MAX_BACKLOG = 2.5 * 1024 * 1024;
/** Et vers tous à la fois : des centaines de joueurs qui ne lisent pas rempliraient la mémoire du service. Les plus en retard sortent. */
const MAX_WAITING = 48 * 1024 * 1024;
/** Réveille les liaisons silencieuses : sans cela, un routeur ou nginx finirait par les couper, et une liaison morte resterait comptée. */
const HEARTBEAT_MS = 25_000;
const GOODBYE_MS = 500;
/** La page du jeu installé. */
const GAME = 'app://game';

export interface ServerOptions extends RoomsOptions {
  port: number;
  host?: string;
  /** Sites autorisés, en plus de celui qui porte ce serveur et du jeu installé. */
  origins?: readonly string[];
}

export interface Server {
  readonly port: number;
  readonly rooms: Rooms;
  close(): Promise<void>;
}

/** D'où vient cette connexion. Derrière nginx, c'est lui qui le dit ; de quelqu'un d'autre, cet en-tête ne vaut rien. */
export function sourceOf(req: Pick<IncomingMessage, 'headers' | 'socket'>): string {
  const direct = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const told = req.headers['x-real-ip'];
  const ip = (direct === '127.0.0.1' || direct === '::1') && typeof told === 'string' ? told.trim().replace(/^::ffff:/i, '') : direct;
  // Un abonné reçoit tout un bloc d'adresses IPv6 : c'est le bloc qui le désigne.
  return isIPv6(ip) ? prefix64(ip) : ip;
}
function prefix64(ip: string): string {
  const [head = '', tail] = ip.split('::');
  const left = head.split(':').filter(Boolean);
  const right = (tail ?? '').split(':').filter(Boolean);
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((x) => x.toLowerCase().replace(/^0+(?=.)/, '')).join(':');
}

/** Un autre site ne doit pas pouvoir faire jouer ses visiteurs ici. Un programme sans page n'a pas d'origine : rien à lui interdire. */
export function welcome(origin: string | undefined, host: string | undefined, allowed: readonly string[]): boolean {
  if (!origin || origin === GAME || allowed.includes(origin)) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function startServer({ port, host = '127.0.0.1', origins = [], ...options }: ServerOptions): Promise<Server> {
  const rooms = new Rooms(options);
  const http = createServer((req, res) => {
    // De quoi vérifier, avec un simple navigateur, que le serveur tourne et qu'il parle la même langue que le jeu.
    const body = JSON.stringify({ tapertou: 'serveur de jeu en ligne', version: __APP_VERSION__, protocol: PROTOCOL, accounts: options.accounts !== undefined, ...rooms.stats });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  http.headersTimeout = 10_000;
  http.requestTimeout = 10_000;
  http.on('clientError', (_, socket) => socket.destroy());

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD, perMessageDeflate: false });
  const awake = new WeakSet<WebSocket>();
  http.on('upgrade', (req, socket, head) => {
    if (!welcome(req.headers.origin, req.headers.host, origins)) return refuse(socket);
    const from = sourceOf(req);
    wss.handleUpgrade(req, socket, head, (ws) => {
      const wire = rooms.connect({
        send: (data) => {
          if (ws.bufferedAmount > MAX_BACKLOG) ws.terminate();
          else if (ws.readyState === ws.OPEN) ws.send(data);
        },
        close: () => {
          ws.close();
          // Qui ne répond pas à un au revoir n'a pas à garder une place.
          setTimeout(() => ws.terminate(), GOODBYE_MS * 4).unref();
        },
      }, from);
      awake.add(ws);
      ws.on('pong', () => awake.add(ws));
      ws.on('message', (data, binary) => {
        awake.add(ws);
        wire.receive(binary ? null : data.toString());
      });
      ws.on('error', () => ws.terminate());
      ws.on('close', () => wire.closed());
    });
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!awake.delete(ws)) ws.terminate();
      else ws.ping();
    }
  }, HEARTBEAT_MS);

  const relief = setInterval(() => {
    let waiting = 0;
    for (const ws of wss.clients) waiting += ws.bufferedAmount;
    if (waiting <= MAX_WAITING) return;
    for (const ws of [...wss.clients].sort((a, b) => b.bufferedAmount - a.bufferedAmount)) {
      if (waiting <= MAX_WAITING / 2) break;
      waiting -= ws.bufferedAmount;
      ws.terminate();
    }
  }, 1000);

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen({ port, host }, () => {
      http.off('error', reject);
      resolve();
    });
  });
  http.on('error', (e) => console.error(e.message));
  const at = http.address();
  return {
    rooms,
    port: typeof at === 'object' && at ? at.port : port,
    close: async () => {
      clearInterval(heartbeat);
      clearInterval(relief);
      http.close();
      rooms.stop();
      // Laisse partir les adieux avant de couper.
      await new Promise((r) => setTimeout(r, wss.clients.size > 0 ? GOODBYE_MS : 0));
      for (const ws of wss.clients) ws.terminate();
    },
  };
}

function refuse(socket: Duplex): void {
  socket.on('error', () => socket.destroy());
  socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n', () => socket.destroy());
}

/** Un dossier inutilisable n'empêche pas de jouer : le serveur ouvre sans comptes, et le dit. */
function openFiles(dir: string): Files | null {
  try {
    return new Files(dir);
  } catch (e) {
    console.error(`Comptes fermés, dossier inutilisable : ${(e as Error).message}`);
    return null;
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { port: { type: 'string', default: '8790' }, host: { type: 'string', default: '127.0.0.1' }, origin: { type: 'string', multiple: true, default: [] },
      data: { type: 'string', default: process.env.STATE_DIRECTORY ?? '' },
    },
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`Port impossible : ${values.port}`);
  const store = values.data ? openFiles(values.data) : null;
  const server = await startServer({ port, host: values.host, origins: values.origin, ...(store && { accounts: new Accounts({ store }) }) });
  console.log(`TaperTou ${__APP_VERSION__}, serveur de jeu en ligne (protocole ${PROTOCOL}) : ${values.host}:${server.port}, ${store ? `${store.size} compte(s)` : 'sans comptes'}`);
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      const { rooms, players } = server.rooms.stats;
      console.log(`Arrêt : ${rooms} partie(s), ${players} joueur(s) relié(s).`);
      void server.close().then(() => process.exit(0));
    });
  }
}

if (__SERVER_MAIN__) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
