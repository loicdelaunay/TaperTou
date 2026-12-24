/**
 * Rassemble les licences de tout ce que le jeu embarque dans dist/renderer/licences.txt, que le générique affiche. Les
 * bibliothèques MIT et les polices OFL demandent que leur texte accompagne chaque copie.
 * La liste vient des fichiers réellement assemblés, pas de package.json : rien d'oublié, rien en trop.
 */
import { build } from 'esbuild';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const analyse = (entryPoints, options) =>
  build({ absWorkingDir: root, entryPoints, bundle: true, write: false, metafile: true, outdir: 'dist/licences', format: 'esm', logLevel: 'error', loader: { '.woff': 'empty', '.woff2': 'empty' }, ...options });
const [page, main] = await Promise.all([
  analyse(['src/main.tsx'], { platform: 'browser', define: { __APP_VERSION__: '""' } }),
  analyse(['electron/main.ts', 'electron/preload.ts'], { platform: 'node', format: 'cjs', external: ['electron', 'bufferutil', 'utf-8-validate'] }),
]);

/** Dossier de chaque paquet : le dernier node_modules du chemin, avec sa portée (@fontsource/bangers). */
const folders = new Set();
for (const { metafile } of [page, main]) {
  for (const input of Object.keys(metafile.inputs)) {
    const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (m) folders.add(m[1]);
  }
}
/** Quelques vieux paquets annoncent MIT sans en joindre le texte. */
const mit = (author) => `The MIT License (MIT)

Copyright (c) ${author}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
const parts = [];
for (const folder of folders) {
  const { name, version, license, author } = JSON.parse(await readFile(path.join(root, folder, 'package.json'), 'utf8'));
  const file = (await readdir(path.join(root, folder))).find((f) => /^(licen[cs]e|copying)/i.test(f));
  if (!file && license !== 'MIT') throw new Error(`${name} (${license}) ne joint pas sa licence : l'ajouter ici.`);
  const text = file ? (await readFile(path.join(root, folder, file), 'utf8')).trim() : mit(author?.name ?? author ?? name);
  parts.push({ name, body: `${name} ${version} (${license})\n\n${text}` });
}
parts.sort((a, b) => a.name.localeCompare(b.name));
if (parts.length < 6) throw new Error(`Seulement ${parts.length} licences trouvées : l'analyse des fichiers a échoué.`);
await mkdir(path.join(root, 'dist/renderer'), { recursive: true });
await writeFile(path.join(root, 'dist/renderer/licences.txt'), `${parts.map((p) => p.body).join(`\n\n${'─'.repeat(60)}\n\n`)}\n`);
console.log(`${parts.length} licences : ${parts.map((p) => p.name).join(', ')}`);
