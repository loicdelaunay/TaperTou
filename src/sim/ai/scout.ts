import type { AgeId, PlayerState, ShopRole, SimState, UnitRole } from '../types';
import { DAMAGE_TABLE, TICK_RATE } from '../constants';
import { type Ctx, defOf, frontBase, touchable } from '../ctx';
import { AGES } from '../data/ages';
import { RACE_IDS, getUnit, unitFor } from '../data/index';
import { TURRETS } from '../data/turrets';
import { dirOf } from '../layout';
import { buildWave } from '../modes/waves';
import { popCap } from '../queries';
import { type Fighter, fighterOf, type Profile, profileOf, trade, turretBite } from './value';

export interface Foe {
  f: Fighter;
  /** Part de l'armée ennemie, somme = 1. */
  w: number;
}

/**
 * Ce que l'IA voit du champ de bataille. Uniquement ce qu'un joueur voit aussi : ni l'or, ni la file d'en face.
 * Les armées sont mesurées en or : le prix de ce qui est debout, pondéré par ce que chaque troupe vaut
 * vraiment face à celles d'en face (voir trade). Deux armées de même valeur font match nul.
 */
export interface Scout {
  meleeOnly: boolean;
  /** Prix d'un fantassin type à mon âge : l'échelle de toutes les sommes. */
  one: number;
  /** Base alliée en première ligne et base ennemie à abattre (null en survie : un portail ne se casse pas). */
  home: PlayerState;
  target: PlayerState | null;
  front: boolean;
  /** Troupes ennemies visibles, par fiche. */
  seen: Map<string, Group>;
  /** Entassement des ennemis, 0 = isolés, 1 = foule. */
  crowd: number;
  /** Valeur des deux armées. */
  enemy: number;
  ally: number;
  allies: number;
  /** Ce qui marche sur notre première base, et ce qui la défend, tourelles comprises. */
  threat: number;
  guard: number;
  /** Rapport de force devant la base, amorti par la distance : au-dessus de 1, il faut réagir. */
  danger: number;
  /** Dégâts par seconde que les assiégeants infligent aux murs, et secondes que la base tiendrait encore. */
  ram: number;
  holdout: number;
  /** Où se bat-on ? 0 = à notre porte, 1 = à la leur. */
  lead: number;
  /** Abscisse de notre première ligne : les ennemis en marche s'arrêteront dessus. */
  line: number;
  /** Valeur de mon armée par rôle, file comprise ; les alliés comptent pour moitié. */
  roles: Record<UnitRole, number>;
  popFree: number;
}

/** Distance à la porte en dessous de laquelle un ennemi est une menace immédiate, et au-delà de laquelle on a le temps. */
const NEAR = 500;
const FAR = 1700;
/** Durée d'un assaut sous le feu des tourelles, en secondes. */
const ASSAULT = 16;
/** L'IA oublie une composition en une minute environ. */
const MEMORY = 60 * TICK_RATE;
const SEEN = 'seen:';

export interface Group {
  f: Fighter;
  gold: number;
  /** Part proche de notre porte, et valeur amortie par la distance. */
  close: number;
  felt: number;
}

export function scout(c: Ctx, p: PlayerState): Scout {
  const s = c.s;
  const dir = dirOf(p.team);
  const home = frontBase(s, p.team) ?? p;
  const facing = frontBase(s, p.team === 0 ? 1 : 0);
  const target = facing?.base.portal ? null : facing;
  const meleeOnly = s.config.mutators.includes('meleeOnly');
  const gate = home.base.gate;
  const one = 50 * AGES[p.age]!.costMul;

  const theirs = new Map<string, Group>();
  const ours = new Map<string, Group>();
  const roles: Record<UnitRole, number> = { melee: 0, ranged: 0, heavy: 0, fast: 0, special: 0, giant: 0, champion: 0, summon: 0 };
  let allyHead = 0;
  let foeHead = 1e9;
  let pop = 0;
  let foes = 0;
  let allies = 0;
  let packed = 0;
  let lastFoeX = -1e9;
  let ram = 0;

  for (const u of c.sorted) {
    if (u.hp <= 0) continue;
    const def = defOf(u);
    const friend = u.team === p.team;
    const side = friend ? ours : theirs;
    let g = side.get(u.def);
    if (!g) side.set(u.def, (g = { f: fighterOf(u, profileOf(def, s.players[u.owner]!.age, meleeOnly)), gold: 0, close: 0, felt: 0 }));
    const value = g.f.prof.cost * ((u.hp + u.shield) / u.maxHp) * (1 + 0.14 * (u.level - 1));
    const dist = (u.x - gate) * dir;
    const felt = dist < NEAR ? 1 : dist > FAR ? 0 : (FAR - dist) / (FAR - NEAR);
    g.gold += value;
    g.felt += value * felt;
    if (dist < FAR) g.close += value;
    if (friend) {
      allies++;
      if (dist > allyHead) allyHead = dist;
      if (u.owner === p.id && u.life === 0) pop += def.pop;
      roles[def.role] += value * (u.owner === p.id ? 1 : 0.5);
      continue;
    }
    foes++;
    if (dist < NEAR + 100) ram += g.f.prof.dps * u.stats.dmg * u.stats.haste * g.f.prof.siege;
    if (touchable(u) && dist < foeHead) foeHead = dist;
    if (u.x - lastFoeX < 70) packed++;
    lastFoeX = u.x;
  }
  for (const q of p.queue) {
    const def = getUnit(q.def);
    pop += def.pop;
    roles[q.role] += q.paid;
  }
  const crowd = foes > 1 ? Math.min(1, (packed + 1) / 7) : 0.3;

  let enemy = 0;
  let threat = 0;
  let felt = 0;
  for (const g of theirs.values()) {
    enemy += g.gold;
    threat += g.close;
    felt += g.felt;
  }
  let ally = 0;
  let guard = 0;
  for (const g of ours.values()) {
    const k = enemy > 0 ? matchUp(g.f, theirs, enemy, crowd) : 1;
    ally += g.gold * k;
    guard += g.close * k;
  }
  for (const t of home.base.sockets) {
    if (!t) continue;
    // Une tourelle vaut ce qu'elle abattrait pendant l'assaut ; sans personne en vue, à peu près son prix.
    let kills = 0;
    const gun = TURRETS[t.type][t.age]!;
    if (threat > 0) for (const g of theirs.values()) kills += (g.close / threat) * turretBite(gun, home.mods.turretDmg * home.mods.turretHaste, home.mods.turretPen, g.f.prof, crowd);
    guard += threat > 0 ? Math.min(t.spent * 1.5, kills * ASSAULT + (t.type === 'control' ? t.spent * 0.4 : 0)) : t.spent * 0.7;
  }

  const lane = target ? Math.max(1, Math.abs(target.base.gate - gate)) : s.width * 0.6;
  const contact = foeHead < 1e9 ? (allyHead > 0 ? (allyHead + foeHead) / 2 : foeHead) : allyHead;
  return {
    meleeOnly, one, home, target, front: home.id === p.id, seen: theirs,
    crowd, enemy, ally, allies, threat, guard,
    danger: felt < one * 0.8 ? 0 : felt / (guard + one * 0.6),
    ram, holdout: (home.base.hp + home.base.shield + home.base.wall.hp) / Math.max(1, ram),
    lead: Math.min(1, Math.max(0, contact / lane)), line: gate + dir * (allyHead + 30), roles, popFree: popCap(s, p) - pop,
  };
}

/** Efficacité moyenne d'une troupe face à une armée, en proportion de ce qui la compose. */
function matchUp(f: Fighter, side: Map<string, Group>, total: number, crowd: number): number {
  let sum = 0;
  for (const g of side.values()) sum += (g.gold / total) * Math.min(3, trade(f, g.f, crowd));
  return sum;
}

/**
 * Composition à contrer : ce qui est sur le terrain et ce qu'on y a vu récemment. La mémoire (vars) garde, par
 * fiche, le maximum entre ce qu'on voit et un souvenir qui s'efface.
 */
export function recall(s: SimState, p: PlayerState, sc: Scout, vars: Record<string, number>): Foe[] {
  const { target, seen, one, meleeOnly } = sc;
  const fade = Math.max(0, 1 - (s.tick - (vars.seenAt ?? s.tick)) / MEMORY);
  vars.seenAt = s.tick;
  const age = target?.age ?? p.age;
  const list: Foe[] = [];
  let sum = 0;
  const add = (f: Fighter, w: number): void => {
    list.push({ f, w });
    sum += w;
  };
  for (const key of Object.keys(vars)) {
    if (!key.startsWith(SEEN)) continue;
    const id = key.slice(SEEN.length);
    const left = vars[key]! * fade;
    if (seen.has(id)) vars[key] = left;
    else if (left < one * 0.35) delete vars[key];
    else {
      vars[key] = Math.round(left);
      add(paper(id, age, meleeOnly), left);
    }
  }
  for (const [id, g] of seen) {
    const gold = Math.max(g.gold, vars[SEEN + id] ?? 0);
    vars[SEEN + id] = Math.round(gold);
    add(g.f, gold);
  }
  // Tant qu'on n'a presque rien vu, on s'attend à une armée ordinaire de l'âge d'en face.
  if (target) for (const [role, k] of USUAL) add(paper(unitFor(target.race, age, role).id, age, meleeOnly), one * k);
  // En survie, la prochaine vague est annoncée à tout le monde : autant s'y préparer.
  if (s.survival?.phase === 'prep') {
    const next = buildWave(s.config, s.survival.wave + 1, s.players.filter((q) => q.team === p.team && q.alive).length);
    for (const q of next.units) {
      const f = paper(q.def, next.age, meleeOnly);
      add(f, f.prof.cost * q.count);
    }
    if (next.boss) {
      const f = paper(next.boss.def, next.age, meleeOnly);
      add(f, f.prof.cost * next.boss.hp);
    }
  }
  for (const f of list) f.w /= sum;
  return list;
}
const USUAL: readonly (readonly [Exclude<ShopRole, 'champion'>, number])[] = [['melee', 1], ['ranged', 0.8], ['heavy', 0.6]];

/** Une unité telle qu'écrite sur sa fiche, sans bonus. */
const paper = (id: string, age: AgeId, meleeOnly: boolean): Fighter => ({ prof: profileOf(getUnit(id), age, meleeOnly), q: 1 });

/** Composition d'une armée ordinaire, en part de l'or. */
export const DIET: Readonly<Record<ShopRole, number>> = { melee: 0.34, ranged: 0.24, heavy: 0.16, fast: 0.12, special: 0.1, giant: 0.1, champion: 0.1 };
const REGULARS = ['melee', 'ranged', 'heavy', 'fast', 'special'] as const;

/** Résultat moyen d'une fiche contre une armée ordinaire de l'âge, toutes races confondues. Mémoire de calcul pur. */
const norms = new Map<number, number>();
function normOf(f: Fighter, age: AgeId, meleeOnly: boolean): number {
  const key = f.prof.n * 8 + age;
  let sum = norms.get(key);
  if (sum === undefined) {
    sum = 0;
    let all = 0;
    const one = { prof: f.prof, q: 1 };
    for (const race of RACE_IDS) {
      for (const role of REGULARS) {
        sum += DIET[role] * Math.min(3, trade(one, paper(unitFor(race, age, role).id, age, meleeOnly), 0.8));
        all += DIET[role];
      }
    }
    norms.set(key, (sum /= all));
  }
  return sum;
}

/**
 * Ce que vaut une troupe à moi face à l'armée attendue, par pièce dépensée. À prix égal, toutes se valent contre une armée
 * ordinaire : seul compte ce qu'elle fait de mieux ou de moins bien contre celle-ci.
 */
export function worthAgainst(foes: readonly Foe[], crowd: number, f: Fighter, age: AgeId, meleeOnly: boolean): number {
  let sum = 0;
  for (const e of foes) sum += e.w * Math.min(3, trade(f, e.f, crowd));
  return foes.length > 0 ? sum / normOf(f, age, meleeOnly) : 1;
}

/** Part de l'armée ennemie qui remplit une condition. */
export const shareOf = (foes: readonly Foe[], ok: (f: Profile) => boolean): number => {
  let n = 0;
  for (const e of foes) if (ok(e.f.prof)) n += e.w;
  return n;
};
export const armored = (f: Profile): boolean => DAMAGE_TABLE.slash[f.def.armorType] < 0.8;
