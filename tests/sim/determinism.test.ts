import { describe, expect, it } from 'vitest';
import {
  RACE_IDS, SHOP_ROLES, TECHS, TURRET_TYPES, createMatch, deserialize, hashState, serialize, step,
  type CommandEnvelope, type MutatorId, type PlayerCommand, type SimState,
} from '../../src/sim/index';
import { config } from './core-harness';

const MUTATORS: MutatorId[] = ['meleeOnly', 'goldRush', 'giants', 'critFest', 'glassCannons', 'volatile', 'storm', 'turbo'];

/** Partie n : tailles, races, âges, rythmes et défis variés, un humain au milieu des IA. */
function setup(n: number): ReturnType<typeof config> {
  const c = config({
    size: 1 + (n % 3), seed: 1000 + n * 7717, ai: true, races: [0, 1, 2].map((k) => RACE_IDS[(n + k * 3) % 4]!), startAge: (n % 6) as 0, pace: (['fast', 'normal', 'epic'] as const)[n % 3]!,
    mutators: n % 2 ? [MUTATORS[n % 8]!, MUTATORS[(n * 3 + 1) % 8]!] : [],
  });
  c.players[0]!.controller = { kind: 'human' };
  return c;
}

/** Le joueur 0 clique un peu partout : un script reproductible, indépendant du hasard de la partie. */
function clicks(seed: number, ticks: number): CommandEnvelope[][] {
  let x = seed;
  const rnd = (n: number): number => {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    return (x >>> 12) % n;
  };
  const one = (): PlayerCommand => {
    switch (rnd(9)) {
      case 0: return { k: 'research', tech: TECHS[rnd(TECHS.length)]!.id };
      case 1: return { k: 'buildTurret', socket: rnd(4), turret: TURRET_TYPES[rnd(4)]! };
      case 2: return { k: 'power', slot: rnd(3) as 0, x: rnd(5000) };
      case 3: return { k: 'upgradeMine' };
      case 4: return { k: 'evolve' };
      case 5: return { k: rnd(2) ? 'upgradeWall' : 'upgradeTrap' };
      case 6: return { k: 'cancel', index: rnd(4) };
      default: return { k: 'train', role: SHOP_ROLES[rnd(SHOP_ROLES.length)]! };
    }
  };
  return Array.from({ length: ticks }, () => (rnd(12) === 0 ? [{ player: 0, cmd: one() }] : []));
}

describe('déterminisme', () => {
  it.each([0, 1, 2, 3, 4, 5])('partie %i : mêmes graine et commandes, même partie ; sauvegarder et recharger n’y change rien', (n) => {
    const TICKS = 1200;
    const cfg = setup(n);
    const log = clicks(77 + n, TICKS);
    const a = createMatch(cfg);
    const b = createMatch(structuredClone(cfg));
    let c = createMatch(cfg);
    let reload = 40;
    let most = 0;
    for (let t = 0; t < TICKS; t++) {
      const events = [step(a, log[t]), step(b, log[t])];
      // Le troisième joueur se déconnecte sans arrêt : il repart d'un instantané à des moments quelconques.
      if (t === reload) {
        c = deserialize(serialize(c));
        reload += 1 + ((t * 7919) % 173);
      }
      events.push(step(c, log[t]));
      expect(new Set(events.map((ev) => ev.length)).size).toBe(1);
      if (t % 25 === 0) expect(events[1]).toEqual(events[0]);
      if (t % 25 === 1) expect(events[2]).toEqual(events[0]);
      if (t % 40 === 0) expect([hashState(b), hashState(c)]).toEqual([hashState(a), hashState(a)]);
      most = Math.max(most, a.units.length);
    }
    expect(serialize(b)).toBe(serialize(a));
    expect(serialize(c)).toBe(serialize(a));
    expect(most).toBeGreaterThan(5);
  });

  it('deux graines différentes donnent deux parties différentes', () => {
    const [a, b] = [1, 2].map((seed) => createMatch(config({ ai: true, seed }))) as [SimState, SimState];
    for (let t = 0; t < 400; t++) {
      step(a);
      step(b);
    }
    expect(hashState(a)).not.toBe(hashState(b));
  });

  it('l’empreinte voit le moindre écart', () => {
    const s = createMatch(setup(2));
    for (let t = 0; t < 900; t++) step(s);
    const h = hashState(s);
    const nudge: ((s: SimState) => void)[] = [
      (x) => { x.rng++; }, (x) => { x.tick++; }, (x) => { x.units[0]!.x += 0.001; }, (x) => { x.units[0]!.hp -= 0.01; }, (x) => { x.units.at(-1)!.cd++; },
      (x) => { x.players[1]!.gold += 0.01; }, (x) => { x.players[0]!.powers[2]++; }, (x) => { x.players[2]!.base.sockets[0] = null; x.players[2]!.base.sockets.push(null); },
      (x) => { x.corpses.pop(); x.scheduled.push({ ...x.scheduled[0]! }); }, (x) => { x.outposts[0]!.prog += 0.001; }, (x) => { x.players[3]!.mine++; },
    ];
    nudge.forEach((f, i) => {
      const x = structuredClone(s);
      f(x);
      expect(hashState(x), `écart n° ${i}`).not.toBe(h);
    });
    expect(hashState(deserialize(serialize(s)))).toBe(h);
  });

  it('une partie ne modifie pas la configuration qu’on lui a donnée', () => {
    const cfg = setup(3);
    const before = JSON.stringify(cfg);
    const s = createMatch(cfg);
    for (let t = 0; t < 300; t++) step(s);
    expect(JSON.stringify(cfg)).toBe(before);
  });
});
