import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameSession, LanConnection, OnlineAsk, SessionNotice } from '../../src/app/contracts';
import { connectOnline, onlineSeat, parseCode, parseServer, watchRooms, type LanError } from '../../src/net/client';
import type { OnlineGame } from '../../src/net/protocol';
import { Rooms } from '../../src/net/rooms';
import { createMatch, hashState, serialize, type PlayerCommand } from '../../src/sim/index';
import { VirtualNet } from './harness';

/** Temps virtuel : le vrai client, le vrai serveur de jeu et la vraie simulation, sans attendre. */
const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
async function until(test: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !test(); i++) await wait(20);
  expect(test()).toBe(true);
}

let rooms: Rooms;
let net: VirtualNet;
beforeEach(() => {
  vi.useFakeTimers();
  rooms = new Rooms();
  net = new VirtualNet(() => rooms);
  // Internet : 40 à 160 ms dans chaque sens, jamais deux fois pareil.
  net.latency = 40;
  net.jitter = 120;
});
afterEach(() => {
  rooms.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ORDERS: PlayerCommand[] = [
  { k: 'train', role: 'melee' }, { k: 'train', role: 'ranged' }, { k: 'upgradeMine' }, { k: 'evolve' }, { k: 'buildTurret', socket: 0, turret: 'gunner' },
  { k: 'power', slot: 0, x: 2100.5 }, { k: 'train', role: 'heavy' },
];

/** Un joueur, son écran et son onglet. */
class Player {
  conn!: LanConnection;
  session: GameSession | null = null;
  closed: string | null = null;
  readonly links: boolean[] = [];
  readonly notices: SessionNotice[] = [];
  readonly hashes = new Map<number, number>();
  /** Ce que garde l'onglet quand la page se recharge. */
  private readonly tab = new Map<string, string>();
  private loop: ReturnType<typeof setInterval> | undefined;

  constructor(readonly name: string) {}
  get label(): string {
    return `${this.name.toLowerCase()}.test`;
  }
  get tick(): number {
    return this.session!.state.tick;
  }

  async go(ask: OnlineAsk): Promise<this> {
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => this.tab.get(k) ?? null, setItem: (k: string, v: string) => void this.tab.set(k, v), removeItem: (k: string) => void this.tab.delete(k) });
    let c: LanConnection | undefined;
    void connectOnline(`wss://${this.label}/serveur`, ask, { name: this.name, title: 'rookie', color: 0 }).then((x) => (c = x));
    await until(() => c !== undefined);
    vi.stubGlobal('sessionStorage', undefined);
    this.conn = c!;
    c!.onClosed((why) => (this.closed = why));
    c!.onLink((up) => this.links.push(up));
    c!.onStart((s) => {
      this.session = s;
      s.onTick((state) => this.hashes.set(state.tick, hashState(state)));
      s.onNotice((n) => this.notices.push(n));
      clearInterval(this.loop);
      this.loop = setInterval(() => s.update(performance.now()), 16);
    });
    return this;
  }

  /** La page se ferme net : plus rien ne tourne, seul l'onglet garde sa place. */
  crash(): void {
    clearInterval(this.loop);
    (this.conn as unknown as { close(): void }).close();
    this.session?.leave();
    this.session = null;
    this.hashes.clear();
  }

  fidget(seed: number): void {
    let n = seed;
    setInterval(() => {
      n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
      this.session?.send(ORDERS[(n >> 8) % ORDERS.length]!);
    }, 410 + seed);
  }
}

async function lobby(...names: string[]): Promise<Player[]> {
  const host = await new Player('Zoe').go({ k: 'create', name: 'Essai', open: false });
  host.conn.act({ k: 'options', options: { teamSize: 2, pace: 'fast' } });
  const list = [host];
  for (const name of names) {
    const p = await new Player(name).go({ k: 'join', code: host.conn.code! });
    p.conn.act({ k: 'ready', ready: true });
    list.push(p);
  }
  await until(() => host.conn.lobby.slots.filter((s) => s.kind === 'human' && s.ready).length === list.length);
  return list;
}
async function match(...names: string[]): Promise<Player[]> {
  const list = await lobby(...names);
  list[0]!.conn.start();
  await until(() => list.every((p) => p.session && p.tick > 0));
  list.forEach((p, i) => p.fidget(5 + i));
  return list;
}

function expectSameGame(a: Player, b: Player, from = 0): void {
  const shared = [...a.hashes].filter(([tick]) => tick >= from && b.hashes.has(tick));
  expect(shared.length).toBeGreaterThan(20);
  for (const [tick, hash] of shared) if (b.hashes.get(tick) !== hash) expect.fail(`tick ${tick} différent entre ${a.name} et ${b.name}`);
}

describe('partie en ligne, de bout en bout', () => {
  it('se joue à l’identique chez tous, malgré Internet', async () => {
    const [zoe, lea, hugo] = (await match('Lea', 'Hugo')) as [Player, Player, Player];
    await wait(60_000);
    expect(zoe.tick).toBeGreaterThan(1150);
    expectSameGame(zoe, lea);
    expectSameGame(zoe, hugo);
    expect(zoe.session!.state.players.every((p) => p.stats.trained > 0)).toBe(true);
    for (const p of [zoe, lea, hugo]) expect(p.notices.filter((n) => n.k === 'pause' || n.k === 'resync')).toHaveLength(0);
  });

  it('attend l’hôte coupé, qui reprend où il en était', async () => {
    const [zoe, lea] = (await match('Lea')) as [Player, Player];
    await wait(10_000);
    net.cut(zoe.label);
    await wait(300);
    expect(lea.session!.paused).toBe(true);
    expect(zoe.session!.paused).toBe(true);
    await until(() => !lea.session!.paused && !zoe.session!.paused);
    const back = zoe.tick;
    await wait(8000);
    expect(zoe.tick).toBeGreaterThan(back + 120);
    expectSameGame(zoe, lea, back);
    expect(zoe.conn.isHost).toBe(true);
    expect(zoe.notices.some((n) => n.k === 'hostLost') || lea.notices.some((n) => n.k === 'hostLost')).toBe(false);
  });

  it('rend sa partie à qui a rechargé la page, même à l’hôte', async () => {
    const [zoe, lea] = (await match('Lea')) as [Player, Player];
    await wait(10_000);
    const { code } = zoe.conn;
    zoe.crash();
    net.cut(zoe.label);
    await wait(2000);
    await zoe.go({ k: 'join', code: code! });
    await until(() => zoe.session !== null && !lea.session!.paused);
    expect(zoe.conn.isHost).toBe(true);
    const back = zoe.tick;
    expect(back).toBeGreaterThan(150);
    await wait(8000);
    expectSameGame(zoe, lea, back + 1);
  });

  it('survit à une panne qui coupe tout le monde, dont un qui a tout oublié', async () => {
    const [zoe, lea] = (await match('Lea')) as [Player, Player];
    await wait(20_000);
    const { code } = zoe.conn;
    const before = lea.tick;
    zoe.crash();
    net.cut(zoe.label);
    net.unplugged.add(lea.label);
    await wait(12_000);
    // Zoé revient seule : personne ne peut lui donner la partie, elle la rejoue depuis le début.
    await zoe.go({ k: 'join', code: code! });
    await until(() => zoe.session !== null && zoe.tick >= before);
    net.unplugged.delete(lea.label);
    await until(() => !zoe.session!.paused && !lea.session!.paused);
    const back = Math.max(zoe.tick, lea.tick);
    await wait(8000);
    expect(zoe.tick).toBeGreaterThan(back + 120);
    expectSameGame(zoe, lea, back);
  });

  it('continue quand l’hôte s’en va : une IA prend sa base, un autre la main', async () => {
    const [zoe, lea, hugo] = (await match('Lea', 'Hugo')) as [Player, Player, Player];
    await wait(5000);
    const seat = zoe.session!.me;
    zoe.session!.leave();
    await until(() => lea.conn.isHost);
    await wait(8000);
    expect(lea.session!.paused).toBe(false);
    expect(lea.session!.state.players[seat]!.controller.kind).toBe('ai');
    expectSameGame(lea, hugo);
    lea.conn.backToLobby!();
    await until(() => lea.notices.at(-1)?.k === 'backToLobby' && hugo.notices.at(-1)?.k === 'backToLobby');
    expect(hugo.conn.lobby.hostId).toBe(lea.conn.clientId);
  });

  it('un hôte malveillant ne peut pas faire planter les autres avec un faux état', async () => {
    const good = JSON.parse(serialize(createMatch({ mode: 'skirmish', seed: 1, pace: 'fast', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null, players: [] }))) as object;
    const poisons = ['', 'null', '{', '{"players":"PWND","units":{"length":1000000000}}', JSON.stringify({ ...good, units: [{}] }), JSON.stringify({ ...good, players: null })];
    for (const poison of poisons) {
      const [zoe, lea] = (await match('Lea')) as [Player, Player];
      await wait(3000);
      const wire = zoe.conn as unknown as { send: (m: { t: string; state?: string }) => void };
      const send = wire.send.bind(zoe.conn);
      wire.send = (m) => send(m.t === 'snapshot' ? { ...m, state: poison } : m);
      lea.session!.state.rng ^= 0xbeef;
      await until(() => lea.notices.some((n) => n.k === 'hostLost'));
      // Son propre jeu est intact : elle peut finir seule.
      const alone = lea.session!.continueAlone!();
      const from = alone.state.tick;
      for (let i = 0; i < 100; i++) alone.update(i * 50);
      expect(alone.state.tick).toBeGreaterThan(from + 50);
      zoe.session!.leave();
      vi.clearAllTimers();
      rooms = new Rooms();
    }
  });

  it('au salon, un téléphone rangé une minute retrouve sa place', async () => {
    const [zoe, lea] = (await lobby('Lea')) as [Player, Player];
    net.unplugged.add(lea.label);
    await wait(60_000);
    expect(zoe.conn.lobby.slots.find((s) => s.name === 'Lea')).toMatchObject({ away: true, ready: false });
    expect([lea.closed, lea.links]).toEqual([null, [false]]);
    net.unplugged.delete(lea.label);
    await wait(12_000);
    expect(lea.links).toEqual([false, true]);
    expect(zoe.conn.lobby.slots.find((s) => s.name === 'Lea')).toMatchObject({ ready: true });
    zoe.conn.start();
    await until(() => zoe.session !== null && lea.session !== null && lea.tick > 20);
  });

  it('dit que la partie n’existe plus plutôt que d’insister', async () => {
    const [, lea] = (await lobby('Lea')) as [Player, Player];
    // Le serveur redémarre : il a tout oublié.
    const old = rooms;
    rooms = new Rooms();
    net.cut(lea.label);
    await until(() => lea.closed !== null);
    expect(lea.closed).toBe('noRoom');
    old.stop();
  });

  it('refuse un code inconnu, et réessaie seul la liste des parties', async () => {
    let why = '';
    void connectOnline('wss://x.test/s', { k: 'join', code: 'BBBBB' }, { name: 'X', title: '', color: 0 }).catch((e: LanError) => (why = e.reason));
    await until(() => why !== '');
    expect(why).toBe('noRoom');

    const seen: (OnlineGame[] | null)[] = [];
    const stop = watchRooms('wss://y.test/s', (g) => seen.push(g));
    await until(() => seen.length === 1);
    expect(seen).toEqual([[]]);
    await new Player('Zoe').go({ k: 'create', name: 'Pour tous', open: true });
    await until(() => seen.length === 2);
    expect(seen[1]).toMatchObject([{ name: 'Pour tous', host: 'Zoe' }]);
    net.cut('y.test');
    expect(seen[2]).toBeNull();
    await until(() => seen.length === 4);
    stop();
    await wait(20_000);
    expect(seen).toHaveLength(4);
  });
});

describe('codes et adresses', () => {
  it('reconnaît un code, même mal tapé, ou un lien d’invitation', () => {
    for (const t of ['BKTRM', 'bktrm', ' bk trm ', 'BK-TRM', 'https://loicdelaunay.com/tapertou/?partie=BKTRM', '?x=1&partie=bktrm']) expect(parseCode(t)).toBe('BKTRM');
    for (const t of ['', 'BKTR', 'BKTRMM', 'BATON', 'BKTR1', '192.168.1.20', '?partie=']) expect(parseCode(t)).toBeNull();
  });
  it('complète l’adresse d’un serveur', () => {
    expect(parseServer('jeu.exemple.fr/relais')).toBe('wss://jeu.exemple.fr/relais');
    expect(parseServer(' https://jeu.exemple.fr/relais/ ')).toBe('wss://jeu.exemple.fr/relais');
    expect(parseServer('wss://jeu.exemple.fr:8443')).toBe('wss://jeu.exemple.fr:8443');
    expect(parseServer('ws://localhost:8790')).toBe('ws://localhost:8790');
    for (const t of ['', '   ', 'ws://jeu.exemple.fr', 'http://jeu.exemple.fr', 'ftp://x', 'a b', 'wss://moi:secret@x.fr']) expect(parseServer(t)).toBeNull();
  });
  it('ne garde aucune place hors d’un navigateur', () => {
    expect(onlineSeat()).toBeNull();
  });
});
