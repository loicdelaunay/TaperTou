/** Lance quelques parties IA contre IA et résume durée, âges, pertes. Usage : tsx tools/balance/quick.ts [n] */
import { createMatch, hashState, step, TICK_RATE, type MatchConfig, type RaceId } from '../../src/sim/index';

const n = Number(process.argv[2] ?? 4);
const races: RaceId[] = ['humans', 'reptiles', 'machines', 'undead'];
for (let i = 0; i < n; i++) {
  const a = races[i % 4]!;
  const b = races[(i * 3 + 1) % 4]!;
  const cfg: MatchConfig = {
    mode: 'skirmish', seed: 1000 + i, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null,
    players: [a, b].map((race, k) => ({
      name: `IA ${k}`, title: '', team: k as 0 | 1, slot: 0, race, color: k * 3,
      controller: { kind: 'ai', difficulty: 'normal', personality: 'balanced' },
    })),
  };
  const s = createMatch(cfg);
  const t0 = performance.now();
  let maxUnits = 0;
  const seen: Record<string, number> = {};
  while (s.winner === null && s.tick < 45 * 60 * TICK_RATE) {
    for (const e of step(s)) seen[e.k] = (seen[e.k] ?? 0) + 1;
    maxUnits = Math.max(maxUnits, s.units.length);
  }
  const ms = performance.now() - t0;
  const min = (t: number): string => (t < 0 ? '-' : (t / TICK_RATE / 60).toFixed(1));
  console.log(
    `${a} vs ${b}: gagnant=${s.winner} durée=${min(s.tick)}min ${(ms / s.tick).toFixed(3)}ms/tick unités max=${maxUnits} hash=${hashState(s).toString(16)}`,
    '\n  âges', s.players.map((p) => p.stats.ageAt.map(min).join(' ')).join(' | '),
    '\n  bilan', s.players.map((p) => `prod ${p.stats.trained} kills ${p.stats.kills} or ${Math.round(p.stats.goldEarned)} crit ${p.stats.crits} ricochets ${p.stats.ricochets} parades ${p.stats.parries}`).join(' | '),
    '\n  événements', JSON.stringify(seen),
  );
}
