import type { PlayerState, SimEvent, SimState, SkillSpec, Team, Unit, UnitDef } from './types';
import { getUnit } from './data/index';
import { RACES } from './data/races';

/**
 * Contexte d'un tick : l'état, les événements produits, et des index reconstruits à chaque tick
 * (jamais sérialisés, donc jamais source de désynchronisation).
 */
export interface Ctx {
  s: SimState;
  ev: SimEvent[];
  byId: Map<number, Unit>;
  /** Unités triées par x croissant, puis id. Reconstruit après les déplacements. */
  sorted: Unit[];
}

export function makeCtx(s: SimState): Ctx {
  const c: Ctx = { s, ev: [], byId: new Map(), sorted: [] };
  reindex(c);
  return c;
}

export function reindex(c: Ctx): void {
  c.byId.clear();
  for (const u of c.s.units) c.byId.set(u.id, u);
  c.sorted = c.s.units.slice().sort((a, b) => a.x - b.x || a.id - b.id);
}

export const defOf = (u: Unit): UnitDef => getUnit(u.def);
export const ownerOf = (c: Ctx, u: Unit): PlayerState => c.s.players[u.owner]!;

/** Peut-on viser / blesser cette unité maintenant ? */
export const touchable = (u: Unit): boolean =>
  u.hp > 0 && u.act !== 'spawn' && u.act !== 'rise' && !u.fx.some((e) => e.k === 'invuln');

/** Première position dans c.sorted dont x >= valeur (dichotomie). */
export function lowerBound(c: Ctx, x: number): number {
  let lo = 0;
  let hi = c.sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (c.sorted[mid]!.x < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Applique fn aux unités vivantes dont le centre est à moins de r (+ leur rayon) de (x, y), dans l'ordre des x. */
export function eachNear(c: Ctx, x: number, y: number, r: number, fn: (u: Unit, dist: number) => void): void {
  const pad = r + 90;
  // On copie la tranche : fn peut tuer ou faire apparaître des unités.
  const from = lowerBound(c, x - pad);
  const slice: Unit[] = [];
  for (let i = from; i < c.sorted.length; i++) {
    const u = c.sorted[i]!;
    if (u.x > x + pad) break;
    slice.push(u);
  }
  for (const u of slice) {
    if (u.hp <= 0) continue;
    const dx = u.x - x;
    const dy = u.y - y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d <= r + defOf(u).radius) fn(u, d);
  }
}

export function countNear(c: Ctx, x: number, y: number, r: number, team: Team): number {
  let n = 0;
  eachNear(c, x, y, r, (u) => {
    if (u.team === team && touchable(u)) n++;
  });
  return n;
}

/** Distance de bord à bord entre deux unités (la profondeur compte un peu moins que la largeur). */
export function gap(a: Unit, b: Unit): number {
  const dx = b.x - a.x;
  const dy = (b.y - a.y) * 0.8;
  return Math.sqrt(dx * dx + dy * dy) - defOf(a).radius - defOf(b).radius;
}

/** Base ennemie à abattre en premier : la vivante la plus en avant. */
export function frontBase(s: SimState, team: Team): PlayerState | null {
  let best: PlayerState | null = null;
  for (const p of s.players) {
    if (p.team !== team || !p.alive) continue;
    if (!best || p.slot < best.slot) best = p;
  }
  return best;
}

const passiveCache = new Map<string, SkillSpec[]>();
/** Compétences effectives : fiche + technique au niveau 3 + traits de race. Mis en cache (données pures). */
export function skillsOf(u: Unit): SkillSpec[] {
  const key = u.level >= 3 ? `${u.def}+` : u.def;
  let list = passiveCache.get(key);
  if (!list) {
    const def = getUnit(u.def);
    list = [...def.skills];
    if (def.technique && u.level >= 3) list.push(def.technique);
    list.push(...RACES[def.race].traits);
    passiveCache.set(key, list);
  }
  return list;
}

export function skillOf<K extends SkillSpec['id']>(u: Unit, id: K): Extract<SkillSpec, { id: K }> | undefined {
  for (const k of skillsOf(u)) if (k.id === id) return k as Extract<SkillSpec, { id: K }>;
  return undefined;
}
