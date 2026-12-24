import { settings } from '../../app/store';
import { L, t, type Key } from '../../i18n/index';
import type { LText } from '../../sim/index';

/**
 * Finitions typographiques : apostrophes courbes partout, espaces insécables devant la ponctuation double en français.
 * Sans elles, un « ! » se retrouve seul au début d'une ligne.
 */
export function typo(text: string): string {
  const s = text.replaceAll('\'', '’').replaceAll('...', '…');
  return s.replace(/ (?=[!?:;»%])/g, '\u00a0').replaceAll('« ', '«\u00a0').replace(/(\d) (?=\d{3}\b)/g, '$1\u00a0');
}

/** Texte des menus. Contracte « de Le Comte » en « du Comte » quand un nom propre est inséré dans la phrase. */
export const tr = (key: Key, params?: Record<string, string | number>): string => {
  const s = typo(t(key, params));
  return settings.value.lang === 'fr' ? s.replace(/\bde Le /g, 'du ') : s;
};
/** Texte venant des données du jeu. */
export const say = (text: LText): string => typo(L(text));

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
