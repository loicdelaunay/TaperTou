/**
 * Soirée d'essai en réseau : plusieurs vrais jeux Electron sur cette machine, pilotés par leurs menus.
 * Usage : node tools/lan-playtest.mjs <dossier de captures> <scénario.mjs> [--build] [--size 1280x720]
 *   scénario : export default async ({ open, shot, log, wait }) => {} ; open(nom) lance un jeu de plus et rend
 *   { name, page, kill() } ; relancer open avec le même nom retrouve son profil, comme un joueur qui revient.
 * Sans écran, passe par xvfb-run. Code de sortie 1 si une page signale une erreur ou si le scénario échoue.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const [out, script] = args.filter((a) => !a.startsWith('--'));
const [width, height] = (args.includes('--size') ? args[args.indexOf('--size') + 1] : '1280x720').split('x').map(Number);

if (process.platform === 'linux' && !process.env.DISPLAY) {
  const r = spawnSync('xvfb-run', ['-a', '-s', `-screen 0 ${width}x${height}x24`, process.execPath, fileURLToPath(import.meta.url), ...args], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require('/opt/node-tools/node_modules/playwright');
}
if (args.includes('--build')) {
  for (const [cmd, ...rest] of [['npx', 'vite', 'build', '--logLevel', 'warn'], ['node', 'tools/build-main.mjs']]) {
    if (spawnSync(cmd, rest, { cwd: root, stdio: 'inherit' }).status !== 0) process.exit(1);
  }
}
mkdirSync(out, { recursive: true });

const home = mkdtempSync(path.join(tmpdir(), 'tapertou-soiree-'));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const complaints = [];
const games = new Set();

async function open(name, settings = {}) {
  const profile = path.join(home, name);
  mkdirSync(profile, { recursive: true });
  const port = path.join(profile, 'DevToolsActivePort');
  rmSync(port, { force: true });
  const extra = process.getuid?.() === 0 ? ['--no-sandbox'] : [];
  const app = spawn(require('electron'), [root, `--user-data-dir=${profile}`, '--remote-debugging-port=0', ...extra], { cwd: root, detached: process.platform !== 'win32', stdio: 'ignore' });
  const kill = () => {
    games.delete(kill);
    try {
      process.kill(-app.pid, 'SIGKILL');
    } catch {
      app.kill('SIGKILL');
    }
  };
  games.add(kill);
  let address = '';
  for (let i = 0; i < 150 && !address; i++) {
    await wait(100);
    try {
      address = readFileSync(port, 'utf8').split('\n')[0];
    } catch {
      // Pas encore prêt.
    }
  }
  const browser = await playwright.chromium.connectOverCDP(`http://127.0.0.1:${address}`);
  let page;
  while (!(page = browser.contexts()[0]?.pages()[0])) await wait(50);
  // Un hôte qui disparaît laisse des connexions refusées : c'est attendu, Chromium les signale quand même.
  page.on('console', (m) => m.type() === 'error' && !/^WebSocket connection/.test(m.text()) && complaints.push(`${name} : ${m.text()}`));
  page.on('pageerror', (e) => complaints.push(`${name} : ${e.message}`));
  await page.waitForLoadState();
  // Qualité basse : ces jeux se partagent un processeur sans carte graphique.
  await page.evaluate((s) => {
    const key = 'tapertou.settings';
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), quality: 'low', master: 0, ...s }));
  }, settings);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('button'));
  log(name, 'est lancé');
  return { name, page, kill };
}
const shot = async (game, name) => {
  await game.page.screenshot({ path: path.join(out, `${name}.png`) });
  log('capture', name);
};

let failed = false;
try {
  await (await import(pathToFileURL(path.resolve(script)))).default({ open, shot, log, wait });
} catch (e) {
  failed = true;
  log('ÉCHEC', e.message.split('\n').slice(0, 8).join('\n'));
}
for (const kill of [...games]) kill();
await wait(300);
rmSync(home, { recursive: true, force: true });
console.log(complaints.length ? `${complaints.length} erreur(s) :\n${[...new Set(complaints)].slice(0, 12).join('\n')}` : 'consoles propres');
process.exit(failed || complaints.length ? 1 : 0);
