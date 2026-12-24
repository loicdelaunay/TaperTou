/**
 * Page d'essai : une partie IA contre IA, que l'on peut avancer pas à pas pour capturer de vrais combats.
 *
 *   /dev/scene.html?map=canyon&seed=7&races=humans,undead&size=1&tick=4000&x=1900&zoom=1&quality=high
 *
 * map       canyon, jungle, scrapyard, tundra, necropolis
 * seed      graine de la partie
 * races     une par joueur, camp gauche puis camp droit ; la liste se répète si elle est trop courte
 * size      joueurs par camp, 1 à 3
 * age       âge de départ, 0 à 5 · pace fast, normal, epic · level easy, normal, hard, brutal · mutators liste
 * mode      skirmish (défaut), survival ; mission = identifiant d'une mission de campagne
 * tick      avance rapide sans image jusqu'à ce tick (20 par seconde) avant d'afficher
 * x, zoom   caméra ; x = « fight » suit le combat principal
 * crowd     remplit le champ de bataille jusqu'à ce nombre de troupes (mesure de performance)
 * bars      always, hurt, never · quality low, medium, high · gore 0 à 2 · shake 0 à 1 · lang fr, en
 * me        joueur local, -1 = spectateur (défaut)
 * play      1 = joue en temps réel (molette, glisser, flèches) ; sinon tout est figé et l'on avance par __dev
 * curtain   1 = commence par le lever de rideau
 * zones     1 = montre la place de l'interface
 * missing   préfixes d'images à faire disparaître, pour voir les dessins de secours : missing=map_,icons
 *
 * Capture : node tools/shot.mjs "/dev/scene.html?tick=4000&x=fight" sortie.png 1920 1080 200 "__dev.advance(1500)"
 * __dev.advance(ms, { every }) attend le chargement, joue ms millisecondes à pas fixe et ne dessine que la dernière
 * image (ou une sur `every`). __dev.renderer, __dev.state, __dev.ready et __dev.bench(n) sont aussi disponibles.
 */
import '@fontsource/protest-strike/latin-400.css';
import '@fontsource/bangers/latin-400.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import { loadManifests } from '../src/app/assets';
import type { Settings } from '../src/app/contracts';
import { DEFAULT_SETTINGS, settings as saved } from '../src/app/store';
import {
  createMatch, LANE_DEPTH, SHOP_ROLES, spawnUnit, step, TICK_RATE, unitFor,
  type AgeId, type Difficulty, type MapId, type MatchConfig, type MutatorId, type Pace, type RaceId, type SimEvent, type SimState,
} from '../src/sim/index';
import { createRenderer } from '../src/render/index';
import type { Engine } from '../src/render/world/engine';

const q = new URLSearchParams(location.search);
const num = (key: string, base: number): number => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : base);
const text = <T extends string>(key: string, base: T): T => (q.get(key) ?? base) as T;

function matchConfig(): MatchConfig {
  const size = Math.min(3, Math.max(1, num('size', 1)));
  const races = (q.get('races') ?? 'humans,undead').split(',') as RaceId[];
  const mission = q.get('mission');
  const mode = mission ? 'campaign' : text<'skirmish' | 'survival'>('mode', 'skirmish');
  const level = text<Difficulty>('level', 'hard');
  const sides = mode === 'skirmish' ? 2 : 1;
  const personalities = ['balanced', 'rusher', 'economist', 'turtle'] as const;
  return {
    mode, seed: num('seed', 7), pace: text<Pace>('pace', 'fast'), map: text<MapId>('map', 'canyon'),
    mutators: (q.get('mutators')?.split(',').filter(Boolean) ?? []) as MutatorId[],
    startAge: num('age', 0) as AgeId, maxAge: 5, missionId: mission,
    players: Array.from({ length: size * sides }, (_, i) => ({
      name: `IA ${i + 1}`, title: 'rookie', team: (i < size ? 0 : 1) as 0 | 1, slot: i % size, race: races[i % races.length] ?? 'humans',
      color: i < size ? i : 3 + (i - size), controller: { kind: 'ai' as const, difficulty: level, personality: personalities[i % 4]! },
    })),
  };
}

/** Foule de mesure : des troupes de toutes sortes face à face, réparties autour du centre. */
function crowd(s: SimState, n: number): void {
  const roles = SHOP_ROLES.filter((r) => r !== 'champion' && r !== 'giant');
  for (let i = s.units.length; i < n; i++) {
    const p = s.players[i % s.players.length]!;
    const dir = p.team === 0 ? -1 : 1;
    const role = roles[Math.floor(i / 2) % roles.length] as Exclude<(typeof roles)[number], 'champion'>;
    const u = spawnUnit(s, p, unitFor(p.race, p.age, role).id, {
      x: s.width / 2 + dir * (60 + ((i * 53) % 900)), y: 8 + ((i * 37) % (LANE_DEPTH - 16)), act: 'walk',
    });
    // Assez solides pour que la foule reste une foule pendant la mesure.
    u.hp = u.maxHp *= 40;
  }
}

const settings: Settings = {
  ...DEFAULT_SETTINGS, quality: text('quality', 'high'), healthBars: text('bars', 'hurt'), gore: num('gore', 2) as Settings['gore'], shake: num('shake', 1),
  lang: text('lang', 'fr'),
};
// Les marionnettes lisent les réglages de l'application.
saved.value = settings;

interface Counters { draws: number }
/** Compte les appels de dessin sans rien changer au rendu. */
function countDraws(gl: WebGL2RenderingContext): Counters {
  const c: Counters = { draws: 0 };
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
    const original = gl[name].bind(gl) as (...a: unknown[]) => void;
    (gl as unknown as Record<string, unknown>)[name] = (...a: unknown[]): void => {
      c.draws++;
      original(...a);
    };
  }
  return c;
}

/**
 * Travaux de fond en cours : téléchargements, décodages, calculs découpés en tranches (setTimeout très courts). Le temps
 * de la page est figé entre deux pas : sans cette attente, une image demandée pendant une avance rapide n'arriverait
 * qu'après la capture.
 */
let pending = 0;
const watch = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => (...a: A): Promise<R> => {
  pending++;
  return fn(...a).finally(() => {
    pending--;
  });
};
globalThis.fetch = watch(globalThis.fetch.bind(globalThis));
globalThis.createImageBitmap = watch(globalThis.createImageBitmap.bind(globalThis) as (...a: unknown[]) => Promise<ImageBitmap>) as typeof createImageBitmap;
const later = globalThis.setTimeout.bind(globalThis);
const slices = new Set<number>();
globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms = 0, ...a: unknown[]): number => {
  if (ms > 40) return later(fn, ms, ...a) as unknown as number;
  const id = later(() => {
    if (slices.delete(id)) pending--;
    fn(...a);
  }, ms) as unknown as number;
  slices.add(id);
  pending++;
  return id;
}) as unknown as typeof setTimeout;
const forget = globalThis.clearTimeout.bind(globalThis);
globalThis.clearTimeout = ((id?: number): void => {
  if (id !== undefined && slices.delete(id)) pending--;
  forget(id);
}) as typeof clearTimeout;
async function idle(): Promise<void> {
  for (let calm = 0; calm < 3; calm = pending === 0 ? calm + 1 : 0) await new Promise((resolve) => later(resolve, 8));
}

const TICK_MS = 1000 / TICK_RATE;

class Dev {
  state!: SimState;
  renderer!: Engine;
  ready: Promise<void>;
  private counters!: Counters;
  private acc = 0;
  private follow = q.get('x') === 'fight';

  constructor() {
    this.ready = this.boot();
  }

  private async boot(): Promise<void> {
    const manifests = await loadManifests();
    for (const prefix of q.get('missing')?.split(',').filter(Boolean) ?? []) {
      for (const table of [manifests.art, manifests.units]) for (const name of Object.keys(table)) if (name.startsWith(prefix)) delete table[name];
    }
    // L'entrée du vrai jeu, avec en plus l'accès aux rouages dont les captures ont besoin.
    const engine = (await createRenderer(document.getElementById('scene')!, settings)) as Engine;
    this.renderer = engine;
    this.counters = countDraws(engine.renderer.gl as WebGL2RenderingContext);
    const s = createMatch(matchConfig());
    this.state = s;
    await engine.load(s.config, num('me', -1), () => {});
    const start = num('tick', 0);
    // Les deux dernières secondes passent par le moteur, sans dessin : les vues ont vécu, rien n'apparaît d'un coup.
    const warm = Math.min(start, 2 * TICK_RATE);
    while (s.tick < start - warm && s.winner === null) step(s);
    const n = num('crowd', 0);
    if (n > 0) crowd(s, n);
    await engine.prepare(s);
    engine.onTick(s, []);
    if (q.has('zoom')) engine.camera.zoom = num('zoom', 1);
    if (q.has('x') && !this.follow) engine.camera.moveTo(num('x', s.width / 2), true);
    engine.drawing = false;
    await this.run(warm * TICK_MS, 25);
    engine.drawing = true;
    if (this.follow) this.toFight();
    if (q.get('curtain') === '1') void engine.openCurtain();
    engine.frame(0, 0);
  }

  /** Relance toute la page d'essai dans un nouveau moteur, sans recharger : vérifie qu'une partie finie ne laisse rien. */
  reboot(): Promise<void> {
    this.acc = 0;
    this.ready = this.boot();
    return this.ready;
  }

  private toFight(): void {
    const x = this.renderer.hotspot ?? this.crowdCentre();
    this.renderer.camera.moveTo(x, true);
  }
  /** Milieu de la ligne de front : entre la troupe la plus avancée de chaque camp. */
  private crowdCentre(): number {
    let left = -1;
    let right = this.state.width + 1;
    for (const u of this.state.units) {
      if (u.team === 0) left = Math.max(left, u.x);
      else right = Math.min(right, u.x);
    }
    if (left < 0 || right > this.state.width) return this.state.width / 2;
    return (left + right) / 2;
  }

  tick(): SimEvent[] {
    const events = step(this.state);
    this.renderer.onTick(this.state, events);
    return events;
  }

  private async run(ms: number, dt: number): Promise<void> {
    this.frame(dt);
    await idle();
    for (let t = dt; t < ms - 0.01; t += dt) {
      this.frame(dt);
      if (pending > 0) await idle();
    }
  }
  private frame(dt: number): void {
    this.acc += dt;
    while (this.acc >= TICK_MS - 1e-6) {
      this.acc -= TICK_MS;
      this.tick();
    }
    this.renderer.frame(dt, Math.min(1, this.acc / TICK_MS));
  }

  /** Joue ms millisecondes à pas fixe et ne dessine que la dernière image, ou une image sur `every`. */
  async advance(ms: number, o: { dt?: number; every?: number } = {}): Promise<number> {
    await this.ready;
    await this.renderer.prepare(this.state);
    const dt = o.dt ?? 1000 / 60;
    const n = Math.max(1, Math.round(ms / dt));
    for (let i = 1; i <= n; i++) {
      this.renderer.drawing = i === n || (o.every !== undefined && i % o.every === 0);
      this.frame(dt);
      if (pending > 0) await idle();
    }
    this.renderer.drawing = true;
    if (this.follow) {
      this.toFight();
      this.renderer.frame(0, this.acc / TICK_MS);
    }
    return this.state.tick;
  }

  /** Coût d'une image : temps JavaScript moyen et pire (dessin compris, sans attendre la carte graphique), appels de dessin. */
  async bench(frames = 120): Promise<Record<string, number>> {
    await this.ready;
    const times: number[] = [];
    const sim: number[] = [];
    for (let i = 0; i < frames; i++) {
      this.acc += 1000 / 60;
      while (this.acc >= TICK_MS - 1e-6) {
        this.acc -= TICK_MS;
        const t = performance.now();
        const events = step(this.state);
        sim.push(performance.now() - t);
        const t1 = performance.now();
        this.renderer.onTick(this.state, events);
        times.push(performance.now() - t1);
      }
      this.counters.draws = 0;
      const t0 = performance.now();
      this.renderer.frame(1000 / 60, this.acc / TICK_MS);
      times.push(performance.now() - t0);
    }
    const total = times.reduce((a, b) => a + b, 0);
    times.sort((a, b) => a - b);
    return {
      units: this.state.units.length, meanMs: total / frames, medianMs: times[times.length >> 1]!, p95Ms: times[Math.floor(times.length * 0.95)]!,
      draws: this.counters.draws, simMs: sim.reduce((a, b) => a + b, 0) / Math.max(1, sim.length),
    };
  }

  get draws(): number {
    return this.counters.draws;
  }
  resetDraws(): void {
    this.counters.draws = 0;
  }
}

declare global {
  interface Window {
    __dev: Dev;
  }
}
const dev = new Dev();
window.__dev = dev;

if (q.get('zones') === '1') {
  for (const css of ['top:0;height:8.5%', 'bottom:0;height:21%']) {
    const z = document.createElement('div');
    z.className = 'zone';
    z.style.cssText = css;
    document.body.appendChild(z);
  }
}

if (q.get('play') === '1') {
  const info = document.getElementById('info')!;
  const scene = document.getElementById('scene')!;
  void dev.ready.then(() => {
    const { renderer } = dev;
    const { camera } = renderer;
    scene.addEventListener('wheel', (e) => {
      e.preventDefault();
      camera.zoomBy(Math.exp(-e.deltaY * 0.0014), e.offsetX);
    }, { passive: false });
    scene.addEventListener('pointermove', (e) => {
      if (e.buttons & 1) camera.pan((-e.movementX * camera.span) / scene.clientWidth);
    });
    const keys = new Set<string>();
    addEventListener('keydown', (e) => keys.add(e.key));
    addEventListener('keyup', (e) => keys.delete(e.key));
    let last = performance.now();
    let left = 0;
    let shown = 0;
    const loop = (now: number): void => {
      const dt = Math.min(100, now - last);
      last = now;
      const way = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      if (way) camera.pan(way * dt * 1.4);
      left += dt;
      while (left >= TICK_MS) {
        left -= TICK_MS;
        dev.tick();
      }
      dev.resetDraws();
      const t0 = performance.now();
      renderer.frame(dt, left / TICK_MS);
      const ms = performance.now() - t0;
      if (now - shown > 400) {
        shown = now;
        info.textContent = `${(1000 / Math.max(1, dt)).toFixed(0)} i/s  ${ms.toFixed(1)} ms js  ${dev.draws} dessins  ${dev.state.units.length} troupes  tick ${dev.state.tick}`;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}
