import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { AGES, createMatch, GATE_OFFSET, OUTPOST_RADIUS, RACE_IDS, spawnUnit, TURRET_TYPES, wallHpAt, type AgeId, type MatchConfig } from '../../src/sim/index';
import { blobs, contentBounds, findCloth, floodDark, footprint, poleEdge, soften, thicken, type Raster } from '../../src/render/bases/analyse';
import { barrelOf, plainSite, RIGHT_EDGE, SITES } from '../../src/render/bases/data';
import { Bits } from '../../src/render/bases/bits';
import { domeLevel } from '../../src/render/bases/dome';
import { toScreen } from '../../src/render/bases/frame';
import { Accordion, BANDS, foldAway, pop, Spring, springUp, toward, UNFOLD } from '../../src/render/bases/motion';
import { eraOf, presence, teamColor } from '../../src/render/bases/outpost';
import { shelve } from '../../src/render/bases/paper';
import { crossings, wallAge } from '../../src/render/bases/wall';

const match = (perTeam = 1, age: AgeId = 0) => {
  const config: MatchConfig = {
    mode: 'skirmish', seed: 3, pace: 'normal', map: 'canyon', mutators: [], startAge: age, maxAge: 5, missionId: null,
    players: ([0, 1] as const).flatMap((team) => Array.from({ length: perTeam }, (_, slot) => ({
      name: `J${team}${slot}`, title: '', team, slot, race: 'humans' as const, color: team * 3 + slot, controller: { kind: 'human' as const },
    }))),
  };
  return createMatch(config);
};

/** Image vide, puis des rectangles pleins : [x, y, l, h, gris]. */
const raster = (w: number, h: number, rects: readonly (readonly [number, number, number, number, number])[]): Raster => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (const [x, y, rw, rh, v] of rects) for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) data.set([v, v, v, 255], (j * w + i) * 4);
  return { data, w, h };
};

describe('morceaux en vol', () => {
  it('ne gardent jamais une image qu’on va détruire, même au repos dans la réserve', () => {
    const bits = new Bits(8);
    const [chip, other, scrap] = [new Texture(), new Texture(), new Texture()];
    bits.add(chip, { x: 0, z: 100, life: 2 });
    bits.add(other, { x: 0, z: 100, life: 2 });
    bits.add(chip, { x: 0, z: 100, life: 0.1 });
    // Le troisième a fini son vol, mais son image reste accrochée à lui jusqu'au prochain lancer.
    bits.update(0.2);
    bits.swap([chip], scrap, 0.7);
    expect(bits.node.children.map((s) => (s as unknown as { texture: Texture }).texture)).toEqual([scrap, other, scrap]);
  });
});

describe('relevés sur les images', () => {
  it('trouve le sol même si des poussières traînent en dessous', () => {
    const b = contentBounds(raster(100, 80, [[10, 5, 70, 55, 120], [40, 70, 3, 2, 120]]));
    expect(b).toEqual({ left: 10, right: 80, top: 5, ground: 60 });
  });

  it('sépare les taches et mesure leur cadre', () => {
    const mask = new Uint8Array(40 * 20);
    for (const [x, y] of [[2, 2], [3, 2], [3, 3], [30, 10]] as const) mask[y * 40 + x] = 1;
    expect(blobs(mask, 40, 20)).toEqual([{ x: 2, y: 2, w: 2, h: 2, area: 3 }, { x: 30, y: 10, w: 1, h: 1, area: 1 }]);
  });

  it('épaissit un masque sans déborder de l’image', () => {
    const mask = new Uint8Array(10 * 10);
    mask[0] = 1;
    const out = thicken(mask, 10, 10, 2);
    expect(out.reduce((a, b) => a + b, 0)).toBe(9);
    expect(out[2 * 10 + 2]).toBe(1);
    expect(out[3 * 10]).toBe(0);
  });

  it('distingue drapeau et bannière, et trouve le côté de la hampe', () => {
    const cloth = raster(200, 120, [[40, 10, 50, 24, 220], [150, 40, 16, 50, 220]]);
    const right = raster(200, 120, [[35, 8, 5, 80, 60], [40, 10, 50, 24, 220], [150, 40, 16, 50, 220]]);
    const left = raster(200, 120, [[90, 8, 5, 80, 60], [40, 10, 50, 24, 220], [150, 40, 16, 50, 220]]);
    const found = findCloth(cloth, right, 100);
    expect(found.map((c) => c.kind)).toEqual(['flag', 'banner']);
    expect(found[0]!.side).toBe(1);
    expect(findCloth(cloth, left, 100)[0]!.side).toBe(-1);
  });

  it('suit une hampe droite malgré les attaches et le bas du tissu', () => {
    const w = 60;
    const mask = new Uint8Array(w * 30);
    for (let y = 0; y < 30; y++) for (let x = y < 20 ? 10 : 10 + (y - 20) * 4; x < 55; x++) mask[y * w + x] = 1;
    for (const y of [1, 2, 17, 18]) for (let x = 4; x < 10; x++) mask[y * w + x] = 1;
    const edge = poleEdge(mask, w, 30, 1);
    for (const y of [0, 10, 25]) expect(Math.abs(edge(y) - 10)).toBeLessThan(1.5);
  });

  it('remplit une fenêtre sombre et rien d’autre', () => {
    const px = raster(80, 80, [[0, 0, 80, 80, 150], [30, 30, 10, 20, 30]]);
    expect(floodDark(px, 35, 40, 30)).toHaveLength(200);
    expect(floodDark(px, 10, 10, 30)).toHaveLength(0);
  });

  it('garde la moyenne en floutant, et résume la silhouette', () => {
    const src = new Float32Array(400);
    src[10 * 20 + 10] = 1;
    expect(soften(src, 20, 20, 2).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
    const f = footprint(raster(32, 16, [[0, 0, 16, 16, 90]]), 8);
    expect([...f.solid]).toEqual([1, 1, 0, 0, 1, 1, 0, 0]);
  });
});

describe('relevés écrits à la main', () => {
  it('couvre les 24 bâtiments, porte dans le dessin et devant la porte de la simulation', () => {
    expect(RIGHT_EDGE).toBe(GATE_OFFSET + 30);
    for (const race of RACE_IDS) for (const a of AGES) {
      const site = SITES[`${race}_${a.id}`];
      expect(site, `${race}_${a.id}`).toBeDefined();
      for (const { rows } of [site!.door, plainSite(race, a.id).door]) {
        expect(rows.length).toBeGreaterThan(1);
        rows.forEach(([z, l, r], i) => {
          expect(l).toBeLessThan(r);
          expect(r).toBeLessThanOrEqual(RIGHT_EDGE);
          if (i) expect(z).toBeGreaterThan(rows[i - 1]![0]);
        });
      }
    }
  });

  it('place la bouche de chaque tourelle devant son axe', () => {
    for (const t of TURRET_TYPES) for (const a of AGES) {
      const [, axisX, , tipX, tipZ] = barrelOf(t, a.id);
      expect(tipX).toBeGreaterThan(axisX + 40);
      expect(tipZ).toBeGreaterThan(0);
      expect(tipZ).toBeLessThan(128);
    }
  });
});

describe('dôme', () => {
  it('couvre toute base sous un champ de force, puis suit son bouclier', () => {
    const { base } = match().players[1]!;
    expect(domeLevel(base)).toBe(0);
    base.portal = { line: 0, field: true };
    expect(domeLevel(base)).toBe(1);
    delete base.portal;
    base.maxShield = 400;
    base.shield = 100;
    expect(domeLevel(base)).toBe(0.25);
  });
});

describe('mouvements', () => {
  it('dépasse son but puis s’y arrête exactement', () => {
    expect(pop(0)).toBe(0);
    expect(pop(1)).toBe(1);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => pop(i / 50)))).toBeGreaterThan(1.05);
    expect(toward(0, 1, 0.3)).toBeCloseTo(0.3);
    expect(toward(0.9, 1, 0.3)).toBe(1);
  });

  it('un ressort revient au repos, même avec des images lentes', () => {
    for (const dt of [1 / 240, 1 / 60, 0.1, 0.25]) {
      const s = new Spring(420, 11, 90);
      s.kick(-900);
      for (let t = 0; t < 4; t += dt) {
        s.step(dt);
        expect(Math.abs(s.x)).toBeLessThanOrEqual(90);
      }
      expect(s.still).toBe(true);
    }
  });

  it('plie le bâtiment à plat, puis le déplie en entier', () => {
    const strips = [new Accordion(), new Accordion(), new Accordion()];
    const height = (): number[] => strips.map((a) => {
      a.update(100);
      return a.height[BANDS]!;
    });
    expect(height()).toEqual([600, 600, 600]);
    foldAway(strips, 1);
    for (const h of height()) expect(h).toBeLessThan(40);
    expect(springUp(strips, 0.3)).toBe(true);
    // La lame du milieu part la première.
    const mid = height();
    expect(mid[1]).toBeGreaterThan(mid[0]!);
    expect(mid[0]).toBeGreaterThan(mid[2]!);
    expect(springUp(strips, UNFOLD)).toBe(false);
    expect(height()).toEqual([600, 600, 600]);
  });

  it('range les pièces sans qu’elles se touchent', () => {
    const sizes = Array.from({ length: 40 }, (_, i) => [10 + ((i * 37) % 60), 8 + ((i * 23) % 40)] as const);
    const { slots, height } = shelve(sizes, 256, 3);
    slots.forEach((a, i) => {
      expect(a.x + a.w).toBeLessThanOrEqual(256);
      expect(a.y + a.h).toBeLessThanOrEqual(height);
      slots.forEach((b, j) => {
        if (i < j) expect(a.x + a.w + 3 <= b.x || b.x + b.w + 3 <= a.x || a.y + a.h + 3 <= b.y || b.y + b.h + 3 <= a.y).toBe(true);
      });
    });
  });
});

describe('lecture de la partie', () => {
  it('retrouve l’âge auquel un mur a été construit', () => {
    const s = match(1, 3);
    const p = s.players[0]!;
    for (const level of [1, 2, 3]) for (const age of [0, 1, 2, 3] as const) {
      const hp = wallHpAt({ ...p, age }, level);
      p.base.wall = { level, hp, maxHp: hp };
      expect(wallAge(p)).toBe(age);
    }
  });

  it('n’ouvre que les pans franchis par un ami', () => {
    const s = match();
    const p = s.players[0]!;
    const x = p.base.gate + 78;
    expect(crossings(s, 0, x)).toEqual([false, false, false, false]);
    spawnUnit(s, p, 'humans_0_melee', { x, y: 84, act: 'walk' });
    spawnUnit(s, s.players[1]!, 'humans_0_melee', { x, y: 8, act: 'walk' });
    expect(crossings(s, 0, x)).toEqual([false, false, true, false]);
  });

  it('change d’époque et de couleur avec les joueurs', () => {
    const s = match(2);
    expect(eraOf(s)).toBe(0);
    s.players[3]!.age = 2;
    expect(eraOf(s)).toBe(1);
    s.players[0]!.age = 4;
    expect(eraOf(s)).toBe(2);
    expect(teamColor(s, 0)).toBe('#17a3b8');
    expect(teamColor(match(), 1)).toBe('#ff4b2e');
  });

  it('compte les camps présents autour de l’avant-poste', () => {
    const s = match();
    const { x } = s.outposts[0]!;
    expect(presence(s, x)).toEqual([false, false]);
    spawnUnit(s, s.players[0]!, 'humans_0_melee', { x: x - 50, y: 60, act: 'walk' });
    spawnUnit(s, s.players[1]!, 'humans_0_melee', { x: x + OUTPOST_RADIUS + 60, y: 60, act: 'walk' });
    expect(presence(s, x)).toEqual([true, false]);
    spawnUnit(s, s.players[1]!, 'humans_0_melee', { x: x + OUTPOST_RADIUS + 10, y: 65, act: 'walk' });
    expect(presence(s, x)).toEqual([true, true]);
  });

  it('calcule la place à l’écran en remontant les parents', () => {
    type Node = Parameters<typeof toScreen>[0];
    const node = (x: number, k: number, parent: Node | null): Node => ({ position: { x }, scale: { x: k }, parent }) as unknown as Node;
    const p = toScreen(node(0, 1, node(-200, 0.5, null)), 1000);
    expect([p.x, p.k]).toEqual([300, 0.5]);
  });
});
