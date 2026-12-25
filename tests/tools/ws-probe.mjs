/**
 * Un joueur minuscule, pour essayer le serveur de jeu à travers nginx sans rien installer : il ouvre un WebSocket sur 127.0.0.1:443 sous le
 * vrai nom du site, demande la liste des parties et affiche la première réponse. Avec --play, il ouvre une partie et y reste.
 * Avec --account, il crée un compte (create) ou l'ouvre (login).
 * Usage : node ws-probe.mjs [--origin https://…] [--play secondes] [--account create|login]
 */
import { randomBytes } from 'node:crypto';
import https from 'node:https';
import { parseArgs } from 'node:util';

const { values: { origin, play, account } } = parseArgs({ options: { origin: { type: 'string', default: 'https://loicdelaunay.com' }, play: { type: 'string', default: '0' }, account: { type: 'string', default: '' } } });
const stay = Number(play);
const protocol = Number(process.env.PROTOCOL ?? 2);

/** Une trame de texte d'un client : toujours masquée. */
function frame(text) {
  const data = Buffer.from(text);
  const mask = randomBytes(4);
  const head = data.length < 126 ? Buffer.from([0x81, 0x80 | data.length]) : Buffer.from([0x81, 0xfe, data.length >> 8, data.length & 255]);
  return Buffer.concat([head, mask, data.map((b, i) => b ^ mask[i % 4])]);
}

const req = https.request({
  host: '127.0.0.1', port: 443, servername: 'loicdelaunay.com', rejectUnauthorized: false, path: '/tapertou-server',
  headers: { Host: 'loicdelaunay.com', Origin: origin, Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': randomBytes(16).toString('base64'), 'Sec-WebSocket-Version': '13' },
});
req.on('response', (res) => {
  console.log(`refus ${res.statusCode}`);
  process.exit(1);
});
req.on('error', (e) => {
  console.log(`erreur ${e.message}`);
  process.exit(1);
});
req.on('upgrade', (_, socket) => {
  let seen = '';
  socket.on('data', (d) => {
    if (seen || d[0] !== 0x81) return;
    const text = d.subarray(d[1] === 126 ? 4 : 2).toString();
    seen = 'oui';
    if (!stay) {
      console.log(text);
      process.exit(0);
    }
    // Le code et le secret : on se présente en hôte.
    const { secret } = JSON.parse(text);
    socket.write(frame(JSON.stringify({ t: 'hello', hello: { protocol, version: '1.0.0', name: 'Essai', title: '', color: 0, token: secret, at: null } })));
    setInterval(() => socket.write(frame('{"t":"pong","n":0}')), 1000);
    setTimeout(() => {
      console.log('resté jusqu\'au bout');
      process.exit(0);
    }, stay * 1000);
  });
  socket.on('close', () => {
    console.log('raccroché');
    process.exit(1);
  });
  const lists = ['modes', 'paces', 'maps', 'mutators', 'races', 'difficulties', 'personalities', 'roles', 'baseRoles', 'turrets', 'techs', 'pings'];
  const create = { k: 'create', version: '1.0.0', name: 'Essai', open: false, words: Object.fromEntries(lists.map((l) => [l, ['mot']])) };
  if (account) return socket.write(frame(JSON.stringify({ t: 'account', v: 1, ask: { k: account, login: 'essai', password: 'vive le carton' } })));
  socket.write(frame(JSON.stringify({ t: 'room', protocol, ask: stay ? create : { k: 'list' } })));
});
req.end();
setTimeout(() => {
  console.log('silence');
  process.exit(1);
}, 8000 + stay * 1000).unref();
