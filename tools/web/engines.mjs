/**
 * La même bataille calculée par Node, Chrome, Firefox et Safari doit donner le même résultat au bit près : c'est ce qui permet à un PC et
 * à un téléphone de jouer ensemble en ligne. Usage : node tools/web/engines.mjs [chromium] [firefox] [webkit]
 * Demande Playwright et ses navigateurs (npx playwright install firefox webkit).
 */
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const wanted = process.argv.slice(2);
const names = wanted.length > 0 ? wanted : ['chromium', 'firefox', 'webkit'];

/** Trois batailles d'IA : les quatre peuples, tous les âges, et les défis qui multiplient les effets. */
const code = `
import { createMatch, hashState, step } from './src/sim/index.ts';
const ai = (difficulty) => ({ kind: 'ai', difficulty, personality: 'balanced' });
const RACES = ['humans', 'reptiles', 'machines', 'undead'];
const seat = (i, size) => ({ name: 'IA ' + i, title: '', team: i < size ? 0 : 1, slot: i % size, race: RACES[(i * 3 + size) % 4], color: i, controller: ai('hard') });
const fight = (seed, size, map, over = {}) => ({ mode: 'skirmish', seed, pace: 'fast', map, mutators: [], startAge: 0, maxAge: 5, missionId: null, players: Array.from({ length: size * 2 }, (_, i) => seat(i, size)), ...over });
globalThis.battles = () => [fight(11, 1, 'canyon'), fight(12, 2, 'necropolis', { mutators: ['goldRush'] }), fight(13, 3, 'jungle', { startAge: 2 })].map((config) => {
  const s = createMatch(config);
  const seen = [];
  while (s.winner === null && s.tick < 16000) {
    step(s, []);
    if (s.tick % 400 === 0) seen.push(hashState(s));
  }
  return { ticks: s.tick, winner: s.winner, seen: [...seen, hashState(s)] };
});
`;
const { outputFiles } = await build({ stdin: { contents: code, resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser', target: ['chrome111', 'firefox121', 'safari16.4'] });
const script = outputFiles[0].text;

(0, eval)(script);
const truth = globalThis.battles();
console.log(`Node : ${truth.map((b) => `${b.ticks} ticks, camp ${b.winner}`).join(' ; ')}`);

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require('playwright');
} catch {
  playwright = require('/opt/node-tools/node_modules/playwright');
}
let failures = 0;
for (const name of names) {
  const browser = await playwright[name].launch();
  const page = await browser.newPage();
  await page.addScriptTag({ content: script });
  const t0 = Date.now();
  const mine = await page.evaluate(() => globalThis.battles());
  const wrong = truth.findIndex((b, i) => JSON.stringify(b) !== JSON.stringify(mine[i]));
  if (wrong >= 0) {
    failures++;
    const at = truth[wrong].seen.findIndex((h, i) => h !== mine[wrong].seen[i]);
    console.log(`✗ ${name} ${browser.version()} : bataille ${wrong + 1} différente à partir du tick ${(at + 1) * 400}`);
  } else console.log(`✓ ${name} ${browser.version()} : les mêmes batailles au bit près, en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await browser.close();
}
process.exitCode = failures > 0 ? 1 : 0;
