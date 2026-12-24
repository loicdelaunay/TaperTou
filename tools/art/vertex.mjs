/**
 * Client minimal pour Vertex AI (images et musique), avec un registre des dépenses.
 *
 * Rien de secret ici : le projet vient de GCP_PROJECT et le jeton de GCP_TOKEN_FILE (ou, à défaut,
 * d'un secret réseau ajouté par l'environnement). Le plafond de dépenses est vérifié AVANT chaque appel.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const HOST = 'https://aiplatform.googleapis.com';
const LEDGER = new URL('./depenses.jsonl', import.meta.url).pathname;
export const BUDGET_USD = Number(process.env.ART_BUDGET_USD ?? 100);

/** Prix publics en dollars, relevés le 24/12/2026. */
const IMAGE_PRICE = { '1K': 0.0336, '2K': 0.0504, '4K': 0.113, '8K': 0.3402 };
const MUSIC_PRICE = { 'lyria-3-pro-preview': 0.08, 'lyria-3-clip-preview': 0.04 };

export function spent() {
  if (!existsSync(LEDGER)) return 0;
  return readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).reduce((n, l) => n + JSON.parse(l).usd, 0);
}

let reserved = 0;
function reserve(usd) {
  if (spent() + reserved + usd > BUDGET_USD) throw new Error(`Budget atteint : ${spent().toFixed(2)} $ sur ${BUDGET_USD} $`);
  reserved += usd;
}
function record(usd, kind, id, model, ok) {
  reserved -= usd;
  if (ok) appendFileSync(LEDGER, `${JSON.stringify({ at: new Date().toISOString(), kind, id, model, usd })}\n`);
}

const headers = () => {
  const h = { 'Content-Type': 'application/json' };
  const file = process.env.GCP_TOKEN_FILE;
  if (file && existsSync(file)) h.Authorization = `Bearer ${readFileSync(file, 'utf8').trim()}`;
  return h;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function interact(version, body, tries = 16) {
  const project = process.env.GCP_PROJECT;
  if (!project) throw new Error('GCP_PROJECT manquant');
  const url = `${HOST}/${version}/projects/${project}/locations/global/interactions`;
  let last = '';
  for (let i = 0; i < tries; i++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: headers(), body: JSON.stringify(body), signal: AbortSignal.timeout(280_000) });
    } catch (e) {
      last = String(e);
      await sleep(2000 * (i + 1));
      continue;
    }
    const text = await res.text();
    if (res.ok) return JSON.parse(text);
    last = `HTTP ${res.status} ${text.slice(0, 400)}`;
    if (res.status === 401) throw new Error('JETON_EXPIRE');
    if (![408, 429, 500, 502, 503, 504].includes(res.status)) break;
    // Le quota se recharge à la minute : on patiente entre 8 et 25 s, sans abandonner trop vite.
    await sleep((res.status === 429 ? 8000 + Math.min(i, 5) * 2500 : 3000 * (i + 1)) * (0.7 + Math.random() * 0.6));
  }
  throw new Error(last);
}

// Selon le modèle, la réponse range ses contenus dans steps[].content[] ou directement dans outputs[].
const parts = (r, type) => [...(r.steps ?? []).flatMap((s) => s.content ?? []), ...(r.outputs ?? [])].filter((c) => c.type === type && c.data);

/** Génère une image PNG. refs = chemins d'images de référence. Renvoie un Buffer. */
export async function image({ id, prompt, size = '1K', aspect = '1:1', transparent = false, refs = [], model = 'gemini-nano-banana-3' }) {
  const usd = IMAGE_PRICE[size];
  reserve(usd);
  let ok = false;
  try {
    const input = refs.length
      ? [{ type: 'user_input', content: [
          ...refs.map((f) => ({ type: 'image', mime_type: f.endsWith('.webp') ? 'image/webp' : 'image/png', data: readFileSync(f).toString('base64') })),
          { type: 'text', text: prompt },
        ] }]
      : prompt;
    const r = await interact('v1beta1', {
      model, store: false, input,
      response_format: { type: 'image', mime_type: 'image/png', image_size: size, aspect_ratio: aspect, ...(transparent ? { background: 'transparent' } : {}) },
    });
    const img = parts(r, 'image').at(-1);
    if (!img) throw new Error(`Aucune image : ${JSON.stringify(r).slice(0, 400)}`);
    ok = true;
    return Buffer.from(img.data, 'base64');
  } finally {
    record(usd, 'image', id, model, ok);
  }
}

/** Génère un morceau de musique instrumental. Renvoie { data, mime }. */
export async function music({ id, prompt, model = 'lyria-3-pro-preview' }) {
  const usd = MUSIC_PRICE[model];
  reserve(usd);
  let ok = false;
  try {
    // La version v1 répond « completed » sans le son : il faut v1beta1.
    const r = await interact('v1beta1', { model, store: false, input: [{ type: 'user_input', content: [{ type: 'text', text: prompt }] }] });
    const a = parts(r, 'audio').at(-1);
    if (!a) throw new Error(`Aucun son : ${JSON.stringify(r).slice(0, 400)}`);
    ok = true;
    return { data: Buffer.from(a.data, 'base64'), mime: a.mime_type ?? 'audio/mpeg' };
  } finally {
    record(usd, 'music', id, model, ok);
  }
}

/** Exécute des tâches avec un nombre limité d'appels simultanés. */
export async function pool(items, n, fn) {
  const queue = [...items];
  const out = [];
  let stop = null;
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length && !stop) {
      const it = queue.shift();
      try {
        out.push({ item: it, value: await fn(it) });
      } catch (e) {
        if (String(e.message).includes('JETON_EXPIRE') || String(e.message).startsWith('Budget')) stop = e;
        out.push({ item: it, error: String(e.message) });
      }
    }
  }));
  return { out, stop, left: queue };
}

export function ensureDir(file) {
  mkdirSync(dirname(file), { recursive: true });
}
