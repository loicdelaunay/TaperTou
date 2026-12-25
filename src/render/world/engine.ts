import { Container, type Renderer, RenderTexture, WebGLRenderer } from 'pixi.js';
import { loadManifests } from '../../app/assets';
import type { Settings } from '../../app/contracts';
import { drawn } from '../../app/store';
import { dirOf, gateOf, PLAYER_COLORS, socketPos, worldWidth, type AgeId, type MatchConfig, type SimEvent, type SimState } from '../../sim/index';
import { doorstep, groundY, type BaseView, type BattleRenderer, type FxHost, type FxLayer, type OutpostView, type Pick, type UnitViewFactory } from '../contracts';
import { Actors } from './actors';
import { Backdrop } from './backdrop';
import { Camera } from './camera';
import { Casting } from './casting';
import { Curtain } from './curtain';
import { Drama } from './drama';
import { Heat, type Hotspot } from './heat';
import { Lighting } from './lighting';
import { Marks, type Spot } from './marks';
import { Overhead } from './overhead';
import type { Parts } from './parts';
import { Pace } from './pace';
import { battleResolution } from './quality';
import { THEMES } from './scenery';
import { buildTagAtlas, type TagAtlas } from './tag-atlas';
import { Target } from './target';
import { Tempo } from './tempo';
import { discard } from './textures';

const INK = '#1a1126';
/** Secondes entre deux relevés des combats. */
const SCAN = 0.1;
/** Ticks sans aucune image au bout desquels la fenêtre est sûrement masquée (à x8, une image en couvre au plus 64). */
const ASLEEP = 120;
const NOTHING: readonly SimEvent[] = [];

interface Aim {
  x: number;
  radius: number;
  color: string;
}

/**
 * Le moteur de la scène : il assemble le décor, les troupes, les bases, les effets et la lumière, et les fait vivre
 * au rythme des ticks et des images. Il ne modifie jamais l'état de la partie.
 */
export class Engine implements BattleRenderer {
  readonly units: UnitViewFactory;
  readonly cam = new Camera(3860);
  readonly actors: Actors;
  /** Sans dessin : les pages d'essai avancent vite jusqu'à l'instant voulu. */
  drawing = true;

  private readonly stage = new Container({ label: 'scene' });
  private readonly world = new Container({ label: 'monde', isRenderGroup: true });
  private readonly below = new Container({ label: 'batiments-fond' });
  private readonly above = new Container({ label: 'batiments-devant' });
  /** Tout ce que le rideau fermé cache. */
  private readonly scenery: Container[];
  private readonly backdrop = new Backdrop();
  private readonly lighting = new Lighting();
  private readonly curtain = new Curtain();
  private readonly target = new Target();
  private readonly drama = new Drama(this.cam);
  private readonly tempo = new Tempo();
  private readonly fx: FxLayer;
  private readonly casting: Casting;
  private readonly overhead: Overhead;
  private readonly marks: Marks;
  private readonly fxHost: FxHost & { me: number };
  private readonly motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
  private readonly observer: ResizeObserver;
  private density: MediaQueryList | null = null;

  private config: MatchConfig | null = null;
  private state: SimState | null = null;
  private bases: BaseView[] = [];
  private outposts: OutpostView[] = [];
  private aim: Aim | null = null;
  private focus: Pick = null;
  private heat = new Heat(3860);
  private sinceScan = SCAN;
  /** Combat principal de toute la carte, celui que suit le projecteur, et où il attend sinon. */
  private fight: Hotspot | null = null;
  private lit: Hotspot | null = null;
  private rest = 1930;
  /** Position de la caméra à l'image précédente. */
  private seenX = 0;
  /** Base tombée, et sursaut d'une base, pendant ce tick. */
  private ruin: number | null = null;
  private wave: Extract<SimEvent, { k: 'rally' }> | null = null;
  private time = 0;
  private alpha = 0;
  /** Rideau fermé par le chargement : si personne ne demande son lever, il s'efface à la première image. */
  private staged = false;
  /** Vrai dès qu'une image a été demandée depuis le chargement. */
  private live = false;
  /** Ticks reçus depuis la dernière image. */
  private unseen = 0;
  /** Remises en route de la carte graphique dont on attend encore les marionnettes. */
  private recovering = 0;
  private destroyed = false;
  private readonly pace = new Pace();
  /** Images dessinées depuis le dernier relevé, et depuis combien de temps. */
  private count = { frames: 0, ms: 0 };
  private drewAt = 0;

  static async create(host: HTMLElement, settings: Settings, parts: Parts): Promise<Engine> {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    // La fabrique et les effets lisent les manifestes dès leur création.
    await loadManifests();
    const renderer = new WebGLRenderer();
    const [atlas] = await Promise.all([
      buildTagAtlas(),
      renderer.init({
        width: w, height: h, resolution: battleResolution(settings, w, h), autoDensity: true, antialias: settings.quality === 'high',
        background: INK, powerPreference: 'high-performance', clearBeforeRender: true,
      }),
    ]);
    return new Engine(host, settings, parts, renderer, atlas);
  }

  private constructor(
    private readonly host: HTMLElement, private settings: Settings, private readonly parts: Parts, readonly renderer: WebGLRenderer, private readonly atlas: TagAtlas,
  ) {
    const { canvas } = renderer;
    canvas.setAttribute('aria-hidden', 'true');
    // Une toile vierge est noire : on ne la montre qu'une fois le rideau dessus, et la page garde le rouge du théâtre.
    canvas.style.cssText += ';position:absolute;inset:0;display:block;touch-action:none;visibility:hidden';
    canvas.addEventListener('webglcontextrestored', this.onRestored);
    host.appendChild(canvas);

    this.cam.resize(renderer.screen.width, renderer.screen.height);
    this.cam.shakeGain = settings.shake;
    const gl = renderer as unknown as Renderer;
    const colorOf = (player: number): string => this.playerColor(player);
    this.units = parts.createUnitFactory(gl);
    this.fx = parts.createFxLayer(gl, settings);
    this.casting = new Casting(this.units, colorOf);
    this.actors = new Actors(this.units, colorOf, this.cam);
    this.marks = new Marks(atlas);
    this.overhead = new Overhead(atlas, this.cam);
    this.world.addChild(this.target.mesh, this.fx.back, this.marks.batch.mesh, this.actors.shadows, this.below, this.actors.layer, this.above, this.fx.front);
    this.scenery = [this.backdrop.back, this.world, this.backdrop.front, this.lighting.mesh];
    this.stage.addChild(...this.scenery, this.overhead.batch.mesh, this.drama.flash, this.curtain.root);
    // Chiffres et mots des effets : devant les barres de vie, qui les rayeraient.
    if (this.fx.signs) {
      this.scenery.push(this.fx.signs);
      this.stage.addChildAt(this.fx.signs, this.stage.getChildIndex(this.drama.flash));
    }

    this.fxHost = {
      me: -1,
      unitView: (id) => this.actors.byId.get(id)?.view ?? null,
      unitPos: (id) => {
        const a = this.actors.byId.get(id);
        return a ? { x: a.sx + a.push, y: a.sy, z: a.sz } : null;
      },
      shake: (power, x) => this.cam.shake(power * this.nearness(x)),
      slowmo: (factor, ms) => this.drama.slowmo(factor, ms),
      flash: (color, alpha, ms) => this.drama.light(color, alpha, ms),
      playerColor: colorOf,
      turretMuzzle: (player, socket) => this.bases[player]?.muzzle(socket) ?? null,
    };
    this.motion?.addEventListener('change', this.onMotion);
    this.onMotion();
    this.watchDensity();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
  }

  /**
   * Carte graphique réinitialisée (mise en veille, pilote relancé). PixiJS renvoie les images qu'il a gardées, mais les
   * marionnettes rendent les leurs pour économiser la mémoire et les rechargent : dessiner avant leur retour planterait.
   */
  private onRestored = (): void => {
    this.recovering++;
    void Promise.all(this.actors.list.map((a) => this.casting.ready(a.def.id, a.owner))).then(() => {
      this.recovering--;
    });
  };

  private onMotion = (): void => {
    this.cam.still = this.curtain.still = this.motion?.matches ?? false;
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
    this.fxHost.me = me;
    // Le public attend devant le rideau fermé.
    this.live = false;
    await this.curtain.prepare();
    if (this.destroyed) return;
    this.curtain.shut();
    this.curtain.update(0, this.cam.width, this.cam.height);
    this.present();
    this.renderer.canvas.style.visibility = '';

    const width = worldWidth(config);
    this.cam.setWorld(width);
    this.heat = new Heat(width);
    this.lighting.glow = THEMES[config.map].glow;
    this.build(config);
    const done = { decor: 0, houses: 0, troops: 0 };
    const step = (part: keyof typeof done) => (p: number): void => {
      done[part] = p;
      progress(Math.min(1, 0.35 * done.decor + 0.25 * done.houses + 0.4 * done.troops));
    };
    await Promise.all([
      this.backdrop.load(config.map, width, this.settings.quality, (source) => this.destroyed || this.renderer.texture.initSource(source), step('decor')),
      this.casting.open(config, step('troops')),
      Promise.all([this.fx.ready, ...this.bases.map((b) => b.ready)]).then(() => step('houses')(1)),
    ]);
    if (this.destroyed) return;
    // En équipe, la base du joueur est rarement au bord du monde : le rideau s'ouvre sur la sienne, pas sur celle d'un allié.
    const home = config.players[me];
    this.cam.moveTo(home ? doorstep(gateOf(config, home), home.team) : width / 2, true);
    this.rehearse();
    this.staged = true;
    progress(1);
  }

  private build(config: MatchConfig): void {
    config.players.forEach((_, player) => {
      const b = this.parts.createBaseView(this.renderer as unknown as Renderer, config, player);
      this.bases.push(b);
      this.below.addChild(b.back);
      this.above.addChild(b.front);
      // Les pans de mur se mêlent aux troupes : on passe devant ou derrière selon sa profondeur.
      for (const p of b.pieces ?? []) {
        p.node.zIndex = p.y;
        this.actors.layer.addChild(p.node);
      }
    });
  }

  /** Répétition générale sur une vignette : la carte graphique compile tous ses programmes maintenant, pas au premier coup d'épée. */
  private rehearse(): void {
    if (this.renderer.context.isLost) return;
    const cast = [...this.scenery, this.target.mesh, this.marks.batch.mesh, this.overhead.batch.mesh, this.drama.flash];
    const shown = cast.map((c) => c.visible);
    for (const c of cast) c.visible = true;
    const small = RenderTexture.create({ width: 64, height: 36 });
    this.renderer.render({ container: this.stage, target: small });
    cast.forEach((c, i) => {
      c.visible = shown[i]!;
    });
    small.destroy(true);
  }

  /** Partie déjà commencée (reconnexion, page d'essai) : attend les images de tout ce qui est en jeu. */
  prepare(state: SimState): Promise<void> {
    return this.casting.catchUp(state);
  }

  private unload(): void {
    this.actors.clear();
    this.fx.clear();
    for (const b of this.bases) b.destroy();
    for (const o of this.outposts) o.destroy();
    this.bases = [];
    this.outposts = [];
    this.state = null;
    this.aim = this.focus = this.fight = this.lit = null;
    this.drama.reset();
  }

  /* ───────────────────────── Un tick, une image ───────────────────────── */

  onTick(state: SimState, events: readonly SimEvent[]): void {
    this.state = state;
    this.tempo.tick();
    while (this.outposts.length < state.outposts.length) {
      const o = this.parts.createOutpostView(this.renderer as unknown as Renderer, this.outposts.length);
      this.outposts.push(o);
      this.below.addChild(o.root);
    }
    for (const p of state.players) this.casting.expect(p.id, p.age);
    // Fenêtre masquée, partie qui continue : on suit l'état sans rien mettre en scène. Sinon, des centaines de morts et
    // d'explosions attendraient le retour du joueur pour se jouer toutes à la fois.
    const asleep = ++this.unseen > ASLEEP;
    if (this.unseen === ASLEEP + 1) this.fx.clear();
    const shown = asleep ? NOTHING : events;
    this.actors.sync(state);
    this.ruin = this.wave = null;
    for (const e of shown) this.react(e);
    this.drama.settle();
    this.actors.prune(state, asleep);
    for (const b of this.bases) b.sync(state, shown);
    for (const o of this.outposts) o.sync(state, shown);
    if (!asleep) this.fx.onEvents(state, events, this.fxHost);
  }

  private react(e: SimEvent): void {
    switch (e.k) {
      case 'hit':
        // Une base qui s'effrite toute seule n'est pas un combat.
        if (e.by === 'crumble') break;
        this.heat.add(e.x, 0.35);
        this.drama.blow(this.actors.hit(e, this.wave) * this.nearness(e.x), e.dir);
        break;
      case 'rally':
        this.wave = e;
        this.heat.add(e.x + dirOf(this.config!.players[e.player]!.team) * 120, 3);
        break;
      case 'death':
        this.actors.death(e);
        break;
      case 'evolveStart':
        // Les troupes de l'âge suivant se préparent pendant la transition.
        this.casting.expect(e.player, Math.min(5, (this.state?.players[e.player]?.age ?? 0) + 1) as AgeId);
        break;
      case 'baseDown':
        this.ruin = e.x;
        break;
      case 'end':
        // On regardait souvent ailleurs : on va voir tomber la dernière base.
        if (this.ruin !== null) this.cam.travel(this.ruin);
        break;
      default:
        break;
    }
  }

  frame(dtMs: number, alpha: number): void {
    if (this.destroyed) return;
    const { cam, curtain, focus } = this;
    const dt = Math.min(100, Math.max(0, dtMs)) / 1000;
    this.live = true;
    this.unseen = 0;
    this.alpha = alpha;
    this.time += dt;
    if (this.staged) curtain.dismiss();
    this.staged = false;
    curtain.update(dt, cam.width, cam.height);
    cam.dolly = curtain.back * 0.12;
    cam.sink = curtain.framed * 0.095;
    this.lighting.house = curtain.dark;
    cam.update(dt);

    // Trois horloges : le spectateur (dt), la partie (accélérée ou non), et les vues, ralenties pendant les grands moments.
    const slow = this.drama.update(dt);
    const played = Math.min(0.25, dt * this.tempo.update(dt));
    const seen = played * slow;
    this.actors.frame(played, slow, alpha);
    for (const b of this.bases) b.animate(seen);
    for (const o of this.outposts) o.animate(seen);
    this.fx.update(seen, alpha);

    this.world.scale.set(cam.scale);
    this.world.position.set(cam.width / 2 + cam.offX - cam.x * cam.scale, cam.horizon + cam.offY);
    this.fx.signs?.scale.copyFrom(this.world.scale);
    this.fx.signs?.position.copyFrom(this.world.position);
    this.heat.update(seen);
    this.sinceScan += dt;
    // Saut de caméra (carte, « aller au combat ») : le premier plan doit déjà être à jour sur la première image.
    const jumped = Math.abs(cam.x - this.seenX) * cam.scale > cam.width * 0.15;
    this.seenX = cam.x;
    if (jumped || this.sinceScan >= SCAN) this.scan();
    if (jumped) this.backdrop.settle();
    this.lighting.update(dt, cam, this.lit, this.rest, this.renderer.resolution);
    this.backdrop.update(dt, cam, cam.still);

    const spot = this.spotOf(focus);
    this.marks.update(dt, cam.still, this.actors.list, this.aim, this.myTeam, focus, spot);
    this.target.update(dt, 1 / (cam.scale * this.renderer.resolution), cam.still);
    this.overhead.update(
      dt, this.actors.list, this.settings.healthBars, this.fxHost.me, this.myTeam === 1 ? 1 : 0, focus?.k === 'unit' ? focus.id : -1,
      spot && this.pointer(spot), cam.still ? 0.5 : 0.5 + 0.5 * Math.sin(this.time * 6), this.aim,
    );
    this.present();
    if (dtMs > 0) this.measure();
  }

  /** Combien d'images par seconde, et faut-il en alléger la résolution ? Derrière le rideau fermé, rien à mesurer. */
  private measure(): void {
    // Le temps vrai : celui que reçoit frame() est plafonné, et une machine très lente y paraîtrait stable.
    const now = performance.now();
    const ms = now - this.drewAt;
    this.drewAt = now;
    // Au-delà d'une seconde, ce n'est plus de la lenteur : la fenêtre était cachée.
    if (ms > 1000 || !this.drawing || this.curtain.covers) return;
    const { count } = this;
    count.frames++;
    count.ms += ms;
    if (count.ms >= 1000) {
      drawn.value = { fps: Math.round((count.frames * 1000) / count.ms), share: this.renderer.resolution / (globalThis.devicePixelRatio || 1) };
      count.frames = count.ms = 0;
    }
    if (this.settings.autoResolution && this.pace.frame(ms)) this.resize();
  }

  private present(): void {
    if (!this.drawing || this.recovering > 0 || this.renderer.context.isLost) return;
    const open = !this.curtain.covers;
    for (const c of this.scenery) c.visible = open;
    this.renderer.render(this.stage);
  }

  /** Relevé du champ de bataille, quelques fois par seconde : où l'on se bat, où braquer la lumière, quoi découvrir. */
  private scan(): void {
    this.sinceScan = 0;
    const { cam, heat, fight, lit, aim } = this;
    const half = cam.span / 2;
    this.fight = heat.hottest((x) => (fight && Math.abs(x - fight.x) < 300 ? 1.4 : 1));
    // Le projecteur ne quitte pas l'image : il suit le combat qu'on regarde, pas celui d'à côté.
    this.lit = heat.hottest((x) => (Math.abs(x - cam.x) < half * 0.95 ? 1 : 0) * (lit && Math.abs(x - lit.x) < 300 ? 1.4 : 1));
    let left = -1;
    let right = Infinity;
    const k = cam.scale;
    const mid = cam.width / 2 - cam.x * k;
    this.backdrop.cover();
    if (aim) this.backdrop.uncover(mid + aim.x * k, aim.radius * k, cam.width);
    for (const a of this.actors.list) {
      if (a.dying) continue;
      if (a.team === 0) left = Math.max(left, a.sx);
      else right = Math.min(right, a.sx);
      if (a.onScreen && a.sy > 40) this.backdrop.uncover(mid + a.sx * k, (a.def.radius * a.size * 1.6 + 45) * k, cam.width);
    }
    // Entre deux combats, il attend entre les deux armées, ou au plus près dans l'image ; sans armée, là où l'on regarde.
    const want = left >= 0 && right < Infinity ? (left + right) / 2 : left >= 0 ? left : right < Infinity ? right : cam.x;
    this.rest = Math.max(cam.x - half * 0.55, Math.min(cam.x + half * 0.55, want));
  }

  /* ───────────────────────── Caméra, repères, visée ───────────────────────── */

  get hotspot(): number | null {
    return this.fight?.x ?? null;
  }
  private get myTeam(): number {
    return this.config?.players[this.fxHost.me]?.team ?? -1;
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

  openCurtain(): Promise<void> {
    this.staged = false;
    return this.curtain.open();
  }
  async closeCurtain(instant = false): Promise<void> {
    this.staged = false;
    if (!instant) return this.curtain.close(this.settings.lang === 'fr' ? 'FIN' : 'THE END');
    await this.curtain.prepare();
    if (!this.destroyed) this.curtain.shut();
  }

  /** Ce qui se trouve sous un point de l'écran : une troupe d'abord, la plus en avant, puis une tourelle, une base, un avant-poste. */
  pick(sx: number, sy: number): Pick {
    const { cam, state } = this;
    const k = cam.scale;
    const x = cam.x + (sx - cam.width / 2 - cam.offX) / k;
    const y = (sy - cam.horizon - cam.offY) / k;
    const unit = this.actors.at(x, y, 13 / k);
    if (unit) return { k: 'unit', id: unit.id };
    for (let i = 0; i < this.bases.length; i++) {
      const h = this.bases[i]!.hit(x, -y);
      if (h) return h.k === 'turret' ? { k: 'turret', player: i, socket: h.socket } : { k: 'base', player: i };
    }
    const index = state?.outposts.findIndex((o) => Math.abs(x - o.x) < 95 && y > -340 && y < 70) ?? -1;
    return index >= 0 ? { k: 'outpost', index } : null;
  }

  setAim(aim: Aim | null): void {
    this.aim = aim;
    this.target.set(aim);
  }

  setHighlight(p: Pick): void {
    this.focus = p;
  }

  /** Cercle de sélection : au sol sous une troupe, autour d'un socle, devant une porte ou un avant-poste. */
  private spotOf(p: Pick): (Spot & { top: number }) | null {
    if (!p) return null;
    if (p.k === 'unit') {
      const a = this.actors.byId.get(p.id);
      if (!a || a.dying || !a.onScreen) return null;
      const y = groundY(a.sy);
      return { x: a.sx + a.push, y, r: a.def.radius * a.size * 1.5, top: y - a.sz - a.view.height * a.size - 6 };
    }
    if (p.k === 'outpost') {
      const o = this.state?.outposts[p.index];
      return o ? { x: o.x, y: groundY(30), r: 90, top: -330 } : null;
    }
    const player = this.state?.players[p.player];
    if (!player) return null;
    if (p.k === 'base') return { x: player.base.gate, y: groundY(30), r: 90, top: -250 };
    const at = socketPos(player, p.socket);
    return { x: at.x, y: -at.z, r: 46, top: -at.z - 96 };
  }

  private pointer(s: Spot & { top: number }): { x: number; y: number } {
    const { cam } = this;
    return { x: cam.width / 2 + cam.offX + (s.x - cam.x) * cam.scale, y: Math.max(cam.height * 0.14, cam.horizon + cam.offY + s.top * cam.scale) };
  }

  setSettings(s: Settings): void {
    if (s.quality !== this.settings.quality || s.autoResolution !== this.settings.autoResolution) this.pace.reset();
    this.settings = s;
    this.cam.shakeGain = s.shake;
    this.fx.setSettings(s);
    this.resize();
  }

  resize(): void {
    if (this.destroyed) return;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (w < 1 || h < 1) return;
    const res = battleResolution(this.settings, w, h, this.pace.ease);
    const { screen } = this.renderer;
    if (w === screen.width && h === screen.height && Math.abs(res - this.renderer.resolution) < 0.001) return;
    this.renderer.resize(w, h, res);
    this.cam.resize(w, h);
    // Changer de taille efface l'image : on la refait tout de suite, sinon la fenêtre clignote pendant qu'on la tire.
    if (this.live) this.frame(0, this.alpha);
    else {
      this.curtain.update(0, w, h);
      this.present();
    }
  }

  /** La fenêtre peut passer d'un écran à l'autre : même taille, autre densité de pixels. */
  private watchDensity(): void {
    this.density?.removeEventListener('change', this.onDensity);
    this.density = globalThis.matchMedia?.(`(resolution: ${globalThis.devicePixelRatio || 1}dppx)`) ?? null;
    this.density?.addEventListener('change', this.onDensity);
  }
  private onDensity = (): void => {
    this.watchDensity();
    this.resize();
  };

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.observer.disconnect();
    this.motion?.removeEventListener('change', this.onMotion);
    this.density?.removeEventListener('change', this.onDensity);
    this.renderer.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.unload();
    this.fx.back.destroy({ children: true });
    this.fx.front.destroy({ children: true });
    this.backdrop.destroy();
    this.lighting.destroy();
    this.overhead.destroy();
    this.curtain.destroy();
    this.marks.destroy();
    this.target.destroy();
    discard(this.atlas.texture);
    this.stage.destroy({ children: true });
    this.renderer.destroy({ removeView: true });
  }
}
