import { settings } from '../../app/store';
import { foeName } from '../../i18n/hud';
import { L, t, typeset, type Key } from '../../i18n/index';
import type { LText, PlayerState } from '../../sim/index';

/** Texte des menus. */
export const tr = (key: Key, params?: Record<string, string | number>): string => typeset(t(key, params));
/** Texte venant des données du jeu. */
export const say = (text: LText): string => typeset(L(text));
/** Nom d'un camp dirigé par le jeu : les villes ennemies se lisent dans la langue choisie, comme pendant la bataille. */
export const foe = (name: string): string => foeName(name, settings.value.lang);
/** Nom d'un joueur de la partie. Celui d'un humain ne change jamais, même s'il s'appelle comme une ville. */
export const nameOf = (p: PlayerState): string => (p.controller.kind === 'human' ? p.name : foe(p.name));

type Counted = Key extends infer K ? (K extends `${infer B}.many` ? B : never) : never;
/** Accord au pluriel : « clé.one » ou « clé.many », avec {n}. En français, zéro est singulier. */
export function trn(key: Counted, n: number, params?: Record<string, string | number>): string {
  const one = settings.value.lang === 'fr' ? n < 2 : n === 1;
  return tr(`${key}.${one ? 'one' : 'many'}` as Key, { n: num(n), ...params });
}

/** Une réplique entre guillemets de la langue. */
export const quote = (text: LText): string => (settings.value.lang === 'fr' ? `«\u00a0${say(text)}\u00a0»` : `“${say(text)}”`);

export const num = (n: number, digits = 0): string =>
  n.toLocaleString(settings.value.lang, { maximumFractionDigits: digits }).replaceAll('\u202f', '\u00a0');

/** 14 min 32 s. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}\u00a0min\u00a0${String(s % 60).padStart(2, '0')}` : `${s}\u00a0s`;
}
