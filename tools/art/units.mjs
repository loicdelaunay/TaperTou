/**
 * Planches d'animation des personnages : 10 poses par unité, fond transparent, tissu d'équipe en magenta.
 * Usage : GCP_PROJECT=... GCP_TOKEN_FILE=... tsx tools/art/units.mjs <dossier brut> [filtre : expression régulière] [appels simultanés]
 * Reprend là où il s'est arrêté : une planche déjà présente n'est pas refaite.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { ROSTER } from './roster.mjs';
import { unitPrompt } from './unit-prompt.mjs';
import { image, pool, spent } from './vertex.mjs';

const [dir, filter = '', parallel = '8'] = process.argv.slice(2);
const wanted = new RegExp(filter);
const todo = ROSTER.filter((u) => wanted.test(u.id) && !existsSync(`${dir}/${u.id}.png`));
console.log(`${todo.length} planches à faire`);
const start = Date.now();
let done = 0;
const run = await pool(todo, Number(parallel), async (u) => {
  const png = await image({ id: u.id, prompt: unitPrompt(u), size: '2K', aspect: '16:9', transparent: true });
  writeFileSync(`${dir}/${u.id}.png`, png);
  done += 1;
  console.log(`${done}/${todo.length} ${u.id} ${Math.round((Date.now() - start) / 1000)}s`);
});
for (const o of run.out) if (o.error) console.log('ERREUR', o.item.id, o.error.slice(0, 240));
console.log(`FIN ${done}/${todo.length}, dépensé ${spent().toFixed(2)} dollars ${run.stop ? run.stop.message : ''}`);
