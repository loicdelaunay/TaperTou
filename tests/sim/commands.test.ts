import { describe, expect, it } from 'vitest';
import { SHOP_ROLES, TECHS, check, hashState, serialize, step, type CommandEnvelope, type PlayerCommand, type SimState } from '../../src/sim/index';
import { execute } from '../../src/sim/commands';
import { arena, ctx, order, pick, run } from './core-harness';

/*
 * Les commandes arrivent du réseau : un client bricolé peut envoyer n'importe quoi. Rien ne doit lever
 * d'exception, ni laisser de trace dans l'état.
 */

/** Une partie où tout est possible : âge maximal, coffres pleins, file et tourelles garnies. */
function wealthy(): SimState {
  const s = arena({ size: 2, startAge: 5 });
  for (const p of s.players) {
    p.gold = 1e7;
    p.xp = 1e7;
  }
  order(s, 0, { k: 'train', role: 'melee' }, { k: 'train', role: 'heavy' }, { k: 'buildTurret', socket: 0, turret: 'gunner' }, { k: 'research', tech: 'war_1' });
  return s;
}

const JUNK: unknown[] = [
  undefined, null, NaN, Infinity, -Infinity, -1, -0.5, 0.5, 1.5, 3, 99, 1e308, 2 ** 53, '', '0', '1', 'length', 'constructor', '__proto__', 'toString',
  'hasOwnProperty', 'melee ', true, false, [], [0], ['melee'], {}, { valueOf: 0 }, { length: 1 },
];
const FIELDS: Record<PlayerCommand['k'], string[]> = {
  train: ['role'], cancel: ['index'], evolve: [], research: ['tech'], cancelResearch: [], upgradeRole: ['role'], buildTurret: ['socket', 'turret'],
  upgradeTurret: ['socket'], sellTurret: ['socket'], upgradeWall: [], upgradeTrap: [], upgradeMine: [], power: ['slot', 'x'], giveGold: ['to', 'amount'],
  ping: ['x', 'kind'], emote: ['id'], surrender: [],
};
const GOOD: Record<string, unknown> = { role: 'melee', index: 0, tech: 'defense_1', socket: 1, turret: 'mortar', slot: 0, x: 500, to: 1, amount: 10, kind: 'look', id: 1 };

/** Parcourt l'état : que des nombres finis, aucune clé étrangère, aucun trou dans les tableaux. */
function sane(v: unknown, path = 's'): void {
  if (typeof v === 'number') expect(Number.isFinite(v), path).toBe(true);
  else if (Array.isArray(v)) {
    expect(Object.keys(v), path).toHaveLength(v.length);
    v.forEach((x, i) => sane(x, `${path}[${i}]`));
  } else if (v !== null && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      expect(x, `${path}.${k}`).not.toBeUndefined();
      sane(x, `${path}.${k}`);
    }
  } else expect(['string', 'boolean', 'object'], path).toContain(typeof v);
}

describe('commandes hostiles', () => {
  it('un champ manquant ou absurde est refusé, sans exception ni trace dans l’état', () => {
    const s = wealthy();
    const p = s.players[0]!;
    const before = serialize(s);
    let tried = 0;
    for (const [k, fields] of Object.entries(FIELDS)) {
      for (const field of fields) {
        for (const junk of JUNK) {
          // Quelques valeurs de la liste sont légitimes pour certains champs.
          if (typeof junk === 'number' && ((field === 'x' && Number.isFinite(junk)) || (field === 'amount' && junk >= 1 && junk < Infinity) || (field === 'id' && (junk === 3 || junk === 99)))) continue;
          const cmd = { k, ...Object.fromEntries(fields.map((f) => [f, GOOD[f]])), [field]: junk } as unknown as PlayerCommand;
          const label = `${k}.${field} = ${String(JSON.stringify(junk) ?? junk)}`;
          expect(check(s, p, cmd), label).toBe('invalid');
          const c = ctx(s);
          expect(execute(c, p, cmd), label).toBe(false);
          expect(c.ev, label).toEqual([{ k: 'deny', player: 0, reason: 'invalid' }]);
          tried++;
        }
        const partial = { k, ...Object.fromEntries(fields.filter((f) => f !== field).map((f) => [f, GOOD[f]])) } as unknown as PlayerCommand;
        expect(check(s, p, partial), `${k} sans ${field}`).toBe('invalid');
      }
    }
    expect(tried).toBeGreaterThan(350);
    expect(serialize(s)).toBe(before);
  });

  it('une commande inconnue ou qui n’en est pas une est refusée', () => {
    const s = wealthy();
    const p = s.players[0]!;
    const before = serialize(s);
    for (const cmd of [...JUNK, { k: 'cheat' }, { k: '__proto__' }, { k: 'constructor' }, { k: 'setController', target: 1, controller: { kind: 'human' } }, { k: ['train'], role: 'melee' }]) {
      expect(check(s, p, cmd as PlayerCommand)).toBe('invalid');
    }
    expect(serialize(s)).toBe(before);
  });

  it('une enveloppe trafiquée est ignorée : joueur inexistant, commande absente, faux hôte', () => {
    const s = wealthy();
    const twin = structuredClone(s);
    const good: PlayerCommand = { k: 'train', role: 'melee' };
    const bad = [
      ...JUNK, ...JUNK.filter((j) => j !== 3).map((player) => ({ player, cmd: good })), { player: 99, cmd: good }, { cmd: good },
      { player: 0, cmd: { k: 'setController', target: 1, controller: { kind: 'human' } } }, // seul l'hôte (-1) le peut
      { player: -1, cmd: good },
    ];
    // Seuls les refus motivés (deny) sont permis : mêmes ticks, même état qu'une partie sans ces envois.
    const ev = step(s, bad as CommandEnvelope[]);
    step(twin);
    expect(ev.every((e) => e.k === 'deny' || e.k === 'spawn')).toBe(true);
    expect(serialize(s)).toBe(serialize(twin));
  });

  it('l’hôte change le contrôleur d’un joueur, à condition que ce soit un vrai contrôleur', () => {
    const s = wealthy();
    const set = (target: unknown, controller: unknown): number => pick(step(s, [{ player: -1, cmd: { k: 'setController', target, controller } } as unknown as CommandEnvelope]), 'controller').length;
    const ai = { kind: 'ai', difficulty: 'hard', personality: 'rusher' };
    for (const junk of JUNK) expect(set(1, junk)).toBe(0);
    for (const target of JUNK.filter((j) => j !== 3)) expect(set(target, ai)).toBe(0);
    for (const c of [{ kind: 'ai' }, { ...ai, difficulty: 'constructor' }, { ...ai, personality: 'god' }, { kind: 'root' }]) expect(set(1, c)).toBe(0);
    expect(set(1, { ...ai, extra: { deep: NaN } })).toBe(1);
    expect(s.players[1]!.controller).toEqual(ai);
    expect(set(1, { kind: 'human' })).toBe(1);
    expect(s.players[1]!).toMatchObject({ controller: { kind: 'human' }, ai: null });
  });

  it('un éliminé ou un joueur d’une partie finie ne peut plus agir', () => {
    const s = wealthy();
    order(s, 0, { k: 'surrender' });
    const p = s.players[0]!;
    const all: PlayerCommand[] = [
      ...SHOP_ROLES.map((role) => ({ k: 'train', role }) as const), { k: 'evolve' }, { k: 'research', tech: 'war_1' }, { k: 'cancelResearch' }, { k: 'upgradeRole', role: 'fast' },
      { k: 'buildTurret', socket: 1, turret: 'control' }, { k: 'sellTurret', socket: 0 }, { k: 'upgradeWall' }, { k: 'upgradeTrap' }, { k: 'upgradeMine' },
      { k: 'power', slot: 0, x: 900 }, { k: 'giveGold', to: 1, amount: 100 }, { k: 'surrender' },
    ];
    const before = JSON.stringify(p);
    for (const cmd of all) expect(check(s, p, cmd), cmd.k).toBe('dead');
    order(s, 0, ...all, { k: 'cancel', index: 0 });
    expect(JSON.stringify(p)).toBe(before);
    order(s, 2, { k: 'surrender' });
    order(s, 3, { k: 'surrender' });
    expect(s.winner).toBe(0);
    for (const cmd of all) expect(check(s, s.players[1]!, cmd), cmd.k).toBe('dead');
  });

  it('un ping reste sur le terrain, même au bout du monde', () => {
    const s = wealthy();
    const ev = order(s, 0, { k: 'ping', x: 1e300, kind: 'attack' }, { k: 'ping', x: -7, kind: 'gold' });
    expect(pick(ev, 'ping').map((e) => e.x)).toEqual([s.width, 0]);
  });

  it('dix mille commandes tirées au sort, bonnes ou mauvaises, laissent un état sain et rejouable', () => {
    const play = (): SimState => {
      const s = wealthy();
      let seed = 12345;
      const rnd = (n: number): number => {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        return (seed >>> 12) % n; // les bits de poids faible de ce générateur tournent en rond
      };
      const pickOf = <T>(list: readonly T[]): T => list[rnd(list.length)]!;
      const value = (f: string): unknown => {
        if (rnd(3) === 0) return pickOf(JUNK);
        if (f === 'role') return pickOf(SHOP_ROLES);
        if (f === 'tech') return pickOf(TECHS).id;
        if (f === 'turret') return pickOf(['gunner', 'mortar', 'breaker', 'control']);
        if (f === 'kind') return pickOf(['attack', 'defend', 'gold', 'look']);
        return f === 'x' ? rnd(6000) : f === 'amount' ? rnd(5000) : rnd(5);
      };
      const kinds = Object.keys(FIELDS).filter((k) => k !== 'surrender') as PlayerCommand['k'][];
      for (let t = 0; t < 500; t++) {
        step(s, Array.from({ length: 20 }, () => {
          const k = pickOf(kinds);
          return { player: rnd(5), cmd: { k, ...Object.fromEntries(FIELDS[k].map((f) => [f, value(f)])) } } as unknown as CommandEnvelope;
        }));
      }
      run(s, 200);
      return s;
    };
    const s = play();
    sane(s);
    for (const p of s.players) {
      expect(p.gold).toBeGreaterThanOrEqual(0);
      expect(p.base.sockets.length).toBeLessThanOrEqual(4);
      expect(Object.keys(p.roleLevel)).toHaveLength(5);
      expect(new Set(p.techs).size).toBe(p.techs.length);
    }
    // La partie a bien vécu : on n'a pas testé que des refus.
    expect(s.players.every((p) => p.stats.trained > 0 && p.stats.powers > 0 && p.mine === 12)).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(hashState(play())).toBe(hashState(s));
  });
});
