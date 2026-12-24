import type { PlayerMods, PlayerState, RoleMods, SimState, TechFlag, TechMod, UnitRole } from './types';
import { RACES } from './data/races';
import { TECH_BY_ID } from './data/techs';
import { PACE, ROLE_LEVEL_BONUS } from './constants';
import { modeMods } from './modes/rules';

export const ALL_ROLES: readonly UnitRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special', 'giant', 'champion', 'summon'];

const roleMods = (): RoleMods => ({
  hp: 1, dmg: 1, armor: 1, pen: 1, range: 1, speed: 1, haste: 1, cost: 1, train: 1,
  crit: 0, critMult: 0, dodge: 0, parry: 0, ricochet: 0, lifesteal: 0, regen: 0, skillCd: 1,
});

export function blankMods(): PlayerMods {
  const role = {} as Record<UnitRole, RoleMods>;
  for (const r of ALL_ROLES) role[r] = roleMods();
  return {
    role,
    goldPassive: 1, goldMine: 1, bounty: 1, xpGain: 1, unitXp: 1, researchCost: 1, researchTime: 1,
    baseHp: 1, baseRegen: 0, turretDmg: 1, turretRange: 1, turretHaste: 1, turretPen: 1,
    wallHp: 1, trapDmg: 1, trapCd: 1, powerCd: 1, popCap: 0, sockets: 0, championRespawn: 1, reanimate: 0,
    flags: [],
  };
}

const ROLE_STATS = new Set<string>(Object.keys(roleMods()));

export function applyMod(m: PlayerMods, mod: TechMod): void {
  if (ROLE_STATS.has(mod.stat)) {
    const key = mod.stat as keyof RoleMods;
    for (const r of mod.roles ?? ALL_ROLES) {
      if (mod.op === 'mul') m.role[r][key] *= mod.value;
      else m.role[r][key] += mod.value;
    }
    return;
  }
  const key = mod.stat as Exclude<keyof PlayerMods, 'role' | 'flags'>;
  if (mod.op === 'mul') m[key] *= mod.value;
  else m[key] += mod.value;
}

/** Recalcule tous les modificateurs d'un joueur. À appeler après toute recherche, amélioration ou changement de contrôleur. */
export function computeMods(s: SimState, p: PlayerState): PlayerMods {
  const m = blankMods();
  for (const mod of RACES[p.race].mods) applyMod(m, mod);
  const flags = new Set<TechFlag>();
  for (const id of p.techs) {
    const t = TECH_BY_ID[id];
    if (!t) continue;
    for (const mod of t.mods) applyMod(m, mod);
    for (const f of t.flags ?? []) flags.add(f);
  }
  for (const r of ['melee', 'ranged', 'heavy', 'fast', 'special'] as const) {
    const k = 1 + ROLE_LEVEL_BONUS * p.roleLevel[r];
    m.role[r].hp *= k;
    m.role[r].dmg *= k;
    m.role[r].armor *= 1 + (ROLE_LEVEL_BONUS / 2) * p.roleLevel[r];
  }
  const pace = PACE[s.config.pace];
  m.goldPassive *= pace.economy;
  m.goldMine *= pace.economy;
  m.xpGain *= pace.xp;
  m.researchTime *= pace.research;
  for (const id of s.config.mutators) {
    if (id === 'goldRush') {
      m.goldPassive *= 2;
      m.goldMine *= 2;
      m.bounty *= 2;
    } else if (id === 'turbo') {
      for (const r of ALL_ROLES) m.role[r].speed *= 1.5;
    } else if (id === 'critFest') {
      for (const r of ALL_ROLES) m.role[r].crit += 0.42;
    } else if (id === 'glassCannons') {
      for (const r of ALL_ROLES) {
        m.role[r].dmg *= 2;
        m.role[r].hp *= 0.5;
      }
    } else if (id === 'giants') {
      for (const r of ALL_ROLES) {
        m.role[r].hp *= 1.8;
        m.role[r].dmg *= 1.25;
        m.role[r].speed *= 0.85;
        m.role[r].cost *= 1.35;
      }
    }
  }
  if (p.controller.kind === 'ai' && p.controller.difficulty === 'brutal') {
    m.goldPassive *= 1.25;
    m.goldMine *= 1.25;
    m.bounty *= 1.1;
  }
  for (const mod of modeMods(s, p)) applyMod(m, mod);
  // Ordre stable, indépendant de l'ordre des recherches.
  m.flags = [...flags].sort();
  return m;
}

export const hasFlag = (p: PlayerState, f: TechFlag): boolean => p.mods.flags.includes(f);
