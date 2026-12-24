import type { EffectKind, Unit } from './types';
import { RUST, TICK_RATE } from './constants';
import { type Ctx, ageOf, defOf } from './ctx';

const DOT: readonly EffectKind[] = ['poison', 'burn', 'bleed'];
const CONTROL: readonly EffectKind[] = ['stun', 'root', 'fear', 'taunted'];
/** Au-delà de cette durée (ticks), l'effet est annoncé au rendu ; les auras rafraîchies en continu ne le sont pas. */
const ANNOUNCE_MIN = 8;
/** Dégâts sur la durée : ce qu'apporte une application de plus, et le plafond (en multiple de cette application). */
const STACK_GAIN = 0.35;
const STACK_MAX = 3;

/** Durée réellement subie selon les immunités (0 = immunisé). */
function resist(u: Unit, k: EffectKind, ticks: number): number {
  const def = defOf(u);
  const mech = def.tags.includes('mech');
  const undead = def.tags.includes('undead');
  if (mech && (k === 'bleed' || k === 'fear')) return 0;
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
 * Ajoute un effet (durée en SECONDES). Un même effet ne s'empile pas : le plus fort gagne, avec sa propre durée.
 * Les dégâts sur la durée se renforcent un peu à chaque coup, jusqu'à x3. `steady` : simple entretien, sans
 * renfort (une zone qui se réapplique sans cesse).
 */
export function addEffect(
  c: Ctx, u: Unit, k: EffectKind, seconds: number, p: number, src: number, sid = -1, steady = false,
): void {
  if (u.hp <= 0) return;
  // Le poison ne tue pas une machine, il la fait rouiller.
  if (k === 'poison' && defOf(u).tags.includes('mech')) return addEffect(c, u, 'sunder', seconds, RUST * ageOf(c, u).armor, src, sid);
  const t = resist(u, k, Math.round(seconds * TICK_RATE));
  if (t <= 0) return;
  const old = u.fx.find((e) => e.k === k);
  if (!old) {
    u.fx.push({ k, t, p, src, sid });
    if (t >= ANNOUNCE_MIN) c.ev.push({ k: 'effect', unit: u.id, effect: k });
  } else if (DOT.includes(k) && !steady) {
    const sum = Math.max(old.p, p) + Math.min(old.p, p) * STACK_GAIN;
    old.p = Math.max(old.p, Math.min(sum, p * STACK_MAX));
    old.t = Math.max(old.t, t);
    old.src = src;
  } else if (p > old.p || (p === old.p && t > old.t)) {
    old.t = t;
    old.p = p;
    old.src = src;
    old.sid = sid;
  } else return;
  if (k === 'stun') {
    // Une charge brisée net ne continue pas sur sa lancée.
    if (u.act === 'dash') {
      u.vx *= 0.3;
      u.vy *= 0.3;
    }
    u.act = 'stun';
    u.actT = 0;
    u.actDur = t;
    u.skill = -1;
  }
}

export function effectP(u: Unit, k: EffectKind): number {
  for (const e of u.fx) if (e.k === k) return e.p;
  return 0;
}

export function hasEffect(u: Unit, k: EffectKind): boolean {
  for (const e of u.fx) if (e.k === k) return true;
  return false;
}
