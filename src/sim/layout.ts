import { BASE_MARGIN, BASE_SPACING, GATE_OFFSET, MIDFIELD, WALL_OFFSET } from './constants';
import type { MatchConfig, PlayerSetup, PlayerState, Team } from './types';

/** Sens de marche d'une équipe. */
export const dirOf = (team: Team): 1 | -1 => (team === 0 ? 1 : -1);

type Roster = Pick<MatchConfig, 'players'>;
const count = (c: Roster, team: Team): number => c.players.filter((p) => p.team === team).length;

export function worldWidth(c: Roster): number {
  const l = Math.max(1, count(c, 0));
  const r = Math.max(1, count(c, 1));
  return 2 * (BASE_MARGIN + GATE_OFFSET) + MIDFIELD + (l - 1 + r - 1) * BASE_SPACING;
}

/** Centre du bâtiment d'un joueur. slot 0 = base de devant. */
export function baseCenter(c: Roster, p: Pick<PlayerSetup, 'team' | 'slot'>): number {
  const n = Math.max(1, count(c, p.team));
  const fromEdge = BASE_MARGIN + (n - 1 - p.slot) * BASE_SPACING;
  return p.team === 0 ? fromEdge : worldWidth(c) - fromEdge;
}

export function gateOf(c: Roster, p: Pick<PlayerSetup, 'team' | 'slot'>): number {
  return baseCenter(c, p) + dirOf(p.team) * GATE_OFFSET;
}

/** Abscisse que les ennemis de `p` ne peuvent pas dépasser tant que mur ou base tiennent. */
export const barrierX = (p: Pick<PlayerState, 'team' | 'base'>): number =>
  p.base.gate + (p.base.wall.hp > 0 ? dirOf(p.team) * WALL_OFFSET : 0);
