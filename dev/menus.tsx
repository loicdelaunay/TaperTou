/**
 * Planche d'essai des menus : /dev/menus.html?ecran=menu&lang=fr. Rien de ce fichier n'est livré.
 * Les données (profil, parties du réseau, fin de partie) sont inventées ici ; les écrans sont les vrais.
 */
import { effect } from '@preact/signals';
import { render } from 'preact';
import '../src/ui/theme.css';
import { loadManifests } from '../src/app/assets';
import type { LanConnection } from '../src/app/contracts';
import { settleMatch } from '../src/app/profile';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, lobby, profile, result, route, settings, update, type Route } from '../src/app/store';
import { createMatch, step, type Difficulty, type MatchConfig, type PlayerSetup } from '../src/sim/index';
import { createLobby, joinLobby, reduceLobby, type LobbyAction, type LobbyState } from '../src/net/lobby';
import type { LanGame } from '../src/net/protocol';
import { chat, room, trouble, type Trouble } from '../src/ui/menus/lan';
import { openLobby } from '../src/ui/menus/local';
import { Menus, UpdateBanner, actions } from '../src/ui/menus/index';
import { TipLayer } from '../src/ui/kit/index';
import { watchZone } from '../src/ui/kit/zone';

const q = new URLSearchParams(location.search);
/** Ce que ferait la vraie application, en plus court : on note la partie demandée et on quitte les menus. */
Object.assign(actions, {
  startMatch: (config: MatchConfig, me: number) => Object.assign(window, { lancee: { config, me } }),
  joinMatch: (session: unknown) => {
    Object.assign(window, { lancee: { session } });
    route.value = { k: 'match' };
  },
});
Object.assign(window, { essai: { lobby, profile, result, route, settings, update } });
const screen = q.get('ecran') ?? 'menu';
settings.value = { ...DEFAULT_SETTINGS, lang: q.get('lang') === 'en' ? 'en' : 'fr' };
profile.value = {
  ...structuredClone(DEFAULT_PROFILE), name: 'Zoé', color: 0, title: 'critic', xp: 3120,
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

const game = (id: string, name: string, host: string, mode: string, players: number, max: number, more: Partial<LanGame> = {}): LanGame => ({
  app: 'tapertou', protocol: 1, version: '0.1.0', id, name, host, port: 47800, mode, players, max, inGame: false, address: '192.168.1.42', seen: 0, ...more,
});
const GAMES: LanGame[] = [
  game('a1', 'La bagarre du mardi', 'Léa Mandale', 'skirmish', 3, 6), game('b2', 'Horde du dimanche soir, venez nombreux !', 'Sam', 'survival', 1, 3),
  game('c3', 'Le tournoi des cousins', 'Tonton Mandale', 'skirmish', 2, 2, { inGame: true }), game('d4', 'Version du futur', 'Nora', 'campaign', 1, 3, { version: '0.2.0' }),
  game('e5', 'Petit comité', 'Jules', 'skirmish', 2, 2),
];

if (q.has('natif')) {
  window.tapertou = {
    platform: 'desktop', version: '0.1.0', packaged: true,
    lan: {
      host: async () => ({ port: 47800, addresses: ['192.168.1.20', '10.0.0.4'] }), stop: async () => {},
      discover: (cb) => {
        if (q.has('parties')) setTimeout(() => cb(GAMES));
        return () => {};
      },
    },
    // natif=ajour | horsligne : ce que répond la recherche de mise à jour
    updater: { check: async () => (q.get('natif') === 'ajour' ? null : q.get('natif') === 'horsligne' ? Promise.reject(new Error('hors ligne')) : info), download: async () => {}, install: async () => {} },
    window: { setFullscreen: () => {}, isFullscreen: async () => true, quit: () => {} },
    openExternal: () => {},
  };
}

/** Salon de réseau joué tout seul : les actions passent par les mêmes règles que chez l'hôte. */
function fakeRoom(host: boolean): void {
  const me = host ? 'hote' : 'lea';
  let l = createLobby('hote', { name: 'Zoé', title: 'critic', color: 0 }, 'La bagarre du mardi');
  const act = (a: LobbyAction, who = me): void => {
    l = reduceLobby(l, who, a);
    lobby.value = l;
    for (const cb of listeners) cb(l);
  };
  const listeners = new Set<(l: LobbyState) => void>();
  act({ k: 'options', options: { teamSize: 3, map: 'canyon' } }, 'hote');
  l = joinLobby(l, 'lea', { name: 'Léa Mandale', title: 'confetti', color: 5 })!;
  l = joinLobby(l, 'sam', { name: 'Sam', title: 'nightOwl', color: 8 })!;
  act({ k: 'race', race: 'humans' }, 'hote');
  act({ k: 'race', race: 'undead' }, 'lea');
  act({ k: 'race', race: 'machines' }, 'sam');
  act({ k: 'ready', ready: q.has('pret') }, 'sam');
  act({ k: 'ready', ready: true }, 'lea');
  act({ k: 'slotKind', slot: 5, kind: 'closed' }, 'hote');
  const conn: LanConnection = {
    clientId: me, isHost: host, code: q.get('code'), onLink: () => () => {}, onLead: () => () => {}, get lobby() { return l; }, onLobby: (cb) => (listeners.add(cb), () => listeners.delete(cb)), onChat: () => () => {}, onStart: () => () => {},
    onClosed: () => () => {}, act: (a) => act(a), start: () => {}, leave: () => {},
    chat: (text) => void (chat.value = [...chat.value, { id: Date.now(), name: host ? 'Zoé' : 'Léa Mandale', text }]),
  };
  room.value = { conn, addresses: host ? ['192.168.1.20', '10.0.0.4'] : [] };
  setTimeout(() => {
    chat.value = [{ id: 1, name: 'Zoé', text: 'On prend le canyon ?' }, { id: 2, name: 'Sam', text: 'Oui, mais cette fois sans les mammouths sur mon château' }];
  }, 400);
}

/** Joue une vraie partie entre IA, à toute vitesse, pour remplir l'écran de fin. */
function playOut(cas: string): void {
  const ai = (difficulty: Difficulty): PlayerSetup['controller'] => ({ kind: 'ai', difficulty, personality: 'balanced' });
  const seat = (name: string, title: string, team: 0 | 1, slot: number, race: PlayerSetup['race'], color: number, d: Difficulty): PlayerSetup => ({ name, title, team, slot, race, color, controller: ai(d) });
  const strong = cas === 'perdu' ? 'easy' : 'hard';
  const weak = cas === 'perdu' ? 'hard' : 'easy';
  const big = cas === '3v3' || cas === 'spectateur';
  const players = [
    seat('Zoé', 'critic', 0, 0, 'humans', 0, strong),
    ...(big ? [seat('Léa Mandale', 'confetti', 0, 1, 'undead', 5, strong), seat('Sam', 'nightOwl', 0, 2, 'machines', 8, strong)] : []),
    ...(cas === 'survie' || cas === 'mission' ? [] : [seat('Kevin 3000', '', 1, 0, 'reptiles', 3, weak)]),
    ...(big ? [seat('Miss Uppercut', '', 1, 1, 'machines', 4, weak), seat('Mamie Cyclone', '', 1, 2, 'undead', 9, weak)] : []),
  ];
  const config: MatchConfig = {
    mode: cas === 'survie' ? 'survival' : cas === 'mission' ? 'campaign' : 'skirmish', seed: 11, pace: 'fast', map: 'canyon', mutators: cas === 'survie' ? ['glassCannons'] : [], startAge: 0, maxAge: 5,
    missionId: cas === 'mission' ? 'humans_2' : null, players,
  };
  const state = createMatch(config);
  const until = performance.now() + 9000;
  while (state.winner === null && performance.now() < until) step(state, []);
  if (state.winner === null) state.winner = cas === 'survie' ? -1 : 0;
  const done = settleMatch(profile.value, state, cas === 'spectateur' ? -1 : 0);
  profile.value = done.profile;
  result.value = done.result;
}

switch (screen) {
  case 'end':
    playOut(q.get('cas') ?? 'gagne');
    break;
  case 'lobby':
    fakeRoom(!q.has('invite'));
    break;
  case 'browse':
    if (q.has('pepin')) trouble.value = { why: q.get('pepin') as Trouble['why'], address: '192.168.1.42', hostVersion: q.get('v') ?? '0.2.0' };
    break;
  case 'coop':
    openLobby('campaign', q.get('mission') ?? 'undead_3');
    break;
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
const ROUTES: Record<string, Route['k']> = { accueil: 'menu', offre: 'menu', telechargement: 'menu', pret: 'menu', echec: 'menu', coop: 'mission' };
route.value = { k: q.get('vers') ?? ROUTES[screen] ?? screen } as Route;
if (q.has('nom')) profile.value = { ...profile.value, name: q.get('nom')! };
if (q.has('echelle')) settings.value = { ...settings.value, uiScale: Number(q.get('echelle')) };

// Ce que l'application fait des réglages, réduit à ce qui se voit dans les menus.
effect(() => document.documentElement.style.setProperty('--ui', String(settings.value.uiScale)));
await loadManifests();
// Zone sûre d'un téléphone, en px : ?bords=haut,droite,bas,gauche
for (const [i, px] of (q.get('bords') ?? '').split(',').entries()) if (px) document.documentElement.style.setProperty(`--bord-${'trbl'[i]}`, `${px}px`);
watchZone();
render(<><Menus /><UpdateBanner /><TipLayer /></>, document.getElementById('app')!);
