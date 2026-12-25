import { describe, expect, it } from 'vitest';
import {
  BOSS_EVERY, MISSIONS, MUTATORS, RACE_IDS, TECHS, UNITS, check, createMatch, currentWave, deserialize, getMission, getUnit, hashState, missionObjectives,
  missionStars, refreshPlayer, serialize, spawnUnit, step, techStatus, unitCost, upcomingWave,
  type BaseRole, type CommandEnvelope, type GameMode, type MatchConfig, type MissionDef, type MutatorId, type PlayerCommand, type PlayerState, type RaceId,
  type SimEvent, type SimState,
} from '../../src/sim/index';
import { buildWave } from '../../src/sim/modes/waves';

/* ───────────────────────── Outils ───────────────────────── */

type Brain = 'hard' | 'none';
function config(mode: GameMode, over: Partial<MatchConfig> = {}, players = 1, brain: Brain = 'none', race?: RaceId): MatchConfig {
  return {
    mode, seed: 11, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
    players: Array.from({ length: players }, (_, i) => ({
      name: `J${i}`, title: '', team: 0 as const, slot: i, race: race ?? RACE_IDS[i % 4]!, color: i,
      controller: brain === 'none' ? { kind: 'human' as const } : { kind: 'ai' as const, difficulty: brain, personality: 'balanced' as const },
    })),
    ...over,
  };
}

/** Gèle un objet en profondeur : toute modification lève une erreur. */
function frozen<T>(x: T): T {
  if (x && typeof x === 'object') Object.values(Object.freeze(x)).forEach(frozen);
  return x;
}

/**
 * Joueur d'essai à la bourse sans fond et aux troupes d'élite : il évolue, cherche, entretient une petite armée variée et
 * lance ses pouvoirs. Il prouve qu'une mission peut être gagnée, pas qu'elle est facile.
 */
function captain(s: SimState, p: PlayerState): PlayerCommand[] {
  if (!p.alive) return [];
  p.gold = 1e5;
  p.xp = 1e5;
  if (p.roleLevel.melee < 5) {
    for (const role of Object.keys(p.roleLevel) as BaseRole[]) p.roleLevel[role] = 5;
    refreshPlayer(s, p);
  }
  const wish: PlayerCommand[] = [{ k: 'evolve' }, { k: 'upgradeMine' }, { k: 'train', role: 'champion' }, { k: 'buildTurret', socket: 0, turret: 'gunner' }];
  const tech = TECHS.find((t) => (!t.race || t.race === p.race) && techStatus(p, t) === 'available');
  if (tech) wish.push({ k: 'research', tech: tech.id });
  const roles = ['ranged', 'heavy', 'melee', 'ranged', 'special'] as const;
  const army = s.units.filter((u) => u.owner === p.id).length;
  if (p.queue.length < 4 && army < 20) wish.push({ k: 'train', role: roles[(p.stats.trained + p.queue.length) % 5]! });
  const foe = s.units.find((u) => u.team !== p.team && u.act !== 'spawn');
  if (foe) for (const slot of [0, 1, 2] as const) wish.push({ k: 'power', slot, x: foe.x });
  return wish.filter((cmd) => check(s, p, cmd) === null);
}

interface Run {
  s: SimState;
  ev: SimEvent[];
}
/** Avance jusqu'à la fin, ou jusqu'à `until`. Avec `play`, le capitaine commande les joueurs humains toutes les demi-secondes. */
function run(s: SimState, play: boolean, minutes: number, until: (s: SimState) => boolean = () => false): Run {
  const ev: SimEvent[] = [];
  const end = s.tick + minutes * 1200;
  while (s.winner === null && s.tick < end && !until(s)) {
    const cmds: CommandEnvelope[] = [];
    if (play && s.tick % 10 === 0) for (const p of s.players) if (p.controller.kind === 'human') for (const cmd of captain(s, p)) cmds.push({ player: p.id, cmd });
    for (const e of step(s, cmds)) if (e.k !== 'hit' && e.k !== 'attack') ev.push(e);
  }
  return { s, ev };
}
const of = <K extends SimEvent['k']>(ev: SimEvent[], k: K): Extract<SimEvent, { k: K }>[] => ev.filter((e) => e.k === k) as Extract<SimEvent, { k: K }>[];

/** Même partie, l'une d'une traite, l'autre passée par le JSON : elles doivent rester identiques. */
function survivesReload(s: SimState, seconds: number): void {
  const copy = deserialize(serialize(s));
  expect(copy).toStrictEqual(s); // ni NaN, ni undefined, ni classe
  for (let i = 0; i < seconds * 20; i++) {
    step(s);
    step(copy);
  }
  expect(hashState(copy)).toBe(hashState(s));
  expect(serialize(copy)).toBe(serialize(s));
}

/* ───────────────────────── Survie ───────────────────────── */

describe('survie', () => {
  it('ajoute la horde sans toucher à la configuration reçue, et peut être relancée telle quelle', () => {
    const cfg = frozen(config('survival', {}, 2));
    const s = createMatch(cfg);
    const horde = s.players.at(-1)!;
    expect(s.players.map((p) => p.team)).toEqual([0, 0, 1]);
    expect(horde.controller).toEqual({ kind: 'horde' });
    expect(horde.base.portal).toBeDefined();
    expect(s.survival).toMatchObject({ wave: 0, phase: 'prep', cleared: 0 });
    expect(createMatch(s.config).players).toHaveLength(3);
  });

  it('les vagues grossissent, changent d’âge, de race et de thème, avec un boss toutes les cinq', () => {
    const cfg = config('survival');
    const waves = Array.from({ length: 40 }, (_, i) => buildWave(cfg, i + 1, 1));
    const force = waves.map((w) => (1 + w.fury) ** 2 * w.units.reduce((n, u) => n + u.count * getUnit(u.def).hp * (1 + 0.1 * (u.level - 1)), 0));
    // Par groupes de cinq, boss compris : d'une vague à l'autre, le thème fait varier la force.
    const block = (i: number): number => force.slice(i, i + 5).reduce((a, b) => a + b, 0);
    for (let i = 5; i < waves.length; i += 5) expect(block(i), `vagues ${i + 1} à ${i + 5}`).toBeGreaterThan(block(i - 5) * 1.2);
    for (const w of waves) {
      expect(w.boss !== null, `boss ${w.n}`).toBe(w.n % BOSS_EVERY === 0);
      expect(w.units.reduce((n, u) => n + u.count, 0)).toBeGreaterThan(0);
      expect(w.units.reduce((n, u) => n + u.count, 0)).toBeLessThanOrEqual(45);
      for (const u of w.units) expect(UNITS[u.def], u.def).toBeDefined();
      expect(w.theme.fr && w.theme.en && w.hint.fr && w.hint.en).toBeTruthy();
      if (w.n > 1) expect(w.age).toBeGreaterThanOrEqual(waves[w.n - 2]!.age);
    }
    expect(waves.at(-1)!.age).toBe(5);
    expect(new Set(waves.slice(0, 8).map((w) => w.race)).size).toBe(4);
    expect(new Set(waves.slice(0, 20).map((w) => w.theme.fr)).size).toBeGreaterThan(8);
    expect(new Set(waves.flatMap((w) => w.units.map((u) => getUnit(u.def).role))).size).toBeGreaterThanOrEqual(6);
    // Vétérans, mais pas tout de suite
    expect(waves[3]!.units.every((u) => u.level === 1)).toBe(true);
    expect(waves[24]!.units.some((u) => u.level >= 3)).toBe(true);
    // Plus d'alliés, plus de monde en face
    const size = (allies: number): number => {
      const w = buildWave(cfg, 9, allies);
      return w.units.reduce((n, u) => n + u.count * getUnit(u.def).cost, 0) * (1 + w.fury);
    };
    expect(size(2)).toBeGreaterThan(size(1) * 1.2);
    expect(size(3)).toBeGreaterThan(size(2) * 1.1);
  });

  it('l’aperçu annonce exactement ce qui sort, sans modifier l’état', () => {
    const s = createMatch(config('survival', { seed: 4 }));
    const before = serialize(s);
    const w = upcomingWave(s)!;
    expect(serialize(s)).toBe(before);
    expect(w.n).toBe(1);
    const { ev } = run(s, false, 2, (q) => q.survival!.phase === 'fight' && q.survival!.toSpawn.length === 0);
    const out: Record<string, number> = {};
    for (const e of of(ev, 'spawn')) out[e.def] = (out[e.def] ?? 0) + 1;
    expect(out).toEqual(Object.fromEntries(w.units.map((u) => [u.def, u.count])));
    expect(of(ev, 'wave')).toEqual([{ k: 'wave', n: 1, boss: false }]);
    expect(currentWave(s)!.n).toBe(1);
    expect(upcomingWave(s)!.n).toBe(2);
  });

  it('une vague repoussée paie, puis laisse le temps de souffler ; le boss est annoncé', () => {
    const s = createMatch(config('survival'));
    s.survival!.wave = 3;
    const { ev } = run(s, true, 6, (q) => q.survival!.cleared >= 5);
    expect(s.survival!.cleared).toBe(5);
    expect(of(ev, 'waveClear').map((e) => e.n)).toEqual([4, 5]);
    const pay = of(ev, 'gold').filter((e) => e.why === 'wave').map((e) => e.amount);
    expect(pay).toHaveLength(2);
    expect(pay[1]!).toBeGreaterThan(pay[0]!);
    expect(s.survival!.phase).toBe('prep');
    expect(s.survival!.t).toBeGreaterThan(10 * 20);
    // Le boss : annoncé par la vague, une réplique et un identifiant
    expect(of(ev, 'wave').at(-1)).toEqual({ k: 'wave', n: 5, boss: true });
    const boss = buildWave(s.config, 5, 1).boss!;
    expect(of(ev, 'dialog').at(-1)).toMatchObject({ portrait: boss.def, text: boss.taunt });
    expect(of(ev, 'death').filter((e) => e.def === boss.def && e.team === 1)).toHaveLength(1);
  });

  it('personne ne campe devant le portail, et rien ne l’abîme', () => {
    const s = createMatch(config('survival'));
    const [me, horde] = [s.players[0]!, s.players[1]!];
    for (let i = 0; i < 12; i++) spawnUnit(s, me, 'humans_3_ranged', { x: horde.base.gate - 40, level: 5, act: 'walk' });
    const { gate, portal, hp } = horde.base;
    let early = 0;
    // Pendant la préparation, les troupes reviennent d'elles-mêmes tenir la ligne.
    run(s, false, 0.5);
    for (const u of s.units) expect(Math.abs(u.x - portal!.line), 'sur la ligne').toBeLessThan(420);
    const xp = me.xp;
    while (s.survival!.cleared < 1 && s.tick < 4000) {
      for (const e of step(s)) if (e.k === 'hit' && s.units.some((u) => u.id === e.dst && u.act === 'spawn')) early++;
      for (const u of s.units) if (u.team === 0) expect(u.x).toBeLessThan(gate);
    }
    expect(s.survival!.cleared).toBe(1);
    expect(early).toBe(0);
    expect(horde.base.hp).toBe(hp);
    expect(horde.alive).toBe(true);
    expect(me.xp - xp).toBeLessThan(200); // des ennemis abattus, mais aucune XP de siège
  });

  it('quand la base de devant tombe, la horde passe à la suivante, puis la partie s’arrête sans vainqueur', () => {
    const s = createMatch(config('survival', {}, 2));
    for (const p of s.players) {
      if (p.team !== 0) continue;
      p.base.hp = 300;
      p.base.rallies = 2; // plus de sursaut pour la sauver
    }
    const line = s.players[2]!.base.portal!.line;
    const { ev } = run(s, false, 12, () => !s.players[0]!.alive);
    run(s, false, 0.05);
    // Les survivants se replient : la ligne recule d'autant que les deux bases sont éloignées.
    expect(line - s.players[2]!.base.portal!.line).toBe(s.players[0]!.base.gate - s.players[1]!.base.gate);
    ev.push(...run(s, false, 12).ev);
    expect(of(ev, 'baseDown').map((e) => e.player)).toEqual([0, 1]);
    expect(s.winner).toBe(-1);
    expect(of(ev, 'end')).toEqual([{ k: 'end', winner: -1 }]);
    expect(s.survival!.cleared).toBe(0);
    expect(s.survival!.wave).toBeGreaterThan(0);
  });

  it('une vague qui traîne finit par s’énerver', () => {
    const s = createMatch(config('survival'));
    run(s, false, 3, (q) => q.survival!.phase === 'fight' && q.survival!.toSpawn.length === 0);
    s.survival!.t = 95 * 20;
    run(s, false, 0.2);
    expect(s.units.some((u) => u.team === 1 && u.fx.some((e) => e.k === 'might'))).toBe(true);
  });

  it('se rejoue à l’identique et se recharge au milieu d’une vague', () => {
    const cfg = config('survival', { seed: 77 }, 2, 'hard');
    const a = createMatch(cfg);
    const b = createMatch(cfg);
    while (a.survival!.wave < 2 || !a.units.some((u) => u.team === 1)) {
      step(a);
      step(b);
    }
    expect(hashState(a)).toBe(hashState(b));
    survivesReload(a, 45); // la fin de cette vague, la pause et le début de la suivante
  });
});

/* ───────────────────────── Campagne : les fiches ───────────────────────── */

describe('fiches de mission', () => {
  const texts = (x: unknown, path = ''): [string, { fr: string; en: string }][] => {
    if (!x || typeof x !== 'object') return [];
    if ('fr' in x && 'en' in x) return [[path, x as { fr: string; en: string }]];
    return Object.entries(x).flatMap(([k, v]) => texts(v, `${path}.${k}`));
  };

  it('douze missions, trois par race, dans l’ordre', () => {
    expect(MISSIONS.map((m) => m.order)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(new Set(MISSIONS.map((m) => m.id)).size).toBe(12);
    for (const race of RACE_IDS) expect(MISSIONS.filter((m) => m.race === race).map((m) => m.chapter)).toEqual([1, 2, 3]);
    expect(() => getMission('nulle_part')).toThrow();
  });

  it.each(MISSIONS.map((m) => [m.id, m] as const))('%s : textes complets et références valides', (_, m) => {
    for (const [path, t] of texts(m)) {
      expect(t.fr.trim() && t.en.trim(), path).toBeTruthy();
      expect(t.fr, path).not.toMatch(/"|\.\.\.|\s[.,]|[^\s «][!?;:»](?!\d)/); // typographie française : espace avant ! ? ; : »
      expect(t.en, path).not.toMatch(/«|\s[!?;:]/);
    }
    const main = m.objectives.filter((o) => o.main);
    const ids = new Set(m.objectives.map((o) => o.id));
    const triggers = new Set(m.triggers.map((t) => t.id));
    expect(main.length).toBeGreaterThan(0);
    expect(main.some((o) => !o.mode)).toBe(true);
    expect(m.objectives.length - main.length, 'deux objectifs secondaires').toBe(2);
    expect(ids.size).toBe(m.objectives.length);
    expect(triggers.size).toBe(m.triggers.length);
    // Clés d'unités créées par la mission
    const keys = new Set(m.triggers.flatMap((t) => t.do.flatMap((a) => (a.a === 'spawn' && a.key ? [a.key] : []))));
    const conds = [...m.triggers.map((t) => t.when), ...m.objectives.flatMap((o) => [[o.track, '>=', 0] as const, ...(o.fail ? [o.fail] : [])])]
      .flatMap((w) => (typeof w[0] === 'string' ? [w] : [...w])) as (readonly [string, string, number])[];
    for (const [what] of conds) {
      const [name, key = ''] = what.split(':');
      if (name === 'done') expect(ids, what).toContain(key);
      else if (name === 'since') expect(triggers, what).toContain(key);
      else if (['hp', 'ko', 'left', 'down', 'trip'].includes(name!)) expect(keys, what).toContain(key);
      else if (name === 'held') expect(m.outposts?.[Number(key)], what).toBeDefined();
      else if (name === 'base') expect(m.foes[Number(key)], what).toBeDefined();
      else if (name === 'var') expect(m.meters?.some((g) => g.name === key) || m.triggers.some((t) => t.do.some((a) => a.a === 'add' && a.what === key)), what).toBe(true);
    }
    for (const o of m.objectives) if (o.after) expect(ids, o.id).toContain(o.after);
    for (const t of m.triggers) {
      for (const a of t.do) {
        if (a.a === 'spawn') for (const id of Object.keys(a.units)) expect(UNITS[id], id).toBeDefined();
        if ('key' in a && a.key) expect(keys, `${t.id} ${a.a}`).toContain(a.key);
        if (a.a !== 'say') continue;
        if (a.until) expect(ids, t.id).toContain(a.until);
        expect(a.lines.length, t.id).toBeLessThanOrEqual(3);
        for (const l of a.lines) {
          expect(UNITS[l.who], l.who).toBeDefined();
          expect(Math.max(l.text.fr.length, l.text.en.length), l.text.fr).toBeLessThanOrEqual(110);
        }
      }
    }
  });
});

/* ───────────────────────── Campagne : en jeu ───────────────────────── */

const mission = (m: MissionDef | string, players = 1, brain: Brain = 'none', over: Partial<MatchConfig> = {}): SimState =>
  createMatch(frozen(config('campaign', { missionId: typeof m === 'string' ? m : m.id, ...over }, players, brain, 'undead')));

describe('campagne', () => {
  it.each(MISSIONS.map((m) => [m.id, m] as const))('%s peut être gagnée', (_, m) => {
    const { s, ev } = run(mission(m), true, 20);
    expect(s.winner, JSON.stringify(s.campaign!.objectives)).toBe(0);
    expect(of(ev, 'end')).toEqual([{ k: 'end', winner: 0 }]);
    for (const o of m.objectives) if (o.main) expect(s.campaign!.objectives.find((q) => q.id === o.id)?.status, o.id).toBe('done');
    const extra = s.campaign!.objectives.filter((o) => o.status === 'done' && !m.objectives.find((d) => d.id === o.id)!.main).length;
    expect(missionStars(s)).toBe(1 + extra);
    // Toutes les répliques de fin ont été dites, et les bavardages restent espacés.
    const said = of(ev, 'dialog');
    expect(said.slice(-m.outro.win.length).map((e) => e.text)).toEqual(m.outro.win.map((l) => l.text));
    expect(missionObjectives(s).length).toBe(s.campaign!.objectives.length);
  });

  it.each(MISSIONS.map((m) => [m.id, m] as const))('%s peut être perdue', (_, m) => {
    const s = mission(m);
    s.players[0]!.base.hp *= 0.3; // personne aux commandes : l'issue ne fait pas de doute, autant l'abréger
    const { ev } = run(s, false, 20);
    expect(s.winner).toBe(1);
    expect(missionStars(s)).toBe(0);
    expect(of(ev, 'dialog').at(-1)!.text).toEqual(m.outro.lose.at(-1)!.text);
  });

  // Répliques en attente, escorte, champ de force et IA, jauge et postes, boss qui rentre se coucher
  it.each(['humans_1', 'reptiles_2', 'reptiles_3', 'undead_1', 'machines_3'])('%s se recharge en cours de route', (id) => {
    const { s } = run(mission(id, 1, 'hard'), false, 1.35);
    expect(s.winner).toBeNull();
    survivesReload(s, 25);
  });

  it('impose la race au premier joueur seulement, et renforce l’adversaire en coopération', () => {
    const solo = mission('humans_2');
    const trio = mission('humans_2', 3);
    expect(trio.players.filter((p) => p.team === 0).map((p) => p.race)).toEqual(['humans', 'undead', 'undead']);
    expect(solo.players.filter((p) => p.team === 1)).toHaveLength(1);
    expect(trio.players.filter((p) => p.team === 1)).toHaveLength(3);
    // Camp scripté : une base plus solide, des groupes plus nombreux, un boss plus résistant, mais toujours un seul
    expect(mission('humans_1', 3).players.at(-1)!.base.maxHp).toBeGreaterThan(mission('humans_1').players.at(-1)!.base.maxHp * 2);
    const boss = (players: number) => run(mission('undead_2', players), false, 1, (s) => s.units.some((u) => u.boss)).s.units.filter((u) => u.boss);
    expect(boss(3)).toHaveLength(1);
    expect(boss(3)[0]!.maxHp).toBeGreaterThan(boss(1)[0]!.maxHp * 1.8);
    const crew = (players: number): number => run(mission('humans_3', players), false, 0.6).s.units.filter((u) => u.team === 1).length;
    expect(crew(3)).toBeGreaterThan(crew(1) * 1.8);
  });

  it('un délai dépassé fait perdre la mission ou l’étoile', () => {
    const s = mission('humans_2');
    s.players[0]!.base.hp = s.players[0]!.base.maxHp = 1e9;
    s.tick = 539 * 20;
    run(s, false, 0.1);
    expect(s.campaign!.objectives.find((o) => o.id === 'early')!.status).toBe('failed');
    expect(missionObjectives(s).find((o) => o.id === 'village')!.secondsLeft).toBeLessThan(181);
    s.tick = 719 * 20;
    run(s, false, 1);
    expect(s.winner).toBe(1);
  });

  it('mamie est unique, pacifique, et sa chute fait perdre la mission', () => {
    const { s } = run(mission('reptiles_2', 3), false, 1.2);
    const granny = s.units.filter((u) => u.key === 'granny');
    expect(granny).toHaveLength(1);
    // À trois, elle est plus solide que toute seule, mais moins que la foule d'en face n'a grossi.
    const alone = run(mission('reptiles_2'), false, 1, (q) => q.units.some((u) => u.key === 'granny')).s.units.find((u) => u.key === 'granny')!;
    expect(granny[0]!.maxHp).toBeGreaterThan(alone.maxHp * 1.5);
    expect(granny[0]!.maxHp).toBeLessThan(alone.maxHp * 2.5);
    const { ev } = run(s, false, 0.3);
    expect(ev.some((e) => e.k === 'skill' && e.unit === granny[0]!.id)).toBe(false);
    expect(s.players.at(-1)!.base.portal!.line).toBeGreaterThan(granny[0]!.x); // l'escorte avance avec elle
    s.units.find((u) => u.key === 'granny')!.hp = 0;
    run(s, false, 1);
    expect(s.winner).toBe(1);
  });

  it('le champ de force protège l’usine jusqu’à la chute du gardien', () => {
    const { s } = run(mission('reptiles_3'), true, 8, (q) => q.units.some((u) => u.key === 'boss'));
    const plant = s.players[1]!;
    expect(plant.base.portal?.field).toBe(true);
    expect(plant.base.hp).toBe(plant.base.maxHp);
    expect(plant.champion.status).toBe('dead'); // T0RGN0L3 appartient au scénario
    run(s, true, 6, () => !plant.base.portal);
    expect(plant.base.portal).toBeUndefined();
    expect(s.campaign!.objectives.map((o) => o.id)).toContain('plant');
  });

  it('un camp scripté qui change d’âge ne répare pas sa base', () => {
    const s = mission('undead_3');
    s.players[1]!.base.hp = 0;
    s.players[1]!.alive = s.players[2]!.alive = false;
    const last = s.players[3]!.base;
    last.hp = last.maxHp * 0.9;
    const before = last.maxHp;
    run(s, false, 0.1);
    expect(s.players[3]!.age).toBe(5);
    expect(last.maxHp).toBeGreaterThan(before);
    expect(last.hp / last.maxHp).toBeCloseTo(0.9, 2);
  });

  it('une consigne ne se dit plus une fois l’étape franchie', () => {
    const s = mission('humans_1');
    const said: string[] = [];
    const tick = (): void => {
      for (const e of step(s)) if (e.k === 'dialog') said.push(e.text.fr);
    };
    // Un joueur pressé améliore sa mine pendant que Jeanne parle encore de l'achat des troupes.
    s.players[0]!.gold = 5000;
    step(s, (['melee', 'melee', 'melee'] as const).map((role) => ({ player: 0, cmd: { k: 'train', role } })));
    while (!s.campaign!.fired.includes('mine')) tick();
    step(s, [{ player: 0, cmd: { k: 'upgradeMine' } }]);
    while (s.tick < 20 * 40) tick();
    expect(s.campaign!.objectives.find((o) => o.id === 'mine')?.status).toBe('done');
    expect(said.some((t) => t.includes('Améliore la mine'))).toBe(false);
    expect(said.some((t) => t.includes('Pose une tourelle'))).toBe(true);
  });

  it('un bonus compté depuis un événement affiche son compte à rebours', () => {
    const s = mission('humans_3');
    const quick = (): number | null => missionObjectives(s).find((o) => o.id === 'quick')?.secondsLeft ?? null;
    s.players[0]!.base.hp = s.players[0]!.base.maxHp = 1e9;
    while (!s.campaign!.fired.includes('boss')) step(s);
    expect(quick()).toBeCloseTo(60, 0);
    for (let i = 0; i < 200; i++) step(s);
    expect(quick()).toBeCloseTo(50, 0);
    expect(missionObjectives(mission('humans_2')).find((o) => o.id === 'village')?.secondsLeft).toBe(720);
  });

  it('les dépôts se comptent dans l’ordre où on les prend, et la mine gelée ne se vend pas', () => {
    const s = mission('machines_1');
    s.units = [];
    s.outposts[2]!.owner = 0;
    for (let i = 0; i < 10; i++) step(s);
    expect(s.campaign!.fired).toContain('depot1');
    expect(s.campaign!.fired).not.toContain('depot3');
    expect(check(s, s.players[0]!, { k: 'upgradeMine' })).toBe('mutator');
  });

  it('les répliques se suivent une par une, sans se couper', () => {
    const s = mission('humans_1');
    const at: number[] = [];
    while (s.tick < 600) if (step(s).some((e) => e.k === 'dialog')) at.push(s.tick);
    expect(at).toHaveLength(3);
    for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThan(50);
  });
});

/* ───────────────────────── Défis ───────────────────────── */

describe('défis', () => {
  const MODES: GameMode[] = ['skirmish', 'survival', 'campaign'];
  /** Deux troupes de vétérans jetées l'une sur l'autre au milieu du terrain, dans chaque mode, en plus de ce qui s'y passe. */
  const battle = (mode: GameMode, mutators: MutatorId[], over: Partial<MatchConfig> = {}, seconds = 30): Run & { shots: number; hits: number; crits: number } => {
    const cfg = config(mode, { mutators, missionId: mode === 'campaign' ? 'machines_2' : null, startAge: 1, ...over }, 1, 'hard');
    if (mode === 'skirmish') cfg.players.push({ ...cfg.players[0]!, team: 1, race: 'reptiles', color: 3 });
    const s = createMatch(cfg);
    const [me, foe] = [s.players[0]!, s.players.at(-1)!];
    const mid = (me.base.gate + foe.base.gate) / 2;
    for (const p of [me, foe]) {
      const roles = ['melee', 'ranged', 'special', 'heavy'];
      for (let i = 0; i < 16; i++) spawnUnit(s, p, `${p.race}_1_${roles[i % 4]}`, { x: mid + (p === me ? -1 : 1) * (150 + i * 9), level: 3, act: 'walk' });
    }
    const ev: SimEvent[] = [];
    let [shots, hits, crits] = [0, 0, 0];
    while (s.tick < seconds * 20 && s.winner === null) {
      for (const e of step(s)) {
        if ((e.k === 'shot' || e.k === 'beam') && e.src >= 0) shots++;
        if (e.k === 'hit') {
          if (e.src < 0) continue;
          hits++;
          if (e.crit) crits++;
        } else ev.push(e);
      }
    }
    return { s, ev, shots, hits, crits };
  };
  const first = (mutators: MutatorId[], mode: GameMode = 'skirmish'): PlayerState => battle(mode, mutators, {}, 0).s.players[0]!;

  it('il y en a dix, tous décrits', () => {
    expect(MUTATORS).toHaveLength(10);
  });

  it.each(MODES)('à mains nues, aucune troupe ne tire (%s)', (mode) => {
    expect(battle(mode, []).shots).toBeGreaterThan(0);
    const bare = battle(mode, ['meleeOnly']);
    expect(bare.shots).toBe(0);
    expect(bare.hits).toBeGreaterThan(0);
  });

  it.each(MODES)('ruée vers l’or : revenus, primes et cadeaux doublés (%s)', (mode) => {
    const [a, b] = [first([], mode).mods, first(['goldRush'], mode).mods];
    expect([b.goldPassive, b.goldMine, b.bounty]).toEqual([a.goldPassive * 2, a.goldMine * 2, a.bounty * 2]);
  });
  it('ruée vers l’or : la prime de vague et les dons des missions aussi', () => {
    const gift = (mutators: MutatorId[]): number => of(run(mission('machines_1', 1, 'none', { mutators }), true, 3).ev, 'gold').find((e) => e.why === 'gift')!.amount;
    expect(gift(['goldRush'])).toBe(gift([]) * 2);
    const prize = (mutators: MutatorId[]): number =>
      of(run(createMatch(config('survival', { mutators })), true, 3, (s) => s.survival!.cleared > 0).ev, 'gold').find((e) => e.why === 'wave')!.amount;
    expect(prize(['goldRush'])).toBe(prize([]) * 2);
  });

  it.each(MODES)('taille XXL, canons de verre, turbo : les troupes des deux camps changent (%s)', (mode) => {
    const troop = (mutators: MutatorId[]) => {
      const { s } = battle(mode, mutators, {}, 0);
      return s.players.map((p) => ({ u: spawnUnit(s, p, 'humans_2_heavy'), cost: unitCost(p, 'heavy') }));
    };
    const base = troop([]);
    troop(['giants']).forEach(({ u, cost }, i) => {
      expect(u.maxHp / base[i]!.u.maxHp).toBeCloseTo(1.8, 1);
      expect(u.stats.speed / base[i]!.u.stats.speed).toBeCloseTo(0.85, 2);
      expect(cost).toBeGreaterThan(base[i]!.cost * 1.3);
    });
    troop(['glassCannons']).forEach(({ u }, i) => {
      expect(u.stats.dmg / base[i]!.u.stats.dmg).toBeCloseTo(2, 0.6); // au correctif de race près
      expect(u.maxHp / base[i]!.u.maxHp).toBeCloseTo(0.5, 1);
    });
    troop(['turbo']).forEach(({ u }, i) => expect(u.stats.speed / base[i]!.u.stats.speed).toBeCloseTo(1.5, 5));
  });

  it.each(MODES)('fête du critique : un coup sur deux (%s)', (mode) => {
    const { hits, crits } = battle(mode, ['critFest']);
    expect(hits).toBeGreaterThan(80);
    expect(crits / hits).toBeGreaterThan(0.4);
    expect(crits / hits).toBeLessThan(0.65);
  });

  it.each(MODES)('sans filet : ni tourelle, ni mur, ni piège, même prévus par une mission (%s)', (mode) => {
    const { s, ev } = battle(mode, ['noTurrets']);
    expect(ev.some((e) => e.k === 'build' && ['turret', 'wall', 'trap'].includes(e.what))).toBe(false);
    for (const p of s.players) expect(p.base.sockets.every((t) => !t) && p.base.wall.level === 0 && p.base.trap.level === 0).toBe(true);
    for (const cmd of [{ k: 'buildTurret', socket: 0, turret: 'gunner' }, { k: 'upgradeWall' }, { k: 'upgradeTrap' }] as PlayerCommand[]) {
      expect(check(s, { ...s.players[0]!, gold: 1e6 }, cmd)).toBe('mutator');
    }
  });
  it('sans filet : la leçon sur les tourelles est sautée', () => {
    const { s } = run(mission('humans_1', 1, 'none', { mutators: ['noTurrets'] }), true, 12);
    expect(s.winner).toBe(0);
    expect(s.campaign!.objectives.map((o) => o.id)).not.toContain('turret');
  });

  it.each(MODES)('instables : chaque mort explose (%s)', (mode) => {
    const { ev } = battle(mode, ['volatile']);
    const deaths = of(ev, 'death').filter((e) => e.fx !== 'soul');
    expect(deaths.length).toBeGreaterThan(8);
    expect(of(ev, 'blast').filter((e) => e.fx === 'grenade').length).toBeGreaterThanOrEqual(deaths.length);
  });

  it.each(MODES)('ciel capricieux : des frappes régulières qui n’appartiennent à personne (%s)', (mode) => {
    const { ev } = battle(mode, ['storm'], {}, 45);
    const storms = of(ev, 'power').filter((e) => e.power === 'storm');
    expect(storms.length).toBeGreaterThanOrEqual(2); // toutes les 14 s, tant qu'il y a quelqu'un sur le terrain
    expect(storms.every((e) => e.player === -1)).toBe(true);
  });

  it.each(MODES)('bloqués dans le temps : personne ne dépasse l’âge choisi (%s)', (mode) => {
    const { s, ev } = battle(mode, ['ageLock'], { maxAge: mode === 'campaign' ? 2 : 1 });
    const cap = mode === 'campaign' ? 2 : 1;
    for (const p of s.players) {
      expect(p.age).toBeLessThanOrEqual(cap);
      expect(check(s, { ...p, controller: { kind: 'human' }, gold: 1e6, xp: 1e6, evolving: null }, { k: 'evolve' })).toBe(p.age < cap ? null : 'max');
    }
    for (const e of of(ev, 'spawn')) expect(getUnit(e.def).age, e.def).toBeLessThanOrEqual(cap);
    if (mode === 'survival') for (const n of [10, 20, 30]) expect(buildWave(s.config, n, 1).age).toBeLessThanOrEqual(cap);
  });
  it('bloqués dans le temps : un scénario n’envoie personne du futur', () => {
    const { ev } = run(mission('humans_3', 1, 'none', { mutators: ['ageLock'], maxAge: 1 }), true, 6);
    const ages = of(ev, 'spawn').map((e) => getUnit(e.def)).filter((d) => d.role !== 'champion').map((d) => d.age);
    expect(Math.max(...ages)).toBe(1);
  });
});
