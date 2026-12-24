/** Processus principal : fenêtre, page servie par app://, réseau local et mises à jour. */
import path from 'node:path';
import { app, BrowserWindow, ipcMain, Menu, powerSaveBlocker, protocol, screen, session, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { autoUpdater } from 'electron-updater';
import { tidy } from '../src/net/server';
import { ORIGIN, serveAsset } from './assets';
import { CHANNEL, NativeError, type Reply } from './ipc';
import { lanAddresses, LanDiscovery, LanHost } from './lan';
import { Updater } from './updater';
import { MIN_HEIGHT, MIN_WIDTH, readState, writeState } from './window-state';

const RENDERER = path.join(__dirname, '..', 'renderer');
/** En développement seulement : page servie par Vite, avec rechargement à chaud (TAPERTOU_DEV_URL=http://localhost:5173). */
const DEV_URL = app.isPackaged ? undefined : process.env.TAPERTOU_DEV_URL;
const START_URL = DEV_URL ?? `${ORIGIN}/index.html`;
const HOME = DEV_URL ? new URL(DEV_URL).origin : ORIGIN;

/**
 * Tout le reste est refusé. Chromium soumet peu à peu les connexions au réseau local à une autorisation : c'est le
 * principe même du jeu. L'écriture dans le presse-papiers sert à copier son adresse pour un ami.
 */
const PERMISSIONS: ReadonlySet<string> = new Set(['local-network-access', 'local-network', 'loopback-network', 'clipboard-sanitized-write']);

const SAVE_MS = 4000;

let win: BrowserWindow | null = null;
let host: LanHost | null = null;
/** Ouvertures et fermetures passent une par une : un double clic ne doit pas laisser deux serveurs ouverts. */
let hosting: Promise<unknown> = Promise.resolve();
let awake = -1;
let discovery: LanDiscovery | null = null;
const updater = new Updater(app.isPackaged, () => autoUpdater);

// Le jeu installé et celui qu'on développe gardent chacun leurs réglages.
if (!app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'TaperTou-dev'));

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } },
]);
// Une partie en réseau continue quand la fenêtre est cachée ou en arrière-plan.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
// Le jeu a besoin de WebGL : mieux vaut un vieux pilote, ou un rendu logiciel plus lent, qu'un écran vide.
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

// Sans cela, Chromium télécharge un dictionnaire chez Google au premier lancement, même correcteur désactivé. Pour chaque
// session : la recherche de mise à jour ouvre la sienne.
app.on('session-created', (s) => s.setSpellCheckerLanguages([]));

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', focus);
  void app.whenReady().then(start);
} else app.quit();

/* ───────────────────────── Fenêtre ───────────────────────── */

async function start(): Promise<void> {
  app.setAppUserModelId('fr.tapertou.game');
  Menu.setApplicationMenu(null);
  const ses = session.defaultSession;
  ses.protocol.handle('app', (request) => serveAsset(RENDERER, request));
  ses.setPermissionRequestHandler((_, permission, reply) => reply(PERMISSIONS.has(permission)));
  ses.setPermissionCheckHandler((_, permission) => PERMISSIONS.has(permission));
  // La page ne parle qu'au réseau local : un proxy d'entreprise ferait échouer ces connexions.
  await ses.setProxy({ mode: 'direct' });
  createWindow();
  // Chromium peut garder une minute en mémoire ce que la page enregistre. Après un plantage, le joueur doit retrouver sa
  // progression, ses réglages et sa place dans la partie en réseau.
  setInterval(() => ses.flushStorageData(), SAVE_MS);
}

function createWindow(): void {
  const file = path.join(app.getPath('userData'), 'window.json');
  const state = readState(file, screen.getAllDisplays().map((d) => d.workArea));
  const w = new BrowserWindow({
    ...(state.bounds ?? { width: 1600, height: 900 }),
    minWidth: MIN_WIDTH, minHeight: MIN_HEIGHT, show: false, title: 'TaperTou', backgroundColor: '#1A1126',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
      devTools: !app.isPackaged, spellcheck: false,
      backgroundThrottling: false,
      // La musique du menu démarre sans attendre un premier clic.
      autoplayPolicy: 'no-user-gesture-required',
      additionalArguments: [`--tapertou-version=${app.getVersion()}`, `--tapertou-packaged=${app.isPackaged}`],
    },
  });
  win = w;

  w.once('ready-to-show', () => {
    if (state.maximized) w.maximize();
    w.setFullScreen(state.fullscreen);
    w.show();
  });
  const save = (): void => writeState(file, { bounds: w.getNormalBounds(), maximized: w.isMaximized(), fullscreen: w.isFullScreen() });
  w.on('close', save);
  const switched = (on: boolean): void => {
    save();
    w.webContents.send(CHANNEL.fullscreen, on);
  };
  w.on('enter-full-screen', () => switched(true));
  w.on('leave-full-screen', () => switched(false));
  w.on('closed', () => (win = null));

  const page = w.webContents;
  page.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) {
      event.preventDefault();
      w.setFullScreen(!w.isFullScreen());
    } else if (!app.isPackaged && input.key === 'F12') page.toggleDevTools();
    else if (!app.isPackaged && input.key === 'F5') page.reload();
  });
  // La page est une application : elle ne va nulle part ailleurs, et les liens s'ouvrent dans le navigateur.
  page.on('will-navigate', (event) => {
    if (!event.url.startsWith(`${HOME}/`)) event.preventDefault();
  });
  page.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: 'deny' };
  });
  // Jamais de jeu lancé sans fenêtre, même si la page ne se charge pas.
  page.on('did-fail-load', () => w.show());
  let crashedAt = -Infinity;
  page.on('render-process-gone', () => {
    // Un plantage isolé relance la page ; en boucle, mieux vaut fermer que clignoter.
    if (performance.now() - crashedAt < 10_000) return app.quit();
    crashedAt = performance.now();
    page.reload();
  });
  // Une page rechargée a oublié qu'elle cherchait des parties.
  page.on('did-start-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) search(false);
  });
  void w.loadURL(START_URL);
}

function focus(): void {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
}

function openExternal(url: unknown): void {
  if (typeof url === 'string' && URL.canParse(url) && new URL(url).protocol === 'https:') void shell.openExternal(url);
}

/* ───────────────────────── Réseau local ───────────────────────── */

function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = hosting.then(work);
  hosting = mine.catch(() => {});
  return mine;
}

async function openHost(options: unknown): Promise<{ port: number; addresses: string[] }> {
  await host?.close();
  const name = tidy((options as { name?: unknown } | null)?.name, 40);
  const opened = await LanHost.open({ name, version: app.getVersion(), origins: [HOME], onClose: () => forgetHost(opened) }).catch(() => {
    throw new NativeError('hostPort');
  });
  host = opened;
  // Le PC qui sert la partie ne doit pas se mettre en veille parce que son joueur regarde.
  awake = powerSaveBlocker.start('prevent-app-suspension');
  return { port: opened.port, addresses: await lanAddresses() };
}

function forgetHost(closed: LanHost): void {
  if (host !== closed) return;
  host = null;
  powerSaveBlocker.stop(awake);
}

function search(on: boolean): void {
  discovery?.stop();
  discovery = on ? new LanDiscovery((games) => win?.webContents.send(CHANNEL.games, games)) : null;
}

/* ───────────────────────── Appels de la page ───────────────────────── */

const fromGame = (event: IpcMainEvent | IpcMainInvokeEvent): boolean => event.senderFrame?.origin === HOME;

function answer(channel: string, work: (arg: unknown) => unknown): void {
  ipcMain.handle(channel, async (event, arg: unknown): Promise<Reply<unknown>> => {
    if (!fromGame(event)) throw new Error('Appel refusé');
    try {
      return { ok: true, value: await work(arg) };
    } catch (e) {
      if (e instanceof NativeError) return { ok: false, error: e.code };
      throw e;
    }
  });
}
function obey(channel: string, work: (arg: unknown) => void): void {
  ipcMain.on(channel, (event, arg: unknown) => {
    if (fromGame(event)) work(arg);
  });
}

answer(CHANNEL.host, (options) => inTurn(() => openHost(options)));
answer(CHANNEL.stop, () => inTurn(async () => host?.close()));
answer(CHANNEL.secret, (port) => (host && host.port === port ? host.secret : null));
answer(CHANNEL.check, () => updater.check());
answer(CHANNEL.download, () => updater.download((p) => win?.webContents.send(CHANNEL.progress, p)));
answer(CHANNEL.isFullscreen, () => win?.isFullScreen() ?? false);
obey(CHANNEL.discover, (on) => search(on === true));
obey(CHANNEL.install, () => {
  // Sous Linux, la nouvelle version démarre pendant que celle-ci se ferme encore : sans cela, elle croirait le jeu déjà ouvert
  // et se refermerait aussitôt.
  app.releaseSingleInstanceLock();
  updater.install();
});
obey(CHANNEL.setFullscreen, (on) => win?.setFullScreen(on === true));
obey(CHANNEL.quit, () => app.quit());
obey(CHANNEL.open, openExternal);

/* ───────────────────────── Fermeture ───────────────────────── */

app.on('window-all-closed', () => app.quit());
app.on('before-quit', (event) => {
  // Les invités doivent recevoir l'au revoir avant que le processus disparaisse.
  if (!host) return;
  event.preventDefault();
  void host.close().finally(() => app.quit());
});
