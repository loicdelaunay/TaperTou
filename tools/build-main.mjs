/**
 * Assemble le processus principal et le preload dans dist/main, dépendances comprises : le jeu livré n'a pas de
 * node_modules. Usage : node tools/build-main.mjs [--dev]
 */
import { build } from 'esbuild';
import { rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dev = process.argv.includes('--dev');
const root = fileURLToPath(new URL('..', import.meta.url));

/** Electron 45 embarque Node 24. bufferutil et utf-8-validate sont des accélérateurs facultatifs de ws. */
const options = {
  absWorkingDir: root,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node24',
  external: ['electron', 'bufferutil', 'utf-8-validate'],
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  logLevel: 'warning',
};

await rm(new URL('../dist/main', import.meta.url), { recursive: true, force: true });
await Promise.all(['main', 'preload'].map((name) => build({ ...options, entryPoints: [`electron/${name}.ts`], outfile: `dist/main/${name}.cjs` })));
