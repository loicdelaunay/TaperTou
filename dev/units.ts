/**
 * Atelier des marionnettes (page de développement, non livrée).
 *  - Galerie : toutes les unités jouent l'action choisie.
 *  - Planche : une même action à des instants successifs, côte à côte.
 *  - Bataille : une vraie partie IA contre IA, avec une petite foule qui marche, se bat et meurt.
 * `window.lab` donne les mêmes outils aux captures automatiques (tools/shot.mjs).
 */
import { Container, Graphics, type Renderer, WebGLRenderer } from 'pixi.js';
import { loadManifests } from '../src/app/assets';
import { patchSettings } from '../src/app/store';
import { groundY, type UnitView } from '../src/render/contracts';
import { createUnitFactory } from '../src/render/units/index';
import {
  type AgeId, createMatch, getUnit, type MatchConfig, PLAYER_COLORS, type RaceId, type SimEvent, type SimState, spawnUnit, step, type Unit, type UnitDef, UNITS,
} from '../src/sim/index';
import type { DamageType, EffectKind, SkillId, WeaponFx } from '../src/sim/types';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const host = $('stage');
const query = new URLSearchParams(location.search);

const renderer = new WebGLRenderer();
await renderer.init({ width: innerWidth, height: innerHeight, resolution: 1, antialias: true, background: '#e8dcc2', autoDensity: true });
host.appendChild(renderer.canvas);
const manifests = await loadManifests();
// ?vide : aucune planche, pour voir les pantins de secours. ?qualite=low|medium|high
if (query.has('vide')) for (const k of Object.keys(manifests.units)) delete manifests.units[k];
if (query.has('qualite')) patchSettings({ quality: query.get('qualite') as 'low' | 'medium' | 'high' });
const factory = createUnitFactory(renderer as unknown as Renderer);

const stage = new Container();
const floor = new Graphics();
const world = new Container({ isRenderGroup: true });
const shadows = new Container();
const cast = new Container({ isRenderGroup: true, sortableChildren: true });
world.addChild(shadows, cast);
stage.addChild(floor, world);
const labels = $('labels');

const TICK = 0.05;

/* ───────────────────────── Figurant ───────────────────────── */

function blank(def: UnitDef, id: number, face: 1 | -1): Unit {
  return {
    id, def: def.id, owner: face > 0 ? 0 : 1, team: face > 0 ? 0 : 1, x: 0, y: 60, z: 0, vx: 0, vy: 0, vz: 0, face, hp: 100, maxHp: 100, shield: 0, maxShield: 0,
    stats: null as unknown as Unit['stats'], level: 1, xp: 0, kills: 0, act: 'idle', actT: 9, actDur: 0, skill: -1, weapon: 0, tk: 0, tid: -1, cd: 0, scd: [], fx: [], life: 0,
    risen: 0, stood: false, row: 60, calm: 999, n: 0, ax: 0, ay: 0,
  };
}

type Script = (d: Dummy, tick: number) => void;

class Dummy {
  readonly unit: Unit;
  readonly view: UnitView;
  gone = false;
  private acc = 0;
  private ticks = 0;
  private px = 0;
  private speed = 0;
  constructor(readonly def: UnitDef, private readonly script: Script, readonly face: 1 | -1, color: string, id: number, readonly x0 = 0, readonly y0 = 0) {
    this.unit = blank(def, id, face);
    // Le hasard de la vue vient de son numéro d'ordre : le fixer rend tous les instants d'une planche cohérents.
    (factory as unknown as { count: number }).count = id;
    this.view = factory.create(def, color, face > 0 ? 0 : 1);
    this.tick();
  }

  private tick(): void {
    this.px = this.unit.x;
    this.script(this, this.ticks++);
    this.view.sync(this.unit);
  }

  act(act: Unit['act'], dur = 0): void {
    this.unit.act = act;
    this.unit.actT = 0;
    this.unit.actDur = dur;
  }

  /** Avance d'une image. `track` : la figure reste sur place dans le cadre. */
  step(dt: number, track = true): void {
    if (this.gone) return;
    this.acc += dt;
    while (this.acc >= TICK - 1e-9) {
      this.acc -= TICK;
      this.tick();
    }
    const x = this.px + (this.unit.x - this.px) * (this.acc / TICK);
    // Comme dans la scène : seule la marche en avant compte.
    this.speed = Math.max(0, (this.unit.x - this.px) * this.unit.face) / TICK;
    this.view.animate(dt, this.speed);
    if (this.gone) return;
    const at = this.x0 + (track ? 0 : x);
    this.view.root.position.set(at, this.y0);
    this.view.root.zIndex = this.y0;
    this.view.shadow?.position.set(at, this.y0);
  }

  mount(): this {
    cast.addChild(this.view.root);
    if (this.view.shadow) shadows.addChild(this.view.shadow);
    return this;
  }

  drop(): void {
    this.gone = true;
    this.view.destroy();
  }
}

/* ───────────────────────── Actions ───────────────────────── */

const ticksOf = (s: number): number => Math.max(2, Math.round(s * 20));

const attack = (weapon: 0 | 1): Script => (d, t) => {
  const { unit: u, def } = d;
  const w = weapon === 1 && def.melee ? def.melee : def.weapon;
  u.weapon = weapon;
  u.tk = 1;
  u.calm = 0;
  const cycle = Math.max(ticksOf(w.cooldown), ticksOf(w.windup) + 8);
  const k = (t - 4) % cycle;
  const dur = ticksOf(w.windup);
  if (t < 4) return;
  if (k === 0) d.act('windup', dur);
  else if (k === dur) d.act('recover', 5);
  else if (k === dur + 5) d.act('idle');
  else u.actT++;
};

/** Compétence : celle demandée, posée sur n'importe quelle unité. */
const cast_ = (id: SkillId, dur: number): Script => (d, t) => {
  const { unit: u } = d;
  const k = (t - 4) % (dur + 24);
  u.tk = 1;
  u.calm = 0;
  if (t < 4) return;
  if (k === 0) {
    d.act('cast', dur);
    u.skill = force(d.def, id);
  } else if (k === dur) {
    d.act('recover', 6);
    u.skill = -1;
    if (id === 'blink') {
      u.x += u.face * 170;
      u.face = -u.face as 1 | -1;
    }
  } else if (k === dur + 6) d.act('idle');
  else u.actT++;
};
const forced = new Map<UnitDef, SkillId[]>();
/** Ajoute au besoin la compétence à une copie de la fiche, pour pouvoir l'essayer sur n'importe qui. */
function force(def: UnitDef, id: SkillId): number {
  const i = def.skills.findIndex((s) => s.id === id);
  if (i >= 0) return i;
  (def.skills as { id: SkillId }[]).push({ id });
  forced.set(def, [...(forced.get(def) ?? []), id]);
  return def.skills.length - 1;
}

const dash = (kind: 'charge' | 'leap'): Script => (d, t) => {
  const { unit: u } = d;
  const k = (t - 6) % 44;
  const dur = kind === 'leap' ? 13 : 12;
  u.tk = 1;
  if (t < 6) return;
  if (k === 0) {
    d.act('dash', dur);
    u.skill = force(d.def, kind);
    u.vx = u.face * (kind === 'leap' ? 13 : 15);
    u.vz = kind === 'leap' ? 5.85 : 0;
  } else if (u.act === 'dash') {
    u.actT++;
    u.x += u.vx;
    if (kind === 'leap') {
      u.z = Math.max(0, u.z + u.vz);
      u.vz -= 0.9;
    }
    if (u.actT >= dur) {
      u.vx = u.vz = u.z = 0;
      u.skill = -1;
      d.act('recover', 5);
    }
  } else if (k === dur + 6) d.act('idle');
  else u.actT++;
};

const walk = (k = 1, fx?: EffectKind): Script => (d) => {
  const { unit: u } = d;
  if (u.act !== 'walk') d.act('walk');
  u.actT++;
  u.x += (u.face * d.def.speed * k) / 20;
  if (fx) u.fx = [{ k: fx, t: 40, p: 0.5, src: 0, sid: 0 }];
};

const mood = (fx: EffectKind): Script => (d) => {
  d.unit.actT++;
  d.unit.fx = [{ k: fx, t: 40, p: 0.6, src: 0, sid: 0 }];
};

const death = (type: DamageType, fx: WeaponFx, power: number, back = true): Script => (d, t) => {
  const { unit: u } = d;
  u.tk = 1;
  u.calm = 0;
  u.actT++;
  const dir = (back ? -u.face : u.face) as 1 | -1;
  if (t !== 3) return;
  d.view.flinch(dir, 1, type);
  d.view.hitstop(60);
  d.view.die({ dir, power, type, fx }, () => d.drop());
};

const antic = (id: string): Script => (d, t) => {
  d.unit.actT++;
  // L'atelier force la facétie voulue ; en jeu, elles viennent toutes seules.
  if (t === 6) Object.assign((d.view as unknown as { puppet: object }).puppet, { antic: id, anticT: 0 });
};

const ACTS: Record<string, Script> = {
  marche: walk(), 'marche forcée': walk(1.7), 'à reculons': walk(-0.7), repos: (d) => void d.unit.actT++,
  garde: (d) => { d.unit.actT++; d.unit.tk = 1; d.unit.calm = 0; },
  attaque: attack(0), 'corps à corps': attack(1),
  charge: dash('charge'), bond: dash('leap'),
  'cri de guerre': cast_('warcry', 9), 'onde de choc': cast_('stomp', 11), assommer: cast_('bash', 7), grenade: cast_('grenade', 9), rafale: cast_('volley', 9), surgir: cast_('blink', 6),
  apparition: (d, t) => { if (t % 40 === 0) { d.act('spawn', 8); if (t === 0) d.unit.actT = 0; } else if (t % 40 === 8) d.act('walk'); else d.unit.actT++; if (t % 40 < 16) d.unit.x += (d.unit.face * d.def.speed * 1.4) / 20; else if (d.unit.act === 'walk') d.act('idle'); },
  relève: (d, t) => { if (t === 0) d.act('rise', 16); else if (t === 16) d.act('idle'); else d.unit.actT++; },
  étourdie: (d) => { if (d.unit.act !== 'stun') d.act('stun'); d.unit.actT++; d.unit.fx = [{ k: 'stun', t: 40, p: 1, src: 0, sid: 0 }]; },
  'demi-tour': (d, t) => { d.unit.actT++; d.unit.tk = 1; if (t > 3 && t % 24 === 4) d.unit.face = -d.unit.face as 1 | -1; },
  'coup léger': (d, t) => { d.unit.actT++; d.unit.tk = 1; if (t % 26 === 4) { d.view.flinch(-d.face as 1 | -1, 0.25, 'pierce'); d.view.hitstop(40); } },
  'gros coup': (d, t) => { d.unit.actT++; d.unit.tk = 1; if (t % 30 === 4) { d.view.flinch(-d.face as 1 | -1, 0.95, 'blunt'); d.view.hitstop(110); } },
  'coup dans le dos': (d, t) => { d.unit.actT++; d.unit.tk = 1; if (t % 30 === 4) { d.view.flinch(d.face, 0.95, 'slash'); d.view.hitstop(110); } },
  projetée: (d, t) => { const { unit: u } = d; u.actT++; u.tk = 1; if (t % 40 === 4) { u.vz = 6; d.view.flinch(-d.face as 1 | -1, 1, 'explosive'); } if (u.vz !== 0 || u.z > 0) { u.z += u.vz; u.vz -= 0.9; if (u.z <= 0) u.z = u.vz = 0; } },
  peur: (d) => { walk(0.9, 'fear')(d, 0); d.unit.face = -d.face as 1 | -1; },
  ralentie: walk(0.5, 'slow'), empoisonnée: mood('poison'), rouillée: mood('sunder'), 'en feu': mood('burn'), fumigène: mood('evade'),
  invulnérable: mood('invuln'),
  bouclier: (d, t) => { d.unit.actT++; const k = t % 60; d.unit.shield = k < 8 ? 0 : k < 40 ? 50 - (k > 20 ? 12 : 0) : 0; if (k === 21) d.view.flinch(-d.face as 1 | -1, 0.3, 'pierce'); },
  grades: (d, t) => { d.unit.actT++; d.unit.level = 1 + (Math.floor(t / 14) % 5); },
  'rang 3': (d) => { d.unit.actT++; d.unit.level = 3; }, 'rang 5': (d) => { d.unit.actT++; d.unit.level = 5; },
  'mort épée': death('slash', 'sword', 0.6), 'mort morsure': death('slash', 'bite', 0.6), 'mort massue': death('blunt', 'club', 0.3), 'mort massue forte': death('blunt', 'hammer', 1.6),
  'mort piétinée': death('blunt', 'stomp', 0.8), 'mort flèche': death('pierce', 'arrow', 0.4), 'mort fusil lourd': death('pierce', 'sniper', 1.8), 'mort explosion': death('explosive', 'rocket', 1.2),
  'mort feu': death('energy', 'flame', 0.5), 'mort laser': death('energy', 'laser', 0.8), 'mort poison': death('pierce', 'poison', 0), 'mort acide': death('energy', 'acid', 0.2),
  'fin d’invocation': death('energy', 'soul', 0), 'mort dans le dos': death('pierce', 'spear', 0.4, false),
  'facétie regard': antic('look'), 'facétie sauts': antic('hops'), 'facétie bâillement': antic('yawn'), 'facétie éternuement': antic('sneeze'), 'facétie pirouette': antic('twirl'),
  'facétie sieste': antic('doze'), 'facétie entraînement': antic('practice'), 'facétie toux': antic('cough'), 'facétie looping': antic('loop'), 'facétie soupir': antic('sigh'),
};

/* ───────────────────────── Bataille ───────────────────────── */

interface Actor { view: UnitView; px: number; py: number; x: number; y: number; sx: number; dying: boolean; gone: boolean; speed: number }

class Battle {
  readonly state: SimState;
  readonly actors = new Map<number, Actor>();
  private acc = 0;
  center: number;
  constructor(seed: number, age: AgeId, races: [RaceId, RaceId], perSide: number, private readonly refill = true) {
    const player = (race: RaceId, team: 0 | 1): MatchConfig['players'][number] => ({
      name: race, title: '', team, slot: 0, race, color: team ? 3 : 0, controller: { kind: 'ai', difficulty: 'normal', personality: 'rusher' },
    });
    this.state = createMatch({ mode: 'skirmish', seed, pace: 'fast', map: 'canyon', mutators: [], startAge: age, maxAge: 5, missionId: null, players: [player(races[0], 0), player(races[1], 1)] });
    this.center = this.state.width / 2;
    this.crowd(perSide, 260);
  }

  private crowd(n: number, gap: number): void {
    const { state } = this;
    for (const p of state.players) {
      const pool = Object.values(UNITS).filter((d) => d.race === p.race && (d.age === p.age || d.role === 'champion') && d.role !== 'summon');
      const dir = p.team === 0 ? -1 : 1;
      for (let i = 0; i < n; i++) {
        const def = pool[i % pool.length]!;
        if (def.role === 'champion' && i >= pool.length) continue;
        if (def.role === 'giant' && i > pool.length * 2) continue;
        const u = spawnUnit(state, p, def.id, { x: this.center + dir * (gap + i * 26), act: 'walk', level: 1 + (i % 5) });
        u.y = 8 + ((i * 47) % 114);
        u.row = u.y;
      }
    }
  }

  advance(dt: number): void {
    this.acc += dt;
    while (this.acc >= TICK - 1e-9) {
      this.acc -= TICK;
      const events = step(this.state);
      this.sync();
      for (const e of events) this.react(e);
      const alive = [0, 0];
      for (const u of this.state.units) alive[u.team]!++;
      if (this.refill && Math.min(...(alive as [number, number])) < 5) this.crowd(8, 520);
    }
    const alpha = this.acc / TICK;
    for (const [id, a] of this.actors) {
      if (a.gone) {
        a.view.destroy();
        this.actors.delete(id);
        continue;
      }
      const x = a.px + (a.x - a.px) * alpha;
      const y = groundY(a.py + (a.y - a.py) * alpha);
      if (dt > 0) a.speed += (Math.abs(x - a.sx) / dt - a.speed) * Math.min(1, dt * 18);
      a.sx = x;
      a.view.root.position.set(x, y);
      a.view.root.zIndex = y;
      a.view.shadow?.position.set(x, y);
      a.view.animate(dt, a.speed);
    }
  }

  private sync(): void {
    for (const u of this.state.units) {
      let a = this.actors.get(u.id);
      if (!a) {
        const view = factory.create(getUnit(u.def), PLAYER_COLORS[u.team ? 3 : 0], u.team);
        a = { view, px: u.x, py: u.y, x: u.x, y: u.y, sx: u.x, dying: false, gone: false, speed: 0 };
        this.actors.set(u.id, a);
        cast.addChild(view.root);
        if (view.shadow) shadows.addChild(view.shadow);
      }
      a.px = a.x;
      a.py = a.y;
      a.x = u.x;
      a.y = u.y;
      if (Math.abs(a.x - a.px) > 150) a.px = a.x;
      a.view.sync(u);
    }
  }

  private react(e: SimEvent): void {
    if (e.k === 'hit' && e.dstKind === 1) {
      const a = this.actors.get(e.dst);
      const u = this.state.units.find((v) => v.id === e.dst);
      const force = Math.min(1, 0.12 + (1.5 * e.dmg) / (u?.maxHp ?? 200) + (e.crit ? 0.28 : 0) + (e.lethal ? 0.2 : 0));
      const chip = e.src < 0 && force < 0.25;
      a?.view.flinch(e.dir, chip ? 0.08 : force, e.type);
      if (!chip) {
        a?.view.hitstop(34 + 96 * force);
        this.actors.get(e.src)?.view.hitstop(30 + 70 * force);
      }
    } else if (e.k === 'death') {
      const a = this.actors.get(e.unit);
      if (!a || a.dying) return;
      a.dying = true;
      a.px = a.x;
      a.py = a.y;
      a.view.die({ dir: e.dir, power: e.power, type: e.type, fx: e.fx }, () => (a.gone = true));
    }
  }

  clear(): void {
    for (const a of this.actors.values()) a.view.destroy();
    this.actors.clear();
  }
}

/* ───────────────────────── Page ───────────────────────── */

type Mode = 'gallery' | 'strip' | 'crowd';
let mode: Mode = (query.get('mode') as Mode) ?? 'gallery';
let dummies: Dummy[] = [];
let battle: Battle | null = null;
let paused = false;
const ui = { unit: $<HTMLSelectElement>('unit'), act: $<HTMLSelectElement>('act'), speed: $<HTMLInputElement>('speed'), zoom: $<HTMLInputElement>('zoom'), page: $<HTMLInputElement>('page'), info: $('info') };
for (const d of Object.values(UNITS)) ui.unit.add(new Option(`${d.id} · ${d.name.fr}`, d.id));
for (const a of Object.keys(ACTS)) ui.act.add(new Option(a, a));
ui.unit.value = query.get('unit') ?? 'humans_0_melee';
ui.act.value = query.get('act') ?? 'marche';

function clear(): void {
  for (const d of dummies) if (!d.gone) d.drop();
  dummies = [];
  battle?.clear();
  battle = null;
  labels.replaceChildren();
}

function label(text: string, x: number, y: number): void {
  const s = document.createElement('span');
  s.textContent = text;
  s.style.left = `${x}px`;
  s.style.top = `${y}px`;
  labels.append(s);
}

function backdrop(lines: number[], w: number, h: number): void {
  floor.clear().rect(0, 0, w, h).fill('#e8dcc2');
  for (const y of lines) floor.rect(0, y - 16, w, 40).fill('#d4b98c');
}

export interface Row {
  unit: string;
  act: string;
  /** Nombre d'instants, premier instant et écart, en secondes. */
  n?: number;
  t0?: number;
  dt?: number;
  face?: 1 | -1;
  color?: number;
  id?: number;
  /** Vraies positions au sol, au lieu d'une case par instant : montre si le pied glisse. */
  strobe?: boolean;
}

/** Planche d'instants successifs. Renvoie une promesse tenue quand tout est dessiné. */
async function sheet(rows: Row[], o: { h?: number; zoom?: number; w?: number } = {}): Promise<string> {
  paused = true;
  clear();
  document.body.classList.add('nu');
  world.position.set(0, 0);
  const w = o.w ?? innerWidth;
  const zoom = o.zoom ?? 1;
  world.scale.set(zoom);
  const h = o.h ?? Math.floor(innerHeight / rows.length);
  await Promise.all(rows.map((r) => factory.preload(getUnit(r.unit), '#ffffff')));
  const lines: number[] = [];
  rows.forEach((r, i) => {
    const def = getUnit(r.unit);
    const n = r.n ?? 10;
    const ground = i * h + h - 26;
    lines.push(ground);
    const cell = w / n;
    label(`${r.unit} · ${r.act}`, 4, i * h + 2);
    for (let c = 0; c < n; c++) {
      const t = (r.t0 ?? 0) + c * (r.dt ?? 0.1);
      const x = r.strobe ? 90 : (c + 0.5) * cell;
      const d = new Dummy(def, ACTS[r.act]!, r.face ?? 1, PLAYER_COLORS[r.color ?? 0]!, r.id ?? 7, x / zoom, ground / zoom).mount();
      d.view.root.visible = false;
      const steps = Math.round(t * 60);
      for (let k = 0; k < steps; k++) {
        if (k === steps - 1) d.view.root.visible = true;
        d.step(1 / 60, !r.strobe);
      }
      if (steps === 0) d.view.root.visible = true;
      if (steps === 0) d.step(1e-4, !r.strobe);
      if (!r.strobe) label(`${t.toFixed(2)}`, c * cell + cell / 2 - 10, ground + 8);
      dummies.push(d);
    }
  });
  backdrop(lines, innerWidth, innerHeight);
  renderer.render(stage);
  return `${dummies.length} figures`;
}

/** Galerie figée : toutes les unités données, à un instant de l'action. */
async function wall(ids: string[], act: string, t: number, o: { cols?: number; zoom?: number; h?: number; color?: number } = {}): Promise<string> {
  paused = true;
  clear();
  document.body.classList.add('nu');
  world.position.set(0, 0);
  const zoom = o.zoom ?? 0.6;
  world.scale.set(zoom);
  const cols = o.cols ?? 8;
  const h = o.h ?? 200;
  await Promise.all(ids.map((id) => factory.preload(getUnit(id), '#ffffff')));
  const lines = new Set<number>();
  ids.forEach((id, i) => {
    const cell = innerWidth / cols;
    const x = ((i % cols) + 0.5) * cell;
    const y = Math.floor(i / cols) * h + h - 24;
    lines.add(y);
    const d = new Dummy(getUnit(id), ACTS[act]!, 1, PLAYER_COLORS[(o.color ?? i) % PLAYER_COLORS.length]!, i + 1, x / zoom, y / zoom).mount();
    for (let k = 0; k < Math.max(1, Math.round(t * 60)); k++) d.step(1 / 60);
    label(id, (i % cols) * cell + 4, y + 6);
    dummies.push(d);
  });
  backdrop([...lines], innerWidth, innerHeight);
  renderer.render(stage);
  return `${ids.length} unités`;
}

function start(): void {
  clear();
  paused = false;
  const zoom = Number(ui.zoom.value);
  world.scale.set(zoom);
  world.position.set(0, 0);
  const act = ACTS[ui.act.value]!;
  if (mode === 'crowd') {
    battle = new Battle(Number(query.get('seed') ?? 5), Number(query.get('age') ?? 2) as AgeId, (query.get('races')?.split(',') ?? ['humans', 'humans']) as [RaceId, RaceId], Number(query.get('n') ?? 24));
    backdrop([], innerWidth, innerHeight);
    floor.rect(0, innerHeight * 0.5, innerWidth, innerHeight).fill('#d4b98c');
    return;
  }
  if (mode === 'strip') return void sheet([{ unit: ui.unit.value, act: ui.act.value, n: 12, dt: 0.08 }], { h: innerHeight * 0.6, zoom });
  document.body.classList.remove('nu');
  const all = Object.values(UNITS);
  const cols = Math.max(3, Math.floor(innerWidth / (210 * zoom)));
  const rows = Math.max(1, Math.floor(innerHeight / (230 * zoom)));
  const page = all.slice(Number(ui.page.value) * cols * rows, (Number(ui.page.value) + 1) * cols * rows);
  const lines: number[] = [];
  page.forEach((def, i) => {
    const x = ((i % cols) + 0.5) * (innerWidth / cols);
    const y = (Math.floor(i / cols) + 1) * (innerHeight / rows) - 34;
    if (i % cols === 0) lines.push(y);
    dummies.push(new Dummy(def, act, 1, PLAYER_COLORS[i % PLAYER_COLORS.length]!, i + 1, x / zoom, y / zoom).mount());
    label(def.name.fr, x - 40, y + 14);
  });
  backdrop(lines, innerWidth, innerHeight);
}

let last = performance.now();
let cost = 0;
function frame(dt: number): void {
  const a = performance.now();
  if (battle) {
    battle.advance(dt);
    const zoom = world.scale.x;
    let sum = 0;
    let n = 0;
    for (const v of battle.actors.values()) {
      sum += v.x;
      n++;
    }
    if (n) battle.center += (sum / n - battle.center) * Math.min(1, dt * 2 + 0.001);
    world.position.set(innerWidth / 2 - battle.center * zoom, innerHeight * 0.62);
  } else {
    for (const d of dummies) d.step(dt);
    // Une figure morte revient au bout d'un moment, pour regarder sa fin en boucle.
    dummies.forEach((d, i) => {
      if (d.gone) dummies[i] = new Dummy(d.def, ACTS[ui.act.value]!, d.face, PLAYER_COLORS[i % PLAYER_COLORS.length]!, i + 1, d.x0, d.y0).mount();
    });
  }
  const b = performance.now();
  renderer.render(stage);
  cost += (b - a - cost) * 0.05;
  ui.info.textContent = `${battle ? battle.actors.size : dummies.length} figures\nanimation ${cost.toFixed(2)} ms par image`;
}
function loop(now: number): void {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000) * Number(ui.speed.value);
  last = now;
  if (!paused) frame(dt);
}

/** Bataille avancée d'un coup jusqu'à l'instant t, puis dessinée. */
function fight(o: { t: number; seed?: number; age?: AgeId; races?: [RaceId, RaceId]; n?: number; zoom?: number; x?: number }): string {
  paused = true;
  if (!battle) {
    clear();
    document.body.classList.add('nu');
    battle = new Battle(o.seed ?? 5, o.age ?? 2, o.races ?? ['humans', 'humans'], o.n ?? 24);
    backdrop([], innerWidth, innerHeight);
    floor.rect(0, innerHeight * 0.5, innerWidth, innerHeight).fill('#d4b98c');
  }
  world.scale.set(o.zoom ?? 1);
  const from = battle.state.tick * TICK;
  for (let k = 0; k < Math.round((o.t - from) * 60); k++) battle.advance(1 / 60);
  battle.center = o.x ?? battle.state.width / 2;
  frame(1e-4);
  return `${battle.actors.size} figures, ${cost.toFixed(2)} ms`;
}

$('pause').onclick = () => (paused = !paused);
$('step').onclick = () => { paused = true; frame(1 / 60); };
$('again').onclick = start;
for (const el of [ui.unit, ui.act, ui.zoom, ui.page]) el.onchange = start;
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.onclick = () => { mode = b.dataset.mode as Mode; start(); };

/** Portraits de la boutique, sur damier pour voir la transparence. */
async function faces(ids: string[], size: number): Promise<string> {
  paused = true;
  clear();
  document.body.classList.add('nu');
  labels.style.cssText = 'position:absolute;inset:0;background:repeating-conic-gradient(#bbb 0 25%,#ddd 0 50%) 0 0/24px 24px';
  const urls = await Promise.all(ids.map((id, i) => factory.portrait(getUnit(id), PLAYER_COLORS[i % PLAYER_COLORS.length]!, size)));
  for (const u of urls) {
    const img = new Image(size, size);
    img.src = u;
    img.style.margin = '4px';
    labels.append(img);
    await img.decode();
  }
  return `${urls.length} portraits`;
}

/** Coût d'une image quand toutes ces troupes marchent et se battent : animation seule, puis envoi à la carte graphique. */
async function perf(count: number, zoom: number, images = 120): Promise<Record<string, number>> {
  paused = true;
  clear();
  document.body.classList.add('nu');
  // Fenêtre minuscule : on mesure le travail du processeur, pas le remplissage des pixels (logiciel dans les captures).
  renderer.resize(64, 36);
  world.scale.set(zoom);
  world.position.set(0, 0);
  const ids = Object.keys(UNITS).filter((id) => /_[23]_/.test(id));
  await Promise.all(ids.map((id) => factory.preload(getUnit(id), '#ffffff')));
  const acts = ['marche', 'attaque', 'marche', 'corps à corps', 'gros coup', 'marche', 'rang 3', 'en feu', 'mort épée', 'mort explosion'];
  for (let i = 0; i < count; i++) {
    const def = getUnit(ids[i % ids.length]!);
    const y = 300 + ((i * 53) % 150);
    dummies.push(new Dummy(def, ACTS[acts[i % acts.length]!]!, i % 2 ? 1 : -1, PLAYER_COLORS[i % 4]!, i + 1, (40 + ((i * 97) % 1840)) / zoom, y / zoom).mount());
  }
  const anim: number[] = [];
  const draw: number[] = [];
  const gl = renderer.gl as WebGL2RenderingContext;
  let calls = 0;
  const raw = gl.drawElements.bind(gl);
  gl.drawElements = (...a: Parameters<WebGL2RenderingContext['drawElements']>) => {
    calls++;
    raw(...a);
  };
  for (let k = 0; k < images; k++) {
    const a = performance.now();
    for (const d of dummies) d.step(1 / 60);
    const b = performance.now();
    renderer.render(stage);
    const c = performance.now();
    if (k >= 30) {
      anim.push(b - a);
      draw.push(c - b);
    }
    if (k % 20 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  gl.drawElements = raw;
  renderer.resize(innerWidth, innerHeight);
  const median = (list: number[]): number => +list.sort((x, y) => x - y)[list.length >> 1]!.toFixed(2);
  return { figures: count, animation: median(anim), envoi: median(draw), appels: +(calls / images).toFixed(1) };
}

const lab = { sheet, wall, fight, faces, perf, factory, renderer, units: Object.keys(UNITS), acts: Object.keys(ACTS), portrait: (id: string, color: string, size: number) => factory.portrait(getUnit(id), color, size) };
declare global {
  interface Window { lab: typeof lab }
}
window.lab = lab;
if (!query.has('nu')) {
  start();
  requestAnimationFrame(loop);
} else document.body.classList.add('nu');
