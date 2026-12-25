/**
 * Essai du vrai jeu dans Electron : page, pont natif, sécurité, partie en réseau, découverte, image et fermeture.
 * Usage : node tools/electron-smoke.mjs [--no-build] [--app chemin/de/l/exécutable] [--shot image.png]
 * Sans écran (serveur, conteneur), passe par xvfb-run. Code de sortie 1 si une vérification échoue.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { WebSocket as Socket } from 'ws';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const appPath = option('--app');
const shot = option('--shot') ?? path.join(root, 'dist', 'smoke.png');
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));

if (!appPath && !args.includes('--no-build')) {
  for (const [cmd, ...rest] of [['npx', 'vite', 'build', '--logLevel', 'warn'], ['node', 'tools/build-main.mjs']]) {
    if (spawnSync(cmd, rest, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0) process.exit(1);
  }
}

/* ── Lancement ── */

const profile = await mkdtemp(path.join(tmpdir(), 'tapertou-'));
const games = [];
/** Lance le jeu, toujours sur le même profil. `output` se remplit de ce qu'il écrit, `exited` donne son code de sortie. */
function launch(env = {}) {
  const journal = path.join(profile, `reseau-${games.length}.json`);
  const command = [
    appPath ?? createRequire(import.meta.url)('electron'), ...(appPath ? [] : [root]), '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--log-net-log=${journal}`,
  ];
  // Le bac à sable de Chromium refuse de démarrer en root, ce qui est le cas dans un conteneur.
  if (process.getuid?.() === 0) command.push('--no-sandbox');
  if (process.platform === 'linux' && !process.env.DISPLAY) command.unshift('xvfb-run', '-a', '-s', '-screen 0 1920x1080x24');
  const app = spawn(command[0], command.slice(1), { cwd: root, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
  const game = { app, journal, output: '', exited: new Promise((r) => app.once('exit', (code) => r(code))) };
  for (const stream of [app.stdout, app.stderr]) stream.on('data', (d) => (game.output += d));
  games.push(game);
  return game;
}

/** Tue les jeux encore ouverts et ce qu'ils ont lancé (Xvfb compris), puis sort. */
async function finish(code) {
  for (const { app } of games) {
    try {
      if (app.exitCode === null) process.platform === 'win32' ? app.kill() : process.kill(-app.pid, 'SIGKILL');
    } catch {
      // Déjà terminé.
    }
  }
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  process.exit(code);
}
const abort = (why) => {
  console.error(`✗ ${why}\n${games.map((g) => g.output.slice(-3000)).join('\n')}`);
  return finish(1);
};
setTimeout(() => abort('Rien ne répond depuis deux minutes.'), 120_000).unref();
process.once('uncaughtException', (e) => abort(e.stack));
process.once('unhandledRejection', (e) => abort(e?.stack ?? String(e)));

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(read, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await pause(50)) {
    const value = await read();
    if (value) return value;
  }
  return null;
}

/* ── Pilotage de la page ── */

/** Page du jeu, une fois ouverte. */
async function findPage(game) {
  const devtools = /DevTools listening on ws:\/\/([^/\s]+)/.exec(game.output)?.[1];
  if (!devtools) return null;
  const list = await fetch(`http://${devtools}/json/list`).then((r) => r.json(), () => []);
  return list.find((t) => t.type === 'page' && t.url.startsWith('app:')) ?? null;
}

/** Se branche sur la page : `send` parle à Chromium, `page` y exécute une fonction, `complaints` retient ses erreurs. */
async function attach(game) {
  const target = await until(() => findPage(game));
  if (!target) return abort('La page app:// ne s’ouvre pas.');
  const cdp = new Socket(target.webSocketDebuggerUrl, { maxPayload: 1 << 28 });
  await new Promise((resolve, reject) => cdp.once('open', resolve).once('error', reject));
  let calls = 0;
  const waiting = new Map();
  const complaints = [];
  cdp.on('message', (data) => {
    const m = JSON.parse(data);
    if (m.id) return waiting.get(m.id)?.(m);
    if (m.method === 'Runtime.exceptionThrown') complaints.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') complaints.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') complaints.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`.trim());
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++calls, resolve);
      cdp.send(JSON.stringify({ id: calls, method, params }));
    });
  /** Exécute une fonction dans la page et renvoie son résultat. */
  async function page(fn, ...params) {
    const expression = `(${fn})(${params.map((p) => JSON.stringify(p)).join(', ')})`;
    // Par défaut, ce canal contourne la politique de sécurité de la page : elle doit s'appliquer ici aussi.
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, allowUnsafeEvalBlockedByCSP: false });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  for (const domain of ['Page', 'Runtime', 'Log']) await send(`${domain}.enable`);
  await until(() => page(() => document.readyState === 'complete' && document.getElementById('app')?.childElementCount > 0));
  return { send, page, complaints };
}

const first = launch();
const { send, page, complaints } = await attach(first);

let failures = 0;
function check(what, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? '✓' : '✗'} ${what}${ok || detail === '' ? '' : ` : ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`);
}

/* ── Page et sécurité ── */

check('rien à signaler au démarrage', complaints.length === 0, complaints);
const facts = await page(async () => ({
  origin: location.origin,
  content: document.getElementById('app').childElementCount,
  bridge: { version: tapertou.version, lan: Object.keys(tapertou.lan), updater: Object.keys(tapertou.updater), window: Object.keys(tapertou.window) },
  node: [typeof require, typeof process, typeof module],
  asset: (await fetch(document.querySelector('script[src]').src)).headers.get('content-type'),
  range: await fetch('index.html', { headers: { range: 'bytes=0-9' } }).then(async (r) => [r.status, await r.text()]),
  missing: (await fetch('nulle-part.png')).status,
  outside: await fetch('app://game/..%2f..%2fpackage.json').then((r) => r.status),
  audio: new AudioContext().state,
}));
check('la page s’affiche depuis app://game', facts.origin === 'app://game' && facts.content > 0, facts);
check(`window.tapertou est là, en version ${version}`, facts.bridge.version === version && ['host', 'stop', 'discover'].every((k) => facts.bridge.lan.includes(k)), facts.bridge);
check('la page n’a pas accès à Node', facts.node.every((t) => t === 'undefined'), facts.node);
check('les fichiers ont le bon type, y compris par morceaux', /javascript/.test(facts.asset) && facts.range[0] === 206 && facts.range[1].length === 10, [facts.asset, facts.range]);
check('rien n’est servi hors du dossier du jeu', facts.missing === 404 && facts.outside === 403, [facts.missing, facts.outside]);
check('le son démarre sans clic', facts.audio === 'running', facts.audio);
check('plein écran au premier lancement', await until(() => page(() => tapertou.window.isFullscreen()), 5000));

const guarded = await page(async () => {
  const popup = window.open('http://exemple.invalid');
  let evaluated = false;
  try {
    evaluated = new Function('return true')();
  } catch {}
  const image = await new Promise((r) => Object.assign(new Image(), { onload: () => r('chargée'), onerror: () => r('bloquée'), src: 'http://127.0.0.1:9/x.png' }));
  const geolocation = await navigator.permissions.query({ name: 'geolocation' }).then((p) => p.state);
  location.href = 'http://exemple.invalid/';
  await new Promise((r) => setTimeout(r, 300));
  return { popup: popup === null, evaluated, image, geolocation, still: location.origin };
});
check('navigation, fenêtres, code injecté et permissions sont bloqués',
  guarded.popup && !guarded.evaluated && guarded.image === 'bloquée' && guarded.geolocation === 'denied' && guarded.still === 'app://game', guarded);
// Les refus provoqués jusqu'ici s'écrivent dans la console : ce sont les seules plaintes attendues.
complaints.length = 0;

const update = await page(async () => {
  const t = performance.now();
  // Sans Internet, elle répond aussi : par une erreur, que le jeu sait dire.
  return { found: await tapertou.updater.check().catch(() => null), ms: performance.now() - t };
});
check('la recherche de mise à jour répond', update.found === null && update.ms < 21_000, update);

/* ── Réseau local ── */

const { outputFiles } = await build({
  entryPoints: [path.join(root, 'src/net/index.ts')], bundle: true, write: false, format: 'iife', globalName: 'Net', footer: { js: 'globalThis.Net = Net;' },
  define: { __APP_VERSION__: JSON.stringify(version) }, target: 'chrome140', logLevel: 'error',
});
const client = path.join(profile, 'client.mjs');
await writeFile(client, outputFiles[0].text);
await import(pathToFileURL(client));
await send('Runtime.evaluate', { expression: outputFiles[0].text });

const hosted = await page(async () => {
  const found = (globalThis.found = []);
  tapertou.lan.discover((games) => found.splice(0, Infinity, ...games));
  const { port, addresses } = await tapertou.lan.host({ name: 'Partie d’essai', hostName: 'Hôte' });
  const reach = (url) =>
    new Promise((r) => {
      const ws = new WebSocket(url);
      ws.onopen = () => (ws.close(), r(true));
      ws.onerror = () => r(false);
    });
  const me = { name: 'Hôte', title: 'rookie', color: 0 };
  const conn = (globalThis.conn = await Net.connectLan(`127.0.0.1:${port}`, me));
  return { port, addresses, loopback: await reach(`ws://127.0.0.1:${port}`), lan: addresses[0] ? await reach(`ws://${addresses[0]}:${port}`) : null, isHost: conn.isHost };
});
check('héberger une partie ouvre un port et donne une adresse', hosted.port > 0 && hosted.addresses.length > 0, hosted);
check('la page peut se connecter à ws://127.0.0.1', hosted.loopback);
check('la page peut se connecter à l’adresse du réseau local', hosted.lan === true, hosted.addresses);
check('le joueur de ce PC est reconnu comme hôte', hosted.isHost);
const game = await until(() => page(() => globalThis.found[0]), 5000);
check('la découverte trouve la partie', game?.name === 'Partie d’essai' && game.host === 'Hôte' && game.port === hosted.port && game.players === 1, game);

/** Un invité, hors d'Electron, rejoint par l'adresse découverte et joue quelques secondes avec la page. */
const guest = await Net.connectLan(`${game?.address ?? hosted.addresses[0]}:${hosted.port}`, { name: 'Invité', title: '', color: 3 });
const mine = { hashes: {}, notices: [] };
guest.onStart((s) => {
  s.onTick((state) => (mine.hashes[state.tick] = state.rng + state.units.length));
  s.onNotice((n) => mine.notices.push(n.k));
  mine.loop = setInterval(() => s.update(performance.now()), 16);
});
guest.act({ k: 'ready', ready: true });
const played = await page(async () => {
  const hashes = {};
  const started = new Promise((r) => conn.onStart(r));
  await new Promise((r) => setTimeout(r, 300));
  conn.start();
  const s = await started;
  s.onTick((state) => (hashes[state.tick] = state.rng + state.units.length));
  const draw = (now) => (s.update(now), requestAnimationFrame(draw));
  requestAnimationFrame(draw);
  await new Promise((r) => setTimeout(r, 1000));
  for (const role of ['melee', 'ranged']) s.send({ k: 'train', role });
  // Au lever de rideau, une machine lente remplit encore sa réserve de ticks et joue un peu au ralenti : on lui laisse le temps.
  let rate = 0;
  for (let i = 0; i < 5 && Math.abs(rate - 20) >= 1.5; i++) {
    const [since, from] = [performance.now(), s.state.tick];
    await new Promise((r) => setTimeout(r, 3000));
    rate = ((s.state.tick - from) * 1000) / (performance.now() - since);
  }
  return { hashes, rate, trained: s.state.players[s.me].queue.length + s.state.players[s.me].stats.trained };
});
const shared = Object.keys(played.hashes).filter((t) => t in mine.hashes);
check('20 ticks par seconde', Math.abs(played.rate - 20) < 1.5, played.rate);
check('les ordres passent', played.trained === 2, played.trained);
check(`${shared.length} ticks identiques chez l’hôte et l’invité`, shared.length > 50 && shared.every((t) => played.hashes[t] === mine.hashes[t]));

/* ── Image, passage de relais et fermeture ── */

await writeFile(shot, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
check('aucune erreur dans la console pendant la partie', complaints.length === 0, complaints.slice(0, 5));

// À deux sur le même profil, Chromium effacerait la progression du joueur.
await page(() => localStorage.setItem('essai', 'gardé'));
const closed = (game, ms) => Promise.race([game.exited, pause(ms).then(() => 'toujours ouvert')]);
const twin = await closed(launch(), 20_000);
check('un deuxième lancement se referme tout seul', twin === 0 && first.app.exitCode === null, String(twin));
// Après une mise à jour sous Linux, la nouvelle version démarre avant que l'ancienne soit fermée : elle attend son tour.
const heir = process.platform === 'linux' ? launch({ APPIMAGE_SILENT_INSTALL: 'true' }) : null;
if (heir) {
  await until(() => /DevTools listening/.test(heir.output));
  await pause(2500);
  check('un jeu mis à jour attend que l’ancien se ferme', heir.app.exitCode === null && first.app.exitCode === null && (await findPage(heir)) === null);
}

const quit = (game, run) => {
  void run(() => tapertou.window.quit()).catch(() => {});
  return closed(game, 8000);
};
const code = await quit(first, page);
check('le jeu se ferme proprement', code === 0, String(code));
check('l’invité apprend que l’hôte est parti', await until(() => mine.notices.includes('hostLost'), 3000), mine.notices.slice(-5));
clearInterval(mine.loop);
const next = heir ?? launch();
const { page: nextPage } = await attach(next);
check('le jeu suivant retrouve le profil du joueur', (await nextPage(() => localStorage.getItem('essai'))) === 'gardé');
await quit(next, nextPage);

// Seul le jeu installé cherche ses mises à jour : lui a le droit d'aller sur GitHub, et nulle part ailleurs.
const github = appPath ? ['github.com', 'githubusercontent.com'] : [];
const local = new Set(['127.0.0.1', 'localhost', 'exemple.invalid', ...hosted.addresses]);
const journals = await Promise.all(games.map((g) => readFile(g.journal, 'utf8')));
const hosts = [...new Set([...journals.join('\n').matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map((m) => m[1].toLowerCase()))];
const strangers = hosts.filter((h) => !local.has(h) && !github.some((g) => h === g || h.endsWith(`.${g}`)));
check(appPath ? 'le jeu ne contacte que GitHub, pour ses mises à jour' : 'le jeu ne contacte personne sur Internet', strangers.length === 0, strangers);
console.log(`${failures === 0 ? 'Tout va bien' : `${failures} échec(s)`}. Image : ${shot}`);
await finish(failures === 0 ? 0 : 1);
