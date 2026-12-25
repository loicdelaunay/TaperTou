import type {
  AgeId, ArmorType, LText, RaceId, SkillSpec, UnitDef, UnitLook, UnitRole, UnitTag, WeaponDef,
} from '../types';
import { AGES } from './ages';

/**
 * Gabarits d'équilibrage par rôle, à l'âge 0. Les fiches d'unités n'indiquent que ce qui les
 * distingue ; les valeurs numériques finales viennent de : gabarit x âge x race x ajustements.
 */
interface RoleTemplate {
  cost: number; train: number; pop: number; hp: number;
  /** En fraction du blindage de référence de l'âge. */
  armor: number; armorType: ArmorType; speed: number; radius: number;
  crit: number; critMult: number; dodge: number;
  weapon: WeaponDef; melee?: WeaponDef;
  /** Pénétration en fraction du blindage de référence de l'âge. */
  pen: number;
}

export const ROLE_TEMPLATES: Record<UnitRole, RoleTemplate> = {
  melee: {
    cost: 50, train: 1.6, pop: 1, hp: 195, armor: 0.6, armorType: 'leather', speed: 80, radius: 22, crit: 0.08, critMult: 1.8, dodge: 0.03, pen: 0.35,
    weapon: { kind: 'melee', dmg: 18.8, type: 'slash', pen: 0, range: 30, cooldown: 1.0, windup: 0.3, knock: 45, fx: 'sword' },
  },
  ranged: {
    cost: 60, train: 1.9, pop: 1, hp: 93, armor: 0.2, armorType: 'flesh', speed: 74, radius: 20, crit: 0.1, critMult: 1.9, dodge: 0.04, pen: 0.55,
    weapon: { kind: 'projectile', dmg: 13.7, type: 'pierce', pen: 0, range: 310, cooldown: 1.45, windup: 0.4, projSpeed: 640, knock: 18, fx: 'arrow' },
    melee: { kind: 'melee', dmg: 8.6, type: 'blunt', pen: 0, range: 22, cooldown: 1.1, windup: 0.3, knock: 60, fx: 'fist' },
  },
  heavy: {
    cost: 180, train: 3.6, pop: 2, hp: 405, armor: 1.3, armorType: 'plate', speed: 56, radius: 31, crit: 0.06, critMult: 1.8, dodge: 0, pen: 0.9,
    weapon: { kind: 'melee', dmg: 33.9, type: 'blunt', pen: 0, range: 34, cooldown: 1.6, windup: 0.5, knock: 70, splash: 32, fx: 'hammer' },
  },
  fast: {
    cost: 110, train: 2.6, pop: 2, hp: 370, armor: 0.5, armorType: 'leather', speed: 150, radius: 30, crit: 0.12, critMult: 1.9, dodge: 0.1, pen: 0.45,
    weapon: { kind: 'melee', dmg: 33.6, type: 'slash', pen: 0, range: 34, cooldown: 0.95, windup: 0.26, knock: 70, fx: 'spear' },
  },
  special: {
    cost: 85, train: 2.4, pop: 1, hp: 195, armor: 0.25, armorType: 'flesh', speed: 70, radius: 21, crit: 0.06, critMult: 1.8, dodge: 0.04, pen: 0.5,
    weapon: { kind: 'projectile', dmg: 17.6, type: 'energy', pen: 0, range: 270, cooldown: 1.6, windup: 0.45, projSpeed: 480, knock: 10, fx: 'soul' },
    melee: { kind: 'melee', dmg: 7.8, type: 'blunt', pen: 0, range: 22, cooldown: 1.2, windup: 0.3, knock: 50, fx: 'club' },
  },
  giant: {
    cost: 1000, train: 9, pop: 8, hp: 2220, armor: 1.5, armorType: 'plate', speed: 44, radius: 64, crit: 0.05, critMult: 1.7, dodge: 0, pen: 1.2,
    weapon: { kind: 'melee', dmg: 90.7, type: 'blunt', pen: 0, range: 52, cooldown: 2.2, windup: 0.75, knock: 180, splash: 72, structMul: 1.5, fx: 'stomp' },
  },
  champion: {
    // Le champion s'adapte à l'âge du joueur au moment où il sort (voir state.ts, makeUnit).
    cost: 600, train: 6, pop: 4, hp: 1030, armor: 1.1, armorType: 'mail', speed: 84, radius: 32, crit: 0.16, critMult: 2.1, dodge: 0.08, pen: 1.1,
    weapon: { kind: 'melee', dmg: 41.1, type: 'slash', pen: 0, range: 38, cooldown: 1.1, windup: 0.32, knock: 100, splash: 38, fx: 'sword' },
  },
  summon: {
    cost: 0, train: 1, pop: 0, hp: 110, armor: 0.2, armorType: 'flesh', speed: 84, radius: 19, crit: 0.05, critMult: 1.6, dodge: 0, pen: 0.3,
    weapon: { kind: 'melee', dmg: 13, type: 'slash', pen: 0, range: 26, cooldown: 1.1, windup: 0.3, knock: 25, fx: 'claw' },
  },
};

/** Tendance de fond de chaque race, appliquée à toutes ses troupes. */
export const RACE_SCALE: Record<RaceId, { hp: number; dmg: number; pen: number; armor: number; speed: number; cost: number; train: number }> = {
  humans: { hp: 0.965, dmg: 0.965, pen: 0.85, armor: 1, speed: 1, cost: 1, train: 1 },
  reptiles: { hp: 1.125, dmg: 1.035, pen: 1, armor: 1.1, speed: 1.06, cost: 1.05, train: 1 },
  machines: { hp: 1.195, dmg: 1.08, pen: 1, armor: 2.2, speed: 0.86, cost: 1.2, train: 1.12 },
  undead: { hp: 0.92, dmg: 0.96, pen: 1, armor: 0.75, speed: 0.98, cost: 0.8, train: 0.8 },
};

export interface UnitSpec {
  id?: string;
  race: RaceId;
  age: AgeId;
  role: UnitRole;
  name: LText;
  flavor: LText;
  look: UnitLook;
  /** Remplace des champs de l'arme du gabarit. dmg et pen y sont des MULTIPLICATEURS du gabarit. */
  weapon?: Partial<WeaponDef>;
  melee?: Partial<WeaponDef>;
  armorType?: ArmorType;
  /** Ajustements, 1 = gabarit. Rester entre 0.7 et 1.4. */
  tune?: Partial<{ hp: number; dmg: number; armor: number; speed: number; cost: number; train: number; radius: number }>;
  crit?: number;
  critMult?: number;
  dodge?: number;
  ricochet?: number;
  tags?: UnitTag[];
  skills?: SkillSpec[];
  technique?: SkillSpec;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r5 = (n: number): number => (n < 100 ? Math.round(n) : Math.round(n / 5) * 5);

function weapon(base: WeaponDef, over: Partial<WeaponDef> | undefined, dmgMul: number, penRef: number, penFrac: number): WeaponDef {
  const o = over ?? {};
  return {
    ...base,
    ...o,
    dmg: r1(base.dmg * dmgMul * (o.dmg ?? 1)),
    pen: r1(penRef * penFrac * (o.pen ?? 1)),
  };
}

export function unit(s: UnitSpec): UnitDef {
  const t = ROLE_TEMPLATES[s.role];
  const race = RACE_SCALE[s.race];
  const age = AGES[s.age]!;
  const tune = { hp: 1, dmg: 1, armor: 1, speed: 1, cost: 1, train: 1, radius: 1, ...s.tune };
  // Le champion est écrit à l'échelle de l'âge 0 ; il est remis à l'échelle à sa sortie.
  const scale = s.role === 'champion' ? AGES[0]! : age;
  const dmgMul = scale.dmgMul * race.dmg * tune.dmg;
  const baseTag: UnitTag = s.race === 'machines' ? 'mech' : s.race === 'undead' ? 'undead' : 'organic';
  const tags = new Set<UnitTag>(s.tags ?? []);
  if (!tags.has('mech') && !tags.has('undead') && !tags.has('organic')) tags.add(baseTag);
  if (s.role === 'giant' || s.role === 'champion' || s.role === 'heavy') tags.add('large');
  const hasMelee = (s.weapon?.kind ?? t.weapon.kind) !== 'melee' && (s.weapon?.kind ?? t.weapon.kind) !== 'cone';
  const meleeBase = t.melee ?? { ...ROLE_TEMPLATES.ranged.melee!, dmg: t.weapon.dmg * 0.6 };
  return {
    id: s.id ?? (s.role === 'champion' ? `${s.race}_champion` : `${s.race}_${s.age}_${s.role}`),
    race: s.race,
    age: s.age,
    role: s.role,
    name: s.name,
    flavor: s.flavor,
    cost: r5(t.cost * scale.costMul * race.cost * tune.cost),
    train: r1(t.train * race.train * tune.train),
    pop: t.pop,
    hp: Math.round(t.hp * scale.hpMul * race.hp * tune.hp),
    armor: r1(scale.armor * t.armor * race.armor * tune.armor),
    armorType: s.armorType ?? t.armorType,
    speed: r1(t.speed * race.speed * tune.speed),
    radius: Math.round(t.radius * tune.radius),
    weapon: weapon(t.weapon, s.weapon, dmgMul, scale.armor * race.pen, t.pen),
    ...(hasMelee ? { melee: weapon(meleeBase, s.melee, dmgMul, scale.armor * race.pen, 0.4) } : {}),
    crit: s.crit ?? t.crit,
    critMult: s.critMult ?? t.critMult,
    dodge: s.dodge ?? t.dodge,
    ricochet: s.ricochet ?? 0,
    tags: [...tags],
    skills: s.skills ?? [],
    ...(s.technique ? { technique: s.technique } : {}),
    look: s.look,
  };
}
