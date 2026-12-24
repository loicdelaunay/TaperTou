/**
 * Fait jouer de vraies batailles au moteur son dans Chromium sans écran, et vérifie qu'il n'y a ni erreur,
 * ni saturation, ni image perdue.
 * Usage : node tools/audio/check.mjs <dossier de sortie> [secondes] [live|slices|mix|files|chain|all]
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node-tools/node_modules/playwright'); }

const [dir, secs = '20', what = 'all'] = process.argv.slice(2);
if (!dir) {
  console.error('Usage : node tools/audio/check.mjs <dossier> [secondes] [live|slices|mix|files|chain|all]');
  process.exit(1);
}
mkdirSync(dir, { recursive: true });
const seconds = Number(secs);
const server = await createServer({ server: { port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await playwright.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const problems = [];
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
await page.goto(`http://localhost:${server.httpServer.address().port}/tools/audio/board.html`, { waitUntil: 'load' });
await page.waitForFunction(() => 'bench' in window);
const run = (name, ...args) => page.evaluate(([n, a]) => window.bench[n](...a), [name, args]);
const wants = (k) => what === 'all' || what === k;

function wav(path, base64) {
  const pcm = Buffer.from(base64, 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(path, Buffer.concat([h, pcm]));
}

if (wants('chain')) for (const level of [0.001, 0.1, 0.5, 1, 4]) console.log(`chaîne de sortie, sinus à ${level} : sort à ${(await run('chain', level)).out.toFixed(4)}`);
if (wants('live')) console.log('en direct, Worker :', JSON.stringify(await run('live', 'brawl', 4, seconds, true)));
if (wants('slices')) console.log('en direct, sans Worker :', JSON.stringify(await run('live', 'match', 2, Math.min(8, seconds), false)));
if (wants('mix')) {
  for (const [name, kind, age, opts] of [
    ['partie-age0', 'match', 0, { seed: 21, skip: 100 }],
    ['partie-3c3-age2', 'match', 2, { seed: 22, skip: 150, races: ['humans', 'reptiles', 'undead', 'machines', 'undead', 'humans'] }],
    ['melee-age3', 'brawl', 3, { perSecond: 1.5 }],
    ['cohue-age4', 'brawl', 4, { perSecond: 6 }],
    ['cohue-age5-fin-sans-musique', 'brawl', 5, { perSecond: 6, music: false, end: true }],
  ]) {
    const r = await run('offline', kind, age, seconds, opts);
    wav(join(dir, `${name}.wav`), r.pcm);
    console.log(`${name} : onTick moyen ${r.cost.mean.toFixed(3)} ms, 99 % sous ${r.cost.p99.toFixed(2)} ms, max ${r.cost.max.toFixed(2)} ms, ${(r.cost.events / seconds).toFixed(0)} événements/s, mixage à ${(r.load * 100).toFixed(1)} % du temps réel`, JSON.stringify(r.seen));
  }
}
if (wants('files')) {
  // Musiques factices : un sinus par piste, pour reconnaître au spectre laquelle joue (ffmpeg requis)
  const tone = (name, f) => {
    const file = join(dir, `${name}.ogg`);
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${f}:duration=7:sample_rate=44100`, '-ac', '2', '-c:a', 'libvorbis', file]);
    return readFileSync(file);
  };
  const served = {
    'manifest.json': JSON.stringify({ tracks: ['age0', 'age0b', { id: 'menu', gain: 0.5 }, 'age1', 'age2'] }),
    'age0.ogg': tone('age0', 440), 'age0b.ogg': tone('age0b', 900), 'menu.ogg': tone('menu', 600), 'age2.ogg': Buffer.from('ceci n\'est pas une musique'),
  };
  // age1 est annoncé mais absent ; age2 est corrompu ; victory n'est pas annoncé
  await page.route('**/essai/**', (r) => {
    const body = served[new URL(r.request().url()).pathname.split('/').pop()];
    return body ? r.fulfill({ status: 200, body }) : r.fulfill({ status: 404, body: '' });
  });
  const before = problems.length;
  const rows = await run('files', '/essai/', [
    { at: 0.1, scene: { k: 'menu' } }, { at: 5, scene: { k: 'battle', age: 0 }, intensity: 0 }, { at: 11, intensity: 1 }, { at: 18, intensity: 0 },
    { at: 28, scene: { k: 'battle', age: 1 } }, { at: 34, scene: { k: 'battle', age: 2 } }, { at: 40, scene: { k: 'victory' } }, { at: 46, scene: { k: 'silence' } },
  ], 52, [600, 440, 900]);
  // La 404 et le fichier corrompu sont voulus : le navigateur les signale, le jeu non
  problems.splice(before);
  const at = (t) => rows[Math.round(t * 2)];
  const expect = (label, ok) => {
    console.log(`${ok ? '  bon ' : 'RATÉ '} ${label}`);
    if (!ok) problems.push(label);
  };
  const [menu, calm, heat, all] = [0, 1, 2, 3];
  expect('le menu joue son fichier', at(4)[menu] > 0.05 && at(4)[calm] < 0.005);
  expect('bataille au calme : la piste age0 seule', at(10)[calm] > 0.1 && at(10)[heat] < 0.01 && at(10)[menu] < 0.005);
  expect('en pleine bataille : la piste age0b seule', at(17)[heat] > 0.1 && at(17)[calm] < 0.02);
  expect('retour au calme', at(27)[calm] > 0.1 && at(27)[heat] < 0.03);
  expect('fondu à puissance constante, sans trou', Math.min(...rows.slice(22, 54).map((r) => Math.hypot(r[calm], r[heat]))) > 0.6 * at(10)[calm]);
  expect('boucle sans trou', Math.min(...rows.slice(14, 22).map((r) => r[calm])) > 0.8 * at(10)[calm]);
  expect('piste annoncée mais absente : la synthèse prend le relais', at(33)[all] > 0.01 && at(33)[calm] < 0.05);
  expect('piste corrompue : la synthèse prend le relais', at(39)[all] > 0.01);
  expect('piste non annoncée : la synthèse', at(45)[all] > 0.01);
  expect('silence', at(51)[all] < 0.002);
}
await browser.close();
await server.close();
console.log(problems.length ? `\n${problems.length} messages :\n${problems.slice(0, 20).join('\n')}` : '\nConsole propre.');
process.exit(problems.length ? 1 : 0);
