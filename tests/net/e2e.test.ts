import { createSocket } from 'node:dgram';
import { connect, createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket as NodeSocket } from 'ws';
import { broadcastOf, LanDiscovery, LanHost, rankAddresses, readBeacon, type HostOptions } from '../../electron/lan';
import type { GameSession, LanConnection, SessionNotice } from '../../src/app/contracts';
import { connectLan } from '../../src/net/client';
import { PROTOCOL, type LanGame } from '../../src/net/protocol';
import type { Clock } from '../../src/net/server';
import { hashState, serialize } from '../../src/sim/index';

/** Vraies sockets, sur ce PC. La partie tourne en accéléré ; les délais d'une seconde et plus restent réels. */
const SPEED = 30;
const fast: Clock = {
  now: () => performance.now() * SPEED,
  after: (ms, fn) => {
    const id = setTimeout(fn, ms >= 1000 ? ms : ms / SPEED);
    return () => clearTimeout(id);
  },
};
const PORT = 48_100 + (process.pid % 400);
const UDP = PORT + 500;

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** L'heure vraie, même quand un essai truque celle du jeu. */
const now = performance.now.bind(performance);
async function until(test: () => boolean, ms = 8000): Promise<void> {
  const end = now() + ms;
  while (!test() && now() < end) await pause(5);
  expect(test()).toBe(true);
}

async function host(options: Partial<HostOptions> = {}): Promise<LanHost> {
  const h = await LanHost.open({ name: 'Essai', version: __APP_VERSION__, origins: ['app://game'], port: PORT, discoveryPort: UDP, clock: fast, ...options });
  cleanups.push(() => h.close());
  return h;
}

interface Player {
  conn: LanConnection;
  session: GameSession | null;
  notices: SessionNotice[];
  hashes: Map<number, number>;
}

async function join(address: string, name: string, secret?: string): Promise<Player> {
  const conn = await connectLan(address, { name, title: '', color: 0 }, secret);
  const p: Player = { conn, session: null, notices: [], hashes: new Map() };
  conn.onStart((s) => {
    p.session = s;
    s.onTick((state) => p.hashes.set(state.tick, hashState(state)));
    s.onNotice((n) => p.notices.push(n));
  });
  const loop = setInterval(() => p.session?.update(performance.now() * SPEED), 2);
  cleanups.push(() => clearInterval(loop), () => conn.leave());
  conn.act({ k: 'ready', ready: true });
  return p;
}

const lan = Object.values(networkInterfaces()).flat().find((i) => i?.family === 'IPv4' && !i.internal)?.address ?? '127.0.0.1';

describe('partie réelle sur ce PC', () => {
  it('trois joueurs, coupure brutale et retour, mêmes états à la fin', async () => {
    const h = await host();
    const boss = await join(`127.0.0.1:${h.port}`, 'Hôte', h.secret);
    boss.conn.act({ k: 'options', options: { teamSize: 2, pace: 'fast' } });
    await until(() => boss.conn.lobby.teamSize === 2);
    const [lea, hugo] = [await join(`${lan}:${h.port}`, 'Léa'), await join(`localhost:${h.port}`, 'Hugo')];
    const all = [boss, lea, hugo];
    expect(all.map((p) => p.conn.isHost)).toEqual([true, false, false]);
    await until(() => boss.conn.lobby.slots.filter((s) => s.kind === 'human' && s.ready).length === 3);
    boss.conn.start();
    await until(() => all.every((p) => (p.session?.state.tick ?? 0) > 60));
    for (const p of all) for (const role of ['melee', 'ranged'] as const) p.session!.send({ k: 'train', role }); // ce que paie l'or du départ, pour toutes les races
    await until(() => boss.session!.state.tick > 200);

    // Le câble de Léa : sa socket est détruite sans adieu, le jeu revient seul.
    (lea.conn as unknown as { ws: WebSocket }).ws.close();
    await until(() => lea.notices.some((n) => n.k === 'resync'));
    await until(() => boss.notices.some((n) => n.k === 'resume'));
    const back = lea.session!.state.tick;
    await until(() => boss.session!.state.tick > back + 400);

    await h.close();
    await until(() => all.every((p) => p.notices.some((n) => n.k === 'hostLost')));
    await until(() => all.every((p) => p.session!.state.tick === boss.session!.state.tick));
    expect(serialize(lea.session!.state)).toBe(serialize(boss.session!.state));
    expect(serialize(hugo.session!.state)).toBe(serialize(boss.session!.state));
    for (const [tick, hash] of boss.hashes) if (hugo.hashes.has(tick)) expect(hugo.hashes.get(tick)).toBe(hash);
    expect(boss.session!.state.players.every((p) => p.stats.trained === 2)).toBe(true);
    expect(boss.session!.state.players.every((p) => p.controller.kind === 'human')).toBe(true);
  });
});

describe('serveur', () => {
  it('passe au port suivant quand le sien est pris', async () => {
    const squatter = createServer().listen(PORT, '0.0.0.0');
    cleanups.push(() => squatter.close());
    await new Promise((r) => squatter.once('listening', r));
    expect((await host()).port).toBe(PORT + 1);
  });

  it('refuse les pages web étrangères et les messages démesurés', async () => {
    const h = await host();
    await join(`127.0.0.1:${h.port}`, 'Hôte', h.secret);
    const outcome = (origin?: string, first?: string | Buffer): Promise<string> =>
      new Promise((resolve) => {
        const ws = new NodeSocket(`ws://${lan}:${h.port}`, { ...(origin && { origin }) });
        ws.on('open', () => (first ? ws.send(first) : ws.close(1000, 'ok')));
        ws.on('error', () => resolve('refusé'));
        ws.on('close', (code) => resolve(String(code)));
      });
    expect(await outcome('https://exemple.fr')).toBe('refusé');
    expect(await outcome('app://game')).toBe('1000');
    expect(await outcome()).toBe('1000');
    expect(await outcome('app://game', Buffer.from([1, 2, 3]))).toBe('1005');
    expect(await outcome('app://game', 'x'.repeat(200_000))).toBe('1009');
    expect((await join(`127.0.0.1:${h.port}`, 'Léa')).conn.lobby.slots.filter((s) => s.kind === 'human')).toHaveLength(2);
  });

  it('survit à une page étrangère qui raccroche pendant qu’on l’éconduit', async () => {
    const h = await host();
    const crashes: unknown[] = [];
    const caught = (e: unknown): void => void crashes.push(e);
    // Vitest écoute lui aussi : le temps de l'essai, c'est à nous de voir passer les erreurs que personne ne rattrape.
    const others = process.listeners('uncaughtException');
    process.removeAllListeners('uncaughtException').on('uncaughtException', caught);
    const knock = 'GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nOrigin: https://exemple.fr\r\n\r\n';
    for (let i = 0; i < 20; i++) {
      await new Promise<void>((done) => {
        const s = connect(h.port, '127.0.0.1', () => {
          s.write(knock);
          setImmediate(() => s.resetAndDestroy());
        });
        s.on('error', () => {}).on('close', () => done());
      });
    }
    await pause(50);
    process.removeAllListeners('uncaughtException');
    for (const listener of others) process.on('uncaughtException', listener);
    expect(crashes).toEqual([]);
    expect((await join(`127.0.0.1:${h.port}`, 'Hôte', h.secret)).conn.isHost).toBe(true);
  });

  it('s’arrête quand l’hôte quitte le salon, et libère le port', async () => {
    let closed = 0;
    const h = await host({ onClose: () => closed++ });
    const boss = await join(`127.0.0.1:${h.port}`, 'Hôte', h.secret);
    const lea = await join(`127.0.0.1:${h.port}`, 'Léa');
    let reason = '';
    lea.conn.onClosed((r) => (reason = r));
    boss.conn.leave();
    await until(() => closed === 1);
    expect(reason).toBe('closed');
    await h.close();
    expect(closed).toBe(1);
    expect((await host()).port).toBe(PORT);
  });
});

describe('découverte', () => {
  const search = (): { games: LanGame[]; stop: () => void } => {
    const found = { games: [] as LanGame[], stop: () => {} };
    const d = new LanDiscovery((g) => (found.games = g), UDP);
    let done = false;
    found.stop = () => {
      if (!done) d.stop();
      done = true;
    };
    cleanups.push(found.stop);
    return found;
  };

  it('plusieurs jeux du même PC voient la partie, la suivent et la voient disparaître', async () => {
    const [a, b] = [search(), search()];
    const h = await host();
    await pause(1200);
    // Tant que l'hôte n'est pas entré dans son salon, il n'y a rien à rejoindre.
    expect(a.games).toEqual([]);
    await join(`127.0.0.1:${h.port}`, 'Hôte', h.secret);
    await until(() => a.games.length === 1 && b.games.length === 1);
    const game = a.games[0]!;
    expect(game).toMatchObject({ app: 'tapertou', version: __APP_VERSION__, name: 'Essai', host: 'Hôte', port: h.port, players: 1, max: 2, inGame: false });
    // L'adresse annoncée est bien celle où l'on peut se connecter.
    await join(`${game.address}:${game.port}`, 'Léa');
    await until(() => a.games[0]?.players === 2);
    // Un nouveau venu n'attend pas la prochaine annonce : il demande.
    const late = search();
    await until(() => late.games.length === 1, 900);
    b.stop();
    await h.close();
    // Deux secondes de silence ne suffisent pas, cinq oui. L'heure du PC, elle, peut bien reculer d'un an.
    const closed = now();
    let ahead = 2000;
    vi.spyOn(performance, 'now').mockImplementation(() => closed + ahead);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 365 * 86_400_000);
    cleanups.push(() => vi.restoreAllMocks());
    await pause(1100);
    expect(a.games).toHaveLength(1);
    ahead = 5000;
    await until(() => a.games.length === 0, 1500);
    expect(b.games).toHaveLength(1);
  });

  it('ignore les annonces trafiquées et borne la liste', async () => {
    const found = search();
    const socket = createSocket('udp4');
    cleanups.push(() => socket.close());
    const send = (v: unknown): void => socket.send(typeof v === 'string' ? v : JSON.stringify(v), UDP, '127.0.0.1');
    const good = { app: 'tapertou', protocol: PROTOCOL, version: '1', id: 'g', name: 'Vraie', host: 'X', port: 5000, mode: 'skirmish', players: 1, max: 2, inGame: false };
    for (const bad of ['{{{', 'null', '[]', { ...good, app: 'autre' }, { ...good, port: 0 }, { ...good, port: 'x' }, { ...good, id: '' }, 'x'.repeat(3000)]) send(bad);
    for (let i = 0; i < 80; i++) send({ ...good, id: `g${i}`, name: `\u202eN${'x'.repeat(60)}`, players: 1e9 });
    await until(() => found.games.length >= 50);
    await pause(50);
    expect(found.games).toHaveLength(50);
    expect(found.games[0]!.name).toBe(`N${'x'.repeat(39)}`);
    expect(found.games[0]!.players).toBe(99);
  });

  it('lit une annonce normale et refuse le reste', () => {
    expect(readBeacon(Buffer.from('{"app":"tapertou","id":"a","port":47800}'))).toMatchObject({ id: 'a', port: 47800, name: '', inGame: false });
    expect(readBeacon(Buffer.from('{"app":"tapertou","who":true}'))).toBeNull();
  });
});

describe('adresses', () => {
  it('met en premier celle qui sert vraiment', () => {
    const list = [
      { name: 'vEthernet (WSL)', address: '172.20.0.1' }, { name: 'VirtualBox Host-Only Network', address: '192.168.56.1' }, { name: 'Ethernet 2', address: '169.254.3.4' },
      { name: 'Tailscale', address: '100.100.1.2' }, { name: 'Wi-Fi', address: '192.168.1.20' }, { name: 'Ethernet', address: '10.0.0.5' },
    ];
    expect(rankAddresses(list, '10.0.0.5').slice(0, 3)).toEqual(['10.0.0.5', '192.168.1.20', '169.254.3.4']);
    expect(rankAddresses(list, null)[0]).toBe('192.168.1.20');
    expect(rankAddresses(list, '100.100.1.2')[0]).toBe('192.168.1.20');
  });

  it('calcule l’adresse de diffusion', () => {
    expect(broadcastOf('192.168.1.20', '255.255.255.0')).toBe('192.168.1.255');
    expect(broadcastOf('10.4.7.9', '255.255.252.0')).toBe('10.4.7.255');
    expect(broadcastOf('172.16.5.4', '255.240.0.0')).toBe('172.31.255.255');
    expect(broadcastOf('100.100.1.2', '255.255.255.255')).toBeNull();
  });
});
