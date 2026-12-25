import type {
  AgeId, Difficulty, GameMode, MapId, MatchConfig, MutatorId, Pace, Personality, PlayerSetup, RaceId, Team,
} from '../sim/types';

/**
 * Salon : état partagé par le jeu local et le réseau. Tout passe par `reduceLobby`, fonction pure
 * exécutée par l'hôte (serveur) en réseau, ou directement en local.
 */

export type RaceChoice = RaceId | 'random';
export type PersonalityChoice = Personality | 'random';

export interface LobbySlot {
  /** 0-2 : équipe gauche, 3-5 : équipe droite. id % 3 = place dans la file (0 = base de devant). */
  id: number;
  kind: 'open' | 'closed' | 'human' | 'ai';
  /** Client réseau (ou 'local'), null pour une IA ou une place vide. */
  clientId: string | null;
  name: string;
  title: string;
  race: RaceChoice;
  color: number;
  difficulty: Difficulty;
  personality: PersonalityChoice;
  ready: boolean;
  /** En ligne : sa liaison est coupée, sa place l'attend encore un peu. */
  away?: boolean;
}

export interface LobbyState {
  name: string;
  hostId: string;
  mode: GameMode;
  /** Taille maximale d'une équipe : 1, 2 ou 3 places affichées par camp. */
  teamSize: 1 | 2 | 3;
  pace: Pace;
  map: MapId | 'random';
  mutators: MutatorId[];
  startAge: AgeId;
  maxAge: AgeId;
  missionId: string | null;
  slots: LobbySlot[];
}

export type LobbyAction =
  // Un joueur modifie sa propre place
  | { k: 'race'; race: RaceChoice }
  | { k: 'color'; color: number }
  | { k: 'title'; title: string }
  | { k: 'ready'; ready: boolean }
  | { k: 'move'; slot: number }
  // Réservé à l'hôte
  | { k: 'slotKind'; slot: number; kind: 'open' | 'closed' | 'ai' }
  | { k: 'ai'; slot: number; race?: RaceChoice; color?: number; difficulty?: Difficulty; personality?: PersonalityChoice }
  | { k: 'swap'; a: number; b: number }
  | { k: 'kick'; slot: number }
  | { k: 'options'; options: Partial<Pick<LobbyState, 'name' | 'mode' | 'teamSize' | 'pace' | 'map' | 'mutators' | 'startAge' | 'maxAge' | 'missionId'>> };

export interface Identity {
  name: string;
  title: string;
  color: number;
}

/**
 * Les mêmes dans toutes les langues : en réseau, un Français et un Anglais parlent du même adversaire. Chacun doit donc se
 * comprendre, et faire sourire, dans les deux.
 */
const AI_NAMES = [
  'Mamie Cyclone', 'Lord Carton', 'Kevin 3000', 'Marcel Missile', 'Miss Uppercut', 'Colonel Confetti', 'Gaston Baston', 'Josette Dynamite', 'Rico Ricochet', 'Prof. Punch',
];

const teamOf = (id: number): Team => (id < 3 ? 0 : 1);
const inPlay = (l: Pick<LobbyState, 'teamSize'>, id: number): boolean => id % 3 < l.teamSize;

function freeColor(slots: readonly LobbySlot[], want: number, self: number): number {
  const used = new Set(slots.filter((s) => s.id !== self && (s.kind === 'human' || s.kind === 'ai')).map((s) => s.color));
  if (!used.has(want)) return want;
  for (let i = 0; i < 12; i++) if (!used.has((want + i) % 12)) return (want + i) % 12;
  return want;
}

export function createLobby(hostId: string, me: Identity, name = `Partie de ${me.name}`): LobbyState {
  const slots: LobbySlot[] = Array.from({ length: 6 }, (_, id) => ({
    id, kind: 'open', clientId: null, name: '', title: '', race: 'random', color: id, difficulty: 'normal',
    personality: 'random', ready: false,
  }));
  const l: LobbyState = {
    name, hostId, mode: 'skirmish', teamSize: 1, pace: 'normal', map: 'random', mutators: [], startAge: 0, maxAge: 5, missionId: null, slots,
  };
  seat(l, 0, hostId, me);
  return l;
}

function seat(l: LobbyState, id: number, clientId: string, me: Identity): void {
  const s = l.slots[id]!;
  s.kind = 'human';
  s.clientId = clientId;
  s.name = me.name;
  s.title = me.title;
  s.color = freeColor(l.slots, me.color, id);
  s.ready = clientId === l.hostId;
}

/** Nom d'une IA, jamais celui d'une autre du même salon. */
function aiName(slots: readonly LobbySlot[], s: LobbySlot): string {
  const taken = new Set(slots.filter((q) => q !== s && q.kind === 'ai').map((q) => q.name));
  const from = s.id * 3 + s.color;
  const order = AI_NAMES.map((_, i) => AI_NAMES[(from + i) % AI_NAMES.length]!);
  return order.find((name) => !taken.has(name)) ?? order[0]!;
}

function clear(slots: readonly LobbySlot[], s: LobbySlot, kind: 'open' | 'closed' | 'ai'): void {
  s.kind = kind;
  s.clientId = null;
  s.title = '';
  s.ready = kind === 'ai';
  s.name = kind === 'ai' ? aiName(slots, s) : '';
  delete s.away;
}

/** Installe un nouvel arrivant à la première place libre, en équilibrant les équipes. null si c'est complet. */
export function joinLobby(l: LobbyState, clientId: string, me: Identity): LobbyState | null {
  const next = structuredClone(l);
  const coop = next.mode !== 'skirmish';
  const humans = (t: Team): number => next.slots.filter((s) => teamOf(s.id) === t && s.kind === 'human').length;
  const free = next.slots
    .filter((s) => inPlay(next, s.id) && (s.kind === 'open' || s.kind === 'ai') && (!coop || teamOf(s.id) === 0))
    .sort((a, b) => Number(a.kind === 'ai') - Number(b.kind === 'ai') || humans(teamOf(a.id)) - humans(teamOf(b.id)) || a.id - b.id)[0];
  if (!free) return null;
  seat(next, free.id, clientId, me);
  return next;
}

export function leaveLobby(l: LobbyState, clientId: string): LobbyState {
  const next = structuredClone(l);
  for (const s of next.slots) if (s.clientId === clientId) clear(next.slots, s, 'open');
  return next;
}

/** Applique une action. Les actions non autorisées renvoient l'état inchangé (même référence). */
export function reduceLobby(l: LobbyState, clientId: string, a: LobbyAction): LobbyState {
  const host = clientId === l.hostId;
  const mine = l.slots.find((s) => s.clientId === clientId);
  const next = structuredClone(l);
  const own = next.slots.find((s) => s.clientId === clientId);
  switch (a.k) {
    case 'race':
      if (!own) return l;
      own.race = a.race;
      return next;
    case 'color':
      if (!own) return l;
      own.color = freeColor(next.slots, a.color, own.id);
      return next;
    case 'title':
      if (!own || own.title === a.title) return l;
      own.title = a.title;
      return next;
    case 'ready':
      if (!own) return l;
      own.ready = a.ready || host;
      return next;
    case 'move': {
      const to = next.slots[a.slot];
      if (!own || !mine || !to || !inPlay(l, a.slot) || to.kind === 'closed' || to.kind === 'human') return l;
      if (l.mode !== 'skirmish' && teamOf(a.slot) === 1) return l;
      const from = { ...own };
      const target = { ...to };
      Object.assign(to, from, { id: to.id });
      Object.assign(own, target, { id: from.id });
      return next;
    }
    case 'slotKind': {
      const s = next.slots[a.slot];
      if (!host || !s || s.kind === 'human') return l;
      clear(next.slots, s, a.kind);
      if (a.kind === 'ai') s.color = freeColor(next.slots, s.color, s.id);
      return next;
    }
    case 'ai': {
      const s = next.slots[a.slot];
      if (!host || !s || s.kind !== 'ai') return l;
      if (a.race) s.race = a.race;
      if (a.color !== undefined) s.color = freeColor(next.slots, a.color, s.id);
      if (a.difficulty) s.difficulty = a.difficulty;
      if (a.personality) s.personality = a.personality;
      return next;
    }
    case 'swap': {
      const x = next.slots[a.a];
      const y = next.slots[a.b];
      if (!host || !x || !y || x === y) return l;
      const copy = { ...x };
      Object.assign(x, y, { id: x.id });
      Object.assign(y, copy, { id: y.id });
      return next;
    }
    case 'kick': {
      const s = next.slots[a.slot];
      if (!host || !s || s.kind !== 'human' || s.clientId === l.hostId) return l;
      clear(next.slots, s, 'open');
      return next;
    }
    case 'options':
      if (!host) return l;
      Object.assign(next, a.options);
      if (next.maxAge < next.startAge) next.maxAge = next.startAge;
      return next;
  }
}

/** Raison qui empêche de lancer la partie, ou null. */
export function lobbyBlocker(l: LobbyState): 'notReady' | 'needOpponent' | 'needAlly' | 'needMission' | null {
  const play = l.slots.filter((s) => inPlay(l, s.id) && (s.kind === 'human' || s.kind === 'ai'));
  if (play.some((s) => s.kind === 'human' && !s.ready && s.clientId !== l.hostId)) return 'notReady';
  if (!play.some((s) => teamOf(s.id) === 0)) return 'needAlly';
  if (l.mode === 'skirmish' && !play.some((s) => teamOf(s.id) === 1)) return 'needOpponent';
  if (l.mode === 'campaign' && !l.missionId) return 'needMission';
  return null;
}

/** Petit générateur local pour les choix « au hasard » (hors simulation, exécuté par l'hôte uniquement). */
function mix(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
}

/** Où piocher les choix « au hasard ». */
export interface Pools {
  races: readonly RaceId[];
  maps: readonly MapId[];
  personalities: readonly Personality[];
}
const POOLS: Pools = {
  races: ['humans', 'reptiles', 'machines', 'undead'],
  maps: ['canyon', 'jungle', 'scrapyard', 'tundra', 'necropolis'],
  personalities: ['rusher', 'turtle', 'economist', 'balanced'],
};

/**
 * Transforme le salon en configuration de partie. `owners[i]` = client du joueur i (null pour une IA).
 * Les places vides sont ignorées et la file de chaque équipe est resserrée vers l'avant.
 * En survie et en campagne, seul le camp gauche est rempli ici ; la simulation ajoute le camp adverse.
 */
export function lobbyToConfig(l: LobbyState, seed: number, pools: Pools = POOLS): { config: MatchConfig; owners: (string | null)[] } {
  const rnd = mix(seed);
  const any = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)] as T;
  const players: PlayerSetup[] = [];
  const owners: (string | null)[] = [];
  for (const team of [0, 1] as const) {
    if (team === 1 && l.mode !== 'skirmish') continue;
    let slot = 0;
    for (const s of l.slots) {
      if (teamOf(s.id) !== team || !inPlay(l, s.id) || (s.kind !== 'human' && s.kind !== 'ai')) continue;
      players.push({
        name: s.name, title: s.title, team, slot: slot++, race: s.race === 'random' ? any(pools.races) : s.race, color: s.color,
        controller: s.kind === 'human'
          ? { kind: 'human' }
          : { kind: 'ai', difficulty: s.difficulty, personality: s.personality === 'random' ? any(pools.personalities) : s.personality },
      });
      owners.push(s.kind === 'human' ? s.clientId : null);
    }
  }
  return {
    config: {
      mode: l.mode, seed: seed >>> 0, pace: l.pace, map: l.map === 'random' ? any(pools.maps) : l.map, mutators: [...l.mutators].sort(),
      startAge: l.startAge, maxAge: l.mutators.includes('ageLock') ? l.maxAge : 5, players, missionId: l.missionId,
    },
    owners,
  };
}
