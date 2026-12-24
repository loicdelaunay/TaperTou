import type { Projectile, TargetKind, Unit, WeaponDef } from './types';
import { TICK_RATE, WALL_OFFSET } from './constants';
import { type Ctx, defOf, eachNear, touchable } from './ctx';
import { type Blow, splashUnits, strikeStruct, strikeUnit } from './fight';
import { dirOf } from './layout';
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
  const spread = lob ? 10 : 0;
  const tx = aim.x + aim.vx * dur * (lob ? 0.75 : 0) + (spread ? randRange(s, -spread, spread) : 0);
  const ty = aim.y + (spread ? randRange(s, -spread, spread) * 0.5 : 0);
  const p: Projectile = {
    id: s.nextId++, owner: b.owner, team: b.team, src: m.src, kind: lob ? 'lob' : 'straight', fx: w.fx,
    x: m.x, y: m.y, z: m.z,
    vx: (tx - m.x) / dur,
    vy: (ty - m.y) / dur,
    // Cloche : z(t) = z0 + vz t - 0.45 t², au sol à t = dur
    vz: lob ? 0.45 * dur - m.z / dur : (40 - m.z) / dur,
    tk: m.tk, tid: m.tid, t: 0, dur,
    dmg: b.dmg, type: b.type, pen: b.pen + (o.penAdd ?? 0), crit: o.crit ?? b.crit, critMult: b.critMult,
    splash: o.splash ?? w.splash ?? 0, knock: b.knock, structMul: b.structMul, pierce: w.pierce ?? 0, hits: [],
    ek: o.effect?.k ?? null, et: o.effect?.dur ?? 0, ep: o.effect?.p ?? 0, hunter: b.hunter,
  };
  s.projectiles.push(p);
  c.ev.push({ k: 'shot', proj: p.id, src: m.src, player: m.player, socket: m.socket, fx: w.fx, x: m.x, y: m.y, z: m.z, dir: p.vx >= 0 ? 1 : -1 });
}

function blowFrom(c: Ctx, p: Projectile): Blow {
  return {
    owner: p.owner, team: p.team, src: p.src >= 0 ? c.byId.get(p.src) ?? null : null, dmg: p.dmg, type: p.type, pen: p.pen,
    crit: p.crit, critMult: p.critMult, how: 'projectile', fx: p.fx, dir: p.vx >= 0 ? 1 : -1, knock: p.knock, structMul: p.structMul,
    hunter: p.hunter, effect: p.ek ? { k: p.ek, dur: p.et, p: p.ep } : null,
  };
}

/** Structure ennemie touchée si un point d'impact tombe dessus. */
function structAt(c: Ctx, p: Projectile, x: number, r: number): void {
  for (const q of c.s.players) {
    if (q.team === p.team || !q.alive) continue;
    const dir = dirOf(q.team);
    const depth = (q.base.gate - x) * dir; // > 0 : derrière la porte
    const b = blowFrom(c, p);
    if (q.base.wall.hp > 0 && Math.abs(x - (q.base.gate + dir * WALL_OFFSET)) < r + 14) {
      strikeStruct(c, q, 2, b);
      return;
    }
    if (depth > -r && depth < 520) {
      strikeStruct(c, q, 3, b);
      return;
    }
  }
}

export function tickProjectiles(c: Ctx): void {
  const s = c.s;
  const keep: Projectile[] = [];
  for (const p of s.projectiles) {
    p.t++;
    if (p.kind === 'lob') {
      p.x += p.vx;
      p.y += p.vy;
      p.z += p.vz;
      p.vz -= 0.9;
      if (p.t < p.dur) {
        keep.push(p);
        continue;
      }
      const r = Math.max(30, p.splash);
      c.ev.push({ k: 'blast', x: p.x, y: p.y, r, fx: p.fx, type: p.type, team: p.team });
      splashUnits(c, p.x, p.y, r, { ...blowFrom(c, p), how: 'area' });
      structAt(c, p, p.x, r);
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
    if (p.pierce > 0) {
      const reach = Math.abs(p.vx) * 0.6 + 8;
      let done = false;
      eachNear(c, p.x, p.y, reach, (u) => {
        if (done || u.team === p.team || !touchable(u) || p.hits.includes(u.id) || Math.abs(u.y - p.y) > 34) return;
        p.hits.push(u.id);
        strikeUnit(c, u, blowFrom(c, p));
        if (p.hits.length > p.pierce) done = true;
      });
      if (done) continue;
      if (p.t >= p.dur + 8) {
        structAt(c, p, p.x, 20);
        continue;
      }
      keep.push(p);
      continue;
    }
    if (p.t < p.dur) {
      keep.push(p);
      continue;
    }
    // Arrivée
    if (p.tk === 2 || p.tk === 3) {
      const q = s.players[p.tid]!;
      if (p.splash > 0) {
        c.ev.push({ k: 'blast', x: p.x, y: p.y, r: p.splash, fx: p.fx, type: p.type, team: p.team });
        splashUnits(c, p.x, p.y, p.splash, { ...blowFrom(c, p), dmg: p.dmg * 0.6, how: 'area' });
      }
      strikeStruct(c, q, p.tk === 2 && q.base.wall.hp <= 0 ? 3 : p.tk, blowFrom(c, p));
    } else if (t && t.hp > 0) {
      strikeUnit(c, t, blowFrom(c, p));
      if (p.splash > 0) {
        c.ev.push({ k: 'blast', x: p.x, y: p.y, r: p.splash, fx: p.fx, type: p.type, team: p.team });
        splashUnits(c, p.x, p.y, p.splash, { ...blowFrom(c, p), dmg: p.dmg * 0.6, how: 'area' }, t.id);
      }
    } else if (p.splash > 0) {
      c.ev.push({ k: 'blast', x: p.x, y: p.y, r: p.splash, fx: p.fx, type: p.type, team: p.team });
      splashUnits(c, p.x, p.y, p.splash, { ...blowFrom(c, p), dmg: p.dmg * 0.6, how: 'area' });
    }
  }
  // Des tirs ont pu être créés pendant la boucle (contre-attaques) : on les garde.
  const born = s.projectiles.filter((p) => p.t === 0);
  s.projectiles = keep.concat(born);
}
