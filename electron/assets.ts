/** Sert la page du jeu par app://game/, une origine normale : fetch, audio, stockage et modules y fonctionnent. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const ORIGIN = 'app://game';

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg',
  webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', ogg: 'audio/ogg',
  opus: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', webm: 'video/webm', mp4: 'video/mp4', wasm: 'application/wasm',
};

/**
 * Seul le code livré avec le jeu s'exécute. Les connexions sortantes se limitent à ws: et wss: : les parties du réseau
 * local et le serveur de jeu en ligne, dont les adresses ne sont pas connues d'avance. blob: sert aux travailleurs de PixiJS, data: aux petites images.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' data: blob: ws: wss:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-src 'none'",
].join('; ');

/** Fichier désigné par une adresse app://game/..., null si elle sort du dossier servi. */
export function resolveAsset(root: string, url: string): string | null {
  try {
    const { host, pathname } = new URL(url);
    const file = path.join(root, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    return host === 'game' && file.startsWith(root + path.sep) ? file : null;
  } catch {
    return null;
  }
}

export async function serveAsset(root: string, request: Request): Promise<Response> {
  const file = resolveAsset(root, request.url);
  if (!file) return new Response(null, { status: 403 });
  let data: Uint8Array<ArrayBuffer>;
  try {
    data = new Uint8Array(await readFile(file));
  } catch {
    return new Response(null, { status: 404 });
  }
  const type = TYPES[path.extname(file).slice(1).toLowerCase()] ?? 'application/octet-stream';
  const headers = new Headers({ 'content-type': type, 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', 'content-security-policy': CSP });
  // Lecture par morceaux : <audio> et <video> en ont besoin pour se déplacer dans un fichier.
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '');
  if (range) {
    const from = Number(range[1]);
    const to = range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
    if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${data.length}` } });
    headers.set('content-range', `bytes ${from}-${to}/${data.length}`);
    return new Response(data.subarray(from, to + 1), { status: 206, headers });
  }
  return new Response(data, { headers });
}
