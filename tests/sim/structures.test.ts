import { describe, expect, it } from 'vitest';
import {
  AGES, CRUMBLE_TIME, OUTPOST_RADIUS, PACE, TRAP_OFFSET, TURRETS, WALL_OFFSET, WALL_TIME, WEAR_END, WEAR_START, check, socketPos, wallHpAt,
  type AgeId, type PlayerState, type SimEvent, type SimState, type TurretType, type Unit,
} from '../../src/sim/index';
import { addEffect } from '../../src/sim/effects';
import { strikeStruct, wearOf } from '../../src/sim/fight';
import { finish } from '../../src/sim/step';
import { BOW, arena, blow, ctx, def, dummy, learn, mean, mid, order, pick, place, run, until, waitFor } from './core-harness';

const lost = (u: Unit): number => u.maxHp - u.hp;
const rock = (over: Parameters<typeof dummy>[0] = {}): string => dummy({ hp: 1e7, radius: 60, ...over });

function build(s: SimState, player: number, type: TurretType, age: AgeId = 0, socket = 0): PlayerState {
  const p = s.players[player]!;
  p.base.sockets[socket] = { type, age, cd: 0, tid: -1, aim: 0, spent: 100 };
  return p;
}

describe('tourelles', () => {
  it('chaque famille tire à sa cadence, avec les dégâts et l’effet de son âge', () => {
    for (const type of ['gunner', 'mortar', 'breaker', 'control'] as const) {
      for (const age of [0, 3, 5] as const) {
        const s = arena();
        const p = build(s, 0, type, age);
        const d = TURRETS[type][age]!;
        const t = place(s, 1, rock(), p.base.gate + 200);
        const ev = run(s, 600);
        const shots = pick(ev, 'shot');
        expect(shots.length, `${type} ${age}`).toBe(Math.ceil(600 / Math.round(d.weapon.cooldown * 20)));
        expect(shots.every((e) => e.src === -1 && e.player === 0 && e.socket === 0 && e.fx === d.weapon.fx && e.dir === 1)).toBe(true);
        expect(shots[0]).toMatchObject(socketPos(p, 0));
        const mul = mean(pick(ev, 'hit').map((e) => e.dmg)) / d.weapon.dmg;
        expect(mul, `${type} ${age}`).toBeGreaterThan(0.55);
        expect(mul, `${type} ${age}`).toBeLessThan(1.4);
        if (d.effect) expect(pick(ev, 'effect').some((e) => e.unit === t.id && e.effect === d.effect!.k), `${type} ${age}`).toBe(true);
      }
    }
  });

  it.each([0, 1] as const)('le mortier est aveugle au pied du mur, le tireur le couvre (camp %i)', (id) => {
    const dir = id === 0 ? 1 : -1;
    for (const [type, near, far] of [['mortar', 0, 1], ['gunner', 1, 1]] as const) {
      for (const [d, want] of [[30, near], [200, far], [900, 0]] as const) {
        const s = arena();
        const p = build(s, id, type);
        place(s, 1 - id, rock(), p.base.gate + dir * d);
        expect(Math.min(1, pick(run(s, 120), 'shot').length), `${type} à ${d}`).toBe(want);
      }
    }
  });

  it('chacune a sa proie : le perce-blindage vise les gros, le tireur l’infanterie, le contrôle ceux qui courent encore', () => {
    const target = (type: TurretType): string => {
      const s = arena();
      const p = build(s, 0, type);
      const names = new Map([
        [place(s, 1, dummy({ hp: 1e6 }), p.base.gate + 200).id, 'petit'],
        [place(s, 1, dummy({ hp: 1e6, tags: ['organic', 'large'] }), p.base.gate + 150).id, 'gros'],
        [place(s, 1, dummy({ hp: 1e6 }), p.base.gate + 120).id, 'ralenti'],
      ]);
      s.units[2]!.fx.push({ k: 'slow', t: 999, p: 0.4, src: 0, sid: -1 });
      run(s, 1);
      return names.get(p.base.sockets[0]!.tid)!;
    };
    expect(target('breaker')).toBe('gros');
    expect(target('gunner')).toBe('ralenti');
    expect(target('control')).toBe('gros');
  });

  it('ne tire ni sur une unité qui sort de terre, ni après la chute de la base', () => {
    const s = arena({ size: 2 });
    const p = build(s, 0, 'gunner');
    const t = place(s, 2, rock(), p.base.gate + 150);
    t.act = 'rise';
    t.actDur = 40;
    expect(pick(run(s, 30), 'shot')).toHaveLength(0);
    waitFor(s, 'shot', 30);
    order(s, 0, { k: 'surrender' });
    expect(pick(run(s, 60), 'shot')).toHaveLength(0);
  });
});

describe('mur, piège, base', () => {
  it('le mur arrête l’ennemi à sa hauteur, le protège, puis tombe et libère le passage', () => {
    const s = arena();
    const p = s.players[1]!;
    p.gold = 1000;
    order(s, 1, { k: 'upgradeWall' });
    run(s, WALL_TIME * 20);
    expect(p.base.wall).toEqual({ level: 1, hp: wallHpAt(p, 1), maxHp: wallHpAt(p, 1) });
    const u = place(s, 0, def({ hp: 1e6, weapon: { dmg: 100, type: 'explosive' } }), p.base.gate - 200);
    const ev = until(s, () => p.base.wall.hp <= 0, 900);
    const foot = p.base.gate - WALL_OFFSET - 22; // au contact ; elle s'arrête dès que son arme touche
    expect(u.x).toBeLessThanOrEqual(foot);
    expect(u.x).toBeGreaterThan(foot - 26);
    expect(p.base.hp).toBe(p.base.maxHp);
    expect(pick(ev, 'hit').every((e) => e.dstKind === 2 && e.x === p.base.gate - WALL_OFFSET)).toBe(true);
    expect(pick(ev, 'wallDown')).toMatchObject([{ player: 1 }]);
    expect(p.base.wall.level).toBe(0);
    run(s, 60);
    expect(u.x).toBeGreaterThan(foot + 40);
    expect(u.x).toBeLessThanOrEqual(p.base.gate - 22);
    expect(p.base.hp).toBeLessThan(p.base.maxHp);
  });

  it('le mur monte en quelques secondes, et le chantier s’arrête tant que l’ennemi est au pied', () => {
    const s = arena();
    const p = s.players[1]!;
    p.gold = 1e4;
    const foe = place(s, 0, dummy({ hp: 1e6 }), p.base.gate - 120);
    expect(check(s, p, { k: 'upgradeWall' })).toBe('busy');
    foe.x = mid(s);
    run(s, 1);
    order(s, 1, { k: 'upgradeWall' });
    const { wall } = p.base;
    expect(wall.hp / wall.maxHp).toBeLessThan(0.2); // rien d'instantané…
    expect(wall.hp).toBeGreaterThan(0); // … mais les premières pierres arrêtent déjà le passage
    run(s, WALL_TIME * 10);
    expect(wall.hp / wall.maxHp).toBeGreaterThan(0.4);
    expect(wall.hp / wall.maxHp).toBeLessThan(0.7);
    foe.x = p.base.gate - 120;
    run(s, 1);
    const { hp } = wall;
    run(s, 60);
    expect(wall.hp).toBe(hp);
    foe.x = mid(s);
    run(s, WALL_TIME * 20);
    expect(wall).toEqual({ level: 1, hp: wall.maxHp, maxHp: wall.maxHp });
    // Réparer suit la même règle.
    wall.hp *= 0.5;
    order(s, 1, { k: 'upgradeWall' });
    expect(wall.hp / wall.maxHp).toBeLessThan(0.6);
  });

  it('sursaut : à 60 % puis à 30 % de ses PV, la base repousse les assaillants et recharge les pouvoirs, une fois chacun', () => {
    const s = arena();
    const p = s.players[1]!;
    const near = place(s, 0, dummy({ hp: 1e5 }), p.base.gate - 60);
    const far = place(s, 0, dummy({ hp: 1e5 }), p.base.gate - 900);
    const hurt = (share: number): void => {
      p.powers = [400, 400, 400];
      p.base.hp = p.base.maxHp * share + 1;
      strikeStruct(ctx(s), p, 3, blow(null, { dmg: 40 }));
    };
    hurt(0.7);
    expect([p.powers[0], lost(near)]).toEqual([400, 0]);
    const { gold } = p;
    hurt(0.6);
    expect(p.powers).toEqual([0, 0, 0]);
    expect(p.gold).toBeGreaterThan(gold);
    expect(lost(near)).toBeGreaterThan(20);
    expect(near.act).toBe('stun');
    expect(near.vx).toBeLessThan(0); // projeté loin de la porte
    expect(lost(far)).toBe(0);
    hurt(0.6);
    expect(p.powers[0]).toBe(400); // une fois par seuil, même si la base s'est réparée
    hurt(0.3);
    expect(p.powers[0]).toBe(0);
    hurt(0.1);
    expect(p.powers[0]).toBe(400);
  });

  it('le piège attend un groupe ou un gros, frappe tout le monde, étourdit, puis se réarme', () => {
    const s = arena();
    const p = s.players[0]!;
    p.gold = 1000;
    order(s, 0, { k: 'upgradeTrap' });
    const x = p.base.gate + TRAP_OFFSET;
    const small = dummy({ hp: 1e6 });
    const first = place(s, 1, small, x);
    expect(pick(run(s, 40), 'trap')).toHaveLength(0);
    const second = place(s, 1, small, x + 60);
    const ev = run(s, 2);
    expect(pick(ev, 'trap')).toMatchObject([{ player: 0, x }]);
    expect([lost(first), lost(second)].every((d) => d > 20)).toBe(true);
    expect(first.act).toBe('stun');
    expect(first.vx).toBeGreaterThan(0);
    first.x = second.x = x;
    expect(pick(run(s, 225), 'trap')).toHaveLength(0);
    expect(pick(run(s, 40), 'trap')).toHaveLength(1);
    const alone = arena();
    alone.players[0]!.base.trap.level = 1;
    place(alone, 1, dummy({ hp: 1e6, tags: ['organic', 'large'] }), x);
    expect(pick(run(alone, 2), 'trap')).toHaveLength(1);
  });

  it('la base ne se répare qu’au calme, et jamais en mort subite', () => {
    const s = arena();
    const p = learn(s, 0, 'defense_1', 'defense_2A', 'defense_3', 'defense_4A', 'defense_5');
    p.base.hp = 1000;
    p.base.calm = 0;
    run(s, 119);
    expect(p.base.hp).toBe(1000);
    run(s, 40);
    expect(p.base.hp).toBeGreaterThan(1040);
    s.suddenDeath = s.tick;
    const { hp } = p.base;
    run(s, 100);
    expect(p.base.hp).toBeLessThan(hp);
  });
});

describe('avant-poste', () => {
  it('se prend en sept secondes, passe par la neutralité, rapporte et tire sur les intrus', () => {
    const s = arena();
    const o = s.outposts[0]!;
    const a = place(s, 0, dummy({ hp: 1e6 }), o.x - 40);
    let ev = until(s, () => o.owner === 0, 200);
    expect(s.tick / 20).toBeCloseTo(7, 0);
    expect(pick(ev, 'outpost')).toMatchObject([{ index: 0, team: 0, x: o.x }]);
    ev = run(s, 200);
    expect(pick(ev, 'gold')).toHaveLength(2);
    const intruder = place(s, 1, dummy({ hp: 1e6 }), o.x + 60);
    ev = run(s, 100);
    expect(o).toMatchObject({ owner: 0, prog: -1 }); // disputé : rien ne bouge
    expect(pick(ev, 'beam').filter((e) => e.player === -1 && e.src === -1)).toHaveLength(5);
    expect(lost(intruder)).toBeGreaterThan(20);
    expect(lost(a)).toBe(0);
    s.units = s.units.filter((u) => u.id !== a.id);
    ev = until(s, () => o.owner === 1, 400);
    expect(pick(ev, 'outpost').map((e) => e.team)).toEqual([-1, 1]);
  });

  it('plus on est nombreux, plus ça va vite, avec un plafond', () => {
    const ticks = (n: number): number => {
      const s = arena();
      for (let i = 0; i < n; i++) place(s, 1, dummy(), s.outposts[0]!.x - OUTPOST_RADIUS + 30 * i, { y: 10 + 12 * i });
      until(s, () => s.outposts[0]!.owner === 1, 200);
      return s.tick;
    };
    const [one, four, nine, ten] = [1, 4, 7, 10].map(ticks) as [number, number, number, number];
    expect(one / four).toBeCloseTo(1.45, 1);
    expect(nine).toBeLessThan(four);
    expect(ten).toBe(nine);
  });
});

describe('fin de partie', () => {
  const fall = (s: SimState, id: number): number => strikeStruct(ctx(s), s.players[id]!, 3, blow(null, { owner: 1 - (id % 2), team: 1, dmg: 1e9 }));

  it('la dernière base debout gagne, une seule fois, et le vainqueur ne peut plus perdre', () => {
    const s = arena();
    const p = s.players[0]!;
    fall(s, 1);
    const ev = run(s, 5);
    expect(pick(ev, 'end')).toMatchObject([{ winner: 0 }]);
    expect(s).toMatchObject({ winner: 0, endTick: 1 });
    expect(fall(s, 0)).toBe(0);
    expect(p.alive).toBe(true);
    expect(pick(run(s, 50), 'end')).toHaveLength(0);
    const late: SimEvent[] = [];
    finish(s, late, 1);
    expect([s.winner, s.endTick, late.length]).toEqual([0, 1, 0]);
  });

  it('deux bases qui tombent au même tick : égalité', () => {
    const s = arena();
    for (const id of [0, 1]) {
      const foe = s.players[1 - id]!;
      foe.base.hp = 1;
      const u = place(s, id, def({ speed: 0, weapon: { dmg: 500, type: 'blunt' } }), foe.base.gate - (id === 0 ? 1 : -1) * 40);
      Object.assign(u, { act: 'windup', actDur: 3, tk: 3, tid: 1 - id }); // les deux coups partent ensemble
    }
    const ev = run(s, 5);
    expect(pick(ev, 'baseDown').map((e) => e.player).sort()).toEqual([0, 1]);
    expect(pick(ev, 'end')).toMatchObject([{ winner: -1 }]);
  });

  it('éliminé en 2 contre 2 : ses troupes finissent le travail, l’assaut passe à la base suivante', () => {
    const s = arena({ size: 2 });
    const [a, mate, front, rear] = s.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    const orphan = place(s, 2, def({ hp: 1e5 }), front.base.gate - 300);
    const u = place(s, 0, def({ hp: 1e6, speed: 160 }), front.base.gate - 100);
    front.queue.push({ role: 'melee', def: 'humans_0_melee', paid: 50, t: 5, total: 5 });
    front.champion.status = 'queued';
    const gold = [a.gold, mate.gold];
    fall(s, 2);
    expect(front).toMatchObject({ alive: false, queue: [], research: null, evolving: null, champion: { status: 'ready' } });
    expect([a.gold - gold[0]!, mate.gold - gold[1]!]).toEqual([130, 130]);
    run(s, 40);
    expect(s.winner).toBeNull();
    expect(s.units).toContain(orphan);
    s.units = s.units.filter((v) => v.id !== orphan.id);
    until(s, () => u.tk === 3, 400);
    expect(u.tid).toBe(3);
    expect(u.x).toBeGreaterThan(front.base.gate + 400);
    expect(u.x).toBeLessThanOrEqual(rear.base.gate - 22);
    fall(s, 3);
    expect(pick(run(s, 1), 'end')).toMatchObject([{ winner: 0 }]);
  });

  it('ce qu’un éliminé a laissé derrière lui (tirs, zones, poison, relevés) continue sans lui rapporter ni planter', () => {
    const s = arena({ size: 2, races: ['undead', 'undead', 'humans', 'humans'] });
    const p = s.players[0]!;
    const foe = place(s, 2, dummy({ hp: 1e5 }), mid(s));
    const prey = place(s, 2, dummy({ hp: 30 }), mid(s) + 10);
    addEffect(ctx(s), foe, 'poison', 5, 40, 0);
    s.zones.push({ id: 9001, owner: 0, team: 0, kind: 'burn', x: mid(s), y: 65, r: 90, t: 80, dur: 80, p: 30 });
    s.scheduled.push({ at: s.tick + 12, k: 'rise', owner: 0, team: 0, x: mid(s), y: 60, r: 0, p: 0.5, age: 0, a: 11, b: 'undead_0_melee' });
    place(s, 0, def({ speed: 0, weapon: BOW, melee: {} }), mid(s) - 280);
    until(s, () => s.projectiles.length > 0);
    order(s, 0, { k: 'surrender' });
    const { gold, xp } = p;
    run(s, 90);
    expect(lost(foe)).toBeGreaterThan(200);
    expect(prey.hp).toBe(0);
    expect(s.units.some((u) => u.def === 'undead_0_melee')).toBe(false); // plus de base, plus de seconde vie
    expect(p.xp).toBe(xp);
    expect(p.gold - gold).toBeLessThan(100); // la prime d'une dernière flèche, pas un revenu
    expect(p.stats.kills).toBe(1);
  });

  it('en 2 contre 2, les renforts courent jusqu’à la première base alliée, puis marchent', () => {
    const s = arena({ size: 2 });
    const rear = s.players[1]!;
    const front = s.players[0]!;
    const u = place(s, 1, def(), rear.base.gate);
    run(s, 20);
    expect(u.x - rear.base.gate).toBeCloseTo(80 * 1.7, 6);
    u.x = front.base.gate + 5;
    run(s, 20);
    expect(u.x - front.base.gate - 5).toBeCloseTo(80, 6);
  });

  it('la mort subite arrive à l’heure et fragilise de plus en plus les bâtiments', () => {
    const s = arena({ pace: 'fast' });
    s.tick = PACE.fast.suddenDeath * 20 - 3;
    expect(pick(run(s, 2), 'suddenDeath')).toHaveLength(0);
    expect(pick(run(s, 1), 'suddenDeath')).toHaveLength(1);
    expect(s.suddenDeath).toBe(s.tick);
    expect(pick(run(s, 30), 'suddenDeath')).toHaveLength(0);
  });

  it('les structures s’usent avec le temps, en escarmouche seulement', () => {
    const s = arena();
    const end = PACE.normal.suddenDeath * 20;
    const wear = (tick: number): number => {
      s.tick = tick;
      return wearOf(s);
    };
    expect(wear(0)).toBe(WEAR_START);
    expect(wear(end / 2)).toBeCloseTo(WEAR_START + (WEAR_END - WEAR_START) / 4, 6);
    expect(wear(end)).toBeCloseTo(WEAR_END, 6);
    const hit = (): number => mean(Array.from({ length: 200 }, () => strikeStruct(ctx(s), s.players[1]!, 3, blow(null, { dmg: 1 }))));
    const last = hit();
    s.tick = 0;
    expect(last / hit()).toBeGreaterThan(8);
    s.suddenDeath = end;
    expect(wear(end + 60 * 20)).toBeCloseTo(WEAR_END + 2, 6);
    s.config.mode = 'survival';
    expect(wear(end)).toBe(1);
  });
});

describe('mort subite', () => {
  const late = (over: (s: SimState) => void = () => {}): SimState => {
    const s = arena();
    over(s);
    s.tick = PACE.normal.suddenDeath * 20 - 1;
    return s;
  };

  it('les bases s’effritent toutes seules, de plus en plus vite : la partie finit toujours en moins de quatre minutes', () => {
    const s = late();
    run(s, 1);
    const left = (): number => s.players[0]!.base.hp / s.players[0]!.base.maxHp;
    run(s, 60 * 20);
    const minute = left();
    expect(minute).toBeGreaterThan(0.88);
    run(s, 60 * 20);
    expect(minute - left()).toBeGreaterThan(2.5 * (1 - minute));
    until(s, () => s.winner !== null, 2 * 60 * 20);
    expect((s.tick - s.suddenDeath) / 20).toBeLessThanOrEqual(CRUMBLE_TIME + 1);
  });

  it('un mur s’effrite avec sa base, et sa chute est annoncée une seule fois', () => {
    const s = late();
    const p = s.players[0]!;
    p.base.wall = { level: 1, hp: 300, maxHp: 1000 };
    const falls = pick(until(s, () => s.winner !== null, 5 * 60 * 20), 'wallDown');
    expect(falls).toMatchObject([{ player: 0, x: p.base.gate + WALL_OFFSET }]);
    expect(p.base.wall).toEqual({ level: 0, hp: 0, maxHp: 0 });
  });

  it('jamais d’égalité : la base la plus abîmée part la première, sinon celui qui a le moins frappé', () => {
    const hurt = late((s) => { s.players[0]!.base.hp *= 0.98; });
    until(hurt, () => hurt.winner !== null, 5 * 60 * 20);
    expect(hurt.winner).toBe(1);
    const idle = late((s) => { s.players[0]!.stats.dmgUnits = 5; });
    const ev = until(idle, () => idle.winner !== null, 5 * 60 * 20);
    expect(idle.winner).toBe(0);
    expect(pick(ev, 'baseDown')).toMatchObject([{ player: 1, by: -1 }]);
    expect(pick(ev, 'hit').some((e) => e.by === 'crumble' && e.dstKind === 3)).toBe(true);
  });
});

describe('troupes de siège', () => {
  it('ignorent les défenseurs dès que la base est à portée ; les autres s’occupent d’abord d’eux', () => {
    const aim = (tags: ['organic'] | ['organic', 'siege']): number => {
      const s = arena();
      const { base } = s.players[1]!;
      const u = place(s, 0, def({ hp: 1e6, speed: 0, weapon: BOW, tags }), base.gate - 200);
      place(s, 1, dummy({ hp: 1e6 }), base.gate - 90);
      run(s, 6);
      return u.tk;
    };
    expect(aim(['organic', 'siege'])).toBe(3);
    expect(aim(['organic'])).toBe(1);
  });

  it('une mêlée au pied du mur frappe le mur plutôt que de courir après un ennemi lointain', () => {
    const choice = (d: number): number => {
      const s = arena();
      const { base } = s.players[1]!;
      const u = place(s, 0, def({ hp: 1e6 }), base.gate - 24);
      place(s, 1, dummy({ hp: 1e6 }), base.gate - d);
      run(s, 4);
      return u.tk;
    };
    expect(choice(230)).toBe(3);
    expect(choice(140)).toBe(1); // celui-là est tout près : on s'en occupe d'abord
  });

  it('la prime de siège suit l’âge du vaincu', () => {
    const s = arena({ startAge: 3 });
    const { gold } = s.players[0]!;
    strikeStruct(ctx(s), s.players[1]!, 3, blow(null, { dmg: 1e9 }));
    expect(s.players[0]!.gold - gold).toBe(Math.round(260 * AGES[3]!.costMul));
    expect(mid(s)).toBe(s.width / 2);
  });
});
