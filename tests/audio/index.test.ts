import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/app/store';
import { audio, createAudio } from '../../src/audio/index';
import { match } from '../../tools/audio/scenario';

describe('sans WebAudio', () => {
  it('le moteur se tait mais accepte tous les appels', async () => {
    expect(typeof AudioContext).toBe('undefined');
    const b = match(2, ['humans', 'undead'], 0);
    for (const a of [audio, createAudio()]) {
      await a.unlock();
      a.setSettings(DEFAULT_SETTINGS);
      a.ui('click');
      a.music({ k: 'battle', age: 3 });
      a.intensity(0.5);
      a.onTick(b.state, b.next(), 0, 1000, 1900);
      a.update(16);
      a.slowmo?.(0.4, 500);
    }
  });
});
