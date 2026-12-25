import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { settings } from '../../src/app/store';
import { gathering, hintFor, waits, type HintId } from '../../src/ui/hud/advice';
import { LAST_ACT, decayOf } from '../../src/ui/hud/decay';
import { lasting, whyNot } from '../../src/ui/hud/format';
import { Tremor } from '../../src/ui/hud/tremor';
import {
  DIFFICULTIES, MISSIONS, MUSTER_GROWTH, MUSTER_SIZE, MUSTER_TIME, PACE, RACES, RACE_IDS, RALLY_RADIUS, TECHS, TICK_RATE, WALL_TIME, WEAR_END, WEAR_START,
  check, createMatch, dirOf, duel, headless, incomePerSec, spawnUnit, step, wearOf,
  type PlayerCommand, type SimEvent, type SimState, type TechDef, type TechFlag,
} from './hud-harness';

/* L'interface raconte les règles : ces essais comparent ce qu'elle dit à ce que fait la vraie simulation. */

const speak = (lang: 'fr' | 'en'): void => {
  settings.value = { ...settings.value, lang };
};
beforeAll(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
afterEach(() => speak('fr'));

const run = (s: SimState, seconds: number): void => {
  for (let i = 0; i < seconds * TICK_RATE; i++) step(s, []);
};

describe('mur refusé', () => {
  const wall: PlayerCommand = { k: 'upgradeWall' };
  const refusal = (s: SimState): string => {
    const p = s.players[0]!;
    const no = check(s, p, wall);
    return no ? whyNot(s, p, wall, no).replaceAll('\u00a0', ' ') : '';
  };

  it('dit combien de temps durent encore les travaux, puis laisse reconstruire', () => {
    const s = createMatch(duel());
    s.players[0]!.gold = 1e5;
    expect(refusal(s)).toBe('');
    step(s, [{ player: 0, cmd: wall }]);
    expect(refusal(s)).toBe(`Mur en travaux : encore ${WALL_TIME} s`);
    run(s, WALL_TIME + 0.1);
    expect(refusal(s)).toBe('');
  });

  it('accuse les ennemis quand ce sont eux qui empêchent de construire, ou de finir', () => {
    const s = createMatch(duel());
    const p = s.players[0]!;
    p.gold = 1e5;
    const raid = (): unknown => spawnUnit(s, s.players[1]!, 'undead_0_melee', { x: p.base.gate + dirOf(p.team) * 150, act: 'walk' });
    raid();
    expect(refusal(s)).toBe('Ennemis devant la porte : les maçons refusent de sortir');
    speak('en');
    expect(refusal(s)).toMatch(/^Enemies at the gate/);
    speak('fr');
    s.units = [];
    step(s, [{ player: 0, cmd: wall }]);
    raid();
    expect(refusal(s)).toBe('Travaux à l’arrêt : l’ennemi est au pied du mur');
  });
});

it('explique pourquoi la mine est interdite là où elle ne rapporte rien', () => {
  const dry = MISSIONS.filter((m) => m.mods?.some((d) => d.stat === 'goldMine' && d.value === 0));
  expect(dry.map((m) => m.order)).toEqual([7]);
  const s = createMatch({ ...duel(), mode: 'campaign', missionId: dry[0]!.id, players: duel().players.slice(0, 1) });
  const p = s.players[0]!;
  p.gold = 1e5;
  expect(check(s, p, { k: 'upgradeMine' })).toBe('mutator');
  expect(whyNot(s, p, { k: 'upgradeMine' }, 'mutator')).toMatch(/dans cette mission/);
  expect(incomePerSec(p)).toBe(0);
});

describe('sursaut d\'une base', () => {
  const rally = (player: number): SimEvent => ({ k: 'rally', player, x: 0, r: RALLY_RADIUS });
  const said = (me: number, player: number): string[] => {
    const { hud, emit } = headless(createMatch(duel({}, ['humans', 'undead'], 2)), me);
    emit(rally(player));
    return hud.notes.value.map((n) => `${n.tone} ${n.text.replaceAll('\u00a0', ' ')} ${n.sub}`);
  };
  it('prévient tout le monde, et dit de quelle base il s\'agit', () => {
    expect(said(0, 0)[0]).toMatch(/^good Ta base se rebiffe ! .*or trouvé/);
    expect(said(0, 1)[0]).toMatch(/^good La base de J1 se rebiffe !/);
    expect(said(0, 2)[0]).toMatch(/^bad La base de J2 se rebiffe ! Nos troupes/);
    // Un spectateur n'a pas de troupes.
    expect(said(-1, 2)[0]).not.toMatch(/Nos troupes/);
  });
  it('se déclenche pour de vrai dans une partie, et mène à la bonne porte d\'un clic', () => {
    const { hud, state, emit, camera } = headless();
    const foe = state.players[1]!;
    foe.base.hp = foe.base.maxHp * 0.6 + 1;
    spawnUnit(state, state.players[0]!, 'humans_0_heavy', { x: foe.base.gate - 60, act: 'walk' });
    for (let i = 0; i < 200 && !hud.notes.value.some((n) => n.key === 'rally1'); i++) emit(...step(state, []));
    const note = hud.notes.value.find((n) => n.key === 'rally1')!;
    hud.goTo(note.go!);
    expect(camera.x).toBe(hud.homeX(1));
  });
});

describe('usure et mort subite', () => {
  const at = (share: number, over = {}): SimState => {
    const s = createMatch(duel(over));
    s.tick = Math.round(PACE[s.config.pace].suddenDeath * TICK_RATE * share);
    return s;
  };
  it('lit le multiplicateur de la simulation, à tous les rythmes', () => {
    for (const pace of ['fast', 'normal', 'epic'] as const) {
      expect(decayOf(at(0, { pace }))).toMatchObject({ wear: WEAR_START, share: 0 });
      expect(decayOf(at(1, { pace }))!.wear).toBeCloseTo(WEAR_END);
      const half = at(0.5, { pace });
      expect(decayOf(half)!.wear).toBe(wearOf(half));
    }
  });
  it('se tait hors escarmouche', () => {
    const solo = duel().players.slice(0, 1);
    expect(decayOf(createMatch({ ...duel(), mode: 'survival', players: solo }))).toBeNull();
    expect(decayOf(createMatch({ ...duel(), mode: 'campaign', missionId: 'humans_2', players: solo }))).toBeNull();
  });
  it('prévient une seule fois que la fin approche, et jamais celui qui arrive au milieu', () => {
    const { hud, state } = headless(at(LAST_ACT - 0.01));
    const late = (): number => hud.notes.value.filter((n) => n.key === 'late').length;
    hud.refresh();
    expect(late()).toBe(0);
    state.tick = at(LAST_ACT + 0.01).tick;
    hud.refresh();
    expect(late()).toBe(1);
    expect(hud.notes.value[0]!.sub!.replaceAll('\u00a0', ' ')).toMatch(/×6,\d.*Mort subite à 22:00/);
    hud.dismiss(hud.notes.value[0]!.id);
    hud.refresh();
    expect(late()).toBe(0);
    const guest = headless(at(0.9)).hud;
    guest.refresh();
    expect(guest.notes.value).toHaveLength(0);
  });
  it('ne crie pas à l\'attaque quand la base s\'effrite toute seule', () => {
    const { hud, camera, emit } = headless();
    camera.x += 4000;
    const hit: SimEvent = { k: 'hit', x: 0, y: 0, z: 0, src: -1, dst: 0, dstKind: 3, dmg: 80, type: 'blunt', fx: 'stomp', crit: false, lethal: false, dir: 1, eff: 0, by: 'crumble' };
    emit(hit);
    expect(hud.notes.value).toHaveLength(0);
    emit({ ...hit, src: 1, by: 'power' });
    expect(hud.notes.value.map((n) => n.key)).toEqual(['attack']);
  });
});

describe('rassemblement devant la porte', () => {
  const buy = (s: SimState, n: number): void => {
    s.players[0]!.gold = 1e5;
    for (let i = 0; i < n; i++) step(s, [{ player: 0, cmd: { k: 'train', role: 'melee' } }]);
  };
  /** Secondes d'attente avant le départ, une fois la première troupe en place. */
  const wait = (s: SimState): number => {
    const p = s.players[0]!;
    for (let i = 0; i < 600 && !gathering(s, p); i++) step(s, []);
    const from = s.tick;
    while (gathering(s, p) && s.tick < from + 1000) step(s, []);
    return (s.tick - from) / TICK_RATE;
  };
  it('annonce le bon effectif et le bon délai', () => {
    const alone = createMatch(duel());
    buy(alone, 1);
    expect(gathering(alone, alone.players[0]!)).toBeNull();
    expect(wait(alone)).toBeCloseTo(MUSTER_TIME, 0);
    const band = createMatch(duel());
    buy(band, 7);
    while (!gathering(band, band.players[0]!)) step(band, []);
    const { n } = gathering(band, band.players[0]!)!;
    let gathered = 0;
    while (gathering(band, band.players[0]!)) {
      gathered = Math.max(gathered, band.units.filter((u) => waits(band, u)).length);
      step(band, []);
    }
    // Le compte y est : elles partent aussitôt, sans attendre les deux dernières.
    expect(gathered).toBe(n);
  });
  it('compte tout le camp et l\'âge de la base de devant', () => {
    const s = createMatch(duel({ startAge: 2 }, ['humans', 'undead'], 3));
    buy(s, 1);
    while (!gathering(s, s.players[0]!)) step(s, []);
    expect(gathering(s, s.players[0]!)!.n).toBe((MUSTER_SIZE + MUSTER_GROWTH * 2) * 3);
  });
  it('ne parle pas de rassemblement face à un portail, ni quand l\'ennemi est à la porte', () => {
    const wild = createMatch({ ...duel(), mode: 'survival', players: duel().players.slice(0, 1) });
    buy(wild, 2);
    for (let i = 0; i < 400; i++) {
      step(wild, []);
      expect(gathering(wild, wild.players[0]!)).toBeNull();
    }
    const s = createMatch(duel());
    buy(s, 1);
    while (!gathering(s, s.players[0]!)) step(s, []);
    spawnUnit(s, s.players[1]!, 'undead_0_heavy', { x: s.players[0]!.base.gate + 500, act: 'walk' });
    expect(gathering(s, s.players[0]!)).toBeNull();
  });
  it('s\'explique dans une bulle, une seule fois', () => {
    const s = createMatch(duel());
    buy(s, 1);
    while (!gathering(s, s.players[0]!)) step(s, []);
    expect(hintFor(s, s.players[0]!, new Set<HintId>(['train']))).toBe('muster');
    expect(hintFor(s, s.players[0]!, new Set<HintId>(['train', 'muster', 'mine']))).toBeNull();
  });
});

describe('conseils de circonstance', () => {
  const all: HintId[] = ['train', 'muster', 'camera', 'mine', 'power', 'tech', 'turret', 'role', 'tips'];
  it('dit d\'épargner quand l\'expérience est au complet mais que l\'or manque', () => {
    const s = createMatch(duel());
    const p = s.players[0]!;
    s.tick = 200 * TICK_RATE;
    p.xp = 5000;
    p.gold = 10;
    expect(hintFor(s, p, new Set(all))).toBe('save');
    p.gold = 5000;
    expect(hintFor(s, p, new Set([...all, 'save']))).toBe('evolve');
    // Qui a déjà changé d'âge a compris comment ça marche.
    p.gold = 10;
    expect(hintFor(s, p, new Set([...all, 'evolve']))).toBeNull();
  });
  it('explique les bases coriaces au premier siège, tant qu\'elles le sont', () => {
    const s = createMatch(duel());
    const [p, foe] = [s.players[0]!, s.players[1]!];
    s.tick = 120 * TICK_RATE;
    p.gold = 0;
    foe.base.calm = 5;
    expect(hintFor(s, p, new Set(all))).toBeNull();
    foe.base.hp *= 0.99;
    expect(hintFor(s, p, new Set(all))).toBe('wear');
    s.tick = 900 * TICK_RATE;
    expect(decayOf(s)!.wear).toBeGreaterThan(1);
    expect(hintFor(s, p, new Set(all))).toBeNull();
  });
});

describe('secousses', () => {
  /** Un siège qui grignote la base quatre fois par seconde : ampleur de chaque secousse, avec son instant. */
  const siege = (share: number, ms: number, t = new Tremor()): { at: number; px: number }[] => {
    const list: { at: number; px: number }[] = [];
    for (let at = 0; at < ms; at += 250) {
      const px = t.take(share, at);
      if (px > 0) list.push({ at, px });
    }
    return list;
  };
  it('sursaute aux premiers coups, puis se calme pendant un long siège', () => {
    const list = siege(0.002, 30_000);
    const first = list.filter((q) => q.at < 2000).length;
    const last = list.filter((q) => q.at >= 28_000).length;
    expect(first).toBeGreaterThanOrEqual(4);
    expect(last).toBeLessThanOrEqual(first / 2);
  });
  it('se réveille pour un gros coup, et oublie après un moment de calme', () => {
    const t = new Tremor();
    siege(0.002, 30_000, t);
    expect(t.take(0.05, 30_260)).toBeGreaterThan(10);
    const fresh = new Tremor().take(0.002, 0);
    expect(t.take(0.002, 60_000)).toBeCloseTo(fresh, 5);
  });
});

it('écrit les durées des règles comme on les dit', () => {
  expect([6, 60, 210].map((s) => lasting(s).replaceAll('\u00a0', ' '))).toEqual(['6 s', '1 min', '3 min 30 s']);
});

/* ───────────────────────── Nombres écrits dans les données ───────────────────────── */

const numbers = (text: string): number[] => [...text.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(',', '.')));

describe('textes des technologies', () => {
  /** Nombres que la simulation applique pour chaque capacité, en clair : fight.ts, economy.ts, state.ts et units.ts. */
  const FLAGS: Partial<Record<TechFlag, number[]>> = {
    startLevel2: [2], wallThorns: [40], baseShield: [12], extraUnit: [12], bayonet: [15], lastSquare: [50, 25], killHeal: [12], tailDrop: [20], twins: [10],
    coreOverload: [25], reactiveArmor: [30], faraday: [15], recycle: [20], graveBreath: [8], boneArmor: [60],
  };
  /** Ce qui se dit en toutes lettres, ou pas du tout : pénétration doublée, recherches deux fois moins chères, un socle, réparation lente. */
  const WORDED = new Set(['pen2', 'turretPen2', 'researchCost0.5', 'researchTime0.5', 'sockets1', 'baseRegen0.004']);
  const WHOLE = new Set(['popCap', 'sockets']);
  const expected = (t: TechDef): number[] => [
    ...t.mods.filter((m) => !WORDED.has(m.stat + m.value)).map((m) => (WHOLE.has(m.stat) ? m.value : Math.abs(m.op === 'mul' ? m.value - 1 : m.value) * 100)),
    ...(t.flags ?? []).flatMap((f) => FLAGS[f] ?? []),
  ].map((n) => Math.round(n * 10) / 10);

  it('donnent exactement les nombres appliqués, en français comme en anglais', () => {
    for (const t of TECHS) {
      const want = [...new Set(expected(t))].sort((a, b) => a - b);
      for (const l of ['fr', 'en'] as const) expect([...new Set(numbers(t.desc[l]))].sort((a, b) => a - b), `${t.id} : ${t.desc[l]}`).toEqual(want);
    }
  });

  it('tiennent dans leur pièce : deux lignes dans une demi-pièce à 1280x720', () => {
    for (const t of TECHS) {
      expect(t.desc.fr.length, `${t.id} : ${t.desc.fr}`).toBeLessThanOrEqual(t.choice ? 67 : 72);
      expect(t.desc.en.length, `${t.id} : ${t.desc.en}`).toBeLessThanOrEqual(t.choice ? 62 : 72);
      for (const l of ['fr', 'en'] as const) expect(t.desc[l], t.id).toMatch(/\.$/);
    }
  });
});

it('les atouts des peuples citent leurs vrais bonus', () => {
  for (const id of RACE_IDS) {
    const { mods, traits, perks } = RACES[id];
    const known = [...mods.map((m) => Math.abs(m.value - 1)), ...traits.flatMap((k) => Object.values(k).filter((v): v is number => typeof v === 'number'))].map((n) => Math.round(n * 1000) / 10);
    for (const p of perks) for (const l of ['fr', 'en'] as const) for (const n of numbers(p[l])) expect(known, `${id} : ${p[l]}`).toContain(n);
  }
});

it('ne promet de l\'or en plus qu\'au niveau qui en touche vraiment', () => {
  const rich = (difficulty: 'easy' | 'normal' | 'hard' | 'brutal'): number => {
    const c = duel();
    c.players[1]!.controller = { kind: 'ai', difficulty, personality: 'balanced' };
    const s = createMatch(c);
    return Math.round(100 * (incomePerSec(s.players[1]!) / incomePerSec({ ...s.players[1]!, mods: { ...s.players[1]!.mods, goldPassive: 1, goldMine: 1 } }) - 1));
  };
  for (const d of ['easy', 'normal', 'hard', 'brutal'] as const) {
    const said = numbers(DIFFICULTIES[d].desc.fr);
    expect(said, d).toEqual(rich(d) > 0 ? [rich(d)] : []);
    expect(numbers(DIFFICULTIES[d].desc.en), d).toEqual(said);
  }
});

describe('consignes des missions', () => {
  /** « 3 min 30 », « 3:30 », « 2 minutes », « 60 secondes » : en secondes. Les autres nombres restent tels quels. */
  const quantities = (text: string): number[] => {
    const out: number[] = [];
    const rest = text
      .replace(/[A-Z]+\d[A-Z\d]*/g, '') // T0RGN0L3 est un nom, pas un compte
      .replace(/(\d+) min (\d+)|(\d+):(\d\d)/g, (_, a, b, c, d) => (out.push(Number(a ?? c) * 60 + Number(b ?? d)), ''))
      .replace(/(\d+) minutes?/g, (_, a) => (out.push(Number(a) * 60), ''));
    return [...out, ...numbers(rest)];
  };
  /** Tous les nombres d'une fiche, où qu'ils soient. */
  const inside = (x: unknown): number[] => (typeof x === 'number' ? [x] : typeof x === 'object' && x ? Object.values(x).flatMap(inside) : []);
  it('les règles ne citent que des nombres de la fiche', () => {
    for (const m of MISSIONS) {
      const known = inside(m);
      for (const r of m.rules) for (const text of [r.fr, r.en]) for (const q of quantities(text)) expect(known, `${m.id} : ${text}`).toContain(q);
    }
  });
  it('les objectifs demandent bien ce qui est écrit', () => {
    for (const m of MISSIONS) {
      const longest = Math.max(0, ...m.objectives.map((o) => o.deadline ?? 0));
      for (const o of m.objectives) {
        const fails = (!o.fail ? [] : typeof o.fail[0] === 'string' ? [o.fail] : o.fail) as readonly (readonly [string, string, number])[];
        const known = [o.target, o.deadline, longest - (o.deadline ?? longest), ...fails.map((f) => f[2])];
        for (const text of [o.text.fr, o.text.en]) {
          for (const q of quantities(text)) expect(known, `${m.id} ${o.id} : ${text}`).toContain(q);
        }
      }
    }
  });
});
