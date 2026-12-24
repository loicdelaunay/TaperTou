import type { MusicScene } from '../contracts';

/**
 * Musiques enregistrées, dans public/assets/music. Tout est facultatif : un fichier absent ou illisible
 * est remplacé par la musique de synthèse (themes.ts).
 *
 * manifest.json, forme courte :  { "tracks": ["menu", "age0", "age0b"] }
 * forme complète :               { "tracks": [{ "id": "age0", "file": "age0.ogg", "gain": 0.9, "fade": 2 }] }
 *
 *  id    menu, lobby, victory, defeat, boss, age0..age5 (calme) et age0b..age5b (bataille)
 *  gain  volume relatif, 1 par défaut
 *  fade  secondes de fondu entre la fin et le début de la boucle, 0 si le fichier boucle déjà tout seul
 */
export interface Track {
  id: string;
  file: string;
  gain: number;
  fade: number;
}
export type Manifest = ReadonlyMap<string, Track>;

/** Fondu de boucle par défaut : un morceau généré a presque toujours un début et une fin audibles. */
const LOOP_FADE = 1.5;

/** Lit un manifeste en ignorant ce qui n'a pas de sens, sans jamais lever d'erreur. */
export function parseManifest(json: unknown): Manifest {
  const out = new Map<string, Track>();
  const root = typeof json === 'object' && json !== null && 'tracks' in json ? json.tracks : json;
  if (!Array.isArray(root)) return out;
  for (const entry of root as unknown[]) {
    const e = (typeof entry === 'string' ? { id: entry } : entry) as Partial<Record<keyof Track, unknown>> | null;
    if (typeof e !== 'object' || e === null || typeof e.id !== 'string' || e.id === '') continue;
    const num = (v: unknown, base: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : base);
    out.set(e.id, { id: e.id, file: typeof e.file === 'string' && e.file ? e.file : `${e.id}.ogg`, gain: num(e.gain, 1), fade: num(e.fade, LOOP_FADE) });
  }
  return out;
}

export type Fetcher = (url: string) => Promise<{ ok: boolean; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

/** Manifeste absent, illisible ou remplacé par une page HTML : on fait comme s'il était vide. */
export async function loadManifest(base: string, get: Fetcher): Promise<Manifest> {
  try {
    const r = await get(`${base}manifest.json`);
    return r.ok ? parseManifest(await r.json()) : new Map();
  } catch {
    return new Map();
  }
}

/** Pistes à jouer pour une scène : [calme, bataille], [unique] ou [] s'il faut la synthèse. */
export function tracksFor(scene: MusicScene, m: Manifest): Track[] {
  if (scene.k === 'silence') return [];
  // Pas de musique de boss : la bataille continue. Pas de musique de salon : celle du menu continue
  const names = scene.k === 'battle' || (scene.k === 'boss' && !m.has('boss')) ? [`age${scene.age}`, `age${scene.age}b`] : scene.k === 'lobby' && !m.has('lobby') ? ['menu'] : [scene.k];
  return names.map((n) => m.get(n)).filter((t) => t !== undefined);
}

/**
 * Fabrique une boucle sans couture : la fin du morceau se fond dans son début, à puissance constante.
 * Le résultat est plus court de `fade` échantillons.
 */
export function seamless(ch: Float32Array, fade: number): Float32Array<ArrayBuffer> {
  const x = Math.min(Math.max(0, Math.floor(fade)), Math.floor(ch.length / 3));
  const n = ch.length - x;
  const out = new Float32Array(n);
  out.set(ch.subarray(0, n));
  for (let i = 0; i < x; i++) {
    const a = ((i + 0.5) / x) * (Math.PI / 2);
    out[i] = ch[i]! * Math.sin(a) + ch[n + i]! * Math.cos(a);
  }
  return out;
}
