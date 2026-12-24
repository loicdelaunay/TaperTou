import { readdirSync, readFileSync } from 'node:fs';
import { ImageSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { imageSource } from '../../src/render/source';

describe('images de la carte graphique', () => {
  it('ne sont jamais jetées par PixiJS, qui rendrait les troupes invisibles au bout d’une minute hors champ', () => {
    expect(imageSource({ width: 4, height: 4 }).autoGarbageCollect).toBe(false);
  });

  it('passent toutes par imageSource', () => {
    // Le défaut vient de PixiJS : l'option est lue puis écrasée. Si ce test échoue un jour, imageSource ne sert plus.
    expect(new ImageSource({ width: 4, height: 4, autoGarbageCollect: false }).autoGarbageCollect).toBe(true);
    const root = new URL('../../src/', import.meta.url);
    const direct = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('render/source.ts'))
      .filter((f) => /new ImageSource\(|Texture\.from\(/.test(readFileSync(new URL(f, root), 'utf8')));
    expect(direct).toEqual([]);
  });
});
