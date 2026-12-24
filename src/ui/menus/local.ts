import { lobby, profile, route } from '../../app/store';
import { createLobby, joinLobby, leaveLobby, lobbyToConfig, reduceLobby, type Identity, type LobbyAction, type LobbyState } from '../../net/lobby';
import { getMission, type GameMode, type RaceId } from '../../sim/index';
import { actions } from './actions';
import { tr } from './text';

/**
 * Salon joué sur ce PC : les mêmes règles pures qu'en réseau, sans réseau. Ce module ne connaît pas l'affichage ;
 * les écrans passent par salon.ts, qui choisit entre lui et la connexion.
 */

/** Seul client du salon local, et son hôte. */
export const ME = 'local';

export const identity = (): Identity => ({ name: profile.value.name || tr('player.anonymous'), title: profile.value.title, color: profile.value.color });

export const isRight = (id: number): boolean => id >= 3;
/** Places visibles : en coopération, seul le camp gauche se remplit. */
export const inPlay = (l: Pick<LobbyState, 'mode' | 'teamSize'>, id: number): boolean => id % 3 < l.teamSize && (l.mode === 'skirmish' || id < 3);
export const seatOf = (l: LobbyState, client: string): number => l.slots.findIndex((s) => s.clientId === client);

/** Dernier salon de chaque mode : on retrouve ses réglages après une partie ou un détour par le menu. */
const kept = new Map<GameMode, LobbyState>();

/** Peuple le plus joué, sinon les Humains : un premier choix lisible vaut mieux que le hasard. */
function usualRace(): RaceId {
  const by = Object.entries(profile.value.stats.byRace).sort((a, b) => b[1].games - a[1].games)[0];
  return (by?.[0] as RaceId | undefined) ?? 'humans';
}

function fresh(mode: GameMode): LobbyState {
  let l = createLobby(ME, identity());
  l.slots[0]!.race = usualRace();
  // Sur ce PC personne ne peut arriver : une place est à une IA, ou à personne.
  l.slots.forEach((s) => s.id > 0 && (s.kind = 'closed'));
  if (mode === 'skirmish') l = reduceLobby(l, ME, { k: 'slotKind', slot: 3, kind: 'ai' });
  return { ...l, mode, teamSize: mode === 'skirmish' ? 1 : 3 };
}

export function openLobby(mode: GameMode, missionId: string | null = null): void {
  const l = structuredClone(kept.get(mode) ?? fresh(mode));
  const me = l.slots.find((s) => s.clientId === ME);
  // Le nom, le titre et la couleur ont pu changer dans le profil entre-temps.
  if (me) {
    const { name, title } = identity();
    Object.assign(me, { name, title });
  }
  l.missionId = mode === 'campaign' ? missionId ?? l.missionId : null;
  if (me && l.missionId) me.race = getMission(l.missionId).race;
  lobby.value = l;
}

/** Une action du joueur, qui est ici l'hôte. */
export function actLocal(a: LobbyAction): void {
  const before = lobby.value;
  if (!before) return;
  let l = reduceLobby(before, ME, a);
  if (a.k === 'options' && a.options.teamSize) l = fill(before, l);
  lobby.value = l;
  kept.set(l.mode, l);
}

/** Changement de taille d'équipe : le joueur garde une place à l'écran et les nouvelles places vont à des IA. */
function fill(before: LobbyState, after: LobbyState): LobbyState {
  let l = after;
  const mine = seatOf(l, ME);
  if (mine >= 0 && !inPlay(l, mine)) l = reduceLobby(l, ME, { k: 'swap', a: mine, b: mine < 3 ? 0 : 3 });
  if (l.mode !== 'skirmish') return l;
  for (const s of l.slots) {
    if (inPlay(l, s.id) && !inPlay(before, s.id) && s.kind !== 'human') l = reduceLobby(l, ME, { k: 'slotKind', slot: s.id, kind: 'ai' });
  }
  return l;
}

/** IA contre IA : le joueur laisse sa place à une IA et regarde. Rappelé, il reprend une place. */
export function watch(on: boolean): void {
  let l = lobby.value;
  if (!l || on === (seatOf(l, ME) < 0)) return;
  if (on) {
    const seat = seatOf(l, ME);
    const race = l.slots[seat]!.race;
    l = reduceLobby(leaveLobby(l, ME), ME, { k: 'slotKind', slot: seat, kind: 'ai' });
    l = reduceLobby(l, ME, { k: 'ai', slot: seat, race });
  } else {
    // On reprend la première place de gauche, quitte à en chasser l'IA.
    const open = structuredClone(l);
    open.slots[0]!.kind = 'open';
    const race = open.slots[0]!.race;
    l = joinLobby(open, ME, identity()) ?? l;
    l = reduceLobby(l, ME, { k: 'race', race });
  }
  lobby.value = l;
  kept.set(l.mode, l);
}

export const newSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0]!;

export function startLocal(l: LobbyState | null = lobby.value): void {
  if (!l) return;
  const { config, owners } = lobbyToConfig(l, newSeed());
  actions.startMatch(config, owners.indexOf(ME));
}

/** Lance une mission en solo, sans passer par le salon. */
export function startMission(id: string): void {
  kept.delete('campaign');
  openLobby('campaign', id);
  startLocal();
}

/** Ouvre le salon d'une mission, pour y inviter des IA alliées. */
export function prepareMission(id: string): void {
  openLobby('campaign', id);
  route.value = { k: 'skirmish' };
}
