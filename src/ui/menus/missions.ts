import { missionOpen } from '../../app/profile';
import { profile } from '../../app/store';
import type { LobbyState } from '../../net/lobby';
import { MISSIONS, getMission, type MissionDef } from '../../sim/index';

/** La tournée, dans l'ordre de l'histoire. */
export const ROUTE: readonly MissionDef[] = [...MISSIONS].sort((a, b) => a.order - b.order);
export const ROUTE_IDS: readonly string[] = ROUTE.map((m) => m.id);

/** Étape où attend la roulotte : la première ouverte et pas encore réussie. Tournée finie, elle reste garée au bout de la route. */
export const nextMission = (): MissionDef =>
  ROUTE.find((m) => missionOpen(profile.value, ROUTE_IDS, m.id) && !(m.id in profile.value.missions)) ?? ROUTE.at(-1)!;

/** Réglages de salon d'une mission. La simulation impose ses vraies valeurs ; celles-ci servent à l'affichage. */
export function missionOptions(id: string): Pick<LobbyState, 'mode' | 'teamSize' | 'missionId' | 'map' | 'startAge' | 'maxAge'> {
  const m = getMission(id);
  return { mode: 'campaign', teamSize: 3, missionId: id, map: m.map, startAge: m.startAge, maxAge: m.maxAge };
}
