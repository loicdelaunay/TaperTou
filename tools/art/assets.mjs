/**
 * Génère en direct les images du catalogue.
 * Usage : GCP_PROJECT=... GCP_TOKEN_FILE=... tsx tools/art/assets.mjs <dossier brut> [filtre] [appels simultanés]
 * Reprend là où il s'est arrêté.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { list } from './catalog.mjs';
import { image, pool, spent } from './vertex.mjs';

const [dir, filter = '', parallel = '8'] = process.argv.slice(2);
if (dir === '--liste') {
  console.log(list.map((x) => x.id).join('\n'), `\n${list.length} images`);
  process.exit(0);
}
mkdirSync(dir, { recursive: true });
const wanted = new RegExp(filter);
const file = (id) => `${dir}/${id}.png`;
const todo = list.filter((x) => wanted.test(x.id) && !existsSync(file(x.id)));
console.log(`${todo.length} images à faire`);
const start = Date.now();
let done = 0;
const make = async (x) => {
  const png = await image({ ...x, refs: x.refs.map(file) });
  writeFileSync(file(x.id), png);
  done += 1;
  console.log(`${done}/${todo.length} ${x.id} ${Math.round((Date.now() - start) / 1000)}s`);
};
// Les images qui s'appuient sur une autre passent en second.
for (const wave of [todo.filter((x) => !x.refs.length), todo.filter((x) => x.refs.length)]) {
  const run = await pool(wave.filter((x) => x.refs.every((r) => existsSync(file(r)))), Number(parallel), make);
  for (const o of run.out) if (o.error) console.log('ERREUR', o.item.id, o.error.slice(0, 240));
  if (run.stop) {
    console.log('arrêt :', run.stop.message);
    break;
  }
}
console.log(`FIN ${done}/${todo.length}, dépensé ${spent().toFixed(2)} dollars`);
