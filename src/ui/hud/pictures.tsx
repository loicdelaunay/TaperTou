import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { type Box, type Frame, art, assetUrl, dyeCloth, icon, insist } from '../../app/assets';
import type { BattleRenderer } from '../../render/contracts';
import { SHOP_ROLES, UNITS, unitFor, type AgeId, type RaceId, type TurretType, type UnitDef } from '../../sim/index';
import { useHud } from './model';

/** Images de l'interface : portraits, morceaux de planches teints à la couleur d'un joueur, icônes. Rien n'est jamais bloquant. */

/* ───────────────────────── Planches ───────────────────────── */

const files = new Map<string, Promise<HTMLImageElement | null>>();
function loadFile(file: string): Promise<HTMLImageElement | null> {
  let p = files.get(file);
  if (!p) {
    p = insist(() => new Promise<HTMLImageElement>((done, fail) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = fail;
      img.src = assetUrl(file);
    })).catch(() => null);
    files.set(file, p);
    // L'image source pèse lourd une fois décodée : elle est relâchée dès que ses vignettes sont faites.
    void p.then(() => setTimeout(() => files.delete(file), 4000));
  }
  return p;
}

/** Découpe une image, pose par-dessus son tissu teint, et réduit le tout. Renvoie une adresse utilisable partout. */
async function dress(file: string, from: Box, cloth: Box | null, color: string, max: number): Promise<string | null> {
  const img = await loadFile(file);
  if (!img) return null;
  const k = Math.min(1, max / Math.max(from[2], from[3]));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(from[2] * k));
  cv.height = Math.max(1, Math.round(from[3] * k));
  const g = cv.getContext('2d');
  if (!g) return null;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, from[0], from[1], from[2], from[3], 0, 0, cv.width, cv.height);
  if (cloth) {
    const layer = document.createElement('canvas');
    layer.width = cv.width;
    layer.height = cv.height;
    const c = layer.getContext('2d')!;
    c.imageSmoothingQuality = 'high';
    dyeCloth(c, img, cloth, color);
    g.drawImage(layer, 0, 0);
  }
  const blob = await new Promise<Blob | null>((done) => cv.toBlob(done, 'image/webp', 0.9));
  return blob && URL.createObjectURL(blob);
}

const dressed = new Map<string, Promise<string | null>>();
function picture(name: string, frame: number, color: string, max: number): Promise<string | null> {
  const key = `${name}|${frame}|${color}|${max}`;
  let p = dressed.get(key);
  if (!p) {
    const e = art(name);
    const f: Frame | undefined = e?.frames?.[frame];
    if (e && f) p = dress(e.file, [f[0], f[1], f[2], f[3]], f.length > 6 ? [f[6]!, f[7]!, f[8]!, f[9]!] : null, color, max);
    else if (e?.w && e.h) p = dress(e.file, [0, 0, e.w, e.h], e.c ?? null, color, max);
    else return Promise.resolve(null); // pas encore là : on réessaiera au prochain affichage
    remember(dressed, key, p);
  }
  return p;
}

/** Garde une image faite. Celle qui n'est jamais arrivée (connexion coupée) s'oublie : on la redemandera. */
function remember(shelf: Map<string, Promise<string | null>>, key: string, p: Promise<string | null>): void {
  shelf.set(key, p);
  void p.then((url) => url === null && shelf.delete(key), () => shelf.delete(key));
}

function useUrl(make: () => Promise<string | null>, key: string): string | null {
  const [url, set] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    set(null);
    const ask = (): void => void make().then((u) => on && set(u), () => {});
    ask();
    // Le réseau revient : ce qui n'est pas arrivé se redemande, le reste est déjà en mémoire.
    addEventListener('online', ask);
    return () => {
      on = false;
      removeEventListener('online', ask);
    };
  }, [key]);
  return url;
}

/** Image d'une planche (tourelle, base, mur, affiche), teinte à la couleur donnée. `spare` s'affiche si elle manque. */
export function Picture({ name, frame = 0, color = '#ffffff', max = 220, class: cls = '', spare = null }: {
  name: string; frame?: number; color?: string; max?: number; class?: string; spare?: JSX.Element | null;
}): JSX.Element | null {
  const url = useUrl(() => picture(name, frame, color, max), `${name}|${frame}|${color}|${max}`);
  return url ? <img class={`pic ${cls}`} src={url} alt="" draggable={false} /> : spare;
}

export const turretArt = (type: TurretType, age: AgeId): string => `turret_${type}_${age}`;

/* ───────────────────────── Portraits ───────────────────────── */

const faces = new Map<string, Promise<string | null>>();
/** Côté des portraits en pixels : cartes et listes, puis grandes affiches. */
const FACE = 224;
export const BIG_FACE = 480;
export function faceOf(view: BattleRenderer, def: string, color: string, size = FACE): Promise<string | null> {
  const key = `${def}|${color}|${size}`;
  let p = faces.get(key);
  const sheet = UNITS[def];
  if (!p) {
    p = sheet ? view.units.portrait(sheet, color, size).catch(() => null) : Promise.resolve(null);
    remember(faces, key, p);
  }
  return p;
}

/** Buste d'une unité, fourni par le moteur de rendu ; en attendant, une silhouette de carton. */
export function Portrait({ def, color, class: cls = '', big = false }: { def: string; color: string; class?: string; big?: boolean }): JSX.Element {
  const { view } = useHud();
  const size = big ? BIG_FACE : FACE;
  const best = useUrl(() => faceOf(view, def, color, size), `${def}|${color}|${size}`);
  // Sur une machine lente, la grande image se fait attendre : la petite, déjà dans les étiquettes, tient la place.
  const small = useUrl(() => (big ? faceOf(view, def, color) : Promise.resolve(null)), `${def}|${color}|${big}`);
  const url = best ?? small;
  return url ? <img class={`face ${cls}`} src={url} alt="" draggable={false} /> : <Silhouette def={UNITS[def]} color={color} class={cls} />;
}

function Silhouette({ def, color, class: cls }: { def: UnitDef | undefined; color: string; class: string }): JSX.Element {
  return (
    <span class={`face vide ${cls}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path d="M12 104C12 74 30 66 38 62C28 54 25 42 28 30C31 14 42 8 51 8C64 8 73 18 73 33C73 45 69 55 62 62C72 66 90 74 90 104Z" fill="var(--bulle)" />
        <path d="M18 104C18 80 34 71 45 67V60C35 54 31 43 34 32C36 20 44 14 51 14C60 14 67 22 67 34C67 45 63 54 57 59V67C68 71 84 80 84 104Z" fill="var(--encre-3)" />
        <path d="M34 78C42 86 60 86 68 78L72 104H30Z" fill={color} />
      </svg>
      {def && <Ico name={def.role === 'summon' ? 'raise' : def.role} size={34} />}
    </span>
  );
}

/* ───────────────────────── Icônes ───────────────────────── */

/** Dessins de secours des icônes indispensables, sur une grille de 24 : [couleur, tracé]... */
const GLYPHS: Record<string, readonly (readonly [string, string])[]> = {
  gold: [['#ffcf33', 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z'], ['#b97f0a', 'M12 7l1.5 3.4 3.7.4-2.8 2.4.9 3.6L12 14.9 8.7 16.8l.9-3.6L6.8 10.8l3.7-.4Z']],
  pop: [['#e8b28a', 'M7 5a3.3 3.3 0 1 0 0 6.6A3.3 3.3 0 0 0 7 5ZM17 5a3.3 3.3 0 1 0 0 6.6A3.3 3.3 0 0 0 17 5Z'], ['#17a3b8', 'M1.5 19c0-4 2.5-6 5.5-6s5.5 2 5.5 6ZM11.5 19c0-4 2.5-6 5.5-6s5.5 2 5.5 6Z']],
  clock: [['#dfd9e6', 'M12 4a8.5 8.5 0 1 0 0 17a8.5 8.5 0 0 0 0-17Z'], ['#1a1126', 'M11.2 7h1.6v5.2l3.6 2-.8 1.4-4.4-2.5Z']],
  hourglass: [['#d6ad78', 'M5 3h14v3H5ZM5 18h14v3H5Z'], ['#ffcf33', 'M7 6h10c0 4-3 5-3.8 6 .8 1 3.8 2 3.8 6H7c0-4 3-5 3.8-6C10 11 7 10 7 6Z']],
  xp: [['#17a3b8', 'M12 2.5l8.5 9H16V21H8v-9.5H3.5Z'], ['#ffcf33', 'M12 8l1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 14.2l-2.5 1.4.6-2.8L8 10.9l2.8-.3Z']],
  lock: [['#8d86a0', 'M7 11V8a5 5 0 0 1 10 0v3h-2.6V8a2.4 2.4 0 0 0-4.8 0v3Z'], ['#ffcf33', 'M4.5 10.5h15V21h-15Z'], ['#1a1126', 'M11 14h2v4h-2Z']],
  check: [['#3b9c36', 'M4 12.5l3-3 3.3 3.3L17.5 5.5l3 2.9L10.3 18.8Z']],
  cross: [['#f2471f', 'M5 7.5L7.5 5 12 9.5 16.5 5 19 7.5 14.5 12 19 16.5 16.5 19 12 14.5 7.5 19 5 16.5 9.5 12Z']],
  chat: [['#fbfaf4', 'M3 5h18v11H11l-5 5v-5H3Z'], ['#1a1126', 'M7 9.5h2v2H7ZM11 9.5h2v2h-2ZM15 9.5h2v2h-2Z']],
  attack: [['#f2471f', 'M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 0 0 0-19Zm0 3.5a6 6 0 1 1 0 12a6 6 0 0 1 0-12Z'], ['#f2471f', 'M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5Z']],
  defend: [['#17a3b8', 'M12 2.5l8 3v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10v-6Z'], ['#fbfaf4', 'M12 6v12c-2.7-1.2-4.7-3.3-4.7-6.5V7.7Z']],
  spectate: [['#fbfaf4', 'M1.5 12C5 6.5 8.5 5 12 5s7 1.5 10.5 7C19 17.5 15.5 19 12 19s-7-1.5-10.5-7Z'], ['#7a3ff2', 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8Z']],
  flag: [['#d6ad78', 'M5 2.5h2.2V22H5Z'], ['#f2471f', 'M7.2 4l12 4-12 5Z']],
  skull: [['#fbfaf4', 'M12 3c5 0 8.5 3.4 8.5 8 0 3-1.5 4.8-3.5 5.8V20H7v-3.2C5 15.8 3.5 14 3.5 11 3.5 6.4 7 3 12 3Z'], ['#1a1126', 'M8.5 9.5a2 2 0 1 0 0 4a2 2 0 0 0 0-4ZM15.5 9.5a2 2 0 1 0 0 4a2 2 0 0 0 0-4Z']],
  mine: [['#7a4a2b', 'M2.5 9h19l-2.5 8H5Z'], ['#ffcf33', 'M5 9l2-3.5L10 7l2.5-3L15 6.5 18 5l1 4Z'], ['#46365f', 'M7.5 16.5a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4ZM16.5 16.5a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4Z']],
  wall: [['#9a93ab', 'M2.5 5h4v3h3V5h5v3h3V5h4v15h-19Z'], ['#5d5570', 'M2.5 12h19v1.2h-19ZM8 8.5h1.2V12H8ZM15 13.2h1.2V20H15Z']],
  trap: [['#8d86a0', 'M2 18l2-7 2 5 2-7 2.5 7L12 8l1.5 8L16 9l2 7 2-5 2 7Z'], ['#7a4a2b', 'M2 18h20v3H2Z']],
  socket: [['#9a93ab', 'M5 5h14v3l-2 1.5v7L19 18v3H5v-3l2-1.5v-7L5 8Z']],
  book: [['#fbfaf4', 'M2.5 5c4-1.5 7-1 9.5 1 2.5-2 5.5-2.5 9.5-1v14c-4-1.5-7-1-9.5 1-2.5-2-5.5-2.5-9.5-1Z'], ['#7a3ff2', 'M11.3 6.5h1.4V20h-1.4Z']],
  settings: [['#8d86a0', 'M10.5 2.5h3l.5 2.7 2 .9 2.3-1.6 2.1 2.1-1.6 2.3.9 2 2.8.6v3l-2.8.5-.9 2 1.6 2.3-2.1 2.1L16 19.8l-2 .9-.5 2.8h-3L10 20.7l-2-.9-2.3 1.6-2.1-2.1L5.2 17l-.9-2-2.8-.5v-3l2.8-.6.9-2-1.6-2.3 2.1-2.1L8 6.1l2-.9Z'], ['#2d2140', 'M12 9a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7Z']],
  play: [['#ffcf33', 'M6 3.5l14 8.5-14 8.5Z']],
  pause: [['#17a3b8', 'M5 4h5v16H5ZM14 4h5v16h-5Z']],
  speed: [['#f2471f', 'M3 5l8 7-8 7ZM12 5l9 7-9 7Z']],
  strike0: [['#f2471f', 'M20 3L9 9.5a5.5 5.5 0 1 0 5.5 6Z'], ['#46365f', 'M9.5 11a4 4 0 1 0 0 8a4 4 0 0 0 0-8Z']],
};

/** Icône des planches icons_*, avec un dessin de secours pour les plus importantes. Taille en pixels de maquette. */
export function Ico({ name, size, class: cls = '' }: { name: string; size: number; class?: string }): JSX.Element {
  const box = { width: `calc(${size} * var(--u))`, height: `calc(${size} * var(--u))` };
  const i = icon(name);
  if (i) {
    const cols = i.w / i.size;
    const rows = i.h / i.size;
    return (
      <i
        class={`ico ${cls}`} aria-hidden="true"
        style={{
          ...box, backgroundImage: `url(${i.url})`, backgroundSize: `${cols * 100}% ${rows * 100}%`,
          backgroundPosition: `${cols > 1 ? (100 * (i.x / i.size)) / (cols - 1) : 0}% ${rows > 1 ? (100 * (i.y / i.size)) / (rows - 1) : 0}%`,
        }}
      />
    );
  }
  const glyph = GLYPHS[name.startsWith('strike') ? 'strike0' : name];
  return (
    <svg class={`ico ${cls}`} viewBox="-1 -1 26 26" style={box} aria-hidden="true">
      {glyph
        ? (
          <>
            {glyph.map(([, d]) => <path key={d} d={d} fill="var(--bulle)" stroke="var(--bulle)" stroke-width="3" stroke-linejoin="round" />)}
            {glyph.map(([c, d]) => <path key={d} d={d} fill={c} fill-rule="evenodd" />)}
          </>
        )
        : (
          <>
            <circle cx="12" cy="12" r="11.5" fill="var(--bulle)" />
            <circle cx="12" cy="12" r="9.5" fill="var(--kraft)" />
            <text x="12" y="16.5" text-anchor="middle" font-family="var(--titre)" font-size="13" fill="var(--encre)">{name[0]?.toUpperCase()}</text>
          </>
        )}
    </svg>
  );
}

/** Prépare à l'avance ce que le prochain âge montrera : l'affiche et les portraits arrivent sans blanc. */
export function warm(view: BattleRenderer, race: RaceId, age: AgeId, color: string): void {
  void picture(`era_${race}_${age}`, 0, color, 1500);
  if (age < 5) void picture(`base_${race}_${age + 1}`, 0, color, 260);
  for (const role of SHOP_ROLES) if (role !== 'champion') void faceOf(view, unitFor(race, age, role).id, color);
}
