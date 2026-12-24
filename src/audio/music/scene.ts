import type { AgeId, SimState } from '../../sim/types';
import type { MusicScene } from '../contracts';

/** Musique d'une partie : celle de l'âge du joueur local ou, pour un spectateur, de l'âge le plus avancé. Un boss impose la sienne. */
export function battleScene(s: SimState, me: number): MusicScene {
  const mine = s.players[me];
  const age = mine?.alive ? mine.age : s.players.reduce<AgeId>((a, p) => (p.alive && p.controller.kind !== 'horde' && p.age > a ? p.age : a), 0);
  return { k: s.units.some((u) => u.boss) ? 'boss' : 'battle', age };
}
