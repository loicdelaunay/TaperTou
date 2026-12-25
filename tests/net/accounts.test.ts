import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { Accounts, readAccountAsk, type Account, type AccountLimits, type AccountStore } from '../../server/accounts';
import { Files } from '../../server/files';
import { startServer, type Server } from '../../server/main';
import { ACCOUNT_VERSION, AccountError, askAccount, loginKey, passwordFlaw, type AccountAsk, type AccountReply } from '../../src/net/account';
import { Rooms } from '../../src/net/rooms';
import { ManualClock, RawClient } from './harness';

class Memory implements AccountStore {
  readonly all = new Map<string, string>();
  delay = 0;
  get size(): number {
    return this.all.size;
  }
  async read(key: string): Promise<Account | null> {
    if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
    const text = this.all.get(key);
    return text ? (JSON.parse(text) as Account) : null;
  }
  async write(key: string, a: Account): Promise<void> {
    this.all.set(key, JSON.stringify(a));
  }
  async remove(key: string): Promise<void> {
    this.all.delete(key);
  }
  keys(): string[] {
    return [...this.all.keys()];
  }
}

const PASS = 'vive le carton';
let clock: ManualClock;
let store: Memory;
let desk: Accounts;
let day: number;
const open = (limits: Partial<AccountLimits> = {}): void => {
  clock = new ManualClock();
  store = new Memory();
  day = 20_000;
  // Un calcul léger : la solidité du vrai ne change rien à ce qu'on vérifie ici.
  desk = new Accounts({ store, clock, limits: { tries: 1000, creations: 1000, ...limits }, cost: 16, today: () => day });
};
beforeEach(() => open());

const ask = async (a: AccountAsk, from = 'maison'): Promise<AccountReply & { problem?: string }> => (await desk.handle(ACCOUNT_VERSION, a, from)) as never;
const create = (login = 'Loïc', password = PASS, from?: string): ReturnType<typeof ask> => ask({ k: 'create', login, password }, from);
const login = (name = 'Loïc', password = PASS, from?: string): ReturnType<typeof ask> => ask({ k: 'login', login: name, password }, from);
const push = (token: string, rev: number, id: string, profile: object): ReturnType<typeof ask> => ask({ k: 'sync', login: 'Loïc', token, rev, push: { id, profile } });

describe('comptes', () => {
  it('se créent, puis s’ouvrent depuis un autre appareil', async () => {
    const a = await create();
    expect(a).toMatchObject({ login: 'Loïc', rev: 0, profile: null });
    expect(a.recovery).toMatch(/^([B-Z]{4}-){3}[B-Z]{4}$/);
    await push(a.token!, 0, 'un', { xp: 120 });
    const b = await login('  LOÏC ');
    expect(b).toMatchObject({ login: 'Loïc', rev: 1, profile: { xp: 120 } });
    expect(b.token).not.toBe(a.token);
    expect(b.recovery).toBeUndefined();
  });

  it('ne gardent ni mot de passe, ni code, ni laissez-passer lisibles', async () => {
    const a = await create();
    const [text] = [...store.all.values()];
    for (const secret of [PASS, a.token!, a.recovery!, a.recovery!.replace(/-/g, '')]) expect(text).not.toContain(secret);
  });

  it('refusent un identifiant pris, quelle que soit sa graphie', async () => {
    await create();
    expect((await create('loïc', 'un autre mot')).problem).toBe('taken');
    // « ï » en un signe, ou « i » suivi d'un tréma.
    expect((await create('loïc'.normalize('NFD'))).problem).toBe('taken');
  });

  it('ne disent pas si c’est l’identifiant ou le mot de passe qui est faux', async () => {
    await create();
    const [a, b, c] = [await login('Loïc', 'pas le bon'), await login('personne'), await login('!!', 'x')];
    expect([a, b, c]).toEqual(Array(3).fill({ t: 'account', problem: 'wrong' }));
  });

  it('n’acceptent qu’un laissez-passer valable, et pour ce compte seulement', async () => {
    const [a, b] = [await create(), await create('Zoé')];
    expect((await ask({ k: 'sync', login: 'Loïc', token: b.token!, rev: 0, push: null })).problem).toBe('session');
    expect((await ask({ k: 'sync', login: 'personne', token: a.token!, rev: 0, push: null })).problem).toBe('session');
    await ask({ k: 'logout', login: 'Loïc', token: a.token! });
    expect((await push(a.token!, 0, 'un', { xp: 1 })).problem).toBe('session');
  });

  it('ne comptent pas deux fois un envoi dont la réponse s’est perdue', async () => {
    const a = await create();
    expect(await push(a.token!, 0, 'un', { xp: 50 })).toMatchObject({ rev: 1, accepted: true });
    expect(await push(a.token!, 0, 'un', { xp: 50 })).toMatchObject({ rev: 1, accepted: true, profile: { xp: 50 } });
  });

  it('reconnaissent un envoi perdu, même après cent autres venus d’ailleurs', async () => {
    const [a, b] = [await create(), await login()];
    await push(a.token!, 0, 'perdu', { xp: 1 });
    for (let i = 1; i <= 100; i++) await push(b.token!, i, `n${i}`, { xp: i });
    expect(await push(a.token!, 0, 'perdu', { xp: 1 })).toMatchObject({ accepted: true, rev: 101 });
  });

  it('refusent un envoi fondé sur une version dépassée, et donnent la bonne', async () => {
    const a = await create();
    const b = await login();
    await push(a.token!, 0, 'un', { xp: 50 });
    expect(await push(b.token!, 0, 'deux', { xp: 30 })).toMatchObject({ rev: 1, accepted: false, profile: { xp: 50 } });
    expect(await push(b.token!, 1, 'trois', { xp: 80 })).toMatchObject({ rev: 2, accepted: true });
  });

  it('traitent une demande à la fois : deux envois ensemble ne s’écrasent pas', async () => {
    const a = await create();
    store.delay = 5;
    const [x, y] = await Promise.all([push(a.token!, 0, 'x', { xp: 1 }), push(a.token!, 0, 'y', { xp: 2 })]);
    expect([x.accepted, y.accepted]).toEqual([true, false]);
    expect(y.profile).toEqual({ xp: 1 });
  });

  it('rendent la main avec le code de secours, une seule fois, et font sortir les autres', async () => {
    const a = await create();
    expect((await ask({ k: 'recover', login: 'Loïc', code: 'BBBB-BBBB-BBBB-BBBB', next: 'nouveau départ' })).problem).toBe('wrong');
    const b = await ask({ k: 'recover', login: 'loïc', code: a.recovery!.toLowerCase().replace(/-/g, ' '), next: 'nouveau départ' });
    expect(b.token).toBeTruthy();
    expect(b.recovery).not.toBe(a.recovery);
    expect((await ask({ k: 'recover', login: 'Loïc', code: a.recovery!, next: 'encore un autre' })).problem).toBe('wrong');
    expect((await login()).problem).toBe('wrong');
    expect((await login('Loïc', 'nouveau départ')).problem).toBeUndefined();
    expect((await ask({ k: 'sync', login: 'Loïc', token: a.token!, rev: 0, push: null })).problem).toBe('session');
  });

  it('un code vide ou un compte inconnu ne donnent rien', async () => {
    await create();
    for (const who of ['Loïc', 'personne']) for (const code of ['----', '1234']) expect((await ask({ k: 'recover', login: who, code, next: 'nouveau départ' })).problem).toBe('wrong');
  });

  it('changent de mot de passe et s’effacent, mais seulement avec l’ancien', async () => {
    const a = await create();
    const other = await login();
    expect((await ask({ k: 'password', login: 'Loïc', token: a.token!, password: 'pas le bon', next: 'nouveau départ' })).problem).toBe('wrong');
    const b = await ask({ k: 'password', login: 'Loïc', token: a.token!, password: PASS, next: 'nouveau départ' });
    expect(b.recovery).toMatch(/^[B-Z-]{19}$/);
    expect((await ask({ k: 'sync', login: 'Loïc', token: other.token!, rev: 0, push: null })).problem).toBe('session');
    expect((await ask({ k: 'delete', login: 'Loïc', token: b.token!, password: PASS })).problem).toBe('wrong');
    expect((await ask({ k: 'delete', login: 'Loïc', token: b.token!, password: 'nouveau départ' })).problem).toBeUndefined();
    expect(store.size).toBe(0);
    expect((await create()).problem).toBeUndefined();
  });

  it('oublient un appareil qui n’est pas revenu depuis plus d’un an, et le plus ancien au-delà de douze', async () => {
    const a = await create();
    for (let i = 0; i < 12; i++) await login();
    expect((await ask({ k: 'sync', login: 'Loïc', token: a.token!, rev: 0, push: null })).problem).toBe('session');
    const b = await login();
    day += 399;
    expect((await ask({ k: 'sync', login: 'Loïc', token: b.token!, rev: 0, push: null })).problem).toBeUndefined();
    day += 399;
    expect((await ask({ k: 'sync', login: 'Loïc', token: b.token!, rev: 0, push: null })).problem).toBeUndefined();
    // Douze visites plus tard, c'est le moins vu qui sort, et non le premier relié.
    day += 1;
    await ask({ k: 'sync', login: 'Loïc', token: b.token!, rev: 0, push: null });
    for (let i = 0; i < 11; i++) await login();
    expect((await ask({ k: 'sync', login: 'Loïc', token: b.token!, rev: 0, push: null })).problem).toBeUndefined();
    day += 401;
    expect((await ask({ k: 'sync', login: 'Loïc', token: b.token!, rev: 0, push: null })).problem).toBe('session');
  });
});

describe('comptes face à la foule', () => {
  it('comptent les essais de chaque adresse, sans gêner les autres', async () => {
    open({ tries: 5, trySeconds: 20 });
    await create('Loïc', PASS, 'maison');
    for (let i = 0; i < 5; i++) expect((await login('Loïc', `essai numéro ${i}`, 'pirate')).problem).toBe('wrong');
    expect((await login('Loïc', PASS, 'pirate')).problem).toBe('busy');
    expect((await login('Loïc', PASS, 'maison')).problem).toBeUndefined();
    clock.advance(20_000);
    expect((await login('Loïc', PASS, 'pirate')).problem).toBeUndefined();
  });

  it('comptent les échecs sur un compte, même venus de partout, sans enfermer son joueur dehors', async () => {
    open({ misses: 10, missSeconds: 60, spare: 2, spareSeconds: 600 });
    const a = await create();
    for (let i = 0; i < 10; i++) expect((await login('Loïc', `essai numéro ${i}`, `adresse ${i}`)).problem).toBe('wrong');
    // Le harceleur n'a plus que deux essais par voisinage ; un autre bloc du même abonné n'y change rien.
    const tries: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) tries.push((await login('Loïc', 'encore un essai', `2001:db8:1:${i}`)).problem);
    expect(tries).toEqual(['wrong', 'wrong', 'busy', 'busy']);
    expect((await push(a.token!, 0, 'un', { xp: 1 })).accepted).toBe(true);
    expect((await login('Loïc', PASS, 'maison')).problem).toBeUndefined();
    expect((await ask({ k: 'recover', login: 'Loïc', code: a.recovery!, next: 'nouveau départ' }, 'maison')).problem).toBeUndefined();
  });

  it('réunissent les blocs d’adresses d’un même abonné', async () => {
    open({ tries: 5, creations: 2 });
    const at = (i: number): string => `2001:db8:1:${i.toString(16)}`;
    const all: (string | undefined)[] = [];
    for (let i = 0; i < 40; i++) all.push((await login('Loïc', 'essai au hasard', at(i))).problem);
    expect(all.filter((x) => x === 'wrong')).toHaveLength(20);
    expect((await login('Loïc', PASS, '2001:db8:2:0')).problem).toBe('wrong');
  });

  it('ne laissent pas des essais au hasard retarder les appareils reliés', async () => {
    const a = await create();
    const noise = Array.from({ length: 12 }, (_, i) => login('Loïc', 'essai au hasard', `adresse ${i}`));
    expect((await push(a.token!, 0, 'un', { xp: 1 })).accepted).toBe(true);
    await Promise.all(noise);
  });

  it('rendent la place des comptes jamais utilisés, et d’eux seuls', async () => {
    const a = await create();
    await push(a.token!, 0, 'un', { xp: 1 });
    await create('Vide');
    day += 31;
    await create('Neuf');
    await vi.waitFor(() => expect(store.size).toBe(2));
    expect((await login('Loïc')).problem).toBeUndefined();
    expect((await login('Vide')).problem).toBe('wrong');
  });

  it('limitent les créations, par adresse, pour tous, et au total', async () => {
    open({ creations: 2 });
    const from = async (n: string, who: string): Promise<string | undefined> => (await create(n, PASS, who)).problem;
    expect([await from('un un', 'a'), await from('deux', 'a'), await from('trois', 'a'), await from('quatre', 'a'), await from('cinq', 'b')]).toEqual(['bad', undefined, undefined, 'busy', undefined]);
    open({ creationsAll: 3 });
    for (const n of ['aaa', 'bbb', 'ccc']) expect(await from(n, n)).toBeUndefined();
    expect(await from('ddd', 'ddd')).toBe('busy');
    open({ accounts: 2 });
    const made = await Promise.all(['aaa', 'bbb', 'ccc', 'ddd'].map((n) => from(n, n)));
    expect(made.filter((x) => x === undefined)).toHaveLength(2);
  });

  it('refusent plutôt que d’empiler les calculs', async () => {
    open({ hashing: 1, waiting: 4, waitingEach: 2 });
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => login(`joueur${i}`, PASS, i < 6 ? 'foule' : `autre ${i}`)));
    expect(all.map((r) => r.problem)).toEqual(['wrong', 'wrong', 'wrong', 'busy', 'busy', 'busy', 'wrong', 'wrong']);
    expect((await login('joueur')).problem).toBe('wrong');
  });

  it('oublient les adresses dont la réserve est pleine', async () => {
    open({ tries: 3, trySeconds: 1, misses: 3, missSeconds: 1 });
    for (let i = 0; i < 50; i++) await login(`joueur${i}`, PASS, `adresse ${i}`);
    clock.advance(120_000);
    await login();
    expect((desk as unknown as { buckets: Map<string, unknown> }).buckets.size).toBeLessThanOrEqual(3);
  });

  it('relisent chaque demande', () => {
    const good = { k: 'sync', login: 'Loïc', token: 'x', rev: 0, push: { id: 'a', profile: { xp: 1 } } };
    expect(readAccountAsk(ACCOUNT_VERSION, good)).toEqual(good);
    let deep: object = {};
    for (let i = 0; i < 40; i++) deep = { deep };
    const odd: unknown[] = [
      null, [], 'x', { k: 'constructor', login: 'x' }, { k: 'create', login: 'x' }, { k: 'create', login: 12, password: PASS }, { k: 'login', login: 'x', password: 'y'.repeat(500) },
      { ...good, rev: 1.5 }, { ...good, rev: '1' }, { ...good, token: '' }, { ...good, push: 3 }, { ...good, push: { id: '', profile: {} } }, { ...good, push: { id: 'a', profile: [] } },
      { ...good, push: { id: 'a', profile: { x: 'y'.repeat(13_000) } } }, { ...good, push: { id: 'a', profile: { x: 'é'.repeat(7000) } } }, { ...good, push: { id: 'a', profile: deep } },
    ];
    for (const m of odd) expect(readAccountAsk(ACCOUNT_VERSION, m), JSON.stringify(m)?.slice(0, 80)).toBeNull();
    expect(readAccountAsk(ACCOUNT_VERSION + 1, good)).toBeNull();
  });
});

describe('identifiants et mots de passe', () => {
  it('disent ce qui va', () => {
    expect(['loic', 'Zoé_42', 'a.b', '日本語'].map((x) => loginKey(x) !== null)).toEqual([true, true, true, true]);
    expect(['ab', ' ', 'deux mots', '.point', 'a/../b', 'x'.repeat(25), '<b>ok</b>', 'a\u0000b'].map(loginKey)).toEqual(Array(8).fill(null));
  });
  it('écartent les mots de passe que tout le monde essaie', () => {
    expect(['court', '12345678', 'azerty123', 'motdepasse1', 'aaaaaaaa', 'tapertou2026', 'loic1234'].map((p) => passwordFlaw(p, 'loic'))).toEqual(['short', ...Array(6).fill('obvious')]);
    expect(['vive le carton', 'k8Zp-tr0mbone', 'loic aime les crocos'].map((p) => passwordFlaw(p, 'loic'))).toEqual([null, null, null]);
  });
});

describe('comptes par la porte des parties', () => {
  it('répondent, puis raccrochent ; sans dossier, le serveur le dit', async () => {
    clock = new ManualClock();
    const call = { t: 'account', v: ACCOUNT_VERSION, ask: { k: 'create', login: 'Loïc', password: PASS } };
    const none = new RawClient(new Rooms({ clock })).say(call);
    await vi.waitFor(() => expect(none.closed).toBe(true));
    expect(none.inbox).toEqual([{ t: 'account', problem: 'off' }]);
    const some = new RawClient(new Rooms({ clock, accounts: desk })).say(call).say(call);
    await vi.waitFor(() => expect(some.closed).toBe(true));
    expect(some.inbox).toHaveLength(1);
    expect(some.inbox[0]).toMatchObject({ t: 'account', login: 'Loïc' });
  });
});

describe('comptes sur le disque, par de vraies sockets', () => {
  let dir: string;
  let server: Server;
  const url = (): string => `ws://127.0.0.1:${server.port}`;
  const start = async (): Promise<void> => void (server = await startServer({ port: 0, accounts: new Accounts({ store: new Files(dir), cost: 16 }) }));
  beforeEach(async () => {
    vi.stubGlobal('WebSocket', WebSocket);
    dir = mkdtempSync(path.join(tmpdir(), 'comptes-'));
    await start();
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('survivent au redémarrage du serveur', async () => {
    const a = await askAccount(url(), { k: 'create', login: 'Loïc', password: PASS });
    await askAccount(url(), { k: 'sync', login: 'Loïc', token: a.token!, rev: 0, push: { id: 'un', profile: { xp: 77 } } });
    await server.close();
    const [file] = readdirSync(dir);
    expect(file).toMatch(/^[0-9a-f]{64}\.json$/);
    expect(statSync(path.join(dir, file!)).mode & 0o077).toBe(0);
    // Une écriture coupée net par une panne de courant.
    writeFileSync(path.join(dir, `${'a'.repeat(64)}.3.neuf`), '{"v":1,');
    await start();
    expect(readdirSync(dir)).toEqual([file]);
    expect(await askAccount(url(), { k: 'sync', login: 'Loïc', token: a.token!, rev: 0, push: null })).toMatchObject({ rev: 1, profile: { xp: 77 } });
    expect(await (await fetch(url().replace('ws', 'http'))).json()).toMatchObject({ accounts: true });
    await askAccount(url(), { k: 'delete', login: 'Loïc', token: a.token!, password: PASS });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('un fichier abîmé n’arrête que son compte', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    await askAccount(url(), { k: 'create', login: 'Loïc', password: PASS });
    writeFileSync(path.join(dir, readdirSync(dir)[0]!), '{');
    await expect(askAccount(url(), { k: 'login', login: 'Loïc', password: PASS })).rejects.toMatchObject({ problem: 'busy' });
    expect((await askAccount(url(), { k: 'create', login: 'Zoé', password: PASS })).token).toBeTruthy();
    expect(quiet.mock.calls.flat().join()).not.toMatch(/Loïc|carton/);
    quiet.mockRestore();
  });

  it('un serveur d’avant les comptes, ou éteint, est reconnu', async () => {
    const old = await startServer({ port: 0 });
    await expect(askAccount(`ws://127.0.0.1:${old.port}`, { k: 'login', login: 'Loïc', password: PASS })).rejects.toMatchObject({ problem: 'off' });
    await old.close();
    await expect(askAccount(`ws://127.0.0.1:${old.port}`, { k: 'login', login: 'Loïc', password: PASS })).rejects.toBeInstanceOf(AccountError);
  });
});
