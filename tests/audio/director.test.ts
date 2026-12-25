import { describe, expect, it } from 'vitest';
import { type SimEvent, type SimState, UNITS, sec, serialize, spawnUnit, WALL_TIME } from '../../src/sim/index';
import type { Bank } from '../../src/audio/bank';
import { Director, HAMMER_BEAT, LANDING } from '../../src/audio/director';
import type { Mixer, PlayOptions } from '../../src/audio/mixer';
import { SOUNDS, type SoundId } from '../../src/audio/sfx/catalog';
import { brawl, focus, match } from '../../tools/audio/scenario';

/** Table de mixage qui se contente de noter ce qu'on lui demande. */
function rig(): { d: Director; log: { id: string; o: PlayOptions }[]; clock: { now: number }; wanted: Set<string>; slow: number[]; ducks: number[] } {
  const log: { id: string; o: PlayOptions }[] = [];
  const clock = { now: 0 };
  const wanted = new Set<string>();
  const slow: number[] = [];
  const ducks: number[] = [];
  const bank = { pick: (id: SoundId) => ({ id }), prepare: (ids: readonly SoundId[]) => ids.forEach((i) => wanted.add(i)) };
  const mixer = {
    get now() { return clock.now; },
    play: (id: string, _t: unknown, o: PlayOptions) => log.push({ id, o: { ...o } }) > 0,
    duck: (depth: number) => ducks.push(depth), density: () => undefined, slowmo: (f: number) => slow.push(f),
  };
  return { d: new Director(bank as unknown as Bank, mixer as unknown as Mixer), log, clock, wanted, slow, ducks };
}
const SPAN = 1900;

describe('bruitages de bataille', () => {
  it('des batailles entières à chaque âge ne demandent que des sons qui existent, et préparés à l’avance', () => {
    const heard = new Set<string>();
    for (const age of [0, 1, 2, 3, 4, 5] as const) {
      const { d, log, clock, wanted } = rig();
      const b = brawl(100 + age, age, 3);
      let cam = b.state.width / 2;
      for (let i = 0; i < 400; i++) {
        const ev = b.next();
        clock.now = i / 20;
        cam = focus(b.state, cam);
        d.onTick(b.state, ev, 0, cam, SPAN);
      }
      expect(log.length).toBeGreaterThan(500);
      for (const { id, o } of log) {
        expect(SOUNDS[id as SoundId], id).toBeDefined();
        for (const v of [o.gain, o.rate, o.pan, o.far, o.delay, o.echo, o.prio]) expect(v === undefined || Number.isFinite(v), `${id} ${v}`).toBe(true);
        // Hors du socle commun, tout ce qui est joué avait été demandé dès le début de la partie
        if (!/^(ui|mat|atk|hit|boom|slam|death|burst|shield|crit|ricochet|parry|dodge|splat)\b/.test(id) || /^hit\.(strike|supply|drop|swamp|stampede|emp|colossus|raise|reap)\b/.test(id)) {
          expect(wanted.has(id), id).toBe(true);
        }
        heard.add(id);
      }
    }
    for (const id of ['crit', 'ricochet', 'death.flesh', 'death.bone', 'death.machine', 'mat.plate', 'mat.bone', 'mat.tin', 'level', 'splat']) expect(heard.has(id), id).toBe(true);
    for (const family of ['atk.', 'hit.strike.', 'call.', 'skill.', 'cry.humans.', 'cry.undead.', 'death.big.', 'fx.']) expect([...heard].some((id) => id.startsWith(family)), family).toBe(true);
  });

  it('ne modifie jamais la simulation', () => {
    const { d } = rig();
    const b = match(4, ['humans', 'undead'], 1, 90);
    for (let i = 0; i < 200; i++) {
      const ev = b.next();
      const before = serialize(b.state);
      const events = JSON.stringify(ev);
      d.onTick(b.state, ev, 0, b.state.width / 2, SPAN);
      expect(serialize(b.state)).toBe(before);
      expect(JSON.stringify(ev)).toBe(events);
    }
  });

  it('respecte les réglages : pas de voix, pas de sang', () => {
    const { d, log } = rig();
    d.voices = false;
    d.gore = 0;
    const b = brawl(9, 1, 4);
    for (let i = 0; i < 300; i++) d.onTick(b.state, b.next(), 0, b.state.width / 2, SPAN);
    expect(log.some((x) => x.id.startsWith('cry.'))).toBe(false);
    expect(log.some((x) => x.id === 'splat')).toBe(false);
    expect(log.some((x) => x.id.startsWith('death.'))).toBe(true);
  });

  const play = (state: SimState, events: SimEvent[], cam: number, me = 0): ReturnType<typeof rig> => {
    const r = rig();
    r.d.onTick(state, events, me, cam, SPAN);
    return r;
  };
  const quiet = match(1, ['humans', 'reptiles'], 0).state;
  const mid = quiet.width / 2;

  it('place les sons : à gauche, à droite, assourdis au loin, muets au bout du monde', () => {
    const at = (x: number): PlayOptions | undefined => play(quiet, [{ k: 'parry', dst: 1, src: 2, x, y: 0 }], mid).log[0]?.o;
    expect(at(mid - 800)!.pan!).toBeLessThan(-0.3);
    expect(at(mid + 800)!.pan!).toBeGreaterThan(0.3);
    expect(at(mid)!.far).toBe(0);
    expect(at(mid + 1900)!.far!).toBeGreaterThan(0.4);
    expect(at(mid + 1900)!.gain!).toBeLessThan(at(mid)!.gain! * 0.5);
    expect(at(mid + 60000)).toBeUndefined();
    // Une caméra pas encore prête ne doit jamais envoyer de NaN à WebAudio
    const r = rig();
    r.d.onTick(quiet, [{ k: 'parry', dst: 1, src: 2, x: mid, y: 0 }], 0, NaN, NaN);
    expect(Number.isFinite(r.log[0]!.o.gain) && Number.isFinite(r.log[0]!.o.pan)).toBe(true);
  });

  it('fait entendre une seule fois la chute des champs de force, même sans événement', () => {
    const { state } = match(1, ['humans', 'machines'], 0);
    const { d, log } = rig();
    for (const p of state.players) p.base.portal = { line: 0, field: true };
    for (let i = 0; i < 3; i++) d.onTick(state, [], 0, mid, SPAN);
    expect(log).toHaveLength(0);
    for (const p of state.players) delete p.base.portal;
    for (let i = 0; i < 3; i++) d.onTick(state, [], 0, mid, SPAN);
    expect(log.map((x) => x.id)).toEqual(['shield.break']);
  });

  it('donne au sursaut d’une base un seul grand bruit, différent chez l’ennemi, et efface la musique un instant', () => {
    const wave = (player: number, me = 0): ReturnType<typeof rig> => play(quiet, [
      { k: 'rally', player, x: mid, r: 420 }, { k: 'blast', x: mid, y: 65, r: 420, fx: 'stomp', type: 'blunt', team: 0 }, { k: 'blast', x: mid + 90, y: 65, r: 60, fx: 'grenade', type: 'explosive', team: 0 },
    ], mid, me);
    expect(wave(0).log.map((x) => x.id)).toEqual(['rally', 'boom.small']);
    expect(wave(1).log.map((x) => x.id)).toEqual(['rally.foe', 'boom.small']);
    expect(wave(1, -1).log[0]!.id).toBe('rally');
    expect(Math.min(...wave(0).ducks)).toBeLessThan(0.4);
  });

  it('fait entendre les maçons : un coup de maillet par pièce, rien quand ils attendent, une fin seulement si le mur tient', () => {
    const site = (stop: number, fall = false): string[] => {
      const { state } = match(1, ['humans', 'reptiles'], 0);
      const { d, log } = rig();
      const cam = state.players[0]!.base.gate;
      const b = state.players[0]!.base;
      b.wall = { level: 1, hp: 10, maxHp: 100, work: sec(WALL_TIME) };
      for (let t = 0; t < sec(WALL_TIME) + 60; t++) {
        d.onTick(state, [], 0, cam, SPAN);
        if (t >= stop) continue;
        if (b.wall.work && --b.wall.work <= 0) delete b.wall.work;
      }
      if (fall) {
        b.wall = { level: 0, hp: 0, maxHp: 0 };
        d.onTick(state, [], 0, cam, SPAN);
      }
      return log.map((x) => x.id);
    };
    const whole = site(Infinity);
    expect(whole.filter((id) => id === 'hammer')).toHaveLength(sec(WALL_TIME) / HAMMER_BEAT - 1);
    expect(whole.at(-1)).toBe('wall.up');
    expect(site(HAMMER_BEAT * 3 + 2)).toEqual(['hammer', 'hammer', 'hammer']);
    expect(site(HAMMER_BEAT + 2, true)).toEqual(['hammer']);
  });

  it('une base qui s’effrite grince de plus en plus, sans bruit de coup', () => {
    const { state } = match(1, ['humans', 'reptiles'], 0);
    const { base } = state.players[0]!;
    const creaks = (share: number): number => {
      const { d, log } = rig();
      for (let i = 0; i < 200; i++) d.onTick(state, [{ k: 'hit', x: base.gate, y: 65, z: 90, src: -1, dst: 0, dstKind: 3, dmg: base.maxHp * share, type: 'blunt', fx: 'stomp', crit: false, lethal: false, dir: -1, eff: 0, by: 'crumble' }], 0, base.gate, SPAN);
      expect(new Set(log.map((x) => x.id))).toEqual(new Set(['creak']));
      return log.length;
    };
    const early = creaks(0.0003);
    expect(early).toBeGreaterThan(20);
    expect(creaks(0.009)).toBeGreaterThan(early * 1.5);
  });

  it('une bande qui quitte sa porte pousse un cri, une machine empoisonnée grince', () => {
    const { state } = match(1, ['humans', 'machines'], 0);
    const { d, log } = rig();
    const [p, q] = state.players as [SimState['players'][number], SimState['players'][number]];
    const band = Array.from({ length: 5 }, (_, i) => spawnUnit(state, p, 'humans_0_melee', { x: mid + i * 20, act: 'walk', muster: true }));
    const golem = spawnUnit(state, q, 'machines_0_melee', { x: mid, act: 'walk' });
    d.onTick(state, [], 0, mid, SPAN);
    expect(log).toHaveLength(0);
    for (const u of band) delete u.muster;
    d.onTick(state, [], 0, mid, SPAN);
    expect(log.map((x) => x.id)).toEqual(['cry.humans.cheer']);
    d.onTick(state, [{ k: 'effect', unit: golem.id, effect: 'sunder' }, { k: 'effect', unit: band[0]!.id, effect: 'sunder' }], 0, mid, SPAN);
    expect(log.map((x) => x.id)).toEqual(['cry.humans.cheer', 'fx.rust']);
  });

  it('cale le passage de l’arme sur la fin du geste', () => {
    const b = brawl(3, 0, 5);
    const r = rig();
    for (let i = 0; i < 200; i++) {
      const ev = b.next();
      r.log.length = 0;
      r.d.onTick(b.state, ev, 0, mid, SPAN);
      for (const e of ev) {
        if (e.k !== 'attack') continue;
        const u = b.state.units.find((x) => x.id === e.unit);
        const w = u && (e.weapon === 1 ? UNITS[u.def]!.melee : UNITS[u.def]!.weapon);
        if (!w || w.kind !== 'melee') continue;
        const swing = r.log.find((x) => x.id === `atk.${w.fx}` && Math.abs(x.o.delay! - (e.dur / 20 - 0.012)) < 1e-9);
        if (!swing) continue;
        expect(swing.o.onApex).toBe(true);
        return;
      }
    }
    throw new Error('aucun coup de mêlée en dix secondes');
  });

  it('dans la cohue, joue moins de coups par tick, mais toujours les critiques', () => {
    const r = rig();
    const u = brawl(3, 0, 5);
    for (let i = 0; i < 60; i++) u.next();
    const dst = u.state.units[0]!;
    const hit = (crit: boolean): SimEvent => ({ k: 'hit', x: mid, y: 60, z: 30, src: -1, dst: dst.id, dstKind: 1, dmg: 5, type: 'slash', fx: 'sword', crit, lethal: false, dir: 1, eff: 0 });
    const crowd = [...Array.from({ length: 24 }, () => hit(false)), hit(true)];
    r.d.onTick(u.state, crowd, 0, mid, SPAN);
    const first = r.log.filter((x) => x.id === 'hit.sword').length;
    for (let i = 0; i < 60; i++) r.d.onTick(u.state, crowd, 0, mid, SPAN);
    r.log.length = 0;
    r.d.onTick(u.state, crowd, 0, mid, SPAN);
    expect(first).toBe(5);
    expect(r.log.filter((x) => x.id === 'hit.sword').length).toBe(2);
    expect(r.log.filter((x) => x.id === 'crit').length).toBe(1);
    // Le critique fait reculer la foule : son propre coup doit passer devant, sinon il s'efface avec elle.
    expect(r.log.filter((x) => x.id === 'hit.sword').map((x) => x.o.front)).toEqual([true, false]);
  });

  it('fait trembler le sol quand une vedette se dresse, et pas pour les autres', () => {
    const thump = (def: string): PlayOptions | undefined => play(quiet, [{ k: 'spawn', unit: 9, def, owner: 0, x: mid, y: 0 }], mid).log.find((x) => x.id.startsWith('slam.'))?.o;
    expect(thump('humans_2_giant')).toMatchObject({ delay: LANDING.giant, onApex: true });
    expect(thump('humans_champion')).toMatchObject({ delay: LANDING.champion, onApex: true });
    expect(thump('humans_2_heavy')).toBeUndefined();
  });

  it('les annonces suivent le camp du joueur, et la fin déclenche le ralenti', () => {
    const ids = (e: SimEvent, me = 0): string[] => play(quiet, [e], mid, me).log.map((x) => x.id);
    expect(ids({ k: 'evolve', player: 0, age: 2 })).toEqual(['evolve.2']);
    expect(ids({ k: 'evolve', player: 1, age: 2 })).toEqual(['evolve.foe']);
    expect(ids({ k: 'evolve', player: 1, age: 2 }, -1)).toEqual(['evolve.2']);
    expect(ids({ k: 'outpost', index: 0, team: 1, x: mid })).toEqual(['outpost.lose']);
    expect(ids({ k: 'gold', player: 1, amount: 5, x: mid, y: 0, why: 'kill' })).toEqual([]);
    expect(ids({ k: 'deny', player: 0, reason: 'gold' })).toEqual(['ui.error']);
    expect(ids({ k: 'dialog', portrait: 'reptiles_champion', name: { fr: '', en: '' }, text: { fr: '', en: '' } })).toEqual(['cry.reptiles.talk']);
    expect(ids({ k: 'dialog', portrait: 'inconnu', name: { fr: '', en: '' }, text: { fr: '', en: '' } })).toEqual(['ui.chat']);
    expect(play(quiet, [{ k: 'end', winner: 0 }], mid).slow).toHaveLength(1);
  });

  it('reconnaît chaque pouvoir à son impact, y compris les largages et l’orage', () => {
    const hit = (power: string, r = 80): string => play(quiet, [{ k: 'powerHit', power, age: 3, team: 0, x: mid, y: 60, r }], mid).log[0]!.id;
    expect(hit('humans_strike')).toBe('hit.strike.3');
    expect(hit('storm')).toBe('hit.strike.3');
    expect(hit('supply')).toBe('hit.supply');
    expect(hit('swamp')).toBe('hit.swamp');
    expect(hit('humans_3_melee', 40)).toBe('hit.drop');
    expect(hit('machines_sentinel', 120)).toBe('hit.colossus');
    expect(hit('reptiles_stampede')).toBe('hit.stampede');
    expect(hit('undead_reap')).toBe('hit.reap');
  });
});
