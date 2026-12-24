import type { AgeId, PlayerState, ShopRole, TurretDef, Unit, UnitDef, WeaponDef } from '../types';
import { ARMOR_K, DAMAGE_TABLE } from '../constants';
import { AGES } from '../data/ages';
import { getUnit } from '../data/index';
import { RACES } from '../data/races';
import { ricochetChance } from '../fight';
import { shopUnit, unitCost } from '../queries';
import { scaleOf } from '../state';

/**
 * Lecture chiffrée d'une fiche d'unité à un âge donné : ce qu'elle frappe, ce qu'elle encaisse, ce qu'elle
 * apporte au groupe. Tout vient des données (arme, armure, compétences), jamais d'un id d'unité.
 */
export interface Profile {
  /** Numéro d'ordre, pour retrouver vite un duel déjà calculé. */
  n: number;
  def: UnitDef;
  /** Arme réellement utilisée (celle de secours quand un défi impose le corps à corps). */
  w: WeaponDef;
  /** Se bat à distance. */
  distant: boolean;
  hp: number;
  armor: number;
  pen: number;
  /** Multiplicateur de dégâts dû à l'âge (champions et invocations). */
  mul: number;
  /** Prix, ou équivalent pour une invocation. */
  cost: number;
  /** Dégâts par seconde sur une cible, critiques et compétences compris, avant armure. */
  dps: number;
  /** Cibles touchées en plus au milieu d'un groupe serré. */
  area: number;
  /** Multiplicateur de PV : esquive, soins sur soi, réanimation, contrôle... */
  tough: number;
  /** 0 = doit traverser la mêlée pour atteindre les tireurs, 1 = leur tombe dessus. */
  reach: number;
  /** Multiplicateur contre les grosses cibles. */
  large: number;
  /** Multiplicateur contre murs et bases, table des dégâts comprise. */
  siege: number;
  /** Puissance ajoutée à une escouade de huit (0.15 = +15 %). */
  support: number;
  /** Part du temps où un fantassin repoussé par ses coups ne frappe plus. */
  shove: number;
  /** Part des combattants d'une escouade ordinaire qui trouvent la place de frapper. */
  engaged: number;
}

/** Durée typique d'un accrochage, en secondes : ce qui soigne ou régénère compte sur ce temps-là. */
const BRAWL = 13;
const SQUAD = 8;
const clamp = (n: number, a: number, b: number): number => Math.min(b, Math.max(a, n));
/** Voisins touchés par une zone de rayon r dans une mêlée serrée. */
const crowdIn = (r: number): number => clamp((r - 10) / 28, 0, 4.5);

/** Budget d'une escouade ordinaire, en fantassins : c'est à cette échelle qu'on compare les troupes. */
const SQUAD_GOLD = 11;
/** Combien de fantassins tiennent de front dans le couloir : les autres attendent leur tour derrière. */
const ABREAST = 6.5;

function study(def: UnitDef, age: AgeId, meleeOnly: boolean): Profile {
  const w = meleeOnly && def.melee ? def.melee : def.weapon;
  const sc = scaleOf(def, age);
  const scale = AGES[scales(def) ? age : def.age]!;
  const crit = 1 + def.crit * (def.critMult - 1);
  const base = ((w.dmg * (w.burst ?? 1)) / w.cooldown) * crit;
  const distant = w.kind !== 'melee' && w.kind !== 'cone' && w.range > 120;
  const cost = worthOf(def, age);
  const p: Profile = {
    n: count++, def, w, distant, hp: def.hp * sc.hp, armor: def.armor * sc.armor, pen: w.pen * sc.armor, mul: sc.dmg, cost,
    dps: base, area: 0, tough: 1 / (1 - Math.min(0.6, def.dodge)), reach: clamp((def.speed - 70) / 90, 0, 1), large: 1,
    siege: DAMAGE_TABLE[w.type].structure * (w.structMul ?? 1), support: 0, shove: 0,
    engaged: distant ? 1 : Math.min(1, (ABREAST * cost) / (SQUAD_GOLD * 50 * scale.costMul)),
  };
  // Dégâts versés sur les voisins, en DPS par voisin moyen du groupe.
  let wide = base * (w.kind === 'cone' ? 1.6 : 0.6 * crowdIn(w.splash ?? 0) + 0.5 * (w.pierce ?? 0));
  let extra = 0;
  /** Compétence active : un coup à `mul` toutes les `cd` secondes, avec une zone éventuelle. */
  const burst = (cd: number, mul: number, r = 0): void => {
    const add = (w.dmg * mul) / Math.max(1, cd);
    extra += add;
    wide += add * crowdIn(r);
  };
  const uptime = (dur: number, cd: number): number => Math.min(1, dur / Math.max(1, cd));

  for (const k of [...def.skills, ...RACES[def.race].traits]) {
    switch (k.id) {
      case 'charge': burst(k.cd, k.dmg * 0.6); p.reach = 1; p.tough *= 1 + (k.stun ?? 0) / k.cd; break;
      case 'leap': burst(k.cd, k.dmg * 0.7, k.radius); p.reach = 1; p.tough *= 1 + (k.stun ?? 0) / k.cd; break;
      case 'blink': burst(k.cd, k.dmg * def.critMult); p.reach = 1; break;
      case 'bash': burst(k.cd, k.dmg); p.tough *= 1 + k.stun / k.cd; break;
      case 'cleave': burst(k.cd, k.dmg, k.radius); break;
      case 'stomp': burst(k.cd, k.dmg, k.radius); p.tough *= 1 + (1.5 * k.stun) / k.cd; break;
      case 'volley': burst(k.cd, k.dmg * k.count * 0.45); wide += (w.dmg * k.dmg * k.count * 0.4) / k.cd; break;
      case 'aimed': burst(k.cd, k.dmg * def.critMult); break;
      case 'grenade': burst(k.cd, k.dmg, k.radius); break;
      case 'flame': burst(k.cd, k.dmg * 1.3, k.range * 0.5); break;
      case 'barrage': burst(k.cd, k.dmg * k.count * 0.35, k.radius); break;
      case 'cloud': burst(k.cd, k.dps * k.dur, k.radius); break;
      case 'execute': p.dps *= 1 + 0.8 * k.threshold; break;
      case 'drain': burst(k.cd, k.dmg); p.tough *= 1 + (k.heal * w.dmg * k.dmg * BRAWL) / (k.cd * def.hp); break;
      case 'overcharge': p.dps *= 1 + 0.8 * (k.haste + k.dmg) * uptime(k.dur, k.cd); p.tough *= 1 - 0.6 * k.self; break;
      case 'taunt': p.tough *= 1 + 0.35 * uptime(k.dur, k.cd); p.support += 0.06; break;
      case 'net': p.tough *= 1 + 0.4 * uptime(k.dur, k.cd); p.support += 0.04; break;
      case 'emp': burst(k.cd, k.dmg, k.radius); p.support += 0.35 * uptime(k.stun, k.cd); break;
      case 'summon': case 'raise': {
        // Des bras en plus ; relever des morts suppose qu'il y en ait.
        const body = worthOf(getUnit(k.unit), age) / (SQUAD * 50 * scale.costMul);
        const max = k.id === 'summon' ? k.max : k.count * 1.5;
        p.support += body * Math.min(max, (k.count * k.life) / k.cd) * (k.id === 'summon' ? 0.8 : 0.5);
        break;
      }
      case 'heal': p.support += (k.amount * k.count * BRAWL) / (k.cd * SQUAD); break;
      case 'repair': p.support += (k.amount * BRAWL) / (k.cd * SQUAD); break;
      case 'warcry': p.support += 0.7 * ((1 + k.dmg) * (1 + k.haste) - 1) * uptime(k.dur, k.cd); break;
      case 'barrier': p.support += (0.5 * k.amount * BRAWL) / Math.max(BRAWL / 2, k.cd); break;
      case 'smoke': p.support += 0.6 * k.dodge * uptime(k.dur, k.cd); break;
      case 'mark': p.support += 0.35 * k.amp * uptime(k.dur, k.cd); p.large *= 1.08; break;
      case 'aura': p.support += 0.7 * ((k.dmg ?? 0) + (k.haste ?? 0) + 0.3 * (k.armor ?? 0) + BRAWL * (k.regen ?? 0)); break;
      case 'dread': p.support += 0.5 * k.weak; break;
      case 'parry': p.tough *= 1 + 0.6 * k.chance; p.dps *= 1 + 0.3 * k.chance * k.counter; break;
      case 'dodge': p.tough /= 1 - Math.min(0.6, k.chance); break;
      case 'regen': p.tough *= 1 + BRAWL * k.rate; break;
      case 'thorns': p.dps *= 1 + 0.4 * k.ratio; break;
      case 'lifesteal': p.tough *= 1 + k.ratio; break;
      case 'venom': case 'ignite': case 'bleed': p.dps *= 1 + 0.5 * k.dps * k.dur; break;
      case 'sunder': p.dps *= 1.08; break;
      case 'rage': p.dps *= 1 + 0.25 * (k.dmg + k.haste); break;
      case 'deathblast': wide += (def.hp * k.dmg * 0.6 * crowdIn(k.radius)) / BRAWL; break;
      case 'reanimate': p.tough *= 1 + k.chance * k.hp; break;
      case 'formation': p.tough *= 1 + 0.2 * k.armor * k.max; break;
      case 'siege': p.siege *= k.mul; break;
      case 'hunter': p.large *= k.mul; break;
      case 'trample': wide += 0.5 * k.dmg * base; break;
      case 'frenzy': p.dps *= 1 + 0.35 * k.haste; break;
      case 'shell': p.tough *= 1 + 0.4 * (k.ricochet + k.reduce); break;
      case 'laststand': p.tough *= 1 + 0.9 * k.hp; break;
    }
  }
  p.dps += extra;
  p.area = wide / Math.max(1, p.dps);
  // Un recul de `knock` fait glisser d'environ 0,4 px par point : autant de chemin à refaire avant de frapper.
  p.shove = (((w.knock ?? 0) * 0.41) / 80 / w.cooldown) * Math.min(1, (1 + p.area) / 3);
  return p;
}

/** Champions et invocations suivent l'âge de leur maître. */
const scales = (def: UnitDef): boolean => def.role === 'champion' || def.role === 'summon';

/** Données pures : ces caches ne dépendent d'aucune partie. */
let count = 0;
const profiles = new Map<string, Profile>();
export function profileOf(def: UnitDef, age: AgeId, meleeOnly: boolean): Profile {
  const key = scales(def) ? `${def.id}@${age}` : def.id;
  const store = meleeOnly ? bare : profiles;
  let p = store.get(key);
  if (!p) store.set(key, (p = study(def, age, meleeOnly)));
  return p;
}
const bare = new Map<string, Profile>();

/** Un combattant tel qu'il se présente vraiment. */
export interface Fighter {
  prof: Profile;
  /** Puissance par pièce comparée à la fiche : technologies, améliorations, niveau, remises. */
  q: number;
}

/** Ce qui sortirait de ma base si j'achetais ce rôle maintenant. */
export function recruit(p: PlayerState, role: ShopRole, meleeOnly: boolean): Fighter {
  const prof = profileOf(shopUnit(p, role), p.age, meleeOnly);
  const r = p.mods.role[role];
  const might = Math.sqrt(r.hp * r.dmg * r.haste) * (1 + 0.25 * (r.armor - 1) + 0.2 * (r.pen - 1));
  return { prof, q: (might * prof.cost) / unitCost(p, role) };
}

export function fighterOf(u: Unit, prof: Profile): Fighter {
  const st = u.stats;
  const might = Math.sqrt((u.maxHp / prof.hp) * (st.dmg / prof.mul) * st.haste);
  return { prof, q: might * (1 + 0.25 * (st.armor / Math.max(1, prof.armor) - 1) + 0.2 * (st.pen - 1)) };
}

/** Prix d'une fiche ; pour une unité gratuite, l'équivalent en or de ce qu'elle vaut au combat. */
function worthOf(def: UnitDef, age: AgeId): number {
  if (def.role === 'champion') return def.cost * AGES[age]!.costMul;
  if (def.cost > 0) return def.cost;
  const sc = scaleOf(def, age);
  const w = def.weapon;
  const a = AGES[age]!;
  // Une unité de mêlée type : 135 PV et 15 dégâts par seconde pour 50 pièces à l'âge 0.
  return 50 * a.costMul * Math.sqrt((def.hp * sc.hp * w.dmg * (w.burst ?? 1) * sc.dmg) / (w.cooldown * 135 * 15 * a.hpMul * a.dmgMul));
}

/** Part des dégâts qui passe : table, blindage, ricochets. L'esquive est déjà dans la solidité. */
function through(w: WeaponDef, pen: number, b: Profile): number {
  const k = (DAMAGE_TABLE[w.type][b.def.armorType] * ARMOR_K) / (ARMOR_K + Math.max(0, b.armor - pen));
  return w.kind === 'projectile' ? k * (1 - ricochetChance(b.armor, pen, b.def.ricochet)) : k;
}

/** Les petites unités se tassent, un géant prend la place à lui tout seul. */
const crowding = (def: UnitDef): number => (def.pop <= 1 ? 1 : def.pop <= 2 ? 0.6 : 0.15);

/** Dégâts par seconde infligés par `a` à un groupe de `b`. `crowd` : 0 = ennemis isolés, 1 = foule. */
function pressure(a: Profile, b: Profile, crowd: number): number {
  let d = a.dps * a.mul * through(a.w, a.pen, b);
  if (b.def.tags.includes('large')) d *= a.large;
  d *= 1 + a.area * crowd * crowding(b.def);
  // Un tireur frappe en continu ; un fantassin doit d'abord arriver au contact, et y rester.
  if (a.distant) return d * (b.distant ? 1 + (a.w.range - b.w.range) / 1600 : 0.9 + clamp((80 - b.def.speed) / 120, -0.3, 0.35));
  const mass = (a.def.radius / 22) * (a.def.radius / 22);
  return (d * a.engaged * (b.distant ? 0.75 + 0.25 * a.reach : 0.92)) / (1 + b.shove / mass);
}

/** Duel de fiches à budget égal, face à un groupe `crowd` plus ou moins serré. */
function duel(a: Profile, b: Profile, crowd: number): number {
  const kill = pressure(a, b, crowd) / (b.hp * b.tough);
  const die = pressure(b, a, 0.8) / (a.hp * a.tough);
  return Math.sqrt(kill / Math.max(1e-6, die)) * (b.cost / a.cost);
}

const duels = new Map<number, readonly [number, number]>();
/**
 * Rapport de force à budget égal, au sens de Lanchester : > 1 si `a` l'emporte sur `b`. Le modèle a été
 * comparé à des centaines de vrais combats : il désigne le bon vainqueur neuf fois sur dix.
 */
export function trade(a: Fighter, b: Fighter, crowd: number): number {
  const key = a.prof.n * 65536 + b.prof.n;
  let t = duels.get(key);
  if (!t) duels.set(key, (t = [duel(a.prof, b.prof, 0.2), duel(a.prof, b.prof, 1)]));
  return ((t[0] + (t[1] - t[0]) * clamp((crowd - 0.2) / 0.8, 0, 1)) * a.q) / b.q;
}

/** Or ennemi détruit par seconde par une tourelle, face à un ennemi donné. */
export function turretBite(t: TurretDef, dmgMul: number, penMul: number, b: Profile, crowd: number): number {
  const w = t.weapon;
  let d = ((w.dmg * dmgMul) / w.cooldown) * through(w, w.pen * penMul, b);
  if (t.type === 'breaker' && b.def.tags.includes('large')) d *= 1.35;
  d *= 1 + 0.6 * crowdIn(w.splash ?? 0) * crowd * crowding(b.def);
  return (d * b.cost) / (b.hp * b.tough);
}
