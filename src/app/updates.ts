import { signal } from '@preact/signals';
import { update } from './store';

/** Recherche de mises à jour du jeu installé : au démarrage, toutes les cinq minutes, et quand le joueur le demande. */

export const EVERY_MS = 5 * 60_000;
/** Temps laissé pour lire la réponse, avant que le bouton propose de chercher à nouveau. */
const READ_MS = 6000;

/** Ce qu'a donné la recherche : une version plus récente, rien de neuf, ou pas de réponse. */
export type Found = 'news' | 'fresh' | 'failed';
/** Ce que montre le bouton à côté de la version. Les recherches faites toutes seules n'y changent rien. */
export const asked = signal<'idle' | 'busy' | Found>('idle');

let running: Promise<Found> | null = null;
let last = -Infinity;
let reading: ReturnType<typeof setTimeout> | undefined;

/** Une annonce encore sans suite peut être dépassée par une version plus récente. Un téléchargement commencé, non. */
const open = (): boolean => update.peek().k === 'none' || update.peek().k === 'offer';

export function lookForUpdate(): Promise<Found> {
  const bridge = globalThis.window?.tapertou;
  if (!bridge) return Promise.resolve('fresh');
  if (!open()) return Promise.resolve('news');
  running ??= (async (): Promise<Found> => {
    last = performance.now();
    try {
      const info = await bridge.updater.check();
      const now = update.peek();
      // La même annonce, écartée par le joueur ou non, n'est pas répétée.
      if (info && open() && !(now.k === 'offer' && now.info.version === info.version)) update.value = { k: 'offer', info };
      return update.peek().k === 'none' ? 'fresh' : 'news';
    } catch {
      return update.peek().k === 'none' ? 'failed' : 'news';
    } finally {
      running = null;
    }
  })();
  return running;
}

/** La recherche en cours, s'il y en a une : télécharger pendant qu'elle change d'annonce mélangerait deux versions. */
export const settled = async (): Promise<void> => void (await running);

/** Demandée par le joueur : il doit voir une réponse, même « rien de neuf ». */
export async function askForUpdate(): Promise<Found> {
  if (asked.peek() === 'busy') return 'fresh';
  clearTimeout(reading);
  asked.value = 'busy';
  const found = await lookForUpdate();
  asked.value = found;
  reading = setTimeout(() => (asked.value = 'idle'), READ_MS);
  return found;
}

/** À appeler une fois, au démarrage. Renvoie de quoi tout arrêter. */
export function watchUpdates(): () => void {
  if (!globalThis.window?.tapertou) return () => {};
  const look = (): void => void lookForUpdate();
  // Fenêtre réduite, téléphone dans la poche : on attend le retour du joueur.
  const due = (): void => {
    if (!document.hidden && performance.now() - last >= EVERY_MS - 1000) look();
  };
  look();
  const timer = setInterval(due, EVERY_MS);
  document.addEventListener('visibilitychange', due);
  // Pas de réseau au lancement : on redemande dès qu'il revient.
  window.addEventListener('online', look);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', due);
    window.removeEventListener('online', look);
  };
}
