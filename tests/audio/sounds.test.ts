import { describe, expect, it } from 'vitest';
import { POWERS, UNITS } from '../../src/sim/index';
import { type Buf, SR } from '../../src/audio/dsp/core';
import { renderSound } from '../../src/audio/render';
import { SOUNDS, SOUND_IDS, type SoundId } from '../../src/audio/sfx/catalog';
import { type Measures, measure } from '../../tools/audio/measure';

const cache = new Map<string, Measures>();
function look(id: SoundId, v = 0): Measures {
  const key = `${id}#${v}`;
  let m = cache.get(key);
  if (!m) {
    const { channels } = renderSound(id, v);
    cache.set(key, (m = measure(channels.length === 2 ? (channels as [Buf, Buf]) : channels[0]!)));
  }
  return m;
}
/** Brillance moyenne sur toutes les variantes. */
const bright = (id: SoundId): number => {
  const n = SOUNDS[id].n;
  let sum = 0;
  for (let v = 0; v < n; v++) sum += look(id, v).bright;
  return sum / n;
};

describe('bruitages', () => {
  it('chaque son est propre : ni silence, ni saturation, ni clic au bord, ni valeur folle', () => {
    for (const id of SOUND_IDS) {
      const m = look(id);
      expect(m.bad, id).toBe(false);
      expect(m.clipped, id).toBe(0);
      expect(m.peak, id).toBeGreaterThan(0.05);
      expect(m.peak, id).toBeLessThanOrEqual(0.98);
      expect(Math.abs(m.dc), id).toBeLessThan(0.003);
      expect(m.edge, id).toBeLessThan(0.002);
      expect(m.dur, id).toBeGreaterThan(0.015);
      expect(m.dur, id).toBeLessThan(7);
    }
  });

  it('la force ressentie est celle demandée, à 2 dB près (un son très bref bute sur le plafond des crêtes)', () => {
    for (const id of SOUND_IDS) expect(Math.abs(look(id).loud - (SOUNDS[id].loud ?? -14)), id).toBeLessThan(2);
  });

  it('les matières se distinguent : la plaque et les mailles brillent, la chair et le cuir non', () => {
    const soft = Math.max(bright('mat.flesh'), bright('mat.leather'), bright('mat.wood'));
    for (const hard of ['mat.plate', 'mat.mail', 'mat.shield', 'mat.tin'] as const) expect(bright(hard), hard).toBeGreaterThan(soft);
    expect(look('mat.plate').decay).toBeGreaterThan(look('mat.flesh').decay * 1.8);
  });

  it('le poids s’entend : marteau plus grave qu’épée, grosse explosion plus longue qu’une petite', () => {
    expect(bright('hit.hammer')).toBeLessThan(bright('hit.sword') * 0.6);
    expect(bright('atk.hammer')).toBeLessThan(bright('atk.sword') * 0.5);
    expect(look('boom.small').dur).toBeLessThan(look('boom.medium').dur);
    expect(look('boom.medium').dur).toBeLessThan(look('boom.large').dur);
    expect(look('base.down').dur).toBeGreaterThan(4);
  });

  it('le ricochet, signature du jeu, est clair et file plus d’une demi-seconde', () => {
    for (let v = 0; v < SOUNDS.ricochet.n; v++) {
      expect(look('ricochet', v).bright).toBeGreaterThan(2500);
      expect(look('ricochet', v).dur).toBeGreaterThan(0.4);
      expect(look('ricochet', v).low).toBeLessThan(0.05);
    }
  });

  it('tout reste audible sur de petites enceintes (rien sous 200 Hz)', () => {
    for (const id of SOUND_IDS) expect(look(id).small, id).toBeGreaterThan(-6);
  });

  it('deux variantes d’un même son diffèrent, et un même son est toujours rendu pareil', () => {
    const a = renderSound('mat.plate', 0).channels[0]!;
    const b = renderSound('mat.plate', 1).channels[0]!;
    const c = renderSound('mat.plate', 0).channels[0]!;
    expect(Buffer.from(a.buffer).equals(Buffer.from(c.buffer))).toBe(true);
    let same = 0;
    for (let i = 0; i < 2000; i++) if (a[i] === b[i]) same++;
    expect(same).toBeLessThan(200);
  });

  it('l’élan culmine avant sa fin, pour pouvoir être calé sur l’impact', () => {
    for (const w of ['fist', 'claw', 'bite', 'club', 'spear', 'sword', 'axe', 'hammer', 'whip', 'saw', 'drill', 'stomp'] as const) {
      const { apex, channels } = renderSound(`atk.${w}`, 0);
      expect(apex, w).toBeGreaterThan(0.05);
      expect(apex, w).toBeLessThan(channels[0]!.length / SR);
    }
  });

  it('chaque arme, chaque pouvoir et chaque peuple a ses sons', () => {
    for (const u of Object.values(UNITS)) {
      for (const w of [u.weapon, u.melee]) {
        if (!w) continue;
        expect(SOUNDS[`atk.${w.fx}`], w.fx).toBeDefined();
        expect(SOUNDS[`hit.${w.fx}`], w.fx).toBeDefined();
      }
      expect(SOUNDS[`cry.${u.race}.die`], u.race).toBeDefined();
    }
    for (const list of Object.values(POWERS)) {
      for (const p of list) {
        for (const id of p.kind === 'strike' ? [0, 1, 2, 3, 4, 5].flatMap((a) => [`call.strike.${a}`, `hit.strike.${a}`]) : [`call.${p.kind}`, `hit.${p.kind}`]) {
          expect(SOUNDS[id as SoundId], id).toBeDefined();
        }
      }
    }
  });
});
