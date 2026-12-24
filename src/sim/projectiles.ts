import type { Projectile, TargetKind, Unit, WeaponDef } from './types';
import { SPLASH_SHARE, TICK_RATE, WALL_OFFSET } from './constants';
import { type Ctx, byTurn, defOf, eachNear, frontBase, touchable } from './ctx';
import { type Blow, RICOCHET, splashUnits, strikeStruct, strikeUnit } from './fight';
import { barrierX, dirOf } from './layout';
import { randRange } from './rng';
import { blowOf } from './units';

export interface ShotOptions {
  /** Cible imposée (compétences) ; sinon celle de l'unité. */
  tk?: TargetKind;
  tid?: number;
  /** Point visé, pour les tirs au sol. */
  x?: number;
  y?: number;
  crit?: number;
  penAdd?: number;
  splash?: number;
  effect?: { k: Projectile['ek']; dur: number; p: number };
  /** Force un tir en cloche. */
  lob?: boolean;
}

/** Ticks pendant lesquels un tir perforant continue après avoir atteint son point de visée. */
const OVERFLY = 8;

/** Position visée : unité, mur, base ou point libre. */
function aimPoint(c: Ctx, tk: TargetKind, tid: number, fallback: { x: number; y: number }): { x: number; y: number; vx: number } {
  if (tk === 1) {
    const t = c.byId.get(tid);
    if (t) return { x: t.x, y: t.y, vx: t.act === 'walk' ? t.face * t.stats.speed : 0 };
  } else if (tk === 2 || tk === 3) {
    const p = c.s.players[tid]!;
    return { x: p.base.gate + (tk === 2 ? dirOf(p.team) * WALL_OFFSET : -dirOf(p.team) * 30), y: fallback.y, vx: 0 };
  }
  return { x: fallback.x, y: fallback.y, vx: 0 };
}

export function fireProjectile(c: Ctx, u: Unit, w: WeaponDef, dmgMul: number, o: ShotOptions = {}): void {
  const def = defOf(u);
  const b = blowOf(c, u, w, 'projectile', dmgMul);
  launch(c, {
    x: u.x + u.face * def.radius * 1.1, y: u.y, z: 48 * def.look.scale + u.z, src: u.id, player: u.owner, socket: -1,
    tk: o.tk ?? u.tk, tid: o.tid ?? u.tid, tx: o.x ?? u.x + u.face * 200, ty: o.y ?? u.y,
  }, w, b, o);
}

export interface Muzzle {
  x: number; y: number; z: number; src: number; player: number; socket: number;
  tk: TargetKind; tid: number; tx: number; ty: number;
}

export function launch(c: Ctx, m: Muzzle, w: WeaponDef, b: Blow, o: ShotOptions = {}): void {
  const s = c.s;
  const aim = aimPoint(c, m.tk, m.tid, { x: m.tx, y: m.ty });
  const lob = o.lob ?? w.kind === 'lob';
  const speed = w.projSpeed ?? 600;
  const dist = Math.max(20, Math.abs(aim.x - m.x));
  const dur = lob
    ? Math.max(11, Math.min(34, Math.round((dist / speed) * TICK_RATE)))
    : Math.max(2, Math.ceil((dist / speed) * TICK_RATE));
  // Une cloche anticipe la marche de sa cible et disperse un peu.
  const tx = aim.x + (lob ? aim.vx * dur * 0.75 + randRange(s, -10, 10) * dirOf(b.team) : 0);
  const ty = aim.y + (lob ? randRange(s, -5, 5) : 0);
  const p: Projectile = {
    id: s.nextId++, owner: b.owner, team: b.team, src: m.src, kind: lob ? 'lob' : 'straight', fx: w.fx,
    x: m.x, y: m.y, z: m.z,
    vx: (tx - m.x) / dur,
    vy: (ty - m.y) / dur,
    // Cloche : z(t) = z0 + vz t - 0.45 t (t - 1), au sol à t = dur
    vz: lob ? 0.45 * (dur - 1) - m.z / dur : (40 - m.z) / dur,
    tk: m.tk, tid: m.tid, t: 0, dur,
    dmg: b.dmg, type: b.type, pen: b.pen + (o.penAdd ?? 0), crit: o.crit ?? b.crit, critMult: b.critMult,
    splash: o.splash ?? w.splash ?? 0, knock: b.knock, structMul: b.structMul, pierce: w.pierce ?? 0, hits: [],
    ek: o.effect?.k ?? null, et: o.effect?.dur ?? 0, ep: o.effect?.p ?? 0, hunter: b.hunter,
  };
  s.projectiles.push(p);
  c.ev.push({ k: 'shot', proj: p.id, src: m.src, player: m.player, socket: m.socket, fx: w.fx, x: m.x, y: m.y, z: m.z, dir: p.vx >= 0 ? 1 : -1 });
}

function blowFrom(c: Ctx, p: Projectile): Blow {
  const src = c.byId.get(p.src);
  return {
    owner: p.owner, team: p.team, src: src && src.hp > 0 ? src : null, dmg: p.dmg, type: p.type, pen: p.pen,
    crit: p.crit, critMult: p.critMult, how: 'projectile', fx: p.fx, dir: p.vx >= 0 ? 1 : -1, knock: p.knock, structMul: p.structMul,
    hunter: p.hunter, effect: p.ek ? { k: p.ek, dur: p.et, p: p.ep } : null, ...(p.src < 0 ? { by: 'turret' as const } : {}),
  };
}

function explode(c: Ctx, p: Projectile, r: number, share: number, except = -1): void {
  c.ev.push({ k: 'blast', x: p.x, y: p.y, r, fx: p.fx, type: p.type, team: p.team });
  splashUnits(c, p.x, p.y, r, { ...blowFrom(c, p), dmg: p.dmg * share }, except);
}

/** Structure ennemie touchée quand une cloche retombe dessus. */
function lobOnStruct(c: Ctx, p: Projectile, r: number): void {
  for (const q of c.s.players) {
    if (q.team === p.team || !q.alive) continue;
    const dir = dirOf(q.team);
    const depth = (q.base.gate - p.x) * dir; // > 0 : derrière la porte
    const wall = q.base.wall.hp > 0 && Math.abs(p.x - barrierX(q)) < r + 14;
    if (!wall && (depth <= -r || depth >= 520)) continue;
    strikeStruct(c, q, wall ? 2 : 3, blowFrom(c, p));
    return;
  }
}

export function tickProjectiles(c: Ctx): void {
  const s = c.s;
  const list = byTurn(c, s.projectiles);
  s.projectiles = [];
  for (const p of list) {
    p.t++;
    const from = p.x;
    if (p.kind === 'lob') {
      p.x += p.vx;
      p.y += p.vy;
      p.z += p.vz;
      p.vz -= 0.9;
      if (p.t < p.dur) s.projectiles.push(p);
      else {
        const r = Math.max(30, p.splash);
        explode(c, p, r, 1);
        lobOnStruct(c, p, r);
      }
      continue;
    }
    // Tir tendu : guidé vers sa cible, sauf les tirs perforants qui filent tout droit.
    const t = p.tk === 1 ? c.byId.get(p.tid) : undefined;
    if (t && t.hp > 0 && p.pierce === 0) {
      const left = Math.max(1, p.dur - p.t + 1);
      p.vx = (t.x - p.x) / left;
      p.vy = (t.y - p.y) / left;
      p.vz = (40 + t.z - p.z) / left;
    }
    p.x += p.vx;
    p.y += p.vy;
    p.z += p.vz;
    if (p.pierce > 0 ? !drill(c, p, from) : p.t < p.dur) s.projectiles.push(p);
    else if (p.pierce === 0) arrive(c, p, t && t.hp > 0 ? t : null);
  }
}

/** Tir perforant : blesse tout ce qu'il traverse depuis `from`, jusqu'au mur ou à la porte. Renvoie true quand il s'arrête. */
function drill(c: Ctx, p: Projectile, from: number): boolean {
  const way = p.vx >= 0 ? 1 : -1;
  const foe = frontBase(c.s, p.team === 0 ? 1 : 0);
  const stop = foe !== null && way === dirOf(p.team) && (p.x - barrierX(foe)) * way >= 0;
  if (stop) p.x = barrierX(foe);
  const prey: Unit[] = [];
  eachNear(c, (from + p.x) / 2, p.y, Math.abs(p.x - from) / 2 + 6, (u) => {
    if (u.team === p.team || !touchable(u) || p.hits.includes(u.id) || Math.abs(u.y - p.y) > Math.max(34, defOf(u).radius)) return;
    prey.push(u);
  });
  prey.sort((a, b) => (a.x - b.x) * way || a.id - b.id);
  for (const u of prey) {
    p.hits.push(u.id);
    if (strikeUnit(c, u, blowFrom(c, p)) === RICOCHET || p.hits.length > p.pierce) return true;
  }
  if (stop) strikeStruct(c, foe, foe.base.wall.hp > 0 ? 2 : 3, blowFrom(c, p));
  return stop || p.t >= p.dur + OVERFLY;
}

/** Un tir tendu arrive à destination. Si sa cible est tombée entre-temps, il touche qui se trouve là. */
function arrive(c: Ctx, p: Projectile, target: Unit | null): void {
  if (p.tk === 2 || p.tk === 3) {
    const q = c.s.players[p.tid]!;
    if (p.splash > 0) explode(c, p, p.splash, SPLASH_SHARE);
    strikeStruct(c, q, p.tk === 2 && q.base.wall.hp > 0 ? 2 : 3, blowFrom(c, p));
    return;
  }
  const t = target ?? bystander(c, p);
  if (t && strikeUnit(c, t, blowFrom(c, p)) === RICOCHET) return;
  if (p.splash > 0) explode(c, p, p.splash, SPLASH_SHARE, t ? t.id : -1);
}

function bystander(c: Ctx, p: Projectile): Unit | null {
  let best: Unit | null = null;
  let near = 1e9;
  eachNear(c, p.x, p.y, 8, (u, d) => {
    if (u.team === p.team || !touchable(u) || d >= near) return;
    near = d;
    best = u;
  });
  return best;
}
