/**
 * Table d'écoute (npx vite, puis /tools/audio/board.html) et banc d'essai piloté par check.mjs.
 */
import type { AgeId, RaceId } from '../../src/sim/index';
import { DEFAULT_SETTINGS } from '../../src/app/store';
import type { MusicScene } from '../../src/audio/contracts';
import { Bank } from '../../src/audio/bank';
import { SR } from '../../src/audio/dsp/core';
import { GameAudio } from '../../src/audio/engine';
import { Forge } from '../../src/audio/forge';
import { Mixer } from '../../src/audio/mixer';
import { SOUND_IDS, type SoundId } from '../../src/audio/sfx/catalog';
import type { Category } from '../../src/audio/voices';
import { type Battle, brawl, focus, match } from './scenario';

const SPAN = 1900;
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** Pas de fichiers de musique ici : on écoute la synthèse. */
const noFiles = (): Promise<{ ok: boolean; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }> =>
  Promise.resolve({ ok: false, json: () => Promise.resolve(null), arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) });

/* ───────────────────────── Écoute ───────────────────────── */

let ctx: AudioContext | null = null;
let bank: Bank | null = null;
let mixer: Mixer | null = null;
async function play(id: SoundId): Promise<void> {
  ctx ??= new AudioContext({ sampleRate: SR });
  await ctx.resume();
  mixer ??= new Mixer(ctx);
  bank ??= new Bank(new Forge());
  let take = bank.pick(id);
  while (!take) {
    await sleep(15);
    take = bank.pick(id);
  }
  mixer.play(id, take, { cat: 'event', prio: 50 });
}

let game: GameAudio | null = null;
let running = 0;
async function engine(): Promise<GameAudio> {
  game ??= new GameAudio({ fetch: noFiles });
  await game.unlock();
  return game;
}
async function fight(b: Battle, age: AgeId): Promise<void> {
  const g = await engine();
  g.music({ k: 'battle', age });
  const mine = ++running;
  let cam = b.state.width / 2;
  while (mine === running && b.state.winner === null) {
    const events = b.next();
    cam = focus(b.state, cam);
    g.onTick(b.state, events, 0, cam, SPAN);
    g.update(50);
    await sleep(50);
  }
}

function button(label: string, act: () => unknown): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => void act();
  return b;
}

function build(): void {
  const bar = document.getElementById('controls')!;
  const scenes: [string, MusicScene][] = [
    ['Menu', { k: 'menu' }], ['Salon', { k: 'lobby' }], ...([0, 1, 2, 3, 4, 5] as const).map((age): [string, MusicScene] => [`Âge ${age}`, { k: 'battle', age }]),
    ['Victoire', { k: 'victory' }], ['Défaite', { k: 'defeat' }], ['Silence', { k: 'silence' }],
  ];
  for (const [label, scene] of scenes) bar.append(button(label, async () => (await engine()).music(scene)));
  const slider = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.01', value: '0' });
  slider.oninput = async () => (await engine()).intensity(Number(slider.value));
  const label = document.createElement('label');
  label.append('Intensité', slider);
  bar.append(label);
  for (const age of [0, 2, 4, 5] as const) bar.append(button(`Mêlée, âge ${age}`, () => fight(brawl(7, age), age)));
  bar.append(button('Partie entre IA', () => fight(match(3, ['humans', 'undead'], 0, 40), 0)), button('Stop', () => ++running));
  setInterval(() => game?.update(100), 100);

  const groups = new Map<string, SoundId[]>();
  for (const id of SOUND_IDS) {
    const name = id.split('.')[0]!;
    groups.set(name, [...(groups.get(name) ?? []), id]);
  }
  const root = document.getElementById('sounds')!;
  for (const [name, ids] of groups) {
    const h = document.createElement('h2');
    h.textContent = name;
    const row = document.createElement('div');
    row.className = 'row';
    row.append(...ids.map((id) => button(id, () => play(id))));
    root.append(h, row);
  }
}
build();

/* ───────────────────────── Banc d'essai ───────────────────────── */

interface MixOptions {
  music?: boolean;
  seed?: number;
  /** Secondes de partie avancées en silence. */
  skip?: number;
  races?: RaceId[];
  span?: number;
  /** Fait tomber une base à la fin. */
  end?: boolean;
  /** Renforts par camp et par seconde (mêlée). */
  perSecond?: number;
  /** N'entendre que ces familles de sons, pour doser le mixage. */
  only?: Category[];
}
interface Cost {
  ticks: number;
  events: number;
  mean: number;
  p99: number;
  max: number;
}
const costOf = (ms: number[], events: number): Cost => {
  const s = [...ms].sort((a, b) => a - b);
  return { ticks: ms.length, events, mean: ms.reduce((a, b) => a + b, 0) / ms.length, p99: s[Math.floor(s.length * 0.99)]!, max: s[s.length - 1]! };
};
async function idle(g: GameAudio): Promise<number> {
  const t = performance.now();
  while (g.pending > 0) await sleep(20);
  return performance.now() - t;
}
const battleOf = (kind: 'brawl' | 'match', seed: number, age: AgeId, skip: number, races: RaceId[], perSecond = 6): Battle =>
  (kind === 'brawl' ? brawl(seed, age, perSecond) : match(seed, races, age, skip));

const bench = {
  /** Joue une bataille en temps réel dans un vrai AudioContext, en surveillant la fluidité de la page. */
  async live(kind: 'brawl' | 'match', age: AgeId, seconds: number, worker: boolean): Promise<unknown> {
    const long: number[] = [];
    const watch = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
    watch.observe({ entryTypes: ['longtask'] });
    const g = new GameAudio({ fetch: noFiles, worker });
    await g.unlock();
    g.setSettings(DEFAULT_SETTINGS);
    g.music({ k: 'menu' });
    const core = await idle(g);
    const b = battleOf(kind, 11, age, 60, ['humans', 'undead', 'machines', 'reptiles']);
    g.music({ k: 'battle', age });
    let cam = b.state.width / 2;
    g.onTick(b.state, [], 0, cam, SPAN);
    const rest = await idle(g);
    watch.takeRecords().forEach((e) => long.push(e.duration));
    const loadLong = long.splice(0);
    const ms: number[] = [];
    let events = 0;
    const from = performance.now();
    for (let i = 0; i < seconds * 20; i++) {
      const ev = b.next();
      events += ev.length;
      cam = focus(b.state, cam);
      const t = performance.now();
      g.onTick(b.state, ev, 0, cam, SPAN);
      ms.push(performance.now() - t);
      g.update(50);
      await sleep(Math.max(0, from + (i + 1) * 50 - performance.now()));
    }
    watch.disconnect();
    g.dispose();
    return { coreMs: Math.round(core), battleMs: Math.round(rest), loadLongTasks: loadLong.map(Math.round), playLongTasks: long.map(Math.round), onTick: costOf(ms, events) };
  },

  /** Mixe une bataille hors ligne, exactement comme le jeu, et rend le son (PCM 16 bits, base64). */
  async offline(kind: 'brawl' | 'match', age: AgeId, seconds: number, opts: MixOptions = {}): Promise<unknown> {
    const off = new OfflineAudioContext(2, SR * seconds, SR);
    const everything = Mixer.prototype.play;
    if (opts.only) Mixer.prototype.play = function (key, take, o) { return opts.only!.includes(o.cat) && everything.call(this, key, take, o); };
    const g = new GameAudio({ context: off, fetch: noFiles });
    g.setSettings({ ...DEFAULT_SETTINGS, music: opts.music === false ? 0 : DEFAULT_SETTINGS.music });
    const b = battleOf(kind, opts.seed ?? 5, age, opts.skip ?? 60, opts.races ?? ['humans', 'undead'], opts.perSecond);
    g.music({ k: 'battle', age });
    let cam = b.state.width / 2;
    const span = opts.span ?? SPAN;
    g.onTick(b.state, [], 0, cam, span);
    await sleep(50);
    await idle(g);
    await sleep(50);
    const ms: number[] = [];
    let events = 0;
    const seen: Record<string, number> = {};
    for (let i = 1; i < seconds * 20 - 1; i++) {
      void off.suspend(i / 20).then(() => {
        const ev = b.next();
        if (opts.end && i === seconds * 20 - 80) ev.push({ k: 'baseDown', player: 1, x: cam + 300, by: 0 }, { k: 'end', winner: 0 });
        for (const e of ev) seen[e.k] = (seen[e.k] ?? 0) + 1;
        events += ev.length;
        cam = focus(b.state, cam);
        const t = performance.now();
        g.onTick(b.state, ev, 0, cam, span);
        ms.push(performance.now() - t);
        g.update(50);
        return off.resume();
      });
    }
    const from = performance.now();
    const out = await off.startRendering();
    const spent = performance.now() - from - ms.reduce((a, b) => a + b, 0);
    Mixer.prototype.play = everything;
    g.dispose();
    // `load` : temps de calcul du mixage rapporté à la durée du son, simulation comprise
    return { cost: costOf(ms, events), load: spent / (seconds * 1000), seen, pcm: pack(out) };
  },

  /**
   * Joue des scènes avec de vrais fichiers (servis par check.mjs) et rend, chaque demi-seconde, l'énergie à
   * chacune des fréquences demandées : on suit ainsi les fondus sans oreilles.
   */
  async files(base: string, script: { at: number; scene?: MusicScene; intensity?: number }[], seconds: number, tones: number[]): Promise<number[][]> {
    const off = new OfflineAudioContext(2, SR * seconds, SR);
    const g = new GameAudio({ context: off, musicBase: base });
    g.setSettings({ ...DEFAULT_SETTINGS, master: 1, music: 1 });
    for (let i = 1; i < seconds * 10; i++) {
      void off.suspend(i / 10).then(async () => {
        for (const s of script) {
          if (Math.abs(s.at - i / 10) > 0.01) continue;
          if (s.scene) g.music(s.scene);
          if (s.intensity !== undefined) g.intensity(s.intensity);
          // Le temps hors ligne est figé : on attend le chargement ou la synthèse avant de repartir
          await sleep(150);
          await idle(g);
          await sleep(50);
        }
        g.update(100);
        return off.resume();
      });
    }
    const out = (await off.startRendering()).getChannelData(0);
    g.dispose();
    const rows: number[][] = [];
    for (let at = 0; at + SR / 2 <= out.length; at += SR / 2) {
      let all = 0;
      for (let i = 0; i < SR / 2; i++) all += out[at + i]! ** 2;
      rows.push([...tones.map((f) => {
        let re = 0;
        let im = 0;
        for (let i = 0; i < SR / 2; i++) {
          re += out[at + i]! * Math.cos((2 * Math.PI * f * i) / SR);
          im += out[at + i]! * Math.sin((2 * Math.PI * f * i) / SR);
        }
        return Math.sqrt(re * re + im * im) / (SR / 4);
      }), Math.sqrt(all / (SR / 2))]);
    }
    return rows;
  },

  /** Passe un sinus constant par l'entrée musique, volumes à fond : gain réel de la chaîne de sortie et niveau maximal. */
  async chain(level: number): Promise<{ out: number }> {
    const off = new OfflineAudioContext(2, SR, SR);
    const m = new Mixer(off);
    m.setVolumes(1, 1, 1);
    const o = off.createOscillator();
    o.frequency.value = 997;
    const g = off.createGain();
    g.gain.value = level;
    o.connect(g).connect(m.music);
    o.start();
    const b = (await off.startRendering()).getChannelData(0);
    let top = 0;
    for (let i = SR / 2; i < b.length; i++) top = Math.max(top, Math.abs(b[i]!));
    return { out: top };
  },
};
Object.assign(window, { bench });

function pack(b: AudioBuffer): string {
  const l = b.getChannelData(0);
  const r = b.getChannelData(1);
  const v = new Int16Array(b.length * 2);
  for (let i = 0; i < b.length; i++) {
    v[i * 2] = Math.max(-1, Math.min(1, l[i]!)) * 32767;
    v[i * 2 + 1] = Math.max(-1, Math.min(1, r[i]!)) * 32767;
  }
  const bytes = new Uint8Array(v.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
