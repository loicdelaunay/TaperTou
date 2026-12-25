/**
 * Page d'essai de l'interface de bataille, sur une vraie partie locale. Rien de ce fichier n'est livré.
 *
 * /dev/hud.html?age=2&race=humans&foe=undead&team=3&skip=60
 *   lang=fr|en · scale=1.2 · games=0 (parties jouées, donc bulles d'aide)
 *   mode=skirmish|survival|campaign · mission=humans_1 · team=1..3 · me=-1 (spectateur) · race, foe (liste) · age · map
 *   skip=secondes simulées d'avance, tout le monde joué par l'ordinateur · base=20 (% de PV) · gold · xp=% · techs=n · queue=n
 *   crowd=160 (troupes posées au milieu) · power=secondes de recharge · champion=alive|dead · build=1 (défenses en place) · dead=1 · late=secondes avant la mort subite
 *   work=secondes de travaux restantes sur le mur · siege=1 (ennemis devant la porte) · aid=18 (coup de pouce, en %) · rallies=1 (sursauts déjà faits) · band=2 (troupes qui se rassemblent)
 *   open=tech|menu|help|options|socket|built|chat|scores|wheel|aim|gift · tip=sélecteur CSS à survoler
 *   show=era|star|foe|boss|wave|fallen|down|sudden|rally|rallyfoe|versus|mission · notes=1 · talk=1 · hold=pause|own|hostLost|waiting
 *   lan=1 (se fait passer pour une partie en réseau) · speed=1 · freeze=1 (fige la partie après la mise en place)
 *   rendu=vrai (le vrai moteur de rendu, sinon une doublure dessinée ici) · rendu=vide (rien : pour mesurer le coût de l'interface seule)
 *   rendu=partie (le véritable écran de bataille : rideau, son, fin de partie)
 */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import '../src/ui/theme.css';
import { art, assetUrl, loadManifests, unitSheet, type Frame } from '../src/app/assets';
import { LocalSession } from '../src/app/local-session';
import { DEFAULT_PROFILE, DEFAULT_SETTINGS, profile, session as current, settings } from '../src/app/store';
import type { AudioEngine } from '../src/audio/contracts';
import { groundY, type BattleRenderer, type Pick } from '../src/render/contracts';
import { unitPortrait } from '../src/render/units/portrait';
import {
  LANE_DEPTH, PACE, PLAYER_COLORS, RACE_IDS, RALLY_RADIUS, SHOP_ROLES, TECHS, TICK_RATE, TURRET_TYPES, WALL_TIME, evolveInfo, getUnit, refreshPlayer, socketPos, spawnUnit, step, techStatus, wallHpAt,
  type AgeId, type GameMode, type MapId, type MatchConfig, type PlayerSetup, type RaceId, type SimEvent, type SimState,
} from '../src/sim/index';
import { Hud } from '../src/ui/hud/index';
import { TipLayer } from '../src/ui/kit/index';
import { watchZone } from '../src/ui/kit/zone';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/* ───────────────────────── Partie ───────────────────────── */

const NAMES = [['Zoé', 'Mme Bourrin', 'Kevin 3000'], ['Gégé la Tatane', 'Prof. Ouille', 'Dédé Déluge']];

function makeConfig(): MatchConfig {
  const size = num('team', 1);
  const mode = (q.get('mode') ?? 'skirmish') as GameMode;
  const mine = (q.get('race') ?? 'humans').split(',') as RaceId[];
  const foes = (q.get('foe') ?? 'undead').split(',') as RaceId[];
  const players: PlayerSetup[] = [];
  for (const team of [0, 1] as const) {
    if (team === 1 && mode !== 'skirmish') continue;
    for (let slot = 0; slot < size; slot++) {
      const list = team === 0 ? mine : foes;
      players.push({
        name: NAMES[team]![slot]!, title: 'rookie', team, slot, race: list[slot] ?? RACE_IDS[(slot * 2 + team) % 4]!, color: team * 3 + slot,
        controller: { kind: 'ai', difficulty: team === 0 ? 'hard' : 'normal', personality: 'balanced' },
      });
    }
  }
  const age = num('age', 0) as AgeId;
  return {
    mode, seed: num('seed', 7), pace: 'normal', map: (q.get('map') ?? 'canyon') as MapId, mutators: q.has('defi') ? [q.get('defi') as 'noTurrets'] : [], startAge: age, maxAge: 5,
    players, missionId: mode === 'campaign' ? (q.get('mission') ?? 'humans_1') : null,
  };
}

function prepare(session: LocalSession): void {
  const s = session.state;
  const me = s.players[session.me];
  for (let i = 0; i < num('skip', 0) * TICK_RATE; i++) step(s, []);
  if (!me) return;
  me.controller = { kind: 'human' };
  me.ai = null;
  if (q.has('techs')) {
    for (let i = 0; i < num('techs', 0); i++) {
      const t = TECHS.find((x) => (!x.race || x.race === me.race) && techStatus(me, x) === 'available');
      if (t) me.techs.push(t.id);
    }
    const next = TECHS.find((x) => (!x.race || x.race === me.race) && techStatus(me, x) === 'available');
    if (next) me.research = { tech: next.id, t: 300, total: 480, paid: 100 };
  }
  refreshPlayer(s, me);
  if (q.has('build')) {
    me.base.sockets = me.base.sockets.map((_, i) => (i === 2 ? null : { type: TURRET_TYPES[i % 4]!, age: (i === 1 ? Math.max(0, me.age - 1) : me.age) as AgeId, cd: 0, tid: -1, aim: 0, spent: 300 }));
    me.base.wall = { level: 2, hp: wallHpAt(me, 2) * 0.6, maxHp: wallHpAt(me, 2) };
    me.base.trap.level = 1;
  }
  if (q.has('base')) me.base.hp = (me.base.maxHp * num('base', 100)) / 100;
  if (q.has('aid')) me.aid = num('aid', 0) / 100;
  if (q.has('rallies')) me.base.rallies = num('rallies', 0);
  if (q.has('work')) {
    const [maxHp, work] = [wallHpAt(me, 1), num('work', 4) * TICK_RATE];
    me.base.wall = { level: 1, hp: maxHp * (1 - (0.9 * work) / (WALL_TIME * TICK_RATE)), maxHp, work };
  }
  const dir = me.team === 0 ? 1 : -1;
  const foe = s.players.find((p) => p.team !== me.team);
  if (q.has('siege') && foe) for (let i = 0; i < 4; i++) spawnUnit(s, foe, `${foe.race}_${foe.age}_melee`, { x: me.base.gate + dir * (110 + i * 24), act: 'walk' });
  for (let i = 0; i < num('band', 0); i++) {
    spawnUnit(s, me, `${me.race}_${me.age}_melee`, { x: me.base.gate + dir * (230 + i * 40), act: 'walk', muster: true }).act = 'idle';
  }
  if (q.has('gold')) me.gold = num('gold', 0);
  if (q.has('xp')) me.xp = ((evolveInfo(me)?.xp ?? 0) * num('xp', 0)) / 100;
  if (q.has('queue')) {
    me.queue = Array.from({ length: num('queue', 0) }, (_, i) => {
      const role = SHOP_ROLES[[0, 1, 2, 0, 4, 3, 1, 5][i % 8]!]!;
      return { role, def: `${me.race}_${me.age}_${role}`, paid: 50, t: i === 0 ? 30 : 60, total: 60 };
    });
  }
  if (q.has('power')) me.powers = [num('power', 0) * TICK_RATE, num('power', 0) * 14, 0];
  if (q.get('champion') === 'dead') me.champion = { status: 'dead', t: 23 * TICK_RATE, level: 2, xp: 1, unit: -1 };
  if (q.get('champion') === 'alive') {
    step(s, [{ player: me.id, cmd: { k: 'train', role: 'champion' } }]);
    for (let i = 0; i < 200; i++) step(s, []);
  }
  for (let i = 0; i < num('crowd', 0); i++) {
    const p = s.players[i % s.players.length]!;
    spawnUnit(s, p, `${p.race}_${p.age}_${SHOP_ROLES[i % 5]!}`, { x: s.width / 2 + (p.team === 0 ? -1 : 1) * (60 + (i * 37) % 700), act: 'walk' });
  }
  if (q.has('late')) s.tick = (PACE[s.config.pace].suddenDeath - num('late', 30)) * TICK_RATE;
  if (q.has('dead')) step(s, [{ player: me.id, cmd: { k: 'surrender' } }]);
}

/* ───────────────────────── Doublure du moteur de rendu ───────────────────────── */

interface Doll { frames: HTMLCanvasElement[]; ax: number[]; ay: number[] }

/** Scène très simple en canvas 2D : décor, bases et marionnettes aux vraies images. Juste de quoi juger l'interface en contexte. */
class Understudy implements BattleRenderer {
  private cv = document.createElement('canvas');
  private g = this.cv.getContext('2d')!;
  private state: SimState | null = null;
  private pics = new Map<string, HTMLImageElement>();
  private dolls = new Map<string, Doll | null>();
  private aim: { x: number; radius: number; color: string } | null = null;
  private time = 0;
  readonly camera: BattleRenderer['camera'];

  constructor(host: HTMLElement) {
    host.append(this.cv);
    this.cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    const self = this;
    this.camera = {
      x: 900, zoom: num('zoom', 0.8),
      get span() {
        return innerWidth / self.scale;
      },
      moveTo(x) {
        this.x = self.limit(x);
      },
      pan(dx) {
        this.x = self.limit(this.x + dx);
      },
      zoomBy(f) {
        this.zoom = Math.max(0.45, Math.min(1.7, this.zoom * f));
        this.x = self.limit(this.x);
      },
    };
  }
  private get scale(): number {
    return (innerHeight / 1080) * this.camera.zoom;
  }
  private limit(x: number): number {
    const half = this.camera.span / 2;
    const w = this.state?.width ?? 4000;
    return half * 2 > w ? w / 2 : Math.max(half, Math.min(w - half, x));
  }
  private get horizon(): number {
    return innerHeight * 0.775 - groundY(LANE_DEPTH) * this.scale;
  }
  async load(): Promise<void> {}
  private pic(name: string): HTMLImageElement | null {
    const e = art(name);
    if (!e) return null;
    let i = this.pics.get(name);
    if (!i) {
      i = new Image();
      i.src = assetUrl(e.file);
      this.pics.set(name, i);
    }
    return i.complete && i.naturalWidth ? i : null;
  }
  private doll(def: string, color: string): Doll | null {
    const key = def + color;
    if (this.dolls.has(key)) return this.dolls.get(key)!;
    this.dolls.set(key, null);
    const sheet = unitSheet(def);
    if (!sheet) return null;
    const img = new Image();
    img.onload = () => {
      const d: Doll = { frames: [], ax: [], ay: [] };
      for (const i of [0, 1, 2, 3, 6]) {
        const f = sheet.frames[i]!;
        d.frames.push(compose(img, f, color, 1 / sheet.k));
        d.ax.push(f[4] / sheet.k);
        d.ay.push(f[5] / sheet.k);
      }
      this.dolls.set(key, d);
    };
    img.src = assetUrl(sheet.file);
    return null;
  }
  /** Assez pour essayer la touche « aller au combat » : la première troupe qui frappe. */
  get hotspot(): number | null {
    return this.state?.units.find((u) => u.act === 'windup' || u.act === 'recover')?.x ?? null;
  }
  onTick(state: SimState): void {
    this.state = state;
  }
  frame(dt: number): void {
    if (q.get('rendu') === 'vide') return;
    this.time += dt;
    const { g, cv, state: s } = this;
    if (cv.width !== innerWidth || cv.height !== innerHeight) {
      cv.width = innerWidth;
      cv.height = innerHeight;
    }
    const map = s?.config.map ?? 'canyon';
    const sky = g.createLinearGradient(0, 0, 0, cv.height * 0.7);
    sky.addColorStop(0, '#8fc0c4');
    sky.addColorStop(1, '#f2dcae');
    g.fillStyle = sky;
    g.fillRect(0, 0, cv.width, cv.height);
    if (!s) return;
    const k = this.scale;
    const left = this.camera.x - this.camera.span / 2;
    const layer = (name: string, y: number, h: number, par: number): void => {
      const i = this.pic(`map_${map}_${name}`);
      if (!i) return;
      const w = (i.naturalWidth / i.naturalHeight) * h;
      for (let x = -((left * k * par) % w) - w; x < cv.width; x += w) g.drawImage(i, x, y, w, h);
    };
    const skyPic = this.pic(`map_${map}_sky`);
    if (skyPic) g.drawImage(skyPic, 0, 0, cv.width, cv.height * 0.75);
    layer('far', this.horizon - cv.height * 0.36, cv.height * 0.4, 0.35);
    layer('mid', this.horizon - cv.height * 0.26, cv.height * 0.28, 0.7);
    g.fillStyle = '#b5713a';
    g.fillRect(0, this.horizon, cv.width, cv.height);
    layer('ground', this.horizon - 18 * k, cv.height - this.horizon + 30, 1);
    const X = (x: number): number => (x - left) * k;
    const Y = (y: number, z = 0): number => this.horizon + (groundY(y) - z) * k;
    for (const p of s.players) {
      const e = art(p.alive ? `base_${p.race}_${p.age}` : `ruin_${p.race}_${p.age}`) ?? art(`base_${p.race}_${p.age}`);
      const i = e && this.pic(p.alive || !art(`ruin_${p.race}_${p.age}`) ? `base_${p.race}_${p.age}` : `ruin_${p.race}_${p.age}`);
      const f = e?.frames?.[0];
      if (!i || !f) continue;
      const kk = k / (e.k ?? 1);
      g.save();
      g.translate(X(p.base.x), Y(70));
      if (p.team === 1) g.scale(-1, 1);
      g.drawImage(tintBase(i, f, PLAYER_COLORS[p.color]!), -f[4] * kk, -f[5] * kk, f[2] * kk, f[3] * kk);
      g.restore();
      p.base.sockets.forEach((t, n) => {
        if (!t) return;
        const at = socketPos(p, n);
        const gun = this.pic(`turret_${t.type}_${t.age}`);
        const tf = art(`turret_${t.type}_${t.age}`)?.frames?.[0];
        if (gun && tf) {
          g.save();
          g.translate(X(at.x), Y(70, at.z));
          if (p.team === 1) g.scale(-1, 1);
          g.drawImage(tintBase(gun, tf, PLAYER_COLORS[p.color]!), -tf[4] * k / 2, -tf[5] * k / 2, tf[2] * k / 2, tf[3] * k / 2);
          g.restore();
        }
      });
    }
    for (const u of [...s.units].sort((a, b) => a.y - b.y)) {
      const color = PLAYER_COLORS[s.players[u.owner]!.color]!;
      const d = this.doll(u.def, color);
      const x = X(u.x);
      const y = Y(u.y);
      g.fillStyle = 'rgb(26 17 38 / 0.3)';
      g.beginPath();
      g.ellipse(x, y, getUnit(u.def).radius * 1.3 * k, 9 * k, 0, 0, 7);
      g.fill();
      if (!d) continue;
      const n = u.act === 'recover' || u.act === 'windup' ? 4 : u.act === 'walk' ? 1 + (Math.floor(this.time / 160 + u.id) % 3) : 0;
      const cvs = d.frames[n]!;
      g.save();
      g.translate(x, y - u.z * k);
      g.scale(u.face * k, k);
      g.drawImage(cvs, -d.ax[n]!, -d.ay[n]!);
      g.restore();
      if (u.hp < u.maxHp) {
        g.fillStyle = '#1a1126';
        g.fillRect(x - 24 * k, y - d.ay[0]! * k - 14 * k, 48 * k, 8 * k);
        g.fillStyle = color;
        g.fillRect(x - 22 * k, y - d.ay[0]! * k - 12 * k, (44 * k * u.hp) / u.maxHp, 4 * k);
      }
    }
    if (this.aim) {
      g.strokeStyle = this.aim.color;
      g.lineWidth = 5;
      g.setLineDash([18, 10]);
      g.beginPath();
      g.ellipse(X(this.aim.x), Y(65), this.aim.radius * k, 74 * k, 0, 0, 7);
      g.stroke();
      g.setLineDash([]);
    }
  }
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: this.camera.x + (sx - innerWidth / 2) / this.scale, y: (sy - this.horizon) / this.scale };
  }
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
    return { x: innerWidth / 2 + (x - this.camera.x) * this.scale, y: this.horizon + (groundY(y) - z) * this.scale };
  }
  pick(sx: number, sy: number): Pick {
    const s = this.state;
    if (!s) return null;
    const at = this.screenToWorld(sx, sy);
    const z = (this.horizon - sy) / this.scale;
    const u = s.units.find((q) => Math.abs(q.x - at.x) < getUnit(q.def).radius * 1.2 && z > -groundY(q.y) && z < 130 * getUnit(q.def).look.scale - groundY(q.y));
    if (u) return { k: 'unit', id: u.id };
    for (const p of s.players) for (let i = 0; i < p.base.sockets.length; i++) {
      const o = socketPos(p, i);
      if (Math.abs(o.x - at.x) < 50 && Math.abs(o.z - 50 - z - groundY(70) + 40) < 70) return { k: 'turret', player: p.id, socket: i };
    }
    const index = s.outposts.findIndex((o) => Math.abs(o.x - at.x) < 80);
    return index >= 0 ? { k: 'outpost', index } : null;
  }
  setAim(aim: { x: number; radius: number; color: string } | null): void {
    this.aim = aim;
  }
  setHighlight(): void {}
  setSettings(): void {}
  resize(): void {}
  destroy(): void {
    this.cv.remove();
  }
  readonly units = {
    preload: async () => {},
    create: () => {
      throw new Error('La doublure ne crée pas de vues.');
    },
    portrait: unitPortrait,
  };
}

function compose(img: HTMLImageElement, f: Frame, color: string, k: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(f[2] * k);
  cv.height = Math.ceil(f[3] * k);
  const g = cv.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, f[0], f[1], f[2], f[3], 0, 0, cv.width, cv.height);
  if (f.length > 6) {
    const c = document.createElement('canvas');
    c.width = cv.width;
    c.height = cv.height;
    const d = c.getContext('2d')!;
    const paste = (): void => d.drawImage(img, f[6]!, f[7]!, f[8]!, f[9]!, 0, 0, c.width, c.height);
    paste();
    d.globalCompositeOperation = 'multiply';
    d.fillStyle = color;
    d.fillRect(0, 0, c.width, c.height);
    d.globalCompositeOperation = 'destination-in';
    paste();
    g.drawImage(c, 0, 0);
  }
  return cv;
}
const bases = new Map<string, HTMLCanvasElement>();
function tintBase(img: HTMLImageElement, f: Frame, color: string): HTMLCanvasElement {
  const key = img.src + color;
  let c = bases.get(key);
  if (!c) bases.set(key, (c = compose(img, f, color, 1)));
  return c;
}

/* ───────────────────────── Situations ───────────────────────── */

const silence: AudioEngine = {
  unlock: async () => {}, setSettings: () => {}, ui: () => {}, onTick: () => {}, music: () => {}, intensity: () => {}, update: () => {},
};

type Notice = Parameters<Parameters<LocalSession['onNotice']>[0]>[0];
interface Backdoor { emit(events: SimEvent[]): void; notice(n: Notice): void; session: LocalSession; view: BattleRenderer }

/** Rejoue des événements comme si la partie venait de les produire. */
async function stageScene(door: Backdoor): Promise<void> {
  const { session } = door;
  const s = session.state;
  const me = s.players[Math.max(0, session.me)]!;
  const foe = s.players.find((p) => p.team !== me.team)!;
  const unit = (def: string, owner: number): number => spawnUnit(s, s.players[owner]!, def, { x: s.width / 2 }).id;
  switch (q.get('show')) {
    case 'era': door.emit([{ k: 'evolve', player: me.id, age: me.age }]); break;
    case 'star': door.emit([{ k: 'spawn', unit: unit(`${me.race}_champion`, me.id), def: `${me.race}_champion`, owner: me.id, x: 0, y: 0 }]); break;
    case 'foe': door.emit([{ k: 'spawn', unit: unit(`${foe.race}_champion`, foe.id), def: `${foe.race}_champion`, owner: foe.id, x: 0, y: 0 }]); break;
    case 'boss': door.emit([{ k: 'dialog', portrait: 'reptiles_champion', name: { fr: '', en: '' }, text: { fr: 'On m\'a parlé d\'un buffet. C\'est vous, le buffet ?', en: 'Somebody mentioned a buffet. Are you the buffet?' } }]); break;
    case 'wave': door.emit([{ k: 'wave', n: 1, boss: false }]); break;
    case 'fallen': door.emit([{ k: 'baseDown', player: foe.id, x: 0, by: me.id }]); break;
    case 'down': door.emit([{ k: 'baseDown', player: me.id, x: 0, by: foe.id }]); break;
    case 'sudden': door.emit([{ k: 'suddenDeath' }]); break;
    case 'rally': door.emit([{ k: 'rally', player: me.id, x: me.base.gate, r: RALLY_RADIUS }]); break;
    case 'rallyfoe': door.emit([{ k: 'rally', player: foe.id, x: foe.base.gate, r: RALLY_RADIUS }]); break;
  }
  if (q.has('notes')) {
    door.emit([
      { k: 'research', player: me.id, tech: 'war_2B', done: true }, { k: 'outpost', index: 0, team: 0, x: s.width / 2 }, { k: 'evolve', player: foe.id, age: Math.min(5, foe.age + 1) as AgeId },
      { k: 'hit', x: 0, y: 0, z: 0, src: 1, dst: me.id, dstKind: 3, dmg: 80, type: 'blunt', fx: 'club', crit: false, lethal: false, dir: 1, eff: 0 },
      { k: 'death', unit: 1, def: `${foe.race}_${foe.age}_giant`, owner: foe.id, team: 1, x: 0, y: 0, z: 0, level: 2, type: 'blunt', fx: 'club', dir: 1, face: 1, power: 1, crit: false, killer: me.id },
      { k: 'death', unit: 1, def: `${me.race}_champion`, owner: me.id, team: 0, x: 0, y: 0, z: 0, level: 4, type: 'blunt', fx: 'club', dir: 1, face: 1, power: 1, crit: false, killer: foe.id },
    ]);
  }
  if (q.has('talk')) {
    const mate = s.players.find((p) => p.team === me.team && p.id !== me.id) ?? foe;
    door.notice({ k: 'chat', player: mate.id, name: mate.name, text: 'Je prends l\'avant-poste, couvre-moi !', team: true });
    door.notice({ k: 'chat', player: foe.id, name: foe.name, text: 'Vos chars à voile ne me font pas peur.', team: false });
    door.emit([{ k: 'emote', player: mate.id, id: 6 }, { k: 'emote', player: foe.id, id: 5 }, { k: 'ping', player: mate.id, x: door.view.camera.x + 200, kind: 'attack' }]);
  }
  const hold = q.get('hold');
  if (hold === 'pause') door.notice({ k: 'pause', player: foe.id, name: foe.name, seconds: 48, votes: 1, needed: 2 });
  else if (hold === 'own') door.notice({ k: 'pause', player: me.id, name: me.name, seconds: 48, votes: 0, needed: 1 });
  else if (hold === 'hostLost') door.notice({ k: 'hostLost' });
  else if (hold === 'waiting') door.notice({ k: 'waiting', names: ['Mme Bourrin', 'Kevin 3000'] });
  if (q.has('lan')) door.notice({ k: 'latency', ms: num('lan', 24) });

  const press = (code: string, key = ''): boolean => dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true }));
  const click = (sel: string): void => (document.querySelector(sel) as HTMLElement | null)?.click();
  switch (q.get('open')) {
    case 'tech': press('KeyT', 't'); break;
    case 'menu': press('Escape'); break;
    case 'help': press('F1'); break;
    case 'options': press('Escape'); await wait(60); (document.querySelectorAll('.pause .btn')[1] as HTMLElement).click(); break;
    case 'socket': click('.socket.free'); break;
    case 'built': click('.socket.built'); break;
    case 'gift': click('.gift-open'); break;
    case 'chat': press('Enter'); break;
    case 'scores': press('Tab'); break;
    case 'aim': press('KeyQ', 'a'); break;
    case 'wheel': document.querySelector('canvas')!.dispatchEvent(new PointerEvent('pointerdown', { button: 0, altKey: true, clientX: innerWidth * 0.5, clientY: innerHeight * 0.55, bubbles: true })); break;
  }
  const tip = q.get('tip');
  if (tip) document.querySelectorAll(tip)[num('nth', 0)]?.dispatchEvent(new PointerEvent('pointerenter'));
}

/* ───────────────────────── Montage ───────────────────────── */

function Page({ session }: { session: LocalSession }) {
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<BattleRenderer | null>(null);
  useEffect(() => {
    let stop = false;
    void (async () => {
      let v: BattleRenderer = new Understudy(host.current!);
      if (q.get('rendu') === 'vrai') {
        v.destroy();
        const path = '/src/render/index.ts';
        const real = (await import(/* @vite-ignore */ path)) as { createRenderer(h: HTMLElement, s: typeof settings.value): Promise<BattleRenderer> };
        v = await real.createRenderer(host.current!, settings.value);
      }
      await v.load(session.config, session.me, () => {});
      const ticks: ((s: SimState, e: readonly SimEvent[]) => void)[] = [];
      const notices: ((n: Notice) => void)[] = [];
      const onTick = session.onTick.bind(session);
      const onNotice = session.onNotice.bind(session);
      session.onTick = (cb) => {
        ticks.push(cb);
        return onTick(cb);
      };
      session.onNotice = (cb) => {
        notices.push(cb);
        return onNotice(cb);
      };
      v.onTick(session.state, []);
      const me = session.state.players[Math.max(0, session.me)]!;
      v.camera.moveTo(q.has('x') ? num('x', 0) : me.base.gate + (me.team === 0 ? 1 : -1) * 520, true);
      session.onTick((s, e) => v.onTick(s, e));
      setView(v);
      if (q.has('speed')) session.setSpeed(num('speed', 1));
      let last = performance.now();
      const loop = (now: number): void => {
        if (stop) return;
        requestAnimationFrame(loop);
        if (!q.has('freeze')) session.update(now);
        v.frame(Math.min(100, now - last), session.alpha);
        last = now;
      };
      requestAnimationFrame(loop);
      const door: Backdoor = { emit: (e) => ticks.forEach((f) => f(session.state, e)), notice: (n) => notices.forEach((f) => f(n)), session, view: v };
      Object.assign(window, { door });
      // L'interface s'abonne après son premier affichage, qui peut tarder sur une machine chargée.
      while (notices.length === 0) await wait(30);
      await wait(60);
      await stageScene(door);
      document.title = 'prêt';
    })();
    return () => {
      stop = true;
    };
  }, []);
  return (
    <div class="partie">
      <div ref={host} class="partie-scene" />
      {view && <Hud session={session} view={view} audio={silence} onQuit={() => (document.title = 'quitté')} />}
      <TipLayer />
    </div>
  );
}

settings.value = { ...DEFAULT_SETTINGS, lang: q.get('lang') === 'en' ? 'en' : 'fr', uiScale: num('scale', 1) };
profile.value = { ...structuredClone(DEFAULT_PROFILE), stats: { ...structuredClone(DEFAULT_PROFILE.stats), games: num('games', 50) } };
if (!q.has('garde')) localStorage.removeItem('tapertou.hints');
void loadManifests().then(() => {
  const session = new LocalSession(makeConfig(), num('me', 0));
  if (q.has('lan')) Object.defineProperty(session, 'kind', { value: 'lan' });
  if (q.has('lan')) Object.assign(session, { continueAlone: () => (session.state === current.value?.state ? new LocalSession(session.config, session.me, session.state) : session) });
  prepare(session);
  Object.assign(window, { partie: session });
  if (q.get('rendu') === 'partie') {
    const over = (how: string) => () => (document.title = how);
    current.value = session;
    return void import('../src/app/match').then(({ MatchScreen }) => {
      // Même montage que App.tsx, y compris quand « continuer seul » remplace la partie en cours.
      const Whole = () => {
        const s = current.value!;
        return <><MatchScreen key={s.config.seed} session={s} onEnd={over('fini')} onQuit={over('quitté')} /><TipLayer /></>;
      };
      render(<Whole />, document.getElementById('app')!);
    });
  }
  // Zone sûre d'un téléphone, en px : ?bords=haut,droite,bas,gauche
for (const [i, px] of (q.get('bords') ?? '').split(',').entries()) if (px) document.documentElement.style.setProperty(`--bord-${'trbl'[i]}`, `${px}px`);
watchZone();
render(<Page session={session} />, document.getElementById('app')!);
});
