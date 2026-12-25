/**
 * L'appli Android sur un vrai Android (émulateur ou téléphone branché) : démarrage, zone sûre, bataille, pliage, retour, partie en ligne,
 * et mise à jour complète depuis un faux GitHub.
 * Usage : node tools/android/essai.mjs <dossier de l'appli> <dossier de la suivante> <dossier de captures>
 *   Les deux dossiers viennent de build.mjs --test, le second avec --version. Demande adb, et le serveur de jeu (npm run build:server).
 */
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const [first, next, shots] = process.argv.slice(2).map((d) => path.resolve(d));
const APP = 'com.loicdelaunay.tapertou';
const GITHUB = 8099;
const RELAY = 8790;
const DEVTOOLS = 9333;
mkdirSync(shots, { recursive: true });

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000 });
const sh = (cmd) => adb('shell', cmd);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? '✓' : '✗'} ${label}${ok || !detail ? '' : ` : ${detail}`}`);
};
async function until(label, test, seconds = 40) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    try {
      const value = await test();
      if (value) return value;
    } catch {
      // Pas encore prêt.
    }
  }
  shot(`echec-${label.replace(/\W+/g, '-')}`);
  throw new Error(`Trop long : ${label}`);
}
const shot = (name) => writeFileSync(path.join(shots, `${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26, timeout: 60_000 }));

/* ── La page, vue par les outils de développement ── */

const complaints = [];
class Page {
  #ws;
  #n = 0;
  #waiting = new Map();
  static async open() {
    // D'autres applis du téléphone affichent aussi des pages : on veut celle du jeu, et du jeu en marche, pas d'un lancement précédent.
    const target = await until('la page du jeu', async () => {
      const socket = `webview_devtools_remote_${sh(`pidof ${APP}`).trim()}`;
      if (!sh('cat /proc/net/unix').includes(socket)) return null;
      adb('forward', `tcp:${DEVTOOLS}`, `localabstract:${socket}`);
      const pages = await (await fetch(`http://127.0.0.1:${DEVTOOLS}/json`, { signal: AbortSignal.timeout(5000) })).json();
      return pages.find((t) => t.url.includes('/tapertou-appli/'));
    }, 90);
    const p = new Page();
    p.#ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => Object.assign(p.#ws, { onopen: resolve, onerror: reject }));
    p.#ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) p.#waiting.get(m.id)?.(m);
      else if (m.method === 'Runtime.exceptionThrown') complaints.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') complaints.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    };
    await p.#send('Runtime.enable');
    return p;
  }
  #send(method, params = {}) {
    return new Promise((r, no) => {
      // Une page rechargée ou fermée ne répondra jamais.
      const late = setTimeout(() => no(new Error(`la page ne répond plus à ${JSON.stringify(params).slice(0, 120)}`)), 30_000);
      this.#waiting.set(++this.#n, (m) => {
        clearTimeout(late);
        r(m);
      });
      this.#ws.send(JSON.stringify({ id: this.#n, method, params }));
    });
  }
  async run(expression) {
    const { result } = await this.#send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }
  see = (selector, seconds) => until(selector, () => this.run(`!!document.querySelector(${JSON.stringify(selector)})`), seconds);
  /** Touche le bouton qui porte ce texte. */
  tap = (text, seconds = 20) => until(`le bouton « ${text} »`, () => this.run(`(() => {
    const b = [...document.querySelectorAll('button')].find((e) => e.textContent.includes(${JSON.stringify(text)}) && !e.disabled && !e.closest('[inert]'));
    b?.click();
    return !!b;
  })()`), seconds);
  close = () => this.#ws.close();
}
/** La page remplit-elle exactement cet écran, en points ? Sa taille vue du dedans ne suffit pas : elle peut être dessinée plus petite. */
const FILLS = (w, h) => `Math.abs(innerWidth * devicePixelRatio - ${w}) < 6 && Math.abs(innerHeight * devicePixelRatio - ${h}) < 6`;
const SIZE = '[innerWidth, innerHeight, devicePixelRatio].join()';
/** Boutons et textes qui tombent hors de la zone sûre : sous la caméra, dans un coin arrondi. */
const OUTSIDE = `(() => {
  const [t, r, b, l] = window.TaperTouAndroid.edges().split(',').map(Number);
  return [...document.querySelectorAll('button, input, h1, h2, h3, .hud-play .case')].filter((e) => {
    const c = e.getBoundingClientRect();
    if (!c.width || !c.height || getComputedStyle(e).visibility === 'hidden' || e.closest('[aria-hidden=true], [inert]')) return false;
    if (c.right < 0 || c.left > innerWidth || c.bottom < 0 || c.top > innerHeight) return false;
    return c.left < l - 3 || c.right > innerWidth - r + 3 || c.top < t - 6 || c.bottom > innerHeight - b + 4;
  }).map((e) => e.className + ' ' + JSON.stringify(e.getBoundingClientRect())).slice(0, 4);
})()`;

const start = (...extra) => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`, ...extra);
const installed = () => /versionName=(\S+)/.exec(sh(`dumpsys package ${APP}`))?.[1];
/** Boutons du système, hors de la page : la fenêtre d'installation. */
async function tapSystem(pattern, seconds = 40) {
  const at = await until(`le bouton système ${pattern}`, () => {
    sh('uiautomator dump /sdcard/ui.xml');
    for (const [node] of sh('cat /sdcard/ui.xml').matchAll(/<node [^>]+>/g)) {
      const box = pattern.test(/ text="([^"]*)"/.exec(node)?.[1] ?? '') && /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node);
      if (box) return [(+box[1] + +box[3]) / 2, (+box[2] + +box[4]) / 2];
    }
    return null;
  }, seconds);
  sh(`input tap ${at.map(Math.round).join(' ')}`);
}

/* ── Le décor ── */

const github = createServer((req, res) => {
  const file = req.url === '/latest/download/latest-android.json' ? path.join(next, 'latest-android.json') : /^\/download\/v[\d.]+\/TaperTou-android\.apk$/.test(req.url) ? path.join(next, 'TaperTou-android.apk') : null;
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Length': statSync(file).size });
  createReadStream(file).pipe(res);
}).listen(GITHUB, '127.0.0.1');
const relay = spawn(process.execPath, ['release/tapertou-server.mjs', '--port', String(RELAY), '--origin', 'https://loicdelaunay.com'], { stdio: 'inherit' });
const fromVersion = JSON.parse(readFileSync(path.join(first, 'latest-android.json'), 'utf8')).version;
const toVersion = JSON.parse(readFileSync(path.join(next, 'latest-android.json'), 'utf8')).version;

try {
  console.log(`Android ${sh('getprop ro.build.version.release').trim()}, WebView ${/versionName=(\S+)/.exec(sh('dumpsys package com.google.android.webview'))?.[1] ?? '?'}, écran ${sh('wm size').trim()}, ${sh('wm density').trim()}`);
  try {
    adb('uninstall', APP);
  } catch {
    // Pas encore installée.
  }
  adb('install', path.join(first, 'TaperTou-android.apk'));
  for (const port of [GITHUB, RELAY]) adb('reverse', `tcp:${port}`, `tcp:${port}`);
  sh('settings put global window_animation_scale 0');
  // L'astuce « plein écran » qu'Android montre une fois à chacun cacherait l'appli sur les captures.
  sh('settings put secure immersive_mode_confirmations confirmed');
  // Une caméra percée dans un coin. Avant de lancer l'appli : Android relance toutes les applis ouvertes quand on change ce réglage.
  sh('cmd overlay enable-exclusive --category com.android.internal.display.cutout.emulation.corner');
  await sleep(5000);

  /* ── Démarrage ── */
  start();
  let page = await Page.open();
  await page.see('.m-accueil', 90);
  check('le jeu démarre et sait qu’il est sur Android', (await page.run('tapertou.platform')) === 'android');
  check('il connaît sa version', (await page.run('tapertou.version')) === fromVersion, await page.run('tapertou.version'));
  await page.run(`localStorage.setItem('tapertou.settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('tapertou.settings') ?? '{}'), quality: 'low', server: 'ws://localhost:${RELAY}' }))`);
  await sleep(2500);
  shot('1-bienvenue');
  await page.tap('Continuer sans compte');
  await page.tap('Aller au menu');
  await sleep(1500);
  check('écran couché, en entier', await page.run(FILLS(1600, 720)), await page.run(SIZE));
  check('aucun réseau local proposé sur un téléphone', await page.run('tapertou.lan === undefined'));

  /* ── Caméra ── */
  const edges = await page.run('TaperTouAndroid.edges()');
  console.log(`  marges : ${edges} ; vues par la page : ${await page.run("['t','r','b','l'].map((s) => getComputedStyle(document.documentElement).getPropertyValue('--bord-' + s)).join()")}`);
  check('la zone sûre tient compte de la caméra', edges.split(',').some((n) => Number(n) > 15), edges);
  check('le menu reste dans la zone sûre', (await page.run(OUTSIDE)).length === 0, JSON.stringify(await page.run(OUTSIDE)));
  shot('2-menu');

  /* ── Bataille ── */
  await page.tap('Escarmouche');
  await page.tap('Lancer la partie');
  await page.see('.hud-play .clock', 120);
  await sleep(12_000);
  check('la bataille avance', await page.run(`document.querySelector('.clock').textContent !== '0:00'`), await page.run(`document.querySelector('.clock').textContent`));
  check('ses boutons restent dans la zone sûre', (await page.run(OUTSIDE)).length === 0, JSON.stringify(await page.run(OUTSIDE)));
  shot('3-bataille');

  /* ── Pliable : l'écran change de taille en pleine partie ── */
  await page.run('window.sameGame = true');
  sh('wm size 928x1080');
  sh('wm density 210');
  await sleep(6000);
  check('déplier le téléphone ne relance pas la partie', await page.run('window.sameGame === true && !!document.querySelector(".hud-play .clock")'));
  check('déplié, le jeu remplit l’écran presque carré', await page.run(FILLS(1080, 928)), await page.run(SIZE));
  check('et son interface s’y réinstalle', (await page.run(OUTSIDE)).length === 0, JSON.stringify(await page.run(OUTSIDE)));
  shot('4-deplie');
  sh('wm size reset');
  sh('wm density reset');
  await sleep(6000);
  check('replié, il remplit de nouveau le petit écran', await page.run(FILLS(1600, 720)), await page.run(SIZE));

  /* ── Retour, arrière-plan ── */
  sh('input keyevent KEYCODE_BACK');
  await page.see('.sheet.pause, .pause', 10);
  check('« retour » ouvre la pause', true);
  await sleep(1500);
  shot('5-pause');
  sh('input keyevent KEYCODE_HOME');
  await until('l’appli rangée', () => page.run('document.hidden'), 20);
  check('rangée, l’appli se tait', true);
  start();
  await sleep(2500);
  check('elle revient où on l’a laissée', await page.run('window.sameGame === true && !document.hidden'));
  await page.tap('Quitter');
  await sleep(1500);
  if (await page.run(`!!document.querySelector('.hud-play')`)) await page.tap('Quitter');
  await page.see('.m-accueil', 20);

  /* ── En ligne ── */
  page.close();
  sh(`am force-stop ${APP}`);
  start();
  page = await Page.open();
  await page.see('.m-accueil', 60);
  check('elle se souvient du joueur', await page.run(`!document.querySelector('.m-formulaire')`));
  await page.tap('Avec des amis');
  await page.tap('Ouvrir la partie');
  await page.see('.m-lettres', 20);
  const { players } = await (await fetch(`http://127.0.0.1:${RELAY}/`)).json();
  check('elle ouvre une partie en ligne', players === 1);
  await sleep(1000);
  shot('6-en-ligne');
  page.close();

  /* ── Mise à jour ── */
  sh(`am force-stop ${APP}`);
  start('--es', 'github', `http://localhost:${GITHUB}`);
  page = await Page.open();
  await page.see('.m-maj', 60);
  await sleep(4000);
  shot('7-mise-a-jour');
  await page.tap('Télécharger');
  await page.tap('Installer', 120);
  // L'écran « Installer des applis inconnues » : on y bascule l'interrupteur, comme un joueur, puis on revient.
  await tapSystem(/^(Allow from this source|Autoriser cette source)$/i, 40);
  check('Android demande son accord une première fois', true);
  await sleep(1500);
  shot('8-accord');
  sh('input keyevent KEYCODE_BACK');
  await sleep(2500);
  if (installed() !== toVersion) {
    try {
      await tapSystem(/^(Update|Install|Mettre à jour|Installer)$/i, 25);
      console.log('  (Android a demandé une confirmation)');
    } catch {
      console.log('  (aucune confirmation demandée)');
    }
  }
  await until('la nouvelle version', () => installed() === toVersion, 60);
  check(`la version ${fromVersion} s’est remplacée par la ${toVersion}`, true);
  page.close();
  start('--es', 'github', `http://localhost:${GITHUB}`);
  page = await Page.open();
  await page.see('.m-accueil', 90);
  check('la nouvelle version démarre', (await page.run('tapertou.version')) === toVersion);
  check('elle a gardé le joueur et ses réglages', await page.run(`!document.querySelector('.m-formulaire') && JSON.parse(localStorage.getItem('tapertou.settings')).server.includes('${RELAY}')`));
  await page.tap('Chercher une mise à jour');
  await until('la réponse du bouton', () => page.run(`document.body.innerText.includes('Tu as la dernière version')`), 25);
  check('le bouton à côté de la version répond', true);
  shot('9-apres');
  check('aucune erreur dans la page', complaints.length === 0, complaints.slice(0, 4).join(' | '));
} catch (e) {
  failures++;
  console.log(`✗ ${e.message}`);
  if (complaints.length > 0) console.log(complaints.slice(0, 6).join('\n'));
  try {
    console.log(adb('logcat', '-d', '-t', '120', 'TaperTou:V', 'AndroidRuntime:E', 'chromium:W', 'ActivityManager:W', '*:S'));
  } catch {
    console.log("Le téléphone ne répond plus du tout : c'est l'émulateur qui s'est arrêté (voir son journal).");
  }
} finally {
  github.close();
  relay.kill();
}
console.log(failures === 0 ? 'Tout va bien.' : `${failures} échec(s).`);
process.exit(failures > 0 ? 1 : 0);
