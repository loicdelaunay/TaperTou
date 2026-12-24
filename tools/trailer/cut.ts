/**
 * Monte la bande-annonce : assemble les plans filmés par film.mjs, pose la musique et mixe les bruitages.
 * Usage : npx tsx tools/trailer/cut.ts <dossier des plans> <sortie.mp4> [--mo 31]
 *   --encoder : reprend le montage déjà calculé.
 *   --mo : poids maximal du fichier, en Mo. L'encodage se fait en deux passes pour y répartir la qualité au mieux.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCORE, SHOTS } from './shots';

const args = process.argv.slice(2);
const [dir = '', out = ''] = args;
const maxMo = args.includes('--mo') ? Number(args[args.indexOf('--mo') + 1]) : 31;
const music = fileURLToPath(new URL('../../public/assets/music', import.meta.url));

const shots = SHOTS.filter((s) => existsSync(path.join(dir, `${s.id}.mp4`)));
if (!out || shots.length === 0) {
  console.error('Usage : npx tsx tools/trailer/cut.ts <dossier des plans> <sortie.mp4>');
  process.exit(1);
}
const starts = new Map<string, number>();
let total = 0;
for (const s of shots) {
  starts.set(s.id, total);
  total += s.seconds;
}

const inputs: string[] = [];
const graph: string[] = [];
let n = 0;
const input = (file: string): number => {
  inputs.push('-i', file);
  return n++;
};
const ms = (s: number): string => `${Math.round(s * 1000)}`;

// Image : bout à bout, chaque plan ramené exactement à sa durée.
const reels = shots.map((s, i) => {
  const k = input(path.join(dir, `${s.id}.mp4`));
  graph.push(`[${k}:v]trim=0:${s.seconds.toFixed(4)},setpts=PTS-STARTPTS,fps=30,setsar=1,format=yuv420p[v${i}]`);
  return `[v${i}]`;
});
graph.push(`${reels.join('')}concat=n=${reels.length}:v=1:a=0[v]`);

// Bruitages, à leur place.
const noises = shots.filter((s) => existsSync(path.join(dir, `${s.id}.wav`))).map((s, i) => {
  const k = input(path.join(dir, `${s.id}.wav`));
  const d = ms(starts.get(s.id)!);
  graph.push(`[${k}:a]atrim=0:${s.seconds.toFixed(4)},afade=t=out:st=${(s.seconds - 0.05).toFixed(3)}:d=0.05,volume=${s.loud ?? 1},adelay=${d}|${d}[n${i}]`);
  return `[n${i}]`;
});
graph.push(`${noises.join('')}amix=inputs=${noises.length}:normalize=0:duration=longest,apad=whole_dur=${total.toFixed(3)},asplit=2[noise][key]`);

// Musique, qui s'efface un peu quand ça cogne.
const tracks = SCORE.filter((c) => starts.has(c.shot)).map((c, i) => {
  const k = input(path.join(music, `${c.file}.ogg`));
  const d = ms(starts.get(c.shot)! + (c.after ?? 0));
  const out2 = c.fadeOut ?? 0.05;
  graph.push(
    `[${k}:a]atrim=${c.from}:${(c.from + c.seconds).toFixed(4)},asetpts=PTS-STARTPTS,aresample=44100,afade=t=in:st=0:d=${c.fadeIn ?? 0.004},`
    + `afade=t=out:st=${(c.seconds - out2).toFixed(4)}:d=${out2},volume=${c.gain ?? 1},adelay=${d}|${d}[m${i}]`,
  );
  return `[m${i}]`;
});
graph.push(`${tracks.join('')}amix=inputs=${tracks.length}:normalize=0:duration=longest,apad=whole_dur=${total.toFixed(3)}[music]`);
graph.push('[music][key]sidechaincompress=threshold=0.06:ratio=2.6:attack=12:release=240:makeup=1[bed]');
graph.push(`[bed][noise]amix=inputs=2:normalize=0:weights=1 0.95,atrim=0:${total.toFixed(3)},alimiter=limit=0.95,loudnorm=I=-14.5:TP=-1.2:LRA=10,aresample=48000[a]`);

function ffmpeg(...list: string[]): void {
  if (spawnSync('ffmpeg', ['-y', '-v', 'error', ...list], { stdio: 'inherit' }).status !== 0) process.exit(1);
}
// Copie de travail, sans perte visible : le montage ne se calcule qu'une fois.
const master = path.join(dir, 'montage.mkv');
if (!args.includes('--encoder')) {
  ffmpeg(...inputs, '-filter_complex', graph.join(';'), '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-c:a', 'flac', '-t', total.toFixed(3), master);
  console.log('montage prêt');
}
const AUDIO = 160;
const kbits = Math.floor((maxMo * 8000) / total - AUDIO - 8);
// Les deux passes doivent partager leurs réglages ; ffmpeg allège tout seul la première.
const x264 = ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-b:v', `${kbits}k`, '-maxrate', `${kbits * 2}k`, '-bufsize', `${kbits * 4}k`, '-g', '60', '-passlogfile', path.join(dir, 'passe')];
ffmpeg('-i', master, '-an', ...x264, '-pass', '1', '-f', 'null', '-');
ffmpeg('-i', master, ...x264, '-pass', '2', '-c:a', 'aac', '-b:a', `${AUDIO}k`, '-movflags', '+faststart', out);
for (const s of shots) console.log(`${starts.get(s.id)!.toFixed(2).padStart(6)} s  ${s.id}`);
console.log(`${total.toFixed(2)} s au total`);
