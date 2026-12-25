/**
 * Assemble le serveur de jeu en ligne en un seul fichier, dépendances comprises : dist/server/tapertou-server.mjs, puis
 * release/tapertou-server.mjs et son empreinte. Usage : npm run build:server
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['server/main.ts'],
  outfile: 'dist/server/tapertou-server.mjs',
  write: false,
  bundle: true,
  format: 'esm',
  platform: 'node',
  // Node 20 : celui de Debian 13.
  target: 'node20',
  // Accélérateurs facultatifs de ws.
  external: ['bufferutil', 'utf-8-validate'],
  define: { __APP_VERSION__: JSON.stringify(version), __SERVER_MAIN__: 'true' },
  // ws est écrit pour « require », qu'un module n'a pas.
  banner: { js: `// TaperTou ${version}, serveur de jeu en ligne. Construit depuis https://github.com/loicdelaunay/TaperTou (server/main.ts).\nimport { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);` },
  legalComments: 'inline',
  treeShaking: true,
  logLevel: 'warning',
});
const [{ contents }] = outputFiles;
for (const dir of ['dist/server', 'release']) {
  mkdirSync(new URL(`../${dir}`, import.meta.url), { recursive: true });
  writeFileSync(new URL(`../${dir}/tapertou-server.mjs`, import.meta.url), contents);
}
const sha256 = createHash('sha256').update(contents).digest('hex');
writeFileSync(new URL('../release/tapertou-server.mjs.sha256', import.meta.url), `${sha256}  tapertou-server.mjs\n`);
console.log(`release/tapertou-server.mjs : ${(contents.length / 1024).toFixed(0)} Ko, ${sha256.slice(0, 12)}…`);
