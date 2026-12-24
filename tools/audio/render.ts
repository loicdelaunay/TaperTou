/**
 * Rend les bruitages et des extraits de musique en WAV, et les contrôle un par un.
 * Usage : tsx tools/audio/render.ts <dossier> [filtre] [--sheet] [--quiet]
 *   filtre : début d'identifiant ("mat", "hit.sword", "music", "music.age3")
 *   --sheet : planches de spectrogrammes (ffmpeg requis)
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { type Buf, SR, clamp } from '../../src/audio/dsp/core';
import { THEMES } from '../../src/audio/music/themes';
import type { ThemeId } from '../../src/audio/music/score';
import { renderSound, runToEnd } from '../../src/audio/render';
import { SOUNDS, SOUND_IDS } from '../../src/audio/sfx/catalog';
import { type Measures, measure, writeWav } from './measure';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [dir, filter = ''] = args.filter((a) => !a.startsWith('--'));
if (!dir) {
  console.error('Usage : tsx tools/audio/render.ts <dossier> [filtre] [--sheet] [--quiet]');
  process.exit(1);
}
mkdirSync(dir, { recursive: true });

const cpu = (): number => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
const row = (name: string, m: Measures): string =>
  `${name.padEnd(20)} ${m.dur.toFixed(2)} s  crête ${m.peak.toFixed(2)}  force ${m.loud.toFixed(1)} dB  petit HP ${m.small.toFixed(1)} dB  brillance ${m.bright.toFixed(0).padStart(5)} Hz  `
  + `graves ${(m.low * 100).toFixed(0).padStart(3)} %  aigus ${(m.high * 100).toFixed(0).padStart(3)} %  attaque ${m.attack.toFixed(0).padStart(4)} ms`;

const problems: string[] = [];
function check(name: string, m: Measures): void {
  const say = (t: string): void => void problems.push(`${name} : ${t}`);
  if (m.bad) say('valeur non finie');
  if (m.peak > 0.98) say(`crête ${m.peak.toFixed(3)}`);
  if (m.peak < 0.02) say('silence');
  if (m.clipped > 0) say(`${m.clipped} échantillons écrêtés`);
  if (Math.abs(m.dc) > 0.003) say(`composante continue ${m.dc.toFixed(4)}`);
  if (m.edge > 0.002) say(`saut au bord ${m.edge.toFixed(4)}`);
}

let ms = 0;
let seconds = 0;
const files: string[] = [];
if (!filter.startsWith('music')) {
  for (const id of SOUND_IDS) {
    if (!id.startsWith(filter)) continue;
    for (let v = 0; v < SOUNDS[id].n; v++) {
      const t0 = cpu();
      const { channels } = renderSound(id, v);
      ms += cpu() - t0;
      seconds += (channels[0]!.length / SR) * channels.length;
      const pcm = channels.length === 2 ? (channels as [Buf, Buf]) : channels[0]!;
      const m = measure(pcm);
      check(`${id}#${v}`, m);
      const file = join(dir, `${id}.${v}.wav`);
      writeWav(file, pcm);
      if (v === 0) {
        files.push(file);
        if (!flags.has('--quiet')) console.log(row(id, m));
      }
    }
  }
  console.log(`Bruitages : ${ms.toFixed(0)} ms de calcul pour ${seconds.toFixed(0)} s de son (${((seconds * SR * 4) / 1e6).toFixed(0)} Mo)`);
}

if (!filter || filter.startsWith('music')) {
  for (const [id, theme] of Object.entries(THEMES) as [ThemeId, (typeof THEMES)[ThemeId]][]) {
    if (!`music.${id}`.startsWith(filter) && !filter.startsWith(`music.${id}`)) continue;
    const t0 = cpu();
    const stems = theme.stems.map((_, index) => runToEnd({ k: 'stem', theme: id, index }).channels as [Buf, Buf]);
    const cost = cpu() - t0;
    const n = Math.max(...stems.map((s) => s[0].length));
    // Le calme, l'accrochage, la furie : les mêmes couches dosées comme dans le jeu
    for (const level of theme.stems.length > 1 ? [0, 0.4, 1] : [0]) {
      const mixdown: [Buf, Buf] = [new Float32Array(n), new Float32Array(n)];
      stems.forEach((s, i) => {
        const d = theme.stems[i]!;
        const g = (d.to <= d.from ? 1 : clamp((level - d.from) / (d.to - d.from), 0, 1)) * d.gain * 0.6;
        if (g > 0) for (const c of [0, 1] as const) for (let k = 0; k < n; k++) mixdown[c][k]! += s[c][k % s[c].length]! * g;
      });
      const m = measure(mixdown);
      check(`music.${id}@${level}`, { ...m, edge: Math.abs(mixdown[0][0]! - mixdown[0][n - 1]!) * 0.05 });
      const file = join(dir, `music.${id}.${level}.wav`);
      writeWav(file, mixdown);
      files.push(file);
      console.log(row(`music.${id}@${level}`, m));
    }
    console.log(`  boucle de ${(n / SR).toFixed(1)} s, ${theme.stems.length} couches, ${cost.toFixed(0)} ms de calcul`);
  }
}

if (flags.has('--sheet')) {
  const per = 30;
  for (let page = 0; page * per < files.length; page++) {
    const batch = files.slice(page * per, page * per + per);
    const tmp = join(dir, `.sheet${page}`);
    mkdirSync(tmp, { recursive: true });
    batch.forEach((f, i) => {
      const name = f.split('/').pop()!.replace('.wav', '');
      const span = filter.startsWith('music') ? 12 : 1.2;
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', f, '-lavfi',
        `[0:a]pan=mono|c0=c0,apad=whole_dur=${span},atrim=0:${span},showspectrumpic=s=300x200:legend=0:scale=log:fscale=log:drange=65:color=magma,drawtext=text='${name}':x=6:y=5:fontcolor=white:fontsize=15:box=1:boxcolor=black@0.5`,
        join(tmp, `${String(i).padStart(3, '0')}.png`)], { stdio: 'inherit' });
    });
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', join(tmp, '%03d.png'), '-vf', `tile=6x${Math.ceil(batch.length / 6)}:padding=2`, '-frames:v', '1', join(dir, `sheet${page}.png`)], { stdio: 'inherit' });
    rmSync(tmp, { recursive: true });
    console.log(`Planche : ${join(dir, `sheet${page}.png`)}`);
  }
}

console.log(problems.length ? `\n${problems.length} défauts :\n  ${problems.join('\n  ')}` : '\nAucun défaut (crêtes, silences, composante continue, bords).');
process.exit(problems.length ? 1 : 0);
