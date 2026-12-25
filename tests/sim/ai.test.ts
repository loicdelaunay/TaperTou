import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  AGES, RACE_IDS, createMatch, deserialize, getUnit, serialize, shopUnit, spawnUnit, step, TICK_RATE,
  type AgeId, type Difficulty, type MatchConfig, type Personality, type RaceId, type SimEvent, type SimState,
} from '../../src/sim/index';
import { TALENTS } from '../../src/sim/ai/profiles';
import { recruit, trade } from '../../src/sim/ai/value';
import { clash, type Mix } from '../../tools/balance/arena';
import { type GameReport, playMatch, type Seat } from '../../tools/balance/match';
import { config, mean, pick, run } from './core-harness';

const PERSONAS: Personality[] = ['balanced', 'rusher', 'turtle', 'economist'];
const MINUTE = 60 * TICK_RATE;

/** Partie d'IA où chaque place a son niveau et sa personnalité. */
function table(o: Parameters<typeof config>[0], brains: [Difficulty, Personality][]): MatchConfig {
  const c = config({ ...o, ai: true });
  c.players.forEach((p, i) => {
    const [difficulty, personality] = brains[i % brains.length]!;
    p.controller = { kind: 'ai', difficulty, personality };
  });
  return c;
}

describe('difficultés', () => {
  /** Même race et même caractère des deux côtés, places échangées une fois sur deux : seul le niveau compte. */
  function series(strong: Difficulty, weak: Difficulty, games: number, seed: number): { won: number; games: GameReport[] } {
    const list = Array.from({ length: games }, (_, i) => {
      const seat = { race: RACE_IDS[i % 4]!, personality: PERSONAS[(i + (i >> 2)) % 4]! };
      const pair: [Seat[], Seat[]] = [[{ ...seat, difficulty: strong }], [{ ...seat, difficulty: weak }]];
      if (i % 2) pair.reverse();
      return { report: playMatch({ seed: seed + i, pace: 'fast', mutators: [], startAge: 0, teams: pair }), side: i % 2 };
    });
    return { won: list.filter((g) => g.report.winner === g.side).length, games: list.map((g) => g.report) };
  }

  let results: Record<'hard' | 'normal' | 'brutal', ReturnType<typeof series>>;
  beforeAll(() => {
    results = { hard: series('hard', 'easy', 6, 100), normal: series('normal', 'easy', 6, 200), brutal: series('brutal', 'normal', 6, 300) };
  }, 120_000);

  it('Difficile bat Facile', () => expect(results.hard.won).toBeGreaterThanOrEqual(5));
  it('Normal bat Facile', () => expect(results.normal.won).toBeGreaterThanOrEqual(4));
  it('Brutal bat Normal', () => expect(results.brutal.won).toBeGreaterThanOrEqual(4));
  it('ne demande jamais l’impossible : aucune commande refusée', () => {
    expect(Object.values(results).flatMap((r) => r.games).reduce((n, g) => n + g.denies, 0)).toBe(0);
  });
});

describe('vie d’une partie', () => {
  it.each(['easy', 'normal', 'hard', 'brutal'] as const)('%s : chaque caractère évolue, cherche, bâtit et lance ses pouvoirs', (level) => {
    let seen = 0;
    let cast = 0;
    let mines = 0;
    for (const [i, duo] of ([['balanced', 'rusher'], ['turtle', 'economist']] as const).entries()) {
      const s = createMatch(table({ races: [RACE_IDS[i * 2]!, RACE_IDS[i * 2 + 1]!], seed: 60 + i }, duo.map((q) => [level, q])));
      const ev = run(s, (level === 'easy' ? 12 : 7) * MINUTE);
      expect(pick(ev, 'deny')).toEqual([]);
      for (const p of s.players) {
        if (!p.alive) continue;
        seen++;
        const who = `${level} ${duo[p.id]!}`;
        const did = pick(ev, 'build').filter((e) => e.player === p.id).map((e) => e.what);
        expect(p.stats.ageAt[1], who).toBeGreaterThan(0);
        expect(p.stats.techs, who).toBeGreaterThan(0);
        // En facile, l'une ou l'autre peut oublier ses pouvoirs ou sa mine (une fois sur six) toute la partie, mais pas toutes.
        cast += p.stats.powers;
        if (level !== 'easy') expect(p.stats.powers, who).toBeGreaterThan(0);
        expect(p.stats.trained, who).toBeGreaterThan(4);
        expect(did, who).toContain('turret');
        if (did.includes('mine')) mines++;
        if (level !== 'easy') expect(did, who).toContain('mine');
      }
    }
    expect(seen).toBeGreaterThanOrEqual(3);
    expect(cast).toBeGreaterThan(0);
    expect(mines).toBeGreaterThan(0);
  });
});

describe('déterminisme de l’IA', () => {
  it('six IA différentes : la partie rechargée à tout moment reste la même', () => {
    const cfg = table({ size: 3, races: ['humans', 'machines', 'undead', 'reptiles'], seed: 4242 }, [
      ['brutal', 'rusher'], ['easy', 'turtle'], ['hard', 'economist'], ['normal', 'balanced'], ['hard', 'rusher'], ['brutal', 'turtle'],
    ]);
    const a = createMatch(cfg);
    let b = createMatch(cfg);
    for (let t = 0; t < 4 * MINUTE; t++) {
      step(a);
      if (t % 397 === 11) b = deserialize(serialize(b));
      step(b);
    }
    expect(serialize(b)).toBe(serialize(a));
  });
});

describe('gestion de l’or', () => {
  it('plus l’IA est forte, moins son or dort', () => {
    /** Or en caisse, en fantassins de l'âge, en moyenne sur neuf minutes. */
    const idle = (level: Difficulty): number => mean([8, 9].map((seed) => {
      const s = createMatch(table({ races: ['humans', 'machines'], seed }, [[level, 'balanced'], [level, 'economist']]));
      const wealth: number[] = [];
      run(s, 9 * MINUTE, () => {
        for (const p of s.players) if (p.alive && s.winner === null) wealth.push(p.gold / (50 * AGES[p.age]!.costMul));
      });
      return mean(wealth);
    }));
    const brutal = idle('brutal');
    expect(brutal).toBeLessThan(28);
    expect(idle('easy')).toBeGreaterThan(brutal * 1.15);
  });

  it('bloquée à un âge, elle n’économise pas pour le suivant', () => {
    const s = createMatch(table({ startAge: 2, maxAge: 2, seed: 5 }, [['hard', 'balanced']]));
    const ev = run(s, 3 * MINUTE);
    expect(pick(ev, 'deny')).toEqual([]);
    for (const p of s.players) {
      expect(p.age).toBe(2);
      expect(p.ai!.save).toBe(0);
      expect(p.stats.trained).toBeGreaterThan(5);
    }
  });

  it('donne de l’or à l’allié dont la base prend l’eau', () => {
    const s = createMatch(table({ size: 2, seed: 3 }, [['hard', 'economist']]));
    s.players[0]!.controller = { kind: 'human' };
    s.players[0]!.gold = 0;
    s.players[1]!.gold = 2500;
    besiege(s, 8);
    const gifts = pick(run(s, 8 * TICK_RATE), 'gold').filter((e) => e.why === 'gift' && e.player === 0);
    expect(gifts.length).toBeGreaterThan(0);
  });
});

/** Pose n ennemis de l'équipe 1 devant la première base de l'équipe 0. */
function besiege(s: SimState, n: number): void {
  const { gate } = s.players[0]!.base;
  const id = shopUnit(s.players[s.players.length / 2]!, 'melee').id;
  for (let i = 0; i < n; i++) spawnUnit(s, s.players[s.players.length / 2]!, id, { x: gate + 260 + i * 12, act: 'walk' });
}

describe('réactions', () => {
  it('assiégée, elle se défend', () => {
    const s = createMatch(table({ seed: 6 }, [['hard', 'balanced']]));
    s.players[1]!.controller = { kind: 'human' };
    s.players[0]!.gold = 700;
    besiege(s, 6);
    run(s, 65 * TICK_RATE);
    expect(s.players[0]!.stats.trained).toBeGreaterThan(1);
    expect(s.units.filter((u) => u.team === 1).length).toBe(0);
    expect(s.players[0]!.base.hp).toBeGreaterThan(s.players[0]!.base.maxHp * 0.7);
  });

  it('frappe les groupes, un peu en avant d’eux, et ignore deux promeneurs', () => {
    const scene = (n: number): SimEvent[] => {
      const s = createMatch(table({ races: ['humans', 'reptiles'], seed: 9 }, [['brutal', 'balanced']]));
      s.players[1]!.controller = { kind: 'human' };
      s.players[0]!.gold = 0;
      const id = getUnit('reptiles_0_melee').id;
      for (let i = 0; i < n; i++) spawnUnit(s, s.players[1]!, id, { x: 2500 + i * 18, act: 'walk' });
      return run(s, 9 * TICK_RATE);
    };
    expect(pick(scene(2), 'power')).toEqual([]);
    const [shot] = pick(scene(9), 'power');
    expect(shot).toBeDefined();
    // Le groupe part de x = 2572 en moyenne et marche vers la gauche.
    expect(shot!.x).toBeLessThan(2572);
    expect(shot!.x).toBeGreaterThan(1700);
  });

  it('reprend au vol la place d’un joueur parti', () => {
    const s = createMatch(config({ startAge: 3, seed: 12 }));
    run(s, 20 * TICK_RATE);
    step(s, [{ player: -1, cmd: { k: 'setController', target: 0, controller: { kind: 'ai', difficulty: 'normal', personality: 'balanced' } } }]);
    const ev = run(s, 60 * TICK_RATE);
    expect(pick(ev, 'deny')).toEqual([]);
    expect(s.players[0]!.stats.trained).toBeGreaterThan(1);
    expect(s.players[0]!.stats.techs).toBeGreaterThan(0);
  });
});

describe('autres règles du jeu', () => {
  it('survie : sans base ennemie à abattre, elle repousse les premières vagues', () => {
    const cfg: MatchConfig = { ...table({ races: ['humans'], seed: 21 }, [['normal', 'balanced']]), mode: 'survival' };
    cfg.players = cfg.players.slice(0, 1);
    const s = createMatch(cfg);
    const ev = run(s, 7 * MINUTE);
    expect(s.survival!.cleared).toBeGreaterThanOrEqual(4);
    expect(pick(ev, 'deny')).toEqual([]);
  });

  it('défis : ni tourelle interdite, ni évolution impossible, ni commande refusée', () => {
    for (const mutators of [['noTurrets', 'meleeOnly'], ['goldRush', 'giants'], ['glassCannons', 'turbo']] as const) {
      const s = createMatch(table({ mutators: [...mutators], seed: 31, races: ['reptiles', 'undead'] }, [['hard', 'balanced'], ['normal', 'rusher']]));
      const ev = run(s, 4 * MINUTE);
      expect(pick(ev, 'deny')).toEqual([]);
      for (const p of s.players) expect(p.stats.trained, mutators.join()).toBeGreaterThan(2);
      if (mutators[0] === 'noTurrets') expect(pick(ev, 'build').some((e) => e.what === 'turret' || e.what === 'wall' || e.what === 'trap')).toBe(false);
    }
  });
});

describe('jugement', () => {
  /** Combat réel à budget égal ; renvoie l'avantage final de la première troupe, de -1 à 1. */
  function brawl(races: [RaceId, RaceId], age: AgeId, roles: ['melee' | 'ranged' | 'heavy' | 'fast', 'melee' | 'ranged' | 'heavy' | 'fast'], seed: number): number {
    const s = createMatch(config({ races, startAge: age, seed }));
    s.outposts = [];
    const budget = 600 * AGES[age]!.costMul;
    roles.forEach((role, t) => {
      const p = s.players[t]!;
      const d = shopUnit(p, role);
      for (let i = 0; i < Math.round(budget / d.cost); i++) spawnUnit(s, p, d.id, { x: s.width / 2 + (t ? 1 : -1) * (240 + (i % 4) * 50), act: 'walk' });
    });
    const left = (t: number): number => s.units.filter((u) => u.team === t && getUnit(u.def).cost > 0).reduce((n, u) => n + (getUnit(u.def).cost * u.hp) / u.maxHp, 0);
    const start = [left(0), left(1)];
    for (let i = 0; i < 70 * TICK_RATE && left(0) > 0 && left(1) > 0; i++) step(s);
    return left(0) / start[0]! - left(1) / start[1]!;
  }

  it('sait qui gagne : ses pronostics sont justes dans au moins trois vrais duels sur quatre', () => {
    let right = 0;
    let all = 0;
    for (const races of [['humans', 'machines'], ['reptiles', 'undead']] as [RaceId, RaceId][]) {
      for (const age of [0, 3] as AgeId[]) {
        const s = createMatch(config({ races, startAge: age }));
        for (const a of ['melee', 'ranged', 'heavy', 'fast'] as const) {
          for (const b of ['melee', 'ranged', 'heavy', 'fast'] as const) {
            const real = brawl(races, age, [a, b], 50 + all);
            const guess = trade(recruit(s.players[0]!, a, false), recruit(s.players[1]!, b, false), 0.8);
            // Les duels serrés ne prouvent rien, dans un sens comme dans l'autre.
            if (Math.abs(real) < 0.25 || Math.abs(guess - 1) < 0.1) continue;
            all++;
            if (real > 0 === guess > 1) right++;
          }
        }
      }
    }
    expect(all).toBeGreaterThan(25);
    expect(right / all).toBeGreaterThanOrEqual(0.75);
  });

  const { brutal } = TALENTS;
  afterEach(() => void (TALENTS.brutal = brutal));
  it('ses réponses à une armée d’un seul type valent au moins une armée bien mélangée', () => {
    // On juge le jugement : sans les distractions que chaque niveau y ajoute exprès.
    TALENTS.brutal = { ...brutal, counter: 6, cheap: 0, noise: 0.03, slip: 0, drawer: 0 };
    const roles = ['melee', 'ranged', 'heavy', 'fast', 'special'] as const;
    const even = Object.fromEntries(roles.map((r) => [r, 1 / roles.length]));
    const gains: number[] = [];
    for (const [mine, theirs] of [['humans', 'machines'], ['reptiles', 'undead'], ['undead', 'humans'], ['machines', 'reptiles']] as const) {
      for (const role of roles) {
        const s = createMatch(table({ races: [mine, theirs], startAge: 2, seed: 17 }, [['brutal', 'balanced']]));
        const [p, q] = [s.players[0]!, s.players[1]!];
        q.controller = { kind: 'human' };
        p.gold = 3500;
        const foe = shopUnit(q, role).id;
        const mix: Mix = {};
        let gold = 0;
        for (let i = 0; i < 40 * TICK_RATE; i++) {
          // L'armée d'en face reste toujours la même, loin de tout combat.
          if (s.units.filter((u) => u.team === 1).length < 7) spawnUnit(s, q, foe, { x: s.width - 900, act: 'walk' });
          const before = p.queue.length;
          step(s);
          for (const o of p.queue.slice(before)) {
            if (o.role === 'giant' || o.role === 'champion') continue;
            mix[o.role] = (mix[o.role] ?? 0) + o.paid;
            gold += o.paid;
          }
        }
        expect(gold, role).toBeGreaterThan(1000);
        for (const r of roles) if (mix[r]) mix[r]! /= gold;
        // Le verdict vient de vrais combats, pas du modèle de l'IA.
        const fight = (m: Mix): number =>
          mean([1, 2, 3, 4, 5, 6].map((i) => clash(2, { race: mine, budget: 18, mix: m }, { race: theirs, budget: 18, mix: { [role]: 1 } }, i).margin));
        gains.push(fight(mix) - fight(even));
      }
    }
    expect(mean(gains)).toBeGreaterThan(-0.1);
  });
});
