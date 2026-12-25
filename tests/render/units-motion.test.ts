import { describe, expect, it } from 'vitest';
import { POSE } from '../../src/app/assets';
import { Puppeteer } from '../../src/render/units/puppeteer';
import { getUnit, type Unit, UNITS } from '../../src/sim/index';

const FRAME = 1 / 60;
const TICK = 0.05;

function puppet(id: string, over: Partial<Unit> = {}): Unit {
  return {
    id: 1, def: id, owner: 0, team: 0, x: 0, y: 60, z: 0, vx: 0, vy: 0, vz: 0, face: 1, hp: 100, maxHp: 100, shield: 0, maxShield: 0, stats: null as unknown as Unit['stats'],
    level: 1, xp: 0, kills: 0, act: 'idle', actT: 9, actDur: 0, skill: -1, weapon: 0, tk: 1, tid: 2, cd: 0, scd: [], fx: [], life: 0, risen: 0, stood: false, row: 60, calm: 0, n: 0,
    ax: 0, ay: 0, ...over,
  };
}

/** Joue `script` tick par tick et appelle `look` à chaque image, comme le fait le moteur de rendu. */
function play(p: Puppeteer, u: Unit, seconds: number, script: (tick: number) => void, look: (t: number, x: number) => void = () => {}): void {
  let before = u.x;
  p.sync(u);
  let acc = 0;
  let tick = 0;
  for (let t = 0; t < seconds; t += FRAME) {
    acc += FRAME;
    while (acc >= TICK) {
      acc -= TICK;
      before = u.x;
      u.actT++;
      script(++tick);
      p.sync(u);
    }
    p.animate(FRAME, Math.abs(u.x - before) / TICK);
    look(t, before + (u.x - before) * (acc / TICK));
  }
}

const act = (u: Unit, a: Unit['act'], dur = 0): void => {
  u.act = a;
  u.actT = 0;
  u.actDur = dur;
};

describe('rassemblement et rouille', () => {
  const highest = (over: Partial<Unit>, muster: (tick: number) => boolean): number => {
    const p = new Puppeteer(getUnit('humans_1_melee'), 4);
    const u = puppet('humans_1_melee', { tk: 0, tid: -1, calm: 999, muster: true, ...over });
    let top = 0;
    let arms = 0;
    play(p, u, 1.6, (t) => {
      if (muster(t)) return;
      delete u.muster;
      if (u.act !== 'walk') act(u, 'walk');
    }, () => {
      top = Math.max(top, p.out.y);
      if (p.out.frame === POSE.cast) arms++;
    });
    expect(arms > 5).toBe(top > 12);
    return top;
  };

  it('la bande saute en l’air, les bras levés, quand elle part ; pas si l’ennemi est déjà là', () => {
    expect(highest({}, (t) => t < 12)).toBeGreaterThan(12);
    expect(highest({}, () => true)).toBeLessThan(12);
    expect(highest({ calm: 0 }, (t) => t < 12)).toBeLessThan(12);
  });

  it('seules les machines rouillent quand leur blindage est rongé', () => {
    for (const [id, rusts] of [['machines_1_melee', true], ['humans_1_melee', false]] as const) {
      const p = new Puppeteer(getUnit(id), 1);
      p.sync(puppet(id, { fx: [{ k: 'sunder', t: 40, p: 5, src: 1, sid: -1 }] }));
      expect(p.mood.rust, id).toBe(rusts);
      p.sync(puppet(id));
      expect(p.mood.rust, id).toBe(false);
    }
  });
});

describe('marche', () => {
  it.each(['humans_0_melee', 'reptiles_1_heavy', 'undead_2_melee'])('%s garde le pied planté pendant l’appui', (id) => {
    const def = getUnit(id);
    const p = new Puppeteer(def, 3);
    const u = puppet(id, { act: 'walk' });
    const steps: { x: number; body: number }[][] = [];
    let was = false;
    play(p, u, 12, () => (u.x += def.speed / 20), (t, body) => {
      const planted = t > 1 && p.out.y < 0.01;
      if (planted && !was) steps.push([]);
      if (planted) steps.at(-1)!.push({ x: body + p.out.x, body });
      was = planted;
    });
    const full = steps.slice(1, -1).filter((s) => s.length > 3);
    expect(full.length).toBeGreaterThan(4);
    for (const s of full) {
      const xs = s.map((q) => q.x);
      const slide = Math.max(...xs) - Math.min(...xs);
      const moved = s.at(-1)!.body - s[0]!.body;
      // Le corps avance, le pied presque pas.
      expect(slide).toBeLessThan(Math.max(1.6, moved * 0.4));
    }
  });

  it('recule à petits pas au lieu de glisser', () => {
    const def = getUnit('humans_3_ranged');
    const p = new Puppeteer(def, 3);
    const u = puppet(def.id, { act: 'walk' });
    const feet: number[] = [];
    let planted = false;
    // Le moteur de rendu n'annonce que la vitesse vers l'avant : ici, zéro.
    p.sync(u);
    for (let t = 0; t < 240; t++) {
      if (t % 3 === 0) {
        u.actT++;
        u.x -= (def.speed * 0.7) / 20;
        p.sync(u);
      }
      p.animate(FRAME, 0);
      const on = t > 60 && p.out.y < 0.01;
      const body = u.x + ((def.speed * 0.7) / 20) * (1 - ((t % 3) + 1) / 3);
      if (on && planted) feet.push(Math.abs(body + p.out.x - feet[0]!));
      else if (on) feet[0] = body + p.out.x;
      planted = on;
    }
    expect(p.out.frame).not.toBe(POSE.idle);
    expect(feet.length).toBeGreaterThan(10);
    expect(Math.max(...feet.slice(1).filter((d) => d < 20))).toBeLessThan(2.6);
  });

  it('avance de pose en pose : 1, 2, 3, 2', () => {
    const def = getUnit('humans_2_melee');
    const p = new Puppeteer(def, 5);
    const u = puppet(def.id, { act: 'walk' });
    const seen: number[] = [];
    play(p, u, 5, () => (u.x += def.speed / 20), (t) => {
      if (t > 0.5 && seen.at(-1) !== p.out.frame) seen.push(p.out.frame);
    });
    expect(seen.length).toBeGreaterThan(10);
    const order = seen.slice(0, 9).join('');
    expect('123212321232').toContain(order.slice(order.indexOf('1'), order.indexOf('1') + 4));
    expect(new Set(seen)).toEqual(new Set([POSE.walkA, POSE.walkB, POSE.walkC]));
  });

  it('une foule ne marche jamais au même pas', () => {
    const def = getUnit('humans_2_melee');
    const crowd = Array.from({ length: 30 }, (_, i) => {
      const p = new Puppeteer(def, i + 1);
      const u = puppet(def.id, { id: i, act: 'walk' });
      play(p, u, 2, () => (u.x += def.speed / 20));
      return p.out.y.toFixed(2);
    });
    expect(new Set(crowd).size).toBeGreaterThan(20);
  });

  it('un géant fait trembler le plancher, un fantassin non', () => {
    const thuds = (id: string): number => {
      const def = getUnit(id);
      const p = new Puppeteer(def, 2);
      const u = puppet(id, { act: 'walk' });
      let n = 0;
      play(p, u, 6, () => (u.x += def.speed / 20), () => {
        if (p.thud > 0) n++;
        p.thud = 0;
      });
      return n;
    };
    expect(thuds('humans_0_giant')).toBeGreaterThan(2);
    expect(thuds('humans_0_melee')).toBe(0);
  });
});

describe('attaque', () => {
  it('prend son élan, puis se trouve en pleine extension au tick où le coup part', () => {
    const def = getUnit('humans_0_melee');
    const p = new Puppeteer(def, 4);
    const u = puppet(def.id);
    play(p, u, 0.5, () => {});
    act(u, 'windup', 7);
    p.sync(u);
    for (let k = 0; k < 7; k++) {
      for (let i = 0; i < 3; i++) p.animate(FRAME, 0);
      if (k === 2 || k === 3) {
        expect(p.out.frame).toBe(POSE.windup);
        expect(p.out.x).toBeLessThan(-2);
      }
      u.actT++;
      if (u.actT < 7) p.sync(u);
    }
    act(u, 'recover', 5);
    p.sync(u);
    // L'arrêt sur impact arrive avec le coup : l'image figée doit déjà montrer la frappe.
    p.hitstop(100);
    p.animate(FRAME, 0);
    expect([POSE.strike, POSE.strike2]).toContain(p.out.frame);
    expect(p.out.x).toBeGreaterThan(0.12 * p.tr.h);
    expect(p.out.sx).toBeGreaterThan(1.06);
  });

  it('enchaîne deux frappes différentes', () => {
    const def = getUnit('humans_2_melee');
    const p = new Puppeteer(def, 4);
    const u = puppet(def.id);
    const blows: number[] = [];
    p.sync(u);
    for (let n = 0; n < 4; n++) {
      act(u, 'windup', 6);
      p.sync(u);
      u.actT = 6;
      p.sync(u);
      act(u, 'recover', 4);
      p.sync(u);
      p.animate(FRAME, 0);
      blows.push(p.out.frame);
      for (let i = 0; i < 40; i++) p.animate(FRAME, 0);
    }
    expect(blows[0]).not.toBe(blows[1]);
    expect(blows[0]).toBe(blows[2]);
    expect(blows[1]).toBe(blows[3]);
  });

  it('un tireur recule, et frappe de l’autre dessin au corps à corps', () => {
    const def = getUnit('humans_3_ranged');
    const shot = (weapon: 0 | 1): { x: number; frame: number } => {
      const p = new Puppeteer(def, 4);
      const u = puppet(def.id, { weapon });
      p.sync(u);
      act(u, 'windup', 8);
      p.sync(u);
      u.actT = 8;
      p.sync(u);
      act(u, 'recover', 4);
      p.sync(u);
      p.animate(FRAME, 0);
      return { x: p.out.x, frame: p.out.frame };
    };
    expect(shot(0)).toMatchObject({ frame: POSE.strike });
    expect(shot(0).x).toBeLessThan(-4);
    expect(shot(1).frame).toBe(POSE.strike2);
    expect(shot(1).x).toBeGreaterThan(8);
  });
});

describe('réactions', () => {
  it('se retourne comme une feuille : la largeur passe par zéro, sans saut', () => {
    const def = getUnit('humans_2_melee');
    const p = new Puppeteer(def, 4);
    const u = puppet(def.id);
    play(p, u, 0.3, () => {});
    u.face = -1;
    p.sync(u);
    const widths: number[] = [];
    for (let i = 0; i < 24; i++) {
      p.animate(FRAME, 0);
      widths.push(p.facing);
    }
    expect(widths[0]).toBeGreaterThan(0.8);
    expect(widths.at(-1)).toBeCloseTo(-1, 3);
    expect(Math.min(...widths.map(Math.abs))).toBeLessThan(0.25);
    for (let i = 1; i < widths.length; i++) expect(Math.abs(widths[i]! - widths[i - 1]!)).toBeLessThan(0.4);
  });

  it('plie dans le sens du coup, puis se calme', () => {
    const def = getUnit('humans_2_melee');
    for (const dir of [1, -1] as const) {
      const p = new Puppeteer(def, 4);
      const u = puppet(def.id);
      play(p, u, 0.3, () => {});
      p.flinch(dir, 0.9, 'blunt');
      expect(p.flash).toBeGreaterThan(0.8);
      for (let i = 0; i < 4; i++) p.animate(FRAME, 0);
      expect(p.out.frame).toBe(POSE.hurt);
      expect(Math.sign(p.out.bend)).toBe(dir);
      for (let i = 0; i < 150; i++) p.animate(FRAME, 0);
      expect(Math.abs(p.out.bend)).toBeLessThan(0.05);
      expect(p.flash).toBe(0);
    }
  });

  it('l’arrêt sur impact fige tout', () => {
    const def = getUnit('humans_2_melee');
    const p = new Puppeteer(def, 4);
    const u = puppet(def.id, { act: 'walk' });
    play(p, u, 1, () => (u.x += 4));
    p.hitstop(120);
    p.animate(FRAME, 80);
    const still = { ...p.out };
    for (let i = 0; i < 5; i++) expect(p.animate(FRAME, 80)).toBe(false);
    expect(p.out).toEqual(still);
    for (let i = 0; i < 6; i++) p.animate(FRAME, 80);
    expect(p.out).not.toEqual(still);
  });

  it('un relevé est tiré par un fil, puis lâché et droit', () => {
    const def = getUnit('undead_2_melee');
    const p = new Puppeteer(def, 4);
    const u = puppet(def.id, { act: 'rise', actT: 0, actDur: 16 });
    let hung = 0;
    play(p, u, 1.4, (k) => k === 16 && act(u, 'walk'), () => {
      if (p.thread > 0.9 && p.out.y > 0.1 * p.tr.h) hung++;
    });
    expect(hung).toBeGreaterThan(5);
    expect(p.thread).toBe(0);
    expect(Math.abs(p.out.rot)).toBeLessThan(0.1);
  });
});

describe('robustesse', () => {
  it('toutes les unités, toutes les actions : que des postures valides', () => {
    const acts: Unit['act'][] = ['spawn', 'walk', 'idle', 'windup', 'recover', 'cast', 'dash', 'stun', 'rise'];
    let n = 0;
    for (const def of Object.values(UNITS)) {
      const p = new Puppeteer(def, ++n);
      const u = puppet(def.id, { act: 'spawn', actT: 0, actDur: 8 });
      let k = n;
      play(p, u, 4, (tick) => {
        k = (k * 1103515245 + 12345) & 0x7fffffff;
        if (tick % 5 === 0) act(u, acts[k % acts.length]!, 3 + (k % 9));
        u.skill = u.act === 'cast' || u.act === 'dash' ? k % 3 : -1;
        u.face = k % 7 === 0 ? 1 : -1;
        u.weapon = (k % 2) as 0 | 1;
        u.x += k % 11;
        u.z = Math.max(0, (k % 40) - 20);
        u.fx = k % 3 === 0 ? [{ k: 'slow', t: 5, p: 0.4, src: 0, sid: 0 }, { k: 'fear', t: 5, p: 0, src: 0, sid: 0 }] : [];
        if (k % 4 === 0) p.flinch(k % 2 ? 1 : -1, (k % 100) / 100, 'blunt');
        if (k % 9 === 0) p.hitstop(k % 150);
        if (k % 13 === 0) p.jolt(1);
      }, () => {
        const o = p.out;
        for (const v of Object.values(o)) if (!Number.isFinite(v)) throw new Error(`${def.id} : posture invalide`);
        expect(o.frame).toBeGreaterThanOrEqual(0);
        expect(o.frame).toBeLessThanOrEqual(9);
        expect(o.sy).toBeGreaterThan(0.4);
        expect(o.sy).toBeLessThan(1.7);
      });
    }
  });
});
