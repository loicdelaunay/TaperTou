/**
 * Version web : la page du jeu, celle d'Electron, préparée pour les navigateurs et pour un serveur tout simple.
 * Usage : npm run build:web                   (l'adresse du site est dans package.json)
 *         node tools/web/build.mjs --url https://exemple.fr/jeu/
 * Produit dist/web, puis release/TaperTou-<version>-web.tar.gz et release/latest-web.json, que lit deploy/web/install.sh.
 * Demande ffmpeg : musiques en MP3, icônes, image de partage.
 */
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { build } from 'vite';
import { filesIn, stamp, stampAssets, tarball } from './pack.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const out = path.join(root, 'dist/web');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const { url } = parseArgs({ options: { url: { type: 'string' } } }).values;
if (!url || !/^https:\/\/.+\/$/.test(url)) throw new Error('Où sera le jeu ? --url https://exemple.fr/jeu/ (avec la barre à la fin)');

const BROWSERS = ['chrome111', 'edge111', 'firefox121', 'safari16.4', 'ios16.4'];
const DESCRIPTION = 'La grande bagarre de marionnettes en papier, de la préhistoire au futur. Recrute, évolue, tape : ça se joue tout de suite, dans ton navigateur.';
/** Safari ne lit nos .ogg (Opus) que depuis sa version 18.4 : chaque musique a donc un jumeau MP3, du même nom. */
const MP3 = ['-map', '0:a', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '128k', '-bitexact'];

const run = promisify(execFile);
const ffmpeg = (...args) =>
  run('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { cwd: root, encoding: 'buffer', maxBuffer: 1 << 26 }).catch((e) => {
    throw e.code === 'ENOENT' ? new Error('Il manque ffmpeg : « sudo apt install ffmpeg », ou « brew install ffmpeg » sur Mac.') : e;
  });

/* ── Images de l'en-tête, tirées de celles du jeu ── */

const pictures = new Map();
/** Fabrique une image et renvoie son adresse, relative à la page. */
async function picture(name, ...args) {
  const { stdout } = await ffmpeg(...args, '-frames:v', '1', '-bitexact', '-f', 'image2pipe', '-c:v', name.endsWith('.png') ? 'png' : 'mjpeg', 'pipe:1');
  const file = `assets/${stamp(name, stdout)}`;
  pictures.set(file, stdout);
  return file;
}
/** Réduction de l'icône. Sans le détour par des couleurs « prémultipliées », le noir caché sous la transparence borderait le dessin. */
const reduced = (side) => `format=gbrap,premultiply=inplace=1,scale=${side}:-1:flags=lanczos,unpremultiply=inplace=1,format=rgba`;
const icon = await picture('icon.png', '-i', 'build/icon.png', '-vf', reduced(192));
// Sur l'écran d'accueil d'un iPhone, une icône transparente serait posée sur du noir.
const touchIcon = await picture('icon-ios.png', '-i', 'build/icon.png', '-filter_complex', `color=0x1A1126:s=180x180[back];[0]${reduced(172)}[fist];[back][fist]overlay=4:4`);
const share = await picture('share.jpg', '-i', 'public/assets/art/cover_b.webp', '-i', 'public/assets/art/logo_b.webp', '-filter_complex',
  '[0]scale=1200:-1:flags=lanczos,crop=1200:630[stage];[1]scale=460:-1:flags=lanczos[title];[stage][title]overlay=36:300', '-q:v', '3');

const meta = (key, name, content) => ({ tag: 'meta', attrs: { [key]: name, content }, injectTo: 'head' });
const link = (attrs) => ({ tag: 'link', attrs, injectTo: 'head' });
const head = [
  meta('name', 'description', DESCRIPTION),
  meta('name', 'theme-color', '#1A1126'),
  link({ rel: 'icon', type: 'image/png', sizes: '192x192', href: `./${icon}` }),
  link({ rel: 'apple-touch-icon', href: `./${touchIcon}` }),
  meta('property', 'og:type', 'website'),
  meta('property', 'og:site_name', 'TaperTou'),
  meta('property', 'og:locale', 'fr_FR'),
  meta('property', 'og:title', 'TaperTou, la bagarre de marionnettes en papier'),
  meta('property', 'og:description', DESCRIPTION),
  meta('property', 'og:url', url),
  // Les réseaux sociaux veulent une adresse complète.
  meta('property', 'og:image', new URL(share, url).href),
  meta('property', 'og:image:width', '1200'),
  meta('property', 'og:image:height', '630'),
  meta('property', 'og:image:alt', 'Sur une scène de théâtre en carton, une chevalière, un robot boxeur, un crocodile en gilet et un vampire se jettent dans la bagarre.'),
  meta('name', 'twitter:card', 'summary_large_image'),
];

/* ── La page ── */

const names = 'assets/[name].[hash:10]';
const output = { hashCharacters: 'hex', entryFileNames: `${names}.js`, chunkFileNames: `${names}.js`, assetFileNames: `${names}[extname]` };
await build({
  root,
  logLevel: 'warn',
  publicDir: false,
  build: { outDir: out, rolldownOptions: { output } },
  worker: { rolldownOptions: { output } },
  plugins: [{
    name: 'web-version',
    // Donnée plus haut, cette liste s'ajouterait à la cible d'Electron (vite.config.ts) au lieu de la remplacer.
    config: (config) => void (config.build.target = BROWSERS),
    transformIndexHtml: () => head,
  }],
});

/* ── Tout ce qui l'entoure ── */

for (const [file, data] of pictures) writeFileSync(path.join(out, file), data);
stampAssets(path.join(root, 'public/assets'), path.join(out, 'assets'), MP3.join(' '));

const music = filesIn(out).filter((f) => f.endsWith('.ogg'));
await Promise.all(Array.from({ length: availableParallelism() }, async () => {
  for (let file = music.pop(); file; file = music.pop()) await ffmpeg('-i', path.join(out, file), ...MP3, path.join(out, file.replace(/ogg$/, 'mp3')));
}));

await run(process.execPath, ['tools/licences.mjs'], { cwd: root });
cpSync(path.join(root, 'dist/renderer/licences.txt'), path.join(out, 'licences.txt'));
writeFileSync(path.join(out, 'version.json'), JSON.stringify({ version }));

/* ── Le paquet ── */

// La date du commit : reconstruire une version redonne la même archive.
const date = Number(execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: root, encoding: 'utf8' }));
const archive = tarball(out, date);
const file = `TaperTou-${version}-web.tar.gz`;
const latest = { version, file, sha256: createHash('sha256').update(archive).digest('hex'), size: archive.length };
mkdirSync(path.join(root, 'release'), { recursive: true });
writeFileSync(path.join(root, 'release', file), archive);
writeFileSync(path.join(root, 'release/latest-web.json'), `${JSON.stringify(latest, null, 2)}\n`);
console.log(`release/${file} : ${filesIn(out).length} fichiers, ${(archive.length / 1e6).toFixed(1)} Mo`);
