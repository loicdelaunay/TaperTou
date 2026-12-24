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
 * bars      always, hurt, never · quality low, medium, high · gore 0 à 2
 * me        joueur local, -1 = spectateur (défaut)
 * play      1 = joue en temps réel (molette, glisser, flèches) ; sinon tout est figé et l'on avance par __dev
 * zones     1 = montre la place de l'interface
 *
 * Capture : node tools/shot.mjs "/dev/scene.html?tick=4000&x=fight" sortie.png 1920 1080 200 "__dev.advance(1500)"
 * __dev.advance(ms, { every }) attend le chargement, joue ms millisecondes à pas fixe et ne dessine que la dernière
 * image (ou une sur `every`). __dev.renderer, __dev.state, __dev.ready et __dev.bench(n) sont aussi disponibles.
 */
import 'pixi.js/unsafe-eval';
import { DEFAULT_SETTINGS } from '../src/app/store';
import type { Settings } from '../src/app/contracts';
import {
  createMatch, spawnUnit, step, TICK_RATE, UNITS, LANE_DEPTH, RACE_IDS, unitFor, SHOP_ROLES,
  type AgeId, type Difficulty, type MapId, type MatchConfig, type MutatorId, type Pace, type RaceId, type SimEvent, type SimState,
} from '../src/sim/index';
import { Engine } from '../src/render/world/engine';
import type { Parts } from '../src/render/world/parts';
import { standIns } from './scene-stand-ins';

const q = new URLSearchParams(location.search);
const num = (key: string, base: number): number => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : base);
const text = <T extends string>(key: string, base: T): T => (q.get(key) ?? base) as T;

/** Les vrais modules dès qu'ils existent et se chargent, sinon les doublures. */
async function parts(): Promise<{ parts: Parts; missing: string[] }> {
  const files = import.meta.glob(['../src/render/units/index.ts', '../src/render/fx/index.ts', '../src/render/bases/index.ts']);
  const forced = new Set((q.get('standin') ?? '').split(','));
  const missing: string[] = [];
  const pick = async (name: string): Promise<Partial<Parts>> => {
    const load = files[`../src/render/${name}/index.ts`];
    try {
      if (load && !forced.has(name)) return (await load()) as Partial<Parts>;
    } catch (e) {
      console.warn(`module ${name} illisible, doublure utilisée`, e);
    }
    missing.push(name);
    return {};
  };
  const [units, fx, bases] = await Promise.all([pick('units'), pick('fx'), pick('bases')]);
  return {
    missing,
    parts: {
      createUnitFactory: units.createUnitFactory ?? standIns.createUnitFactory,
      createFxLayer: fx.createFxLayer ?? standIns.createFxLayer,
      createBaseView: bases.createBaseView ?? standIns.createBaseView,
      createOutpostView: bases.createOutpostView ?? standIns.createOutpostView,
    },
  };
}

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
};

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

const TICK_MS = 1000 / TICK_RATE;

class Dev {
  state!: SimState;
  renderer!: Engine;
  missing: string[] = [];
  readonly ready: Promise<void>;
  private counters!: Counters;
  private acc = 0;
  private follow = q.get('x') === 'fight';

  constructor() {
    this.ready = this.boot();
  }

  private async boot(): Promise<void> {
    const found = await parts();
    this.missing = found.missing;
    const engine = await Engine.create(document.getElementById('scene')!, settings, found.parts);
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
    engine.onTick(s, []);
    if (q.has('zoom')) engine.camera.zoom = num('zoom', 1);
    if (q.has('x') && !this.follow) engine.camera.moveTo(num('x', s.width / 2), true);
    engine.drawing = false;
    this.run(warm * TICK_MS, 25);
    engine.drawing = true;
    if (this.follow) this.toFight();
    engine.frame(0, 0);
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

  /** Avance de ms millisecondes d'images de `dt`, sans toucher à l'horloge. */
  private run(ms: number, dt: number): void {
    for (let t = 0; t < ms - 0.01; t += dt) this.frame(dt);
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
    const dt = o.dt ?? 1000 / 60;
    const n = Math.max(1, Math.round(ms / dt));
    for (let i = 1; i <= n; i++) {
      this.renderer.drawing = i === n || (o.every !== undefined && i % o.every === 0);
      this.frame(dt);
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
        info.textContent = `${(1000 / Math.max(1, dt)).toFixed(0)} i/s  ${ms.toFixed(1)} ms js  ${dev.draws} dessins  ${dev.state.units.length} troupes  tick ${dev.state.tick}`
          + (dev.missing.length ? `\ndoublures : ${dev.missing.join(', ')}` : '');
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

// Les identifiants connus, pratiques depuis la console.
Object.assign(dev, { UNITS, RACE_IDS });
