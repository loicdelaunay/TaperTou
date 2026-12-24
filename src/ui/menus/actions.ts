import type { GameSession } from '../../app/contracts';
import type { MatchConfig } from '../../sim/index';

/**
 * Ce que les menus demandent à l'application. Le composant racine remplace ces fonctions au démarrage :
 *   Object.assign(actions, { startMatch: (config, me) => ..., joinMatch: (session) => ... });
 * Par défaut elles ne font rien : les menus s'affichent et se testent sans moteur de jeu.
 */
export const actions = {
  /** Lance une partie sur ce PC et passe à l'écran de bataille. me = -1 : personne ne joue, on regarde. */
  startMatch(_config: MatchConfig, _me: number): void {},
  /** Une partie en réseau commence, ou reprend après une coupure. Le premier session.update() dira « chargement fini ». */
  joinMatch(_session: GameSession): void {},
};
