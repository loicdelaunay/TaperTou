import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { uiSound } from '../kit/index';

/**
 * Clavier des menus. Échap ferme la couche du dessus : une fenêtre, sinon l'écran. Les flèches passent au bouton le plus
 * proche dans la direction voulue, comme à la manette ; Tab et Maj+Tab marchent normalement.
 */

const layers: { current: () => void }[] = [];

/** Déclare ce que fait « retour » tant que le composant est affiché. */
export function useBack(back: () => void): void {
  const ref = useRef(back);
  ref.current = back;
  useEffect(() => {
    layers.push(ref);
    return () => void layers.splice(layers.indexOf(ref), 1);
  }, []);
}
export const goBack = (): void => layers.at(-1)?.current();

/**
 * Donne la main à un élément quand il apparaît. L'attribut HTML « autofocus » ne sert qu'une fois par page : dans une
 * application, seul le tout premier écran en profiterait.
 */
export function useFocus<T extends HTMLElement>(on: boolean): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (on) ref.current?.focus({ preventScroll: true });
  }, [on]);
  return ref;
}

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]';
const DIRS: Record<string, readonly [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

function step(root: Element, [dx, dy]: readonly [number, number]): void {
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[inert]') && el.offsetParent !== null);
  const from = document.activeElement as HTMLElement | null;
  if (!from || !all.includes(from)) return all[0]?.focus();
  const a = from.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let least = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    // Distance entre bords dans la direction demandée ; l'écart de côté compte triple, sinon on saute de colonne.
    const ahead = dx !== 0 ? (dx > 0 ? b.left - a.right : a.left - b.right) : dy > 0 ? b.top - a.bottom : a.top - b.bottom;
    const size = dx !== 0 ? Math.min(a.width, b.width) : Math.min(a.height, b.height);
    if (ahead < -size / 2) continue;
    const side = dx !== 0 ? gap(a.top, a.bottom, b.top, b.bottom) : gap(a.left, a.right, b.left, b.right);
    const centre = dx !== 0 ? Math.abs(a.top + a.height / 2 - b.top - b.height / 2) : Math.abs(a.left + a.width / 2 - b.left - b.width / 2);
    const cost = Math.max(0, ahead) + side * 3 + centre * 0.15;
    if (cost < least) {
      least = cost;
      best = el;
    }
  }
  best?.focus();
}
const gap = (a0: number, a1: number, b0: number, b1: number): number => Math.max(0, b0 - a1, a0 - b1);

function onKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
  const el = e.target as HTMLElement;
  // Touche restée enfoncée : l'écran suivant a déjà la main sur son bouton principal, il partirait tout seul.
  if (e.repeat && (e.key === 'Enter' || e.key === ' ') && el instanceof HTMLButtonElement) return e.preventDefault();
  if (e.key === 'Escape') {
    if (!layers.length) return;
    e.preventDefault();
    uiSound.play('back');
    return goBack();
  }
  const dir = DIRS[e.key];
  if (!dir) return;
  const input = el instanceof HTMLInputElement ? el.type : '';
  // Gauche et droite servent déjà à écrire et à régler un curseur.
  if (input && dir[0] !== 0) return;
  e.preventDefault();
  const roots = document.querySelectorAll('.menus');
  const dialogs = document.querySelectorAll('.menus [role=dialog]');
  step(dialogs[dialogs.length - 1] ?? roots[0] ?? document.body, dir);
}

/** À monter une fois par arbre de menus. */
export function Keys(): null {
  useEffect(() => {
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  return null;
}
