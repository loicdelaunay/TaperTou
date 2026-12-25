import { settings, touch } from '../app/store';
import type { LText } from '../sim/types';
import { COMMON } from './common';
import { HUD } from './hud';
import { MENUS } from './menus';

/** Un dictionnaire par domaine : { clé: { fr, en } }. Les paramètres s'écrivent {nom}. */
export type Dict = Record<string, LText>;
const ALL: Dict = { ...COMMON, ...MENUS, ...HUD };

export type Key = keyof typeof COMMON | keyof typeof MENUS | keyof typeof HUD;

type Params = Record<string, string | number>;

/** « de » devant un nom propre : d'Alex, du Comte Goutte, des Plaignants, de la Coalition. */
function of(name: string): string {
  if (/^les /i.test(name)) return `des ${name.slice(4)}`;
  if (/^le /i.test(name)) return `du ${name.slice(3)}`;
  if (/^(la |l['’])/i.test(name)) return `de l${name.slice(1)}`;
  return /^([aeiouàâäéèêëîïôöûüœæ]|y(?![aeiouyàâäéèêëîïôöûüœæ]))/i.test(name) ? `d'${name}` : `de ${name}`;
}

/** Insère les valeurs dans la phrase. Le « de » français et le « 's » anglais s'accordent avec le nom qu'ils reçoivent. */
const insert = (text: string, params: Params): string =>
  text.replace(/(\bde )?\{(\w+)\}('s)?/g, (all: string, de: string | undefined, key: string, own = '') => {
    const v = params[key];
    if (v === undefined) return all;
    const name = String(v);
    return (de ? of(name) : name) + (own && /s$/i.test(name) ? "'" : own);
  });

/**
 * Texte d'interface dans la langue choisie. Réactif : à appeler pendant le rendu d'un composant.
 * « clé.touch », si elle existe, remplace « clé » pour qui joue avec les doigts.
 */
export function t(key: Key, params?: Params): string {
  const entry = (touch.value && ALL[`${key}.touch`]) || ALL[key as string];
  if (!entry) return String(key);
  const text = entry[settings.value.lang];
  return params ? insert(text, params) : text;
}

/** Texte localisé venant des données du jeu. */
export const L = (text: LText): string => text[settings.value.lang];

/**
 * Finitions typographiques, les mêmes partout : apostrophes courbes, et espaces insécables devant la ponctuation double du
 * français ou entre un nombre et son unité. Sans elles, un « ! » se retrouve seul au début d'une ligne.
 */
export const typeset = (text: string): string =>
  text.replaceAll("'", '’').replaceAll('...', '…').replace(/\((\d+) /g, '($1\u00a0').replace(/ (?=[!?:;»%])/g, '\u00a0').replaceAll('« ', '«\u00a0')
    .replace(/(\d) (?=(?:\d{3}|or|s|XP|PV|px)\b)/g, '$1\u00a0');
