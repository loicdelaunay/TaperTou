/**
 * Génération par lots sur Vertex AI : moitié prix, mais 1K au plus et sans transparence.
 * Les images à détourer sont donc demandées sur un fond vert uni, retiré ensuite par key.py.
 *
 * Usage (tsx) :
 *   batch.mjs envoyer <dossier brut> <filtre> <nom>   prépare, dépose dans le bucket et lance le lot
 *   batch.mjs etat                                    liste les lots
 *   batch.mjs recuperer <dossier brut> <nom>          télécharge les images d'un lot terminé
 * Variables : GCP_PROJECT, GCP_TOKEN_FILE, GCP_BUCKET.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { list as others } from './catalog.mjs';
import { ROSTER } from './roster.mjs';
import { unitPrompt } from './unit-prompt.mjs';

/** Tout ce qui peut passer en lot. Le dossier brut contient deux sous-dossiers : units et assets. */
const list = [
  ...others.map((x) => ({ ...x, dir: 'assets' })),
  ...ROSTER.map((u) => ({ id: u.id, prompt: unitPrompt(u), aspect: '16:9', transparent: true, refs: [], dir: 'units' })),
];

const { GCP_PROJECT: project, GCP_BUCKET: bucket, GCP_TOKEN_FILE: tokenFile } = process.env;
const MODEL = 'publishers/google/models/gemini-nano-banana-3';
const PRICE = 0.0168; // image 1K en lot
const LEDGER = new URL('./depenses.jsonl', import.meta.url).pathname;
const JOBS = `https://aiplatform.googleapis.com/v1/projects/${project}/locations/global/batchPredictionJobs`;
const auth = () => ({ Authorization: `Bearer ${readFileSync(tokenFile, 'utf8').trim()}` });

async function call(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...auth(), ...(opts.headers ?? {}) }, signal: AbortSignal.timeout(240_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 500)}`);
  return r;
}

const GREEN = 'Background: perfectly flat, uniform, solid pure green screen (#00FF00) filling every empty area, no gradient, no texture, no shadow on it. The subject itself contains no pure green.';
const greenPrompt = (p) => p.replaceAll('Fully transparent background.', GREEN).replaceAll('Fully transparent background, nothing else.', GREEN).replaceAll('Fully transparent background,', `${GREEN} `);

/** Image de référence réduite, pour garder un fichier d'entrée léger. */
function small(file) {
  return execFileSync('python3', ['-c', `
import sys, io
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGBA'); im.thumbnail((1024, 1024))
bg = Image.new('RGB', im.size, (0, 255, 0)); bg.paste(im, (0, 0), im)
b = io.BytesIO(); bg.save(b, 'JPEG', quality=90); sys.stdout.buffer.write(b.getvalue())`, file], { maxBuffer: 1 << 26 }).toString('base64');
}

const [action, a, b, c] = process.argv.slice(2);

if (action === 'envoyer') {
  const re = new RegExp(b);
  const todo = list.filter((x) => re.test(x.id) && !existsSync(`${a}/${x.dir}/${x.id}.png`) && x.refs.every((r) => existsSync(`${a}/assets/${r}.png`)));
  if (!todo.length) throw new Error('Rien à envoyer');
  const lines = todo.map((x) => {
    const parts = x.refs.map((r) => ({ inlineData: { mimeType: 'image/jpeg', data: small(`${a}/assets/${r}.png`) } }));
    parts.push({ text: x.transparent ? greenPrompt(x.prompt) : x.prompt });
    return JSON.stringify({
      request: {
        contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: x.aspect, imageSize: '1K' } },
      },
    });
  });
  const body = `${lines.join('\n')}\n`;
  await call(`https://storage.googleapis.com/upload/storage/v1/b/${bucket}/o?uploadType=media&name=${encodeURIComponent(`${c}/entree.jsonl`)}`, {
    method: 'POST', headers: { 'Content-Type': 'application/jsonl' }, body,
  });
  const job = await (await call(JOBS, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      displayName: `tapertou-${c}`, model: MODEL,
      inputConfig: { instancesFormat: 'jsonl', gcsSource: { uris: [`gs://${bucket}/${c}/entree.jsonl`] } },
      outputConfig: { predictionsFormat: 'jsonl', gcsDestination: { outputUriPrefix: `gs://${bucket}/${c}/sortie` } },
    }),
  })).json();
  console.log(`${todo.length} images envoyées (${(body.length / 1e6).toFixed(1)} Mo), lot ${job.name}, état ${job.state}`);
} else if (action === 'etat') {
  const r = await (await call(JOBS)).json();
  for (const j of r.batchPredictionJobs ?? []) {
    const s = j.completionStats ?? {};
    console.log(j.displayName, j.state, `ok ${s.successfulCount ?? 0}`, `ko ${s.failedCount ?? 0}`, `reste ${s.incompleteCount ?? '?'}`, j.createTime, j.endTime ?? '', j.error ? JSON.stringify(j.error) : '');
  }
} else if (action === 'recuperer') {
  for (const d of ['units', 'assets']) mkdirSync(`${a}/${d}`, { recursive: true });
  const objs = (await (await call(`https://storage.googleapis.com/storage/v1/b/${bucket}/o?prefix=${encodeURIComponent(`${b}/sortie`)}&maxResults=1000`)).json()).items ?? [];
  // L'ordre des réponses n'est pas garanti : on retrouve chaque image grâce au texte de sa demande.
  const byPrompt = new Map(list.map((x) => [x.transparent ? greenPrompt(x.prompt) : x.prompt, x]));
  let n = 0;
  // Demandes au texte identique, distinguées par leur image jointe : rangées à part par match_refs.py.
  const twins = [];
  const green = list.filter((x) => x.transparent).map((x) => `${a}/${x.dir}/${x.id}.png`).filter(existsSync);
  for (const o of objs.filter((x) => x.name.endsWith('.jsonl'))) {
    const text = await (await call(`https://storage.googleapis.com/storage/v1/b/${bucket}/o/${encodeURIComponent(o.name)}?alt=media`)).text();
    for (const line of text.split('\n').filter(Boolean)) {
      const d = JSON.parse(line);
      const prompt = (d.request?.contents?.[0]?.parts ?? []).find((p) => p.text)?.text;
      const item = byPrompt.get(prompt);
      const img = (d.response?.candidates?.[0]?.content?.parts ?? []).find((p) => p.inlineData?.data);
      if (!item || !img) {
        console.log('SANS IMAGE', item?.id ?? '?', JSON.stringify(d.status ?? d.response?.candidates?.[0]?.finishReason ?? '').slice(0, 200));
        continue;
      }
      if (item.refs.length) {
        twins.push(line);
        continue;
      }
      const file = `${a}/${item.dir}/${item.id}.png`;
      if (existsSync(file)) continue;
      writeFileSync(file, Buffer.from(img.inlineData.data, 'base64'));
      if (item.transparent) green.push(file);
      appendFileSync(LEDGER, `${JSON.stringify({ at: new Date().toISOString(), kind: 'image-lot', id: item.id, model: 'gemini-nano-banana-3', usd: PRICE })}\n`);
      n += 1;
    }
  }
  if (twins.length) {
    const tmp = `${a}/jumelles.jsonl`;
    writeFileSync(tmp, `${twins.join('\n')}\n`);
    const made = execFileSync('python3', [new URL('./match_refs.py', import.meta.url).pathname, a, tmp, 'base_', 'ruin_']).toString().split('\n').filter(Boolean);
    for (const f of made) {
      green.push(f);
      appendFileSync(LEDGER, `${JSON.stringify({ at: new Date().toISOString(), kind: 'image-lot', id: f.split('/').at(-1).slice(0, -4), model: 'gemini-nano-banana-3', usd: PRICE })}\n`);
    }
    n += made.length;
  }
  console.log(`${n} images récupérées`);
  // key.py ignore les images déjà détourées : une récupération interrompue se rattrape toute seule.
  if (green.length) console.log(execFileSync('python3', [new URL('./key.py', import.meta.url).pathname, ...green]).toString().trim());
} else {
  console.log('Actions : envoyer, etat, recuperer');
}
