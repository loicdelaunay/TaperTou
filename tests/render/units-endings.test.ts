import { describe, expect, it } from 'vitest';
import type { Manifests, UnitSheet } from '../../src/app/assets';
import { shred } from '../../src/render/units/chunks';
import { drape, Sheet } from '../../src/render/units/drape';
import { type Cause, type Ending, endingOf, Finale } from '../../src/render/units/finale';
import { ink, Paper, paperReady } from '../../src/render/units/paper';
import { stance } from '../../src/render/units/puppeteer';
import { dice } from '../../src/render/units/random';
import { type Figure, figureOf, sheetFor } from '../../src/render/units/sheets';
import { traitsOf } from '../../src/render/units/traits';
import { Costume } from '../../src/render/units/wardrobe';
import { getUnit, UNITS } from '../../src/sim/index';

const FIGURE: Figure = { uv: { u: 0, v: 0, du: 1, dv: 1 }, cloth: null, x0: -50, x1: 60, y0: 0, y1: 130 };
const cause = (o: Partial<Cause>): Cause => ({ dir: 1, power: 0.5, type: 'slash', fx: 'sword', ...o });
const LOW = (): number => 0.1;
const HIGH = (): number => 0.99;

function costume(id: string): Costume {
  const c = new Costume(id, 120);
  c.figures = Array.from({ length: 10 }, () => FIGURE);
  return c;
}

function finale(id: string, ending: Ending, why: Cause, seed = 5): Finale {
  const def = getUnit(id);
  return new Finale({
    def, costume: costume(id), tr: traitsOf(def), size: 1, cloth: 0x22b8ff, from: stance(), props: { at: {} } as never, sheet: new Sheet(6, 8), rnd: dice(seed), crowded: false,
    shadow: true, flash: 1, ending,
  }, why);
}

describe('choix de la fin', () => {
  it.each<[string, Partial<Cause>, () => number, Ending]>([
    ['humans_2_melee', { type: 'slash', fx: 'sword' }, LOW, 'tear'],
    ['humans_2_melee', { type: 'slash', fx: 'bite' }, LOW, 'bite'],
    ['humans_2_melee', { type: 'blunt', fx: 'club', power: 0.2 }, HIGH, 'flatten'],
    ['humans_2_melee', { type: 'blunt', fx: 'hammer', power: 1.8 }, HIGH, 'crumple'],
    ['humans_2_melee', { type: 'pierce', fx: 'arrow' }, LOW, 'spin'],
    ['humans_2_melee', { type: 'explosive', fx: 'rocket' }, LOW, 'burst'],
    ['humans_2_melee', { type: 'energy', fx: 'laser' }, LOW, 'burn'],
    ['humans_2_melee', { type: 'energy', fx: 'flame' }, LOW, 'burn'],
    ['humans_2_melee', { type: 'pierce', fx: 'poison', power: 0 }, LOW, 'sag'],
    ['machines_2_melee', { type: 'blunt', fx: 'club' }, LOW, 'scatter'],
    ['machines_2_melee', { type: 'pierce', fx: 'arrow' }, LOW, 'scatter'],
    ['undead_2_melee', { type: 'blunt', fx: 'club' }, LOW, 'crumble'],
    ['humans_0_giant', { type: 'slash', fx: 'sword' }, LOW, 'collapse'],
    ['machines_2_giant', { type: 'explosive', fx: 'shell' }, LOW, 'wreck'],
    ['undead_bat', { type: 'energy', fx: 'soul', power: 0 }, LOW, 'fold'],
  ])('%s %o', (id, why, rnd, expected) => {
    expect(endingOf(getUnit(id), cause(why), rnd)).toBe(expected);
  });
});

describe('déroulement', () => {
  const ENDINGS: Ending[] = ['tear', 'bite', 'flatten', 'crumple', 'spin', 'burst', 'scatter', 'crumble', 'burn', 'sag', 'collapse', 'wreck', 'fold'];

  it.each(ENDINGS)('« %s » se termine toujours, après quelques secondes au sol', (ending) => {
    for (const id of ['humans_2_melee', 'humans_2_fast', 'humans_0_giant']) {
      for (const dt of [1 / 60, 0.1]) {
        for (const dir of [1, -1] as const) {
          const f = finale(id, ending, cause({ dir, power: 2, fx: ending === 'flatten' ? 'stomp' : 'sword' }));
          let t = 0;
          while (!f.done && t < 12) {
            f.update(dt);
            t += dt;
          }
          expect(f.done).toBe(true);
          if (ending !== 'fold') expect(t).toBeGreaterThan(2);
          expect(t).toBeLessThan(9.5);
        }
      }
    }
  });

  it('débarrasse le plancher quand on a besoin de la place', () => {
    const f = finale('undead_2_melee', 'spin', cause({ type: 'pierce', fx: 'arrow' }));
    for (let i = 0; i < 90; i++) f.update(1 / 60);
    f.hurry();
    for (let i = 0; i < 60; i++) f.update(1 / 60);
    expect(f.done).toBe(true);
  });

  it('un géant secoue le plancher à chaque étape de sa chute', () => {
    const f = finale('humans_0_giant', 'collapse', cause({}));
    let thuds = 0;
    for (let i = 0; i < 180; i++) {
      f.update(1 / 60);
      if (f.thud > 0) thuds++;
      f.thud = 0;
    }
    expect(thuds).toBe(3);
  });
});

describe('papier', () => {
  it('enregistre son lot de rendu', () => expect(paperReady()).toBe(true));

  it('range la teinte dans l’ordre rouge, vert, bleu, opacité', () => {
    expect(ink(0x112233, 1)).toBe(0xff332211);
    expect(ink(0xffffff, 0)).toBe(0x00ffffff);
  });

  it('ne reconstruit l’ordre d’envoi que si la composition change', () => {
    const [layer] = new Paper([[8, 12]]).layers;
    const rect = { u: 0, v: 0, du: 1, dv: 1 };
    const write = (quads: number): void => {
      layer!.begin(null);
      for (let i = 0; i < quads; i++) layer!.quad(rect, i, 0, 4, 4, 0, 0xffffffff);
    };
    write(2);
    expect(layer!.stale).toBe(true);
    layer!.commit();
    write(2);
    expect(layer!.stale).toBe(false);
    // Le tampon grandit tout seul.
    write(40);
    expect(layer!.stale).toBe(true);
    layer!.commit();
    expect(layer!.attributeSize).toBe(160);
    expect(layer!.indexSize).toBe(240);
  });

  it('une feuille au repos garde la forme du dessin', () => {
    const g = new Sheet(4, 6);
    drape(g, stance(), FIGURE, 1);
    expect([g.xy[0], g.xy[1]]).toEqual([-50, -130]);
    expect([g.xy.at(-2), g.xy.at(-1)!]).toEqual([60, -0]);
    for (const l of g.light) expect(l).toBeCloseTo(1, 5);
  });

  it('le liseré, en maille légère, dépasse de la même façon tout autour de la figure', () => {
    for (const [cols, rows] of [[4, 6], [6, 4], [2, 6], [4, 4], [2, 3], [5, 3]] as const) {
      const g = new Sheet(cols, rows);
      drape(g, { ...stance(), bend: 0.4, lean: 0.2 }, FIGURE, 1);
      const layer = new Paper([[1, 1]]).layers[0]!;
      layer.begin(null);
      layer.backing(g, { u: 0, v: 0, du: 1, dv: 1 }, 0xff112233, 3, -2);
      layer.commit();
      const xs = (a: ArrayLike<number>, step: number, n: number, at: number): number[] => Array.from({ length: n }, (_, i) => a[i * step + at]!);
      for (const [axis, shift] of [[0, 3], [1, -2]] as const) {
        const mine = xs(layer.f32, 7, layer.attributeSize, axis);
        const figure = xs(g.xy, 2, g.n, axis);
        expect(Math.min(...mine)).toBeCloseTo(Math.min(...figure) + shift, 3);
        expect(Math.max(...mine)).toBeCloseTo(Math.max(...figure) + shift, 3);
      }
      expect(layer.attributeSize).toBeLessThan(g.n);
      expect(Math.max(...layer.idx.subarray(0, layer.indexSize))).toBe(layer.attributeSize - 1);
    }
  });

  it('couchée vers le fond, elle garde un peu de hauteur ; de profil, aucune largeur', () => {
    const g = new Sheet(4, 6);
    drape(g, { ...stance(), fold: -Math.PI / 2 }, FIGURE, 1);
    expect(-g.xy[1]!).toBeGreaterThan(30);
    expect(-g.xy[1]!).toBeLessThan(75);
    drape(g, { ...stance(), turn: Math.PI / 2 }, FIGURE, 1);
    for (let i = 0; i < g.n; i++) expect(Math.abs(g.xy[i * 2]!)).toBeLessThan(0.01);
  });

  it('la fente du plancher cache ce qui est passé dessous', () => {
    const g = new Sheet(4, 6);
    g.crop(0.5);
    drape(g, stance(), FIGURE, 1, 65);
    let low = -1e9;
    for (let i = 0; i < g.n; i++) low = Math.max(low, g.xy[i * 2 + 1]!);
    expect(low).toBeCloseTo(0, 3);
  });

  it('ne découpe que là où il y a du papier', () => {
    const c = costume('humans_2_melee');
    const whole = shred(c, FIGURE, 1, 1, 3, 4, dice(1)).length;
    expect(whole).toBe(12);
    // Papier seulement dans la moitié gauche.
    c.mask = { at: (_f: Figure, s: number) => (s < 0.5 ? 1 : 0) } as unknown as Costume['mask'];
    const half = shred(c, FIGURE, 1, 1, 3, 4, dice(1)).length;
    expect(half).toBeLessThan(whole);
    expect(half).toBeGreaterThan(3);
  });
});

describe('planches', () => {
  const sheet = (file: string): UnitSheet => ({ file, k: 2, h: 120, frames: [], muzzle: [0, 0], face: [0, 0, 0] });

  it('prend la bonne planche, sinon une cousine de même gabarit', () => {
    const known: Manifests['units'] = { humans_0_fast: sheet('a'), humans_0_melee: sheet('b'), humans_4_ranged: sheet('c'), reptiles_2_melee: sheet('d') };
    expect(sheetFor(getUnit('humans_0_fast'), known)!.file).toBe('a');
    // Le milicien est un fantassin : surtout pas le loup, pourtant premier de la liste.
    expect(['b', 'c']).toContain(sheetFor(getUnit('humans_militia'), known)!.file);
    expect(sheetFor(getUnit('humans_3_melee'), known)!.file).toBe('c');
    expect(sheetFor(getUnit('undead_2_melee'), known)).toBeNull();
  });

  it('retourne une pose dessinée à l’envers sans la déplacer', () => {
    const f = figureOf([100, 50, 200, 240, 60, 240, 0, 0, 100, 120], 2, 1, 1000, 1000, false);
    const m = figureOf([100, 50, 200, 240, 60, 240, 0, 0, 100, 120], 2, 1, 1000, 1000, true);
    expect([m.x0, m.x1]).toEqual([-f.x1, -f.x0]);
    expect(m.uv.u).toBeCloseTo(f.uv.u + f.uv.du);
    expect(m.uv.du).toBeCloseTo(-f.uv.du);
    expect(m.cloth!.du).toBeLessThan(0);
    expect([m.y0, m.y1]).toEqual([f.y0, f.y1]);
  });

  it('connaît une démarche pour chaque unité', () => {
    for (const def of Object.values(UNITS)) {
      const t = traitsOf(def);
      expect(t.step).toBeGreaterThan(10);
      expect(t.h).toBeGreaterThan(50);
      expect(def.speed / t.step).toBeLessThan(6);
    }
    expect(traitsOf(getUnit('humans_0_giant')).gait).toBe('stomp');
    expect(traitsOf(getUnit('humans_2_fast')).gait).toBe('gallop');
    expect(traitsOf(getUnit('undead_bat')).gait).toBe('float');
    expect(traitsOf(getUnit('reptiles_1_ranged')).gait).toBe('slither');
  });
});
