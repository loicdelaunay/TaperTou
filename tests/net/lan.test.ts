import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameSession, LanConnection, SessionNotice } from '../../src/app/contracts';
import { LocalSession } from '../../src/app/local-session';
import { connectLan, parseAddress, seatKept, type LanError } from '../../src/net/client';
import { LanSession, type Frame } from '../../src/net/lan-session';
import { HASH_EVERY, type ClientMessage } from '../../src/net/protocol';
import { RelayServer } from '../../src/net/server';
import { createMatch, hashState, serialize, step, type MatchConfig, type PlayerCommand, type SimEvent } from '../../src/sim/index';
import { SECRET, VirtualNet } from './harness';

/** Temps virtuel : le vrai client, le vrai relais et la vraie simulation, sans attendre. */
const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

/** Fait passer le temps jusqu'à ce que ce soit vrai. */
async function until(test: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !test(); i++) await wait(20);
  expect(test()).toBe(true);
}

let relay: RelayServer;
let net: VirtualNet;

beforeEach(() => {
  vi.useFakeTimers();
  relay = new RelayServer({ version: __APP_VERSION__, secret: SECRET, name: 'Test', game: 'partie-1', newSeed: () => 7 });
  net = new VirtualNet(() => relay);
});
afterEach(() => {
  relay.stop();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ORDERS: PlayerCommand[] = [
  { k: 'train', role: 'melee' }, { k: 'train', role: 'ranged' }, { k: 'train', role: 'heavy' }, { k: 'train', role: 'fast' }, { k: 'train', role: 'champion' },
  { k: 'upgradeMine' }, { k: 'evolve' }, { k: 'buildTurret', socket: 0, turret: 'gunner' }, { k: 'upgradeWall' }, { k: 'power', slot: 0, x: 2100.5 },
  { k: 'giveGold', to: 0, amount: 12.5 }, { k: 'ping', x: 900, kind: 'attack' }, { k: 'cancel', index: 0 },
];

/** Un joueur : sa connexion, sa boucle d'affichage et ce qu'il a vu passer. */
class Gamer {
  conn!: LanConnection;
  session!: GameSession;
  closed: string | null = null;
  readonly notices: SessionNotice[] = [];
  readonly hashes = new Map<number, number>();
  private loop: ReturnType<typeof setInterval> | undefined;

  constructor(readonly name: string, private readonly fps = 60) {}

  get label(): string {
    return `${this.name.toLowerCase()}.test`;
  }

  async join(secret?: string): Promise<this> {
    void connectLan(this.label, { name: this.name, title: 'rookie', color: 0 }, secret).then((c) => (this.conn = c));
    await until(() => this.conn !== undefined);
    this.conn.onStart((s) => this.play(s));
    this.conn.onClosed((reason) => (this.closed = reason));
    this.conn.act({ k: 'ready', ready: true });
    return this;
  }

  play(s: GameSession): void {
    this.session = s;
    s.onTick((state) => this.hashes.set(state.tick, hashState(state)));
    s.onNotice((n) => this.notices.push(n));
    this.show();
  }

  /** (Re)démarre la boucle d'affichage. */
  show(): void {
    this.hide();
    this.loop = setInterval(() => this.session.update(performance.now()), 1000 / this.fps);
  }

  hide(): void {
    clearInterval(this.loop);
  }

  /** Donne un ordre au hasard de temps en temps. */
  fidget(seed: number): void {
    let n = seed;
    setInterval(() => {
      n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
      this.session.send(ORDERS[(n >> 8) % ORDERS.length]!);
    }, 370 + seed);
  }

  saw(k: SessionNotice['k']): number {
    return this.notices.filter((n) => n.k === k).length;
  }

  get tick(): number {
    return this.session.state.tick;
  }
}

async function party(...names: string[]): Promise<Gamer[]> {
  const host = await new Gamer('Hote').join(SECRET);
  host.conn.act({ k: 'options', options: { teamSize: 2, pace: 'fast' } });
  const list = [host];
  // Chacun affiche à son rythme : la simulation ne doit pas en dépendre.
  for (const [i, name] of names.entries()) list.push(await new Gamer(name, [30, 144][i % 2]).join());
  await until(() => host.conn.lobby.slots.filter((s) => s.kind === 'human' && s.ready).length === list.length);
  host.conn.start();
  await until(() => list.every((g) => g.session && g.tick > 0));
  return list;
}

/** Chaque tick vu par deux joueurs doit être identique chez les deux. */
function expectSameGame(a: Gamer, b: Gamer, from = 0): void {
  let shared = 0;
  for (const [tick, hash] of a.hashes) {
    if (tick < from || !b.hashes.has(tick)) continue;
    shared++;
    if (b.hashes.get(tick) !== hash) expect.fail(`tick ${tick} différent entre ${a.name} et ${b.name}`);
  }
  expect(shared).toBeGreaterThan(20);
}

describe('partie à trois', () => {
  it('se déroule à l’identique partout, malgré la latence et les irrégularités', async () => {
    net.latency = 15;
    net.jitter = 90;
    const all = await party('Lea', 'Hugo');
    all.forEach((g, i) => g.fidget(11 + i));
    await wait(150_000);
    // Le relais s'arrête : chacun finit les ticks déjà reçus, donc tout le monde s'arrête au même.
    relay.stop();
    await wait(3000);
    const [host, lea, hugo] = all as [Gamer, Gamer, Gamer];
    expect(host.tick).toBeGreaterThan(2950);
    expect(lea.tick).toBe(host.tick);
    expect(hugo.tick).toBe(host.tick);
    expectSameGame(host, lea);
    expectSameGame(host, hugo);
    expect(serialize(lea.session.state)).toBe(serialize(host.session.state));
    expect(serialize(hugo.session.state)).toBe(serialize(host.session.state));
    for (const g of all) expect([g.saw('resync'), g.saw('pause')]).toEqual([0, 0]);
    // Les ordres ont bien compté : ce n'est pas une partie vide.
    expect(host.session.state.players.every((p) => p.stats.trained > 0)).toBe(true);
  });

  it('répare un état corrompu sans interrompre les autres', async () => {
    const [host, lea, hugo] = (await party('Lea', 'Hugo')) as [Gamer, Gamer, Gamer];
    [host, lea, hugo].forEach((g, i) => g.fidget(3 + i));
    await wait(20_000);
    const root = lea.session.state;
    root.players[0]!.gold += 500;
    root.rng ^= 0xbeef;
    const at = lea.tick;
    await wait(HASH_EVERY * 50 + 500);
    expect(lea.saw('resync')).toBe(1);
    expect(lea.session.state).toBe(root);
    const healed = lea.tick;
    expect(healed - at).toBeGreaterThan(HASH_EVERY / 2);
    await wait(20_000);
    expectSameGame(host, lea, healed);
    expectSameGame(host, hugo);
    for (const g of [host, hugo]) expect([g.saw('resync'), g.saw('pause')]).toEqual([0, 0]);
    expect(lea.saw('resync')).toBe(1);
  });

  it('ramène seul un joueur dont la liaison tombe', async () => {
    const [host, lea, hugo] = (await party('Lea', 'Hugo')) as [Gamer, Gamer, Gamer];
    [host, lea, hugo].forEach((g, i) => g.fidget(3 + i));
    await wait(10_000);
    const sameSession = lea.session;
    net.cut(lea.label);
    await wait(1);
    expect(lea.notices.at(-1)).toMatchObject({ k: 'pause', player: lea.session.me, name: 'Lea', seconds: 60 });
    expect(lea.session.paused).toBe(true);
    await wait(3000);
    expect(lea.session).toBe(sameSession);
    expect(lea.session.paused).toBe(false);
    expect(host.saw('pause')).toBeGreaterThan(0);
    expect(host.saw('resume')).toBe(1);
    const back = lea.tick;
    await wait(10_000);
    expectSameGame(host, lea, back);
    expectSameGame(host, hugo);
    expect(host.session.state.players.every((p) => p.controller.kind === 'human')).toBe(true);
    expect(host.tick - lea.tick).toBeLessThan(6);
  });

  it('confie un joueur débranché à une IA, et lui rend sa place s’il revient', async () => {
    const [host, lea, hugo] = (await party('Lea', 'Hugo')) as [Gamer, Gamer, Gamer];
    await wait(5000);
    net.unplugged.add(lea.label);
    await wait(12_000);
    expect(host.session.paused).toBe(true);
    expect(lea.notices.at(-1)).toMatchObject({ k: 'pause', player: lea.session.me });
    // Les deux autres ne veulent plus attendre.
    host.session.skipWait();
    hugo.session.skipWait();
    await wait(3000);
    const seat = lea.session.me;
    expect(host.session.paused).toBe(false);
    expect(host.session.state.players[seat]!.controller.kind).toBe('ai');
    net.unplugged.delete(lea.label);
    await wait(8000);
    // La partie était encore dans sa mémoire : la suite a suffi, sans instantané de l'hôte.
    expect(lea.saw('resync')).toBe(0);
    expect(lea.saw('resume')).toBe(1);
    expect(host.session.state.players[seat]!.controller.kind).toBe('human');
    expect(lea.session.state.players[seat]!.controller.kind).toBe('human');
    const back = lea.tick;
    await wait(5000);
    expectSameGame(host, lea, back);
  });

  it('propose de continuer seul quand la liaison ne revient pas', async () => {
    const [host, lea] = (await party('Lea', 'Hugo')) as [Gamer, Gamer];
    await wait(5000);
    net.unplugged.add(lea.label);
    await wait(60_000);
    expect(lea.saw('hostLost')).toBe(0);
    await wait(10_000);
    expect(lea.saw('hostLost')).toBe(1);
    expect(lea.closed).toBeNull();
    // De l'autre côté, le délai est passé aussi : une IA a pris la place.
    expect(host.session.state.players[lea.session.me]!.controller.kind).toBe('ai');
  });
});

describe('disparition de l’hôte', () => {
  // Le joueur peut cliquer à n'importe quel moment d'une tentative de connexion, qui dure jusqu'à quatre secondes.
  it.each([50, 900, 1500, 2600, 4300])('laisse renoncer %i ms après la coupure, sans que le décompte revienne par-dessus', async (after) => {
    const lea = (await party('Lea', 'Hugo'))[1]!;
    await wait(3000);
    net.unplugged.add(lea.label);
    await wait(5500);
    await until(() => lea.notices.at(-1)?.k === 'pause');
    await wait(after);
    lea.session.skipWait();
    expect(lea.notices.at(-1)).toEqual({ k: 'hostLost' });
    await wait(8000);
    expect(lea.notices.at(-1)).toEqual({ k: 'hostLost' });
  });

  it('permet de poursuivre la même partie contre des IA', async () => {
    const [host, lea, hugo] = (await party('Lea', 'Hugo')) as [Gamer, Gamer, Gamer];
    await wait(10_000);
    host.session.leave();
    await wait(500);
    expect(lea.saw('hostLost')).toBe(1);
    expect(hugo.saw('hostLost')).toBe(1);
    const { state, me, config } = lea.session;
    const { tick } = state;
    const alone = lea.session.continueAlone!();
    expect(alone).toBeInstanceOf(LocalSession);
    expect([alone.state, alone.me, alone.config]).toEqual([state, me, config]);
    for (let t = 0; t <= 5000; t += 16) alone.update(t);
    expect(alone.state.tick - tick).toBeGreaterThan(95);
    expect(alone.state.players.map((p) => p.controller.kind)).toEqual(alone.state.players.map((p) => (p.id === me ? 'human' : 'ai')));
  });

  it('se signale par onClosed au salon', async () => {
    const host = await new Gamer('Hote').join(SECRET);
    const lea = await new Gamer('Lea').join();
    expect([host.conn.isHost, lea.conn.isHost]).toEqual([true, false]);
    host.conn.leave();
    await wait(100);
    expect(lea.closed).toBe('closed');
    // Un abonné en retard l'apprend aussi.
    let late: string | null = null;
    lea.conn.onClosed((r) => (late = r));
    expect(late).toBe('closed');
  });
});

describe('fin de partie', () => {
  it('ramène tout le monde au salon, prêt pour une revanche', async () => {
    const [host, lea] = (await party('Lea')) as [Gamer, Gamer];
    await wait(3000);
    host.session.send({ k: 'surrender' });
    await wait(1000);
    expect(lea.session.state.winner).toBe(1);
    // Léa a quitté l'écran de fin : elle reste au salon.
    lea.session.leave();
    await wait(3000);
    expect(lea.closed).toBeNull();
    let lobbies = 0;
    lea.conn.onLobby(() => lobbies++);
    host.conn.backToLobby!();
    await wait(100);
    expect(host.saw('backToLobby')).toBe(1);
    expect(lobbies).toBe(1);
    const previous = lea.session;
    lea.conn.act({ k: 'ready', ready: true });
    await wait(50);
    host.conn.start();
    await wait(3000);
    expect(lea.session).not.toBe(previous);
    expect(lea.tick).toBeGreaterThan(40);
    expectSameGame(host, lea, 1);
  });

  it('se laisse voir jusqu’au bout par un joueur en retard, même si l’hôte a déjà rouvert le salon', async () => {
    const [host, lea] = (await party('Lea')) as [Gamer, Gamer];
    await wait(3000);
    net.stall(lea.label, 5000);
    host.session.send({ k: 'surrender' });
    await wait(4000);
    expect([host.session.state.winner, lea.session.state.winner]).toEqual([1, null]);
    host.session.leave();
    host.conn.backToLobby!();
    // Tout arrive d'un coup : la fin de la partie, et le salon juste derrière.
    await wait(4000);
    expect(lea.session.state.winner).toBe(1);
    expect(lea.saw('backToLobby')).toBe(1);
    expectSameGame(host, lea);
    expect(lea.closed).toBeNull();
    const previous = lea.session;
    lea.conn.act({ k: 'ready', ready: true });
    await wait(50);
    host.conn.start();
    await wait(3000);
    expect(lea.session).not.toBe(previous);
    expectSameGame(host, lea, 1);
  });

  it('ne met pas la fin de partie en pause quand quelqu’un part', async () => {
    const [host, lea, hugo] = (await party('Lea', 'Hugo')) as [Gamer, Gamer, Gamer];
    await wait(2000);
    lea.session.send({ k: 'surrender' });
    await wait(3000);
    expect(host.session.state.winner).toBe(0);
    net.cut(hugo.label);
    net.unplugged.add(hugo.label);
    await wait(3000);
    expect(host.saw('pause')).toBe(0);
    // Hugo revient sans que son écran de fin s'en aperçoive.
    net.unplugged.delete(hugo.label);
    await wait(8000);
    expect(hugo.saw('pause')).toBe(0);
    expect(hugo.closed).toBeNull();
    host.conn.backToLobby!();
    await wait(100);
    expect(hugo.saw('backToLobby')).toBe(1);
  });
});

describe('survie à plusieurs', () => {
  it('se joue côte à côte contre la même horde', async () => {
    const host = await new Gamer('Hote').join(SECRET);
    host.conn.act({ k: 'options', options: { mode: 'survival', teamSize: 2 } });
    const lea = await new Gamer('Lea').join();
    await until(() => host.conn.lobby.slots.filter((s) => s.kind === 'human' && s.ready).length === 2);
    host.conn.start();
    await until(() => Boolean(host.session && lea.session));
    [host, lea].forEach((g, i) => g.fidget(21 + i));
    await wait(40_000);
    expect([host.session.me, lea.session.me]).toEqual([0, 1]);
    const { players } = lea.session.config;
    expect(players.map((p) => p.team)).toEqual([0, 0, 1]);
    expect(lea.session.state.survival).not.toBeNull();
    expectSameGame(host, lea);
    // La horde reste la horde quand on continue seul.
    host.conn.leave();
    await until(() => lea.saw('hostLost') === 1);
    const alone = lea.session.continueAlone!();
    for (let t = 0; t < 500; t += 16) alone.update(t);
    expect(alone.state.players.map((p) => p.controller.kind)).toEqual(['ai', 'human', 'horde']);
  });
});

describe('reprise après un plantage', () => {
  it('rend sa place au joueur, même si l’adresse de l’hôte a changé, et la liste des parties le sait', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k),
    });
    const [host, lea] = (await party('Lea')) as [Gamer, Gamer];
    await wait(5000);
    // Le jeu de Léa disparaît : plus de boucle, plus de liaison, et une nouvelle instance se connecte.
    const { me } = lea.session;
    lea.hide();
    net.cut(lea.label);
    lea.conn.leave();
    // L'annonce de cette partie reste ouverte à Léa ; une autre partie commencée, non.
    expect(seatKept('partie-1')).toBe(true);
    expect(seatKept('partie-2')).toBe(false);
    const again = await new Gamer('Lea-autre-reseau').join();
    await wait(2000);
    expect(again.session.me).toBe(me);
    expect(again.tick).toBeGreaterThan(90);
    expect(host.session.paused).toBe(false);
    expectSameGame(host, again);
    // De retour au salon, il n'y a plus rien à reprendre.
    host.conn.backToLobby!();
    await wait(100);
    expect(store.size).toBe(0);
    expect(seatKept('partie-1')).toBe(false);
  });
});

describe('erreurs de connexion', () => {
  const refusal = async (address: string): Promise<LanError> => {
    const p = connectLan(address, { name: 'X', title: '', color: 0 }).catch((e: unknown) => e as LanError);
    await wait(10_000);
    return (await p) as LanError;
  };

  it('dit pourquoi', async () => {
    expect((await refusal('trop.tot.test')).reason).toBe('closed');
    await new Gamer('Hote').join(SECRET);
    expect((await refusal('pas une adresse')).reason).toBe('unreachable');
    net.unplugged.add('perdu.test');
    expect((await refusal('perdu.test')).reason).toBe('unreachable');
    const other = new RelayServer({ version: '9.9.9', secret: SECRET, name: 'Futur' });
    const mine = relay;
    relay = other;
    expect(await refusal('futur.test')).toMatchObject({ reason: 'version', hostVersion: '9.9.9' });
    relay = mine;
    other.stop();
  });

  it('lit les adresses comme on les tape', () => {
    expect(parseAddress(' 192.168.1.20 ')).toEqual({ host: '192.168.1.20', port: 47800 });
    expect(parseAddress('192.168.1.20:47803')).toEqual({ host: '192.168.1.20', port: 47803 });
    expect(parseAddress('ws://PC-DE-LEO:47800/')).toEqual({ host: 'pc-de-leo', port: 47800 });
    for (const bad of ['', '192.168.1.20:99999', 'http://a', 'a b', '1.2.3.4:5:6', '.', '[::1]:80']) expect(parseAddress(bad)).toBeNull();
  });
});

/* ───────────────────────── Session seule ───────────────────────── */

const CONFIG: MatchConfig = {
  mode: 'skirmish', seed: 5, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
  players: [0, 1].map((i) => ({
    name: `J${i}`, title: '', team: i as 0 | 1, slot: 0, race: i ? 'undead' : 'humans', color: i,
    controller: i ? { kind: 'ai', difficulty: 'normal', personality: 'balanced' } : { kind: 'human' },
  })),
};

function solo(): { session: LanSession; sent: ClientMessage[]; frames: (n: number) => void } {
  const sent: ClientMessage[] = [];
  const session = new LanSession(CONFIG, 0, { isHost: false, code: null, online: true, send: (m) => void sent.push(m), giveUp: () => {}, leave: () => {} });
  let tick = 0;
  return {
    session, sent,
    frames: (n) => {
      for (let i = 0; i < n; i++) session.frame({ tick: ++tick, cmds: [] });
    },
  };
}

describe('tampon', () => {
  it('joue environ deux ticks derrière, sans à-coup', () => {
    const { session, frames } = solo();
    const steps: number[] = [];
    const lag: number[] = [];
    let before = 0;
    for (let ms = 0; ms < 20_000; ms += 10) {
      if (ms % 50 === 0) frames(1);
      session.update(ms);
      const at = session.state.tick + session.alpha;
      if (ms > 1000) {
        steps.push(at - before);
        lag.push(Math.floor(ms / 50) + 1 + 1 - at);
      }
      before = at;
    }
    const mean = lag.reduce((a, b) => a + b, 0) / lag.length;
    // La position affichée va du tick joué au suivant : un tick d'interpolation s'ajoute au tampon.
    expect(mean).toBeGreaterThan(2);
    expect(mean).toBeLessThan(4);
    // Dix millisecondes d'affichage valent un cinquième de tick, à quelques pour cent près.
    expect(Math.min(...steps)).toBeGreaterThan(0.18);
    expect(Math.max(...steps)).toBeLessThan(0.23);
  });

  it('absorbe un trou d’une seconde en accélérant en douceur', () => {
    const { session, frames } = solo();
    let ms = 0;
    const run = (until: number, feed: boolean): number => {
      let fastest = 0;
      for (; ms < until; ms += 10) {
        if (feed && ms % 50 === 0) frames(1);
        const before = session.state.tick + session.alpha;
        session.update(ms);
        fastest = Math.max(fastest, session.state.tick + session.alpha - before);
      }
      return fastest * 5;
    };
    run(3000, true);
    run(4000, false);
    expect(session.alpha).toBe(1);
    frames(20);
    expect(run(7000, true)).toBeLessThan(3.1);
    expect(140 - session.state.tick).toBeLessThan(5);
    expect(run(9000, true)).toBeLessThan(1.15);
  });

  it('rattrape un gros retard par tranches, en ne gardant que les événements durables', () => {
    const { session, frames, sent } = solo();
    frames(1);
    session.update(0);
    // Chaque lecture de l'heure coûte une milliseconde : une tranche s'arrête donc après une dizaine de ticks.
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock++);
    const seen: { tick: number; events: readonly SimEvent[] }[] = [];
    session.onTick((s, events) => seen.push({ tick: s.tick, events }));
    frames(3000);
    session.update(16);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.tick).toBeGreaterThan(5);
    expect(seen[0]!.tick).toBeLessThan(20);
    for (let i = 2; session.state.tick < 2950; i++) session.update(i * 16);
    const kinds = new Set(seen.flatMap((x) => x.events.map((e) => e.k)));
    for (const noisy of ['hit', 'attack', 'spawn', 'shot'] as const) expect(kinds.has(noisy)).toBe(false);
    // Même résultat qu'une simulation directe, et une empreinte tous les 40 ticks.
    const direct = createMatch(CONFIG);
    while (direct.tick < session.state.tick) step(direct, []);
    expect(serialize(session.state)).toBe(serialize(direct));
    expect(sent.filter((m) => m.t === 'hash').map((m) => m.tick)).toEqual(Array.from({ length: Math.floor(direct.tick / HASH_EVERY) }, (_, i) => (i + 1) * HASH_EVERY));
    vi.restoreAllMocks();
  });

  it('rattrape aussi son retard sur une machine lente', () => {
    const { session, frames } = solo();
    // Cinq images par seconde et trois millisecondes par tick : dix millisecondes par image ne suffiraient pas.
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 3));
    frames(200);
    for (let i = 1; i <= 100; i++) {
      frames(4);
      session.update(i * 200);
    }
    expect(600 - session.state.tick).toBeLessThan(8);
    // Une minute de veille ne se rattrape pas d'une traite : l'image doit revenir vite.
    frames(3000);
    const before = clock;
    session.update(100 * 200 + 60_000);
    expect(clock - before).toBeLessThan(400);
    vi.restoreAllMocks();
  });

  it('une fois le salon rouvert, joue ce qu’il a reçu sans plus rien dire au relais', () => {
    const { session, sent, frames } = solo();
    const seen: SessionNotice[] = [];
    session.onNotice((n) => seen.push(n));
    session.update(0);
    frames(HASH_EVERY + 1);
    sent.length = 0;
    session.conclude();
    expect(seen).toEqual([]);
    session.send({ k: 'evolve' });
    for (let i = 1; i < 400; i++) session.update(i * 16);
    expect(session.state.tick).toBe(HASH_EVERY + 1);
    expect(sent).toEqual([]);
    // Rien ne disait qui a gagné : l'interface l'apprend et peut quitter la scène.
    expect(seen).toEqual([{ k: 'backToLobby' }]);
    expect(session.active).toBe(false);
  });

  it('annonce la fin du chargement au premier update, et de nouveau après un instantané', () => {
    const { session, sent } = solo();
    expect(sent).toEqual([]);
    session.update(0);
    session.update(16);
    expect(sent).toEqual([{ t: 'loaded' }]);
    const other = createMatch(CONFIG);
    const late: Frame[] = [];
    for (let i = 1; i <= 100; i++) late.push({ tick: i, cmds: [] });
    session.resync(other, late);
    session.update(32);
    expect(sent.at(-1)).toEqual({ t: 'loaded' });
    expect(session.state.tick).toBeGreaterThan(90);
  });

  it('s’arrête proprement si la partie se révèle abîmée', () => {
    const { session } = solo();
    const seen: SessionNotice[] = [];
    session.onNotice((n) => seen.push(n));
    session.update(0);
    (session.state as unknown as { units: unknown }).units = { length: 3 };
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (let i = 1; i <= 10; i++) session.frame({ tick: i, cmds: [] });
    for (let i = 1; i < 60; i++) session.update(i * 16);
    quiet.mockRestore();
    expect(seen).toEqual([{ k: 'hostLost', broken: true }]);
    expect(session.active).toBe(false);
  });

  it('répète l’avis en cours à qui s’abonne en retard', () => {
    const { session } = solo();
    session.notify({ k: 'waiting', names: ['Léa'] });
    const seen: SessionNotice[] = [];
    session.onNotice((n) => seen.push(n));
    expect(seen).toEqual([{ k: 'waiting', names: ['Léa'] }]);
    session.notify({ k: 'go' });
    const later: SessionNotice[] = [];
    session.onNotice((n) => later.push(n));
    expect(later).toEqual([]);
  });

  it('avance seul quand l’affichage est suspendu', async () => {
    const [host, lea] = (await party('Lea')) as [Gamer, Gamer];
    await wait(3000);
    lea.hide();
    await wait(10_000);
    expect(host.tick - lea.tick).toBeLessThan(15);
    expect(relay.info()!.inGame).toBe(true);
    lea.show();
    await wait(2000);
    expect(host.tick - lea.tick).toBeLessThan(5);
    expectSameGame(host, lea);
  });
});
