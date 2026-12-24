import { describe, expect, it } from 'vitest';
import { type Buf, mtof, rngOf } from '../../src/audio/dsp/core';
import { barLength, cycleOf } from '../../src/audio/music/arrange';
import { INSTRUMENTS, type InstrumentId } from '../../src/audio/music/instruments';
import { BAR, type Harmony, type ThemeId, bassline, beat, chordsOf, midiOf, tune } from '../../src/audio/music/score';
import { LEITMOTIF, THEMES } from '../../src/audio/music/themes';
import { runToEnd } from '../../src/audio/render';
import { detune, measure } from '../../tools/audio/measure';

const AGES = ['age0', 'age1', 'age2', 'age3', 'age4', 'age5'] as const satisfies readonly ThemeId[];

describe('partitions', () => {
  it('lit notes, accords, silences et accents', () => {
    expect(midiOf('A4')).toBe(69);
    expect(midiOf('C#5')).toBe(73);
    expect(midiOf('Bb2')).toBe(46);
    expect(tune('A4:2 -:2 D4+A4:4!', 0.5)).toEqual([
      { at: 0, dur: 2, midi: 69, vel: 0.5 }, { at: 4, dur: 4, midi: 62, vel: 0.75 }, { at: 4, dur: 4, midi: 69, vel: 0.75 },
    ]);
  });

  it('refuse une mesure qui ne tombe pas juste', () => {
    expect(() => tune('A4:8 | D4:7')).toThrow(/Mesure 2/);
    expect(() => beat('X...x...')).toThrow(/8 cases/);
    expect(() => bassline(['Dm'], '1:3 1:4', 34)).toThrow(/7 croches/);
    expect(() => chordsOf(['Zz'] as Harmony, [0])).toThrow(/Zz/);
  });
});

describe('instruments', () => {
  it('jouent juste, à moins de 8 centièmes de demi-ton', () => {
    const range: Partial<Record<InstrumentId, readonly string[]>> = {
      ocarina: ['D4', 'A4', 'D5'], flute: ['D4', 'A4', 'A5'], fife: ['D5', 'A5'], aulos: ['A3', 'D5'], shawm: ['D4', 'A4'], bassoon: ['D2', 'A3'], clarinet: ['D3', 'A4'],
      horn: ['D2', 'D3', 'A3'], trumpet: ['A3', 'D5'], strings: ['D3', 'A4'], spiccato: ['D3', 'A4'], cello: ['D2', 'A3'], lyre: ['D2', 'D4', 'D5'], lute: ['A2', 'D4'],
      pizz: ['D2', 'A2', 'D4'], harpsichord: ['D2', 'D4', 'A5'], clean: ['D3', 'D5'], lead: ['A3', 'D5'], bass: ['D1', 'D2', 'A2'], synthBass: ['A1', 'D2'], arpSynth: ['D3', 'D5'],
      pad: ['A3', 'D4'], superLead: ['A3', 'D5'], marimba: ['D3', 'D5'], power: ['D2', 'D3'],
    };
    for (const [id, notes] of Object.entries(range) as [InstrumentId, readonly string[]][]) {
      for (const n of notes) {
        const midi = midiOf(n);
        expect(Math.abs(detune(INSTRUMENTS[id](rngOf(id + n), midi, 0.6, 0.8), mtof(midi))), `${id} ${n}`).toBeLessThan(8);
      }
    }
  });
});

describe('thèmes', () => {
  /** Intervalles et rythme des quatre premières mesures : ce que l'oreille reconnaît, quelle que soit la hauteur. */
  const outline = LEITMOTIF.slice(0, 10).map((n) => [n.at, n.midi - LEITMOTIF[0]!.midi]);

  it('le leitmotiv se retrouve à tous les âges, au calme comme en pleine bataille', () => {
    for (const id of AGES) {
      const { stems } = THEMES[id];
      for (const stem of [stems[0]!, stems[stems.length - 1]!]) {
        const found = stem.parts.some((p) => outline.every(([at, step], i) => p.notes[i]?.at === at && p.notes[i]!.midi - p.notes[0]!.midi === step));
        expect(found, id).toBe(true);
      }
    }
  });

  it('les couches se superposent sans se décaler : des mesures entières, et des cycles qui se divisent', () => {
    for (const [id, t] of Object.entries(THEMES)) {
      const longest = Math.max(...t.stems.map((s) => s.bars));
      for (const s of t.stems) {
        expect(longest % s.bars, id).toBe(0);
        for (const p of s.parts) {
          expect(s.bars % cycleOf(p), `${id} ${p.ins}`).toBe(0);
          for (const n of p.notes) expect(n.at + n.dur, `${id} ${p.ins}`).toBeLessThanOrEqual(s.bars * BAR + 0.01);
        }
      }
    }
  });

  it('chaque âge monte par paliers : quatre couches, de plus en plus tard', () => {
    for (const id of AGES) {
      const from = THEMES[id].stems.map((s) => s.from);
      expect(from).toEqual([...from].sort((a, b) => a - b));
      expect(from[0]).toBe(0);
      expect(from.length).toBe(4);
    }
  });

  it('une boucle rendue ne saute pas à la couture et ne sature pas', () => {
    for (const [theme, index] of [['age0', 1], ['age4', 1], ['menu', 1], ['age2', 0]] as const) {
      const [l, r] = runToEnd({ k: 'stem', theme, index }).channels as [Buf, Buf];
      expect(l.length).toBe(THEMES[theme].stems[index]!.bars * barLength(THEMES[theme]));
      const m = measure([l, r]);
      expect(m.bad).toBe(false);
      expect(m.peak).toBeLessThan(0.92);
      expect(Math.abs(m.dc)).toBeLessThan(0.004);
      // Le pas entre le dernier et le premier échantillon ressemble aux pas ordinaires du morceau
      let usual = 0;
      for (let i = 1; i < 4000; i++) usual = Math.max(usual, Math.abs(l[i]! - l[i - 1]!), Math.abs(l[l.length - i]! - l[l.length - i - 1]!));
      expect(Math.abs(l[0]! - l[l.length - 1]!)).toBeLessThanOrEqual(usual * 1.05);
    }
  });
});
