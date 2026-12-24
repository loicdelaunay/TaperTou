import { describe, expect, it } from 'vitest';
import { BREATH_MS, Billboard, ON_STAGE_MS } from '../../src/ui/hud/billboard';

const bill = (item: string, prio = 10, patience = 5000, key = item): { item: string; key: string; prio: number; patience: number } => ({ item, key, prio, patience });

/** Fait vivre l'affichage toutes les 100 ms et note ce qui passe, avec sa durée. */
function run(b: Billboard<string>, from: number, to: number): { item: string; ms: number }[] {
  const seen: { item: string; ms: number }[] = [];
  let last: string | null = null;
  for (let t = from; t < to; t += 100) {
    const now = b.tick(t);
    if (now !== null) {
      if (now === last) seen.at(-1)!.ms += 100;
      else seen.push({ item: now, ms: 100 });
    }
    last = now;
  }
  return seen;
}

describe('grandes annonces', () => {
  it('passent une par une, jamais plus de deux secondes, la plus importante d\'abord', () => {
    const b = new Billboard<string>();
    b.push(bill('vague', 10), 0);
    b.push(bill('boss', 80), 0);
    b.push(bill('âge', 50), 0);
    const seen = run(b, 0, 12_000);
    expect(seen.map((s) => s.item)).toEqual(['boss', 'âge', 'vague']);
    for (const s of seen) expect(s.ms).toBeLessThanOrEqual(ON_STAGE_MS);
  });

  it('ne se coupent pas la parole : une urgence attend au plus la fin de celle qui passe', () => {
    const b = new Billboard<string>();
    b.push(bill('âge', 50), 0);
    expect(b.tick(0)).toBe('âge');
    b.push(bill('base tombée', 95), 300);
    expect(b.tick(400)).toBe('âge');
    expect(b.tick(ON_STAGE_MS)).toBeNull();
    expect(b.tick(ON_STAGE_MS + BREATH_MS)).toBe('base tombée');
  });

  it('jettent les nouvelles périmées et ne se répètent pas', () => {
    const b = new Billboard<string>();
    b.push(bill('longue', 90), 0);
    b.tick(0);
    b.push(bill('fraîche', 10, 9000), 100);
    b.push(bill('pressée', 20, 1000), 100);
    b.push(bill('vague 2', 5, 9000, 'vague'), 200);
    b.push(bill('vague 3', 5, 9000, 'vague'), 300);
    expect(run(b, 0, 12_000).map((s) => s.item)).toEqual(['longue', 'fraîche', 'vague 3']);
  });

  it('libèrent la vue d\'un clic', () => {
    const b = new Billboard<string>();
    b.push(bill('âge'), 0);
    b.tick(0);
    b.skip(500);
    expect(b.tick(500)).toBeNull();
  });

  it('à importance égale, gardent l\'ordre d\'arrivée', () => {
    const b = new Billboard<string>();
    for (const x of ['a', 'b', 'c']) b.push(bill(x, 10, 20_000), 0);
    expect(run(b, 0, 9000).map((s) => s.item)).toEqual(['a', 'b', 'c']);
  });
});
