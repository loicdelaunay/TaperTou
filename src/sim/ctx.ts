import type { AgeDef, PlayerState, SimEvent, SimState, SkillSpec, Team, Unit, UnitDef } from './types';
import { HEAL_BODY } from './constants';
import { AGES } from './data/ages';
import { UNITS, getUnit } from './data/index';
import { RACES } from './data/races';
import { dirOf } from './layout';

/**
 * Contexte d'un tick : l'état, les événements produits, et des index reconstruits à chaque tick
 * (jamais sérialisés, donc jamais source de désynchronisation).
 */
export interface Ctx {
  s: SimState;
  ev: SimEvent[];
  byId: Map<number, Unit>;
  /** Unités triées par x croissant. Reconstruit après les déplacements. */
  sorted: Unit[];
  /** Abscisses de `sorted` au moment du tri : la recherche reste juste pendant que les unités bougent. */
  xs: number[];
  /** Fiches de `sorted`, dans le même ordre : les boucles serrées évitent ainsi de les rechercher par nom. */
  defs: UnitDef[];
  /**
   * Équipe tirée au sort pour passer la première pendant ce tick. Elle fixe l'ordre d'action et le sens de
   * lecture du couloir ; sans ce tirage, toutes les égalités tomberaient toujours du même côté.
   */
  first: Team;
}

/** Le plus grand rayon existant, et ce qu'une unité peut parcourir entre deux index (charge, projection). */
const MAX_RADIUS = Math.max(...Object.values(UNITS).map((d) => d.radius));
const STRAY = 45;

export function makeCtx(s: SimState, first: Team = 0): Ctx {
  const c: Ctx = { s, ev: [], byId: new Map(), sorted: [], xs: [], defs: [], first };
  reindex(c);
  return c;
}

/** Refait tout l'index : présents, positions, fiches. */
export function reindex(c: Ctx): void {
  const before = c.byId;
  c.byId = new Map();
  for (const u of c.s.units) c.byId.set(u.id, u);
  const list = c.sorted.filter((u) => c.byId.has(u.id));
  for (const u of c.s.units) if (!before.has(u.id)) list.push(u);
  c.sorted = list;
  sortLane(c);
}

/** Remet les présents dans l'ordre après un déplacement. On part de l'ordre précédent, presque juste : le tri est presque gratuit. */
export function sortLane(c: Ctx): void {
  const tie = dirOf(c.first);
  c.sorted = c.sorted.toSorted((a, b) => a.x - b.x || (a.id - b.id) * tie);
  c.xs = c.sorted.map((u) => u.x);
  c.defs = c.sorted.map(defOf);
}

/** Range une liste dans l'ordre de passage du tick : l'équipe tirée au sort d'abord, l'ordre d'origine ensuite. */
export function byTurn<T extends { team: Team }>(c: Ctx, list: readonly T[]): T[] {
  const out: T[] = [];
  for (const x of list) if (x.team === c.first) out.push(x);
  for (const x of list) if (x.team !== c.first) out.push(x);
  return out;
}

/** Niveau auquel la technique d'une unité se débloque. */
export const TECHNIQUE_LEVEL = 3;

interface Sheet {
  def: UnitDef;
  /** Compétences avant et après l'arrivée de la technique. */
  base: SkillSpec[];
  veteran: SkillSpec[];
}
/** Données pures, calculées une fois par fiche : elles sont consultées des milliers de fois par tick. */
const sheets = new Map<string, Sheet>();
function sheetOf(id: string): Sheet {
  let sheet = sheets.get(id);
  if (!sheet) {
    const def = getUnit(id);
    const { traits } = RACES[def.race];
    sheet = { def, base: [...def.skills, ...traits], veteran: [...def.skills, ...(def.technique ? [def.technique] : []), ...traits] };
    sheets.set(id, sheet);
  }
  return sheet;
}

export const defOf = (u: Unit): UnitDef => sheetOf(u.def).def;
/** Compétences effectives : fiche + technique au niveau 3 + traits de race. */
export function skillsOf(u: Unit): SkillSpec[] {
  const sheet = sheetOf(u.def);
  return u.level >= TECHNIQUE_LEVEL ? sheet.veteran : sheet.base;
}
export function skillOf<K extends SkillSpec['id']>(u: Unit, id: K): Extract<SkillSpec, { id: K }> | undefined {
  for (const k of skillsOf(u)) if (k.id === id) return k as Extract<SkillSpec, { id: K }>;
  return undefined;
}
export const ownerOf = (c: Ctx, u: Unit): PlayerState => c.s.players[u.owner]!;

/** Âge qui fixe la puissance d'une unité : celui de sa fiche ; champion et invocations suivent leur propriétaire. */
export function ageOf(c: Ctx, u: Unit): AgeDef {
  const def = defOf(u);
  return AGES[def.role === 'champion' || def.role === 'summon' ? ownerOf(c, u).age : def.age]!;
}

/** PV rendus par un soin de `share` (fraction des PV max), plafonnés pour les géants. */
export const healing = (c: Ctx, u: Unit, share: number): number => share * Math.min(u.maxHp, HEAL_BODY * ageOf(c, u).hpMul);

/** Peut-on viser / blesser cette unité maintenant ? */
export function touchable(u: Unit): boolean {
  if (u.hp <= 0 || u.act === 'spawn' || u.act === 'rise') return false;
  for (const e of u.fx) if (e.k === 'invuln') return false;
  return true;
}

/** Première position dans c.sorted dont x >= valeur (dichotomie). */
export function lowerBound(c: Ctx, x: number): number {
  let lo = 0;
  let hi = c.xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (c.xs[mid]! < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Tranche [début, fin[ de c.sorted qui contient à coup sûr tout ce qui touche l'intervalle x ± r. */
export function span(c: Ctx, x: number, r: number): [number, number] {
  const pad = r + MAX_RADIUS + STRAY;
  let end = lowerBound(c, x - pad);
  const start = end;
  while (end < c.xs.length && c.xs[end]! <= x + pad) end++;
  return [start, end];
}

/** Applique fn aux unités vivantes dont le centre est à moins de r (+ leur rayon) de (x, y), dans le sens de lecture du tick. */
export function eachNear(c: Ctx, x: number, y: number, r: number, fn: (u: Unit, dist: number) => void): void {
  const [start, end] = span(c, x, r);
  // fn peut tuer ou faire apparaître des unités : ces listes, elles, ne sont jamais modifiées sur place.
  const { sorted, defs } = c;
  for (let i = 0; i < end - start; i++) {
    const at = c.first === 0 ? start + i : end - 1 - i;
    const u = sorted[at]!;
    if (u.hp <= 0) continue;
    const dx = u.x - x;
    const dy = u.y - y;
    const reach = r + defs[at]!.radius;
    const d2 = dx * dx + dy * dy;
    if (d2 <= reach * reach) fn(u, Math.sqrt(d2));
  }
}

/** Distance de bord à bord entre deux unités (la profondeur compte un peu moins que la largeur). */
export function gap(a: Unit, b: Unit, da = defOf(a), db = defOf(b)): number {
  const dx = b.x - a.x;
  const dy = (b.y - a.y) * 0.8;
  return Math.sqrt(dx * dx + dy * dy) - da.radius - db.radius;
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
