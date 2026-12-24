/**
 * Filme les plans de la bande-annonce avec le vrai moteur du jeu, image par image, et enregistre leurs bruitages.
 * Usage : node tools/trailer/film.mjs <dossier> [options]
 *   --only a,b      seulement ces plans
 *   --still 1.5,3   au lieu de filmer, une image PNG à chacun de ces instants (secondes)
 *   --fps 30 --size 1920x1080 --jobs 2
 *   --image | --son une seule des deux pistes
 * Sortie : <plan>.mp4 (sans perte visible) et <plan>.wav, que cut.mjs assemble.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require('/opt/node-tools/node_modules/playwright');
}

const args = process.argv.slice(2);
const option = (name, base) => (args.includes(name) ? args[args.indexOf(name) + 1] : base);
const out = path.resolve(args[0] ?? 'dist/trailer');
const only = option('--only')?.split(',');
const stills = option('--still')?.split(',').map(Number);
const fps = Number(option('--fps', 30));
const [width, height] = option('--size', '1920x1080').split('x').map(Number);
const jobs = Number(option('--jobs', 2));
const wants = (k) => (args.includes('--image') || args.includes('--son') ? args.includes(`--${k}`) : true);
mkdirSync(out, { recursive: true });

const server = await createServer({ server: { port: 0, hmr: false }, logLevel: 'error' });
await server.listen();
const url = `http://localhost:${server.httpServer.address().port}/tools/trailer/stage.html`;
const browser = await playwright.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
let problems = 0;

async function stage() {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'no-preference' });
  page.on('console', (m) => m.type() === 'error' && (problems++, log('console :', m.text())));
  page.on('pageerror', (e) => (problems++, log('erreur :', e.message)));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => 'film' in window);
  return page;
}

async function shoot(page, { id, seconds }) {
  await page.evaluate((i) => film.open(i), id);
  const dt = 1000 / fps;
  const total = Math.round(seconds * fps);
  if (stills) {
    const wanted = new Set(stills.map((s) => Math.round(s * fps)));
    for (let i = 0; i <= Math.max(...wanted) && i < total; i++) {
      const shown = wanted.has(i);
      await page.evaluate(([d, s]) => film.next(d, s), [dt, shown]);
      if (shown) await page.screenshot({ path: path.join(out, `${id}-${(i / fps).toFixed(1)}.png`) });
    }
    return log(id, 'images prises,', await page.evaluate(() => film.units()), 'troupes');
  }
  const enc = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '13', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-vf', 'scale=in_range=pc:out_range=tv', path.join(out, `${id}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = once(enc, 'close');
  for (let i = 0; i < total; i++) {
    await page.evaluate((d) => film.next(d), dt);
    const shot = await page.screenshot({ type: 'jpeg', quality: 96 });
    if (!enc.stdin.write(shot)) await once(enc.stdin, 'drain');
    if (i % 60 === 59) log(id, `${i + 1}/${total}`);
  }
  enc.stdin.end();
  await done;
  log(id, 'filmé');
}

async function record(page, { id }) {
  const pcm = Buffer.from(await page.evaluate((i) => film.sound(i), id), 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(path.join(out, `${id}.wav`), Buffer.concat([h, pcm]));
  log(id, 'enregistré');
}

const first = await stage();
const shots = (await first.evaluate(() => film.list())).filter((s) => !only || only.includes(s.id));
const queue = [...(wants('image') || stills ? shots.map((s) => [shoot, s]) : []), ...(wants('son') && !stills ? shots.map((s) => [record, s]) : [])];
// Une page neuve par tâche : la mémoire graphique d'un plan ne pèse pas sur le suivant.
await first.close();
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) {
    const page = await stage();
    await job[0](page, job[1]);
    await page.close();
  }
}));
await browser.close();
await server.close();
log(problems ? `${problems} erreur(s) de console` : 'console propre');
process.exit(problems ? 1 : 0);
