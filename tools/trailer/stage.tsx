/**
 * Plateau de tournage, piloté par film.mjs. Chaque plan est joué par le vrai moteur à pas fixe : une image demandée est
 * une image complète, quel que soit le temps qu'elle a pris. Le son du même plan se mixe à part (film.sound).
 */
import { busy, quiet } from './quiet';
import '../../src/ui/theme.css';
import { render } from 'preact';
import { loadManifests } from '../../src/app/assets';
import { DEFAULT_SETTINGS, settings } from '../../src/app/store';
import { GameAudio } from '../../src/audio/engine';
import { SR } from '../../src/audio/dsp/core';
import { createRenderer } from '../../src/render/index';
import type { Engine } from '../../src/render/world/engine';
import type { UiSound } from '../../src/audio/contracts';
import { TICK_RATE, type PlayerCommand } from '../../src/sim/index';
import { Captions, Poster } from './captions';
import { SHOTS } from './shots';
import { Take, type Shot, type View } from './take';

const TICK_MS = 1000 / TICK_RATE;
/** Largeur de l'image en px-monde au zoom 1. */
const SPAN = 1920;
const cartons = document.getElementById('cartons')!;
const find = (id: string): Shot => {
  const s = SHOTS.find((o) => o.id === id);
  if (!s) throw new Error(`Plan inconnu : ${id}`);
  return s;
};

let engine: Engine | null = null;
let take: Take;
let view: (t: number) => View;
let acc = 0;
let time = 0;
let curtains: { at: number; run: () => void }[] = [];

function advance(ms: number): void {
  acc += ms;
  while (acc >= TICK_MS - 1e-6) {
    acc -= TICK_MS;
    engine!.onTick(take.state, take.next());
  }
}

/** Joue ms millisecondes et montre le résultat ; shown = false va plus vite, sans dessiner. */
async function play(ms: number, shown: boolean): Promise<void> {
  const e = engine!;
  e.drawing = shown;
  while (curtains.length > 0 && curtains[0]!.at <= time + 1e-6) curtains.shift()!.run();
  advance(ms);
  const v = view(time);
  e.camera.zoom = v.zoom;
  e.camera.moveTo(v.x, true);
  e.frame(ms, Math.min(1, acc / TICK_MS));
  if (busy()) await quiet();
}

/** Les bruitages se fabriquent à la demande, or le temps hors ligne file bien plus vite que le vrai : on attend qu'ils soient prêts. */
async function forged(g: GameAudio): Promise<void> {
  do await quiet();
  while (g.pending > 0);
}

const film = {
  list: () => SHOTS.map((s) => ({ id: s.id, seconds: s.seconds, whole: s.whole ?? false, play: s.play ?? null, crop: s.crop ?? null })),

  async open(id: string): Promise<void> {
    const shot = find(id);
    const set = { ...DEFAULT_SETTINGS, autoResolution: false, quality: 'high' as const, healthBars: shot.bars ?? 'hurt', gore: 2 as const, shake: 1, lang: 'fr' as const };
    settings.value = set;
    await loadManifests();
    engine?.destroy();
    engine = (await createRenderer(document.getElementById('scene')!, set)) as Engine;
    take = new Take(shot);
    const camera = shot.camera();
    view = (t) => camera(t, take.state);
    acc = time = 0;
    const e = engine;
    curtains = [
      ...(shot.curtain?.open !== undefined ? [{ at: shot.curtain.open, run: () => void e.openCurtain() }] : []),
      ...(shot.curtain?.close !== undefined ? [{ at: shot.curtain.close, run: () => void e.closeCurtain() }] : []),
    ];
    await e.load(take.state.config, -1, () => {});
    // Les deux dernières secondes d'avant passent par le moteur, sans dessin : à la première image, tout a déjà vécu.
    while (take.ahead > 2 * TICK_RATE) take.next();
    await e.prepare(take.state);
    e.onTick(take.state, []);
    while (take.ahead > 0) await play(TICK_MS, false);
    await e.prepare(take.state);
    acc = 0;
    await document.fonts.ready;
  },

  /** Image suivante, dt millisecondes plus tard. */
  async next(dt: number, shown = true, bare = false): Promise<void> {
    await play(time === 0 ? 0.001 : dt, shown);
    const { poster, captions = [], seconds } = take.shot;
    if (shown && !bare) render(<>{poster && <Poster {...poster} t={time} seconds={seconds} />}<Captions list={captions} t={time} /></>, cartons);
    time += dt / 1000;
  },

  units: () => take.state.units.length,

  /** Bruitages du plan entier, mixés hors ligne par le moteur du jeu (PCM 16 bits stéréo, base64). */
  async sound(id: string, log: { orders: { tick: number; cmd: PlayerCommand }[]; clicks: { tick: number; id: UiSound }[] } = { orders: [], clicks: [] }): Promise<string> {
    const shot = find(id);
    const t = new Take(shot, log.orders);
    const me = shot.play ? 0 : -1;
    const camera = shot.camera();
    const off = new OfflineAudioContext(2, Math.ceil(SR * shot.seconds), SR);
    const g = new GameAudio({ context: off, fetch: () => Promise.resolve({ ok: false, json: () => Promise.resolve(null), arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }) });
    g.setSettings({ ...DEFAULT_SETTINGS, master: 1, music: 0, sfx: 1, voices: true, gore: 2 });
    while (t.ahead > 0) t.next();
    const first = camera(0, t.state);
    g.onTick(t.state, [], me, first.x, SPAN / first.zoom);
    await forged(g);
    for (let i = 1; i < shot.seconds * TICK_RATE - 1; i++) {
      void off.suspend(i / TICK_RATE).then(async () => {
        await forged(g);
        const events = t.next();
        const v = camera(i / TICK_RATE, t.state);
        g.onTick(t.state, events, me, v.x, SPAN / v.zoom);
        for (const c of log.clicks) if (c.tick === i) g.ui(c.id);
        g.update(TICK_MS);
        return off.resume();
      });
    }
    const out = await off.startRendering();
    g.dispose();
    const l = out.getChannelData(0);
    const r = out.getChannelData(1);
    const pcm = new Int16Array(l.length * 2);
    for (let i = 0; i < l.length; i++) {
      pcm[i * 2] = Math.max(-1, Math.min(1, l[i]!)) * 32767;
      pcm[i * 2 + 1] = Math.max(-1, Math.min(1, r[i]!)) * 32767;
    }
    const bytes = new Uint8Array(pcm.buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  },
};
declare global {
  interface Window {
    film: typeof film;
  }
}
window.film = film;
