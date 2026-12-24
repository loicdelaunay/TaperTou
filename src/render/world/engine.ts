import { Container, type Renderer, WebGLRenderer } from 'pixi.js';
import { loadManifests } from '../../app/assets';
import type { Settings } from '../../app/contracts';
import {
  CHAMPIONS, PLAYER_COLORS, SHOP_ROLES, unitFor, worldWidth,
  type AgeId, type MatchConfig, type RaceId, type SimEvent, type SimState, type UnitDef,
} from '../../sim/index';
import type { BaseView, BattleRenderer, FxHost, FxLayer, OutpostView, Pick, UnitViewFactory } from '../contracts';
import { Actors } from './actors';
import { Backdrop } from './backdrop';
import { Camera } from './camera';
import { Heat, type Hotspot } from './heat';
import { Lighting } from './lighting';
import type { Parts } from './parts';
import { canvasResolution } from './quality';

const INK = '#1a1126';

export class Engine implements BattleRenderer {
  readonly units: UnitViewFactory;
  readonly cam: Camera;
  readonly actors: Actors;
  readonly backdrop = new Backdrop();
  readonly fx: FxLayer;
  /** Sans dessin : les pages d'essai avancent vite jusqu'à l'instant voulu. */
  drawing = true;
  private readonly stage = new Container({ label: 'scene' });
  private readonly world = new Container({ label: 'monde', isRenderGroup: true });
  private readonly below = new Container({ label: 'batiments-fond' });
  private readonly above = new Container({ label: 'batiments-devant' });
  private readonly motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  private readonly observer: ResizeObserver;
  private readonly host$: FxHost;
  private bases: BaseView[] = [];
  private outposts: OutpostView[] = [];
  private config: MatchConfig | null = null;
  private me = -1;
  private state: SimState | null = null;
  private slow = { factor: 1, left: 0 };
  private readonly lighting = new Lighting();
  private heat = new Heat(3860);
  /** Combat principal de toute la carte, et celui que suit le projecteur. */
  private fight: Hotspot | null = null;
  private lit: Hotspot | null = null;
  private destroyed = false;

  static async create(host: HTMLElement, settings: Settings, parts: Parts): Promise<Engine> {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    // La fabrique et les effets lisent les manifestes dès leur création.
    const [renderer] = await Promise.all([
      (async () => {
        const r = new WebGLRenderer();
        await r.init({
          width: w, height: h, resolution: canvasResolution(settings.quality, w, h), autoDensity: true, antialias: settings.quality === 'high',
          background: INK, powerPreference: 'high-performance', clearBeforeRender: true,
        });
        return r;
      })(),
      loadManifests(),
    ]);
    return new Engine(host, settings, parts, renderer);
  }

  private constructor(private readonly host: HTMLElement, private settings: Settings, private readonly parts: Parts, readonly renderer: WebGLRenderer) {
    const { canvas } = renderer;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText += ';position:absolute;inset:0;display:block;touch-action:none';
    host.appendChild(canvas);

    this.cam = new Camera(3860);
    this.cam.resize(renderer.screen.width, renderer.screen.height);
    this.units = parts.createUnitFactory(renderer as unknown as Renderer);
    this.fx = parts.createFxLayer(renderer as unknown as Renderer, settings);
    this.actors = new Actors(this.units, (p) => this.playerColor(p), this.cam);
    this.world.addChild(this.fx.back, this.actors.shadows, this.below, this.actors.layer, this.above, this.fx.front);
    this.stage.addChild(this.backdrop.back, this.world, this.backdrop.front, this.lighting.mesh);
    this.backdrop.clearing = (x) => 1 - 0.85 * Math.min(1, this.heat.at(x) * 2.2);

    this.host$ = {
      unitView: (id) => this.actors.byId.get(id)?.view ?? null,
      unitPos: (id) => {
        const a = this.actors.byId.get(id);
        return a ? { x: a.sx + a.push, y: a.sy, z: a.sz } : null;
      },
      shake: (power, x) => this.cam.shake(power * this.nearness(x)),
      slowmo: (factor, ms) => {
        if (this.cam.still || factor >= 1) return;
        this.slow = { factor: Math.min(this.slow.left > 0 ? this.slow.factor : 1, Math.max(0.05, factor)), left: Math.max(this.slow.left, ms / 1000) };
      },
      flash: () => {},
      playerColor: (p) => this.playerColor(p),
      turretMuzzle: (player, socket) => this.bases[player]?.muzzle(socket) ?? null,
      me: -1,
    };
    this.motion?.addEventListener('change', this.onMotion);
    this.onMotion();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
  }

  private onMotion = (): void => {
    this.cam.still = this.motion?.matches ?? false;
  };

  private playerColor(p: number): string {
    return PLAYER_COLORS[this.config?.players[p]?.color ?? 0] ?? PLAYER_COLORS[0];
  }

  /** 1 au centre de l'image, puis de moins en moins : un choc hors champ se sent à peine. */
  private nearness(x: number): number {
    const d = Math.abs(x - this.cam.x) / (this.cam.span / 2);
    return d <= 0.8 ? 1 : Math.max(0, 1 - (d - 0.8) * 1.1);
  }

  /* ───────────────────────── Chargement ───────────────────────── */

  async load(config: MatchConfig, me: number, progress: (p: number) => void): Promise<void> {
    this.unload();
    this.config = config;
    this.me = me;
    (this.host$ as { me: number }).me = me;
    const width = worldWidth(config);
    this.cam.setWorld(width);
    this.heat = new Heat(width);
    const steps = { decor: 0, bases: 0, units: 0 };
    const report = (): void => progress(Math.min(1, 0.35 * steps.decor + 0.25 * steps.bases + 0.4 * steps.units));
    const r = this.renderer as unknown as Renderer;

    config.players.forEach((_, i) => {
      const b = this.parts.createBaseView(r, config, i);
      this.bases.push(b);
      this.below.addChild(b.back);
      this.above.addChild(b.front);
      for (const p of b.pieces ?? []) {
        p.node.zIndex = p.y;
        this.actors.layer.addChild(p.node);
      }
    });
    const defs = config.players.flatMap((p, i) => this.roster(p.race, p.age ?? config.startAge).map((def) => ({ def, color: this.playerColor(i) })));
    let ready = 0;
    await Promise.all([
      this.backdrop.load(config.map, width, this.settings.quality, (p) => {
        steps.decor = p;
        report();
      }),
      ...defs.map(async ({ def, color }) => {
        await this.units.preload(def, color).catch(() => {});
        steps.units = ++ready / defs.length;
        report();
      }),
      Promise.all([this.fx.ready, ...this.bases.map((b) => b.ready)]).then(() => {
        steps.bases = 1;
        report();
      }),
    ]);
    const home = me >= 0 ? config.players[me] : undefined;
    this.cam.moveTo(home ? (home.team === 0 ? 0 : width) : width / 2, true);
    progress(1);
  }

  /** Troupes qu'un joueur peut aligner à un âge donné, champion compris. */
  private roster(race: RaceId, age: AgeId): UnitDef[] {
    return SHOP_ROLES.map((role) => (role === 'champion' ? CHAMPIONS[race] : unitFor(race, age, role)));
  }

  private unload(): void {
    this.actors.clear();
    this.fx.clear();
    for (const b of this.bases) b.destroy();
    for (const o of this.outposts) o.destroy();
    this.bases = [];
    this.outposts = [];
    this.state = null;
    this.slow = { factor: 1, left: 0 };
  }

  /* ───────────────────────── Un tick, une image ───────────────────────── */

  onTick(state: SimState, events: readonly SimEvent[]): void {
    this.state = state;
    while (this.outposts.length < state.outposts.length) {
      const o = this.parts.createOutpostView(this.renderer as unknown as Renderer, this.outposts.length);
      this.outposts.push(o);
      this.below.addChild(o.root);
    }
    this.actors.sync(state);
    for (const e of events) this.react(e);
    this.actors.prune(state);
    for (const b of this.bases) b.sync(state, events);
    for (const o of this.outposts) o.sync(state, events);
    this.fx.onEvents(state, events, this.host$);
  }

  private react(e: SimEvent): void {
    switch (e.k) {
      case 'hit': {
        this.heat.add(e.x, 0.35);
        const force = this.actors.hit(e);
        if (force > 0.5) this.cam.kick(e.dir, (force - 0.4) * 0.7 * this.nearness(e.x));
        break;
      }
      case 'death':
        this.actors.death(e);
        break;
      case 'evolveStart': {
        // Les troupes de l'âge suivant se préparent pendant la transition.
        const p = this.state?.players[e.player];
        if (p && p.age < 5) for (const def of this.roster(p.race, (p.age + 1) as AgeId)) void this.units.preload(def, this.playerColor(e.player)).catch(() => {});
        break;
      }
      default:
        break;
    }
  }

  frame(dtMs: number, alpha: number): void {
    if (this.destroyed) return;
    const dt = Math.min(100, Math.max(0, dtMs)) / 1000;
    const slow = this.pace(dt);
    this.cam.update(dt);
    this.actors.frame(dt, slow, alpha);
    const vdt = dt * slow;
    for (const b of this.bases) b.animate(vdt);
    for (const o of this.outposts) o.animate(vdt);
    this.fx.update(vdt, alpha);

    const { cam } = this;
    this.world.scale.set(cam.scale);
    this.world.position.set(cam.width / 2 + cam.offX - cam.x * cam.scale, cam.horizon + cam.offY);
    this.heat.update(vdt);
    const half = cam.span / 2;
    const last = this.lit?.x;
    this.fight = this.heat.hottest((x) => (this.fight && Math.abs(x - this.fight.x) < 300 ? 1.4 : 1));
    this.lit = this.heat.hottest((x) => (Math.abs(x - cam.x) < half ? 1 : 0.3) * (last !== undefined && Math.abs(x - last) < 300 ? 1.4 : 1));
    this.lighting.update(dt, cam, this.lit, this.rest, this.renderer.resolution);
    this.backdrop.update(dt, cam, cam.still);
    if (this.drawing && !this.renderer.context.isLost) this.renderer.render(this.stage);
  }

  /** Ralenti général, avec un retour progressif à la normale. */
  private pace(dt: number): number {
    if (this.slow.left <= 0) return 1;
    this.slow.left -= dt;
    const back = 0.12;
    if (this.slow.left <= 0) return 1;
    return this.slow.left < back ? 1 + (this.slow.factor - 1) * (this.slow.left / back) : this.slow.factor;
  }

  /* ───────────────────────── Caméra, repères, visée ───────────────────────── */

  get hotspot(): number | null {
    return this.fight?.x ?? null;
  }
  /** Entre deux combats, le projecteur attend au milieu du terrain, entre les deux armées. */
  private get rest(): number {
    return (this.state?.width ?? this.cam.x * 2) / 2;
  }
  get camera(): BattleRenderer['camera'] {
    return this.cam;
  }
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return this.cam.toWorld(sx, sy);
  }
  worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
    return this.cam.toScreen(x, y, z);
  }

  pick(_sx: number, _sy: number): Pick {
    return null;
  }
  setAim(_aim: { x: number; radius: number; color: string } | null): void {}
  setHighlight(_p: Pick): void {}

  setSettings(s: Settings): void {
    this.settings = s;
    this.cam.shakeGain = Math.max(0, Math.min(1, s.shake));
    this.fx.setSettings(s);
    this.resize();
  }

  resize(): void {
    if (this.destroyed) return;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (w < 1 || h < 1) return;
    const res = canvasResolution(this.settings.quality, w, h);
    const { screen } = this.renderer;
    if (w === screen.width && h === screen.height && res === this.renderer.resolution) return;
    this.renderer.resize(w, h, res);
    this.cam.resize(w, h);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.observer.disconnect();
    this.motion?.removeEventListener('change', this.onMotion);
    this.unload();
    this.fx.back.destroy({ children: true });
    this.fx.front.destroy({ children: true });
    this.backdrop.destroy();
    this.lighting.destroy();
    this.stage.destroy({ children: true });
    this.renderer.destroy({ removeView: true });
  }
}
