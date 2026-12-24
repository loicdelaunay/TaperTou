import { foeName } from '../../i18n/hud';
import type { PlayerState, SimState } from '../../sim/index';
import { lang } from './format';

/** Les adversaires des missions et de la survie n'ont pas tous une base comme les autres, ni un nom choisi par un joueur. */

/** Trou dans le décor d'où sort l'ennemi : il n'y a pas de base à regarder, à suivre ou à faire tomber. */
export const isPortal = (p: PlayerState): boolean => p.base.portal !== undefined && !underField(p);

/** Vraie base, mais sous un champ de force : intouchable jusqu'à ce que l'histoire le fasse tomber. */
export const underField = (p: PlayerState): boolean => p.base.portal?.field === true;

/** La horde de la survie pioche ses troupes chez les quatre peuples : annoncer celui de son meneur ferait préparer la mauvaise défense. */
export const mixed = (p: PlayerState, s: SimState): boolean => s.survival !== null && isPortal(p);

/** Nom à afficher. Celui d'un joueur ne change jamais ; celui d'une ville ennemie se lit dans la langue choisie. */
export const nameOf = (p: PlayerState | undefined): string => (!p ? '' : p.controller.kind === 'human' ? p.name : foeName(p.name, lang()));
