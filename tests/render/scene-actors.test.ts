import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { UnitView, UnitViewFactory } from '../../src/render/contracts';
import { Actors, hitForce } from '../../src/render/world/actors';
import { Camera } from '../../src/render/world/camera';
import { WAVE } from '../../src/render/rally';
import { canvasResolution } from '../../src/render/world/quality';
import { rosterOf } from '../../src/render/world/roster';
import { createMatch, RACE_IDS, spawnUnit, UNITS, type AgeId, type MatchConfig, type SimEvent, type SimState, type Unit } from '../../src/sim/index';

const config: MatchConfig = {
  mode: 'skirmish', seed: 3, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
  players: [0, 1].map((team) => ({
    name: `J${team}`, title: '', team: team as 0 | 1, slot: 0, race: 'humans', color: team * 3, controller: { kind: 'human' },
  })),
};

interface Fake extends UnitView {
  log: string[];
  speeds: number[];
  done: (() => void) | null;
  gone: boolean;
}

function bench(): { s: SimState; actors: Actors; views: Map<string, Fake>; add: (x: number, o?: Partial<Unit>) => Unit; cam: Camera } {
  const s = createMatch(config);
  s.units = [];
  const views = new Map<string, Fake>();
  const factory: UnitViewFactory = {
    preload: async () => {},
    portrait: async () => '',
    create(def, color) {
      const v: Fake = {
        root: new Container(), shadow: new Container(), height: 120, log: [], speeds: [], done: null, gone: false,
        sync: () => {},
        animate: (_dt, speed) => void v.speeds.push(speed),
        flinch: (dir, force) => void v.log.push(`flinch ${dir} ${force.toFixed(2)}`),
        hitstop: (ms) => void v.log.push(`stop ${ms > 0}`),
        die: (_o, done) => void (v.done = done),
        muzzle: () => ({ x: 0, y: 0 }),
        destroy: () => void (v.gone = true),
      };
      views.set(`${def.id}|${color}|${views.size}`, v);
      return v;
    },
  };
  const cam = new Camera(s.width);
  cam.still = true;
  cam.resize(1920, 1080);
  cam.x = 1200;
  const actors = new Actors(factory, (p) => (p === 0 ? '#22b8ff' : '#ff4b2e'), cam);
  const add = (x: number, o: Partial<Unit> = {}): Unit => Object.assign(spawnUnit(s, s.players[0]!, 'humans_0_melee', { x, y: 60, act: 'walk' }), o);
  return { s, actors, views, add, cam };
}

const hitOn = (u: Unit, o: Partial<Extract<SimEvent, { k: 'hit' }>> = {}): Extract<SimEvent, { k: 'hit' }> => ({
  k: 'hit', x: u.x, y: u.y, z: 40, src: -1, dst: u.id, dstKind: 1, dmg: u.maxHp * 0.4, type: 'blunt', fx: 'club', crit: false, lethal: false, dir: 1, eff: 0, ...o,
});
const STEP = 1 / 60;

describe('troupes à l\'écran', () => {
  it('place une troupe entre ses deux derniers ticks', () => {
    const { s, actors, add } = bench();
    const u = add(1000);
    actors.sync(s);
    u.x = 1010;
    actors.sync(s);
    actors.frame(STEP, 1, 0.5);
    const a = actors.byId.get(u.id)!;
    expect(a.sx).toBeCloseTo(1005);
    expect(a.view.root.x).toBeCloseTo(1005);
    expect(a.view.shadow!.x).toBeCloseTo(1005);
  });

  it('ne fait pas glisser une troupe téléportée', () => {
    const { s, actors, add } = bench();
    const u = add(1000);
    actors.sync(s);
    u.x = 1500;
    actors.sync(s);
    actors.frame(STEP, 1, 0);
    expect(actors.byId.get(u.id)!.sx).toBeCloseTo(1500);
  });

  it('arrête la victime et l\'attaquant sur l\'impact, puis rattrape le retard', () => {
    const { s, actors, add } = bench();
    const u = add(1000);
    const foe = add(1060);
    actors.sync(s);
    for (const v of [u, foe]) v.x += 8;
    actors.sync(s);
    actors.frame(STEP, 1, 0.1);
    const a = actors.byId.get(u.id)!;
    const before = a.sx;
    actors.hit(hitOn(u, { src: foe.id }));
    actors.frame(STEP, 1, 0.5);
    expect(a.sx).toBeCloseTo(before, 5);
    expect(actors.byId.get(foe.id)!.hold).toBeGreaterThan(0);
    expect((a.view as Fake).log.some((l) => l.startsWith('flinch 1'))).toBe(true);
    for (let i = 0; i < 40; i++) actors.frame(STEP, 1, 1);
    expect(a.sx).toBeCloseTo(1008, 1);
  });

  it('pousse la victime dans le sens du coup, puis la laisse revenir', () => {
    const { s, actors, add } = bench();
    const u = add(1000);
    actors.sync(s);
    actors.hit(hitOn(u, { dir: -1 }));
    let far = 0;
    for (let i = 0; i < 60; i++) {
      actors.frame(STEP, 1, 1);
      far = Math.min(far, actors.byId.get(u.id)!.push);
    }
    expect(far).toBeLessThan(-3);
    expect(Math.abs(actors.byId.get(u.id)!.push)).toBeLessThan(0.5);
  });

  it('cloue les assaillants sur place jusqu\'au passage de l\'onde d\'un sursaut, sans secouer la caméra à chaque coup', () => {
    const { s, actors, add } = bench();
    const [near, far, other] = [add(1040), add(1300), add(1300)];
    actors.sync(s);
    const wave = { k: 'rally', player: 1, x: 1000, r: 420 } as const;
    const swept = (u: Unit): number => actors.hit(hitOn(u, { fx: 'stomp', by: 'power' }), wave);
    expect(swept(near) + swept(far)).toBe(0);
    // Au même tick, le coup d'épée d'à côté reste un coup d'épée.
    actors.hit(hitOn(other, { fx: 'sword', type: 'slash', dmg: 1 }), wave);
    const hold = (u: Unit): number => actors.byId.get(u.id)!.hold;
    expect(hold(near)).toBeGreaterThan(0);
    expect(hold(far)).toBeGreaterThan(hold(near) * 1.5);
    expect(hold(far)).toBeLessThan(WAVE);
    expect(hold(other)).toBeLessThan(hold(far));
  });

  it('n\'arrête personne pour une piqûre de poison', () => {
    const { s, actors, add } = bench();
    const u = add(1000);
    actors.sync(s);
    actors.hit(hitOn(u, { dmg: u.maxHp * 0.02, fx: 'poison', type: 'pierce' }));
    expect(actors.byId.get(u.id)!.hold).toBe(0);
  });

  it('garde la vue d\'un mort jusqu\'à la fin de son animation', () => {
    const { s, actors, add, views } = bench();
    const u = add(1000);
    actors.sync(s);
    actors.death({
      k: 'death', unit: u.id, def: u.def, owner: 0, team: 0, x: u.x, y: u.y, z: 0, level: 1, type: 'slash', fx: 'sword', dir: 1, face: 1, power: 1, crit: false, killer: 1,
    });
    s.units = [];
    actors.sync(s);
    actors.prune(s);
    actors.frame(STEP, 1, 1);
    const v = [...views.values()][0]!;
    expect(v.gone).toBe(false);
    v.done!();
    actors.frame(STEP, 1, 1);
    expect(v.gone).toBe(true);
    expect(actors.list).toHaveLength(0);
    expect(actors.byId.size).toBe(0);
  });

  it('retire sans cérémonie une troupe disparue après une resynchronisation', () => {
    const { s, actors, add, views } = bench();
    add(1000);
    actors.sync(s);
    s.units = [];
    actors.sync(s);
    actors.prune(s);
    actors.frame(STEP, 1, 1);
    expect([...views.values()][0]!.gone).toBe(true);
  });

  it('range tout de suite les morts quand personne ne regarde', () => {
    const { s, actors, add, views } = bench();
    const gone = add(1000);
    const kept = add(1100);
    actors.sync(s);
    s.units = [kept];
    actors.sync(s);
    actors.prune(s, true);
    expect(actors.byId.has(gone.id)).toBe(false);
    expect(actors.list.map((a) => a.id)).toEqual([kept.id]);
    expect([...views.values()][0]!.gone).toBe(true);
  });

  it('agrandit les boss et trie les troupes par profondeur', () => {
    const { s, actors, add } = bench();
    const back = add(1000, { y: 10 });
    const front = add(1000, { y: 110, boss: { hp: 1, dmg: 1, size: 1.4, age: 0 } });
    actors.sync(s);
    const a = actors.byId.get(back.id)!;
    const b = actors.byId.get(front.id)!;
    expect(b.view.root.scale.x).toBeCloseTo(1.4);
    expect(b.view.root.zIndex).toBeGreaterThan(a.view.root.zIndex);
  });

  it('cache ce qui sort de l\'image et l\'anime moins souvent', () => {
    const { s, actors, add, cam } = bench();
    const near = add(1200);
    const far = add(3700);
    actors.sync(s);
    for (let i = 0; i < 60; i++) actors.frame(STEP, 1, 1);
    const seen = actors.byId.get(near.id)!.view as Fake;
    const hidden = actors.byId.get(far.id)!.view as Fake;
    expect(hidden.root.visible).toBe(false);
    expect(seen.speeds.length).toBe(60);
    expect(hidden.speeds.length).toBeLessThan(10);
    cam.x = 3400;
    actors.frame(STEP, 1, 1);
    expect(hidden.root.visible).toBe(true);
  });

  it('donne la vitesse réelle vers l\'avant, et zéro quand la troupe est repoussée', () => {
    const { s, actors, add } = bench();
    const u = add(1000);
    actors.sync(s);
    const v = actors.byId.get(u.id)!.view as Fake;
    // 4 px par tick de 50 ms = 80 px/s.
    for (let t = 0; t < 20; t++) {
      u.x += 4;
      actors.sync(s);
      for (let i = 1; i <= 3; i++) actors.frame(0.05 / 3, 1, i / 3);
    }
    expect(v.speeds.at(-1)).toBeCloseTo(80, 0);
    for (let t = 0; t < 20; t++) {
      u.x -= 6;
      actors.sync(s);
      for (let i = 1; i <= 3; i++) actors.frame(0.05 / 3, 1, i / 3);
    }
    expect(v.speeds.at(-1)!).toBeLessThan(1);
  });

  it('retrouve la troupe la plus en avant sous le curseur', () => {
    const { s, actors, add } = bench();
    const back = add(1000, { y: 20 });
    const front = add(1010, { y: 90 });
    actors.sync(s);
    actors.frame(STEP, 1, 1);
    expect(actors.at(1005, 60, 8)?.id).toBe(front.id);
    // Au-dessus de la tête du premier rang, seule celle du fond reste.
    expect(actors.at(1005, -60, 8)?.id).toBe(back.id);
    expect(actors.at(1300, 60, 8)).toBeNull();
  });
});

describe('réglages de la scène', () => {
  it('mesure la violence d\'un coup entre 0 et 1', () => {
    expect(hitForce(0, 100, false, false)).toBeLessThan(0.2);
    expect(hitForce(500, 100, true, true)).toBe(1);
    expect(hitForce(30, 100, true, false)).toBeGreaterThan(hitForce(30, 100, false, false));
  });

  it('prépare les troupes de la boutique et leurs invocations, pour toutes les races et tous les âges', () => {
    for (const race of RACE_IDS) for (let age = 0; age < 6; age++) {
      const ids = rosterOf(race, age as AgeId).map((d) => d.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toContain(`${race}_champion`);
      expect(ids).toContain(`${race}_${age}_giant`);
      for (const id of ids) expect(UNITS[id]).toBeDefined();
    }
    expect(rosterOf('undead', 0).map((d) => d.id)).toContain('undead_risen');
    expect(rosterOf('machines', 4).map((d) => d.id)).toContain('machines_drone');
  });

  it('plafonne le nombre de pixels selon la qualité', () => {
    expect(canvasResolution('high', 1920, 1080, 1)).toBe(1);
    expect(canvasResolution('high', 1920, 1080, 2)).toBeLessThanOrEqual(2);
    expect(canvasResolution('low', 1920, 1080, 2)).toBeLessThan(1);
    for (const q of ['low', 'medium', 'high'] as const) {
      const r = canvasResolution(q, 3840, 2160, 3);
      expect(3840 * r * 2160 * r).toBeLessThanOrEqual(3840 * 2160 + 1);
    }
  });
});
