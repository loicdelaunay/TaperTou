/**
 * Planche d'essai des menus : /dev/menus.html?ecran=menu&lang=fr. Rien de ce fichier n'est livré.
 * Les données (profil, parties du réseau, fin de partie) sont inventées ici ; les écrans sont les vrais.
 */
import { render } from 'preact';
import '../src/ui/theme.css';
import { loadManifests } from '../src/app/assets';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, profile, route, settings, update, type Route } from '../src/app/store';
import { Menus, UpdateBanner } from '../src/ui/menus/index';
import { TipLayer } from '../src/ui/kit/index';

const q = new URLSearchParams(location.search);
const screen = q.get('ecran') ?? 'menu';
settings.value = { ...DEFAULT_SETTINGS, lang: q.get('lang') === 'en' ? 'en' : 'fr' };
profile.value = {
  ...structuredClone(DEFAULT_PROFILE), name: 'Loïc', color: 0, title: 'critic', xp: 3120,
  stats: { games: 31, wins: 17, kills: 2140, losses: 1730, ages: 74, crits: 1180, ricochets: 860, bestWave: 12, byRace: { humans: { games: 12, wins: 8 }, undead: { games: 9, wins: 4 }, machines: { games: 5, wins: 3 }, reptiles: { games: 2, wins: 0 } } },
  unlockedTitles: ['rookie', 'firstWin', 'slugger', 'goodSport', 'shredder', 'confetti', 'critic', 'ancient', 'penGeneral', 'bouncer', 'agent', 'taped'],
  missions: { humans_1: 3, humans_2: 2, humans_3: 1, reptiles_1: 2 }, tutorialDone: true,
};

const NOTES = `Une grosse mise à jour des coulisses.

• Les triceratops ne chargent plus leurs propres alliés. Ils s'excusent.
• Nouvelle carte : la Toundra qui pique.
• Le Comte Goutte boit un peu moins vite.
• Correction d'un raptor qui restait coincé dans sa coquille.`;
const info = { version: '0.2.0', notes: NOTES, size: 184.3 };

if (q.has('natif')) {
  window.tapertou = {
    version: '0.1.0', packaged: true,
    lan: { host: async () => ({ port: 47800, addresses: ['192.168.1.20', '10.0.0.4'] }), stop: async () => {}, discover: () => () => {} },
    updater: { check: async () => info, download: async () => {}, install: () => {} },
    window: { setFullscreen: () => {}, isFullscreen: async () => true, quit: () => {} },
    openExternal: () => {},
  };
}

switch (screen) {
  case 'accueil':
    profile.value = structuredClone(DEFAULT_PROFILE);
    break;
  case 'offre':
    update.value = { k: 'offer', info };
    break;
  case 'telechargement':
    update.value = { k: 'downloading', info, percent: 42, mbPerSec: 8.3 };
    break;
  case 'pret':
    update.value = { k: 'ready', info };
    break;
  case 'echec':
    update.value = { k: 'failed', info, message: 'Le téléchargement s’est arrêté : la connexion à Internet a lâché. Réessaie dans un instant.' };
    break;
}
route.value = { k: ['menu', 'accueil', 'offre', 'telechargement', 'pret', 'echec'].includes(screen) ? 'menu' : screen } as Route;

await loadManifests();
render(<><Menus /><UpdateBanner /><TipLayer /></>, document.getElementById('app')!);
