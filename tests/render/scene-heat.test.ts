import { describe, expect, it } from 'vitest';
import { Heat } from '../../src/render/world/heat';
import { Tempo } from '../../src/render/world/tempo';

const run = (h: Heat, seconds: number): void => {
  for (let i = 0; i < seconds * 60; i++) h.update(1 / 60);
};

describe('carte des combats', () => {
  it('ne signale rien quand tout est calme', () => {
    const h = new Heat(3860);
    expect(h.hottest()).toBeNull();
    h.add(1000, 0.2);
    h.update(1 / 60);
    expect(h.hottest()).toBeNull();
  });

  it('trouve le combat principal et l\'oublie quand il s\'éteint', () => {
    const h = new Heat(7060);
    for (let i = 0; i < 12; i++) h.add(2000 + (i % 5) * 40, 0.5);
    for (let i = 0; i < 5; i++) h.add(5200, 0.5);
    h.update(1 / 60);
    const top = h.hottest();
    expect(top).not.toBeNull();
    expect(Math.abs(top!.x - 2080)).toBeLessThan(60);
    run(h, 6);
    expect(h.hottest()).toBeNull();
  });

  it('préfère le combat déjà suivi à chaleur presque égale', () => {
    const h = new Heat(7060);
    for (let i = 0; i < 10; i++) h.add(1500, 0.5);
    for (let i = 0; i < 11; i++) h.add(5000, 0.5);
    h.update(1 / 60);
    expect(h.hottest()!.x).toBeGreaterThan(4800);
    expect(h.hottest((x) => (Math.abs(x - 1500) < 300 ? 1.4 : 1))!.x).toBeLessThan(1700);
  });

  it('reste dans les bornes aux deux bouts du terrain', () => {
    const h = new Heat(3860);
    h.add(-500, 3);
    h.add(99999, 3);
    run(h, 0.5);
    expect(h.at(-10)).toBe(0);
    expect(h.at(0)).toBeGreaterThan(0);
    expect(h.at(3860)).toBeGreaterThan(0);
    expect(h.hottest()!.x).toBeLessThanOrEqual(3860);
  });
});

describe('vitesse de la partie', () => {
  /** Joue une seconde et demie à 60 images par seconde, avec un tick toutes les 50 ms de jeu. */
  const play = (t: Tempo, speed: number, seconds = 1.5): void => {
    let acc = 0;
    for (let i = 0; i < seconds * 60; i++) {
      for (acc += speed / 60; acc >= 0.05; acc -= 0.05) t.tick();
      t.update(1 / 60);
    }
  };

  it('reconnaît les vitesses du jeu et reste à 1 en pause', () => {
    const t = new Tempo();
    for (const speed of [1, 2, 4, 8, 0.5, 1]) {
      play(t, speed);
      expect(t.value).toBe(speed);
    }
    play(t, 0);
    expect(t.value).toBe(1);
  });

  it('ne tremble pas quand les ticks arrivent un peu irrégulièrement', () => {
    const t = new Tempo();
    for (let i = 0; i < 300; i++) {
      if (i % 3 === (i % 7 === 0 ? 1 : 0)) t.tick();
      expect(t.update(1 / 60)).toBe(1);
    }
  });
});
