/**
 * Contrôle du paquet web tel qu'un serveur le recevra : annonce juste, rien d'étrange dans l'archive, rien qui manque, rien de trop.
 * Usage : node tools/web/check.mjs [dossier]     (release par défaut) ; code de sortie 1 au moindre défaut
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesIn, MANIFESTS } from './pack.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const release = path.resolve(process.argv[2] ?? path.join(root, 'release'));
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

const problems = [];
const expect = (ok, problem) => void (ok || problems.push(problem));

/* ── L'annonce ── */

const latest = JSON.parse(readFileSync(path.join(release, 'latest-web.json'), 'utf8'));
const archive = path.join(release, latest.file);
const data = readFileSync(archive);
expect(latest.version === version, `latest-web.json annonce ${latest.version}, package.json dit ${version}`);
expect(latest.file === `TaperTou-${version}-web.tar.gz`, `nom inattendu : ${latest.file}`);
expect(latest.size === data.length, `${latest.file} pèse ${data.length} octets, l'annonce dit ${latest.size}`);
expect(latest.sha256 === createHash('sha256').update(data).digest('hex'), `l'empreinte annoncée n'est pas celle de ${latest.file}`);

/* ── L'archive ── */

const tar = (...args) => execFileSync('tar', args, { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\n').filter(Boolean);
for (const line of tar('-tvzf', archive)) expect(/^[-d]/.test(line), `ni fichier ni dossier : ${line}`);
// Les mêmes noms que ceux acceptés par deploy/web/install.sh.
for (const name of tar('-tzf', archive)) expect(/^([A-Za-z0-9_][A-Za-z0-9._-]*\/)*([A-Za-z0-9_][A-Za-z0-9._-]*)?$/.test(name), `nom refusé par le serveur : ${name}`);

const dir = mkdtempSync(path.join(tmpdir(), 'tapertou-web-'));
try {
  tar('-xzf', archive, '-C', dir);
  const read = (file) => readFileSync(path.join(dir, file), 'utf8');
  const files = new Set(filesIn(dir));
  const used = new Set(['index.html', 'version.json', 'licences.txt', ...MANIFESTS.map((m) => `assets/${m.file}`)]);
  for (const file of used) expect(files.has(file), `il manque ${file}`);
  const need = (file, by) => {
    used.add(file);
    expect(files.has(file), `${by} demande ${file}, absent du paquet`);
  };
  expect(JSON.parse(read('version.json')).version === version, 'version.json ne donne pas la bonne version');

  /* ── Tout ce que la page demande ── */

  const page = read('index.html');
  for (const [, file] of page.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) need(file, 'index.html');
  expect(!/(?:src|href)="\//.test(page), 'index.html a une adresse qui part de la racine du site');
  const share = /property="og:image" content="(https:\/\/[^"]+)"/.exec(page)?.[1];
  const url = /property="og:url" content="([^"]+)"/.exec(page)?.[1];
  expect(share && url && share.startsWith(url), "l'image de partage n'a pas d'adresse complète");
  if (share && url) need(share.slice(url.length), 'og:image');
  // Morceaux chargés plus tard, son en tâche de fond, polices : désignés par leur seul nom depuis le code et les styles.
  for (const file of files) {
    if (!/\.(js|css)$/.test(file)) continue;
    const code = read(file);
    for (const [name] of code.matchAll(/[\w.-]+\.[0-9a-f]{10}\.(?:js|css|woff2?)\b/g)) need(`assets/${name}`, file);
    expect(!code.includes(root) && !code.includes('sourceMappingURL'), `${file} garde une trace de la machine qui l'a construit`);
  }

  /* ── Images et musiques ── */

  for (const { file: manifest, from } of MANIFESTS) {
    let count = 0;
    JSON.parse(read(`assets/${manifest}`), (key, value) => {
      if (key !== 'file') return value;
      count++;
      need(`assets/${from}${value}`, manifest);
      expect(/\.[0-9a-f]{10}\.\w+$/.test(value), `${manifest} : ${value} n'a pas d'empreinte dans son nom`);
      if (value.endsWith('.ogg')) need(`assets/${from}${value.replace(/ogg$/, 'mp3')}`, manifest);
      return value;
    });
    expect(count > 0, `${manifest} n'annonce aucun fichier`);
  }
  for (const file of files) expect(used.has(file), `rien ne se sert de ${file}`);
  for (const problem of problems) console.error(`✗ ${problem}`);
  console.log(problems.length === 0 ? `✓ ${latest.file} : ${files.size} fichiers, tous là, tous utiles` : `${problems.length} défaut(s)`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
process.exitCode = problems.length === 0 ? 0 : 1;
