import type { PlayerState, TurretType, Unit } from './types';
import { CRUMBLE_TIME, SOCKET_OFFSETS, TICK_RATE, TRAP_OFFSET, TRAP_RADIUS, sec } from './constants';
import { type Ctx, byTurn, defOf, eachNear, touchable } from './ctx';
import { addEffect } from './effects';
import { baseDown, strikeUnit } from './fight';
import { barrierX, dirOf } from './layout';
import { launch } from './projectiles';
import { foesAtWall } from './queries';
import { AGES } from './data/ages';
import { TURRETS } from './data/turrets';

export const socketPos = (p: PlayerState, i: number): { x: number; z: number } => {
  const o = SOCKET_OFFSETS[i]!;
  return { x: p.base.x + dirOf(p.team) * o[0], z: o[1] };
};

export function tickStructures(c: Ctx): void {
  const s = c.s;
  for (const p of byTurn(c, s.players)) {
    if (!p.alive) continue;
    const b = p.base;
    b.calm++;
    if (p.mods.baseRegen > 0 && b.calm > sec(6) && s.suddenDeath < 0) b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * p.mods.baseRegen) / TICK_RATE);
    if (b.maxShield > 0 && b.calm > sec(8) && s.suddenDeath < 0) b.shield = Math.min(b.maxShield, b.shield + b.maxShield / (12 * TICK_RATE));
    const w = b.wall;
    if (w.work && w.hp > 0 && !foesAtWall(s, p)) {
      w.hp = Math.min(w.maxHp, w.hp + (w.maxHp - w.hp) / w.work);
      if (--w.work <= 0) delete w.work;
    }
    tickTurrets(c, p);
    tickTrap(c, p);
  }
  if (s.suddenDeath >= 0 && s.winner === null && (s.tick - s.suddenDeath) % TICK_RATE === 0) crumble(c);
}

/**
 * Mort subite : une fois par seconde, chaque base perd un morceau, de plus en plus gros. La plus abîmée part la première :
 * il y a toujours un vainqueur, et il vaut mieux attaquer que d'attendre.
 */
function crumble(c: Ctx): void {
  const s = c.s;
  const seconds = (s.tick - s.suddenDeath) / TICK_RATE;
  const share = (2 * seconds) / (CRUMBLE_TIME * CRUMBLE_TIME);
  const health = (p: PlayerState): number => p.base.hp / p.base.maxHp;
  const list = byTurn(c, s.players).filter((p) => p.alive);
  list.sort((a, b) => health(a) - health(b) || a.stats.dmgStructs + a.stats.dmgUnits - b.stats.dmgStructs - b.stats.dmgUnits || a.id - b.id);
  for (const p of list) {
    if (!s.players.some((q) => q.alive && q.team !== p.team)) return;
    const { base } = p;
    const dmg = Math.min(base.hp, base.maxHp * share);
    base.hp -= dmg;
    if (base.wall.hp > 0) {
      const x = barrierX(p);
      base.wall.hp -= base.wall.maxHp * share;
      if (base.wall.hp <= 0) {
        base.wall = { level: 0, hp: 0, maxHp: 0 };
        c.ev.push({ k: 'wallDown', player: p.id, x });
      }
    }
    c.ev.push({
      k: 'hit', x: base.gate, y: 65, z: 90, src: -1, dst: p.id, dstKind: 3, dmg, type: 'blunt', fx: 'stomp', crit: false, lethal: base.hp <= 0,
      dir: dirOf(p.team === 0 ? 1 : 0), eff: 0, by: 'crumble',
    });
    if (base.hp <= 0) baseDown(c, p, -1);
  }
}

function tickTurrets(c: Ctx, p: PlayerState): void {
  p.base.sockets.forEach((t, i) => {
    if (!t) return;
    if (t.cd > 0) t.cd--;
    const d = TURRETS[t.type][t.age]!;
    const pos = socketPos(p, i);
    const range = d.weapon.range * p.mods.turretRange;
    const min = d.weapon.minRange ?? 0;
    const ok = (v: Unit): boolean => {
      const dist = Math.abs(v.x - pos.x);
      return v.team !== p.team && touchable(v) && dist <= range && dist >= min;
    };
    // Cible gardée tant qu'elle reste valable, sinon la plus proche de la porte.
    const kept = t.tid >= 0 ? c.byId.get(t.tid) : undefined;
    const u = kept && ok(kept) && (c.s.tick + i * 3) % 12 !== 0 ? kept : bestPrey(c, p, d.type, pos.x, range, ok);
    t.tid = u ? u.id : -1;
    if (!u) return;
    const dx = u.x - pos.x;
    t.aim = Math.max(-1, Math.min(1, (pos.z - 40) / Math.max(60, Math.abs(dx))));
    if (t.cd > 0) return;
    t.cd = Math.max(2, Math.round((d.weapon.cooldown * TICK_RATE) / p.mods.turretHaste));
    launch(
      c,
      { x: pos.x, y: 60, z: pos.z, src: -1, player: p.id, socket: i, tk: 1, tid: u.id, tx: u.x, ty: u.y },
      d.weapon,
      {
        owner: p.id, team: p.team, src: null, dmg: d.weapon.dmg * p.mods.turretDmg, type: d.weapon.type, pen: d.weapon.pen * p.mods.turretPen,
        crit: 0.05, critMult: 1.8, how: 'projectile', fx: d.weapon.fx, dir: dx >= 0 ? 1 : -1, knock: d.weapon.knock ?? 0, structMul: 1,
        hunter: d.type === 'breaker' ? 1.35 : 1,
      },
      d.effect ? { effect: d.effect } : {},
    );
  });
}

/** Chaque famille de tourelle a ses proies favorites. */
function bestPrey(c: Ctx, p: PlayerState, type: TurretType, x: number, range: number, ok: (v: Unit) => boolean): Unit | null {
  let found: Unit | null = null;
  let best = 1e9;
  eachNear(c, x, 65, range, (v) => {
    if (!ok(v)) return;
    let score = Math.abs(v.x - p.base.gate);
    const large = defOf(v).tags.includes('large');
    if (type === 'breaker') score += large ? -260 : 0;
    else if (type === 'gunner') score += large ? 120 : 0;
    else if (type === 'control') score += v.fx.some((e) => e.k === 'slow' || e.k === 'root' || e.k === 'stun') ? 160 : 0;
    if (score < best || (score === best && v.id < found!.id)) {
      best = score;
      found = v;
    }
  });
  return found;
}

function tickTrap(c: Ctx, p: PlayerState): void {
  const tr = p.base.trap;
  if (tr.level <= 0) return;
  if (tr.cd > 0) {
    tr.cd--;
    return;
  }
  const x = p.base.gate + dirOf(p.team) * TRAP_OFFSET;
  const prey: Unit[] = [];
  eachNear(c, x, 65, TRAP_RADIUS, (u) => {
    if (u.team !== p.team && touchable(u)) prey.push(u);
  });
  if (prey.length < 2 && !prey.some((u) => defOf(u).tags.includes('large'))) return;
  tr.cd = Math.round((15 - 3 * tr.level) * TICK_RATE * p.mods.trapCd);
  c.ev.push({ k: 'trap', player: p.id, x, y: 65 });
  const a = AGES[p.age]!;
  for (const u of prey) {
    strikeUnit(c, u, {
      owner: p.id, team: p.team, src: null, dmg: (30 + 25 * tr.level) * a.dmgMul * p.mods.trapDmg, type: p.age >= 3 ? 'explosive' : 'pierce', pen: a.armor,
      crit: 0, critMult: 1, how: 'area', fx: p.age >= 3 ? 'grenade' : 'spear', dir: dirOf(p.team), knock: 120, structMul: 1, hunter: 1, by: 'trap',
    });
    if (touchable(u)) addEffect(c, u, 'stun', 0.5 + 0.15 * tr.level, 1, p.id);
  }
}
