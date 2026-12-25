import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { Accounts } from '../../server/accounts';
import { Files } from '../../server/files';
import { startServer, type Server } from '../../server/main';
import type { Profile } from '../../src/app/contracts';
import { DEFAULT_PROFILE } from '../../src/app/defaults';
import { mergeProfiles, readProfile, sameProfile } from '../../src/app/profile';

const PASS = 'vive le carton';
const blank = (over: Partial<Profile> = {}): Profile => ({ ...structuredClone(DEFAULT_PROFILE), ...over });

describe('réunir deux profils', () => {
  const base = blank({ name: 'Zoé', xp: 100 });
  base.stats.wins = 2;
  base.stats.byRace.humans = { games: 3, wins: 2 };
  it('additionne ce que chaque appareil a gagné depuis leur dernier point commun', () => {
    const mine = structuredClone(base);
    Object.assign(mine, { xp: 150, unlockedTitles: ['rookie', 'firstWin'], missions: { humans_1: 2 }, tutorialDone: true });
    mine.stats.byRace.humans = { games: 4, wins: 3 };
    mine.stats.bestWave = 7;
    const theirs = structuredClone(base);
    Object.assign(theirs, { xp: 130, unlockedTitles: ['rookie', 'goodSport'], missions: { humans_1: 3, humans_2: 1 } });
    theirs.stats.byRace.undead = { games: 1, wins: 1 };
    theirs.stats.bestWave = 5;
    const all = mergeProfiles(base, mine, theirs);
    expect(all).toMatchObject({ xp: 180, missions: { humans_1: 3, humans_2: 1 }, tutorialDone: true });
    expect(all.unlockedTitles.sort()).toEqual(['firstWin', 'goodSport', 'rookie']);
    expect(all.stats).toMatchObject({ wins: 2, bestWave: 7, byRace: { humans: { games: 4, wins: 3 }, undead: { games: 1, wins: 1 } } });
  });
  it('ne prend le nom et la couleur d’ici que s’ils y ont changé', () => {
    const [mine, theirs] = [{ ...base, color: 3 }, { ...base, name: 'Zoé la Terreur', color: 1 }];
    expect(mergeProfiles(base, mine, theirs)).toMatchObject({ name: 'Zoé la Terreur', color: 3 });
  });
  it('relit un profil douteux sans s’y laisser prendre', () => {
    expect(readProfile(null)).toEqual(DEFAULT_PROFILE);
    const odd = JSON.parse('{"name":"\\u0000 Un nom beaucoup trop long pour tenir ","xp":-4,"color":7,"title":"legend","unlockedTitles":["x y",3,"legend"],"stats":{"wins":1e99,"kills":"12","byRace":{"__proto__":{"games":1},"constructor":{"games":2},"humans":{"games":2.7}}},"missions":{"humans_1":9,"humans_2":0,"toString":2}}');
    const p = readProfile(odd);
    expect(p).toMatchObject({ name: 'Un nom beaucoup trop', xp: 0, color: 0, title: 'legend', unlockedTitles: ['rookie', 'legend'], missions: { humans_1: 3 } });
    expect(p.stats).toMatchObject({ wins: 1e9, kills: 0, byRace: { humans: { games: 2, wins: 0 } } });
    expect([Object.keys(p.stats.byRace), Object.keys(p.missions)]).toEqual([['humans'], ['humans_1']]);
  });
});

/* Le vrai serveur, de vraies sockets, et plusieurs appareils : chacun a sa mémoire et sa copie du jeu. */
interface Device {
  disk: Map<string, string>;
  account: typeof import('../../src/app/account');
  store: typeof import('../../src/app/store');
}

let dir: string;
let server: Server;
let url: string;
const start = async (port = 0): Promise<void> => {
  server = await startServer({ port, limits: { calls: 100_000 }, accounts: new Accounts({ store: new Files(dir), cost: 16, limits: { tries: 1000, creations: 1000 } }) });
  url = `ws://127.0.0.1:${server.port}`;
};
beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'comptes-'));
  vi.stubGlobal('WebSocket', WebSocket);
  await start();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const use = (disk: Map<string, string>): void =>
  void vi.stubGlobal('localStorage', { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, v), removeItem: (k: string) => void disk.delete(k) });
async function device(name = '', disk = new Map<string, string>()): Promise<Device> {
  use(disk);
  if (!disk.has('tapertou.settings')) disk.set('tapertou.settings', JSON.stringify({ server: url }));
  vi.resetModules();
  const d = { disk, store: await import('../../src/app/store'), account: await import('../../src/app/account') };
  if (name) d.store.patchProfile({ name });
  return d;
}
/** Le même appareil, page rechargée. */
const reload = (d: Device): Promise<Device> => device('', d.disk);
const xp = (d: Device): number => d.store.profile.peek().xp;
const play = (d: Device, gain: number): void => {
  use(d.disk);
  d.store.refresh();
  d.store.patchProfile({ xp: xp(d) + gain, stats: { ...d.store.profile.peek().stats, games: d.store.profile.peek().stats.games + 1 } });
};
const sync = async (d: Device): Promise<string> => {
  use(d.disk);
  await d.account.syncNow();
  return d.account.sync.peek();
};

describe('un compte, plusieurs appareils', () => {
  it('verse la progression de l’appareil dans le compte, et la retrouve ailleurs', async () => {
    const pc = await device('Loïc');
    play(pc, 120);
    expect(await pc.account.createAccount('loic', PASS)).toMatch(/-/);
    expect(await sync(pc)).toBe('fresh');
    const phone = await device();
    expect(await phone.account.signIn('Loic', PASS)).toBe(false);
    expect(await sync(phone)).toBe('fresh');
    expect(phone.store.profile.peek()).toMatchObject({ name: 'Loïc', xp: 120, stats: { games: 1 } });
  });

  it('additionne deux parties jouées sans réseau', async () => {
    const pc = await device('Loïc');
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    const phone = await device();
    await phone.account.signIn('loic', PASS);
    await sync(phone);
    await server.close();
    play(pc, 100);
    play(phone, 30);
    expect([await sync(pc), await sync(phone)]).toEqual(['late', 'late']);
    await start(server.port);
    for (const d of [pc, phone, pc]) expect(await sync(d)).toBe('fresh');
    expect([xp(pc), xp(phone), pc.store.profile.peek().stats.games]).toEqual([130, 130, 2]);
  });

  it('ne compte pas double quand la réponse se perd et que la page se recharge', async () => {
    let pc = await device('Loïc');
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    play(pc, 50);
    // La demande arrive, la réponse jamais.
    class Deaf extends WebSocket {}
    Object.defineProperty(Deaf.prototype, 'onmessage', { set: () => {}, get: () => null });
    vi.stubGlobal('WebSocket', Deaf);
    use(pc.disk);
    void pc.account.syncNow();
    await vi.waitFor(() => expect(JSON.parse(readFileSync(path.join(dir, readdirSync(dir)[0]!), 'utf8')).profile.xp).toBe(50));
    vi.stubGlobal('WebSocket', WebSocket);
    pc = await reload(pc);
    expect(pc.store.linked.peek()!.pending).not.toBeNull();
    play(pc, 7);
    expect(await sync(pc)).toBe('fresh');
    expect(xp(pc)).toBe(57);
  });

  it('demande avant d’ajouter la progression d’un appareil, et ne l’ajoute qu’une fois', async () => {
    const pc = await device('Loïc');
    play(pc, 100);
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    const phone = await device('Le téléphone');
    play(phone, 40);
    expect(await phone.account.signIn('loic', PASS)).toBe(true);
    await sync(phone);
    expect([xp(phone), phone.store.profile.peek().name]).toEqual([100, 'Loïc']);
    phone.account.takeLocal();
    await sync(phone);
    expect([xp(phone), phone.store.profile.peek().name]).toEqual([140, 'Loïc']);
    expect(await phone.account.signOut()).toBe(true);
    expect(phone.store.profile.peek()).toEqual(DEFAULT_PROFILE);
    expect(await phone.account.signIn('loic', PASS)).toBe(false);
    await sync(phone);
    expect(xp(phone)).toBe(140);
  });

  it('garde à part la progression qu’on n’ajoute pas, et la rend en sortant', async () => {
    const pc = await device('Loïc');
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    let shared = await device('Tonton');
    play(shared, 40);
    await shared.account.signIn('loic', PASS);
    play(shared, 5);
    await sync(shared);
    shared = await reload(shared);
    expect([xp(shared), shared.store.profile.peek().name]).toEqual([5, 'Loïc']);
    await shared.account.signOut();
    expect([xp(shared), shared.store.profile.peek().name]).toEqual([40, 'Tonton']);
    shared = await reload(shared);
    expect([xp(shared), shared.store.linked.peek()]).toEqual([40, null]);
  });

  it('prévient avant une sortie qui perdrait quelque chose', async () => {
    const pc = await device('Loïc');
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    await server.close();
    play(pc, 12);
    expect(await pc.account.signOut()).toBe(false);
    expect(xp(pc)).toBe(12);
    expect(await pc.account.signOut(true)).toBe(true);
    expect(pc.store.linked.peek()).toBeNull();
    await start(server.port);
  });

  it('reconnecté après un changement de mot de passe, garde ce qui attendait', async () => {
    const [pc, phone] = [await device('Loïc'), await device()];
    use(pc.disk);
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    use(phone.disk);
    await phone.account.signIn('loic', PASS);
    await sync(phone);
    use(pc.disk);
    expect(await pc.account.changePassword(PASS, 'nouveau départ')).toMatch(/-/);
    expect(await sync(pc)).toBe('fresh');
    play(phone, 9);
    expect(await sync(phone)).toBe('out');
    const again = await reload(phone);
    expect([again.account.sync.peek(), xp(again)]).toEqual(['out', 9]);
    expect(await again.account.signIn('LOIC', 'nouveau départ')).toBe(false);
    expect(await sync(again)).toBe('fresh');
    await sync(pc);
    expect(xp(pc)).toBe(9);
  });

  it('un compte effacé laisse la progression sur l’appareil', async () => {
    const pc = await device('Loïc');
    play(pc, 20);
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    await expect(pc.account.deleteAccount('pas le bon')).rejects.toMatchObject({ problem: 'wrong' });
    await pc.account.deleteAccount(PASS);
    expect([pc.store.linked.peek(), xp(pc), pc.store.profile.peek().name]).toEqual([null, 20, 'Loïc']);
    expect(xp(await reload(pc))).toBe(20);
  });

  it('un nom avec des signes invisibles ne fait pas tourner l’envoi en rond', async () => {
    const pc = await device('Zoé \u{1F469}\u200D\u{1F680}');
    await pc.account.createAccount('loic', PASS);
    expect(await sync(pc)).toBe('fresh');
    const { rev } = pc.store.linked.peek()!;
    await sync(pc);
    expect(pc.store.linked.peek()!.rev).toBe(rev);
  });

  it('une sauvegarde plus ancienne remise sur le serveur ne fait rien reculer', async () => {
    const pc = await device('Loïc');
    play(pc, 100);
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    const file = path.join(dir, readdirSync(dir)[0]!);
    const old = readFileSync(file);
    play(pc, 400);
    await sync(pc);
    play(pc, 1);
    await sync(pc);
    writeFileSync(file, old);
    expect(await sync(pc)).toBe('fresh');
    expect([xp(pc), JSON.parse(readFileSync(file, 'utf8')).profile.xp]).toEqual([501, 501]);
  });

  it('un compte recréé sous le même identifiant n’est pas écrasé par un vieil appareil', async () => {
    const [pc, phone] = [await device('Loïc'), await device()];
    use(pc.disk);
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    use(phone.disk);
    await phone.account.signIn('loic', PASS);
    play(phone, 7);
    await sync(phone);
    use(pc.disk);
    await pc.account.deleteAccount(PASS);
    await pc.account.createAccount('loic', PASS);
    play(pc, 300);
    await sync(pc);
    expect(await sync(phone)).toBe('out');
    await phone.account.signIn('loic', PASS);
    expect(await sync(phone)).toBe('fresh');
    await sync(pc);
    expect(xp(pc)).toBeGreaterThanOrEqual(300);
    expect(xp(phone)).toBe(xp(pc));
  });

  it('un compte perdu laisse partir avec une copie, à verser dans un autre, mais pas deux fois dans le même', async () => {
    const [pc, phone] = [await device('Loïc'), await device()];
    use(pc.disk);
    play(pc, 500);
    await pc.account.createAccount('loic', PASS);
    await sync(pc);
    pc.account.keepCopy();
    expect(xp(pc)).toBe(500);
    expect(await pc.account.signIn('loic', PASS)).toBe(true);
    pc.account.takeLocal();
    expect(await sync(pc)).toBe('fresh');
    expect(xp(pc)).toBe(500);
    pc.account.keepCopy();
    await pc.account.createAccount('autre', PASS);
    await sync(pc);
    use(phone.disk);
    await phone.account.signIn('autre', PASS);
    await sync(phone);
    expect(xp(phone)).toBe(500);
  });

  it('deux onglets du même navigateur ne se marchent pas dessus', async () => {
    const a = await device('Loïc');
    await a.account.createAccount('loic', PASS);
    await sync(a);
    const b = await reload(a);
    let total = 0;
    for (let i = 1; i <= 12; i++) {
      // Chacun son tour, puis les deux envois au même instant, ou l'un pendant que l'autre joue.
      play(a, i);
      play(b, 2 * i);
      total += 3 * i;
      const both = Promise.all([sync(a), i % 2 ? sync(b) : sync(a)]);
      if (i % 3 === 0) {
        play(b, 100);
        total += 100;
      }
      await both;
    }
    expect([await sync(a), await sync(b), await sync(a)]).toEqual(['fresh', 'fresh', 'fresh']);
    expect([xp(a), xp(b)]).toEqual([total, total]);
    const phone = await device();
    await phone.account.signIn('loic', PASS);
    await sync(phone);
    expect(xp(phone)).toBe(total);
    use(a.disk);
    await a.account.signOut();
    b.store.refresh();
    expect([b.store.linked.peek(), xp(b)]).toEqual([null, 0]);
  });

  it('cent parties au hasard sur trois appareils, coupures comprises : rien ne manque, rien ne double', async () => {
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const all = [await device('Loïc'), await device(), await device()];
    use(all[0]!.disk);
    await all[0]!.account.createAccount('loic', PASS);
    await sync(all[0]!);
    for (const d of all.slice(1)) {
      use(d.disk);
      await d.account.signIn('loic', PASS);
      await sync(d);
    }
    let total = 0;
    for (let i = 0; i < 100; i++) {
      const at = rnd(3);
      const gain = 1 + rnd(50);
      play(all[at]!, gain);
      total += gain;
      if (rnd(4) === 0) all[at] = await reload(all[at]!);
      if (rnd(3) > 0) await sync(all[rnd(3)]!);
    }
    for (const d of [...all, ...all]) expect(await sync(d)).toBe('fresh');
    expect(all.map(xp)).toEqual([total, total, total]);
    expect(all.every((d) => sameProfile(d.store.profile.peek(), all[0]!.store.profile.peek()))).toBe(true);
    expect(all[0]!.store.profile.peek().stats.games).toBe(100);
  });
});
