/**
 * Le jeu dans l'appli Android (dossier android/). L'appli affiche cette même page et lui prête quelques outils sous le nom
 * `TaperTouAndroid`. Ce module en fait un pont natif comme celui d'Electron, pour que le reste du jeu n'ait pas à savoir où il tourne.
 */
import type { LText } from '../sim/types';
import type { NativeBridge, UpdateInfo } from './contracts';

/** Ce qu'expose l'appli (android/src/…/Bridge.java). Les demandes longues répondent plus tard, par `answer`. */
export interface Shell {
  version(): string;
  /** Marges de la zone sûre, en px : « haut,droite,bas,gauche ». */
  edges(): string;
  check(id: number): void;
  download(id: number): void;
  install(id: number): void;
  share(text: string): void;
  open(url: string): void;
  quit(): void;
}

/** Ce que l'appli appelle dans la page. */
export interface Desk {
  answer(id: number, ok: boolean, value: unknown): void;
  progress(percent: number, mbPerSec: number): void;
  edges(list: string): void;
  /** Bouton ou geste « retour ». */
  back(): void;
}

declare global {
  interface Window {
    TaperTouAndroid?: Shell;
    tapertouDesk?: Desk;
  }
}

const FAILURES = {
  network: {
    fr: 'Le téléchargement s’est arrêté : la connexion à Internet a lâché. Réessaie dans un instant.',
    en: 'The download stopped: the Internet connection dropped. Try again in a moment.',
  },
  space: {
    fr: 'Il n’y a plus assez de place sur ton téléphone pour cette mise à jour.',
    en: 'There is not enough space left on your phone for this update.',
  },
  corrupt: {
    fr: 'Le fichier reçu est abîmé. Relance le téléchargement.',
    en: 'The downloaded file is damaged. Start the download again.',
  },
  permission: {
    fr: 'Android a besoin de ton accord : dans l’écran qui s’ouvre, autorise TaperTou à installer des applis, puis réessaie.',
    en: 'Android needs your consent: on the screen that opens, allow TaperTou to install apps, then try again.',
  },
  cancelled: {
    fr: 'L’installation a été annulée. La mise à jour est déjà téléchargée : réessaie quand tu veux.',
    en: 'The installation was cancelled. The update is already downloaded: try again whenever you like.',
  },
  install: {
    fr: 'Android a refusé cette mise à jour. Télécharge le jeu depuis sa page GitHub.',
    en: 'Android refused this update. Get the game from its GitHub page.',
  },
} satisfies Record<string, LText>;
function failure(code: unknown): Error {
  const known = typeof code === 'string' && Object.hasOwn(FAILURES, code) ? (code as keyof typeof FAILURES) : 'install';
  return new Error(FAILURES[known][document.documentElement.lang === 'en' ? 'en' : 'fr']);
}

const SIDES = ['t', 'r', 'b', 'l'] as const;

/** Installe le pont si la page est dans l'appli. */
export function settleInAndroid(shell = globalThis.window?.TaperTouAndroid): void {
  if (!shell) return;
  const waiting = new Map<number, { done: (v: never) => void; failed: (e: Error) => void }>();
  let last = 0;
  let onProgress: (p: { percent: number; mbPerSec: number }) => void = () => {};
  const ask = <T>(send: (id: number) => void): Promise<T> =>
    new Promise<T>((done, failed) => {
      waiting.set(++last, { done, failed });
      send(last);
    });
  const edges = (list: string): void => {
    for (const [i, px] of list.split(',').entries()) {
      if (SIDES[i] && px !== '' && Number(px) >= 0) document.documentElement.style.setProperty(`--bord-${SIDES[i]}`, `${Number(px)}px`);
    }
  };

  window.tapertouDesk = {
    answer(id, ok, value) {
      const w = waiting.get(id);
      waiting.delete(id);
      if (ok) w?.done(value as never);
      else w?.failed(failure(value));
    },
    progress: (percent, mbPerSec) => onProgress({ percent, mbPerSec }),
    edges,
    back() {
      // Chaque écran sait déjà quoi faire de la touche Échap : revenir, fermer, ouvrir le menu de pause.
      const at = document.activeElement ?? document.body;
      for (const type of ['keydown', 'keyup']) at.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    },
  };
  edges(shell.edges());

  window.tapertou = {
    platform: 'android',
    version: shell.version(),
    packaged: true,
    updater: {
      check: () => ask<UpdateInfo | null>((id) => shell.check(id)),
      download: (cb) => {
        onProgress = cb;
        return ask<void>((id) => shell.download(id));
      },
      install: () => ask<void>((id) => shell.install(id)),
    },
    window: {
      // L'appli occupe toujours tout l'écran.
      setFullscreen: () => {},
      isFullscreen: () => Promise.resolve(true),
      quit: () => shell.quit(),
    },
    share: (text) => shell.share(text),
    openExternal: (url) => shell.open(url),
  } satisfies NativeBridge;
}

settleInAndroid();
