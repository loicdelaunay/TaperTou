import { describe, expect, it } from 'vitest';
import { hintFor, nextAdvice, recommendedPath, type HintId } from '../../src/ui/hud/advice';
import { RACE_IDS, TICK_RATE, check, createMatch, duel, techStatus, type AgeId } from './hud-harness';

describe('tracé conseillé', () => {
  it('donne à chaque peuple un parcours complet, faisable dans l\'ordre', () => {
    for (const race of RACE_IDS) {
      const s = createMatch(duel({}, [race, 'humans']));
      const p = s.players[0]!;
      const path = recommendedPath(race);
      expect(path, race).toHaveLength(24);
      let age = 0;
      for (const t of path) {
        expect(t.tier - 1).toBeGreaterThanOrEqual(age);
        age = t.tier - 1;
        p.age = age as AgeId;
        expect(techStatus(p, t), `${race} ${t.id}`).toBe('available');
        p.techs.push(t.id);
      }
    }
  });

  it('s\'adapte quand le joueur a préféré l\'autre voie', () => {
    const p = createMatch(duel({ startAge: 2 })).players[0]!;
    const path = recommendedPath(p.race);
    const pick = path.find((t) => t.branch === 'war' && t.tier === 2)!;
    p.techs.push('war_1', pick.id === 'war_2A' ? 'war_2B' : 'war_2A');
    const next = nextAdvice(p, 24).map((t) => t.id);
    expect(next).not.toContain(pick.id);
    expect(next).toContain('war_3');
    expect(nextAdvice(p, 3)).toHaveLength(3);
  });
});

describe('bulles d\'aide', () => {
  const none = new Set<HintId>();
  it('commencent par l\'achat d\'une troupe, puis suivent ce que le joueur sait faire', () => {
    const s = createMatch(duel());
    const p = s.players[0]!;
    expect(hintFor(s, p, none)).toBeNull();
    s.tick = 5 * TICK_RATE;
    expect(hintFor(s, p, none)).toBe('train');
    p.stats.trained = 1;
    expect(hintFor(s, p, none)).toBeNull();
    s.tick = 15 * TICK_RATE;
    expect(hintFor(s, p, none)).toBe('mine');
    expect(hintFor(s, p, new Set<HintId>(['mine']))).toBeNull();
  });

  it('ne proposent que ce qui est possible tout de suite', () => {
    const s = createMatch(duel());
    const p = s.players[0]!;
    p.stats.trained = 1;
    s.tick = 40 * TICK_RATE;
    p.gold = 0;
    expect(hintFor(s, p, new Set<HintId>(['camera']))).toBeNull();
    p.gold = 1000;
    p.xp = 10_000;
    expect(check(s, p, { k: 'evolve' })).toBeNull();
    expect(hintFor(s, p, none)).toBe('evolve');
  });

  it('se taisent une fois tout compris', () => {
    const s = createMatch(duel());
    s.tick = 300 * TICK_RATE;
    s.players[0]!.gold = 5000;
    expect(hintFor(s, s.players[0]!, new Set<HintId>(['train', 'camera', 'mine', 'power', 'evolve', 'tech', 'turret', 'role', 'tips']))).toBeNull();
  });
});
