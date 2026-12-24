import { describe, expect, it } from 'vitest';
import type { MusicScene } from '../../src/audio/contracts';
import { type Fetcher, loadManifest, parseManifest, seamless, tracksFor } from '../../src/audio/music/manifest';

const reply = (ok: boolean, body: unknown): Fetcher => () =>
  Promise.resolve({ ok, json: () => (typeof body === 'string' ? Promise.reject(new SyntaxError('Unexpected token <')) : Promise.resolve(body)), arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });
const battle = (age: 0 | 1 | 2 | 3 | 4 | 5): MusicScene => ({ k: 'battle', age });
const ids = (s: MusicScene, m: Parameters<typeof tracksFor>[1]): string[] => tracksFor(s, m).map((t) => t.id);

describe('manifeste des musiques', () => {
  it('accepte la forme courte et la forme complète', () => {
    const m = parseManifest({ tracks: ['menu', { id: 'age0', file: 'tribu.ogg', gain: 0.8, fade: 0 }] });
    expect(m.get('menu')).toEqual({ id: 'menu', file: 'menu.ogg', gain: 1, fade: 1.5 });
    expect(m.get('age0')).toEqual({ id: 'age0', file: 'tribu.ogg', gain: 0.8, fade: 0 });
    expect(parseManifest(['menu', 'lobby']).size).toBe(2);
  });

  it('ignore les entrées absurdes sans lever d’erreur', () => {
    const m = parseManifest({ tracks: [null, 3, {}, { id: 7 }, { id: '' }, { id: 'age1', file: 4, gain: 'fort', fade: -2 }] });
    expect([...m.values()]).toEqual([{ id: 'age1', file: 'age1.ogg', gain: 1, fade: 1.5 }]);
    for (const junk of [null, undefined, 12, 'menu', {}, { tracks: 'menu' }]) expect(parseManifest(junk).size).toBe(0);
  });

  it('manifeste absent, page HTML à la place du JSON ou réseau coupé : liste vide', async () => {
    expect((await loadManifest('', reply(false, null))).size).toBe(0);
    expect((await loadManifest('', reply(true, '<!doctype html>'))).size).toBe(0);
    expect((await loadManifest('', () => Promise.reject(new TypeError('Failed to fetch')))).size).toBe(0);
    expect((await loadManifest('', reply(true, { tracks: ['menu'] }))).size).toBe(1);
  });

  it('choisit les pistes d’une scène, ou aucune pour laisser jouer la synthèse', () => {
    const m = parseManifest(['menu', 'age0', 'age0b', 'age1', 'age2b']);
    expect(ids(battle(0), m)).toEqual(['age0', 'age0b']);
    expect(ids(battle(1), m)).toEqual(['age1']);
    expect(ids(battle(2), m)).toEqual(['age2b']);
    expect(ids(battle(3), m)).toEqual([]);
    expect(ids({ k: 'victory' }, m)).toEqual([]);
    expect(ids({ k: 'silence' }, m)).toEqual([]);
    // Sans musique de salon, celle du menu continue
    expect(ids({ k: 'lobby' }, m)).toEqual(['menu']);
    expect(ids({ k: 'lobby' }, parseManifest(['menu', 'lobby']))).toEqual(['lobby']);
  });
});

describe('boucle sans couture', () => {
  it('la fin rejoint le début sans saut, même pour un morceau qui s’arrête net', () => {
    // Une rampe : bouclée telle quelle, elle sauterait de 1 à 0
    const ramp = Float32Array.from({ length: 1000 }, (_, i) => i / 1000);
    const loop = seamless(ramp, 200);
    expect(loop.length).toBe(800);
    expect(Math.abs(loop[0]! - loop[799]!)).toBeLessThan(0.02);
    let top = 0;
    for (let i = 1; i < loop.length; i++) top = Math.max(top, Math.abs(loop[i]! - loop[i - 1]!));
    expect(top).toBeLessThan(0.02);
  });

  it('un fondu nul ou trop long ne casse rien', () => {
    const b = Float32Array.from([1, 2, 3, 4, 5, 6]);
    expect([...seamless(b, 0)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(seamless(b, 100).length).toBe(4);
  });
});
