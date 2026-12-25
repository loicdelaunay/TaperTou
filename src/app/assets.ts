/**
 * Accès aux images empaquetées (public/assets). Les manifestes sont produits par tools/art/pack.py.
 * Une image absente ne casse jamais le jeu : on retombe sur la plus proche disponible, ou sur null.
 */

/** [x, y, l, h, ancreX, ancreY] dans l'atlas, puis [x, y, l, h] de la couche de tissu (demi-résolution) si elle existe. */
export type Frame = [number, number, number, number, number, number] | [number, number, number, number, number, number, number, number, number, number];

/** Morceau d'une planche : [x, y, l, h]. */
export type Box = readonly [number, number, number, number];

/** Index des poses d'un personnage. */
export const POSE = { idle: 0, walkA: 1, walkB: 2, walkC: 3, cast: 4, windup: 5, strike: 6, strike2: 7, hurt: 8, ko: 9 } as const;

export interface UnitSheet {
  file: string;
  /** Pixels d'atlas par pixel-monde. */
  k: number;
  /** Hauteur du corps en pixels-monde (sans arme levée ni drapeau). */
  h: number;
  frames: Frame[];
  /** Bouche de l'arme dans la pose de tir, en pixels-monde depuis l'ancre (x vers l'avant, y vers le haut). */
  muzzle: [number, number];
  /** Cadrage du visage dans la pose de repos : [x, y, côté] en pixels d'atlas, relatif au coin de la pose. */
  face: [number, number, number];
}

/**
 * Autres images. Selon le nom :
 *  base_<race>_<âge>, ruin_<race>_<âge>, turret_<type>_<âge> : une image (frames[0]), ancre en bas au centre
 *  wall_<âge> : 3 niveaux · traps : 6 âges · outposts : 3 époques · fx_*, projectiles, power_*, ui_bits : planches
 *  map_<carte>_<sky|far|mid|ground|front>, cover_*, stage_*, era_<race>_<âge>, tex_* : image pleine (w, h)
 *  icons_1..8 : grille d'icônes de `size` px, 8 par ligne, dans l'ordre de `names`
 */
export interface ArtEntry {
  file: string;
  k?: number;
  frames?: Frame[];
  w?: number;
  h?: number;
  /** Couche de tissu des affiches era_*. */
  c?: [number, number, number, number];
  size?: number;
  cols?: number;
  names?: string[];
}

export interface Manifests {
  units: Record<string, UnitSheet>;
  art: Record<string, ArtEntry>;
}

/**
 * Adresse complète, jamais relative : dans une variable CSS, une adresse relative serait lue depuis la feuille de
 * style (assets/index.css) et non depuis la page. Le défaut n'apparaît que dans le jeu construit.
 */
export function assetUrl(file: string): string {
  const local = `${import.meta.env?.BASE_URL ?? './'}assets/${file}`;
  return typeof document === 'undefined' ? local : new URL(local, document.baseURI).href;
}

/* ───────── Téléchargement ───────── */

/** Attentes entre deux essais, en ms : sur la version web, une connexion qui flanche revient souvent en quelques secondes. */
const WAITS: readonly number[] = typeof document === 'undefined' ? [] : [400, 1200, 3000, 6000];
/** Pour ce qui peut se faire attendre sans gêner personne : deux minutes de plus. */
export const PATIENT: readonly number[] = WAITS.length ? [...WAITS, 15000, 30000, 75000] : [];

/** Attend `ms`, ou moins si le réseau revient entre-temps. */
const lull = (ms: number): Promise<void> => new Promise((done) => {
  const wake = (): void => {
    clearTimeout(timer);
    globalThis.removeEventListener?.('online', wake);
    done();
  };
  const timer = setTimeout(wake, ms);
  globalThis.addEventListener?.('online', wake);
});

/** Recommence une demande qui échoue, de plus en plus tard. Rejette après le dernier essai. */
export async function insist<T>(ask: () => Promise<T>, waits = WAITS): Promise<T> {
  for (const ms of waits) {
    try {
      return await ask();
    } catch {
      await lull(ms);
    }
  }
  return ask();
}

/** Contenu d'un fichier du jeu, null s'il n'existe pas. Rejette s'il reste hors d'atteinte : réseau coupé, serveur débordé. */
export const fetchAsset = (url: string, waits?: readonly number[]): Promise<Blob | null> => insist(async () => {
  const r = await fetch(url);
  // Le corps aussi peut être coupé en route : on l'attend ici.
  if (r.ok) return await r.blob();
  if (r.status >= 500 || r.status === 429) throw new Error(`${url} : ${r.status}`);
  return null;
}, waits);

/* ───────── Manifestes ───────── */

let cache: Promise<Manifests> | null = null;
let ready: Manifests = { units: {}, art: {} };

async function json<T>(file: string): Promise<T | null> {
  try {
    const text = await fetchAsset(assetUrl(file)).then((b) => b?.text());
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    // Pas de réseau : la prochaine partie redemandera, au lieu de se jouer en pantins dessinés.
    cache = null;
    return null;
  }
}

/** Charge les manifestes une seule fois. À attendre avant tout rendu. */
export function loadManifests(): Promise<Manifests> {
  cache ??= Promise.all([json<Manifests['units']>('units/units.json'), json<Manifests['art']>('art/art.json')]).then(([units, art]) => {
    ready = { units: units ?? ready.units, art: art ?? ready.art };
    return ready;
  });
  return cache;
}

export const art = (name: string): ArtEntry | null => ready.art[name] ?? null;

/** Première image disponible parmi plusieurs noms. */
export function artAny(...names: string[]): ArtEntry | null {
  for (const n of names) if (ready.art[n]) return ready.art[n]!;
  return null;
}

/** Planche d'une unité ; à défaut, même rôle dans la même race, puis n'importe quelle unité de la race, puis n'importe laquelle. */
export function unitSheet(id: string): UnitSheet | null {
  const u = ready.units;
  if (u[id]) return u[id]!;
  const [race, age, role] = id.split('_');
  const ids = Object.keys(u);
  const near = (list: string[]): string | undefined =>
    list.sort((a, b) => Math.abs(Number(a.split('_')[1]) - Number(age)) - Math.abs(Number(b.split('_')[1]) - Number(age)))[0];
  const pick = near(ids.filter((x) => x.startsWith(`${race}_`) && x.endsWith(`_${role}`))) ?? ids.find((x) => x.startsWith(`${race}_`)) ?? ids[0];
  return pick ? u[pick]! : null;
}

/**
 * Teint une pièce de tissu et l'étire sur toute la toile de `g`.
 *
 * L'atlas s'arrête au ras du dernier dessin, et le rectangle d'un tissu en dépasse souvent : on n'en dessine que ce qui existe.
 * Le navigateur saurait le faire seul, mais Safari laisse alors une bande de couleur à la place de ce qui manque.
 */
export function dyeCloth(g: CanvasRenderingContext2D, image: ImageBitmap | HTMLImageElement | HTMLCanvasElement, [x, y, w, h]: Box, color: string): void {
  const { width, height } = g.canvas;
  const across = Math.min(w, image.width - x);
  const down = Math.min(h, image.height - y);
  const paste = (): void => g.drawImage(image, x, y, across, down, 0, 0, (width * across) / w, (height * down) / h);
  paste();
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = color;
  g.fillRect(0, 0, width, height);
  // Multiplier peint aussi le vide : on redécoupe le tissu.
  g.globalCompositeOperation = 'destination-in';
  paste();
}

/** Position d'une icône par son nom, pour CSS (background-position) ou canvas. */
export function icon(name: string): { url: string; x: number; y: number; size: number; w: number; h: number } | null {
  for (let i = 1; i <= 8; i++) {
    const e = ready.art[`icons_${i}`];
    const at = e?.names?.indexOf(name) ?? -1;
    if (e && at >= 0) {
      const size = e.size ?? 128;
      const cols = e.cols ?? 8;
      return { url: assetUrl(e.file), x: (at % cols) * size, y: Math.floor(at / cols) * size, size, w: cols * size, h: Math.ceil((e.names?.length ?? 16) / cols) * size };
    }
  }
  return null;
}
