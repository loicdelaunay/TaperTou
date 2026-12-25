import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/app/store';
import { Pace, STEPS } from '../../src/render/world/pace';
import { battleResolution } from '../../src/render/world/quality';

/** Une machine : la carte graphique paie au pixel, le processeur non, et l'écran n'affiche qu'à ses propres battements. */
interface Machine {
  gpu: number;
  cpu: number;
  beat?: number;
}
const frameOf = ({ gpu, cpu, beat = 1000 / 60 }: Machine, ease: number): number => Math.ceil(Math.max(cpu, gpu * ease * ease) / beat - 1e-6) * beat;

/** Fait tourner la machine, et rend chaque changement de cran : [seconde, cran]. */
function run(p: Pace, m: Machine, seconds: number): [number, number][] {
  const log: [number, number][] = [];
  for (let t = 0; t < seconds * 1000;) {
    const ms = frameOf(m, p.ease);
    t += ms;
    if (p.frame(ms)) log.push([Math.round(t / 1000), p.ease]);
  }
  return log;
}

describe('résolution automatique', () => {
  let p: Pace;
  beforeEach(() => {
    p = new Pace(0);
    p.reset();
  });

  it('ne touche à rien quand tout est fluide, à 50, 60 ou 120 Hz', () => {
    for (const beat of [1000 / 50, 1000 / 60, 1000 / 120]) expect(run(new Pace(0), { gpu: 6, cpu: 4, beat }, 120)).toEqual([]);
  });

  it('baisse jusqu’à ce que la carte graphique suive, et s’y tient', () => {
    const log = run(p, { gpu: 30, cpu: 5 }, 25);
    expect(frameOf({ gpu: 30, cpu: 5 }, p.ease)).toBeLessThan(17);
    expect(log.length).toBeLessThanOrEqual(4);
    expect(log[0]![0]).toBeLessThanOrEqual(6);
  });

  it('retente de remonter, de plus en plus rarement', () => {
    const log = run(p, { gpu: 30, cpu: 5 }, 600);
    const ups = log.filter(([, ease], i) => i > 0 && ease > log[i - 1]![1]);
    expect(ups.length).toBeGreaterThan(0);
    expect(ups.length).toBeLessThanOrEqual(8);
  });

  it('retrouve toute sa netteté quand la mêlée se calme', () => {
    run(p, { gpu: 40, cpu: 5 }, 30);
    expect(p.ease).toBeLessThan(1);
    run(p, { gpu: 8, cpu: 5 }, 120);
    expect(p.ease).toBe(1);
  });

  it('ne brouille pas l’image pour rien si le processeur ou l’écran est seul en cause', () => {
    for (const m of [{ gpu: 6, cpu: 30 }, { gpu: 6, cpu: 5, beat: 1000 / 30 }]) {
      const pace = new Pace(0);
      const log = run(pace, m, 60);
      expect(pace.ease).toBe(1);
      expect(log.length).toBeLessThanOrEqual(3);
    }
  });

  it('va au plus bas si la machine est vraiment dépassée', () => {
    run(p, { gpu: 200, cpu: 5 }, 60);
    expect(p.ease).toBe(STEPS.at(-1));
  });

  it('pardonne une explosion isolée', () => {
    expect(run(p, { gpu: 8, cpu: 5 }, 10)).toEqual([]);
    for (let i = 0; i < 5; i++) expect(p.frame(80)).toBe(false);
    expect(run(p, { gpu: 8, cpu: 5 }, 10)).toEqual([]);
  });

  it('garde le cran trouvé pour la bataille suivante, et l’oublie si la qualité change', () => {
    run(p, { gpu: 200, cpu: 5 }, 60);
    expect(new Pace().ease).toBe(STEPS.at(-1));
    p.reset();
    expect(p.ease).toBe(1);
    expect(new Pace().ease).toBe(1);
  });
});

describe('résolution de la bataille', () => {
  const s = { ...DEFAULT_SETTINGS, quality: 'medium' as const };
  it('automatique : plafonnée par la qualité, puis allégée', () => {
    expect(battleResolution(s, 900, 400, 1, 3)).toBe(1.5);
    expect(battleResolution(s, 900, 400, 0.6, 3)).toBeCloseTo(0.9);
    expect(battleResolution(s, 900, 400, 0.5, 1)).toBe(0.5);
  });
  it('désactivée : exactement ce que le joueur demande, même en qualité basse', () => {
    const off = { ...s, quality: 'low' as const, autoResolution: false };
    expect(battleResolution(off, 3840, 2160, 0.5, 1)).toBe(1);
    expect(battleResolution({ ...off, resolution: 0.5 }, 900, 400, 1, 3)).toBe(1.5);
  });
});
