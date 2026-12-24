import { describe, expect, it, vi } from 'vitest';
import type { CommandEnvelope } from '../../src/sim/index';
import { HASH_EVERY, RECONNECT_SECONDS } from '../../src/net/protocol';
import { MAX_MESSAGE, readMessage, tidy } from '../../src/net/server';
import { newRelay, openLobby, RawClient, SECRET, startGame } from './harness';

const TRAIN = { t: 'cmd', cmd: { k: 'train', role: 'melee' } } as const;
const AI = { kind: 'ai', difficulty: 'normal', personality: 'balanced' };
const setController = (target: number, controller: object): object => ({ player: -1, cmd: { k: 'setController', target, controller } });
const commands = (c: RawClient): CommandEnvelope[] => c.all('frame').flatMap((f) => f.cmds);

describe('salon', () => {
  it('reconnaît l’hôte à son secret et accueille les invités', () => {
    const { host, guests: [lea] } = openLobby(['Léa']);
    expect(host.last('lobby')!.lobby.hostId).toBe(host.id);
    expect(lea!.last('welcome')!.lobby.hostId).toBe(host.id);
    expect(host.last('lobby')!.lobby.slots.filter((s) => s.kind === 'human').map((s) => s.name)).toEqual(['Hôte', 'Léa']);
  });

  it('refuse une autre version en donnant celle de l’hôte', () => {
    const { server } = openLobby([]);
    const old = new RawClient(server).hello('Vieux', null, '0.9.0');
    expect(old.inbox).toEqual([{ t: 'reject', reason: 'version', hostVersion: '1.2.3' }]);
    expect(old.closed).toBe(true);
    const future = new RawClient(server).say({ t: 'hello', hello: { protocol: 99, version: '9.0.0', surprise: true } });
    expect(future.last('reject')!.reason).toBe('version');
  });

  it('n’ouvre à personne avant l’arrivée de l’hôte', () => {
    const { server } = newRelay();
    expect(server.info()).toBeNull();
    expect(new RawClient(server).hello('Pressé').last('reject')!.reason).toBe('closed');
  });

  it('refuse un joueur de trop', () => {
    const { server } = openLobby(['A', 'B', 'C', 'D', 'E']);
    expect(new RawClient(server).hello('F').last('reject')!.reason).toBe('full');
  });

  it('refuse un inconnu pendant la partie', () => {
    const { server } = startGame(['Léa']);
    expect(new RawClient(server).hello('Tard').last('reject')!.reason).toBe('started');
    expect(new RawClient(server).hello('Faux', 'jeton-inventé').last('reject')!.reason).toBe('started');
  });

  it('exclut un joueur sur demande de l’hôte, et seulement de l’hôte', () => {
    const { host, guests: [lea, hugo] } = openLobby(['Léa', 'Hugo']);
    const slot = host.last('lobby')!.lobby.slots.find((s) => s.name === 'Hugo')!.id;
    lea!.say({ t: 'lobby', action: { k: 'kick', slot } });
    expect(hugo!.closed).toBe(false);
    host.say({ t: 'lobby', action: { k: 'kick', slot } });
    expect(hugo!.last('closed')!.reason).toBe('kicked');
    expect(host.last('lobby')!.lobby.slots[slot]!.kind).toBe('open');
  });

  it('ignore les actions d’hôte venant d’un invité, sans le renvoyer', () => {
    const { server, host, guests: [lea] } = openLobby(['Léa']);
    lea!.say({ t: 'lobby', action: { k: 'options', options: { name: 'Chez Léa' } } }).say({ t: 'start' }).say({ t: 'backToLobby' });
    lea!.say({ t: 'snapshot', forId: host.id, tick: 0, state: '{}' });
    expect(lea!.closed).toBe(false);
    expect(server.info()).toMatchObject({ name: 'Test', inGame: false });
  });

  it('distingue les homonymes et nettoie les noms', () => {
    const { host } = openLobby(['Léa', 'Léa', ' \u202eLéa\u0007\n ', '']);
    expect(host.last('lobby')!.lobby.slots.filter((s) => s.kind === 'human').map((s) => s.name).sort()).toEqual(['Hôte', 'Joueur', 'Léa', 'Léa 2', 'Léa 3']);
  });

  it('replace les invités quand le mode ou la taille change', () => {
    const { host, guests: [lea] } = openLobby(['Léa']);
    expect(host.last('lobby')!.lobby.slots[3]!.name).toBe('Léa');
    host.say({ t: 'lobby', action: { k: 'options', options: { mode: 'survival' } } });
    const slots = lea!.last('lobby')!.lobby.slots;
    expect(slots.find((s) => s.name === 'Léa')!.id).toBeLessThan(3);
    expect(slots.filter((s) => s.kind === 'human')).toHaveLength(2);
  });

  it('libère la place de qui s’en va, et ferme quand l’hôte part', () => {
    const onEnd = vi.fn();
    const { server, host, guests: [lea, hugo] } = openLobby(['Léa', 'Hugo'], { onEnd });
    lea!.cut();
    expect(host.last('lobby')!.lobby.slots.filter((s) => s.kind === 'human')).toHaveLength(2);
    host.say({ t: 'leave' });
    expect(hugo!.last('closed')!.reason).toBe('closed');
    expect(onEnd).toHaveBeenCalledOnce();
    expect(new RawClient(server).hello('Trop tard').last('reject')!.reason).toBe('closed');
  });

  it('résume la partie pour l’annonce réseau', () => {
    const { server, host } = openLobby(['Léa']);
    host.say({ t: 'lobby', action: { k: 'slotKind', slot: 5, kind: 'closed' } }).say({ t: 'lobby', action: { k: 'slotKind', slot: 4, kind: 'ai' } });
    expect(server.info()).toEqual({ name: 'Test', host: 'Hôte', mode: 'skirmish', players: 2, max: 5, inGame: false });
    host.say({ t: 'start' });
    expect(server.info()!.inGame).toBe(true);
  });

  it('raccroche au nez de qui ne se présente pas', () => {
    const { server, clock } = openLobby([]);
    const mute = new RawClient(server);
    clock.advance(5100);
    expect(mute.closed).toBe(true);
  });
});

describe('lancement et rythme', () => {
  it('attend que tout le monde ait chargé, puis envoie le tick 1 après 50 ms', () => {
    const { clock, host, guests: [lea] } = openLobby(['Léa']);
    host.say({ t: 'start' }).say({ t: 'loaded' });
    expect(host.last('start')).toMatchObject({ me: 0, config: { seed: 42 } });
    expect(lea!.last('start')!.me).toBe(1);
    expect(host.last('waiting')!.names).toEqual(['Léa']);
    clock.advance(1000);
    expect(host.all('frame')).toHaveLength(0);
    lea!.say({ t: 'loaded' });
    expect(host.all('go')).toHaveLength(1);
    clock.advance(49);
    expect(host.all('frame')).toHaveLength(0);
    clock.advance(1);
    expect(lea!.all('frame')).toEqual([{ t: 'frame', tick: 1, cmds: [] }]);
  });

  it('ne démarre pas si un invité n’est pas prêt', () => {
    const { host, guests: [lea] } = openLobby(['Léa']);
    lea!.say({ t: 'lobby', action: { k: 'ready', ready: false } });
    host.say({ t: 'start' });
    expect(host.all('start')).toHaveLength(0);
  });

  it('finit par commencer sans un retardataire, qui reçoit quand même les ticks', () => {
    const { clock, host, guests: [lea] } = openLobby(['Léa']);
    host.say({ t: 'start' }).say({ t: 'loaded' });
    for (let i = 0; i < 61; i++) {
      clock.advance(1000);
      lea!.say({ t: 'pong', n: 0 });
    }
    expect(host.all('go')).toHaveLength(1);
    expect(host.all('pause')).toHaveLength(0);
    expect(lea!.all('frame').length).toBeGreaterThan(10);
  });

  it('tient exactement 20 ticks par seconde malgré des réveils en retard', () => {
    const { clock, host } = startGame([]);
    let n = 0;
    clock.lateness = () => (n++ % 7) * 5;
    clock.advance(60_000);
    expect(host.all('frame').length).toBeGreaterThanOrEqual(1199);
    expect(host.all('frame').length).toBeLessThanOrEqual(1200);
    expect(host.all('frame').map((f) => f.tick)).toEqual(host.all('frame').map((_, i) => i + 1));
  });

  it('ne s’emballe pas quand un minuteur sonne un peu trop tôt', () => {
    const { clock, host } = startGame([]);
    let calls = 0;
    const { after } = clock;
    clock.after = (ms, fn) => {
      calls++;
      return after.call(clock, Math.max(0, ms - 0.4), fn);
    };
    clock.advance(10_000);
    expect(host.all('frame')).toHaveLength(200);
    expect(calls).toBeLessThan(230);
  });

  it('ne rejoue pas d’un coup une longue mise en veille', () => {
    const { clock, host } = startGame([]);
    clock.advance(1000);
    host.forget();
    clock.freeze(30_000);
    clock.advance(1000);
    expect(host.all('frame').length).toBeLessThanOrEqual(21);
    expect(host.all('frame').length).toBeGreaterThanOrEqual(19);
    // Un petit retard, lui, est rattrapé.
    host.forget();
    clock.freeze(300);
    clock.advance(700);
    expect(host.all('frame')).toHaveLength(20);
  });
});

describe('commandes', () => {
  it('sont toujours attribuées au joueur de la connexion', () => {
    const { clock, host, guests: [lea] } = startGame(['Léa']);
    lea!.say({ t: 'cmd', player: 0, cmd: { k: 'train', role: 'melee', player: 0, extra: 'x' } });
    host.say(TRAIN);
    clock.advance(50);
    expect(host.last('frame')!.cmds).toEqual([
      { player: 1, cmd: { k: 'train', role: 'melee' } },
      { player: 0, cmd: { k: 'train', role: 'melee' } },
    ]);
    expect(lea!.last('frame')).toEqual(host.last('frame'));
  });

  it('n’acceptent rien d’un spectateur', () => {
    const { clock, host, guests } = openLobby(['Léa', 'Hugo', 'Zoé']);
    // Une équipe de un par camp : Hugo et Zoé n'ont plus de place sur le terrain.
    host.say({ t: 'lobby', action: { k: 'options', options: { teamSize: 1 } } }).say({ t: 'start' });
    for (const c of [host, ...guests]) c.say({ t: 'loaded' });
    const watcher = guests.find((c) => c.last('start')!.me === -1)!;
    watcher.say(TRAIN);
    clock.advance(100);
    expect(commands(host)).toEqual([]);
    expect(watcher.all('frame')).toHaveLength(2);
    expect(watcher.closed).toBe(false);
  });

  it.each<[string, unknown]>([
    ['du bruit', 'pas du json {{{'],
    ['du JSON sans type', { hop: 1 }],
    ['null', 'null'],
    ['un tableau', []],
    ['un type inconnu', { t: 'sudo' }],
    ['une commande système', { t: 'cmd', cmd: { k: 'setController', target: 0, controller: AI } }],
    ['un rôle inconnu', { t: 'cmd', cmd: { k: 'train', role: 'boss' } }],
    ['un rôle hérité', { t: 'cmd', cmd: { k: 'train', role: 'constructor' } }],
    ['une technologie héritée', { t: 'cmd', cmd: { k: 'research', tech: '__proto__' } }],
    ['une position infinie', '{"t":"cmd","cmd":{"k":"power","slot":0,"x":1e999}}'],
    ['une position absente', { t: 'cmd', cmd: { k: 'power', slot: 0, x: null } }],
    ['un emplacement fractionnaire', { t: 'cmd', cmd: { k: 'cancel', index: 0.5 } }],
    ['un socle négatif', { t: 'cmd', cmd: { k: 'sellTurret', socket: -1 } }],
    ['un don négatif', { t: 'cmd', cmd: { k: 'giveGold', to: 0, amount: -50 } }],
    ['une empreinte absurde', { t: 'hash', tick: 40, hash: 'abc' }],
    ['un second bonjour', { t: 'hello', hello: { protocol: 1, version: '1.2.3', name: 'x', title: '', color: 0, token: null } }],
    ['un message énorme', { t: 'chat', text: 'a'.repeat(MAX_MESSAGE), team: false }],
  ])('un client qui envoie %s est renvoyé sans gêner les autres', (_, message) => {
    const { clock, host, guests: [lea, pirate] } = startGame(['Léa', 'Pirate']);
    clock.advance(100);
    const player = pirate!.last('start')!.me;
    pirate!.say(message as string);
    expect(pirate!.last('closed')!.reason).toBe('protocol');
    expect(pirate!.closed).toBe(true);
    clock.advance(100);
    expect(lea!.all('frame')).toHaveLength(4);
    expect(lea!.all('pause')).toHaveLength(0);
    expect(commands(lea!)).toEqual([setController(player, AI)]);
    expect(host.closed).toBe(false);
  });

  it('son jeton ne lui permet pas de revenir', () => {
    const { server, guests: [pirate] } = startGame(['Pirate']);
    const token = pirate!.token;
    pirate!.say('???');
    expect(new RawClient(server).hello('Pirate', token).last('reject')!.reason).toBe('started');
  });

  it('un message illisible de l’hôte est ignoré', () => {
    const { host } = startGame(['Léa']);
    host.say('???');
    expect(host.closed).toBe(false);
  });

  it('une rafale passe, un déluge non', () => {
    const { clock, host, guests: [lea] } = startGame(['Léa']);
    for (let i = 0; i < 250; i++) lea!.say(TRAIN);
    clock.advance(50);
    expect(commands(host)).toHaveLength(250);
    for (let i = 0; i < 400; i++) lea!.say(TRAIN);
    expect(lea!.closed).toBe(false);
    clock.advance(50);
    expect(commands(host).length).toBeLessThan(320);
    for (let i = 0; i < 2000; i++) lea!.say(TRAIN);
    expect(lea!.last('closed')!.reason).toBe('protocol');
  });
});

describe('déconnexion', () => {
  it('met en pause avec un compte à rebours, puis reprend au retour du joueur', () => {
    const { server, clock, host, guests: [lea] } = startGame(['Léa']);
    clock.advance(1000);
    const { token, id } = lea!;
    lea!.cut();
    expect(host.last('pause')).toEqual({ t: 'pause', player: 1, name: 'Léa', seconds: 60, votes: 0, needed: 1 });
    host.forget();
    clock.advance(5000);
    expect(host.all('pause').map((p) => p.seconds)).toEqual([59, 58, 57, 56, 55]);
    expect(host.all('frame')).toHaveLength(0);

    const back = new RawClient(server).hello('Léa', token);
    expect(back.id).toBe(id);
    expect(host.last('needSnapshot')!.forId).toBe(id);
    host.say({ t: 'snapshot', forId: id, tick: 18, state: '{"x":1}' });
    expect(back.last('resync')).toMatchObject({ tick: 18, state: '{"x":1}', me: 1, frames: [{ tick: 19, cmds: [] }, { tick: 20, cmds: [] }] });
    expect(host.all('resume')).toHaveLength(0);
    back.say({ t: 'loaded' });
    expect(host.all('resume')).toHaveLength(1);
    clock.advance(100);
    expect(back.all('frame').map((f) => f.tick)).toEqual([21, 22]);
    expect(commands(host)).toEqual([]);
  });

  it('confie la place à une IA au bout du délai, et la rend au retour', () => {
    const { server, clock, host, guests: [lea] } = startGame(['Léa']);
    const { token, id } = lea!;
    lea!.cut();
    clock.advance(RECONNECT_SECONDS * 1000 - 1);
    expect(host.all('frame')).toHaveLength(0);
    clock.advance(51);
    expect(host.all('resume')).toHaveLength(1);
    expect(host.last('frame')!.cmds).toEqual([setController(1, AI)]);

    clock.advance(60_000);
    host.forget();
    const back = new RawClient(server).hello('Léa', token);
    host.say({ t: 'snapshot', forId: id, tick: 1201, state: '{}' });
    back.say(TRAIN);
    clock.advance(100);
    expect(commands(host)).toEqual([]);
    back.say({ t: 'loaded' }).say(TRAIN);
    clock.advance(50);
    expect(commands(host)).toEqual([setController(1, { kind: 'human' }), { player: 1, cmd: TRAIN.cmd }]);
    expect(host.all('pause')).toHaveLength(0);
  });

  it('une majorité peut couper court à l’attente', () => {
    const { clock, host, guests: [lea, hugo, zoe] } = startGame(['Léa', 'Hugo', 'Zoé']);
    zoe!.cut();
    expect(host.last('pause')).toMatchObject({ votes: 0, needed: 2 });
    lea!.say({ t: 'skipWait' }).say({ t: 'skipWait' });
    expect(host.last('pause')).toMatchObject({ votes: 1, needed: 2 });
    hugo!.say({ t: 'skipWait' });
    expect(host.all('resume')).toHaveLength(1);
    clock.advance(50);
    expect(commands(host)).toEqual([setController(3, AI)]);
  });

  it('un départ change la majorité, et un nouvel absent remet les votes à zéro', () => {
    const { host, guests: [a, b, c, d] } = startGame(['A', 'B', 'C', 'D']);
    d!.cut();
    expect(host.last('pause')).toMatchObject({ name: 'D', needed: 3 });
    a!.say({ t: 'skipWait' });
    b!.say({ t: 'skipWait' });
    c!.cut();
    expect(host.last('pause')).toMatchObject({ name: 'C, D', votes: 0, needed: 2 });
    a!.say({ t: 'skipWait' });
    b!.say({ t: 'leave' });
    // Restent l'hôte et A : il faut les deux.
    expect(host.last('pause')).toMatchObject({ votes: 1, needed: 2 });
    host.say({ t: 'skipWait' });
    expect(host.all('resume')).toHaveLength(1);
  });

  it('n’attend pas un joueur parti exprès, qui peut quand même revenir', () => {
    const { server, clock, host, guests: [lea] } = startGame(['Léa']);
    const { token } = lea!;
    lea!.say({ t: 'leave' });
    clock.advance(50);
    expect(host.all('pause')).toHaveLength(0);
    expect(commands(host)).toEqual([setController(1, AI)]);
    expect(new RawClient(server).hello('Léa', token).all('welcome')).toHaveLength(1);
  });

  it('n’attend pas un joueur éliminé, ni personne une fois la partie finie', () => {
    const { clock, host, guests: [lea, hugo] } = startGame(['Léa', 'Hugo']);
    clock.advance(HASH_EVERY * 50);
    host.say({ t: 'hash', tick: HASH_EVERY, hash: 1, out: [lea!.last('start')!.me] });
    lea!.cut();
    expect(host.all('pause')).toHaveLength(0);
    clock.advance(HASH_EVERY * 50);
    host.say({ t: 'hash', tick: HASH_EVERY * 2, hash: 1, out: [0, 1, 2] });
    hugo!.cut();
    expect(host.all('pause')).toHaveLength(0);
  });

  it('remarque une liaison muette', () => {
    const { clock, host, guests: [lea] } = startGame(['Léa']);
    clock.advance(7000);
    expect(host.all('pause')).toHaveLength(0);
    lea!.say({ t: 'pong', n: 6 });
    clock.advance(7000);
    expect(host.all('pause')).toHaveLength(0);
    clock.advance(2000);
    expect(host.last('pause')!.name).toBe('Léa');
    expect(lea!.closed).toBe(true);
  });

  it('une seconde coupure pendant le retour ne relance pas le compte à rebours', () => {
    const { server, clock, host, guests: [lea] } = startGame(['Léa']);
    const { token } = lea!;
    lea!.cut();
    clock.advance(20_000);
    const back = new RawClient(server).hello('Léa', token);
    clock.advance(2000);
    back.cut();
    expect(host.last('pause')!.seconds).toBe(38);
  });

  it('accepte un retour avant même d’avoir remarqué la coupure', () => {
    const { server, clock, host, guests: [lea] } = startGame(['Léa']);
    clock.advance(500);
    const back = new RawClient(server).hello('Léa', lea!.token);
    expect(lea!.closed).toBe(true);
    host.say({ t: 'snapshot', forId: back.id, tick: 10, state: '{}' });
    lea!.cut();
    back.say({ t: 'loaded' });
    clock.advance(100);
    expect(host.all('pause')).toHaveLength(0);
    expect(back.all('frame').map((f) => f.tick)).toEqual([11, 12]);
  });

  it('pendant le chargement, l’absent est attendu une fois la partie lancée', () => {
    const { server, clock, host, guests: [lea, hugo] } = openLobby(['Léa', 'Hugo']);
    host.say({ t: 'start' });
    const { token, id } = lea!;
    lea!.cut();
    host.say({ t: 'loaded' });
    hugo!.say({ t: 'loaded' });
    expect(host.all('go')).toHaveLength(1);
    expect(host.last('pause')!.name).toBe('Léa');
    const back = new RawClient(server).hello('Léa', token);
    host.say({ t: 'snapshot', forId: id, tick: 0, state: '{}' });
    expect(back.last('resync')).toMatchObject({ tick: 0, frames: [] });
    back.say({ t: 'loaded' });
    clock.advance(50);
    expect(back.last('frame')!.tick).toBe(1);
  });

  it('un second jeu qui présente le secret de l’hôte n’est pas reçu', () => {
    const { server, host } = startGame([]);
    expect(new RawClient(server).hello('Double', SECRET).last('reject')!.reason).toBe('started');
    expect(host.closed).toBe(false);
  });
});

describe('synchronisation', () => {
  it('compare chaque empreinte à celle de l’hôte et renvoie un instantané au fautif', () => {
    const { clock, host, guests: [lea, hugo] } = startGame(['Léa', 'Hugo']);
    clock.advance(HASH_EVERY * 50);
    // L'empreinte de Léa arrive avant celle de l'hôte, celle d'Hugo après.
    lea!.say({ t: 'hash', tick: HASH_EVERY, hash: 666 });
    expect(host.all('needSnapshot')).toHaveLength(0);
    host.say({ t: 'hash', tick: HASH_EVERY, hash: 7 });
    hugo!.say({ t: 'hash', tick: HASH_EVERY, hash: 7 });
    expect(host.all('needSnapshot').map((m) => m.forId)).toEqual([lea!.id]);

    // Une commande tombée entre l'instantané et maintenant doit suivre.
    hugo!.say(TRAIN);
    clock.advance(100);
    const before = lea!.all('frame').length;
    host.say({ t: 'snapshot', forId: lea!.id, tick: HASH_EVERY, state: '{"ok":1}' });
    const sync = lea!.last('resync')!;
    expect(sync.frames.map((f) => f.tick)).toEqual([HASH_EVERY + 1, HASH_EVERY + 2]);
    expect(sync.frames[0]!.cmds).toEqual([{ player: hugo!.last('start')!.me, cmd: TRAIN.cmd }]);
    clock.advance(50);
    expect(lea!.all('frame')).toHaveLength(before + 1);
    expect(lea!.last('frame')!.tick).toBe(HASH_EVERY + 3);
    expect(host.all('pause')).toHaveLength(0);
  });

  it('ignore les empreintes envoyées avant que le client ait repris le bon état', () => {
    const { clock, host, guests: [lea] } = startGame(['Léa']);
    clock.advance(HASH_EVERY * 100);
    host.say({ t: 'hash', tick: HASH_EVERY, hash: 7 }).say({ t: 'hash', tick: HASH_EVERY * 2, hash: 8 });
    lea!.say({ t: 'hash', tick: HASH_EVERY, hash: 666 });
    host.say({ t: 'snapshot', forId: lea!.id, tick: HASH_EVERY, state: '{}' });
    lea!.say({ t: 'hash', tick: HASH_EVERY * 2, hash: 666 });
    expect(host.all('needSnapshot')).toHaveLength(1);
    lea!.say({ t: 'loaded' }).say({ t: 'hash', tick: HASH_EVERY * 2, hash: 666 });
    expect(host.all('needSnapshot')).toHaveLength(2);
  });

  it('redemande un instantané qui tarde', () => {
    const { clock, host, guests: [lea] } = startGame(['Léa']);
    clock.advance(HASH_EVERY * 50);
    host.say({ t: 'hash', tick: HASH_EVERY, hash: 7 });
    lea!.say({ t: 'hash', tick: HASH_EVERY, hash: 8 });
    clock.advance(4000);
    lea!.say({ t: 'pong', n: 1 });
    expect(host.all('needSnapshot')).toHaveLength(2);
  });

  it('refuse un instantané venu du futur', () => {
    const { clock, host, guests: [lea] } = startGame(['Léa']);
    clock.advance(HASH_EVERY * 50);
    host.say({ t: 'hash', tick: HASH_EVERY, hash: 7 });
    lea!.say({ t: 'hash', tick: HASH_EVERY, hash: 8 });
    host.say({ t: 'snapshot', forId: lea!.id, tick: 9999, state: '{}' });
    expect(lea!.all('resync')).toHaveLength(0);
  });
});

describe('messagerie et latence', () => {
  it('garde les messages d’équipe dans l’équipe', () => {
    const { host, guests: [lea, hugo] } = startGame(['Léa', 'Hugo']);
    // Hôte et Hugo à gauche, Léa à droite.
    hugo!.say({ t: 'chat', text: 'on fonce', team: true });
    expect(host.last('chat')).toMatchObject({ name: 'Hugo', text: 'on fonce', team: true });
    expect(lea!.all('chat')).toHaveLength(0);
    lea!.say({ t: 'chat', text: '  bien   joué \n', team: false });
    expect(host.last('chat')).toMatchObject({ name: 'Léa', text: 'bien joué', team: false });
  });

  it('freine les bavards', () => {
    const { clock, host, guests: [lea] } = openLobby(['Léa']);
    for (let i = 0; i < 20; i++) lea!.say({ t: 'chat', text: `n° ${i}`, team: false });
    expect(host.all('chat')).toHaveLength(5);
    clock.advance(1000);
    lea!.say({ t: 'chat', text: 'encore', team: false });
    expect(host.all('chat')).toHaveLength(6);
  });

  it('mesure la latence de chacun', () => {
    const { clock, host, guests: [lea] } = openLobby(['Léa']);
    clock.advance(2000);
    const { n } = lea!.last('ping')!;
    clock.advance(30);
    lea!.say({ t: 'pong', n });
    clock.advance(1970);
    expect(host.last('latency')!.ms).toEqual({ [lea!.id]: 30 });
  });
});

describe('retour au salon', () => {
  it('ramène les présents, oublie les absents et remet « prêt » à zéro', () => {
    const { clock, host, guests: [lea, hugo, pirate] } = startGame(['Léa', 'Hugo', 'Pirate']);
    clock.advance(1000);
    hugo!.cut();
    pirate!.say('???');
    lea!.say({ t: 'backToLobby' });
    expect(lea!.last('lobby')).toBeDefined();
    lea!.forget();
    host.say({ t: 'backToLobby' });
    const lobby = lea!.last('lobby')!.lobby;
    expect(lobby.slots.filter((s) => s.kind === 'human').map((s) => [s.name, s.ready])).toEqual([['Hôte', true], ['Léa', false]]);
    host.forget();
    clock.advance(2000);
    expect(host.all('frame')).toHaveLength(0);
    expect(host.all('pause')).toHaveLength(0);
    // Et une seconde partie peut commencer.
    lea!.say({ t: 'lobby', action: { k: 'ready', ready: true } });
    host.say({ t: 'start' }).say({ t: 'loaded' });
    lea!.say({ t: 'loaded' });
    clock.advance(50);
    expect(lea!.last('frame')!.tick).toBe(1);
  });
});

describe('lecture des messages', () => {
  it('ne garde que les champs connus', () => {
    expect(readMessage({ t: 'lobby', action: { k: 'options', options: { teamSize: 2, hostId: 'moi', slots: [], name: '  Le   choc  ' } } })).toEqual({
      t: 'lobby', action: { k: 'options', options: { teamSize: 2, name: 'Le choc' } },
    });
    expect(readMessage({ t: 'lobby', action: { k: 'options', options: { mutators: ['turbo', 'turbo', 'storm'] } } })).toEqual({
      t: 'lobby', action: { k: 'options', options: { mutators: ['turbo', 'storm'] } },
    });
    expect(readMessage({ t: 'lobby', action: { k: 'options', options: { missionId: null } } })).not.toBeNull();
    expect(readMessage({ t: 'lobby', action: { k: 'ai', slot: 3, difficulty: 'hard' } })).toEqual({ t: 'lobby', action: { k: 'ai', slot: 3, difficulty: 'hard' } });
    expect(readMessage({ t: 'lobby', action: { k: 'title', title: ` social${'!'.repeat(50)}`, color: 3 } })).toEqual({ t: 'lobby', action: { k: 'title', title: `social${'!'.repeat(34)}` } });
  });

  it.each([
    { k: 'options', options: { teamSize: 4 } },
    { k: 'options', options: { mutators: ['turbo', 'triche'] } },
    { k: 'options', options: { missionId: '../../etc' } },
    { k: 'ai', slot: 3, difficulty: 'god' },
    { k: 'swap', a: 0, b: 6 },
    { k: 'color', color: 12 },
    { k: 'race', race: 'elves' },
  ])('refuse %j', (action) => {
    expect(readMessage({ t: 'lobby', action })).toBeNull();
  });

  it('nettoie les textes sans casser les emojis composés', () => {
    expect(tidy('a\u0000b\u200b\t c', 10)).toBe('a b c');
    expect(tidy('👨‍👩‍👧', 10)).toBe('👨‍👩‍👧');
    expect(tidy('x'.repeat(50), 20)).toHaveLength(20);
    expect(tidy(12, 20)).toBe('');
  });
});
