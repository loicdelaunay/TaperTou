import type { PlayerState } from '../types';
import { TICK_RATE } from '../constants';
import { AGES } from '../data/ages';
import { act, type Mind, purse, spare } from './mind';

/** Secondes entre deux cadeaux, et entre deux appels à l'aide. */
const GIFT_EVERY = 18;
const PING_EVERY = 45;
/** Fortunes en fantassins : en dessous de POOR un allié a du mal, au-dessus de RICH on ne sait plus quoi en faire. */
const POOR = 2.5;
const RICH = 24;

const wealth = (q: PlayerState): number => q.gold / (50 * AGES[q.age]!.costMul);

/** Entraide : de l'or pour la base qui prend l'eau ou l'allié à sec, un signal quand c'est la nôtre qui est attaquée. */
export function helpAllies(m: Mind): void {
  const { s, p, v, sc } = m;
  const mates = s.players.filter((q) => q.team === p.team && q.id !== p.id && q.alive);
  if (mates.length === 0) return;
  const alarm = sc.danger > 1.1;
  if (alarm && sc.front) {
    // Inutile d'appeler des IA : elles ont déjà vu.
    if (s.tick < (v.ping ?? 0) || !mates.some((q) => q.controller.kind === 'human')) return;
    if (act(m, { k: 'ping', x: p.base.gate, kind: 'defend' })) v.ping = s.tick + PING_EVERY * TICK_RATE;
    return;
  }
  if (!m.talent.generous || s.tick < (v.gift ?? 0)) return;
  // Pour un ami, on retrouve même l'or oublié au fond du tiroir.
  const hoard = v.drawer ?? 0;
  const chest = spare(m) + hoard;
  let to: PlayerState | null = null;
  if (alarm && wealth(sc.home) < POOR && chest > m.gold * 5) to = sc.home;
  else if (chest > m.gold * RICH) for (const q of mates) if (wealth(q) < POOR * 2 && (!to || wealth(q) < wealth(to))) to = q;
  if (!to) return;
  const amount = Math.round((chest * 0.4) / 10) * 10;
  if (!act(m, { k: 'giveGold', to: to.id, amount })) return;
  v.gift = s.tick + GIFT_EVERY * TICK_RATE;
  v.drawer = Math.max(0, hoard - amount);
  v.army = purse(m, 'army') - Math.max(0, amount - hoard);
}
