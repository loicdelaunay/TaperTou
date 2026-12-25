import { effect, signal } from '@preact/signals';
import { route } from './store';

/**
 * Le jeu ouvert dans un simple navigateur : ce que la fenêtre d'Electron règle pour lui dans le jeu installé. L'onglet qu'on ferme par
 * mégarde, et les téléphones et tablettes, dont l'écran est plus petit et change de sens.
 */

/** Téléphone tenu debout : l'interface y serait illisible, on demande de le coucher. */
export const upright = signal(false);
const UPRIGHT = '(pointer: coarse) and (orientation: portrait) and (max-width: 640px)';
/** Petit côté des plus grands téléphones, en px. Au-delà, la barre du navigateur ne gêne plus. */
const PHONE = 600;

/** Au doigt, dans l'appli Android comme dans un navigateur. */
export function settleInApp(): void {
  // Un doigt qui s'attarde proposerait d'enregistrer l'image qui est dessous.
  addEventListener('contextmenu', (e) => e.target instanceof HTMLInputElement || e.preventDefault());
}

export function settleInBrowser(): void {
  // Fermer l'onglet ou revenir en arrière perdrait la partie en cours : le navigateur demande d'abord si c'est voulu.
  const ask = (e: BeforeUnloadEvent): void => e.preventDefault();
  effect(() => {
    if (route.value.k === 'match') addEventListener('beforeunload', ask);
    else removeEventListener('beforeunload', ask);
  });
  if (!matchMedia('(pointer: coarse)').matches) return;

  const standing = matchMedia(UPRIGHT);
  const look = (): void => void (upright.value = standing.matches);
  standing.addEventListener('change', look);
  look();
  settleInApp();
  if (Math.min(screen.width, screen.height) < PHONE) addEventListener('click', () => void widen().catch(() => {}), { once: true });
}

/** Au premier toucher sur un téléphone : toute la place, et couché si le navigateur le permet. S'il refuse, on n'insiste pas. */
async function widen(): Promise<void> {
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  await (screen.orientation as ScreenOrientation & { lock(to: string): Promise<void> }).lock('landscape');
}
