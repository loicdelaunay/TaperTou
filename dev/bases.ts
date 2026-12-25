/**
 * Page d'essai des bases, des défenses et de l'avant-poste. Non livrée avec le jeu.
 * Le pupitre agit sur un état de partie local, comme le ferait la simulation, et envoie les mêmes événements.
 * Paramètres d'adresse : ?race=humans&age=1&foe=machines&foeAge=3&map=canyon&nu (sans pupitre, pour les captures).
 */
import 'pixi.js/unsafe-eval';
import '../src/ui/theme.css';
import { Container, Graphics, Sprite, Texture, WebGLRenderer, type Renderer } from 'pixi.js';
import { art, assetUrl, loadManifests } from '../src/app/assets';
import { createBaseView, createOutpostView } from '../src/render/bases/index';
import { groundY, type BaseView, type OutpostView } from '../src/render/contracts';
import {
  AGES, createMatch, CRUMBLE_TIME, getUnit, LANE_DEPTH, MAPS, RACE_IDS, RALLY_RADIUS, refreshPlayer, sec, spawnUnit, step, TICK_RATE, TURRET_TYPES, WALL_LEVELS,
  WALL_TIME, wallHpAt,
  type AgeId, type MapId, type MatchConfig, type RaceId, type SimEvent, type SimState, type TurretType,
} from '../src/sim/index';

/** Images en cours de chargement : une capture attend qu'il n'en reste plus. */
let loading = 0;
const watch = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => (...a: A): Promise<R> => {
  loading++;
  return fn(...a).finally(() => loading--);
};
globalThis.fetch = watch(globalThis.fetch.bind(globalThis));
globalThis.createImageBitmap = watch(globalThis.createImageBitmap.bind(globalThis) as (...a: unknown[]) => Promise<ImageBitmap>) as typeof createImageBitmap;
const settled = async (): Promise<void> => {
  for (let calm = 0; calm < 4; calm = loading ? 0 : calm + 1) await new Promise((r) => setTimeout(r, 10));
};

const query = new URLSearchParams(location.search);
const ask = <T extends string>(k: string, d: T): T => (query.get(k) as T) ?? d;
const host = document.getElementById('scene')!;
const desk = document.getElementById('pupitre')!;
const note = document.getElementById('note')!;
if (query.has('nu')) document.body.classList.add('nu');

const renderer = new WebGLRenderer();
await renderer.init({ width: innerWidth, height: innerHeight, background: '#cbb893', antialias: true });
host.appendChild(renderer.canvas);
const manifests = await loadManifests();
// ?missing=base_,ruin_,turret_ : fait disparaître des images, pour voir les doublures dessinées.
for (const prefix of query.get('missing')?.split(',') ?? []) for (const name of Object.keys(manifests.art)) if (name.startsWith(prefix)) delete manifests.art[name];

/** Objets WebGL vivants, par sorte : une base détruite ne doit rien laisser derrière elle. */
const alive = { textures: 0, buffers: 0, arrays: 0 };
{
  const gl = renderer.gl as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const [key, make, drop] of [['textures', 'createTexture', 'deleteTexture'], ['buffers', 'createBuffer', 'deleteBuffer'], ['arrays', 'createVertexArray', 'deleteVertexArray']] as const) {
    const a = gl[make]!.bind(gl);
    const b = gl[drop]!.bind(gl);
    gl[make] = (...x) => (alive[key]++, a(...x));
    gl[drop] = (...x) => ((alive[key] -= x[0] ? 1 : 0), b(...x));
  }
}

/* ───────── Scène ───────── */

const scene = new Container();
const backdrop = new Container();
const world = new Container({ isRenderGroup: true });
const below = new Container();
const troops = new Container({ sortableChildren: true });
const above = new Container();
world.addChild(below, troops, above);
scene.addChild(backdrop, world);

let config = null as unknown as MatchConfig;
let state = null as unknown as SimState;
let bases: BaseView[] = [];
let posts: OutpostView[] = [];
let pending: SimEvent[] = [];
let camera = { x: 900, zoom: Number(ask('zoom', '0.8')) };
let running = !query.has('nu');
let fighting = false;
const dummies = new Map<number, Graphics>();

const start = async (o: { races?: RaceId[]; ages?: AgeId[]; map?: MapId; perTeam?: number; portal?: boolean } = {}): Promise<void> => {
  for (const b of bases) b.destroy();
  for (const p of posts) p.destroy();
  for (const d of dummies.values()) d.destroy();
  dummies.clear();
  const races = o.races ?? [ask<RaceId>('race', 'humans'), ask<RaceId>('foe', 'machines')];
  const ages = o.ages ?? [Number(ask('age', '1')) as AgeId, Number(ask('foeAge', ask('age', '1'))) as AgeId];
  const n = o.perTeam ?? Number(ask('n', '1'));
  const colors = [0, 1, 2, 3, 4, 5];
  config = {
    mode: 'skirmish', seed: 7, pace: 'normal', map: o.map ?? ask<MapId>('map', 'canyon'), mutators: [], startAge: 0, maxAge: 5, missionId: null,
    players: ([0, 1] as const).flatMap((team) => Array.from({ length: n }, (_, slot) => ({
      name: ['Zoé', 'Mémé Baston', 'Pépito', 'T0RGN0L3', 'Croquemitaine', 'Le Comte'][team * 3 + slot]!, title: '', team, slot, race: races[(team * n + slot) % races.length]!,
      color: colors[team * 3 + slot]!, controller: { kind: 'human' as const }, age: ages[(team * n + slot) % ages.length]!, ...(o.portal && team === 1 ? { portal: true } : {}),
    }))),
  };
  state = createMatch(config);
  if (o.portal) for (const p of state.players) if (p.team === 1) p.base.portal = { line: state.width / 2 };
  bases = config.players.map((_, i) => createBaseView(renderer as unknown as Renderer, config, i));
  posts = state.outposts.map((_, i) => createOutpostView(renderer as unknown as Renderer, i));
  for (const p of posts) below.addChild(p.root);
  for (const b of bases) {
    below.addChild(b.back);
    above.addChild(b.front);
    for (const q of b.pieces ?? []) {
      q.node.zIndex = q.y;
      troops.addChild(q.node);
    }
  }
  await decorate(config.map);
  await Promise.all([...bases.map((b) => b.ready), ...posts.map((p) => p.ready)]);
  tick();
};

/** Décor simplifié : assez pour juger de la lisibilité sur chaque carte. */
const decorate = async (map: MapId): Promise<void> => {
  backdrop.removeChildren().forEach((c) => c.destroy());
  for (const layer of ['sky', 'far', 'mid', 'ground'] as const) {
    const e = art(`map_${map}_${layer}`);
    if (!e) continue;
    const image = await createImageBitmap(await (await fetch(assetUrl(e.file))).blob());
    const s = new Sprite(Texture.from(image));
    s.label = layer;
    backdrop.addChild(s);
  }
};

/** Troupes figurées par de simples cartons : la page ne dépend pas des marionnettes. */
const showTroops = (): void => {
  const alive = new Set<number>();
  for (const u of state.units) {
    alive.add(u.id);
    let d = dummies.get(u.id);
    if (!d) {
      const r = getUnit(u.def).radius;
      d = new Graphics().roundRect(-r, -r * 5.2, r * 2, r * 5.2, r * 0.6).fill(u.team ? 0xf2471f : 0x17a3b8).stroke({ width: 5, color: 0xfbfaf4 });
      dummies.set(u.id, d);
      troops.addChild(d);
    }
    d.position.set(u.x, groundY(u.y));
    d.zIndex = u.y;
  }
  for (const [id, d] of dummies) if (!alive.has(id)) {
    d.destroy();
    dummies.delete(id);
  }
};

const layout = (): void => {
  const k = camera.zoom * (innerHeight / 1080);
  const ground = innerHeight * 0.78 - LANE_DEPTH * 1.15 * k;
  world.scale.set(k);
  world.position.set(innerWidth / 2 - camera.x * k, ground);
  for (const s of backdrop.children as Sprite[]) {
    const wide = innerWidth * (s.label === 'sky' ? 1.05 : 1.9);
    s.scale.set(wide / s.texture.width);
    const slide = ((camera.x / state.width) * (wide - innerWidth)) * (s.label === 'sky' ? 1 : 0.9);
    s.position.set(-slide, s.label === 'sky' ? 0 : s.label === 'ground' ? ground - 26 * k : ground + 14 * k - s.height);
  }
};

/* ───────── Temps ───────── */

function tick(events: SimEvent[] = []): void {
  if (!fighting) live();
  const all = [...pending, ...events];
  pending = [];
  for (const b of bases) b.sync(state, all);
  for (const p of posts) p.sync(state, all);
  showTroops();
}
/** Ce que la simulation ferait des murs en travaux et de la mort subite, quand elle ne tourne pas. */
let blocked = false;
let ruin = 0;
function live(): void {
  state.tick++;
  for (const p of state.players) {
    const w = p.base.wall;
    if (!w.work || blocked) continue;
    w.hp = Math.min(w.maxHp, w.hp + (w.maxHp - w.hp) / w.work);
    if (--w.work <= 0) delete w.work;
  }
  if (ruin <= 0 || state.tick % TICK_RATE !== 0) return;
  const share = (2 * ruin++) / CRUMBLE_TIME ** 2;
  for (const p of state.players) {
    const { base } = p;
    base.hp = Math.max(1, base.hp - base.maxHp * share);
    if (base.wall.hp > 0 && (base.wall.hp -= base.wall.maxHp * share) <= 0) {
      base.wall = { level: 0, hp: 0, maxHp: 0 };
      pending.push({ k: 'wallDown', player: p.id, x: base.gate });
    }
    pending.push({
      k: 'hit', x: base.gate, y: 65, z: 90, src: -1, dst: p.id, dstKind: 3, dmg: base.maxHp * share, type: 'blunt', fx: 'stomp', crit: false, lethal: false, dir: 1, eff: 0, by: 'crumble',
    });
  }
}
const animate = (dt: number): void => {
  for (const b of bases) b.animate(dt);
  for (const p of posts) p.animate(dt);
};
const draw = (): void => {
  layout();
  renderer.render(scene);
};
let last = performance.now();
let debt = 0;
renderer.canvas.addEventListener('wheel', (e) => (camera.zoom = Math.max(0.3, Math.min(2, camera.zoom * (e.deltaY > 0 ? 0.9 : 1.1)))));
renderer.canvas.addEventListener('pointermove', (e) => {
  if (e.buttons) camera.x -= e.movementX / world.scale.x;
  const x = (e.clientX - world.x) / world.scale.x;
  const z = -(e.clientY - world.y) / world.scale.x;
  const on = bases.map((b, i) => [i, b.hit(x, z)] as const).find(([, h]) => h);
  note.textContent = on ? `joueur ${on[0]} : ${on[1]!.k}${on[1]!.k === 'turret' ? ` ${on[1]!.socket}` : ''}` : `${Math.round(x)}, ${Math.round(z)}`;
});
const loop = (now: number): void => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (running) {
    debt += dt;
    while (debt >= 0.05) {
      debt -= 0.05;
      tick(fighting ? step(state) : []);
    }
    animate(dt);
    draw();
  }
  requestAnimationFrame(loop);
};

/* ───────── Actions, communes au pupitre et aux captures ───────── */

const act = {
  start,
  settled,
  tick, animate, draw,
  state: () => state,
  bases: () => bases,
  look: (x: number, zoom: number) => {
    camera = { x, zoom };
    draw();
  },
  run: (on: boolean) => (running = on),
  fight: (on: boolean) => (fighting = on),
  /** Avance de n images de dt secondes, avec un tick toutes les 50 ms. */
  advance: (seconds: number, dt = 1 / 60) => {
    for (let t = 0; t < seconds - 1e-6; t += dt) {
      debt += dt;
      while (debt >= 0.05) {
        debt -= 0.05;
        tick(fighting ? step(state) : []);
      }
      animate(dt);
    }
    draw();
  },
  health: (i: number, ratio: number) => {
    const b = state.players[i]!.base;
    b.hp = b.maxHp * ratio;
  },
  strike: (i: number, share: number, wall = false) => {
    const p = state.players[i]!;
    const b = p.base;
    const dir = p.team === 0 ? -1 : 1;
    const dmg = share * (wall ? b.wall.maxHp : b.maxHp);
    if (wall) b.wall.hp = Math.max(0, b.wall.hp - dmg);
    else b.hp = Math.max(1, b.hp - dmg);
    pending.push({
      k: 'hit', x: b.gate, y: 20 + Math.random() * 90, z: 30 + Math.random() * 70, src: -1, dst: i, dstKind: wall ? 2 : 3, dmg, type: 'blunt', fx: 'club', crit: false, lethal: false, dir, eff: 0,
    });
    if (wall && b.wall.hp <= 0) {
      b.wall = { level: 0, hp: 0, maxHp: 0 };
      pending.push({ k: 'wallDown', player: i, x: b.gate });
    }
  },
  evolveStart: (i: number, seconds = 6) => {
    const p = state.players[i]!;
    p.evolving = { t: seconds * 20, total: seconds * 20 };
    pending.push({ k: 'evolveStart', player: i });
  },
  evolving: (i: number, left: number) => {
    const p = state.players[i]!;
    if (p.evolving) p.evolving.t = p.evolving.total * left;
  },
  evolve: (i: number) => {
    const p = state.players[i]!;
    p.evolving = null;
    p.age = Math.min(5, p.age + 1) as AgeId;
    refreshPlayer(state, p);
    pending.push({ k: 'evolve', player: i, age: p.age });
  },
  destroy: (i: number) => {
    const p = state.players[i]!;
    p.alive = false;
    p.base.hp = 0;
    p.base.wall = { level: 0, hp: 0, maxHp: 0 };
    pending.push({ k: 'baseDown', player: i, x: p.base.x, by: -1 });
  },
  revive: (i: number) => {
    const p = state.players[i]!;
    p.alive = true;
    p.base.hp = p.base.maxHp * 0.6;
  },
  turret: (i: number, socket: number, type: TurretType | null, age?: AgeId) => {
    const p = state.players[i]!;
    while (p.base.sockets.length <= socket) p.base.sockets.push(null);
    p.base.sockets[socket] = type ? { type, age: age ?? p.age, cd: 0, tid: -1, aim: 0, spent: 0 } : null;
    pending.push({ k: 'build', player: i, what: type ? 'turret' : 'sell', socket, level: p.age });
  },
  aim: (i: number, aim: number, tid = 1) => {
    for (const t of state.players[i]!.base.sockets) if (t) {
      t.aim = aim;
      t.tid = tid;
    }
  },
  shoot: (i: number, socket: number) => pending.push({ k: 'shot', proj: 1, src: -1, player: i, socket, fx: 'bolt', x: 0, y: 60, z: 0, dir: 1 }),
  wall: (i: number, level: number) => {
    const p = state.players[i]!;
    const hp = wallHpAt(p, level);
    p.base.wall = { level, hp, maxHp: hp };
    pending.push({ k: 'build', player: i, what: 'wall', socket: -1, level });
  },
  /** Mur en travaux, comme après un achat ; block(true) : l'ennemi est au pied, les maçons attendent. */
  works: (i: number, level: number, hp = 0) => {
    const p = state.players[i]!;
    const maxHp = wallHpAt(p, level);
    p.base.wall = { level, hp: Math.max(hp * maxHp, 0.1 * maxHp), maxHp, work: sec(WALL_TIME) };
    pending.push({ k: 'build', player: i, what: 'wall', socket: -1, level });
  },
  block: (on: boolean) => (blocked = on),
  rally: (i: number) => {
    const { base } = state.players[i]!;
    base.rallies = (base.rallies ?? 0) + 1;
    pending.push({ k: 'rally', player: i, x: base.gate, r: RALLY_RADIUS });
  },
  /** Mort subite commencée depuis tant de secondes ; 0 l'arrête. */
  sudden: (seconds: number) => {
    ruin = seconds;
    state.suddenDeath = seconds > 0 ? state.tick : -1;
  },
  trap: (i: number, level: number) => {
    state.players[i]!.base.trap = { level, cd: 0 };
    pending.push({ k: 'build', player: i, what: 'trap', socket: -1, level });
  },
  snap: (i: number, seconds = 3) => {
    state.players[i]!.base.trap.cd = seconds * 20;
    pending.push({ k: 'trap', player: i, x: 0, y: 65 });
  },
  mine: (i: number, level: number) => {
    state.players[i]!.mine = level;
    pending.push({ k: 'build', player: i, what: 'mine', socket: -1, level });
  },
  shield: (i: number, ratio: number) => {
    const b = state.players[i]!.base;
    b.maxShield = b.maxHp * 0.15;
    b.shield = b.maxShield * ratio;
  },
  train: (i: number, progress: number) => {
    const p = state.players[i]!;
    p.queue = progress < 0 ? [] : [{ role: 'melee', def: `${p.race}_${p.age}_melee`, paid: 0, t: Math.round(60 * (1 - progress)), total: 60 }];
  },
  spawn: (i: number, x?: number, y?: number) => {
    const p = state.players[i]!;
    const u = spawnUnit(state, p, `${p.race}_${p.age}_melee`, { ...(x === undefined ? {} : { x, act: 'walk' as const }), ...(y === undefined ? {} : { y }) });
    pending.push({ k: 'spawn', unit: u.id, def: u.def, owner: i, x: u.x, y: u.y });
    return u.id;
  },
  clear: () => (state.units = []),
  capture: (prog: number, owner: -1 | 0 | 1 = -1) => {
    const o = state.outposts[0]!;
    if (owner !== o.owner) pending.push({ k: 'outpost', index: 0, team: owner, x: o.x });
    o.prog = prog;
    o.owner = owner;
  },
  beam: () => {
    const { x } = state.outposts[0]!;
    pending.push({ k: 'beam', src: -1, player: -1, socket: 0, fx: 'arrow', x, y: 65, z: 150, tx: x + 120, ty: 60, tz: 40 });
  },
  alive: () => ({ ...alive }),
  /** Vide la scène sans rien recréer. */
  empty: () => {
    for (const b of bases) b.destroy();
    for (const p of posts) p.destroy();
    bases = [];
    posts = [];
    renderer.render(new Container());
  },
  wave: () => pending.push({ k: 'wave', n: 5, boss: true }),
  muzzle: (i: number, s: number) => bases[i]!.muzzle(s),
};
Object.assign(window, { essai: act });

/* ───────── Pupitre ───────── */

const button = (label: string, fn: () => void): void => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = fn;
  desk.appendChild(b);
};
const select = (label: string, values: readonly string[], value: string, fn: (v: string) => void): void => {
  const l = document.createElement('label');
  const s = document.createElement('select');
  for (const v of values) s.append(new Option(v, v, false, v === value));
  s.onchange = () => fn(s.value);
  l.append(label, s);
  desk.appendChild(l);
};
const slider = (label: string, fn: (v: number) => void): void => {
  const l = document.createElement('label');
  const s = document.createElement('input');
  s.type = 'range';
  s.max = '100';
  s.value = '100';
  s.oninput = () => fn(Number(s.value) / 100);
  l.append(label, s);
  desk.appendChild(l);
};
const choice = { race: ask<RaceId>('race', 'humans'), foe: ask<RaceId>('foe', 'machines'), age: Number(ask('age', '1')) as AgeId, map: ask<MapId>('map', 'canyon') };
const again = (): void => void start({ races: [choice.race, choice.foe], ages: [choice.age, choice.age], map: choice.map });
const both = (fn: (i: number) => void) => (): void => state.players.forEach((_, i) => fn(i));
let kind = 0;
let wallLevel = 0;
let trapLevel = 0;
let mineLevel = 0;
select('Gauche', RACE_IDS, choice.race, (v) => ((choice.race = v as RaceId), again()));
select('Droite', RACE_IDS, choice.foe, (v) => ((choice.foe = v as RaceId), again()));
select('Âge', AGES.map((a) => String(a.id)), String(choice.age), (v) => ((choice.age = Number(v) as AgeId), again()));
select('Carte', Object.keys(MAPS), choice.map, (v) => ((choice.map = v as MapId), again()));
slider('PV', (v) => both((i) => act.health(i, Math.max(0.01, v)))());
slider('Bouclier', (v) => both((i) => act.shield(i, v))());
button('Petit coup', both((i) => act.strike(i, 0.004)));
button('Gros coup', both((i) => act.strike(i, 0.04)));
button('Échafaudage', both((i) => act.evolveStart(i)));
button('Évoluer', both((i) => act.evolve(i)));
button('Détruire', both((i) => act.destroy(i)));
button('Relever', both((i) => act.revive(i)));
button('Sursaut', both((i) => act.rally(i)));
button('Mort subite', () => act.sudden(ruin ? 0 : 90));
button('Produire', both((i) => act.train(i, 0.5)));
button('Sortie', both((i) => act.spawn(i)));
button('Tourelles', () => {
  kind = (kind + 1) % TURRET_TYPES.length;
  both((i) => [0, 1, 2, 3].forEach((s) => act.turret(i, s, TURRET_TYPES[(kind + s) % 4]!)))();
});
button('Tirer', both((i) => [0, 1, 2, 3].forEach((s) => act.shoot(i, s))));
button('Vendre', both((i) => [0, 1, 2, 3].forEach((s) => act.turret(i, s, null))));
button('Mur', () => {
  wallLevel = (wallLevel % WALL_LEVELS) + 1;
  both((i) => act.wall(i, wallLevel))();
});
button('Bâtir le mur', () => {
  wallLevel = (wallLevel % WALL_LEVELS) + 1;
  both((i) => act.works(i, wallLevel, 0.4))();
});
button('Bloquer les maçons', () => act.block(!blocked));
button('Taper le mur', both((i) => act.strike(i, 0.2, true)));
button('Piège', () => {
  trapLevel = (trapLevel % 3) + 1;
  both((i) => act.trap(i, trapLevel))();
});
button('Déclencher', both((i) => act.snap(i)));
button('Mine', () => {
  mineLevel = (mineLevel + 1) % 13;
  both((i) => act.mine(i, mineLevel))();
});
button('Capture gauche', () => act.capture(-1, 0));
button('Capture droite', () => act.capture(1, 1));
button('Avant-poste tire', act.beam);
button('Combat réel', () => (fighting = !fighting));
button('Portail', () => void start({ portal: true }));

await start();
camera.x = Number(ask('x', String(state.players[0]!.base.x + 60)));
requestAnimationFrame(loop);
Object.assign(window, { pret: true });
