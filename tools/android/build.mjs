/**
 * L'appli Android : la page du jeu dans un APK, avec les outils du SDK et rien d'autre (ni Gradle, ni bibliothèque).
 * Usage : node tools/android/build.mjs [--test] [--version 9.9.9] [--out dossier]
 *   ANDROID_KEY   la clé de signature (PKCS12 en base64) : le secret du dépôt. Sans elle, il faut --test.
 *   --test        version d'essai : on peut l'inspecter, et sa clé, jetable, reste dans dist/android/essai.p12
 * Demande Java 17 et le SDK Android (ANDROID_HOME) : une plateforme et des build-tools.
 * Produit release/TaperTou-android.apk, puis release/latest-android.json, que lit l'appli installée (Updates.java).
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'vite';
import { releaseNotes } from '../../build/release-notes.ts';
import { filesIn } from '../web/pack.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { values: args } = parseArgs({ options: { test: { type: 'boolean', default: false }, version: { type: 'string' }, out: { type: 'string', default: 'release' } } });
const real = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const version = args.version ?? real;
const [major, minor, patch] = version.split('.').map((n) => Number.parseInt(n, 10));
/** Android ne compare que ce nombre : 0.1.5 donne 1005, 1.2.3 donnera 1002003. */
const code = major * 1_000_000 + minor * 1000 + patch;
const MIN = 26;
const TARGET = 35;
/** Le mot de passe du fichier n'ajoute rien : c'est le fichier entier qui est secret. */
const PASSWORD = 'tapertou';

const work = path.join(root, 'dist/android');
const out = path.resolve(root, args.out);
const src = path.join(root, 'android');

/* ── Outils ── */

const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
if (!sdk || !existsSync(sdk)) throw new Error('Il me faut le SDK Android : ANDROID_HOME doit désigner son dossier.');
const newest = (dir, pattern) => readdirSync(path.join(sdk, dir)).filter((d) => pattern.test(d)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
const tools = path.join(sdk, 'build-tools', newest('build-tools', /^\d+\.\d+\.\d+$/));
const platform = path.join(sdk, 'platforms', newest('platforms', new RegExp(`^android-(${TARGET}|${TARGET + 1})$`)), 'android.jar');
const run = (tool, ...a) => execFileSync(tool, a, { cwd: work, stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26, encoding: 'utf8' });
const t = (name) => path.join(tools, name);

/* ── La page ── */

// La clé d'essai survit d'une construction à l'autre : sans la même clé, pas de mise à jour à essayer.
const testKey = path.join(root, 'dist/essai-android.p12');
rmSync(work, { recursive: true, force: true });
const page = path.join(work, 'assets/jeu');
await build({
  root,
  logLevel: 'warn',
  build: { outDir: page, emptyOutDir: true },
  define: { __APP_VERSION__: JSON.stringify(version) },
  // La WebView d'un téléphone se met à jour comme Chrome, mais pas toujours aussi vite. Une liste donnée plus haut s'ajouterait à celle d'Electron.
  plugins: [{ name: 'android', config: (config) => void (config.build.target = ['chrome111']) }],
});
execFileSync(process.execPath, ['tools/licences.mjs'], { cwd: root });
cpSync(path.join(root, 'dist/renderer/licences.txt'), path.join(page, 'licences.txt'));
const files = filesIn(page);

/* ── L'APK ── */

run(t('aapt2'), 'compile', '--dir', path.join(src, 'res'), '-o', 'res.zip');
let manifest = readFileSync(path.join(src, 'AndroidManifest.xml'), 'utf8');
// Le faux GitHub des essais répond sans chiffrement.
if (args.test) manifest = manifest.replace('<application', '<application\n        android:usesCleartextTraffic="true"');
writeFileSync(path.join(work, 'AndroidManifest.xml'), manifest);
// Images et sons sont déjà compressés : rangés tels quels, ils se lisent sans détour.
const plain = [...new Set(files.map((f) => path.extname(f).slice(1)))].filter((e) => !['html', 'css', 'txt'].includes(e));
run(t('aapt2'), 'link', '-o', 'base.apk', '-I', platform, '--manifest', 'AndroidManifest.xml', '-A', 'assets', '--java', 'gen', ...(args.test ? ['--debug-mode'] : []),
  '--min-sdk-version', String(MIN), '--target-sdk-version', String(TARGET), '--version-code', String(code), '--version-name', version, ...plain.flatMap((e) => ['-0', e]), 'res.zip');
const java = [path.join(src, 'src'), path.join(work, 'gen')].flatMap((dir) => filesIn(dir).map((f) => path.join(dir, f)));
run('javac', '--release', '11', '-Xlint:-options', '-classpath', platform, '-d', 'classes', ...java);
mkdirSync(path.join(work, 'dex'), { recursive: true });
run(t('d8'), '--release', '--min-api', String(MIN), '--lib', platform, '--output', 'dex', ...filesIn(path.join(work, 'classes')).map((f) => path.join('classes', f)));
run('zip', '-q', '-j', 'base.apk', 'dex/classes.dex');
run(t('zipalign'), '-P', '16', '-f', '4', 'base.apk', 'aligned.apk');

/* ── La signature ── */

const key = path.join(work, 'cle.p12');
if (process.env.ANDROID_KEY) writeFileSync(key, Buffer.from(process.env.ANDROID_KEY, 'base64'), { mode: 0o600 });
else if (args.test) {
  if (!existsSync(testKey)) run('keytool', '-genkeypair', '-storetype', 'PKCS12', '-keystore', testKey, '-storepass', PASSWORD, '-alias', 'essai', '-keyalg', 'EC', '-groupname', 'secp256r1', '-validity', '30', '-dname', 'CN=Essai');
  cpSync(testKey, key);
} else throw new Error("Il manque la clé de signature (ANDROID_KEY). Pour une version d'essai : --test.");
const apk = path.join(out, 'TaperTou-android.apk');
mkdirSync(out, { recursive: true });
try {
  run(t('apksigner'), 'sign', '--ks', key, '--ks-type', 'PKCS12', '--ks-pass', `pass:${PASSWORD}`, '--v1-signing-enabled', 'false', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true', '--out', apk, 'aligned.apk');
} finally {
  rmSync(key, { force: true });
}
rmSync(`${apk}.idsig`, { force: true });

/* ── Contrôles ── */

const print = /certificate SHA-256 digest: ([0-9a-f]{64})/.exec(run(t('apksigner'), 'verify', '--print-certs', '--min-sdk-version', String(MIN), apk))?.[1];
const expected = path.join(src, 'certificat.txt');
// Signée avec une autre clé, cette version ne s'installerait jamais par-dessus celles des joueurs.
if (!args.test && print !== /^[0-9a-f]{64}$/m.exec(readFileSync(expected, 'utf8'))?.[0]) throw new Error(`Cet APK est signé avec une autre clé que celle d'android/certificat.txt : ${print}`);
const badging = run(t('aapt2'), 'dump', 'badging', apk);
if (!badging.includes(`versionCode='${code}'`) || !badging.includes(`versionName='${version}'`)) throw new Error("L'APK n'a pas la bonne version.");
if (!args.test && badging.includes('application-debuggable')) throw new Error("L'APK est une version d'essai.");

const data = readFileSync(apk);
let notes = "Version d'essai.";
if (version === real) notes = releaseNotes(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version);
const latest = { version, code, file: 'TaperTou-android.apk', sha256: createHash('sha256').update(data).digest('hex'), size: data.length, notes };
writeFileSync(path.join(out, 'latest-android.json'), `${JSON.stringify(latest, null, 2)}\n`);
console.log(`${path.relative(root, apk)} : version ${version} (${code}), ${files.length} fichiers, ${(statSync(apk).size / 1e6).toFixed(1)} Mo, clé ${print.slice(0, 12)}…`);
