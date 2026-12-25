/** Textes partagés par les menus et l'interface de bataille. */
export const COMMON = {
  'common.back': { fr: 'Retour', en: 'Back' },
  'common.close': { fr: 'Fermer', en: 'Close' },
  'common.cancel': { fr: 'Annuler', en: 'Cancel' },
  'common.yes': { fr: 'Oui', en: 'Yes' },
  'common.no': { fr: 'Non', en: 'No' },
  'common.gold': { fr: 'Or', en: 'Gold' },
  'common.age': { fr: 'Âge', en: 'Age' },
  'match.loading': { fr: 'On découpe les dernières marionnettes…', en: 'Cutting out the last puppets…' },
  'match.failed': { fr: 'La bataille n’a pas pu s’afficher', en: 'The battle could not be displayed' },
  'match.webgl': {
    fr: 'Ton navigateur ne sait pas dessiner une bataille : il lui manque l’accélération graphique (WebGL). Mets-le à jour, active-la dans ses réglages, ou essaie avec un autre.',
    en: 'Your browser cannot draw a battle: it has no graphics acceleration (WebGL). Update it, turn that on in its settings, or try another one.',
  },
  'match.offline': {
    fr: 'La connexion a lâché en plein chargement. Quand elle sera revenue, recharge la page.',
    en: 'The connection dropped while loading. Once it is back, reload the page.',
  },
  'turn.title': { fr: 'Couche ton téléphone !', en: 'Lay your phone on its side!' },
  'turn.text': { fr: 'La scène est tout en largeur. Debout, tu ne verrais que du rideau.', en: 'The stage is wide. Upright, all you would see is curtain.' },
} as const;
