import type { Profile } from './contracts';

/** Un joueur qui n'a encore rien joué. */
export const DEFAULT_PROFILE: Profile = {
  name: '', color: 0, title: 'rookie', xp: 0,
  stats: { games: 0, wins: 0, kills: 0, losses: 0, ages: 0, crits: 0, ricochets: 0, bestWave: 0, byRace: {} },
  unlockedTitles: ['rookie'], missions: {}, tutorialDone: false,
};
