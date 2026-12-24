import { describe, expect, it } from 'vitest';
import { createMatch, deserialize, hashState, serialize, step, type MatchConfig, type RaceId, type Team } from '../../src/sim/index';

export function aiConfig(seed: number, races: RaceId[], perTeam = 1): MatchConfig {
  return {
    mode: 'skirmish', seed, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
    players: races.map((race, i) => ({
      name: `IA ${i}`, title: '', team: (i < perTeam ? 0 : 1) as Team, slot: i % perTeam, race, color: i,
      controller: { kind: 'ai', difficulty: 'normal', personality: 'balanced' },
    })),
  };
}

describe('déterminisme', () => {
  it('deux parties de même graine donnent le même état', () => {
    const a = createMatch(aiConfig(7, ['humans', 'undead']));
    const b = createMatch(aiConfig(7, ['humans', 'undead']));
    for (let i = 0; i < 4000; i++) {
      step(a);
      step(b);
      if (i % 200 === 0) expect(hashState(a)).toBe(hashState(b));
    }
    expect(serialize(a)).toBe(serialize(b));
  });

  it('une partie sauvegardée puis rechargée continue à l’identique', () => {
    const cfg = aiConfig(99, ['machines', 'reptiles', 'undead', 'humans'], 2);
    const a = createMatch(cfg);
    for (let i = 0; i < 1500; i++) step(a);
    const b = deserialize(serialize(a));
    for (let i = 0; i < 1500; i++) {
      step(a);
      step(b);
    }
    expect(hashState(a)).toBe(hashState(b));
    expect(serialize(a)).toBe(serialize(b));
  });

  it('aucun NaN ni Infinity dans l’état', () => {
    const s = createMatch(aiConfig(3, ['reptiles', 'machines']));
    for (let i = 0; i < 3000; i++) step(s);
    // JSON transforme NaN et Infinity en null
    const walk = (v: unknown, path: string): void => {
      if (typeof v === 'number') expect(Number.isFinite(v), path).toBe(true);
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk(s, 's');
  });
});
