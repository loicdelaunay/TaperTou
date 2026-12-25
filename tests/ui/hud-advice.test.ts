import { describe, expect, it } from 'vitest';
import { hintFor, nextAdvice, recommendedPath, type HintId } from '../../src/ui/hud/advice';
import { RACE_IDS, TICK_RATE, check, createMatch, duel, getMission, techStatus, type AgeId } from './hud-harness';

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
    const s = createMatch(duel({ startAge: 2 }));
    const p = s.players[0]!;
    const path = recommendedPath(p.race);
    const pick = path.find((t) => t.branch === 'war' && t.tier === 2)!;
    p.techs.push('war_1', pick.id === 'war_2A' ? 'war_2B' : 'war_2A');
    const next = nextAdvice(s, p, 24).map((t) => t.id);
    expect(next).not.toContain(pick.id);
    expect(next).toContain('war_3');
    expect(nextAdvice(s, p, 3)).toHaveLength(3);
  });
});

it('ne conseille pas d\'améliorer des tourelles interdites par un défi', () => {
  const s = createMatch(duel({ mutators: ['noTurrets'] }));
  const path = nextAdvice(s, s.players[0]!, 24);
  expect(path.filter((t) => t.branch === 'defense').map((t) => t.tier)).toEqual([1]);
  expect(path).toHaveLength(19);
});

it('conseille les primes plutôt que la rente dans une mission sans revenus', () => {
  const s = createMatch({ ...duel({}, ['machines', 'reptiles']), mode: 'campaign', missionId: 'machines_1', players: duel({}, ['machines', 'reptiles']).players.slice(0, 1) });
  const path = nextAdvice(s, s.players[0]!, 24).map((t) => t.id);
  expect(path).toContain('economy_2A');
  expect(path).not.toContain('economy_2B');
  expect(path).toHaveLength(24);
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

  it('suivent pas à pas l\'initiation : rien d\'autre que le geste demandé', () => {
    const s = createMatch({ ...duel(), mode: 'campaign', missionId: 'humans_1', players: duel().players.slice(0, 1) });
    const p = s.players[0]!;
    const steps = getMission('humans_1').objectives.filter((o) => o.main).map((o) => o.id);
    const at = (id: string): void => {
      s.campaign!.objectives = steps.slice(0, steps.indexOf(id) + 1).map((q) => ({ id: q, status: q === id ? 'active' : 'done', progress: 0, target: 1 }));
    };
    p.gold = 5000;
    p.xp = 0;
    s.tick = 2 * TICK_RATE;
    at('troops');
    expect(hintFor(s, p, none)).toBe('train');
    p.stats.trained = 3;
    at('mine');
    expect(hintFor(s, p, none)).toBe('mine');
    // Même vingt secondes plus tard, la bulle ne part pas montrer la carte pendant qu'on demande une tourelle.
    s.tick = 30 * TICK_RATE;
    at('turret');
    expect(hintFor(s, p, none)).toBe('turret');
    at('tech');
    expect(hintFor(s, p, none)).toBe('tech');
    at('age');
    expect(hintFor(s, p, none)).toBeNull();
    p.xp = 1e6;
    expect(hintFor(s, p, none)).toBe('evolve');
    // L'assaut n'est plus une leçon : les autres conseils reviennent.
    at('camp');
    p.xp = 0;
    expect(hintFor(s, p, new Set<HintId>(['mine', 'evolve']))).toBe('camera');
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
