/** Pont entre la page et le processus principal. Seul ce qui est exposé ici est accessible au jeu. */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { NativeBridge, UpdateInfo } from '../src/app/contracts';
import type { LanGame } from '../src/net/protocol';
import { CHANNEL, FAILURES, type Reply } from './ipc';

/** Argument passé par le processus principal à la création de la fenêtre. */
const argument = (name: string): string => process.argv.find((a) => a.startsWith(`--tapertou-${name}=`))?.split('=')[1] ?? '';

/** Langue choisie dans le jeu, enregistrée par src/app/store.ts. */
function language(): 'fr' | 'en' {
  try {
    return (JSON.parse(localStorage.getItem('tapertou.settings') ?? '{}') as { lang?: string }).lang === 'en' ? 'en' : 'fr';
  } catch {
    return 'fr';
  }
}

async function ask<T>(channel: string, ...args: unknown[]): Promise<T> {
  const reply = (await ipcRenderer.invoke(channel, ...args)) as Reply<T>;
  if (reply.ok) return reply.value;
  throw new Error(FAILURES[reply.error][language()]);
}

function listen<T>(channel: string, cb: (value: T) => void): () => void {
  const handler = (_: IpcRendererEvent, value: T): void => cb(value);
  ipcRenderer.on(channel, handler);
  return () => void ipcRenderer.off(channel, handler);
}

/** Plusieurs écrans peuvent chercher des parties en même temps ; une seule recherche tourne. */
const searchers = new Set<(games: LanGame[]) => void>();
let games: LanGame[] = [];
listen<LanGame[]>(CHANNEL.games, (list) => {
  games = list;
  for (const cb of searchers) cb(list);
});

const bridge: NativeBridge = {
  platform: 'desktop',
  version: argument('version'),
  packaged: argument('packaged') === 'true',
  lan: {
    host: (opts) => ask(CHANNEL.host, opts),
    stop: () => ask(CHANNEL.stop),
    hostSecret: (port) => ask(CHANNEL.secret, port),
    discover: (cb) => {
      // Une entrée par appel, même si deux écrans passent la même fonction.
      const searcher = (list: LanGame[]): void => cb(list);
      if (searchers.size === 0) {
        games = [];
        ipcRenderer.send(CHANNEL.discover, true);
      } else cb(games);
      searchers.add(searcher);
      return () => {
        if (searchers.delete(searcher) && searchers.size === 0) ipcRenderer.send(CHANNEL.discover, false);
      };
    },
  },
  updater: {
    check: () => ask<UpdateInfo | null>(CHANNEL.check),
    download: async (onProgress) => {
      const off = listen(CHANNEL.progress, onProgress);
      try {
        await ask(CHANNEL.download);
      } finally {
        off();
      }
    },
    install: () => ask(CHANNEL.install),
  },
  window: {
    setFullscreen: (on) => ipcRenderer.send(CHANNEL.setFullscreen, on),
    isFullscreen: () => ask(CHANNEL.isFullscreen),
    onFullscreen: (cb) => listen(CHANNEL.fullscreen, cb),
    quit: () => ipcRenderer.send(CHANNEL.quit),
  },
  openExternal: (url) => ipcRenderer.send(CHANNEL.open, url),
};

contextBridge.exposeInMainWorld('tapertou', bridge);
