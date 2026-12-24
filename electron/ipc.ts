import type { LText } from '../src/sim/types';

/** Canaux entre la page et le processus principal. */
export const CHANNEL = {
  host: 'lan:host',
  stop: 'lan:stop',
  secret: 'lan:secret',
  discover: 'lan:discover',
  games: 'lan:games',
  check: 'update:check',
  download: 'update:download',
  progress: 'update:progress',
  install: 'update:install',
  setFullscreen: 'window:set-fullscreen',
  isFullscreen: 'window:is-fullscreen',
  fullscreen: 'window:fullscreen',
  quit: 'window:quit',
  open: 'open-external',
} as const;

/** Tout ce qui peut échouer et que le joueur doit pouvoir lire. */
export const FAILURES = {
  hostPort: {
    fr: 'Impossible d’ouvrir la partie : Windows refuse tous les ports réseau essayés. Redémarre le PC, puis réessaie.',
    en: 'Could not open the game: Windows refused every network port we tried. Restart the PC, then try again.',
  },
  updateNetwork: {
    fr: 'Le téléchargement s’est arrêté : la connexion à Internet a lâché. Réessaie dans un instant.',
    en: 'The download stopped: the Internet connection dropped. Try again in a moment.',
  },
  updateDisk: {
    fr: 'Il n’y a plus assez de place sur le disque pour télécharger la mise à jour.',
    en: 'There is not enough disk space left to download the update.',
  },
  updateCorrupt: {
    fr: 'Le fichier reçu est abîmé. Relance le téléchargement.',
    en: 'The downloaded file is damaged. Start the download again.',
  },
  updateFailed: {
    fr: 'La mise à jour n’a pas pu être téléchargée. Réessaie plus tard, ou télécharge le jeu depuis sa page GitHub.',
    en: 'The update could not be downloaded. Try again later, or get the game from its GitHub page.',
  },
} as const satisfies Record<string, LText>;
export type Failure = keyof typeof FAILURES;

/** Une erreur voyage sous forme de code : seule la page connaît la langue du joueur. */
export type Reply<T> = { ok: true; value: T } | { ok: false; error: Failure };

export class NativeError extends Error {
  constructor(readonly code: Failure) {
    super(FAILURES[code].fr);
  }
}
