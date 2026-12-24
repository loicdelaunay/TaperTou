/**
 * Partie d'essai dans le vrai jeu (navigateur, sans Electron) : ouvre l'application, lance une partie et prend des captures.
 * Usage : node tools/playtest.mjs <dossier de sortie> [scénario] [--dist]
 *   scénario : fichier .mjs exportant une fonction async ({ page, shot, wait, log }) => {}
 *   --dist   : teste dist/renderer (npx vite build) au lieu des sources
 * Affiche les erreurs de console. Code de sortie 1 s'il y en a.
 */
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer, preview } from 'vite';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require('/opt/node-tools/node_modules/playwright');
}

const args = process.argv.slice(2);
const dist = args.includes('--dist');
const [out = 'captures', script] = args.filter((a) => !a.startsWith('--'));
mkdirSync(out, { recursive: true });
const server = dist
  ? await preview({ preview: { port: 0 }, logLevel: 'error' })
  : await createServer({ server: { port: 0, hmr: false }, logLevel: 'error' });
if (!dist) await server.listen();
const url = `http://localhost:${server.httpServer.address().port}/`;

const browser = await playwright.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'no-preference' });
const complaints = [];
page.on('console', (m) => m.type() === 'error' && complaints.push(m.text()));
page.on('pageerror', (e) => complaints.push(`${e.message}\n${(e.stack ?? '').split('\n').slice(1, 4).join('\n')}`));

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name) => {
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  log('capture', name);
};
let failed = false;
try {
  await page.goto(url, { waitUntil: 'load' });
  if (script) await (await import(pathToFileURL(path.resolve(script)))).default({ page, shot, wait, log, url, browser });
  else {
    await wait(4000);
    await shot('accueil');
  }
} catch (e) {
  failed = true;
  log('ÉCHEC', e.message.split('\n').slice(0, 6).join('\n'));
  await shot('echec').catch(() => {});
}
await browser.close();
await server.close?.();
console.log(complaints.length ? `${complaints.length} erreur(s) :\n${[...new Set(complaints)].slice(0, 12).join('\n')}` : 'console propre');
process.exit(failed || complaints.length ? 1 : 0);
