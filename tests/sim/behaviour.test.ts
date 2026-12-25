import { describe, expect, it } from 'vitest';
import {
  LANE_DEPTH, MUSTER_AT, MUSTER_SIZE, MUSTER_TIME, RACE_IDS, WALL_OFFSET, createMatch, dirOf, popCap, popUsed, step,
  type MutatorId, type SimState, type Unit,
} from '../../src/sim/index';
import { addEffect, hasEffect } from '../../src/sim/effects';
import { strikeUnit } from '../../src/sim/fight';
import { barrierX } from '../../src/sim/layout';
import { BOW, arena, blow, config, ctx, def, dummy, mid, order, pick, place, run, until, waitFor } from './core-harness';

const wall = (s: SimState, id: number, hp = 5000): void => {
  s.players[id]!.base.wall = { level: 1, hp, maxHp: hp };
};

describe('personne ne reste bloqué', () => {
  it('au pied du mur, une mêlée tape le mur au lieu de fixer l’archer à l’abri derrière', () => {
    const s = arena();
    const { base } = s.players[1]!;
    wall(s, 1, 400);
    const archer = place(s, 1, def({ hp: 1e6, speed: 0, weapon: BOW, melee: {} }), base.gate + 20);
    const u = place(s, 0, def({ hp: 1e6, weapon: { type: 'explosive', dmg: 40 } }), base.gate - 260);
    const ev = until(s, () => base.wall.hp <= 0, 600);
    expect(pick(ev, 'hit').filter((e) => e.src === u.id).every((e) => e.dstKind === 2)).toBe(true);
    until(s, () => u.tid === archer.id && u.tk === 1, 60); // le mur tombé, l'archer n'est plus à l'abri
  });

  it('un tireur atteint par-dessus le mur ce qui est à sa portée, sans jamais sortir son couteau pour rien', () => {
    const s = arena();
    const { base } = s.players[1]!;
    wall(s, 1);
    const u = place(s, 0, def({ hp: 1e6, weapon: BOW, melee: {} }), base.gate - WALL_OFFSET - 24);
    const hidden = place(s, 1, dummy({ hp: 1e6 }), base.gate - WALL_OFFSET + 48);
    const ev = run(s, 120);
    expect(u.tid).toBe(hidden.id);
    expect(pick(ev, 'attack').length).toBeGreaterThanOrEqual(4);
    expect(pick(ev, 'attack').every((e) => e.weapon === 0)).toBe(true);
  });

  it('base assiégée : les défenseurs se battent dès la porte, et les assaillants leur répondent', () => {
    const s = arena();
    const d = s.players[1]!;
    d.base.maxHp = d.base.hp = 1e9;
    const gang = Array.from({ length: 10 }, (_, i) => place(s, 0, def({ hp: 1e6, weapon: { dmg: 1 } }), d.base.gate - 60 - (i % 5) * 34, { y: 12 + ((i * 29) % 90) }));
    run(s, 100);
    // Trois renforts, un par un : trop peu pour une sortie, mais pas pour rester plantés derrière la porte.
    const last = new Map<number, number>();
    let answered = 0;
    for (let k = 0; k < 400; k++) {
      if (k % 60 === 0 && last.size < 3) {
        const g = place(s, 1, def({ hp: 1e6, weapon: { dmg: 1 } }), d.base.gate + 100, { y: 30 + k / 4 });
        g.muster = true;
        last.set(g.id, k);
      }
      const ev = step(s, []);
      for (const e of pick(ev, 'attack')) if (last.has(e.unit)) last.set(e.unit, k);
      for (const e of pick(ev, 'hit')) if (e.dstKind === 1 && gang.some((u) => u.id === e.src)) answered++;
      // Aucun ne reste trois secondes sans donner un coup, même au milieu de la bousculade.
      for (const at of last.values()) expect(k - at).toBeLessThan(60);
    }
    expect(answered).toBeGreaterThan(50);
  });

  it('provoquée par un ennemi mort ou à l’abri, une unité reprend le combat', () => {
    const s = arena();
    const u = place(s, 0, def({ hp: 1e6 }), mid(s));
    const [taunter, other] = [place(s, 1, dummy(), mid(s) + 120), place(s, 1, dummy({ hp: 1e6 }), mid(s) + 60)];
    addEffect(ctx(s), u, 'taunted', 20, 1, 1, taunter.id);
    run(s, 8);
    expect(u.tid).toBe(taunter.id);
    strikeUnit(ctx(s), taunter, blow(null, { dmg: 1e6 }));
    run(s, 8);
    expect(u.tid).toBe(other.id);

    const siege = arena();
    wall(siege, 1);
    const { gate } = siege.players[1]!.base;
    const v = place(siege, 0, def({ hp: 1e6 }), gate - 110);
    addEffect(ctx(siege), v, 'taunted', 20, 1, 1, place(siege, 1, dummy(), gate + 40).id);
    run(siege, 30);
    expect(v.tk).toBe(2);
  });

  it('une charge finit toujours, que sa cible meure, disparaisse ou se cache derrière un mur', () => {
    const id = def({ hp: 1e6, skills: [{ id: 'charge', cd: 60, min: 60, max: 400, speed: 500, dmg: 2 }] });
    for (const how of ['mort', 'disparition', 'mur'] as const) {
      const s = arena();
      const { gate } = s.players[1]!.base;
      const at = how === 'mur' ? gate - 280 : mid(s);
      const u = place(s, 0, id, at);
      const t = place(s, 1, dummy({ hp: 1e6 }), at + 240);
      until(s, () => u.act === 'dash');
      if (how === 'mort') t.hp = 0;
      if (how === 'disparition') s.units = [u];
      if (how === 'mur') wall(s, 1);
      let ticks = 0;
      until(s, () => { ticks++; return u.act !== 'dash'; }, 20);
      expect(ticks, how).toBeLessThan(18);
      expect([u.vx, u.vy, u.z]).toEqual([0, 0, 0]);
      expect(u.x, how).toBeLessThanOrEqual(barrierX(s.players[1]!) - 22);
      const x = u.x;
      run(s, 30);
      expect(u.x !== x || u.tk > 0, how).toBe(true); // elle repart, ou elle se bat
    }
  });

  it('un assassin ne surgit pas à l’intérieur d’une base', () => {
    const s = arena();
    const { gate } = s.players[1]!.base;
    const u = place(s, 0, def({ hp: 1e6, speed: 0, skills: [{ id: 'blink', cd: 2, range: 300, dmg: 2 }] }), gate - 220);
    place(s, 1, dummy({ hp: 1e6, role: 'ranged' }), gate + 60);
    expect(pick(run(s, 40), 'skill')).toHaveLength(0);
    place(s, 1, dummy({ hp: 1e6, role: 'ranged' }), gate - 90);
    until(s, () => u.x > gate - 90, 60);
    expect(u.x).toBeLessThanOrEqual(gate - 22);
  });

  it('étourdie en pleine charge, une unité s’arrête presque sur place', () => {
    const s = arena();
    const u = place(s, 0, def({ hp: 1e6, skills: [{ id: 'charge', cd: 60, min: 60, max: 400, speed: 600, dmg: 2 }] }), mid(s));
    place(s, 1, dummy({ hp: 1e6 }), mid(s) + 380);
    until(s, () => u.act === 'dash');
    run(s, 2);
    addEffect(ctx(s), u, 'stun', 1, 1, 1);
    const x = u.x;
    run(s, 15);
    expect(u.x - x).toBeLessThan(50);
  });

  it('on ne jongle pas : pilonnée sans arrêt, une unité retombe et peut agir', () => {
    const s = arena();
    const t = place(s, 1, dummy({ hp: 1e9 }), mid(s));
    let top = 0;
    let ground = 0;
    for (let i = 0; i < 300; i++) {
      strikeUnit(ctx(s), t, blow(null, { knock: 300, dmg: 1, dir: i % 2 ? 1 : -1 }));
      run(s, 1);
      top = Math.max(top, t.z);
      if (t.z <= 6) ground++;
    }
    expect(top).toBeLessThan(35);
    expect(ground).toBeGreaterThan(30); // une explosion par tick, le pire cas : elle touche quand même terre entre deux vols
  });

  it('entassées au même point, les troupes s’écartent sans quitter le terrain', () => {
    const s = arena();
    const id = dummy();
    const pack = Array.from({ length: 12 }, (_, i) => place(s, (i % 2) as 0 | 1, id, mid(s)));
    run(s, 160);
    for (const [i, a] of pack.entries()) {
      expect(a.y).toBeGreaterThanOrEqual(4);
      expect(a.y).toBeLessThanOrEqual(LANE_DEPTH - 4);
      for (const b of pack.slice(i + 1)) expect(Math.hypot(b.x - a.x, (b.y - a.y) * 1.7)).toBeGreaterThan(44 * 0.72 - 6);
    }
    // Personne n'a été favorisé : le nuage reste centré.
    expect(Math.abs(pack.reduce((n, u) => n + u.x - mid(s), 0) / 12)).toBeLessThan(12);
  });

  it('une seule unité suffit à raser une base sans défense : une partie finit toujours', () => {
    const s = arena();
    place(s, 0, def(), s.players[1]!.base.gate - 200);
    until(s, () => s.winner !== null, 45 * 60 * 20);
    expect(s.winner).toBe(0);
  });

  it('le défi « À mains nues » : les tireurs vont au contact et ne lancent aucun tir, même par compétence', () => {
    const s = arena({ mutators: ['meleeOnly'] });
    const u = place(s, 0, def({ hp: 1e6, weapon: BOW, melee: {}, skills: [{ id: 'aimed', cd: 2, dmg: 2, pen: 1 }, { id: 'volley', cd: 2, count: 3, dmg: 1 }] }), mid(s));
    place(s, 1, dummy({ hp: 1e6 }), mid(s) + 200);
    place(s, 1, dummy({ hp: 1e6 }), mid(s) + 230);
    const ev = run(s, 300);
    expect(pick(ev, 'shot')).toHaveLength(0);
    expect(pick(ev, 'skill')).toHaveLength(0);
    expect(pick(ev, 'hit').some((e) => e.src === u.id)).toBe(true);
  });
});

describe('marche en bande', () => {
  /** Achète n fantassins et attend que le dernier soit sorti. */
  const buy = (s: SimState, id: number, n: number): Unit[] => {
    s.players[id]!.gold = 1e5;
    order(s, id, ...Array.from({ length: n }, () => ({ k: 'train', role: 'melee' }) as const));
    until(s, () => s.players[id]!.queue.length === 0, 60 * 20);
    return s.units.filter((u) => u.owner === id);
  };
  const out = (s: SimState, u: Unit): number => (u.x - s.players[u.owner]!.base.gate) * dirOf(u.team);

  it('trop peu nombreuses, les troupes achetées attendent devant la porte, puis partent quand même', () => {
    const s = arena();
    const pair = buy(s, 0, 2);
    run(s, 6 * 20);
    for (const u of pair) {
      expect(u).toMatchObject({ act: 'idle', muster: true });
      expect(out(s, u)).toBeGreaterThan(MUSTER_AT - 30);
      expect(out(s, u)).toBeLessThan(MUSTER_AT + 190);
    }
    run(s, MUSTER_TIME * 20);
    expect(pair.every((u) => !u.muster && out(s, u) > MUSTER_AT + 200)).toBe(true);
  });

  it('au complet, la bande part aussitôt et arrive groupée', () => {
    const s = arena();
    const band = buy(s, 1, MUSTER_SIZE);
    until(s, () => band.every((u) => !u.muster), 5 * 20);
    run(s, 12 * 20);
    const xs = band.map((u) => out(s, u));
    expect(Math.min(...xs)).toBeGreaterThan(MUSTER_AT + 500);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(320);
  });

  it('assiégées en sous-nombre, elles restent à l’abri ; assez nombreuses, elles sortent toutes ensemble', () => {
    const s = arena();
    const { base } = s.players[0]!;
    for (let i = 0; i < 6; i++) place(s, 1, dummy({ hp: 1e6 }), base.gate + 200 + 20 * i, { y: 12 + 20 * i });
    const few = buy(s, 0, 2);
    run(s, 5 * 20);
    expect(few.every((u) => u.muster && out(s, u) <= 0 && u.hp === u.maxHp)).toBe(true);
    const all = buy(s, 0, 3);
    until(s, () => all.every((u) => !u.muster), 3 * 20);
    run(s, 4 * 20);
    expect(all.every((u) => out(s, u) > 0)).toBe(true);
  });

  it('un renfort qui n’est pas passé par la caserne n’attend personne', () => {
    const s = arena();
    const u = place(s, 0, def(), s.players[0]!.base.gate + 40);
    run(s, 100);
    expect(out(s, u)).toBeCloseTo(40 + 5 * 80, 0);
  });

  it('la tête de colonne ralentit pour les traînards, sauf s’ils sont trop loin', () => {
    const walk = (gap: number): number => {
      const s = arena();
      const head = place(s, 0, def(), 1500);
      place(s, 0, def({ speed: 1 }), 1500 - gap);
      run(s, 20);
      return head.x - 1500;
    };
    expect(walk(60)).toBeGreaterThan(70);
    expect(walk(250)).toBeCloseTo(40, 0);
    expect(walk(900)).toBeCloseTo(80, 6);
  });

  it('un rapide passe derrière la mêlée pour s’en prendre aux tireurs', () => {
    const s = arena();
    const u = place(s, 0, def({ role: 'fast', speed: 150, radius: 30, hp: 1e6 }), mid(s) - 200);
    for (let i = 0; i < 4; i++) place(s, 1, dummy({ hp: 1e6 }), mid(s), { y: 15 + 33 * i });
    const archer = place(s, 1, dummy({ role: 'ranged', hp: 1e6 }), mid(s) + 120);
    const ev = run(s, 8 * 20);
    expect(u.tid).toBe(archer.id);
    expect(pick(ev, 'hit').filter((e) => e.src === u.id).some((e) => e.dst === archer.id)).toBe(true);
  });
});

describe('invariants sur de vraies parties', () => {
  const MUTATORS: MutatorId[] = ['meleeOnly', 'goldRush', 'giants', 'critFest', 'glassCannons', 'noTurrets', 'volatile', 'storm', 'turbo'];

  /** Que des nombres finis, et rien qui se perde en passant par JSON. */
  const sane = (v: unknown, path: string): void => {
    if (typeof v === 'number' ? !Number.isFinite(v) : v === undefined || typeof v === 'function') throw new Error(`${path} = ${String(v)}`);
    if (Array.isArray(v)) v.forEach((x, i) => sane(x, `${path}[${i}]`));
    else if (v !== null && typeof v === 'object') for (const [k, x] of Object.entries(v)) sane(x, `${path}.${k}`);
  };

  it.each([0, 1, 2, 3, 4, 5])('partie %i : ni fantôme, ni double mort, ni unité perdue, bloquée ou hors limites', (g) => {
    const cfg = config({
      size: 1 + (g % 3), seed: 31337 + g * 101, ai: true, races: [0, 1, 2].map((i) => RACE_IDS[(g + i * 3) % 4]!), startAge: (g % 6) as 0, pace: 'fast',
      mutators: g < 3 ? [MUTATORS[g]!, MUTATORS[g + 6]!] : [MUTATORS[g]!], // les neuf défis y passent
    });
    const s = createMatch(cfg);
    const dead = new Set<number>();
    let known = new Map<number, Unit>();
    const busy = new Map<number, { t: number; x: number }>();
    const must = (ok: boolean, what: string, u?: Unit): void => {
      if (!ok) throw new Error(`tick ${s.tick} : ${what}${u ? ` (${u.def} n° ${u.id}, ${u.act})` : ''}`);
    };
    // Un renfort gratuit de temps en temps : la bagarre reste dense, quelle que soit la patience de l'IA.
    const ROLES = ['melee', 'ranged', 'heavy', 'melee', 'fast', 'special', 'giant'] as const;
    const reinforce = (): void => {
      for (const p of s.players) {
        const role = ROLES[(s.tick / 40 + p.id * 3) % ROLES.length]!;
        if (p.alive && p.queue.length < 4) p.queue.unshift({ role, def: `${p.race}_${p.age}_${role}`, paid: 0, t: 1, total: 1 });
      }
    };
    while (s.winner === null && s.tick < 1500) {
      if (s.tick % 40 === 0) reinforce();
      const born = new Set<number>();
      for (const e of step(s)) {
        if (e.k === 'spawn' || e.k === 'rise') born.add(e.unit);
        else if (e.k === 'death') {
          must(!dead.has(e.unit), `deuxième mort de ${e.unit}`);
          dead.add(e.unit);
        } else if (e.k === 'attack' || e.k === 'skill') busy.set(e.unit, { t: s.tick, x: 1e9 });
      }
      const now = new Map(s.units.map((u) => [u.id, u]));
      must(now.size === s.units.length, 'deux unités ont le même id');
      for (const id of known.keys()) must(now.has(id) || dead.has(id), `unité ${id} disparue sans mourir`);
      for (const u of s.units) {
        must(!dead.has(u.id), 'morte mais encore là', u);
        must(known.has(u.id) || born.has(u.id), 'apparue sans annonce', u);
        must(u.hp > 0 && u.hp <= u.maxHp + 1e-6 && u.shield >= 0, 'PV hors bornes', u);
        must(u.x >= 30 && u.x <= s.width - 30 && u.y >= 4 && u.y <= LANE_DEPTH - 4 && u.z >= 0, 'hors du terrain', u);
        must(u.act === 'walk' || u.act === 'idle' || u.actT <= u.actDur + 20, 'action sans fin', u);
        must(u.act !== 'stun' || u.actT < 2 || hasEffect(u, 'stun'), 'étourdie sans raison', u);
        must(u.fx.every((e) => e.t > 0 && e.p >= 0), 'effet périmé', u);
        const foe = s.players.filter((p) => p.team !== u.team && p.alive).sort((a, b) => a.slot - b.slot)[0];
        must(!foe || (u.x - barrierX(foe)) * dirOf(u.team) <= 1, 'a traversé une porte debout', u);
        const last = busy.get(u.id);
        // Au rassemblement, on attend sa bande, mais jamais indéfiniment.
        if (u.muster) must(u.act !== 'idle' || u.actT <= MUSTER_TIME * 20 + 5, 'oubliée au rassemblement', u);
        if (!last || u.muster || Math.abs(u.x - last.x) > 12) busy.set(u.id, { t: s.tick, x: u.x });
        else must(s.tick - last.t < 300, 'ne fait rien depuis 15 s', u);
      }
      for (const p of s.players) {
        must(p.gold >= 0 && p.queue.length <= 8, `compte du joueur ${p.id}`);
        must((p.champion.status === 'alive') === now.has(p.champion.unit), `champion du joueur ${p.id}`);
        must(!p.alive || (p.champion.status === 'queued') === p.queue.some((q) => q.role === 'champion'), `champion en file du joueur ${p.id}`);
        must(popUsed(s, p) <= popCap(s, p) + 6, `population du joueur ${p.id}`);
        must(p.base.hp >= 0 && p.base.hp <= p.base.maxHp && p.base.wall.hp >= 0 && p.base.wall.hp <= p.base.wall.maxHp, `base du joueur ${p.id}`);
      }
      must(s.projectiles.every((q) => q.t <= q.dur + 8) && s.zones.every((z) => z.t > 0) && s.scheduled.every((e) => e.at > s.tick), 'projectile, zone ou action périmés');
      if (s.tick % 200 === 0) sane(s, 's');
      known = now;
    }
    expect(dead.size).toBeGreaterThan(25);
  });
});

describe('coût', () => {
  it('un 3 contre 3 à populations pleines reste très loin des 50 ms d’un tick', () => {
    const s = arena({ size: 3, races: [...RACE_IDS], startAge: 5 });
    const roles = ['melee', 'ranged', 'melee', 'special', 'fast', 'ranged', 'heavy', 'melee'];
    let k = 0;
    const refill = (): void => {
      for (const p of s.players) while (popUsed(s, p) < popCap(s, p) - 2) place(s, p.id, `${p.race}_5_${roles[k++ % 8]}`, mid(s) - dirOf(p.team) * (120 + ((k * 37) % 500)));
    };
    refill();
    expect(s.units.length).toBeGreaterThan(75);
    // On garde la meilleure tranche : les autres mesurent surtout ce que la machine fait à côté.
    let best = 1e9;
    for (let slice = 0; slice < 20; slice++) {
      let ms = 0;
      for (let t = 0; t < 15; t++) {
        refill();
        const t0 = performance.now();
        step(s);
        ms += performance.now() - t0;
      }
      best = Math.min(best, ms / 15);
    }
    // Environ 0,3 ms sur une machine au repos : cette borne ne crie que si quelque chose a vraiment dérapé.
    expect(best).toBeLessThan(4);
  });
});

describe('réactions', () => {
  it('le survivant d’un duel passe au suivant sans temps mort', () => {
    const s = arena();
    const u = place(s, 0, def({ hp: 1e6, weapon: { dmg: 50 } }), mid(s) - 46);
    for (let i = 0; i < 3; i++) place(s, 1, dummy({ hp: 40, radius: 20 }), mid(s) + i * 44);
    let last = 0;
    for (let i = 0; i < 3; i++) {
      waitFor(s, 'death', 60);
      if (i > 0) expect(s.tick - last).toBeLessThan(45);
      last = s.tick;
    }
    expect(u.kills).toBe(3);
  });
});
