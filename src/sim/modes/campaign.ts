import type { CampaignState, LText, ObjectiveState, PlayerState, SimState, Unit } from '../types';
import { TICK_RATE, sec } from '../constants';
import { type Ctx, frontBase, touchable } from '../ctx';
import { POWERS, SHOP_ROLES, getMission, getUnit, unitFor } from '../data/index';
import type { Action, Cond, Line, Measure, MissionDef, ObjectiveDef, Spot, When } from '../data/missions';
import { addEffect } from '../effects';
import { grantXp, rawDamage } from '../fight';
import { castPower } from '../powers';
import { evolveInfo, unitCost } from '../queries';
import { bringIn, refreshPlayer } from '../state';
import { finish } from '../step';
import { MAX_ALIVE, emerge, fallBack, stagger } from './portal';
import { CROWD, windfall } from './rules';

/**
 * Moteur des missions : lit une fiche (data/missions.ts), compte ce qui se passe, fait partir les déclencheurs,
 * suit les objectifs et décide de la fin. Tout ce dont il se souvient est dans state.campaign.
 */

/** Déclencheurs et objectifs sont examinés quatre fois par seconde. */
const EVERY = 5;
/** Silence entre deux groupes de répliques sans importance, et délai au-delà duquel un bon mot est périmé. */
const TALK_GAP = sec(40);
const TALK_STALE = sec(30);

const allies = (s: SimState): PlayerState[] => s.players.filter((p) => p.team === 0);
const standing = (s: SimState): PlayerState[] => s.players.filter((p) => p.team === 0 && p.alive);
const foes = (s: SimState): PlayerState[] => s.players.filter((p) => p.team === 1);
const crowd = (s: SimState): number => CROWD[Math.min(3, allies(s).length)]!;
const named = (s: SimState, key: string): Unit[] => s.units.filter((u) => u.key === key && u.hp > 0);
const bump = (k: CampaignState, name: string, n = 1): number => (k.vars[name] = (k.vars[name] ?? 0) + n);

/* ───────────────────────── Pour l'interface ───────────────────────── */

export interface ObjectiveView extends ObjectiveState {
  main: boolean;
  text: LText;
  show: ObjectiveDef['show'];
  /** Secondes avant l'échec, null sans limite de temps. */
  secondsLeft: number | null;
}

/** Objectifs révélés jusqu'ici, avec leur texte. */
export function missionObjectives(s: SimState): ObjectiveView[] {
  if (!s.campaign) return [];
  const k = s.campaign;
  const m = getMission(k.missionId);
  return k.objectives.map((o) => {
    const d = m.objectives.find((q) => q.id === o.id)!;
    return { ...o, main: d.main, text: d.text, show: d.show, secondsLeft: secondsLeft(s, k, d) };
  });
}

/** Délai fixe, ou compté depuis le départ d'un déclencheur (« en moins de 60 secondes »). */
function secondsLeft(s: SimState, k: CampaignState, d: ObjectiveDef): number | null {
  if (d.deadline !== undefined) return Math.max(0, d.deadline - s.tick / TICK_RATE);
  if (!d.fail || !isCond(d.fail) || !d.fail[0].startsWith('since:') || d.fail[1] !== '>=') return null;
  const since = measure(s, k, d.fail[0]);
  return since < 0 ? null : Math.max(0, d.fail[2] - since);
}

/** 0 = mission perdue ou en cours. Sinon 1 étoile, plus une par objectif secondaire rempli. */
export function missionStars(s: SimState): 0 | 1 | 2 | 3 {
  if (!s.campaign || s.winner !== 0) return 0;
  const m = getMission(s.campaign.missionId);
  const extra = s.campaign.objectives.filter((o) => o.status === 'done' && !m.objectives.find((d) => d.id === o.id)!.main).length;
  return (1 + Math.min(2, extra)) as 1 | 2 | 3;
}

/* ───────────────────────── Un tick de mission ───────────────────────── */

export function startCampaign(s: SimState, m: MissionDef): void {
  s.campaign = { missionId: m.id, objectives: [], fired: [], vars: {}, toSpawn: [], talk: [] };
  for (const d of m.objectives) if (!d.after && !moot(s, d)) s.campaign.objectives.push(fresh(s, d));
}

const fresh = (s: SimState, d: ObjectiveDef): ObjectiveState => ({
  id: d.id, status: 'active', progress: 0, target: d.target * (d.each ? allies(s).length : 1),
});

/** Objectif sans objet avec les défis choisis : il compte comme rempli et n'est jamais affiché. */
const moot = (s: SimState, d: ObjectiveDef): boolean =>
  (d.track === 'turrets' && s.config.mutators.includes('noTurrets')) || (d.track === 'age' && d.target > s.config.maxAge);

/** Appelé en fin de tick : `c.ev` contient tout ce qui vient de se passer. */
export function tickCampaign(c: Ctx): void {
  const s = c.s;
  const k = s.campaign!;
  const m = getMission(k.missionId);
  speak(c, k);
  if (k.vars.end !== undefined) {
    if (k.vars.end > 0) rout(c);
    if (k.talk!.length === 0 && s.tick >= (k.vars.hush ?? 0)) finish(s, c.ev, k.vars.end > 0 ? 0 : 1);
    return;
  }
  tally(c, k);
  fallBack(c);
  release(c, k);
  if (s.tick % EVERY !== 0) return;
  gauge(s, k, m);
  if (typeof m.line === 'string') follow(s, m.line);
  for (const t of m.triggers) {
    const n = k.vars[`count:${t.id}`] ?? 0;
    if (n > 0 && (!t.every || n >= (t.times ?? Infinity) || s.tick < k.vars[`last:${t.id}`]! + sec(t.every))) continue;
    if (!holds(s, k, t.when)) continue;
    if (n === 0) k.fired.push(t.id);
    bump(k, `count:${t.id}`);
    k.vars[`last:${t.id}`] = s.tick;
    for (const a of t.do) act(c, k, a, n);
  }
  judge(c, k, m);
}

/* ───────────────────────── Compter ───────────────────────── */

/** Ce qui se compte tick par tick, d'après les événements. */
function tally(c: Ctx, k: CampaignState): void {
  const s = c.s;
  if (s.outposts.some((o) => o.owner === 0)) {
    bump(k, 'outpost');
    bump(k, 'grip');
  } else k.vars.grip = 0;
  if (s.outposts.some((o) => o.owner === 1)) bump(k, 'foeOutpost');
  for (const e of c.ev) {
    if (e.k === 'death') {
      const { role } = getUnit(e.def);
      if (e.team === 0) {
        if (role === 'champion') bump(k, 'falls');
      } else if (e.killer >= 0) bump(k, `kills:${role}`);
    } else if (e.k === 'spawn' && s.players[e.owner]!.team === 0 && getUnit(e.def).role === 'champion') bump(k, 'heroes');
  }
}

/** Jauges de la mission et faillite, examinées quatre fois par seconde. */
function gauge(s: SimState, k: CampaignState, m: MissionDef): void {
  const up = standing(s);
  const stuck = up.every((p) => p.queue.length === 0 && !s.units.some((u) => u.owner === p.id && u.life === 0)
    && p.gold < Math.min(...SHOP_ROLES.map((r) => unitCost(p, r))));
  k.vars.broke = stuck ? (k.vars.broke ?? 0) + EVERY : 0;

  const kills = allies(s).reduce((n, p) => n + p.stats.kills, 0);
  const fresh = kills - (k.vars.seenKills ?? 0);
  k.vars.seenKills = kills;
  for (const g of m.meters ?? []) {
    let rate = g.rate + (g.perFoe * s.units.filter((u) => u.team === 1 && touchable(u)).length) / crowd(s);
    for (const [key, n] of Object.entries(g.perKey ?? {})) rate += (n * named(s, key).length) / crowd(s);
    const v = (k.vars[`var:${g.name}`] ?? 0) + (rate * EVERY) / TICK_RATE + (g.perKill * fresh) / crowd(s);
    k.vars[`var:${g.name}`] = Math.min(100, Math.max(0, v));
  }
}

/** Escorte : la ligne à tenir avance avec la personne protégée. */
function follow(s: SimState, key: string): void {
  const u = named(s, key)[0];
  if (!u) return;
  for (const p of foes(s)) if (p.base.portal) p.base.portal.line = Math.min(p.base.gate - 150, u.x + 240);
}

/** Part de PV restante des unités d'une clé, en %. */
function health(s: SimState, k: CampaignState, key: string): number {
  const list = named(s, key);
  if (list.length === 0) return coming(k, key) > 0 || !k.vars[`n:${key}`] ? 100 : 0;
  const hp = list.reduce((n, u) => n + u.hp, 0) / list.reduce((n, u) => n + u.maxHp, 0);
  return Math.max(1, 100 * hp); // 0 est réservé à la chute
}
const coming = (k: CampaignState, key: string): number => k.toSpawn!.filter((e) => e.key === key).length;

/** Destruction de ces bases en %, 100 seulement quand elles sont toutes à terre. */
function razed(bases: PlayerState[]): number {
  if (bases.every((p) => !p.alive)) return bases.length > 0 ? 100 : 0;
  return Math.min(99, 100 - (100 * bases.reduce((n, p) => n + p.base.hp, 0)) / bases.reduce((n, p) => n + p.base.maxHp, 0));
}

function measure(s: SimState, k: CampaignState, m: Measure): number {
  const [what, key = ''] = m.split(':') as [string, string?];
  const sum = (f: (p: PlayerState) => number): number => allies(s).reduce((n, p) => n + f(p), 0);
  switch (what) {
    case 'time': return s.tick / TICK_RATE;
    case 'baseHp': return Math.min(...allies(s).map((p) => (100 * p.base.hp) / p.base.maxHp));
    case 'siege': return razed(foes(s).filter((p) => !s.config.players[p.id]!.portal));
    case 'age': return Math.max(...allies(s).map((p) => p.age));
    case 'kills': return key ? (k.vars[m] ?? 0) : sum((p) => p.stats.kills);
    case 'losses': return sum((p) => p.stats.losses) / allies(s).length;
    case 'falls': return (k.vars.falls ?? 0) / allies(s).length;
    case 'held': return s.outposts[Number(key)]?.owner === 0 ? 1 : 0;
    case 'base': return razed([foes(s)[Number(key)]!]);
    case 'bought': return sum((p) => p.stats.trained + p.queue.length);
    case 'mine': return Math.max(...allies(s).map((p) => p.mine));
    case 'turrets': return sum((p) => p.base.sockets.filter((t) => t).length);
    case 'techs': return sum((p) => p.stats.techs + (p.research ? 1 : 0));
    case 'powers': return sum((p) => p.stats.powers);
    case 'gold': return Math.min(...allies(s).map((p) => p.gold));
    case 'outpost': case 'grip': case 'foeOutpost': case 'broke': return (k.vars[what] ?? 0) / TICK_RATE;
    case 'hp': return health(s, k, key);
    case 'ko': return 100 - health(s, k, key);
    case 'left': return named(s, key).length + coming(k, key);
    case 'down': return (k.vars[`n:${key}`] ?? 0) - named(s, key).length;
    case 'trip': {
      const u = named(s, key)[0];
      return u ? (100 * (u.x - place(s, 0))) / (place(s, 1) - place(s, 0)) : 0;
    }
    case 'since': return k.vars[`last:${key}`] === undefined ? -1 : (s.tick - k.vars[`last:${key}`]!) / TICK_RATE;
    case 'done': return k.objectives.some((o) => o.id === key && o.status === 'done') ? 1 : 0;
    default: return k.vars[m] ?? 0; // heroes, var:…
  }
}

const isCond = (w: When): w is Cond => typeof w[0] === 'string';
function holds(s: SimState, k: CampaignState, w: When): boolean {
  const list = isCond(w) ? [w] : w;
  return list.every(([m, op, v]) => (op === '>=' ? measure(s, k, m) >= v : measure(s, k, m) <= v));
}

/* ───────────────────────── Agir ───────────────────────── */

/** Abscisse d'un point du scénario. */
export function place(s: SimState, at: Spot): number {
  if (typeof at !== 'number') {
    const u = named(s, at.by)[0];
    return Math.min(s.width - 60, Math.max(60, (u ? u.x : place(s, 0.5)) + at.off));
  }
  const a = Math.max(...allies(s).map((p) => p.base.gate));
  const b = Math.min(...foes(s).map((p) => p.base.gate));
  return a + (b - a) * at;
}

/** `n` = nombre de fois où le déclencheur est déjà parti. */
function act(c: Ctx, k: CampaignState, a: Action, n: number): void {
  const s = c.s;
  switch (a.a) {
    case 'say':
      k.talk!.push({ since: s.tick, urgent: a.urgent ?? false, ...(a.until ? { until: a.until } : {}), lines: a.lines.map(spoken) });
      return;
    case 'spawn':
      spawn(s, k, a, n);
      return;
    case 'gold':
      for (const p of standing(s)) {
        const amount = a.amount * windfall(s);
        p.gold += amount;
        p.stats.goldEarned += amount;
        c.ev.push({ k: 'gold', player: p.id, amount, x: p.base.x, y: 65, why: 'gift' });
      }
      return;
    case 'xp':
      for (const p of standing(s)) grantXp(c, p, a.share * (evolveInfo(p)?.xp ?? 0));
      return;
    case 'unlockAge':
      if (a.age > s.config.maxAge && !s.config.mutators.includes('ageLock')) s.config.maxAge = a.age;
      return;
    case 'foeAge': {
      const p = foes(s)[a.foe ?? 0];
      const age = s.config.mutators.includes('ageLock') && a.age > s.config.maxAge ? s.config.maxAge : a.age;
      if (!p || p.age >= age) return;
      // Les dégâts déjà faits à sa base restent acquis : un siège ne revient pas en arrière.
      const left = p.base.hp / p.base.maxHp;
      p.age = age;
      refreshPlayer(s, p);
      p.base.hp = left * p.base.maxHp;
      c.ev.push({ k: 'evolve', player: p.id, age: p.age });
      return;
    }
    case 'power': {
      const p = a.side ? standing(s)[0] : frontBase(s, 1);
      const x = a.at === 'crowd' ? thickest(c, a.side ? 1 : 0, POWERS[a.race][a.slot].radius) : place(s, a.at);
      // Un camp scripté peut lancer les pouvoirs de n'importe quel peuple.
      if (p && x !== null) castPower(c, { ...p, race: a.race }, a.slot, x);
      return;
    }
    case 'effect':
      for (const u of named(s, a.key)) addEffect(c, u, a.k, a.dur, a.k === 'regen' ? a.p * u.maxHp : a.p, u.owner);
      return;
    case 'heal':
      for (const u of named(s, a.key)) {
        const amount = Math.min(u.maxHp - u.hp, u.maxHp * a.amount);
        u.hp += amount;
        c.ev.push({ k: 'heal', unit: u.id, amount, x: u.x, y: u.y });
      }
      return;
    case 'shield':
      for (const u of named(s, a.key)) u.shield = Math.max(u.shield, u.maxHp * a.amount);
      return;
    case 'order': {
      const to = a.to === null ? null : place(s, a.to);
      for (const u of named(s, a.key)) {
        if (to === null) delete u.order;
        else u.order = { to, fight: a.fight ?? false };
      }
      return;
    }
    case 'field': {
      const p = foes(s)[a.foe];
      if (!p) return;
      if (a.up) p.base.portal = { line: place(s, 0.5), field: true };
      else delete p.base.portal;
      return;
    }
    case 'add':
      bump(k, `var:${a.what}`, a.n);
      return;
  }
}

/** Défi « Bloqués dans le temps » : un scénario n'envoie personne d'un âge interdit, mais son équivalent d'avant. */
function inAge(s: SimState, id: string): string {
  const def = getUnit(id);
  if (def.role === 'champion' || def.role === 'summon' || def.age <= s.config.maxAge || !s.config.mutators.includes('ageLock')) return id;
  return unitFor(def.race, s.config.maxAge, def.role).id;
}

/**
 * Met un groupe en file. Un boss ne se multiplie pas avec les joueurs : ce sont ses PV qui montent. Ceux d'une vedette à protéger
 * aussi, moins vite : la foule d'en face grossit, mais il y a plus de monde autour d'elle.
 */
function spawn(s: SimState, k: CampaignState, a: Extract<Action, { a: 'spawn' }>, n: number): void {
  const ally = a.side === 'ally';
  const owners = ally ? standing(s).slice(0, a.boss ? 1 : 3) : [foes(s)[typeof a.side === 'number' ? a.side : -1] ?? frontBase(s, 1) ?? foes(s)[0]!];
  const horde = a.key || a.at !== undefined ? 1 : getMission(k.missionId).horde ?? 1;
  const scale = (1 + (a.grow ?? 0) * n) * (ally || a.boss ? 1 : crowd(s) * horde);
  const defs = Object.entries(a.units).flatMap(([def, count]) => Array.from({ length: Math.max(1, Math.round(count * scale)) }, () => inAge(s, def)));
  const wait = a.at === undefined && !ally ? stagger(defs, 900, a.gap ?? 0.25) : defs.map((_, i) => i * (a.gap ?? 0.25));
  for (const p of owners) {
    if (!p.alive) continue;
    defs.forEach((def, i) => {
      k.toSpawn!.push({
        def, at: s.tick + Math.round(wait[i]! * TICK_RATE), level: a.level ?? 1, owner: p.id,
        ...(a.key ? { key: a.key } : {}),
        ...(a.life ? { life: a.life } : {}),
        ...(a.at !== undefined ? { x: place(s, a.at) + ((i % 5) - 2) * 34 } : {}),
        ...(a.boss ? { boss: { age: p.age, ...a.boss, hp: a.boss.hp * (ally ? Math.sqrt(crowd(s)) : crowd(s)) } } : {}),
        ...(a.post !== undefined ? { order: { to: place(s, a.post) + ((i % 5) - 2) * 30, fight: true } } : {}),
      });
    });
  }
}

function release(c: Ctx, k: CampaignState): void {
  const s = c.s;
  if (k.toSpawn!.length === 0) return;
  let enemies = 0;
  for (const u of s.units) if (u.team === 1) enemies++;
  const later: NonNullable<CampaignState['toSpawn']> = [];
  for (const e of k.toSpawn!) {
    const p = s.players[e.owner]!;
    if (e.at > s.tick || (p.team === 1 && enemies >= MAX_ALIVE)) {
      later.push(e);
      continue;
    }
    if (!p.alive) continue;
    const { def, at: _at, owner: _owner, x, ...rest } = e;
    if (x === undefined) emerge(c, p, def, rest);
    else bringIn(c, p, def, { ...rest, x, act: 'rise' });
    if (p.team === 1) enemies++;
    if (e.key) bump(k, `n:${e.key}`);
  }
  k.toSpawn = later;
}

/** Abscisse du plus gros paquet d'unités d'un camp, null s'il n'y a personne. */
function thickest(c: Ctx, team: 0 | 1, r: number): number | null {
  const list = c.s.units.filter((u) => u.team === team && touchable(u));
  let best: number | null = null;
  let most = 0;
  for (const u of list) {
    const n = list.filter((v) => Math.abs(v.x - u.x) < r * 0.8).length;
    if (n > most) {
      most = n;
      best = u.x;
    }
  }
  return best;
}

/* ───────────────────────── Parler ───────────────────────── */

const spoken = (l: Line): { portrait: string; name: LText; text: LText } => ({ portrait: l.who, name: l.name ?? getUnit(l.who).name, text: l.text });

/** Temps de lecture d'une réplique, en ticks. */
const reading = (t: LText): number => sec(Math.min(6.5, Math.max(2.8, 1.6 + 0.05 * Math.max(t.fr.length, t.en.length))));

/** Une réplique à la fois ; `hush` = fin de la réplique affichée, `calm` = prochain bon mot possible. */
function speak(c: Ctx, k: CampaignState): void {
  const { tick } = c.s;
  const v = k.vars;
  if (k.talk!.length === 0 || tick < (v.hush ?? 0)) return;
  if (!v.speaking) {
    k.talk = k.talk!.filter((g) => (g.urgent || tick - g.since < TALK_STALE) && !(g.until && measure(c.s, k, `done:${g.until}`)));
    const i = k.talk.findIndex((g) => g.urgent || tick >= (v.calm ?? 0));
    if (i < 0) return;
    k.talk.unshift(...k.talk.splice(i, 1));
    v.speaking = 1;
    v.calm = tick + TALK_GAP;
  }
  const line = k.talk![0]!.lines.shift();
  if (line) {
    v.hush = tick + reading(line.text);
    c.ev.push({ k: 'dialog', ...line });
  }
  if (k.talk![0]!.lines.length === 0) {
    k.talk!.shift();
    v.speaking = 0;
  }
}

/* ───────────────────────── Juger ───────────────────────── */

function judge(c: Ctx, k: CampaignState, m: MissionDef): void {
  const s = c.s;
  const mark = (o: ObjectiveState, status: ObjectiveState['status']): void => {
    o.status = status;
    c.ev.push({ k: 'objective', id: o.id, status });
  };
  const settled = (id: string): boolean =>
    k.objectives.some((o) => o.id === id && o.status === 'done') || moot(s, m.objectives.find((d) => d.id === id)!);

  let lost = standing(s).length === 0;
  for (const d of m.objectives) {
    if (moot(s, d)) continue;
    let o = k.objectives.find((q) => q.id === d.id);
    if (!o) {
      if (!settled(d.after!)) continue;
      o = fresh(s, d);
      k.objectives.push(o);
      c.ev.push({ k: 'objective', id: d.id, status: 'active' });
    }
    if (o.status !== 'active') continue;
    const now = measure(s, k, d.track);
    o.progress = Math.max(0, Math.min(o.target, Math.floor(now)));
    if ((d.fail && holds(s, k, d.fail)) || (d.deadline !== undefined && s.tick >= sec(d.deadline) && now < o.target)) {
      mark(o, 'failed');
      if (d.main) lost = true;
    } else if (!d.mode && now >= o.target) mark(o, 'done');
  }

  const won = m.objectives.every((d) => !d.main || d.mode === 'keep' || settled(d.id));
  if (!won && !lost) return;
  if (won) {
    for (const o of k.objectives) {
      const { mode, track } = m.objectives.find((d) => d.id === o.id)!;
      if (o.status === 'active' && (mode === 'keep' || (mode === 'final' && measure(s, k, track) >= o.target))) mark(o, 'done');
    }
    for (const p of foes(s)) p.controller = { kind: 'horde' }; // plus personne aux commandes en face
  }
  k.vars.end = won ? 1 : -1;
  k.vars.hush = s.tick + sec(0.8);
  k.vars.speaking = 0;
  k.toSpawn = [];
  k.talk = [{ since: s.tick, urgent: true, lines: (won ? m.outro.win : m.outro.lose).map(spoken) }];
}

/** Victoire : pendant les répliques de fin, l'armée d'en face se volatilise en partant du front. */
function rout(c: Ctx): void {
  if (c.s.tick % 3 !== 0) return;
  const u = c.s.units.filter((q) => q.team === 1).sort((a, b) => a.x - b.x || a.id - b.id)[0];
  if (!u) return;
  u.fx = [];
  if (u.act === 'spawn' || u.act === 'rise') u.act = 'idle';
  u.stood = true;
  rawDamage(c, u, u.hp * 2, -1, 0, 'energy', 'holy', 1);
}
