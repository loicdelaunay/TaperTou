import { Container, type Renderer } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/app/store';
import type { Settings } from '../../src/app/contracts';
import type { FxHost, FxLayer } from '../../src/render/contracts';
import { Bits } from '../../src/render/fx/bits';
import { TickClock } from '../../src/render/fx/clock';
import { createFxLayer } from '../../src/render/fx/index';
import { LOOKS } from '../../src/render/fx/looks';
import { LANDING, LAST_BLAST, LAST_SLOW } from '../../src/render/fx/moments';
import { Numbers, tallyText } from '../../src/render/fx/numbers';
import { actOf } from '../../src/render/fx/powers';
import { seedFx } from '../../src/render/fx/random';
import { Sheets } from '../../src/render/fx/sheets';
import { SIGNS } from '../../src/render/fx/signs';
import { Prompter, Words } from '../../src/render/fx/words';
import { LANDING as THUMP } from '../../src/audio/director';
import { runJob } from '../../src/audio/render';
import { RALLY_FALL } from '../../src/audio/sfx/world';
import { TOUCHDOWN, WAVE, waveAt } from '../../src/render/rally';
import type { Camera } from '../../src/render/world/camera';
import { Drama } from '../../src/render/world/drama';
import {
  POWERS, RACE_IDS, TURRETS, UNITS, createMatch, hashState, spawnUnit, step,
  type AgeId, type EffectKind, type MatchConfig, type PlayerCommand, type RaceId, type SimEvent, type SimState, type SkillId, type Team,
} from '../../src/sim/index';

/* Les effets tournent ici sans image ni carte graphique : la logique est la même, les planches sont vides. */

const renderer = { screen: { width: 1920, height: 1080 } } as unknown as Renderer;

function match(o: { races?: RaceId[]; size?: number; age?: AgeId; ai?: boolean; seed?: number; mutators?: MatchConfig['mutators'] } = {}): SimState {
  const size = o.size ?? 1;
  const races = o.races ?? ['humans', 'undead'];
  return createMatch({
    mode: 'skirmish', seed: o.seed ?? 3, pace: 'fast', map: 'canyon', mutators: o.mutators ?? [], startAge: o.age ?? 0, maxAge: 5, missionId: null,
    players: Array.from({ length: size * 2 }, (_, i) => ({
      name: `J${i}`, title: '', team: (i < size ? 0 : 1) as Team, slot: i % size, race: races[i % races.length]!, color: i,
      controller: o.ai ? ({ kind: 'ai', difficulty: 'hard', personality: 'balanced' } as const) : ({ kind: 'human' } as const),
    })),
  });
}

interface Bench {
  layer: FxLayer;
  calls: { shakes: number[]; slowmos: number; flashes: number };
  /** Un tick de simulation affiché en trois images. */
  show(events: readonly SimEvent[]): void;
  idle(seconds: number): void;
  sprites(): number;
  words(): number;
}

async function bench(s: SimState, settings: Partial<Settings> = {}): Promise<Bench> {
  seedFx(1);
  const layer = createFxLayer(renderer, { ...DEFAULT_SETTINGS, ...settings });
  await layer.ready;
  const calls = { shakes: [] as number[], slowmos: 0, flashes: 0 };
  const host: FxHost = {
    unitView: () => null,
    unitPos: (id) => {
      const u = s.units.find((o) => o.id === id);
      return u ? { x: u.x, y: u.y, z: u.z } : null;
    },
    shake: (p) => void calls.shakes.push(p),
    slowmo: () => void calls.slowmos++,
    flash: () => void calls.flashes++,
    playerColor: () => '#22b8ff',
    me: 0,
  };
  const count = (c: Container): number => c.children.reduce((n, k) => n + (k.children.length > 0 || k.label === 'chiffre' ? count(k as Container) : k.label === 'Sprite' ? 1 : 0), 0);
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) layer.update(1 / 60, (i % 3) / 3);
  };
  return {
    layer, calls,
    show: (events) => {
      layer.onEvents(s, events, host);
      frames(3);
    },
    idle: (seconds) => {
      for (let i = 0; i < seconds * 20; i++) {
        s.tick++;
        layer.onEvents(s, [], host);
        frames(3);
      }
    },
    sprites: () => count(layer.back) + count(layer.front),
    words: () => layer.signs!.children.find((c) => c.label === 'talk')!.children.length,
  };
}

describe('souffleur des onomatopées', () => {
  it('laisse passer un grand moment même quand la réserve est vide', () => {
    const p = new Prompter();
    let said = 0;
    for (let i = 0; i < 30; i++) if (p.allow(i % 2 ? 'bam' : 'paf', i * 400, 0.4)) said++;
    expect(said).toBeLessThanOrEqual(2);
    expect(p.allow('ko', 99999, 3)).toBe(true);
  });

  it('ne pose pas deux mots au même endroit, sauf si le second compte bien plus', () => {
    const p = new Prompter();
    expect(p.allow('bam', 100, 1)).toBe(true);
    expect(p.allow('paf', 160, 1)).toBe(false);
    expect(p.allow('crit', 160, 2.4)).toBe(true);
  });

  it('s’écarte des chiffres, y compris de ceux qui arrivent après lui', () => {
    seedFx(5);
    const bits = new Bits();
    const sheets = new Sheets();
    const n = new Numbers(bits.signs, () => sheets);
    const w = new Words(bits, () => sheets, () => DEFAULT_SETTINGS, (x, y, half, tall) => n.clearance(x, y, half, tall));
    const word = (): { x: number; y: number; w: number; h: number } => {
      const o = bits.layer('talk').children[0]!;
      return { x: o.x, y: o.y, w: 60 * Math.abs(o.scale.x) * 0.92, h: 60 * o.scale.y * 0.46 };
    };
    const frame = (k: number): void => {
      for (let i = 0; i < k; i++) {
        w.update(1 / 60);
        n.update(1 / 60, true);
        bits.update(1 / 60, () => null);
      }
    };
    const hidden = (): boolean => {
      const m = word();
      return n.root.children.some((l) => Math.abs(l.x - m.x) < m.w / 2 && Math.abs(l.y - m.y) < m.h / 2);
    };
    for (let i = 0; i < 3; i++) n.add(i, 'hit', 200, i * 30, -20, 0.4);
    w.say('boum', 0, -20, 3);
    frame(8);
    expect(hidden()).toBe(false);
    const { x, y } = word();
    n.add(9, 'crit', 480, x, y + 20, 0.6);
    frame(12);
    expect(hidden()).toBe(false);
  });

  it('retrouve sa réserve avec le temps', () => {
    const p = new Prompter();
    for (let i = 0; i < 4; i++) p.allow('bam', i * 500, 2);
    expect(p.allow('zap', 9000, 0.5)).toBe(false);
    for (let i = 0; i < 120; i++) p.update(1 / 60);
    expect(p.allow('zap', 9000, 0.5)).toBe(true);
  });
});

describe('étiquettes de dégâts', () => {
  const make = (): Numbers => new Numbers(new Container(), () => new Sheets());

  it('additionne les coups portés à la même cible au lieu de multiplier les étiquettes', () => {
    const n = make();
    for (let i = 0; i < 12; i++) {
      n.add(7, 'hit', 10, 100, 0, 0.1);
      n.update(0.05, false);
    }
    expect(n.count).toBe(1);
    n.add(8, 'hit', 10, 100, 0, 0.1);
    expect(n.count).toBe(2);
  });

  it('n’écrit pas un chiffre sur un autre, même quand les cibles se serrent et que les totaux grossissent', () => {
    // Le hasard décale chaque étiquette : un seul tirage laissait passer un défaut présent une fois sur vingt-cinq.
    for (let seed = 1; seed <= 150; seed++) {
      seedFx(seed * 7919);
      const n = make();
      const hit = (target: number, value: number, wave: number): void => n.add(target, value > 200 ? 'crit' : 'hit', value, 60 * target - wave * 4 * target, (target % 2) * 14, value / 400);
      for (let wave = 0; wave < 6; wave++) {
        for (let target = 0; target < 5; target++) hit(target, 40 + 65 * ((target + wave) % 4), wave);
        for (let i = 0; i < 9; i++) n.update(1 / 60, false);
      }
      for (let i = 0; i < 9; i++) n.update(1 / 60, false);
      expect(n.count).toBe(5);
      const boxes = n.root.children.map((l) => {
        const digits = l.children.filter((d) => d.visible).length;
        return { x: l.x, y: l.y, half: (digits * 18.5 * l.scale.y) / 2, tall: 34 * l.scale.y };
      });
      for (const a of boxes) {
        for (const b of boxes) {
          if (a === b) continue;
          const apart = Math.max(Math.abs(a.x - b.x) / (a.half + b.half), (Math.abs(a.y - b.y) * 2) / (a.tall + b.tall));
          expect(apart, `graine ${seed}`).toBeGreaterThan(0.8);
        }
      }
    }
  });

  it('dit de combien un mot doit monter pour ne cacher aucun chiffre', () => {
    const n = make();
    for (let i = 0; i < 4; i++) n.add(i, 'hit', 120, i * 8, 0, 0.4);
    const [half, tall] = [70, 60];
    const up = n.clearance(10, -40, half, tall);
    expect(up).toBeGreaterThan(0);
    // Une fois monté, il ne gêne plus ; loin de là, il n'a jamais gêné.
    expect(n.clearance(10, -40 - up, half, tall)).toBe(0);
    expect(n.clearance(900, -40, half, tall)).toBe(0);
  });

  it('se vide seule et respecte son plafond', () => {
    const n = make();
    n.max = 10;
    for (let i = 0; i < 80; i++) {
      n.add(i, 'hit', 10, i * 300, 0, 0.3);
      n.update(1e-4, false);
    }
    expect(n.count).toBe(10);
    for (let i = 0; i < 90; i++) n.update(1 / 60, false);
    expect(n.count).toBe(0);
  });

  it('au plus fort de la mêlée, ne garde que quelques chiffres : les plus gros coups, et les critiques en grand', () => {
    const n = make();
    n.busy = 1;
    const weights = Array.from({ length: 60 }, (_, i) => 0.2 + 0.7 * (((i * 37) % 60) / 60));
    weights.forEach((big, i) => {
      n.add(i, 'hit', Math.round(big * 1000), i * 300, 0, big);
      n.update(1e-4, false);
    });
    expect(n.count).toBe(12);
    const shown = n['live'].map((l) => l.value).sort((a, b) => b - a);
    expect(shown).toEqual(weights.map((w) => Math.round(w * 1000)).sort((a, b) => b - a).slice(0, 12));

    // Un petit coup ne chasse personne tant que les gros n'ont pas été lus ; après, il a sa chance.
    n.add(100, 'hit', 210, 0, 0, 0.21);
    expect(n['live'].some((l) => l.key === 100)).toBe(false);
    n.update(0.6, false);
    n.add(100, 'hit', 210, 0, 0, 0.21);
    expect(n['live'].some((l) => l.key === 100)).toBe(true);

    const duo = make();
    duo.busy = 1;
    duo.add(1, 'hit', 500, 0, 0, 0.5);
    duo.add(2, 'crit', 500, 600, 0, 0.5);
    expect(duo['live'][1]!.size).toBeGreaterThan(1.4 * duo['live'][0]!.size);
  });

  it('n’empile pas vingt chiffres pour une seule bombe : les cinq plus gros suffisent', () => {
    const n = make();
    const weights = Array.from({ length: 20 }, (_, i) => 0.2 + 0.03 * ((i * 7) % 20));
    weights.forEach((big, i) => n.add(i, 'hit', Math.round(big * 1000), i * 200, 0, big));
    expect(n['live'].map((l) => l.value).sort((a, b) => b - a)).toEqual(weights.map((w) => Math.round(w * 1000)).sort((a, b) => b - a).slice(0, 5));
    n.update(0.05, false);
    n.add(50, 'hit', 90, 9000, 0, 0.1);
    expect(n.count).toBe(6);
  });

  it('écrit des textes courts, avec un signe pour ce qui n’est pas un dégât', () => {
    expect(tallyText('hit', 41.6)).toBe('42');
    expect(tallyText('crit', 120)).toBe('120!');
    expect(tallyText('heal', 8)).toBe('+8');
    expect(tallyText('hit', 0.6)).toBe('1');
    expect(tallyText('hit', 4e6)).toHaveLength(5);
  });
});

describe('réserve de morceaux', () => {
  const cell = new Sheets().piece.scrapA;
  const nowhere = (): null => null;

  it('ne dépasse jamais son plafond et ne reprend pas un accessoire tenu', () => {
    const b = new Bits();
    b.cap = 50;
    const held = b.add('shot', cell, 0, 0, 1);
    const me = {};
    held.owner = me;
    for (let i = 0; i < 400; i++) b.add('pop', cell, i, 0, 5);
    expect(b.count).toBe(50);
    expect(held.owner).toBe(me);
    expect(held.sprite.parent).not.toBeNull();
  });

  it('ne rend pas à son ancien propriétaire un morceau réemployé ailleurs', () => {
    const b = new Bits();
    const [first, second] = [{}, {}];
    const old = b.add('shot', cell, 0, 0, 1);
    old.owner = first;
    old.end(0.01);
    b.update(0.05, nowhere);
    expect(b.count).toBe(0);
    const again = b.add('decal', cell, 0, 0, 1);
    again.owner = second;
    // La réserve a bien redonné le même objet : seul le propriétaire permet de s'en apercevoir.
    expect(again).toBe(old);
    expect(old.owner).not.toBe(first);
  });

  it('laisse les chutes par terre un moment, dans la limite prévue', () => {
    const b = new Bits();
    b.litterCap = 8;
    for (let i = 0; i < 40; i++) {
      const s = b.add('pop', cell, i, 0, 9);
      s.g = 900;
      s.floor = 20;
      s.rest = 3;
    }
    for (let i = 0; i < 60; i++) b.update(1 / 60, nowhere);
    expect(b.layer('litter').children.length).toBeLessThanOrEqual(8);
    expect(b.layer('litter').children.length).toBeGreaterThan(0);
    for (let i = 0; i < 300; i++) b.update(1 / 60, nowhere);
    expect(b.count).toBe(0);
  });

  it('aplatit une chute posée, n’y touche plus tant qu’elle repose, puis la fait partir', () => {
    const b = new Bits();
    const s = b.add('pop', cell, 0, 0, 9);
    s.g = 900;
    s.floor = 20;
    s.rest = 2;
    s.out = 0.3;
    const high = s.size * s.sy;
    for (let i = 0; i < 30; i++) b.update(1 / 60, nowhere);
    const flat = s.sprite.scale.y;
    expect(s.sprite.y).toBe(20);
    expect(flat).toBeCloseTo(high * 0.68 * cell.s);
    const still = s.sprite.scale.set.bind(s.sprite.scale);
    let moved = 0;
    s.sprite.scale.set = (...a) => (moved++, still(...a));
    for (let i = 0; i < 60; i++) b.update(1 / 60, nowhere);
    expect(moved).toBe(0);
    while (s.life - s.age > 0.1) b.update(1 / 60, nowhere);
    expect(s.sprite.scale.y).toBeLessThan(flat * 0.8);
  });
});

it('estime la fraction de tick quand le moteur ne la donne pas', () => {
  const k = new TickClock();
  expect(k.advance(0.025, undefined)).toBeCloseTo(0.5);
  expect(k.advance(0.01, 0.9)).toBe(0.9);
  // Partie jouée quatre fois plus vite : l'estimation suit.
  for (let i = 0; i < 40; i++) {
    k.advance(0.0125, undefined);
    k.beat();
  }
  expect(k.advance(0.00625, undefined)).toBeCloseTo(0.5, 1);
});

describe('données', () => {
  it('donne une allure à toutes les armes du jeu', () => {
    const used = new Set<string>();
    for (const u of Object.values(UNITS)) {
      used.add(u.weapon.fx);
      if (u.melee) used.add(u.melee.fx);
      for (const k of [...u.skills, ...(u.technique ? [u.technique] : [])]) if ('fx' in k) used.add(k.fx);
    }
    for (const list of Object.values(TURRETS)) for (const t of list) used.add(t.weapon.fx);
    for (const fx of used) expect(LOOKS, fx).toHaveProperty(fx);
  });

  it('écrit chaque pancarte dans les deux langues, avec l’espace insécable du français', () => {
    for (const [id, t] of Object.entries(SIGNS)) {
      expect(t.fr.length * t.en.length, id).toBeGreaterThan(0);
      expect(t.fr, id).not.toMatch(/ !/);
      expect(t.en, id).not.toMatch(/[\u00a0 ]!/);
    }
  });

  it('reconnaît un pouvoir à son impact, quel que soit le nom que la simulation lui donne', () => {
    for (const race of RACE_IDS) {
      for (const [slot, def] of POWERS[race].entries()) {
        const s = match({ races: [race, 'humans'], age: 3 });
        s.players[0]!.gold = 1e6;
        const names = new Set<string>();
        const cast = step(s, [{ player: 0, cmd: { k: 'power', slot: slot as 0 | 1 | 2, x: s.width / 2 } }]);
        expect(cast.some((e) => e.k === 'power'), def.id).toBe(true);
        for (let i = 0; i < 80; i++) for (const e of step(s)) if (e.k === 'powerHit') names.add(e.power);
        expect(names.size, def.id).toBeGreaterThan(0);
        for (const n of names) expect(actOf(n), `${def.id} -> ${n}`).toBe(actOf(def.id));
      }
    }
  });
});

it('fait atterrir les vedettes en même temps à l’image et au son', () => {
  expect(LANDING).toEqual(THUMP);
});

it('fait tomber une base en même temps à l’image et au son : une seule grosse explosion, pas deux', () => {
  const drama = new Drama({ still: false } as Camera);
  drama.slowmo(...LAST_SLOW);
  let real = 0;
  for (let seen = 0; seen < LAST_BLAST; real += 1 / 60) seen += drama.update(1 / 60) / 60;
  const job = runJob({ k: 'sound', id: 'base.down', variant: 0 });
  let r = job.next();
  while (!r.done) r = job.next();
  expect(Math.abs(r.value.apex - real)).toBeLessThan(0.08);
});

describe('couche complète', () => {
  it('rejoue une vraie bataille sans erreur, sans toucher à la simulation, puis se vide', async () => {
    const o = { size: 3, races: ['humans', 'reptiles', 'machines', 'undead', 'humans', 'undead'] as RaceId[], ai: true, seed: 7 };
    const s = match(o);
    const alone = match(o);
    const b = await bench(s);
    let most = 0;
    let spent = 0;
    for (let t = 0; t < 4200; t++) {
      const events = step(s);
      step(alone);
      // Les premières minutes sont calmes : on ne filme que la suite.
      if (t < 1800) continue;
      const start = performance.now();
      b.show(events);
      spent += performance.now() - start;
      if (t % 20 === 0) most = Math.max(most, b.sprites());
    }
    expect(hashState(s)).toBe(hashState(alone));
    expect(most).toBeGreaterThan(60);
    // 800 morceaux, plus 36 étiquettes de 7 chiffres.
    expect(most).toBeLessThan(800 + 36 * 7 + 1);
    // Trois images par tick. Budget très large : la machine de test est partagée.
    expect(spent / (2400 * 3)).toBeLessThan(6);
    b.layer.clear();
    expect(b.sprites()).toBe(0);
  });

  it('ne laisse aucun accessoire en scène après un pouvoir, à chaque âge', async () => {
    for (const race of RACE_IDS) {
      for (const slot of [0, 1, 2] as const) {
        for (const age of (slot === 0 ? [0, 1, 2, 3, 4, 5] : [3]) as AgeId[]) {
          const s = match({ races: [race, 'humans'], age });
          for (let i = 0; i < 4; i++) spawnUnit(s, s.players[1]!, 'humans_0_melee', { x: s.width / 2 + i * 40, act: 'walk' }).stats.speed = 0;
          const b = await bench(s);
          b.show(step(s, [{ player: 0, cmd: { k: 'power', slot, x: s.width / 2 } }]));
          let most = 0;
          for (let i = 0; i < 90; i++) {
            b.show(step(s));
            most = Math.max(most, b.sprites());
          }
          const name = `${race} ${slot} âge ${age}`;
          expect(most, name).toBeGreaterThan(8);
          s.units.length = s.zones.length = s.projectiles.length = s.scheduled.length = 0;
          b.idle(16);
          expect(b.sprites(), name).toBe(0);
        }
      }
    }
  });

  it('fait disparaître chaque rocher à son impact, même quand deux alliés frappent en même temps', async () => {
    const s = match({ size: 2, races: ['humans', 'humans', 'undead', 'undead'], age: 2 });
    const b = await bench(s);
    const falling = (): number => b.layer.front.children.find((c) => c.label === 'shot')!.children.length;
    const cast = (player: number, x: number): { player: number; cmd: PlayerCommand } => ({ player, cmd: { k: 'power', slot: 0, x } });
    b.show(step(s, [cast(0, s.width / 2), cast(1, s.width / 2 + 60)]));
    let most = 0;
    for (let i = 0; i < 70; i++) {
      b.show(step(s));
      most = Math.max(most, falling());
      // Un rocher dont l'impact est passé restait planté par terre jusqu'à la fin du pouvoir.
      expect(falling(), `tick ${i}`).toBeLessThanOrEqual(s.scheduled.filter((e) => e.k === 'strike').length);
    }
    expect(most).toBeGreaterThan(2);
  });

  it('montre chaque compétence et chaque état, puis range tout', async () => {
    const skills: SkillId[] = [
      'charge', 'bash', 'cleave', 'leap', 'volley', 'aimed', 'grenade', 'heal', 'repair', 'warcry', 'taunt', 'flame', 'net', 'summon', 'barrier', 'emp',
      'smoke', 'execute', 'drain', 'raise', 'cloud', 'barrage', 'blink', 'mark', 'overcharge',
    ];
    const s = match();
    const a = spawnUnit(s, s.players[0]!, 'humans_2_melee', { x: 1800, act: 'walk' });
    const foe = spawnUnit(s, s.players[1]!, 'undead_1_giant', { x: 1900, act: 'walk' });
    a.tk = 1;
    a.tid = foe.id;
    const b = await bench(s);
    for (const skill of skills) {
      b.show([{ k: 'skill', unit: a.id, skill, x: a.x, y: a.y, tx: foe.x, ty: foe.y, r: 90 }]);
      expect(b.sprites(), skill).toBeGreaterThan(0);
      b.idle(4);
      expect(b.sprites(), skill).toBe(0);
    }
    for (const k of ['stun', 'root', 'burn', 'poison', 'mark', 'invuln', 'fear', 'taunted', 'bleed', 'evade', 'haste', 'might', 'regen'] as EffectKind[]) {
      foe.fx.push({ k, t: 40, p: 1, src: 0, sid: a.id });
      b.show([{ k: 'effect', unit: foe.id, effect: k }]);
      b.idle(1);
      foe.fx.length = 0;
      b.idle(12);
      expect(b.sprites(), k).toBe(0);
    }
  });

  it('respecte les réglages du joueur', async () => {
    const play = async (settings: Partial<Settings>): Promise<{ b: Bench; words: number; tints: Set<number> }> => {
      const s = match();
      const u = spawnUnit(s, s.players[1]!, 'humans_1_heavy', { x: 1900, act: 'walk' });
      const b = await bench(s, settings);
      b.show([
        { k: 'hit', x: u.x, y: u.y, z: 40, src: -1, dst: u.id, dstKind: 1, dmg: u.maxHp, type: 'slash', fx: 'sword', crit: true, lethal: true, dir: 1, eff: 1 },
        { k: 'death', unit: u.id, def: u.def, owner: 1, team: 1, x: u.x, y: u.y, z: 0, level: 1, type: 'slash', fx: 'sword', dir: 1, face: -1, power: 2, crit: true, killer: 0 },
      ]);
      const tints = new Set<number>();
      const walk = (c: Container): void => void c.children.forEach((k) => (tints.add((k as { tint?: number }).tint ?? 0), walk(k as Container)));
      walk(b.layer.front);
      return { b, words: b.words(), tints };
    };
    const RED = 0xd9342b;
    const all = await play({});
    expect(all.words).toBeGreaterThan(0);
    expect(all.tints.has(RED)).toBe(true);
    expect((await play({ onomatopoeia: false })).words).toBe(0);
    // Sans sang, rien ne tombe non plus dans la couleur de la victime : ce serait du rouge pour la moitié des joueurs.
    const TEAM = 0x22b8ff;
    expect(all.tints.has(TEAM)).toBe(true);
    for (const gore of [0, 1] as const) {
      const { tints } = await play({ gore });
      expect(tints.has(RED), `sang ${gore}`).toBe(false);
      expect(tints.has(TEAM), `sang ${gore}`).toBe(false);
    }
    const still = await play({ shake: 0 });
    expect(still.b.calls.shakes).toHaveLength(0);
    const quiet = await play({ quality: 'low' });
    expect(quiet.b.sprites()).toBeLessThan(all.b.sprites());
  });

  it('n’agite rien quand le système demande moins de mouvement, dès le premier choc', async () => {
    const real = globalThis.matchMedia;
    globalThis.matchMedia = (() => ({ matches: true })) as unknown as typeof matchMedia;
    try {
      const s = match();
      const g = spawnUnit(s, s.players[1]!, 'humans_0_giant', { x: 1900, act: 'walk' });
      const b = await bench(s);
      b.show([
        { k: 'hit', x: g.x, y: g.y, z: 40, src: -1, dst: g.id, dstKind: 1, dmg: g.maxHp, type: 'blunt', fx: 'hammer', crit: true, lethal: true, dir: 1, eff: 1 },
        { k: 'death', unit: g.id, def: g.def, owner: 1, team: 1, x: g.x, y: g.y, z: 0, level: 1, type: 'blunt', fx: 'hammer', dir: 1, face: -1, power: 2, crit: true, killer: 0 },
        { k: 'blast', x: g.x, y: g.y, r: 140, fx: 'shell', type: 'explosive', team: 0 },
        { k: 'suddenDeath' },
      ]);
      expect(b.calls).toEqual({ shakes: [], slowmos: 0, flashes: 0 });
      expect(b.sprites()).toBeGreaterThan(5);
    } finally {
      globalThis.matchMedia = real;
    }
  });

  it('met en scène un sursaut d’un bloc : une onde vers l’ennemi, un cri, ni explosion ni chiffre par victime', async () => {
    const siege = async (player: 0 | 1, settings: Partial<Settings> = {}): Promise<{ b: Bench; xs: number[]; gate: number }> => {
      const s = match();
      const { gate } = s.players[player]!.base;
      const dir = player ? -1 : 1;
      const foes = Array.from({ length: 12 }, (_, i) => spawnUnit(s, s.players[1 - player]!, 'humans_1_melee', { x: gate + dir * (20 + i * 30), act: 'walk' }));
      s.players[player]!.base.rallies = 1;
      const b = await bench(s, settings);
      b.show([
        { k: 'rally', player, x: gate, r: 420 },
        { k: 'blast', x: gate, y: 65, r: 420, fx: 'stomp', type: 'blunt', team: player },
        ...foes.map((u): SimEvent => ({ k: 'hit', x: u.x, y: u.y, z: 40, src: -1, dst: u.id, dstKind: 1, dmg: 30, type: 'blunt', fx: 'stomp', crit: false, lethal: false, dir, eff: 0, by: 'power' })),
      ]);
      b.idle(WAVE);
      const teeth = b.layer.front.children.find((c) => c.label === 'air')!.children;
      return { b, xs: teeth.map((t) => (t.x - gate) * dir), gate };
    };
    for (const player of [0, 1] as const) {
      const { b, xs } = await siege(player);
      expect(Math.max(...xs), `camp ${player}`).toBeGreaterThan(330);
      // De l'autre côté, il y a le bâtiment : l'onde n'y va presque pas.
      expect(Math.min(...xs), `camp ${player}`).toBeGreaterThan(-300);
      expect(b.words()).toBe(1);
      expect(b.layer.signs!.children.find((c) => c.label === 'chiffres')!.children).toHaveLength(0);
      expect(b.calls.shakes.length).toBeGreaterThan(0);
      b.idle(12);
      expect(b.sprites()).toBe(0);
    }
    expect((await siege(0, { onomatopoeia: false })).b.words()).toBe(0);
    expect((await siege(0, { shake: 0 })).b.calls.shakes).toHaveLength(0);
  });

  it('accorde le bond du bâtiment, l’onde et le bruitage', () => {
    expect(RALLY_FALL).toBe(TOUCHDOWN);
    expect(waveAt(0)).toBe(0);
    expect(waveAt(1)).toBeCloseTo(WAVE);
    expect(waveAt(0.3)).toBeLessThan(waveAt(0.6));
    // Le bâtiment retombe après le passage de l'onde : deux chocs, pas un.
    expect(TOUCHDOWN).toBeGreaterThan(WAVE);
  });

  it('ne traite pas une base qui s’effrite comme une base qu’on frappe', async () => {
    const s = match();
    const { gate, maxHp } = s.players[0]!.base;
    const b = await bench(s);
    for (let i = 0; i < 10; i++) b.show([{ k: 'hit', x: gate, y: 65, z: 90, src: -1, dst: 0, dstKind: 3, dmg: maxHp * 0.01, type: 'blunt', fx: 'stomp', crit: false, lethal: false, dir: -1, eff: 0, by: 'crumble' }]);
    expect(b.sprites()).toBe(0);
    expect(b.layer.signs!.children.find((c) => c.label === 'chiffres')!.children).toHaveLength(0);
    expect(b.calls.shakes).toHaveLength(0);
  });

  it('survit à une reprise en cours de partie : état remplacé, événements sans passé', async () => {
    const s = match({ size: 2, races: ['machines', 'reptiles'], ai: true, seed: 11, age: 4 });
    const b = await bench(s);
    for (let t = 0; t < 900; t++) {
      const events = step(s);
      // On ne montre qu'un tick sur trois : tirs, zones et pouvoirs apparaissent en plein milieu.
      if (t % 3 === 0) b.show(events);
    }
    b.layer.clear();
    expect(b.sprites()).toBe(0);
  });
});
