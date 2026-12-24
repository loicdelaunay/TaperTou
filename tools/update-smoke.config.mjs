/** Même jeu que electron-builder.yml, mais qui cherche ses mises à jour sur cette machine (voir update-smoke.mjs). Version : ESSAI. */
import { readFileSync } from 'node:fs';
import { load } from 'js-yaml';

const base = load(readFileSync(new URL('../electron-builder.yml', import.meta.url), 'utf8'));
const version = process.env.ESSAI;
export default {
  ...base,
  compression: 'store',
  extraMetadata: { version },
  directories: { ...base.directories, output: `release/maj/${version}` },
  publish: { provider: 'generic', url: 'http://127.0.0.1:47990/' },
};
