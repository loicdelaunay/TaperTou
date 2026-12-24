import type { Effect, EffectKind, Unit } from './types';
import { TICK_RATE } from './constants';
import { type Ctx, defOf } from './ctx';

const DOT: readonly EffectKind[] = ['poison', 'burn', 'bleed'];
const CONTROL: readonly EffectKind[] = ['stun', 'root', 'fear', 'taunted'];
/** Au-delà de cette durée (ticks), l'effet est annoncé au rendu ; les auras rafraîchies en continu ne le sont pas. */
const ANNOUNCE_MIN = 8;

/** Durée réellement subie selon les immunités (0 = immunisé). */
function resist(u: Unit, k: EffectKind, ticks: number): number {
  const def = defOf(u);
  const mech = def.tags.includes('mech');
  const undead = def.tags.includes('undead');
  if (mech && (k === 'poison' || k === 'bleed' || k === 'fear')) return 0;
  if (undead && (k === 'bleed' || k === 'fear')) return 0;
  if (undead && k === 'poison') return Math.round(ticks * 0.5);
  if (mech && k === 'burn') return Math.round(ticks * 0.5);
  if (CONTROL.includes(k)) {
    if (def.role === 'giant') return Math.round(ticks * 0.3);
    if (def.role === 'champion') return Math.round(ticks * 0.45);
  }
  return ticks;
}

/**
 * Ajoute un effet (durée en SECONDES). Un même effet ne s'empile pas : le plus fort gagne,
 * et les dégâts sur la durée se renforcent un peu, jusqu'à x3.
 */
export function addEffect(c: Ctx, u: Unit, k: EffectKind, seconds: number, p: number, src: number, sid = -1): void {
  if (u.hp <= 0) return;
  const t = resist(u, k, Math.round(seconds * TICK_RATE));
  if (t <= 0) return;
  const old = u.fx.find((e) => e.k === k);
  if (old) {
    if (DOT.includes(k)) {
      const cap = Math.max(old.p, p) * 3;
      old.p = p > old.p ? Math.min(cap, p + old.p * 0.35) : Math.min(cap, old.p + p * 0.35);
      old.t = Math.max(old.t, t);
      old.src = src;
      return;
    }
    if (p > old.p || (p === old.p && t > old.t)) {
      old.p = p;
      old.t = Math.max(t, p > old.p ? 0 : old.t);
      old.src = src;
      old.sid = sid;
    }
    return;
  }
  const e: Effect = { k, t, p, src, sid };
  u.fx.push(e);
  if (k === 'stun') {
    u.act = 'stun';
    u.actT = 0;
    u.actDur = t;
    u.skill = -1;
  }
  if (t >= ANNOUNCE_MIN) c.ev.push({ k: 'effect', unit: u.id, effect: k });
}

export function effectP(u: Unit, k: EffectKind): number {
  for (const e of u.fx) if (e.k === k) return e.p;
  return 0;
}
export const hasEffect = (u: Unit, k: EffectKind): boolean => u.fx.some((e) => e.k === k);

export function removeEffect(u: Unit, k: EffectKind): void {
  const i = u.fx.findIndex((e) => e.k === k);
  if (i >= 0) u.fx.splice(i, 1);
}
