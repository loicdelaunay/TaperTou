/**
 * Essai d'une vraie mise à jour : installe une ancienne version, accepte la nouvelle avec les boutons du jeu, attend qu'il se
 * remplace et se relance, puis vérifie la version installée. Windows (installeur) et Linux (AppImage).
 * Usage : node tools/update-smoke.mjs --from <ancien installeur ou AppImage> --to <version attendue> [--serve <dossier>]
 *   --serve : sert ce dossier sur 127.0.0.1:47990, pour des jeux construits avec cette adresse (voir update.yml).
 *             Sans lui, l'ancien jeu cherche sa mise à jour là où il a été construit pour le faire : sur GitHub.
 */
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { extractFile, uncache } from '@electron/asar';
import { WebSocket as Socket } from 'ws';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [from, to, serve] = [option('--from'), option('--to'), option('--serve')];
if (!from || !to) {
  console.error('Usage : node tools/update-smoke.mjs --from <fichier> --to <version> [--serve <dossier>]');
  process.exit(1);
}
const windows = process.platform === 'win32';
const work = mkdtempSync(path.join(tmpdir(), 'tapertou-maj-'));
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const fail = (why) => {
  console.error(`✗ ${why}`);
  stopAll();
  process.exit(1);
};
async function until(what, read, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(250)) {
    const value = await Promise.resolve().then(read).catch(() => null);
    if (value) return value;
  }
  return fail(`${what} : rien après ${seconds} s`);
}

/* ── Dépôt des nouvelles versions ── */

const asked = [];
if (serve) {
  createServer((req, res) => {
    const name = path.basename(new URL(req.url, 'http://x').pathname);
    const file = path.join(serve, name);
    asked.push(name);
    if (!existsSync(file)) return void res.writeHead(404).end();
    const { size } = statSync(file);
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Number(range[2]) : size - 1;
    res.writeHead(range ? 206 : 200, { 'content-length': end - start + 1, 'accept-ranges': 'bytes', ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }) });
    createReadStream(file, { start, end }).pipe(res);
  }).listen(47990, '127.0.0.1');
}

/* ── Installation de l'ancienne version ── */

/** Dossier d'installation sous Windows : dans les programmes du joueur, sans droits d'administrateur. */
const programs = path.join(process.env.LOCALAPPDATA ?? homedir(), 'Programs');
const installed = () => readdirSync(programs).map((d) => path.join(programs, d, 'TaperTou.exe')).find(existsSync);
let game;
if (windows) {
  const r = spawnSync(path.resolve(from), ['/S'], { stdio: 'inherit' });
  if (r.status !== 0) fail(`l'installeur a répondu ${r.status}`);
  game = await until('installation', installed, 60);
} else {
  // Un joueur garde souvent le nom d'origine, avec le numéro de version dedans.
  game = path.join(work, path.basename(from));
  copyFileSync(from, game);
  chmodSync(game, 0o755);
}
log('ancienne version prête :', game);

/* ── Pilotage ── */

const running = new Set();
/**
 * Le jeu garde son profil habituel : l'ancien et le nouveau partagent le même, comme chez un joueur, et le jeu refuse de
 * s'ouvrir deux fois. Sous Linux ce profil est rangé dans le dossier d'essai ; les machines Windows d'essai sont jetables.
 */
const env = windows ? process.env : { ...process.env, XDG_CONFIG_HOME: path.join(work, 'config') };
/** Lance le jeu et rend de quoi exécuter une fonction dans sa page. */
async function launch(file) {
  const command = [file, '--remote-debugging-port=0'];
  if (process.getuid?.() === 0) command.push('--no-sandbox');
  const app = spawn(command[0], command.slice(1), { cwd: work, env, detached: !windows, stdio: ['ignore', 'pipe', 'pipe'] });
  running.add(app);
  let output = '';
  for (const stream of [app.stdout, app.stderr]) stream.on('data', (d) => (output += d));
  app.once('exit', () => running.delete(app));
  const devtools = await until('démarrage', () => /DevTools listening on ws:\/\/([^/\s]+)/.exec(output)?.[1], 60);
  const target = await until('page du jeu', async () => (await (await fetch(`http://${devtools}/json/list`)).json()).find((t) => t.type === 'page' && t.url.startsWith('app:')), 30);
  const ws = new Socket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
  const waiting = new Map();
  let calls = 0;
  ws.on('message', (data) => {
    const m = JSON.parse(data);
    waiting.get(m.id)?.(m);
  });
  const page = (fn, ...params) => new Promise((resolve, reject) => {
    waiting.set(++calls, ({ result, error }) => (error || result.exceptionDetails ? reject(new Error(error?.message ?? result.exceptionDetails.exception?.description)) : resolve(result.result.value)));
    ws.send(JSON.stringify({ id: calls, method: 'Runtime.evaluate', params: { expression: `(${fn})(${params.map((p) => JSON.stringify(p)).join(', ')})`, awaitPromise: true, returnByValue: true } }));
  });
  return { app, page };
}
/** Appuie sur le bouton qui porte ce texte, s'il est là. */
const press = (page, label) => page((text) => {
  const b = [...document.querySelectorAll('button')].find((o) => o.innerText.trim() === text);
  b?.click();
  return b !== undefined;
}, label);
function stopAll() {
  for (const app of running) {
    try {
      if (windows) spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F']);
      else process.kill(-app.pid, 'SIGKILL');
    } catch {
      // Déjà fermé.
    }
  }
}

/* ── Scénario ── */

const old = await launch(game);
const before = await until('version du jeu', () => old.page(() => window.tapertou?.version), 30);
log('version', before, 'en marche');
if (before === to) fail('c’est déjà la version attendue');
// Première visite : le jeu ne parle de mise à jour qu'une fois le joueur installé.
await until('accueil', async () => {
  // Depuis la 0.1.7, l'accueil demande d'abord où garder la progression.
  await press(old.page, 'Continuer sans compte');
  return press(old.page, 'Aller au menu');
}, 60);
await until(`annonce de la version ${to}`, () => old.page((v) => document.body.innerText.includes(`La version ${v} est sortie`), to), 60);
log('le jeu annonce la version', to);
await press(old.page, 'Télécharger');
await until('téléchargement', () => old.page((v) => document.body.innerText.includes(`La version ${v} est prête`) || (document.body.innerText.includes('La mise à jour a échoué') && Promise.reject()), to), 600);
log('téléchargée');
// La progression du joueur doit survivre : écrite au dernier moment, comme après une partie gagnée juste avant.
const proof = `gardé ${Date.now()}`;
const name = await old.page((v) => {
  localStorage.setItem('tapertou.essai', v);
  return JSON.parse(localStorage.getItem('tapertou.profile') ?? '{}').name;
}, proof);
if (!name) fail('le jeu n’a pas enregistré le nom du joueur');
await press(old.page, 'Installer et relancer');
await until('fermeture de l’ancien jeu', () => old.app.exitCode !== null || old.app.signalCode !== null, 90);
log('l’ancien jeu s’est fermé');

/** Version écrite dans le jeu installé. Sans uncache, la nouvelle archive serait lue avec le sommaire gardé de l'ancienne. */
const versionOf = (asar) => {
  uncache(asar);
  return JSON.parse(extractFile(asar, 'package.json').toString()).version;
};
let fresh;
if (windows) {
  await until(`version ${to} installée`, () => versionOf(path.join(path.dirname(installed()), 'resources', 'app.asar')) === to, 180);
  fresh = installed();
  const alive = () => spawnSync('tasklist', ['/FI', 'IMAGENAME eq TaperTou.exe', '/NH'], { encoding: 'utf8' }).stdout.includes('TaperTou.exe');
  await until('relance automatique', alive, 60);
  await pause(6000);
  if (!alive()) fail('le nouveau jeu s’est refermé tout seul');
  spawnSync('taskkill', ['/IM', 'TaperTou.exe', '/T', '/F']);
} else {
  fresh = await until(`version ${to} installée`, () => readdirSync(work).filter((f) => f.endsWith('.AppImage')).map((f) => path.join(work, f)).find((f) => f !== game || !existsSync(from) || !readFileSync(f).equals(readFileSync(from))), 90);
  // Le jeu monté par AppImage tourne depuis un dossier provisoire (.mount_Taper…), lancé par le fichier d'origine.
  const alive = () => readdirSync('/proc').filter((d) => /^\d+$/.test(d) && Number(d) !== process.pid).filter((d) => {
    try {
      const line = readFileSync(`/proc/${d}/cmdline`, 'latin1');
      return line.includes(fresh) || line.includes('/.mount_Taper') || readFileSync(`/proc/${d}/environ`, 'latin1').includes(fresh);
    } catch {
      return false;
    }
  });
  await until('relance automatique', () => alive().length > 0, 60);
  // Relancé, mais tient-il ? Un jeu qui se croit déjà ouvert se referme aussitôt.
  await pause(6000);
  if (alive().length === 0) fail('le nouveau jeu s’est refermé tout seul');
  // Tout fermer pour de bon : une instance oubliée garderait le verrou d'ouverture unique.
  await until('fermeture du nouveau jeu', () => {
    for (const pid of alive()) spawnSync('kill', ['-9', pid]);
    return alive().length === 0;
  }, 20);
}
log('installée et relancée toute seule :', fresh);

await pause(1500);
const next = await launch(fresh);
const after = await until('version du nouveau jeu', () => next.page(() => window.tapertou?.version), 30);
if (after !== to) fail(`le jeu installé dit ${after}`);
const kept = await next.page(() => [localStorage.getItem('tapertou.essai'), JSON.parse(localStorage.getItem('tapertou.profile') ?? '{}').name]);
if (kept[0] !== proof || kept[1] !== name) fail(`la progression du joueur a été perdue : ${JSON.stringify(kept)}`);
log('la progression du joueur est intacte');
if ((await next.page(() => window.tapertou.updater.check())) !== null) fail('le nouveau jeu se croit encore en retard');
// Le bouton à côté de la version, comme un joueur : il doit répondre, et pas seulement chercher.
const line = () => next.page(() => document.querySelector('.m-version')?.innerText ?? 'pas encore de menu');
await until('bouton de recherche', () => press(next.page, 'Chercher une mise à jour'), 30);
const said = await until('réponse du bouton', async () => /Tu as la dernière version|Pas de réponse/.exec(await line())?.[0], 30);
if (said !== 'Tu as la dernière version') fail(`le bouton de recherche dit : ${said}`);
log(`✓ de la ${before} à la ${after}, et plus rien à installer`);
if (serve) log('fichiers demandés :', [...new Set(asked)].join(', '));
stopAll();
process.exit(0);
