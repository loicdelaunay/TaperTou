import type { PlayerState, TurretType, Unit } from './types';
import { SOCKET_OFFSETS, TICK_RATE, TRAP_OFFSET, TRAP_RADIUS, sec } from './constants';
import { type Ctx, byTurn, defOf, eachNear, touchable } from './ctx';
import { addEffect } from './effects';
import { strikeUnit } from './fight';
import { dirOf } from './layout';
import { launch } from './projectiles';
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
    tickTurrets(c, p);
    tickTrap(c, p);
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
  tr.cd = Math.round((16 - 2 * tr.level) * TICK_RATE * p.mods.trapCd);
  c.ev.push({ k: 'trap', player: p.id, x, y: 65 });
  const a = AGES[p.age]!;
  for (const u of prey) {
    strikeUnit(c, u, {
      owner: p.id, team: p.team, src: null, dmg: (26 + 16 * tr.level) * a.dmgMul * p.mods.trapDmg, type: p.age >= 3 ? 'explosive' : 'pierce', pen: a.armor,
      crit: 0, critMult: 1, how: 'area', fx: p.age >= 3 ? 'grenade' : 'spear', dir: dirOf(p.team), knock: 120, structMul: 1, hunter: 1,
    });
    if (touchable(u)) addEffect(c, u, 'stun', 0.5 + 0.15 * tr.level, 1, p.id);
  }
}
