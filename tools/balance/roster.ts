/**
 * Banc d'essai des troupes : ce que vaut chaque fiche au milieu d'une vraie armée, à prix égal.
 *
 *   npx tsx tools/balance/roster.ts [options]
 *     --ages 0,1,2,3,4,5     âges à mesurer
 *     --races humans,undead  races à mesurer
 *     --roles melee,heavy    rôles à mesurer
 *     --fights 8             combats par adversaire
 *     --level 1              niveau des troupes mesurées et des autres
 *     --workers 2            fils d'exécution
 *     --json fichier.json    valeurs brutes
 *
 * Une armée ordinaire dont 40 % de l'or est placé dans la troupe mesurée affronte l'armée ordinaire de chaque race, au même
 * budget. Le résultat est converti en valeur : 1,25 = chaque pièce y compte comme 1,25 pièce d'une armée ordinaire.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { RACE_IDS, RACES, SHOP_ROLES, type AgeId, type RaceId, type ShopRole } from '../../src/sim/index';
import { blend, clash, summary, USUAL } from './arena';
import { spread, stage } from './pool';

const SHARE = 0.4;
interface Job {
  age: AgeId;
  race: RaceId;
  /** null = l'armée ordinaire elle-même. */
  role: ShopRole | null;
  /** Rapport des budgets, pour étalonner. */
  ratio: number;
  fights: number;
  level: number;
}
export interface Value {
  age: AgeId;
  race: RaceId;
  role: ShopRole | null;
  margin: number;
  error: number;
  seconds: number;
  value: number;
}

function measure(j: Job): { margin: number; error: number; seconds: number } {
  const big = j.role === 'giant' || j.role === 'champion';
  const budget = big ? 40 : 24;
  const margins: number[] = [];
  const seconds: number[] = [];
  // À l'étalonnage, chaque race s'affronte elle-même : seul le budget compte.
  const foes = j.ratio === 1 ? RACE_IDS : [j.race];
  for (const foe of foes) {
    for (let i = 0; i < j.fights; i++) {
      const c = clash(
        j.age,
        { race: j.race, budget: budget * j.ratio, mix: j.role ? blend(USUAL, j.role, SHARE) : USUAL, level: j.level },
        { race: foe, budget, mix: USUAL, level: j.level }, 1000 * j.age + 17 * i + 3,
      );
      margins.push(c.margin);
      seconds.push(c.seconds);
    }
  }
  return { ...summary(margins), margin: summary(margins).mean, seconds: summary(seconds).mean };
}

/** Rapport des budgets que traduit une marge, d'après l'étalonnage. */
function toRatio(curve: readonly (readonly [number, number])[], margin: number): number {
  const first = curve[0]!;
  const last = curve.at(-1)!;
  if (margin <= first[1]) return first[0];
  if (margin >= last[1]) return last[0];
  for (let i = 1; i < curve.length; i++) {
    const [r1, m1] = curve[i]!;
    if (margin > m1) continue;
    const [r0, m0] = curve[i - 1]!;
    return r0 + ((r1 - r0) * (margin - m0)) / Math.max(1e-6, m1 - m0);
  }
  return last[0];
}

export async function survey(o: { ages: AgeId[]; races: RaceId[]; roles: ShopRole[]; fights: number; level: number; workers: number }): Promise<Value[]> {
  const RATIOS = [0.55, 0.7, 0.85, 1.18, 1.43, 1.8];
  const gauge: Job[] = RATIOS.flatMap((ratio) => RACE_IDS.flatMap((race) => ([1, 4] as AgeId[]).map((age) => ({ age, race, role: null, ratio, fights: o.fights, level: o.level }))));
  const jobs: Job[] = o.ages.flatMap((age) => o.races.flatMap((race) => [null, ...o.roles].map((role) => ({ age, race, role, ratio: 1, fights: o.fights, level: o.level }))));
  const out = await spread<Job, ReturnType<typeof measure>>(import.meta.url, [...gauge, ...jobs], o.workers);
  const curve: [number, number][] = RATIOS.map((r) => {
    const mine = out.filter((_, i) => i < gauge.length && gauge[i]!.ratio === r);
    return [r, mine.reduce((n, x) => n + x.margin, 0) / mine.length];
  });
  curve.push([1, 0]);
  curve.sort((a, b) => a[0] - b[0]);
  return jobs.map((j, i) => {
    const m = out[gauge.length + i]!;
    const ratio = toRatio(curve, m.margin);
    return { age: j.age, race: j.race, role: j.role, ...m, value: j.role ? Math.max(0.05, (ratio - (1 - SHARE)) / SHARE) : ratio };
  });
}

async function main(): Promise<void> {
  const o = parseArgs({ options: {
    ages: { type: 'string', default: '0,1,2,3,4,5' }, races: { type: 'string', default: RACE_IDS.join(',') }, roles: { type: 'string', default: SHOP_ROLES.join(',') },
    fights: { type: 'string', default: '8' }, level: { type: 'string', default: '1' }, workers: { type: 'string', default: '2' }, json: { type: 'string' },
  } }).values;
  const ages = o.ages.split(',').map(Number) as AgeId[];
  const races = o.races.split(',') as RaceId[];
  const roles = o.roles.split(',') as ShopRole[];
  const list = await survey({ ages, races, roles, fights: Number(o.fights), level: Number(o.level), workers: Number(o.workers) });
  if (o.json) writeFileSync(o.json, JSON.stringify(list));
  const at = (age: AgeId, race: RaceId, role: ShopRole | null): Value => list.find((v) => v.age === age && v.race === race && v.role === role)!;
  const cell = (n: number): string => n.toFixed(2).padStart(6);
  const avg = (l: Value[]): number => l.reduce((n, v) => n + v.value, 0) / Math.max(1, l.length);
  console.log(`Valeur par pièce au milieu d'une armée ordinaire (1 = moyenne), niveau ${o.level}\n${''.padEnd(24)}${ages.map((a) => `âge ${a + 1}`.padStart(6)).join('')}   moy.`);
  for (const race of races) {
    console.log(`${RACES[race].name.fr.padEnd(24)}${ages.map((a) => cell(at(a, race, null).value)).join('')} ${cell(avg(list.filter((v) => v.race === race && !v.role)))}`);
    for (const role of roles) console.log(`  ${role.padEnd(22)}${ages.map((a) => cell(at(a, race, role).value)).join('')} ${cell(avg(list.filter((v) => v.race === race && v.role === role)))}`);
  }
  console.log('Toutes races');
  for (const role of roles) console.log(`  ${role.padEnd(22)}${ages.map((a) => cell(avg(list.filter((v) => v.age === a && v.role === role)))).join('')} ${cell(avg(list.filter((v) => v.role === role)))}`);
  const usual = list.filter((v) => !v.role);
  console.log(`Un combat ordinaire dure ${(usual.reduce((n, v) => n + v.seconds, 0) / usual.length).toFixed(1)} s · erreur type sur une marge ${(list.reduce((n, v) => n + v.error, 0) / list.length).toFixed(2)}`);
}

await stage<Job, ReturnType<typeof measure>>(main, measure);
