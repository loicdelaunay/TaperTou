/**
 * Filme les plans de la bande-annonce avec le vrai moteur du jeu, image par image, et enregistre leurs bruitages.
 * Usage : node tools/trailer/film.mjs <dossier> [options]
 *   --only a,b      seulement ces plans
 *   --still 1.5,3   au lieu de filmer, une image PNG à chacun de ces instants (secondes)
 *   --nu            sans les cartons de texte, pour des captures
 *   --fps 30 --size 1920x1080 --jobs 2
 *   --image | --son une seule des deux pistes
 * Sortie : <plan>.mp4 (sans perte visible) et <plan>.wav, que cut.mjs assemble.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const origin = `http://localhost:${server.httpServer.address().port}`;
const browser = await playwright.chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
let problems = 0;

/** Le jeu réserve le bas de l'image à son interface : on filme plus haut que nécessaire, et on ne garde que la scène. */
const TALL = 1.25;

async function blank(deviceScaleFactor = 1) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, reducedMotion: 'no-preference' });
  // Sans carte graphique et à côté d'autres programmes, une image peut demander longtemps.
  page.setDefaultTimeout(240_000);
  page.on('console', (m) => m.type() === 'error' && (problems++, log('console :', m.text())));
  page.on('pageerror', (e) => (problems++, log('erreur :', e.message)));
  return page;
}
async function stage() {
  const page = await blank();
  await page.goto(`${origin}/tools/trailer/stage.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => 'film' in window);
  return page;
}

/** Reçoit les images une à une et en fait un fichier vidéo de travail, sans perte visible. */
function reel(id) {
  const enc = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(fps), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '13', '-pix_fmt', 'yuv420p',
    '-color_range', 'tv', '-vf', `scale=${width}:${height}:in_range=pc:out_range=tv`, path.join(out, `${id}.mp4`)], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = once(enc, 'close');
  return {
    add: async (image) => {
      if (!enc.stdin.write(image)) await once(enc.stdin, 'drain');
    },
    close: async () => {
      enc.stdin.end();
      await done;
    },
  };
}

/** Images à prendre : toutes, ou seulement celles des instants demandés. */
function frames(seconds) {
  const total = Math.round(seconds * fps);
  const wanted = stills && new Set(stills.map((s) => Math.round(s * fps)));
  return { total: wanted ? Math.min(total, Math.max(...wanted) + 1) : total, shown: (i) => !wanted || wanted.has(i) };
}

/** Prend l'image i si elle est voulue : dans le film, ou en PNG. */
async function snap(page, film, id, i, clip = { x: 0, y: 0, width, height }) {
  if (!film) return page.screenshot({ clip, path: path.join(out, `${id}-${(i / fps).toFixed(1)}.png`) });
  await film.add(await page.screenshot({ clip, type: 'jpeg', quality: 96 }));
  if (i % 60 === 59) log(id, i + 1, 'images');
}

/** Plan de scène : le moteur seul, sans interface. */
async function shoot({ id, seconds, whole }) {
  const page = await stage();
  await page.setViewportSize({ width, height: whole ? height : Math.round(height * TALL) });
  await page.evaluate((i) => film.open(i), id);
  const film = stills ? null : reel(id);
  const { total, shown } = frames(seconds);
  for (let i = 0; i < total; i++) {
    await page.evaluate(([d, s, bare]) => window.film.next(d, s, bare), [1000 / fps, shown(i), args.includes('--nu')]);
    if (shown(i)) await snap(page, film, id, i);
  }
  await film?.close();
  await page.close();
  log(id, 'filmé');
}

/** Plan joué dans la vraie application, dont l'horloge n'avance que d'une image à la fois. */
async function perform({ id, seconds, play, crop }) {
  const k = width / 1920;
  // Une portion d'écran se filme à une densité plus forte : l'image garde sa taille et le texte reste net.
  const page = await blank(crop ? 1920 / crop.w : 1);
  const clip = crop && { x: crop.x * k, y: crop.y * k, width: crop.w * k, height: (crop.w * k * 9) / 16 };
  await page.clock.install();
  await page.goto(`${origin}/`, { waitUntil: 'load' });
  await page.getByRole('button', { name: /Continuer sans compte/ }).click({ force: true });
  await page.getByRole('button', { name: /Aller au menu/ }).click({ force: true });
  const booth = await page.evaluateHandle(() => import('/tools/trailer/booth.tsx'));
  await booth.evaluate((b, i) => b.open(i), id);
  await page.waitForSelector('.hud-bottom', { state: 'attached', timeout: 60000 });
  await page.waitForTimeout(700);
  // Avec de la marge : sur une machine chargée, l'heure a déjà avancé quand l'ordre arrive.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000);
  // Le combat d'abord, puis le rideau et les étiquettes finissent d'entrer, partie arrêtée.
  await page.keyboard.press('f');
  for (let i = 0; i < 45; i++) await page.clock.fastForward(90);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
  await booth.evaluate((b) => b.roll());

  /** Point visé par un geste, cherché au moment d'y aller : l'élément n'existe parfois qu'après le geste d'avant. */
  const target = async ({ to }, here) => {
    if (typeof to !== 'string') return to ?? here;
    const box = await page.locator(to).first().boundingBox({ timeout: 2000 }).catch(() => null);
    if (!box) log(id, 'élément introuvable :', to);
    return box ? [(box.x + box.width / 2) / k, (box.y + box.height / 2) / k] : here;
  };
  const film = stills ? null : reel(id);
  const { total, shown } = frames(seconds);
  const ease = (v) => v * v * (3 - 2 * v);
  const steps = [...play];
  let from = [1180, 560];
  let since = 0;
  let goal = null;
  let spent = 0;
  let down = -1;
  for (let i = 0; i < total; i++) {
    const t = i / fps;
    // Le pointeur part vers le geste suivant dès que le précédent est fait, et arrive à l'heure dite.
    const s = steps[0];
    if (s && !goal) goal = await target(s, from);
    const p = !s || s.at <= since ? 1 : ease(Math.min(1, Math.max(0, (t - since) / (s.at - since))));
    const [x, y] = goal ? [from[0] + (goal[0] - from[0]) * p, from[1] + (goal[1] - from[1]) * p] : from;
    await page.mouse.move(x * k, y * k);
    if (s && t >= s.at - 1e-6) {
      if (s.key) await page.keyboard.press(s.key);
      if (s.click) {
        await page.mouse.down();
        await page.mouse.up();
        down = t;
      }
      from = goal;
      since = t;
      goal = null;
      steps.shift();
    }
    const dt = Math.round(((i + 1) * 1000) / fps) - spent;
    spent += dt;
    // Un seul rappel d'animation par image filmée : runFor en jouerait deux, dessinés pour rien.
    await page.clock.fastForward(dt);
    await booth.evaluate((b, a) => b.draw(...a), [t, dt, x, y, down >= 0 && t - down < 0.12]);
    if (shown(i)) await snap(page, film, id, i, clip);
  }
  await film?.close();
  writeFileSync(path.join(out, `${id}.json`), JSON.stringify(await booth.evaluate((b) => b.log())));
  await page.close();
  log(id, 'joué');
}

/** Bruitages d'un plan. Un plan joué se rejoue avec les ordres notés pendant son tournage. */
async function record({ id }) {
  const page = await stage();
  const notes = path.join(out, `${id}.json`);
  const played = existsSync(notes) ? JSON.parse(readFileSync(notes, 'utf8')) : undefined;
  const pcm = Buffer.from(await page.evaluate(([i, p]) => film.sound(i, p), [id, played]), 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  writeFileSync(path.join(out, `${id}.wav`), Buffer.concat([h, pcm]));
  await page.close();
  log(id, 'enregistré');
}

const first = await stage();
const shots = (await first.evaluate(() => film.list())).filter((s) => !only || only.includes(s.id));
await first.close();
// Une page neuve par tâche : la mémoire graphique d'un plan ne pèse pas sur le suivant.
const queue = shots.map((s) => async () => {
  if (wants('image') || stills) await (s.play ? perform(s) : shoot(s));
  if (wants('son') && !stills) await record(s);
});
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
  for (let job = queue.shift(); job; job = queue.shift()) await job();
}));
await browser.close();
await server.close();
log(problems ? `${problems} erreur(s) de console` : 'console propre');
process.exit(problems ? 1 : 0);
