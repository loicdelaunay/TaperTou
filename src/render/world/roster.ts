import { CHAMPIONS, SHOP_ROLES, UNITS, unitFor, type AgeId, type RaceId, type UnitDef } from '../../sim/index';

/** Invocations dues aux pouvoirs de la race, qui ne figurent sur la fiche d'aucune troupe. */
const BY_POWER: Partial<Record<RaceId, { unit: string; from: AgeId }>> = {
  machines: { unit: 'machines_sentinel', from: 2 },
  undead: { unit: 'undead_risen', from: 1 },
};

/** Tout ce qu'un joueur peut mettre sur scène à un âge : la boutique, le champion, et ce que chacun invoque. */
export function rosterOf(race: RaceId, age: AgeId): UnitDef[] {
  const out = new Set<UnitDef>();
  const add = (d: UnitDef | undefined): void => {
    if (!d || out.has(d)) return;
    out.add(d);
    for (const k of d.technique ? [...d.skills, d.technique] : d.skills) if ('unit' in k) add(UNITS[k.unit]);
  };
  for (const role of SHOP_ROLES) add(role === 'champion' ? CHAMPIONS[race] : unitFor(race, age, role));
  const extra = BY_POWER[race];
  if (extra && age >= extra.from) add(UNITS[extra.unit]);
  return [...out];
}
