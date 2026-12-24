/**
 * Capture d'écran de l'application servie par Vite.
 * Usage : node tools/shot.mjs <chemin ou url> <sortie.png> [largeur] [hauteur] [attente ms] [script JS à exécuter avant]
 */
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node-tools/node_modules/playwright'); }

const [path = '/', out = 'shot.png', w = '1920', h = '1080', wait = '1500', script = ''] = process.argv.slice(2);
let server = null;
let url = path;
if (!/^https?:/.test(path)) {
  server = await createServer({ server: { port: 0, hmr: false }, logLevel: 'error' });
  await server.listen();
  url = `http://localhost:${server.httpServer.address().port}${path}`;
}
const browser = await playwright.chromium.launch();
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(+wait);
if (script) console.log('résultat:', JSON.stringify(await page.evaluate(script)));
await page.screenshot({ path: out });
await browser.close();
await server?.close();
console.log(logs.length ? logs.slice(0, 20).join('\n') : 'console propre');
