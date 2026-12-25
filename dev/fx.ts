/**
 * Champ de tir des effets : chaque effet se déclenche à la demande et s'avance image par image.
 *
 *   /dev/fx.html                      choisir une scène, la rejouer, la ralentir, l'avancer pas à pas (touche N)
 *   /dev/fx.html?scene=ricochet       ouvre directement une scène
 *   /dev/fx.html?scene=bataille       rejoue les événements d'une vraie partie IA contre IA (&age=3&races=humans,undead)
 *
 * Planche d'instants successifs, pour juger le rythme :
 *   node tools/shot.mjs /dev/fx.html sortie.png 1500 900 1500 "__fx.sheet('ricochet', { times: [0, 50, 100, 200] })"
 * Options : times (ms), cols, w et h (taille d'une vignette), zoom, quality, gore, lang, seed.
 */
import 'pixi.js/unsafe-eval';
import '../src/ui/theme.css';
import { Container, Graphics, ImageSource, Rectangle, Sprite, Texture, WebGLRenderer, type Renderer } from 'pixi.js';
import type { Settings } from '../src/app/contracts';
import { art, assetUrl, loadManifests, POSE, unitSheet, type Frame } from '../src/app/assets';
import { DEFAULT_SETTINGS } from '../src/app/store';
import { groundY, type FxHost, type FxLayer, type UnitView } from '../src/render/contracts';
import { createFxLayer } from '../src/render/fx/index';
import { seedFx } from '../src/render/fx/random';
import {
  createMatch, getUnit, LANE_DEPTH, PLAYER_COLORS, RALLY_RADIUS, spawnUnit, step,
  type AgeId, type CommandEnvelope, type DamageType, type MatchConfig, type RaceId, type SimEvent, type SimState, type SkillId, type Unit, type WeaponFx,
} from '../src/sim/index';

const TICK_MS = 50;
const q = new URLSearchParams(location.search);

/* ───────── Figurants : une image de la vraie planche, sans plus ───────── */

const textures = new Map<string, Promise<ImageSource | null>>();
const source = (file: string): Promise<ImageSource | null> => {
  let t = textures.get(file);
  if (!t) {
    t = fetch(assetUrl(file)).then(async (r) => (r.ok ? new ImageSource({ resource: await createImageBitmap(await r.blob(), { premultiplyAlpha: 'premultiply' }), alphaMode: 'premultiplied-alpha', autoGenerateMipmaps: true }) : null)).catch(() => null);
    textures.set(file, t);
  }
  return t;
};

class Extra implements UnitView {
  readonly root = new Container();
  readonly height: number;
  private readonly doll = new Container();
  private readonly base = new Sprite();
  private readonly cloth = new Sprite();
  private readonly sheet;
  private src: ImageSource | null = null;
  private pose = -1;
  private bend = 0;
  px = 0;
  py = 0;
  pz = 0;
  gone = 0;

  constructor(public u: Unit, color: string, height: (h: number) => void) {
    this.sheet = unitSheet(u.def);
    this.height = 120 * getUnit(u.def).look.scale;
    height(this.height);
    this.cloth.tint = color;
    this.doll.addChild(this.base, this.cloth);
    const shade = new Graphics().ellipse(0, 0, getUnit(u.def).radius * 1.3, getUnit(u.def).radius * 0.42).fill({ color: 0x1a1126, alpha: 0.32 });
    this.root.addChild(shade, this.doll);
    this.px = u.x;
    this.py = u.y;
    if (this.sheet) void source(this.sheet.file).then((s) => ((this.src = s), (this.pose = -1), this.show(POSE.idle)));
  }
  private show(p: number): void {
    if (p === this.pose || !this.src || !this.sheet || this.root.destroyed) return;
    this.pose = p;
    const f = this.sheet.frames[p]!;
    const cut = (x: number, y: number, w: number, h: number): Texture => new Texture({ source: this.src!, frame: new Rectangle(x, y, w, h) });
    // Une planche de remplacement n'a pas la taille de l'unité : on la ramène à la bonne hauteur.
    const k = this.height / this.sheet.h / this.sheet.k;
    this.base.texture = cut(f[0], f[1], f[2], f[3]);
    this.cloth.texture = f.length > 6 ? cut(...(f as unknown as Frame & { length: 10 }).slice(6) as [number, number, number, number]) : Texture.EMPTY;
    this.base.scale.set(k);
    this.cloth.scale.set(k * 2);
    this.base.position.set(-f[4] * k, -f[5] * k);
    this.cloth.position.copyFrom(this.base.position);
  }
  sync(u: Unit): void {
    this.px = this.u === u ? this.px : u.x;
    this.u = u;
  }
  animate(dt: number): void {
    const { u } = this;
    const walk = Math.floor(performance.now() / 130) % 3;
    this.show(this.gone > 0 ? POSE.ko : u.act === 'windup' ? POSE.windup : u.act === 'recover' ? POSE.strike : u.act === 'cast' ? POSE.cast : u.act === 'stun' || this.bend > 0.05 ? POSE.hurt : u.act === 'walk' || u.act === 'dash' ? 1 + walk : POSE.idle);
    this.bend *= Math.exp(-9 * dt);
    this.doll.scale.x = u.face;
    this.doll.rotation = -u.face * this.bend * 0.4;
  }
  flinch(_d: 1 | -1, force: number): void {
    this.bend = Math.min(1, this.bend + force);
  }
  hitstop(): void {}
  die(_o: unknown, done: () => void): void {
    done();
  }
  muzzle(): { x: number; y: number } {
    const [x, y] = this.sheet?.muzzle ?? [30, 60];
    const k = this.height / (this.sheet?.h ?? this.height);
    return { x: x * this.u.face * k, y: -y * k };
  }
  destroy(): void {
    this.root.destroy({ children: true });
  }
}

/* ───────── Champ de tir ───────── */

interface Scene {
  group: string;
  name: string;
  /** Largeur cadrée, en px-monde, et place du sol dans l'image. */
  width?: number;
  floor?: number;
  times?: number[];
  loop?: number;
  follow?: boolean;
  setup(r: Range): void;
}

interface SheetOptions {
  times?: number[];
  cols?: number;
  w?: number;
  h?: number;
  zoom?: number;
  quality?: Settings['quality'];
  gore?: Settings['gore'];
  lang?: Settings['lang'];
  seed?: number;
}

class Range {
  state!: SimState;
  settings: Settings = { ...DEFAULT_SETTINGS, quality: (q.get('quality') as Settings['quality']) ?? 'high', gore: Number(q.get('gore') ?? 2) as Settings['gore'], lang: (q.get('lang') as Settings['lang']) ?? 'fr' };
  renderer!: Renderer;
  fx!: FxLayer;
  readonly stage = new Container();
  readonly world = new Container({ isRenderGroup: true });
  private readonly troops = new Container({ sortableChildren: true });
  private readonly flash = new Graphics();
  private readonly views = new Map<number, Extra>();
  private queue: { at: number; events: () => SimEvent[] }[] = [];
  private scene: Scene | null = null;
  private orders: CommandEnvelope[] = [];
  private acc = 0;
  private slow = { f: 1, left: 0 };
  private jolt = 0;
  private flashed = 0;
  /** Vrai : la simulation tourne ; faux : seuls les événements de la scène sont joués. */
  live = false;
  time = 0;
  center = 0;
  width = 1200;
  log: string[] = [];

  async open(host: HTMLElement): Promise<void> {
    await loadManifests();
    const r = new WebGLRenderer();
    await r.init({ width: 1200, height: 700, background: '#e9dcc0', antialias: true });
    this.renderer = r as unknown as Renderer;
    host.prepend(r.canvas);
    this.fx = createFxLayer(this.renderer, this.settings);
    await this.fx.ready;
    this.world.addChild(await this.backdrop(), this.fx.back, this.troops, this.fx.front);
    this.stage.addChild(this.world, this.flash);
  }

  private async backdrop(): Promise<Container> {
    const c = new Container();
    const far = art('map_canyon_far');
    const ground = art('map_canyon_ground');
    const strip = async (e: typeof far, y: number, k: number): Promise<void> => {
      const s = e ? await source(e.file) : null;
      if (!e || !s) return;
      for (let i = 0; i < 3; i++) {
        const p = new Sprite(new Texture({ source: s }));
        p.scale.set(k);
        p.position.set(-300 + i * e.w! * k, y);
        c.addChild(p);
      }
    };
    c.addChild(new Graphics().rect(-2000, -1600, 9000, 1700).fill(0xe9dcc0).rect(-2000, -14, 9000, 1200).fill(0xb98a5c));
    await strip(far, -420, 0.7);
    await strip(ground, -34, 1);
    return c;
  }

  readonly host: FxHost = {
    unitView: (id) => this.views.get(id) ?? null,
    unitPos: (id) => {
      const v = this.views.get(id);
      const a = Math.min(1, this.acc / TICK_MS);
      return v ? { x: v.px + (v.u.x - v.px) * a, y: v.py + (v.u.y - v.py) * a, z: v.pz + (v.u.z - v.pz) * a } : null;
    },
    shake: (p, x) => {
      this.jolt = Math.min(1, this.jolt + p);
      this.log.push(`secousse ${p.toFixed(2)} en ${Math.round(x)}`);
    },
    slowmo: (f, ms) => {
      this.slow = { f, left: ms / 1000 };
      this.log.push(`ralenti ${f} pendant ${ms} ms`);
    },
    flash: (color, alpha) => {
      this.flash.clear().rect(0, 0, 4000, 3000).fill(color);
      this.flashed = alpha;
      this.log.push(`éclair ${color} ${alpha}`);
    },
    playerColor: (p) => PLAYER_COLORS[this.state.players[p]?.color ?? 0]!,
    me: 0,
  };

  /** Arène vide : deux joueurs, aucune IA. */
  arena(o: { races?: RaceId[]; age?: number; ai?: boolean; seed?: number; size?: number } = {}): SimState {
    const size = o.size ?? 1;
    const races = o.races ?? ['humans', 'undead'];
    const config: MatchConfig = {
      mode: 'skirmish', seed: o.seed ?? 5, pace: 'fast', map: 'canyon', mutators: [], startAge: (o.age ?? 0) as 0, maxAge: 5, missionId: null,
      players: Array.from({ length: size * 2 }, (_, i) => ({
        name: `J${i}`, title: '', team: (i < size ? 0 : 1) as 0 | 1, slot: i % size, race: races[i % races.length]!, color: i < size ? i : 3 + i - size,
        controller: o.ai ? ({ kind: 'ai', difficulty: 'hard', personality: 'balanced' } as const) : ({ kind: 'human' } as const),
      })),
    };
    this.state = createMatch(config);
    this.center = this.state.width / 2;
    return this.state;
  }

  /** Avance la simulation sans rien montrer, puis encore un peu si c'est une accalmie : on veut ouvrir sur un combat. */
  skip(ticks: number): void {
    let heat = 0;
    for (let i = 0; this.state.winner === null && (i < ticks || (heat < 14 && i < ticks + 1200)); i++) {
      heat = heat * 0.95 + step(this.state).filter((e) => e.k === 'hit').length;
    }
    this.hotX = 0;
  }

  /** Pose une troupe. dx = écart au centre. */
  put(player: number, def: string, dx: number, y = 65, o: { hp?: number; act?: Unit['act']; level?: number } = {}): Unit {
    const s = this.state;
    const u = spawnUnit(s, s.players[player]!, def, { x: this.center + dx, y, act: 'walk', ...(o.level ? { level: o.level } : {}) });
    u.act = o.act ?? 'idle';
    u.cd = 0;
    u.scd.fill(0);
    if (o.hp) u.hp = u.maxHp * o.hp;
    this.view(u);
    return u;
  }

  /** Lance un vrai pouvoir au prochain tick (scène en simulation). */
  cast(player: number, slot: 0 | 1 | 2, dx: number): void {
    this.orders.push({ player, cmd: { k: 'power', slot, x: this.center + dx } });
  }

  /** Joue des événements à l'instant donné, en ms. */
  at(ms: number, ...events: (SimEvent | (() => SimEvent[]))[]): void {
    this.queue.push({ at: ms, events: () => events.flatMap((e) => (typeof e === 'function' ? e() : [e])) });
  }

  private view(u: Unit): Extra {
    let v = this.views.get(u.id);
    if (!v) {
      v = new Extra(u, PLAYER_COLORS[this.state.players[u.owner]!.color]!, () => {});
      this.views.set(u.id, v);
      this.troops.addChild(v.root);
    }
    return v;
  }

  play(scene: Scene, seed = 1): void {
    this.fx.clear();
    for (const v of this.views.values()) v.destroy();
    this.views.clear();
    this.queue = [];
    this.orders = [];
    this.log = [];
    this.live = false;
    this.acc = this.time = this.jolt = this.flashed = 0;
    this.slow = { f: 1, left: 0 };
    this.scene = scene;
    this.width = scene.width ?? 900;
    seedFx(seed);
    this.arena();
    scene.setup(this);
    for (const u of this.state.units) this.view(u);
    this.queue.sort((a, b) => a.at - b.at);
    this.frame(0);
  }

  private tick(): void {
    const s = this.state;
    for (const v of this.views.values()) {
      v.px = v.u.x;
      v.py = v.u.y;
      v.pz = v.u.z;
    }
    let events: SimEvent[] = [];
    if (this.live) events = step(s, this.orders.splice(0));
    else s.tick++;
    while (this.queue[0] && this.queue[0].at <= this.time + 1) events.push(...this.queue.shift()!.events());
    const alive = new Set(s.units.map((u) => u.id));
    for (const u of s.units) this.view(u).sync(u);
    for (const e of events) {
      if (e.k === 'hit' && e.dstKind === 1) this.views.get(e.dst)?.flinch(e.dir, Math.min(1, 0.2 + e.dmg / 100));
      if (e.k === 'death') {
        const v = this.views.get(e.unit);
        if (v) v.gone = 0.6;
        s.units = s.units.filter((u) => u.id !== e.unit);
        alive.delete(e.unit);
      }
    }
    this.fx.onEvents(s, events, this.host);
    for (const [id, v] of this.views) if (!alive.has(id) && v.gone === 0) v.gone = 0.01;
  }

  /** Une image de dt ms. */
  frame(dt: number): void {
    const slow = this.slow.left > 0 ? this.slow.f : 1;
    this.slow.left -= dt / 1000;
    this.acc += dt;
    this.time += dt;
    while (this.acc >= TICK_MS - 1e-6) {
      this.acc -= TICK_MS;
      this.tick();
    }
    const v = (dt * slow) / 1000;
    for (const [id, e] of this.views) {
      const p = this.host.unitPos(id)!;
      e.root.position.set(p.x, groundY(p.y) - p.z);
      e.root.zIndex = p.y;
      e.animate(v);
      if (e.gone > 0 && (e.gone -= v) <= 0) {
        e.destroy();
        this.views.delete(id);
      }
    }
    this.fx.update(v, Math.min(1, this.acc / TICK_MS));
    this.jolt = Math.max(0, this.jolt - dt * 0.0019);
    this.flashed = Math.max(0, this.flashed - dt * 0.004);
    this.flash.alpha = this.flashed;
  }

  /** Cadre la scène dans w x h : `width` px-monde de large, le sol aux trois quarts. */
  draw(w: number, h: number, zoom = 1): void {
    const r = this.renderer as unknown as WebGLRenderer;
    if (r.screen.width !== w || r.screen.height !== h) r.resize(w, h, 1);
    const k = (w / this.width) * zoom;
    const amp = this.settings.shake * 24 * this.jolt ** 1.5 * k;
    const x = this.live && this.scene?.follow ? this.hot() : this.center;
    this.world.scale.set(k);
    this.world.position.set(w / 2 - x * k + Math.sin(this.time / 9) * amp, h * (this.scene?.floor ?? 0.84) - groundY(LANE_DEPTH) * k + Math.cos(this.time / 7) * amp);
    r.render(this.stage);
  }

  private hotX = 0;
  private hot(): number {
    let left = -1;
    let right = 1e9;
    for (const u of this.state.units) {
      if (u.team === 0) left = Math.max(left, u.x);
      else right = Math.min(right, u.x);
    }
    const lone = left >= 0 ? left : right < 1e8 ? right : this.center;
    const x = left < 0 || right > 1e8 ? lone : (left + right) / 2;
    this.hotX = this.hotX === 0 ? x : this.hotX + (x - this.hotX) * 0.04;
    return this.hotX;
  }

  configure(s: Partial<Settings>): void {
    this.settings = { ...this.settings, ...s };
    this.fx.setSettings(this.settings);
  }

  /** Planche-contact : la scène aux instants demandés, sur une seule image. */
  async sheet(name: string, o: SheetOptions = {}): Promise<string> {
    await ready;
    playing = false;
    const scene = SCENES.find((s) => s.name === name);
    if (!scene) return `scène inconnue : ${name}`;
    const times = o.times ?? scene.times ?? [16, 50, 100, 150, 200, 300, 450, 700];
    const cols = o.cols ?? Math.min(4, times.length);
    const w = o.w ?? 480;
    const h = o.h ?? 330;
    this.configure({ quality: o.quality ?? 'high', gore: o.gore ?? 2, lang: o.lang ?? 'fr' });
    const cv = document.createElement('canvas');
    cv.width = cols * (w + 4);
    cv.height = Math.ceil(times.length / cols) * (h + 4);
    const g = cv.getContext('2d')!;
    this.play(scene, o.seed ?? 1);
    await Promise.all(textures.values());
    await new Promise((r) => setTimeout(r, 0));
    // Un premier dessin à blanc : les effets lisent le cadrage de l'image précédente.
    this.draw(w, h, o.zoom ?? 1);
    let i = 0;
    for (const t of times) {
      while (this.time < t - 0.01) {
        this.frame(Math.min(1000 / 60, t - this.time));
        // Un renfort arrivé pendant la scène doit avoir son image avant la prochaine vignette.
        if (this.live) await Promise.all(textures.values());
      }
      this.draw(w, h, o.zoom ?? 1);
      const x = (i % cols) * (w + 4);
      const y = Math.floor(i / cols) * (h + 4);
      g.drawImage((this.renderer as unknown as WebGLRenderer).canvas as HTMLCanvasElement, x, y);
      g.fillStyle = '#1a1126cc';
      g.fillRect(x, y, 62, 18);
      g.fillStyle = '#fbfaf4';
      g.font = '13px monospace';
      g.fillText(`${Math.round(t)} ms`, x + 5, y + 13);
      i++;
    }
    document.getElementById('sheet')!.replaceChildren(cv);
    return this.log.slice(0, 12).join(' · ');
  }
}

/* ───────── Scènes : chacune pose des troupes et joue des événements à des instants connus ───────── */

type HitEvent = Extract<SimEvent, { k: 'hit' }>;
const hit = (dst: Unit, fx: WeaponFx, type: DamageType, share: number, o: Partial<HitEvent> = {}): HitEvent => ({
  k: 'hit', x: dst.x - (o.dir ?? 1) * 11, y: dst.y, z: 34, src: 9999, dst: dst.id, dstKind: 1, dmg: dst.maxHp * share, type, fx, crit: false, lethal: false, dir: 1, eff: 0, ...o,
});
const death = (u: Unit, fx: WeaponFx, type: DamageType, power: number, o: Partial<Extract<SimEvent, { k: 'death' }>> = {}): SimEvent => ({
  k: 'death', unit: u.id, def: u.def, owner: u.owner, team: u.team, x: u.x, y: u.y, z: 0, level: 1, type, fx, dir: 1, face: u.face, power, crit: false, killer: 0, ...o,
});

const MELEE: [WeaponFx, DamageType][] = [
  ['fist', 'blunt'], ['claw', 'slash'], ['bite', 'pierce'], ['club', 'blunt'], ['spear', 'pierce'], ['sword', 'slash'], ['axe', 'slash'], ['hammer', 'blunt'],
  ['whip', 'blunt'], ['saw', 'slash'], ['drill', 'pierce'], ['stomp', 'blunt'],
];
const RANGED: [WeaponFx, DamageType][] = [
  ['stone', 'blunt'], ['arrow', 'pierce'], ['musket', 'pierce'], ['bullet', 'pierce'], ['shell', 'explosive'], ['flame', 'energy'],
  ['laser', 'energy'], ['plasma', 'energy'], ['lightning', 'energy'], ['acid', 'energy'], ['soul', 'energy'], ['holy', 'energy'],
];
const row = (r: Range, n: number, gap: number, put: (dx: number, i: number) => void): void => {
  for (let i = 0; i < n; i++) put((i - (n - 1) / 2) * gap, i);
};
const FOES = ['humans_2_melee', 'humans_0_melee', 'humans_1_heavy', 'humans_3_ranged'];

/** Fait voler un projectile de `a` vers `b` en `dur` ticks, puis joue `end`. */
let serial = 7000;
function shoot(r: Range, start: number, a: Unit, b: Unit, fx: WeaponFx, o: { lob?: boolean; dur?: number; splash?: number; end?: () => SimEvent[] } = {}): void {
  const dur = o.dur ?? 6;
  const id = serial++;
  const dir = b.x > a.x ? 1 : -1;
  const x = a.x + dir * 24;
  r.at(start, () => {
    r.state.projectiles.push({
      id, owner: a.owner, team: a.team, src: a.id, kind: o.lob ? 'lob' : 'straight', fx, x, y: a.y, z: 50, vx: (b.x - dir * 16 - x) / dur, vy: (b.y - a.y) / dur,
      vz: o.lob ? 0.45 * (dur - 1) - 50 / dur : -10 / dur, tk: 1, tid: b.id, t: 0, dur, dmg: 1, type: 'pierce', pen: 0, crit: 0, critMult: 1, splash: o.splash ?? 0,
      knock: 0, structMul: 1, pierce: 0, hits: [], ek: null, et: 0, ep: 0, hunter: 1,
    });
    return [{ k: 'shot', proj: id, src: a.id, player: a.owner, socket: -1, fx, x, y: a.y, z: 50, dir }];
  });
  for (let i = 1; i <= dur; i++) r.at(start + i * 50, () => {
    const p = r.state.projectiles.find((q) => q.id === id);
    if (!p) return [];
    p.t++;
    p.x += p.vx;
    p.y += p.vy;
    p.z += p.vz;
    if (p.kind === 'lob') p.vz -= 0.9;
    if (p.t < p.dur) return [];
    r.state.projectiles = r.state.projectiles.filter((q) => q !== p);
    return o.end ? o.end() : [hit(b, fx, 'pierce', 0.1, { src: a.id, dir })];
  });
}

const SKILL_SETS: SkillId[][] = [
  ['charge', 'leap', 'bash', 'cleave', 'execute'], ['volley', 'aimed', 'mark', 'grenade', 'net'], ['heal', 'repair', 'warcry', 'taunt', 'barrier'],
  ['flame', 'summon', 'smoke', 'emp', 'drain'], ['raise', 'cloud', 'barrage', 'blink', 'overcharge'],
];
const GALLERIES: [WeaponFx, boolean][][] = [
  [['stone', false], ['javelin', false], ['arrow', false], ['bolt', false], ['dart', false]],
  [['bone', false], ['musket', false], ['bullet', false], ['cannonball', false], ['shell', false]],
  [['laser', false], ['plasma', false], ['rail', false], ['soul', false], ['holy', false]],
  [['boulder', true], ['grenade', true], ['acid', true], ['flame', true], ['rocket', false]],
];
const FALL = { times: [200, 600, 1000, 1150, 1300, 1600, 2000, 2700] };
const LATE = { times: [150, 400, 600, 700, 750, 850, 1000, 1400] };
const POWERS_SHOWN: [RaceId, 0 | 1 | 2, AgeId, string, { times: number[] }][] = [
  ['humans', 0, 0, 'météorites', FALL], ['humans', 0, 1, 'volée enflammée', FALL], ['humans', 0, 2, 'rochers', FALL], ['humans', 0, 3, 'mortiers', FALL],
  ['humans', 0, 4, 'frappe aérienne', { times: [400, 800, 1000, 1200, 1500, 1800, 2200, 2900] }], ['humans', 0, 5, 'laser orbital', FALL],
  ['humans', 1, 1, 'ravitaillement', LATE], ['humans', 2, 2, 'embuscade', LATE], ['reptiles', 1, 1, 'marais', LATE],
  ['reptiles', 2, 2, 'ruée', { times: [300, 700, 950, 1200, 1700, 2300, 2900, 3300] }],
  ['machines', 1, 1, 'surtension', LATE], ['machines', 2, 2, 'colosse', { times: [300, 700, 900, 1050, 1150, 1250, 1500, 2000] }], ['undead', 1, 1, 'réveil', LATE],
  ['undead', 2, 2, 'faucheuse', { times: [150, 400, 700, 900, 1000, 1050, 1100, 1500] }],
];

const SCENES: Scene[] = [
  {
    group: 'Coups', name: 'corps à corps', width: 2050, times: [16, 50, 83, 116, 150, 200, 300, 500],
    setup: (r) => row(r, 12, 165, (dx, i) => {
      const u = r.put(1, FOES[i % 4]!, dx);
      r.at(0, hit(u, ...MELEE[i]!, 0.12));
    }),
  },
  {
    group: 'Coups', name: 'à distance', width: 2050, times: [16, 50, 83, 116, 150, 200, 300, 500],
    setup: (r) => row(r, 12, 165, (dx, i) => {
      const u = r.put(1, FOES[i % 4]!, dx);
      r.at(0, hit(u, ...RANGED[i]!, 0.12));
    }),
  },
  {
    group: 'Coups', name: 'efficacité', width: 1150, times: [16, 50, 100, 150, 200, 300, 450, 700],
    setup: (r) => row(r, 6, 180, (dx, i) => {
      const u = r.put(1, 'humans_2_melee', dx);
      r.at(0, hit(u, i % 2 ? 'hammer' : 'sword', i % 2 ? 'blunt' : 'slash', [0.02, 0.02, 0.1, 0.1, 0.24, 0.24][i]!, { eff: ([-1, -1, 0, 0, 1, 1] as const)[i]! }));
    }),
  },
  {
    group: 'Coups', name: 'critique', width: 620, times: [16, 33, 66, 100, 150, 220, 350, 600],
    setup: (r) => {
      const a = r.put(0, 'humans_1_heavy', -75);
      const b = r.put(1, 'humans_2_melee', 40);
      a.act = 'recover';
      r.at(0, hit(b, 'fist', 'blunt', 0.35, { src: a.id, crit: true, eff: 1 }));
    },
  },
  ...([2, 1, 0] as const).map((gore): Scene => ({
    group: 'Coups', name: `mort, sang ${gore}`, width: 1150, times: [16, 50, 100, 160, 250, 400, 700, 1400],
    setup: (r) => {
      r.configure({ gore });
      row(r, 5, 215, (dx, i) => {
        const u = r.put(1, ['humans_2_melee', 'humans_0_melee', 'machines_2_melee', 'undead_2_melee', 'reptiles_1_heavy'][i]!, dx);
        const fx = (['sword', 'club', 'hammer', 'axe', 'bullet'] as const)[i]!;
        const type = (['slash', 'blunt', 'blunt', 'slash', 'pierce'] as const)[i]!;
        r.at(0, hit(u, fx, type, 0.4, { lethal: true, crit: i === 1 }), death(u, fx, type, [1, 2.4, 1.4, 1.2, 0.3][i]!));
      });
    },
  })),
  {
    group: 'Coups', name: 'géant abattu', width: 1150, floor: 0.88, times: [16, 60, 120, 200, 400, 800, 1200, 1800],
    setup: (r) => {
      const g = r.put(1, 'humans_0_giant', 60);
      r.put(0, 'humans_1_heavy', -220);
      r.at(0, hit(g, 'hammer', 'blunt', 0.2, { lethal: true, crit: true }), death(g, 'hammer', 'blunt', 1.6));
    },
  },
  {
    group: 'Coups', name: 'esquive et parade', width: 760, times: [16, 50, 83, 116, 160, 230, 350, 600],
    setup: (r) => {
      const a = r.put(1, 'humans_1_ranged', -160);
      const b = r.put(1, 'humans_2_melee', 160);
      b.face = -1;
      r.at(0, { k: 'dodge', dst: a.id, x: a.x, y: a.y }, { k: 'parry', dst: b.id, src: -1, x: b.x, y: b.y });
    },
  },
  {
    group: 'Coups', name: 'niveau', width: 620, times: [16, 66, 133, 220, 350, 500, 700, 900],
    setup: (r) => {
      const a = r.put(0, 'humans_2_melee', 0);
      r.at(0, { k: 'level', unit: a.id, level: 4, x: a.x, y: a.y });
    },
  },
  {
    group: 'Tirs', name: 'ricochet', width: 760, times: [0, 100, 200, 250, 300, 350, 400, 500, 600, 800, 1000, 1300],
    setup: (r) => {
      const a = r.put(0, 'humans_1_ranged', -300);
      const b = r.put(1, 'humans_2_heavy', 130);
      shoot(r, 0, a, b, 'arrow', { dur: 5, end: () => [{ k: 'ricochet', x: b.x, y: b.y, z: 45, dst: b.id, dstKind: 1, dir: 1, fx: 'arrow' }] });
    },
  },
  ...GALLERIES.map((list, g): Scene => ({
    group: 'Tirs', name: `galerie ${g + 1}`, width: 1100, floor: 0.9, times: [60, 150, 250, 350, 420, 500, 600, 800],
    setup: (r) => list.forEach(([fx, lob], i) => {
      const y = 8 + i * 28;
      const a = r.put(0, 'humans_3_ranged', -420 - (i % 2) * 40, y);
      const b = r.put(1, FOES[i % 4]!, 330 + (i % 2) * 70, y);
      shoot(r, 0, a, b, fx, { lob, dur: lob ? 14 : 7, splash: lob ? 60 : 0, ...(lob ? { end: (): SimEvent[] => [{ k: 'blast', x: b.x, y, r: 60, fx, type: 'explosive', team: 0 }] } : {}) });
    }),
  })),
  ...(['fire', 'other'] as const).map((set): Scene => ({
    group: 'Zones', name: set === 'fire' ? 'explosions' : 'éclats divers', width: 1500, floor: 0.86, times: [16, 60, 100, 150, 220, 320, 450, 700], loop: 3000,
    setup: (r) => {
      const list: [WeaponFx, number][] = set === 'fire' ? [['grenade', 34], ['shell', 60], ['rocket', 95], ['cannonball', 130]] : [['boulder', 84], ['acid', 70], ['plasma', 80], ['flame', 60], ['soul', 70], ['holy', 70]];
      row(r, list.length, set === 'fire' ? 330 : 235, (dx, i) => {
        r.put(1, FOES[i % 4]!, dx + 60);
        r.at(0, { k: 'blast', x: r.center + dx, y: 70, r: list[i]![1], fx: list[i]![0], type: 'explosive', team: 0 });
      });
    },
  })),
  {
    group: 'Zones', name: 'choc et impulsion', width: 1100, floor: 0.86, times: [16, 60, 100, 150, 220, 320, 450, 700],
    setup: (r) => row(r, 3, 330, (dx, i) => {
      r.put(0, 'humans_1_heavy', dx);
      r.at(0, { k: 'blast', x: r.center + dx, y: 70, r: [90, 110, 190][i]!, fx: i === 2 ? 'lightning' : 'stomp', type: 'blunt', team: 0 });
    }),
  },
  {
    group: 'Zones', name: 'zones au sol', width: 1700, floor: 0.86, times: [100, 300, 700, 1500], loop: 5000,
    setup: (r) => (['swamp', 'poison', 'burn', 'supply'] as const).forEach((kind, i) => {
      const dx = [-560, -170, 110, 520][i]!;
      r.put(i === 3 ? 0 : 1, 'humans_2_melee', dx + 30);
      r.at(0, () => (r.state.zones.push({ id: 900 + i, owner: 0, team: 0, kind, x: r.center + dx, y: 65, r: [200, 100, 90, 190][i]!, t: 80, dur: 80, p: 1 }), []));
    }),
  },
  {
    group: 'Tirs', name: 'rayons', width: 1500, times: [16, 50, 83, 116, 150, 200, 300, 500],
    setup: (r) => (['laser', 'lightning', 'holy', 'flame', 'soul', 'shotgun'] as const).forEach((fx, i) => {
      const y = 10 + i * 22;
      const dx = i % 2 ? 60 : -640;
      const a = r.put(0, 'humans_5_melee', dx, y);
      const b = r.put(1, 'humans_2_melee', dx + (i < 3 ? 420 : 260), y);
      r.at(i > 2 ? 0 : 0, { k: 'beam', src: a.id, player: 0, socket: -1, fx, x: a.x + 24, y, z: 50, tx: b.x, ty: y, tz: 40 });
    }),
  },
  ...SKILL_SETS.map((ids, i): Scene => ({
    group: 'Compétences', name: `compétences ${i + 1}`, width: 1700, floor: 0.86, times: [16, 60, 110, 170, 250, 350, 500, 750],
    setup: (r) => row(r, ids.length, 330, (dx, k) => {
      const skill = ids[k]!;
      const a = r.put(0, ['humans_2_melee', 'humans_1_special', 'humans_1_heavy', 'humans_3_special'][k % 4]!, dx - 60);
      const b = r.put(1, 'humans_0_melee', dx + 90);
      a.tk = 1;
      a.tid = b.id;
      a.act = 'cast';
      const near = ['warcry', 'taunt', 'smoke', 'barrier', 'raise', 'overcharge', 'summon', 'heal'].includes(skill);
      r.at(0, { k: 'skill', unit: a.id, skill, x: a.x, y: a.y, tx: near ? a.x : b.x, ty: b.y, r: skill === 'cleave' ? 80 : ['bash', 'execute', 'aimed', 'mark', 'net', 'drain', 'blink', 'charge'].includes(skill) ? 0 : 110 },
        ...(skill === 'heal' ? [{ k: 'heal', unit: a.id, amount: 42, x: a.x, y: a.y } as const] : []));
    }),
  })),
  {
    group: 'Compétences', name: 'états', width: 1750, floor: 0.8, times: [100, 350, 800, 1400], loop: 4000,
    setup: (r) => (['stun', 'root', 'burn', 'poison', 'mark', 'invuln', 'fear', 'taunted', 'haste', 'might'] as const).forEach((k, i) => {
      const u = r.put(1, FOES[i % 4]!, (i - 4.5) * 165);
      if (k === 'haste') u.act = 'walk';
      r.at(0, () => (u.fx.push({ k, t: 200, p: 1, src: 0, sid: -1 }), [{ k: 'effect', unit: u.id, effect: k }]));
    }),
  },
  {
    group: 'Compétences', name: 'boucliers', width: 900, times: [50, 120, 200, 300, 400, 450, 520, 700],
    setup: (r) => {
      const a = r.put(1, 'humans_2_melee', -200);
      const b = r.put(1, 'machines_2_heavy', 160);
      r.at(0, () => ((a.shield = 60), (a.wane = 0.01), (b.shield = b.maxShield = 90), []));
      r.at(100, () => ((b.shield = 50), [hit(b, 'sword', 'slash', 0.05)]));
      r.at(350, () => ((b.shield = 0), (a.shield = 0), delete a.wane, [hit(b, 'hammer', 'blunt', 0.1), hit(a, 'hammer', 'blunt', 0.1)]));
    },
  },
  ...POWERS_SHOWN.map(([race, slot, age, name, x]): Scene => ({
    group: 'Pouvoirs', name, width: 1700, floor: 0.86, times: x.times, loop: 4200,
    setup: (r) => {
      r.arena({ races: [race, 'humans'], age });
      r.live = true;
      for (let i = 0; i < 6; i++) {
        const u = r.put(slot === 1 && race === 'humans' ? 0 : 1, FOES[i % 4]!, 60 + (i - 2.5) * 70, 20 + ((i * 37) % 100));
        u.stats.speed = 0;
        u.maxHp = u.hp = 4000;
      }
      for (let i = 0; i < 4; i++) r.state.corpses.push({ id: 5000 + i, def: 'humans_0_melee', owner: 1, team: 1, x: r.center - 100 + i * 70, y: 30 + i * 22, t: 400, level: 1 });
      r.cast(0, slot, 60);
    },
  })),
  {
    group: 'Moments', name: 'or', width: 900, times: [50, 150, 250, 350, 450, 600, 800, 1000],
    setup: (r) => {
      const u = r.put(1, 'humans_2_melee', 60);
      r.at(0, hit(u, 'axe', 'slash', 0.3, { lethal: true }), death(u, 'axe', 'slash', 1), { k: 'gold', player: 0, amount: 48, x: u.x, y: u.y, why: 'kill' });
    },
  },
  {
    group: 'Moments', name: 'sauvetages', width: 1100, times: [50, 120, 200, 300, 450, 700, 900, 1100],
    setup: (r) => row(r, 3, 330, (dx, i) => {
      const u = r.put(0, ['humans_2_heavy', 'humans_2_melee', 'reptiles_1_heavy'][i]!, dx);
      r.at(0, { k: 'save', unit: u.id, why: (['laststand', 'lastSquare', 'tailDrop'] as const)[i]! });
    }),
  },
  {
    group: 'Moments', name: 'base détruite', width: 1900, floor: 0.88, times: [100, 400, 700, 1000, 1300, 1500, 1800, 2600], loop: 5000,
    setup: (r) => {
      r.center = r.state.players[1]!.base.x - 200;
      r.at(0, { k: 'baseDown', player: 1, x: r.state.players[1]!.base.x, by: 0 });
    },
  },
  {
    // Le bâtiment et les troupes projetées se jugent dans dev/bases.html et dev/scene.html : ici, l'onde seule.
    group: 'Moments', name: 'sursaut', width: 1500, floor: 0.86, times: [50, 100, 160, 230, 320, 450, 600, 1100], loop: 4000,
    setup: (r) => {
      const x = r.state.players[0]!.base.gate;
      r.center = x + 160;
      const foes = Array.from({ length: 12 }, (_, i) => r.put(1, FOES[i % 4]!, -120 + i * 32, 10 + ((i * 41) % 110)));
      r.at(0, { k: 'rally', player: 0, x, r: RALLY_RADIUS }, { k: 'blast', x, y: 65, r: RALLY_RADIUS, fx: 'stomp', type: 'blunt', team: 0 },
        ...foes.map((u) => hit(u, 'stomp', 'blunt', 0.12, { by: 'power' })));
    },
  },
  {
    group: 'Moments', name: 'mur, piège, chantier', width: 1500, times: [50, 120, 200, 300, 450, 700, 1000, 1400],
    setup: (r) => {
      const p = r.state.players[1]!;
      r.center = p.base.gate - 60;
      r.at(0, { k: 'wallDown', player: 1, x: p.base.gate - 78 }, { k: 'trap', player: 1, x: p.base.gate - 400, y: 65 }, { k: 'build', player: 1, what: 'turret', socket: 0, level: 1 });
    },
  },
  {
    group: 'Moments', name: 'avant-poste et changement d’âge', width: 1500, times: [50, 150, 300, 500, 700, 1000, 1300, 1700],
    setup: (r) => r.at(0, { k: 'outpost', index: 0, team: 0, x: r.center + 330 }, () => {
      r.state.players[0]!.base.x = r.center - 330;
      return [{ k: 'evolve', player: 0, age: 1 }];
    }),
  },
  {
    group: 'Moments', name: 'mort subite', width: 1500, times: [50, 200, 350, 500, 900, 1800, 3300, 3700], loop: 5000,
    setup: (r) => r.at(0, { k: 'suddenDeath' }),
  },
  {
    group: 'Moments', name: 'victoire', width: 1500, times: [100, 500, 1000, 2000], loop: 6000,
    setup: (r) => r.at(0, { k: 'end', winner: 0 }),
  },
  {
    group: 'Moments', name: 'signaux', width: 1300, times: [50, 200, 500, 1000],
    setup: (r) => (['attack', 'defend', 'gold', 'look'] as const).forEach((kind, i) => r.at(0, { k: 'ping', player: i % 2, x: r.center + (i - 1.5) * 260, kind })),
  },
  {
    group: 'Bataille', name: 'bataille', width: 1700, follow: true, times: [0, 100, 200, 300, 400, 500, 600, 700], loop: 1e9,
    setup: (r) => {
      const o = { races: (q.get('races') ?? 'humans,undead').split(',') as RaceId[], age: Number(q.get('age') ?? 2), ai: true, seed: Number(q.get('seed') ?? 3), size: Number(q.get('size') ?? 1) };
      r.arena(o);
      r.skip(Number(q.get('tick') ?? 1500));
      if (r.state.winner !== null) {
        // Partie déjà finie à cet instant : on reprend quinze secondes avant la fin.
        const last = r.state.tick;
        r.arena(o);
        for (let i = 0; i < last - 300; i++) step(r.state);
      }
      r.live = true;
    },
  },
];

/* ───────── Mise en route ───────── */

const range = new Range();
let playing = true;
let speed = 1;
const ready = range.open(document.getElementById('range')!);
declare global {
  interface Window {
    __fx: Range;
  }
}
window.__fx = range;

/* ───────── Pupitre ───────── */

const menu = document.getElementById('menu')!;
const info = document.getElementById('info')!;
const button = (label: string, act: () => void, parent: HTMLElement = menu): HTMLButtonElement => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = act;
  parent.append(b);
  return b;
};
const title = (t: string): void => {
  const e = document.createElement('h2');
  e.textContent = t;
  menu.append(e);
};
let current: Scene = SCENES.find((s) => s.name === q.get('scene')) ?? SCENES[0]!;
const start = (s: Scene): void => {
  current = s;
  range.play(s, Number(q.get('seed') ?? 1));
};

await ready;
title('Temps');
button('Rejouer (R)', () => start(current));
button('Pause (P)', () => (playing = !playing));
button('+1 image (N)', () => ((playing = false), range.frame(1000 / 60)));
for (const k of [1, 0.5, 0.25, 0.1]) button(`x${k}`, () => (speed = k));
title('Réglages');
for (const quality of ['low', 'medium', 'high'] as const) button(quality, () => range.configure({ quality }));
for (const gore of [0, 1, 2] as const) button(`sang ${gore}`, () => range.configure({ gore }));
for (const lang of ['fr', 'en'] as const) button(lang, () => range.configure({ lang }));
for (const group of new Set(SCENES.map((s) => s.group))) {
  title(group);
  for (const s of SCENES.filter((o) => o.group === group)) button(s.name, () => start(s));
}
addEventListener('keydown', (e) => {
  if (e.key === 'r') start(current);
  if (e.key === 'p') playing = !playing;
  if (e.key === 'n') {
    playing = false;
    range.frame(1000 / 60);
  }
});
start(current);
let last = performance.now();
const loop = (now: number): void => {
  const dt = Math.min(60, now - last);
  last = now;
  if (playing) range.frame(dt * speed);
  if (document.getElementById('sheet')!.childElementCount === 0) {
    const host = document.getElementById('range')!;
    range.draw(host.clientWidth, host.clientHeight);
    info.textContent = `${current.name}  ${Math.round(range.time)} ms  ${range.log.at(-1) ?? ''}`;
    if (playing && !range.live && range.time > (current.loop ?? 2600)) start(current);
  }
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
