import { describe, expect, it } from 'vitest';
import { Camera, MAX_ZOOM, minZoomFor } from '../../src/render/world/camera';
import { DEPTH_SCALE, doorstep, groundY } from '../../src/render/contracts';
import { LANE_DEPTH } from '../../src/sim/constants';
import { baseCenter, gateOf, worldWidth, type MatchConfig, type Team } from '../../src/sim/index';

const FRAME = 1 / 60;
const make = (world = 3860, w = 1920, h = 1080): Camera => {
  const c = new Camera(world);
  c.still = true;
  c.resize(w, h);
  return c;
};
const settle = (c: Camera, seconds = 3): void => {
  for (let i = 0; i < seconds * 60; i++) c.update(FRAME);
};

describe('caméra : repères', () => {
  it('fait correspondre un px-monde et un pixel au zoom 1 sur un écran de 1080 px de haut', () => {
    const c = make();
    expect(c.scale).toBeCloseTo(1);
    expect(c.span).toBeCloseTo(1920);
  });

  it('garde le même cadrage quelle que soit la définition', () => {
    const a = make(3860, 1920, 1080);
    const b = make(3860, 1280, 720);
    expect(b.span).toBeCloseTo(a.span);
    expect(b.horizon / 720).toBeCloseTo(a.horizon / 1080);
  });

  it('inverse exactement écran et monde à tous les zooms, secousse comprise', () => {
    const c = make(5460);
    c.still = false;
    for (const zoom of [0.4, 0.8, 1, 1.35, 1.7]) {
      c.zoom = zoom;
      c.x = 2100;
      c.shake(1);
      c.kick(1, 1);
      for (let i = 0; i < 5; i++) c.update(FRAME);
      for (const [x, y] of [[1800, 0], [2100, 65], [2333, 130]] as const) {
        const s = c.toScreen(x, y, 0);
        const back = c.toWorld(s.x, s.y);
        expect(back.x).toBeCloseTo(x, 6);
        expect(back.y).toBeCloseTo(y, 6);
      }
    }
  });

  it('montre toute la base d\'un joueur depuis sa porte, à toutes les places d\'une équipe', () => {
    for (const size of [1, 2, 3]) {
      const players = ([0, 1] as Team[]).flatMap((team) => Array.from({ length: size }, (_, slot) => ({ team, slot }))) as MatchConfig['players'];
      const c = make(worldWidth({ players }));
      for (const p of players) {
        c.moveTo(doorstep(gateOf({ players }, p), p.team), true);
        // Une façade fait un peu moins de 700 px-monde de large.
        expect(Math.abs(baseCenter({ players }, p) - c.x) + 350, `${size} contre ${size}, camp ${p.team}, place ${p.slot}`).toBeLessThan(c.span / 2);
      }
    }
  });

  it('monte à l\'écran de la hauteur demandée', () => {
    const c = make();
    c.zoom = 1.5;
    expect(c.toScreen(0, 40, 0).y - c.toScreen(0, 40, 100).y).toBeCloseTo(100 * c.scale);
    expect(c.toScreen(0, 40, 0).y - c.toScreen(0, 0, 0).y).toBeCloseTo(groundY(40) * c.scale);
  });

  it('laisse la place de l\'interface sous le couloir, à tous les zooms et dans toutes les fenêtres', () => {
    for (const [w, h] of [[1920, 1080], [1280, 720], [2560, 1080], [1024, 768], [3840, 2160]] as const) {
      const c = make(3860, w, h);
      for (const zoom of [0.45, 0.7, 1, MAX_ZOOM]) {
        c.zoom = zoom;
        const front = c.toScreen(c.x, LANE_DEPTH, 0).y;
        expect(front).toBeLessThan(h * 0.79);
        expect(front).toBeGreaterThan(h * 0.66);
        // Un humain au fond du couloir reste sous les étiquettes du haut.
        expect(c.toScreen(c.x, 0, 125).y).toBeGreaterThan(h * 0.1);
        expect(c.toScreen(c.x, LANE_DEPTH, 0).y - c.toScreen(c.x, 0, 0).y).toBeCloseTo(LANE_DEPTH * DEPTH_SCALE * c.scale);
      }
    }
  });
});

describe('caméra : mouvements', () => {
  it('garde le point sous le curseur pendant tout le zoom', () => {
    const c = make(7060);
    c.x = 3500;
    const sx = 1400;
    const before = c.toWorld(sx, 500).x;
    c.zoomBy(1.5, sx);
    for (let i = 0; i < 90; i++) {
      c.update(FRAME);
      expect(c.toWorld(sx, 500).x).toBeCloseTo(before, 4);
    }
    expect(c.zoom).toBeCloseTo(1.5, 3);
  });

  it('respecte les limites de zoom et les bords du terrain', () => {
    const c = make(3860);
    c.zoomBy(100, 960);
    settle(c);
    expect(c.zoom).toBeCloseTo(MAX_ZOOM);
    c.moveTo(-5000);
    settle(c);
    expect(c.x - c.span / 2).toBeGreaterThan(-100);
    c.zoomBy(0.0001, 960);
    settle(c);
    expect(c.zoom).toBeCloseTo(minZoomFor(3860));
    // Terrain plus étroit que l'image : il est centré.
    expect(c.x).toBeCloseTo(1930);
  });

  it('voyage en douceur vers un point et l\'atteint', () => {
    const c = make(7060);
    c.x = 1200;
    c.moveTo(5000);
    c.update(FRAME);
    expect(c.x).toBeLessThan(1400);
    settle(c);
    expect(c.x).toBeCloseTo(5000, 0);
  });

  it('prend son temps quand elle montre quelque chose', () => {
    const c = make(7060);
    c.x = 1200;
    c.travel(6000);
    settle(c, 0.5);
    expect(c.x).toBeLessThan(5200);
    settle(c, 4);
    expect(c.x).toBeCloseTo(6000, -1);
    // Le joueur garde la main : le moindre geste interrompt le voyage.
    c.travel(1200);
    settle(c, 0.2);
    c.pan(1);
    const at = c.x;
    settle(c, 0.3);
    expect(Math.abs(c.x - at)).toBeLessThan(5);
  });

  it('prolonge un geste rapide par un court élan, puis s\'arrête', () => {
    const c = make(7060);
    c.x = 2000;
    let pushed = 0;
    for (let i = 0; i < 12; i++) {
      c.pan(20);
      pushed += 20;
      c.update(FRAME);
    }
    settle(c);
    expect(c.x).toBeGreaterThan(2000 + pushed + 30);
    expect(c.x).toBeLessThan(2000 + pushed + 400);
    const rest = c.x;
    settle(c, 1);
    expect(c.x).toBeCloseTo(rest, 3);
  });

  it('revient exactement en place après une secousse, et ne bouge pas si le réglage est à zéro', () => {
    const c = make();
    c.still = false;
    c.shakeGain = 0;
    c.update(FRAME);
    c.shake(1);
    c.kick(1, 1);
    const quiet = Math.abs(c.offX) + Math.abs(c.offY);
    c.update(FRAME);
    expect(Math.abs(c.offX) + Math.abs(c.offY)).toBeLessThan(quiet + 1);
    c.shakeGain = 1;
    c.shake(1);
    c.kick(1, 1);
    let most = 0;
    for (let i = 0; i < 20; i++) {
      c.update(FRAME);
      most = Math.max(most, Math.hypot(c.offX, c.offY));
    }
    expect(most).toBeGreaterThan(8);
    settle(c, 2);
    expect(Math.hypot(c.offX, c.offY)).toBeLessThan(5);
    expect(c.scale).toBeCloseTo(1);
  });

  it('tremble moins sous une pluie continue de petites explosions que pour une seule grosse', () => {
    const c = make();
    c.still = false;
    const peak = (seconds: number, hit: (i: number) => void): number => {
      let most = 0;
      for (let i = 0; i < seconds * 60; i++) {
        hit(i);
        c.update(FRAME);
        most = Math.max(most, Math.hypot(c.offX, c.offY));
      }
      return most;
    };
    const big = peak(0.5, (i) => i === 0 && c.shake(1));
    settle(c, 6);
    for (let i = 0; i < 240; i++) {
      if (i % 5 === 0) c.shake(0.3);
      c.update(FRAME);
    }
    const rain = peak(1, (i) => i % 5 === 0 && c.shake(0.3));
    expect(rain).toBeLessThan(big * 0.4);
  });

  it('reste immobile quand les mouvements réduits sont demandés', () => {
    const c = make();
    c.shake(1);
    c.kick(1, 1);
    settle(c, 0.5);
    expect(c.offX).toBe(0);
    expect(c.offY).toBe(0);
  });

  it('supporte une image très lente sans diverger', () => {
    const c = make();
    c.still = false;
    c.kick(1, 1);
    for (let i = 0; i < 10; i++) c.update(0.1);
    expect(Math.abs(c.offX)).toBeLessThan(20);
    expect(Number.isFinite(c.scale)).toBe(true);
  });
});
