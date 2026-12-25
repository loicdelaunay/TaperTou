import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Forge } from '../../src/audio/forge';
import type { Fetcher } from '../../src/audio/music/manifest';
import { MusicPlayer } from '../../src/audio/music/player';
import type { Job } from '../../src/audio/render';

/** Boucles déjà cousues (fade 0) : rien à calculer, on regarde seulement quels fichiers sont demandés et joués. */
const TRACKS = ['menu', 'age0', 'age0b', 'victory'].map((id) => ({ id, fade: 0 }));

/** Un lecteur branché sur un faux navigateur : `reads` dit s'il sait décoder ce fichier, `served` si le serveur l'a. */
function rig(reads: (file: string) => boolean, served: (file: string) => boolean = () => true): {
  player: MusicPlayer; asked: string[]; played: string[]; synth: Job[];
} {
  const asked: string[] = [];
  const played: string[] = [];
  const synth: Job[] = [];
  const param = { setValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} };
  const node = { connect() {}, disconnect() {} };
  const ctx = {
    currentTime: 0,
    createGain: () => ({ ...node, gain: param }),
    createBufferSource: () => ({ ...node, buffer: null as { file: string } | null, stop() {}, start() { if (this.buffer?.file) played.push(this.buffer.file); } }),
    decodeAudioData: ({ file }: { file: string }) => (reads(file) ? Promise.resolve({ file }) : Promise.reject(new DOMException('Decoding failed', 'EncodingError'))),
  };
  const get: Fetcher = (url) => {
    if (url === 'manifest.json') return Promise.resolve({ ok: true, json: () => Promise.resolve({ tracks: TRACKS }), arrayBuffer: () => Promise.reject(new Error()) });
    asked.push(url);
    return Promise.resolve({ ok: served(url), json: () => Promise.reject(new Error()), arrayBuffer: () => Promise.resolve({ file: url } as unknown as ArrayBuffer) });
  };
  const forge = { add: (job: Job, done: (r: { channels: Float32Array[]; apex: number }) => void) => {
    synth.push(job);
    done({ channels: [new Float32Array(8), new Float32Array(8)], apex: 0 });
  } };
  return { player: new MusicPlayer(ctx as unknown as BaseAudioContext, node as unknown as AudioNode, forge as unknown as Forge, '', get), asked, played, synth };
}
const ogg = (file: string): boolean => file.endsWith('.ogg');

describe('musiques enregistrées', () => {
  const page = new EventTarget();
  beforeAll(() => {
    vi.stubGlobal('AudioBuffer', class { copyToChannel(): void {} });
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  });

  it('un navigateur qui lit l’Ogg ne demande jamais les MP3', async () => {
    const { player, asked, played, synth } = rig(ogg);
    player.play({ k: 'menu' });
    await vi.waitFor(() => expect(played).toEqual(['menu.ogg']));
    player.play({ k: 'battle', age: 0 });
    await vi.waitFor(() => expect(played).toHaveLength(3));
    expect(asked).toEqual(['menu.ogg', 'age0.ogg', 'age0b.ogg']);
    expect(synth).toEqual([]);
  });

  it('sinon il joue la copie en MP3, et s’en souvient pour les morceaux suivants', async () => {
    const { player, asked, played, synth } = rig((file) => !ogg(file));
    player.play({ k: 'menu' });
    await vi.waitFor(() => expect(played).toEqual(['menu.mp3']));
    expect(asked).toEqual(['menu.ogg', 'menu.mp3']);
    player.play({ k: 'battle', age: 0 });
    await vi.waitFor(() => expect(played).toHaveLength(3));
    expect(asked.slice(2)).toEqual(['age0.mp3', 'age0b.mp3']);
    expect(synth).toEqual([]);
  });

  it('sans copie lisible, la synthèse prend le relais et le morceau suivant garde sa chance', async () => {
    // Le jeu installé n'a pas de MP3 : un fichier abîmé ne doit pas faire abandonner les autres.
    const { player, asked, played, synth } = rig((file) => file === 'victory.ogg', ogg);
    player.play({ k: 'menu' });
    await vi.waitFor(() => expect(synth.length).toBeGreaterThan(0));
    expect(asked).toEqual(['menu.ogg', 'menu.mp3']);
    player.play({ k: 'victory' });
    await vi.waitFor(() => expect(played).toEqual(['victory.ogg']));
  });

  it('réseau coupé, la synthèse prend le relais ; revenu, la vraie musique reprend sa place', async () => {
    let online = false;
    const { player, played, synth } = rig(ogg, () => online);
    player.play({ k: 'battle', age: 0 });
    await vi.waitFor(() => expect(synth.length).toBeGreaterThan(0));
    expect(played).toEqual([]);
    online = true;
    page.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(played).toEqual(['age0.ogg', 'age0b.ogg']));
  });
});
