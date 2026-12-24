import { settings } from '../app/store';
import type { LText } from '../sim/types';
import { COMMON } from './common';
import { HUD } from './hud';
import { MENUS } from './menus';

/** Un dictionnaire par domaine : { clé: { fr, en } }. Les paramètres s'écrivent {nom}. */
export type Dict = Record<string, LText>;
const ALL: Dict = { ...COMMON, ...MENUS, ...HUD };

export type Key = keyof typeof COMMON | keyof typeof MENUS | keyof typeof HUD;

/** Texte d'interface dans la langue choisie. Réactif : à appeler pendant le rendu d'un composant. */
export function t(key: Key, params?: Record<string, string | number>): string {
  const entry = ALL[key as string];
  if (!entry) return String(key);
  let s = entry[settings.value.lang];
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Texte localisé venant des données du jeu. */
export const L = (text: LText): string => text[settings.value.lang];
