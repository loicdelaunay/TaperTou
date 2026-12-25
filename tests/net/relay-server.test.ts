import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { sourceOf, startServer, welcome, type Server } from '../../server/main';
import { PROTOCOL } from '../../src/net/protocol';
import { WORDS } from '../../src/net/server';

/** De vraies sockets, sur ce PC. */
let server: Server | null = null;
const open: WebSocket[] = [];
afterEach(async () => {
  for (const ws of open.splice(0)) ws.terminate();
  await server?.close();
  server = null;
});

type Heard = { t: string; [k: string]: unknown };
/** Un client : ce qu'il a entendu, et de quoi attendre la suite. */
async function dial(headers: Record<string, string> = {}): Promise<{ ws: WebSocket; say: (m: object) => void; next: () => Promise<Heard>; gone: Promise<number> }> {
  const ws = new WebSocket(`ws://127.0.0.1:${server!.port}/tapertou-server`, { headers });
  open.push(ws);
  const heard: Heard[] = [];
  let wake = (): void => {};
  ws.on('message', (d) => {
    heard.push(JSON.parse(String(d)) as Heard);
    wake();
  });
  const gone = new Promise<number>((r) => ws.once('close', r));
  await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
  return {
    ws, gone,
    say: (m) => ws.send(JSON.stringify(m)),
    next: async () => {
      while (heard.length === 0) await new Promise<void>((r) => (wake = r));
      return heard.shift()!;
    },
  };
}
const room = (ask: object): object => ({ t: 'room', protocol: PROTOCOL, ask });
const hello = (name: string, token: string | null): object => ({ t: 'hello', hello: { protocol: PROTOCOL, version: '1', name, title: '', color: 0, token, at: null } });
const create = room({ k: 'create', version: '1', name: 'Essai', open: true, words: WORDS });

describe('serveur de jeu, sur de vraies sockets', () => {
  it('ouvre une partie, y fait entrer un ami et compte ses joueurs', async () => {
    server = await startServer({ port: 0 });
    const zoe = await dial({ Origin: 'app://game' });
    zoe.say(create);
    const { code, secret } = (await zoe.next()) as unknown as { code: string; secret: string };
    zoe.say(hello('Zoé', secret));
    expect((await zoe.next()).t).toBe('welcome');
    const lea = await dial();
    lea.say(room({ k: 'join', code }));
    expect(await lea.next()).toEqual({ t: 'room', code, secret: null });
    lea.say(hello('Léa', null));
    expect((await lea.next()).t).toBe('welcome');
    const health = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(await health.json()).toEqual({ tapertou: 'serveur de jeu en ligne', version: __APP_VERSION__, protocol: PROTOCOL, accounts: false, rooms: 1, players: 2 });
  });

  it('prévient les joueurs quand il s’arrête', async () => {
    server = await startServer({ port: 0 });
    const zoe = await dial();
    zoe.say(create);
    zoe.say(hello('Zoé', ((await zoe.next()) as unknown as { secret: string }).secret));
    await zoe.next();
    await zoe.next();
    await server.close();
    expect(await zoe.next()).toEqual({ t: 'closed', reason: 'closed' });
  });

  it('coupe un message démesuré ou binaire sans tomber', async () => {
    server = await startServer({ port: 0 });
    const big = await dial();
    big.ws.send('x'.repeat(3 * 1024 * 1024));
    expect(await big.gone).toBe(1009);
    const odd = await dial();
    odd.ws.send(Buffer.from([1, 2, 3]));
    expect(await odd.next()).toMatchObject({ t: 'reject', reason: 'protocol' });
    const fine = await dial();
    fine.say(room({ k: 'list' }));
    expect(await fine.next()).toEqual({ t: 'rooms', rooms: [] });
  });

  it('refuse un autre site, et compte par vraie adresse', async () => {
    server = await startServer({ port: 0, limits: { linksEach: 1 } });
    await expect(dial({ Origin: 'https://ailleurs.test' })).rejects.toThrow('403');
    const a = await dial({ 'X-Real-IP': '203.0.113.7' });
    a.say(room({ k: 'list' }));
    expect((await a.next()).t).toBe('rooms');
    expect(await (await dial({ 'X-Real-IP': '203.0.113.7' })).next()).toMatchObject({ reason: 'busy' });
    const b = await dial({ 'X-Real-IP': '203.0.113.8' });
    b.say(room({ k: 'list' }));
    expect((await b.next()).t).toBe('rooms');
  });
});

describe('provenance', () => {
  const from = (remoteAddress: string, real?: string): string => sourceOf({ headers: real ? { 'x-real-ip': real } : {}, socket: { remoteAddress } } as never);
  it('ne croit que nginx, sur cette machine', () => {
    expect(from('127.0.0.1', '203.0.113.7')).toBe('203.0.113.7');
    expect(from('::ffff:127.0.0.1', '203.0.113.7')).toBe('203.0.113.7');
    expect(from('198.51.100.2', '203.0.113.7')).toBe('198.51.100.2');
    expect(from('127.0.0.1')).toBe('127.0.0.1');
    expect(from('127.0.0.1', '::ffff:203.0.113.7')).toBe('203.0.113.7');
  });
  it('réunit les adresses IPv6 d’un même abonné', () => {
    expect(from('::1', '2001:db8:1:2:aaaa::1')).toBe(from('::1', '2001:DB8:0001:2:bbbb:cccc:dddd:eeee'));
    expect(from('::1', '2001:db8::1')).toBe('2001:db8:0:0');
    expect(from('::1', '2001:db8:1:3::1')).not.toBe(from('::1', '2001:db8:1:2::1'));
  });
  it('accueille le site qui le porte, le jeu installé et les sites déclarés', () => {
    expect(welcome('https://loicdelaunay.com', 'loicdelaunay.com', [])).toBe(true);
    expect(welcome('app://game', 'loicdelaunay.com', [])).toBe(true);
    expect(welcome(undefined, 'loicdelaunay.com', [])).toBe(true);
    expect(welcome('https://ami.test', 'loicdelaunay.com', ['https://ami.test'])).toBe(true);
    for (const o of ['https://ailleurs.test', 'null', 'https://loicdelaunay.com.test', '']) expect(welcome(o || 'x', 'loicdelaunay.com', [])).toBe(false);
  });
});
