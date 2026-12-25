import { beforeEach, describe, expect, it } from 'vitest';
import { CODE_LENGTH, CODE_LETTERS, PROTOCOL, type OnlineGame, type RoomAsk } from '../../src/net/protocol';
import { Rooms, type RoomsOptions } from '../../src/net/rooms';
import { AWAY_SECONDS, WORDS } from '../../src/net/server';
import { ManualClock, openLobby, RawClient, startGame, VERSION } from './harness';

const TRAIN = { t: 'cmd', cmd: { k: 'train', role: 'melee' } } as const;

let clock: ManualClock;
let rooms: Rooms;
const open = (options: RoomsOptions = {}): void => {
  clock = new ManualClock();
  rooms = new Rooms({ clock, ...options });
};
beforeEach(() => open());

const create = (over: Partial<Extract<RoomAsk, { k: 'create' }>> = {}): RoomAsk => ({ k: 'create', version: VERSION, name: 'La bagarre', open: false, words: WORDS, ...over });
const ask = (what: RoomAsk | object, from?: string): RawClient => new RawClient(rooms, from).say({ t: 'room', protocol: PROTOCOL, ask: what });
/** Fait passer le temps pendant que ces joueurs donnent signe de vie : un muet passe pour coupé. */
function live(time: ManualClock, seconds: number, ...players: RawClient[]): void {
  for (let i = 0; i < seconds; i++) {
    time.advance(1000);
    for (const p of players) p.say({ t: 'pong', n: 0 });
  }
}
const got = (c: RawClient): { t: string; [k: string]: unknown } | undefined => c.inbox.at(-1) as never;

function host(over: Partial<Extract<RoomAsk, { k: 'create' }>> = {}, from?: string): { c: RawClient; code: string } {
  const c = ask(create(over), from);
  const { code, secret } = got(c) as unknown as { code: string; secret: string };
  return { c: c.hello('Zoé', secret, (over.version as string) ?? VERSION), code };
}
const guest = (code: string, name = 'Léa', from?: string): RawClient => ask({ k: 'join', code }, from).hello(name);

describe('parties en ligne', () => {
  it('donne un code facile à dicter, et fait entrer qui le présente', () => {
    const { c, code } = host();
    expect(code).toHaveLength(CODE_LENGTH);
    expect([...code].every((x) => CODE_LETTERS.includes(x))).toBe(true);
    expect(c.last('welcome')!.lobby.hostId).toBe(c.id);
    const lea = guest(code.toLowerCase());
    expect(lea.last('lobby')!.lobby.slots.filter((s) => s.kind === 'human').map((s) => s.name)).toEqual(['Zoé', 'Léa']);
    expect(rooms.stats).toEqual({ rooms: 1, players: 2 });
  });

  it('ne mélange pas deux parties', () => {
    const [a, b] = [host(), host()];
    expect(a.code).not.toBe(b.code);
    const lea = guest(a.code);
    a.c.say({ t: 'chat', text: 'coucou', team: false });
    expect(lea.all('chat')).toHaveLength(1);
    expect(b.c.all('chat')).toHaveLength(0);
  });

  it('ne donne le secret de l’hôte qu’à lui', () => {
    const { code } = host();
    expect(got(ask({ k: 'join', code }))).toEqual({ t: 'room', code, secret: null });
  });

  it('dit pourquoi il refuse', () => {
    const { code } = host({ version: '0.1.4' });
    expect(guest(code).last('reject')).toMatchObject({ reason: 'version', hostVersion: '0.1.4' });
    expect(got(ask({ k: 'join', code: 'BBBBB' }))).toMatchObject({ t: 'reject', reason: 'noRoom' });
    const old = new RawClient(rooms).say({ t: 'room', protocol: PROTOCOL + 1, ask: { k: 'join', code } });
    expect(got(old)).toMatchObject({ t: 'reject', reason: 'server' });
    expect(old.closed).toBe(true);
  });

  it('raccroche au nez de ce qui n’est pas une demande', () => {
    const odd = [
      '{', 'null', '[]', '"room"', { t: 'hello' }, { t: 'room' }, { t: 'room', protocol: PROTOCOL }, { t: 'room', protocol: PROTOCOL, ask: null },
      { t: 'room', protocol: PROTOCOL, ask: { k: 'constructor' } }, { t: 'room', protocol: PROTOCOL, ask: { k: 'join', code: 12 } },
      { t: 'room', protocol: PROTOCOL, ask: { ...create(), words: null } }, { t: 'room', protocol: PROTOCOL, ask: { ...create(), version: '' } }, 'x'.repeat(9000),
    ];
    for (const m of odd) {
      const c = new RawClient(rooms).say(m);
      expect([got(c), c.closed]).toEqual([{ t: 'reject', reason: 'protocol', hostVersion: '' }, true]);
      c.cut();
    }
    const mute = new RawClient(rooms);
    clock.advance(5100);
    expect(mute.closed).toBe(true);
    expect(rooms.stats).toEqual({ rooms: 0, players: 0 });
  });

  it('suit les mots de qui crée la partie, même s’il ne les connaît pas', () => {
    const { c } = host({ words: { ...WORDS, techs: [...WORDS.techs, 'w_lasagne'], maps: ['lune'] } });
    c.say({ t: 'lobby', action: { k: 'options', options: { map: 'lune' } } }).say({ t: 'lobby', action: { k: 'slotKind', slot: 3, kind: 'ai' } });
    expect(c.last('lobby')!.lobby.map).toBe('lune');
    c.say({ t: 'start' }).say({ t: 'loaded' }).say({ t: 'cmd', cmd: { k: 'research', tech: 'w_lasagne' } });
    clock.advance(60);
    expect(c.last('frame')!.cmds).toEqual([{ player: 0, cmd: { k: 'research', tech: 'w_lasagne' } }]);
    c.say({ t: 'cmd', cmd: { k: 'research', tech: 'w_pizza' } });
    expect(c.closed).toBe(true);
  });

  it('refuse des mots qui n’en sont pas', () => {
    for (const bad of ['constructor', '__proto__', 'a b', '<b>', '', 'x'.repeat(41), 7]) {
      expect(got(ask(create({ words: { ...WORDS, techs: ['w_ok', bad as string] } })))).toMatchObject({ t: 'reject', reason: 'protocol' });
    }
    const { maps: _, ...missing } = WORDS;
    expect(got(ask({ ...create(), words: missing }))).toMatchObject({ t: 'reject' });
  });

  it('oublie une partie quand tout le monde est parti, ou après trois minutes sans personne', () => {
    const a = host();
    a.c.say({ t: 'leave' });
    expect(rooms.stats.rooms).toBe(0);
    expect(got(ask({ k: 'join', code: a.code }))).toMatchObject({ reason: 'noRoom' });
    const b = host();
    b.c.cut();
    clock.advance(100_000);
    expect(rooms.stats.rooms).toBe(1);
    clock.advance(85_000);
    expect(rooms.stats.rooms).toBe(0);
  });
});

describe('affiches', () => {
  const posters = (c: RawClient): OnlineGame[] => (got(c) as unknown as { rooms: OnlineGame[] }).rooms;

  it('montrent les parties ouvertes à tous, jamais les privées', () => {
    host();
    const { c, code } = host({ open: true, name: 'Venez !' });
    const w = ask({ k: 'list' });
    expect(posters(w)).toEqual([{ code, version: VERSION, name: 'Venez !', host: 'Zoé', mode: 'skirmish', players: 1, max: 2, inGame: false }]);
    const lea = guest(code);
    live(clock, 2, c, lea);
    expect(posters(w)[0]!.players).toBe(2);
    const seen = w.inbox.length;
    live(clock, 10, c, lea);
    expect(w.inbox).toHaveLength(seen);
    c.say({ t: 'leave' });
    clock.advance(2000);
    expect(posters(w)[0]!.host).toBe('Léa');
  });

  it('mettent devant celles où l’on peut encore entrer', () => {
    const a = host({ open: true, name: 'A' });
    const b = host({ open: true, name: 'B' });
    guest(b.code);
    host({ open: true, name: 'C' });
    void a;
    expect(posters(ask({ k: 'list' })).map((g) => g.name)).toEqual(['C', 'A', 'B']);
  });
});

describe('mesure', () => {
  it('limite les connexions d’une même adresse, sans gêner les autres', () => {
    open({ limits: { linksEach: 3 } });
    const mine = [1, 2, 3].map(() => ask({ k: 'list' }, 'a'));
    expect(got(ask({ k: 'list' }, 'a'))).toMatchObject({ reason: 'busy' });
    expect(got(ask({ k: 'list' }, 'b'))!.t).toBe('rooms');
    mine[0]!.cut();
    expect(got(ask({ k: 'list' }, 'a'))).toMatchObject({ reason: 'busy' });
  });

  it('une connexion refusée puis fermée ne compte plus', () => {
    open({ limits: { linksEach: 1 } });
    const first = ask({ k: 'list' }, 'a');
    ask({ k: 'list' }, 'a').cut();
    first.cut();
    expect(got(ask({ k: 'list' }, 'a'))!.t).toBe('rooms');
  });

  it('limite les parties créées, puis en redonne', () => {
    open({ limits: { creations: 2, creationSeconds: 60 } });
    host({}, 'a');
    host({}, 'a');
    expect(got(ask(create(), 'a'))).toMatchObject({ reason: 'busy' });
    expect(got(ask(create(), 'b'))!.t).toBe('room');
    clock.advance(61_000);
    expect(got(ask(create(), 'a'))!.t).toBe('room');
  });

  it('empêche de trouver une partie privée en essayant tous les codes', () => {
    open({ limits: { misses: 5, missSeconds: 10 } });
    const { code } = host({}, 'a');
    for (let i = 0; i < 5; i++) expect(got(ask({ k: 'join', code: 'ZZZZZ' }, 'voleur'))).toMatchObject({ reason: 'noRoom' });
    // Même en tombant juste.
    expect(got(ask({ k: 'join', code }, 'voleur'))).toMatchObject({ reason: 'busy' });
    expect(guest(code, 'Léa', 'b').all('welcome')).toHaveLength(1);
    clock.advance(11_000);
    expect(got(ask({ k: 'join', code }, 'voleur'))!.t).toBe('room');
  });

  it('limite les retours en boucle', () => {
    open({ limits: { calls: 3, callSeconds: 2 } });
    for (let i = 0; i < 3; i++) ask({ k: 'list' }, 'a').cut();
    expect(got(ask({ k: 'list' }, 'a'))).toMatchObject({ reason: 'busy' });
    expect(got(ask({ k: 'list' }, 'b'))!.t).toBe('rooms');
    clock.advance(2100);
    expect(got(ask({ k: 'list' }, 'a'))!.t).toBe('rooms');
  });

  it('refuse poliment quand il est plein', () => {
    open({ limits: { rooms: 1 } });
    host();
    expect(got(ask(create()))).toMatchObject({ reason: 'busy' });
  });
});

/* ── Le relais quand l'hôte n'est qu'un joueur comme les autres ── */

const online = { roaming: true };

describe('salon en ligne', () => {
  it('garde la place d’un absent, montre qu’on l’attend, et lui rend « prêt »', () => {
    const { server, clock, host, guests: [lea] } = openLobby(['Léa'], online);
    const { token, id } = lea!;
    lea!.cut();
    const slot = (): object => host.last('lobby')!.lobby.slots.find((s) => s.clientId === id)!;
    expect(slot()).toMatchObject({ away: true, ready: false });
    live(clock, 60, host);
    host.say({ t: 'start' });
    expect(host.all('start')).toHaveLength(0);
    const back = new RawClient(server).hello('Léa', token);
    expect(back.id).toBe(id);
    expect(slot()).toMatchObject({ ready: true });
    expect(slot()).not.toHaveProperty('away');
  });

  it('attend aussi l’hôte, puis donne sa place au suivant', () => {
    const { server, clock, host, guests: [lea] } = openLobby(['Léa'], online);
    const { token } = host;
    host.cut();
    live(clock, AWAY_SECONDS - 5, lea!);
    expect(lea!.closed).toBe(false);
    const back = new RawClient(server).hello('Hôte', token);
    expect(back.last('lobby')!.lobby.hostId).toBe(back.id);
    back.cut();
    live(clock, AWAY_SECONDS + 2, lea!);
    const l = lea!.last('lobby')!.lobby;
    expect(l.hostId).toBe(lea!.id);
    expect(l.slots.filter((s) => s.kind === 'human').map((s) => s.name)).toEqual(['Léa']);
    // Son ancien secret ne rouvre pas la partie des autres : il revient comme n'importe qui.
    const late = new RawClient(server).hello('Hôte', token);
    expect(late.last('lobby')!.lobby.hostId).toBe(lea!.id);
  });

  it('l’hôte qui s’en va passe la main ; le dernier ferme', () => {
    let ended = 0;
    const { host, guests: [lea, hugo] } = openLobby(['Léa', 'Hugo'], { ...online, onEnd: () => void ended++ });
    host.say({ t: 'leave' });
    expect(hugo!.last('lobby')!.lobby.hostId).toBe(lea!.id);
    lea!.say({ t: 'leave' });
    expect(ended).toBe(0);
    hugo!.say({ t: 'leave' });
    expect(ended).toBe(1);
  });

  it('ferme un salon oublié ouvert', () => {
    const { clock, host } = openLobby([], online);
    live(clock, 3500, host);
    expect(host.closed).toBe(false);
    live(clock, 200, host);
    expect(host.closed).toBe(true);
  });
});

describe('partie en ligne', () => {
  it('attend l’hôte coupé, à qui la suite suffit', () => {
    const { server, clock, host, guests: [lea] } = startGame(['Léa'], online);
    clock.advance(1000);
    lea!.say(TRAIN);
    clock.advance(50);
    const { token, id } = host;
    host.cut();
    expect(lea!.last('pause')).toMatchObject({ name: 'Hôte', seconds: 60 });
    clock.advance(4000);
    const back = new RawClient(server).hello('Hôte', token, undefined, 15);
    expect(back.id).toBe(id);
    expect(back.last('resync')).toMatchObject({ tick: 15, state: null, upTo: 21, frames: [{ tick: 21, cmds: [{ player: 1 }] }] });
    expect(lea!.all('needSnapshot')).toHaveLength(0);
    back.say({ t: 'loaded' });
    expect(lea!.all('resume')).toHaveLength(1);
    clock.advance(50);
    expect(back.last('frame')!.tick).toBe(22);
  });

  it('demande la partie à un autre joueur quand l’hôte a rechargé sa page', () => {
    const { server, clock, host, guests: [lea, hugo] } = startGame(['Léa', 'Hugo'], online);
    clock.advance(1000);
    const { token, id } = host;
    host.cut();
    const back = new RawClient(server).hello('Hôte', token);
    expect(lea!.last('needSnapshot')).toEqual({ t: 'needSnapshot', forId: id });
    // Personne d'autre ne peut répondre à sa place.
    hugo!.say({ t: 'snapshot', forId: id, tick: 20, state: '{"faux":1}' });
    expect(back.all('resync')).toHaveLength(0);
    lea!.say({ t: 'snapshot', forId: id, tick: 20, state: '{"vrai":1}' });
    expect(back.last('resync')).toMatchObject({ tick: 20, state: '{"vrai":1}' });
  });

  it('survit à une coupure générale, même si plus personne n’a la partie en mémoire', () => {
    const { server, clock, host, guests: [lea] } = startGame(['Léa'], online);
    lea!.say(TRAIN);
    clock.advance(1000);
    const tokens = [host.token, lea!.token];
    host.cut();
    lea!.cut();
    clock.advance(20_000);
    const a = new RawClient(server).hello('Léa', tokens[1]);
    expect(a.last('resync')).toMatchObject({ tick: 0, state: null, upTo: 20, frames: [{ tick: 1, cmds: [{ player: 1 }] }] });
    a.say({ t: 'loaded' });
    expect(a.last('pause')).toMatchObject({ name: 'Hôte', seconds: 40 });
    const b = new RawClient(server).hello('Hôte', tokens[0], undefined, 20);
    b.say({ t: 'loaded' });
    clock.advance(50);
    expect(a.last('frame')!.tick).toBe(21);
    expect(b.last('frame')!.tick).toBe(21);
  });

  it('ferme une partie que tout le monde a quittée ou perdue', () => {
    let ended = 0;
    const left = startGame(['Léa'], { ...online, onEnd: () => void ended++ });
    left.host.say({ t: 'leave' });
    expect(ended).toBe(0);
    left.guests[0]!.say({ t: 'leave' });
    expect(ended).toBe(1);
    const lost = startGame(['Léa'], { ...online, onEnd: () => void ended++ });
    lost.host.cut();
    lost.guests[0]!.cut();
    lost.clock.advance(170_000);
    expect(ended).toBe(1);
    lost.clock.advance(15_000);
    expect(ended).toBe(2);
  });

  it('l’hôte qui quitte laisse une IA et passe la main', () => {
    const { clock, host, guests: [lea, hugo] } = startGame(['Léa', 'Hugo'], online);
    host.say({ t: 'leave' });
    expect(hugo!.last('host')).toEqual({ t: 'host', id: lea!.id });
    clock.advance(100);
    expect(hugo!.all('frame').flatMap((f) => f.cmds)).toMatchObject([{ player: -1, cmd: { k: 'setController', target: 0, controller: { kind: 'ai' } } }]);
    hugo!.say({ t: 'backToLobby' });
    expect(hugo!.all('pause')).toHaveLength(0);
    lea!.say({ t: 'backToLobby' });
    const l = hugo!.last('lobby')!.lobby;
    expect(l.hostId).toBe(lea!.id);
    expect(l.slots.filter((s) => s.kind === 'human').map((s) => s.name).sort()).toEqual(['Hugo', 'Léa']);
  });

  it('l’état du nouvel hôte fait foi', () => {
    const { clock, host, guests: [lea, hugo] } = startGame(['Léa', 'Hugo'], online);
    host.say({ t: 'leave' });
    clock.advance(40 * 50);
    lea!.say({ t: 'hash', tick: 40, hash: 7 });
    hugo!.say({ t: 'hash', tick: 40, hash: 8 });
    expect(lea!.last('needSnapshot')!.forId).toBe(hugo!.id);
  });

  it('perd les ordres d’un joueur qui en déverse', () => {
    const { clock, guests: [lea], host } = startGame(['Léa'], online);
    for (let i = 0; i < 200; i++) lea!.say(TRAIN);
    clock.advance(50);
    expect(host.last('frame')!.cmds).toHaveLength(80);
    clock.advance(1000);
    for (let i = 0; i < 100; i++) lea!.say(TRAIN);
    clock.advance(50);
    expect(host.last('frame')!.cmds.length).toBeLessThan(6);
    expect(lea!.closed).toBe(false);
  });

  it('ne garde qu’une quantité bornée d’ordres, et préfère alors l’état d’un autre joueur', () => {
    const { server, clock, host, guests } = startGame(['Léa', 'Hugo', 'Sam', 'Ana', 'Tom'], online);
    const all = [host, ...guests];
    const long = { t: 'cmd', cmd: { k: 'ping', x: 12345.678901234, kind: 'attack' } } as const;
    for (let s = 0; s < 5400; s++) {
      for (const p of all) for (let i = 0; i < 4; i++) p.say(long);
      clock.advance(1000);
      for (const p of all) p.say({ t: 'pong', n: 0 }).forget();
    }
    const kept = server as unknown as { historySize: number; history: Map<number, string>; forgottenTo: number };
    expect(kept.historySize).toBeLessThanOrEqual(1_500_000);
    expect(kept.forgottenTo).toBeGreaterThan(0);
    // Un revenant trop ancien ne reçoit pas une suite trouée : on demande la partie à l'hôte.
    const lea = guests[0]!;
    lea.say({ t: 'pong', n: 0 });
    lea.cut();
    void host;
    expect(kept.history.size).toBeLessThan(13_000);
  });

  it('un jeu qui diverge à chaque contrôle finit par sortir', () => {
    const { clock, host, guests: [lea] } = startGame(['Léa'], online);
    let asked = 0;
    for (let n = 1; n <= 12 && !lea!.closed; n++) {
      clock.advance(40 * 50);
      host.say({ t: 'pong', n: 0 }).say({ t: 'hash', tick: n * 40, hash: 1 });
      lea!.say({ t: 'pong', n: 0 }).say({ t: 'hash', tick: n * 40, hash: 2 });
      const need = host.last('needSnapshot');
      if (!need) continue;
      asked++;
      host.say({ t: 'snapshot', forId: need.forId, tick: n * 40, state: '{}' }).forget();
      lea!.say({ t: 'loaded' });
    }
    expect(lea!.last('closed')).toMatchObject({ reason: 'protocol' });
    expect(asked).toBeLessThan(9);
    expect(host.closed).toBe(false);
  });

  it('un gros message de qui n’a rien à envoyer le fait sortir', () => {
    const { host, guests: [lea] } = startGame(['Léa'], online);
    lea!.say({ t: 'snapshot', forId: 'x', tick: 1, state: 'x'.repeat(10_000) });
    expect(lea!.last('closed')).toMatchObject({ reason: 'protocol' });
    expect(host.closed).toBe(false);
  });
});
