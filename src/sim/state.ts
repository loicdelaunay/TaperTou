import type { AgeId, BaseState, MatchConfig, PlayerState, SimState, Unit, UnitDef, UnitStats } from './types';
import {
  HEAL_BODY, LANE_DEPTH, LEVEL_CRIT, LEVEL_DMG, LEVEL_HP, LEVEL_XP, MAX_LEVEL, MAX_SOCKETS, START_GOLD, TICK_RATE, TURRET_SOCKETS_BY_AGE,
} from './constants';
import { type Ctx, skillsOf } from './ctx';
import { AGES } from './data/ages';
import { getUnit } from './data/index';
import { baseCenter, dirOf, gateOf, worldWidth } from './layout';
import { blankMods, computeMods, hasFlag } from './mods';
import { fullConfig, startMode } from './modes/setup';
import { randRange } from './rng';

/* ───────────────────────── Création d'une partie ───────────────────────── */

export function createMatch(asked: MatchConfig): SimState {
  // En survie et en campagne, le salon ne remplit que le camp gauche : le mode ajoute le camp adverse et ses règles.
  const config = fullConfig(asked);
  const s: SimState = {
    v: 1,
    tick: 0,
    rng: config.seed >>> 0,
    nextId: 1,
    config,
    width: worldWidth(config),
    players: [],
    units: [],
    projectiles: [],
    zones: [],
    corpses: [],
    outposts: [],
    scheduled: [],
    survival: null,
    campaign: null,
    suddenDeath: -1,
    winner: null,
    endTick: -1,
  };
  config.players.forEach((setup, id) => {
    const age = setup.age ?? config.startAge;
    const p: PlayerState = {
      id,
      team: setup.team,
      slot: setup.slot,
      name: setup.name,
      title: setup.title,
      color: setup.color,
      race: setup.race,
      controller: setup.controller,
      alive: true,
      gold: Math.round(START_GOLD * AGES[age]!.costMul),
      xp: 0,
      age,
      evolving: null,
      mine: age * 2,
      queue: [],
      roleLevel: { melee: 0, ranged: 0, heavy: 0, fast: 0, special: 0 },
      techs: [],
      research: null,
      powers: [0, 0, 0],
      champion: { status: 'ready', t: 0, level: 1, xp: 0, unit: -1 },
      base: makeBase(config, setup, age),
      mods: blankMods(),
      stats: {
        trained: 0, kills: 0, losses: 0, dmgUnits: 0, dmgStructs: 0, goldEarned: 0, goldSpent: 0,
        crits: 0, ricochets: 0, parries: 0, powers: 0, techs: 0,
        bestUnit: { def: '', kills: 0, level: 0 },
        ageAt: AGES.map((a) => (a.id <= age ? 0 : -1)),
      },
      ai: null,
    };
    s.players.push(p);
  });
  for (const p of s.players) refreshPlayer(s, p, true);
  if (config.mode === 'skirmish') s.outposts.push({ x: s.width / 2, owner: -1, prog: 0, cd: 0 });
  startMode(s);
  return s;
}

function makeBase(config: MatchConfig, setup: MatchConfig['players'][number], age: AgeId): BaseState {
  const hp = AGES[age]!.baseHp;
  return {
    x: baseCenter(config, setup),
    gate: gateOf(config, setup),
    hp,
    maxHp: hp,
    shield: 0,
    maxShield: 0,
    calm: 0,
    wall: { level: 0, hp: 0, maxHp: 0 },
    trap: { level: 0, cd: 0 },
    sockets: Array.from({ length: TURRET_SOCKETS_BY_AGE[age] }, () => null),
  };
}

/** À appeler quand l'âge, les technologies ou les améliorations d'un joueur changent. */
export function refreshPlayer(s: SimState, p: PlayerState, first = false): void {
  p.mods = computeMods(s, p);
  // Base : les PV gagnés avec l'âge sont ajoutés, jamais retirés.
  const max = Math.round(AGES[p.age]!.baseHp * p.mods.baseHp);
  const gain = max - p.base.maxHp;
  p.base.maxHp = max;
  if (p.base.hp > 0) p.base.hp = first ? max : Math.min(max, Math.max(1, p.base.hp + Math.max(0, gain)));
  p.base.maxShield = hasFlag(p, 'baseShield') ? Math.round(max * 0.12) : 0;
  const sockets = Math.min(MAX_SOCKETS, TURRET_SOCKETS_BY_AGE[p.age] + p.mods.sockets);
  while (p.base.sockets.length < sockets) p.base.sockets.push(null);
  for (const u of s.units) if (u.owner === p.id) refreshUnit(s, u);
}

/* ───────────────────────── Unités ───────────────────────── */

/** Échelle d'âge d'une unité : celle de sa fiche, sauf champion et invocations qui suivent leur propriétaire. */
export function scaleOf(def: UnitDef, age: AgeId): { hp: number; dmg: number; armor: number } {
  if (def.role !== 'champion' && def.role !== 'summon') return { hp: 1, dmg: 1, armor: 1 };
  const from = AGES[def.role === 'champion' ? 0 : def.age]!;
  const to = AGES[age]!;
  return { hp: to.hpMul / from.hpMul, dmg: to.dmgMul / from.dmgMul, armor: to.armor / from.armor };
}

export function computeStats(p: PlayerState, u: Unit, def: UnitDef): { stats: UnitStats; maxHp: number } {
  const r = p.mods.role[def.role];
  const lv = u.level - 1;
  const sc = scaleOf(def, u.boss?.age ?? p.age);
  const st: UnitStats = {
    dmg: r.dmg * (1 + LEVEL_DMG * lv) * sc.dmg * (u.boss?.dmg ?? 1),
    meleeDmg: hasFlag(p, 'bayonet') ? 2 : 1,
    pen: r.pen * sc.armor,
    armor: def.armor * r.armor * sc.armor,
    range: r.range,
    speed: (def.speed * r.speed) / TICK_RATE,
    haste: r.haste,
    crit: def.crit + r.crit + LEVEL_CRIT * lv,
    critMult: def.critMult + r.critMult,
    dodge: def.dodge + r.dodge,
    parry: r.parry + (def.melee && hasFlag(p, 'bayonet') ? 0.15 : 0),
    ricochet: def.ricochet + r.ricochet,
    lifesteal: r.lifesteal,
    regen: 0,
    skillCd: r.skillCd * (u.level >= MAX_LEVEL ? 0.7 : 1),
    structMul: 1,
  };
  const hpMul = r.hp * (1 + LEVEL_HP * lv) * sc.hp * (u.boss?.hp ?? 1);
  let regen = r.regen;
  for (const k of skillsOf(u)) {
    if (k.id === 'dodge') st.dodge += k.chance;
    else if (k.id === 'parry') st.parry += k.chance;
    else if (k.id === 'lifesteal') st.lifesteal += k.ratio;
    else if (k.id === 'regen') regen += k.rate;
    else if (k.id === 'shell') st.ricochet += k.ricochet;
    else if (k.id === 'siege') st.structMul *= k.mul;
  }
  const maxHp = Math.max(1, Math.round(def.hp * hpMul));
  // La vie en plus d'un boss ne se régénère pas plus vite, sinon il serait increvable.
  const body = HEAL_BODY * AGES[u.boss?.age ?? (def.role === 'champion' || def.role === 'summon' ? p.age : def.age)]!.hpMul;
  st.regen = (regen * Math.min(maxHp / (u.boss?.hp ?? 1), body)) / TICK_RATE;
  st.dodge = Math.min(0.6, st.dodge);
  st.parry = Math.min(0.6, st.parry);
  st.crit = Math.min(0.9, st.crit);
  return { stats: st, maxHp };
}

/** Recalcule les stats en gardant la proportion de PV. Sans effet sur une unité tombée ce tick : on ne ressuscite personne. */
export function refreshUnit(s: SimState, u: Unit): void {
  if (u.hp <= 0) return;
  const def = getUnit(u.def);
  const p = s.players[u.owner]!;
  const { stats, maxHp } = computeStats(p, u, def);
  const ratio = u.hp / u.maxHp;
  u.stats = stats;
  u.maxHp = maxHp;
  u.hp = Math.min(maxHp, ratio * maxHp);
}

export interface SpawnOptions {
  x?: number;
  y?: number;
  level?: number;
  /** Secondes de vie (invocations, renforts de passage). */
  life?: number;
  act?: 'spawn' | 'rise' | 'walk';
  hp?: number; // fraction
  /** Scénarios et vagues (voir Unit). */
  key?: string;
  boss?: Unit['boss'];
  order?: Unit['order'];
  muster?: boolean;
}

export function spawnUnit(s: SimState, p: PlayerState, defId: string, o: SpawnOptions = {}): Unit {
  const def = getUnit(defId);
  const dir = dirOf(p.team);
  const y = o.y ?? randRange(s, 12, LANE_DEPTH - 12);
  const act = o.act ?? 'spawn';
  const level = Math.min(MAX_LEVEL, Math.max(o.level ?? 1, hasFlag(p, 'startLevel2') ? 2 : 1));
  const u: Unit = {
    id: s.nextId++,
    def: defId,
    owner: p.id,
    team: p.team,
    x: o.x ?? p.base.gate - dir * 110,
    y,
    z: 0,
    vx: 0, vy: 0, vz: 0,
    face: dir,
    hp: 1, maxHp: 0, shield: 0, maxShield: 0,
    stats: null as unknown as UnitStats,
    level,
    // L'expérience déjà acquise à ce niveau : la suite de la progression reste la même pour tous.
    xp: level > 1 ? LEVEL_XP[level - 2]! : 0,
    kills: 0,
    act,
    actT: 0,
    actDur: act === 'rise' ? 16 : act === 'spawn' ? 8 : 0,
    skill: -1,
    weapon: 0,
    tk: 0,
    tid: -1,
    cd: Math.floor(randRange(s, 0, 8)),
    scd: [],
    fx: [],
    life: o.life ? Math.round(o.life * TICK_RATE) : 0,
    risen: 0,
    stood: false,
    row: y,
    calm: 999,
    n: 0,
    ax: 0,
    ay: 0,
    ...(o.key ? { key: o.key } : {}),
    ...(o.boss ? { boss: { ...o.boss } } : {}),
    ...(o.order ? { order: { ...o.order } } : {}),
    ...(o.muster ? { muster: true } : {}),
  };
  const { stats, maxHp } = computeStats(p, u, def);
  u.stats = stats;
  u.maxHp = maxHp;
  u.hp = maxHp * (o.hp ?? 1);
  if (hasFlag(p, 'faraday')) {
    u.maxShield = Math.round(maxHp * 0.15);
    u.shield = u.maxShield;
  }
  // Premier usage d'une compétence : un tiers du temps de recharge, pour qu'elle serve dès le premier combat.
  const actives = def.technique ? [...def.skills, def.technique] : def.skills;
  u.scd = actives.map((k) => ('cd' in k ? Math.round(k.cd * TICK_RATE * 0.33) : 0));
  s.units.push(u);
  return u;
}

/** Crée une unité et l'annonce au rendu. */
export function bringIn(c: Ctx, p: PlayerState, defId: string, o: SpawnOptions = {}): Unit {
  const u = spawnUnit(c.s, p, defId, o);
  c.ev.push({ k: 'spawn', unit: u.id, def: defId, owner: p.id, x: u.x, y: u.y });
  return u;
}
