/**
 * Accès aux images empaquetées (public/assets). Les manifestes sont produits par tools/art/pack.py.
 * Une image absente ne casse jamais le jeu : on retombe sur la plus proche disponible, ou sur null.
 */

/** [x, y, l, h, ancreX, ancreY] dans l'atlas, puis [x, y, l, h] de la couche de tissu (demi-résolution) si elle existe. */
export type Frame = [number, number, number, number, number, number] | [number, number, number, number, number, number, number, number, number, number];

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

let cache: Promise<Manifests> | null = null;
let ready: Manifests = { units: {}, art: {} };

async function json<T>(file: string): Promise<T | null> {
  try {
    const r = await fetch(assetUrl(file));
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** Charge les manifestes une seule fois. À attendre avant tout rendu. */
export function loadManifests(): Promise<Manifests> {
  cache ??= Promise.all([json<Manifests['units']>('units/units.json'), json<Manifests['art']>('art/art.json')]).then(([units, art]) => {
    ready = { units: units ?? {}, art: art ?? {} };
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
