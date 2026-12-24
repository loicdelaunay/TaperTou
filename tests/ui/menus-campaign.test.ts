import { afterEach, describe, expect, it } from 'vitest';
import { patchProfile } from '../../src/app/store';
import { ROUTE, ROUTE_IDS, missionOptions, nextMission } from '../../src/ui/menus/missions';

const won = (...ids: string[]): void => patchProfile({ missions: Object.fromEntries(ids.map((id) => [id, 1])) });
afterEach(() => won());

describe('roulotte de la tournée', () => {
  it('attend à la première étape qui reste à jouer', () => {
    expect(nextMission().order).toBe(1);
    won(...ROUTE_IDS.slice(0, 4));
    expect(nextMission().order).toBe(5);
    // Une mission réussie chez un ami, plus loin sur la route, ne fait pas sauter d'étape.
    won(ROUTE_IDS[0]!, ROUTE_IDS[7]!);
    expect(nextMission().order).toBe(2);
  });

  it('reste au bout de la route une fois la tournée finie, au lieu de repartir de zéro', () => {
    won(...ROUTE_IDS);
    expect(nextMission()).toBe(ROUTE.at(-1));
  });

  it('règle le salon sur le décor et les âges de la mission', () => {
    for (const m of ROUTE) expect(missionOptions(m.id)).toEqual({ mode: 'campaign', teamSize: 3, missionId: m.id, map: m.map, startAge: m.startAge, maxAge: m.maxAge });
  });
});
