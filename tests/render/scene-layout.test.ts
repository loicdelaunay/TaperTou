import { describe, expect, it } from 'vitest';
import { arrange, lift, SLOTS, type Tag } from '../../src/render/world/overhead-layout';

const tag = (x: number, y: number, rank: number): Tag => ({ x, y, w: 50, h: 12, rank, slot: -1, still: 9 });
const GAP = 2;

/** Vrai si deux étiquettes affichées se recouvrent franchement. */
function mush(tags: Tag[]): boolean {
  const seen = tags.filter((t) => t.slot >= 0);
  for (let i = 0; i < seen.length; i++) {
    for (let j = i + 1; j < seen.length; j++) {
      const [a, b] = [seen[i]!, seen[j]!];
      const ay = a.y - lift(a, a.slot, GAP);
      const by = b.y - lift(b, b.slot, GAP);
      const high = Math.min(ay, by) - Math.max(ay - a.h, by - b.h);
      const wide = Math.min(a.x, b.x) + 25 - (Math.max(a.x, b.x) - 25);
      if (high > 0.01 && wide > 50 * 0.2) return true;
    }
  }
  return false;
}

describe('étiquettes au-dessus des têtes', () => {
  it('laisse chacun à sa place quand il y a de la place', () => {
    const tags = [tag(0, 0, 1), tag(100, 0, 2), tag(200, 5, 3)];
    arrange([...tags], GAP);
    expect(tags.map((t) => t.slot)).toEqual([0, 0, 0]);
  });

  it('sert les plus importantes d\'abord et empile les autres', () => {
    const boss = tag(0, 0, 100);
    const grunt = tag(6, 0, 1);
    arrange([grunt, boss], GAP);
    expect(boss.slot).toBe(0);
    expect(grunt.slot).toBe(1);
  });

  it('efface les moins importantes plutôt que de les superposer', () => {
    const tags = Array.from({ length: 100 }, (_, i) => tag((i * 37) % 420, (i * 13) % 60, i));
    arrange([...tags], GAP);
    expect(mush(tags)).toBe(false);
    const shown = tags.filter((t) => t.slot >= 0);
    expect(shown.length).toBeGreaterThan(20);
    expect(shown.length).toBeLessThan(100);
    expect(Math.max(...tags.map((t) => t.slot))).toBeLessThan(SLOTS);
    // La plus importante de toutes est toujours là, à sa place.
    expect(tags[99]!.slot).toBe(0);
  });

  it('garde les étiquettes en place dans une foule qui gigote', () => {
    const tags = Array.from({ length: 80 }, (_, i) => tag((i * 37) % 500, (i * 13) % 60, 10 + (i % 7)));
    arrange([...tags], GAP);
    let blinks = 0;
    for (let k = 1; k <= 50; k++) {
      const before = tags.map((t) => t.slot >= 0);
      tags.forEach((t, i) => {
        t.x += 1.5 * Math.sin(k * 0.9 + i);
        t.y += Math.sin(k * 0.7 + i * 2);
        t.rank = 10 + (i % 7) + 4 * Math.sin(k * 0.3 + i);
        t.still += 0.1;
      });
      arrange([...tags], GAP);
      blinks += tags.filter((t, i) => t.slot >= 0 !== before[i]).length;
    }
    // 5 secondes, 80 étiquettes : moins d'un changement par étiquette toutes les 8 secondes.
    expect(blinks).toBeLessThan(50);
  });

  it('laisse un boss prendre la place d\'une étiquette déjà installée', () => {
    const grunts = [tag(0, 0, 10), tag(0, -14, 10), tag(0, -28, 10)];
    arrange([...grunts], GAP);
    const boss = tag(0, 0, 100);
    arrange([...grunts, boss], GAP);
    expect(boss.slot).toBe(0);
  });

  it('ne fait pas sauter une étiquette d\'un cran à l\'autre quand rien ne change', () => {
    const tags = Array.from({ length: 40 }, (_, i) => tag((i * 31) % 300, (i * 7) % 40, i));
    arrange([...tags], GAP);
    const before = tags.map((t) => t.slot);
    arrange([...tags], GAP);
    arrange([...tags], GAP);
    const moved = tags.filter((t, i) => t.slot !== before[i]).length;
    expect(moved).toBeLessThanOrEqual(3);
  });

  it('redescend quand la place se libère', () => {
    const a = tag(0, 0, 10);
    const b = tag(5, 0, 1);
    arrange([a, b], GAP);
    expect(b.slot).toBe(1);
    a.x = 500;
    b.still = 5;
    arrange([a, b], GAP);
    expect(b.slot).toBe(0);
  });
});
