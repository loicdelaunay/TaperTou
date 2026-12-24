import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { type Frame, art, assetUrl, icon } from '../../app/assets';
import { type AgeId, type TurretType, type UnitDef, UNITS } from '../../sim/index';
import { useHud } from './model';

/** Images de l'interface : portraits, morceaux de planches teints à la couleur d'un joueur, icônes. Rien n'est jamais bloquant. */

/* ───────────────────────── Planches ───────────────────────── */

const files = new Map<string, Promise<HTMLImageElement | null>>();
function loadFile(file: string): Promise<HTMLImageElement | null> {
  let p = files.get(file);
  if (!p) {
    p = new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = assetUrl(file);
    });
    files.set(file, p);
    // L'image source pèse lourd une fois décodée : elle est relâchée dès que ses vignettes sont faites.
    void p.then(() => setTimeout(() => files.delete(file), 4000));
  }
  return p;
}

type Box = readonly [number, number, number, number];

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
    const paste = (): void => c.drawImage(img, cloth[0], cloth[1], cloth[2], cloth[3], 0, 0, cv.width, cv.height);
    paste();
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = color;
    c.fillRect(0, 0, cv.width, cv.height);
    c.globalCompositeOperation = 'destination-in';
    paste();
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
    dressed.set(key, p);
  }
  return p;
}

function useUrl(make: () => Promise<string | null>, key: string): string | null {
  const [url, set] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    set(null);
    make().then((u) => on && set(u), () => {});
    return () => {
      on = false;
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

/** Buste d'une unité, fourni par le moteur de rendu ; en attendant, une silhouette de carton. */
export function Portrait({ def, color, class: cls = '' }: { def: string; color: string; class?: string }): JSX.Element {
  const { view } = useHud();
  const key = `${def}|${color}`;
  const url = useUrl(() => {
    let p = faces.get(key);
    const sheet = UNITS[def];
    if (!sheet) return Promise.resolve(null);
    if (!p) {
      p = view.units.portrait(sheet, color, 192).catch(() => null);
      faces.set(key, p);
    }
    return p;
  }, key);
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
  gold: [['#ffcf33', 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z'], ['#b97f0a', 'M12 7l1.5 3.4 3.7.4-2.8 2.4.9 3.6L12 14.9 8.7 16.8l.9-3.6L6.800 10.800l3.700-.4Z']],
  pop: [['#e8b28a', 'M7 5a3.300 3.300 0 1 0 0 6.600A3.300 3.300 0 0 0 7 5ZM17 5a3.300 3.300 0 1 0 0 6.600A3.300 3.300 0 0 0 17 5Z'], ['#17a3b8', 'M1.500 19c0-4 2.500-6 5.500-6s5.500 2 5.500 6ZM11.500 19c0-4 2.500-6 5.500-6s5.500 2 5.500 6Z']],
  clock: [['#dfd9e6', 'M12 4a8.500 8.500 0 1 0 0 17a8.500 8.500 0 0 0 0-17Z'], ['#1a1126', 'M11.200 7h1.600v5.200l3.600 2-.8 1.400-4.400-2.500Z']],
  hourglass: [['#d6ad78', 'M5 3h14v3H5ZM5 18h14v3H5Z'], ['#ffcf33', 'M7 6h10c0 4-3 5-3.800 6 .8 1 3.800 2 3.800 6H7c0-4 3-5 3.800-6C10 11 7 10 7 6Z']],
  xp: [['#17a3b8', 'M12 2.500l8.500 9H16V21H8v-9.500H3.500Z'], ['#ffcf33', 'M12 8l1.200 2.600 2.800.300-2.100 1.900.6 2.800L12 14.200l-2.500 1.400.6-2.800L8 10.900l2.800-.3Z']],
  lock: [['#8d86a0', 'M7 11V8a5 5 0 0 1 10 0v3h-2.600V8a2.400 2.400 0 0 0-4.800 0v3Z'], ['#ffcf33', 'M4.500 10.500h15V21h-15Z'], ['#1a1126', 'M11 14h2v4h-2Z']],
  check: [['#3b9c36', 'M4 12.500l3-3 3.300 3.300L17.500 5.500l3 2.900L10.300 18.800Z']],
  cross: [['#f2471f', 'M5 7.500L7.500 5 12 9.500 16.500 5 19 7.500 14.500 12 19 16.500 16.500 19 12 14.500 7.500 19 5 16.500 9.500 12Z']],
  chat: [['#fbfaf4', 'M3 5h18v11H11l-5 5v-5H3Z'], ['#1a1126', 'M7 9.500h2v2H7ZM11 9.500h2v2h-2ZM15 9.500h2v2h-2Z']],
  attack: [['#f2471f', 'M12 2.500a9.500 9.500 0 1 0 0 19a9.500 9.500 0 0 0 0-19Zm0 3.500a6 6 0 1 1 0 12a6 6 0 0 1 0-12Z'], ['#f2471f', 'M12 9.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 0 0 0-5Z']],
  defend: [['#17a3b8', 'M12 2.500l8 3v6c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10v-6Z'], ['#fbfaf4', 'M12 6v12c-2.700-1.200-4.700-3.300-4.700-6.500V7.700Z']],
  spectate: [['#fbfaf4', 'M1.500 12C5 6.500 8.500 5 12 5s7 1.500 10.500 7C19 17.500 15.500 19 12 19s-7-1.500-10.500-7Z'], ['#7a3ff2', 'M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8Z']],
  flag: [['#d6ad78', 'M5 2.500h2.200V22H5Z'], ['#f2471f', 'M7.200 4l12 4-12 5Z']],
  skull: [['#fbfaf4', 'M12 3c5 0 8.500 3.400 8.500 8 0 3-1.500 4.800-3.500 5.800V20H7v-3.200C5 15.800 3.500 14 3.500 11 3.500 6.400 7 3 12 3Z'], ['#1a1126', 'M8.500 9.500a2 2 0 1 0 0 4a2 2 0 0 0 0-4ZM15.500 9.500a2 2 0 1 0 0 4a2 2 0 0 0 0-4Z']],
  mine: [['#7a4a2b', 'M2.500 9h19l-2.500 8H5Z'], ['#ffcf33', 'M5 9l2-3.500L10 7l2.500-3L15 6.500 18 5l1 4Z'], ['#46365f', 'M7.500 16.500a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400ZM16.500 16.500a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400Z']],
  wall: [['#9a93ab', 'M2.500 5h4v3h3V5h5v3h3V5h4v15h-19Z'], ['#5d5570', 'M2.500 12h19v1.200h-19ZM8 8.500h1.200V12H8ZM15 13.200h1.200V20H15Z']],
  trap: [['#8d86a0', 'M2 18l2-7 2 5 2-7 2.500 7L12 8l1.500 8L16 9l2 7 2-5 2 7Z'], ['#7a4a2b', 'M2 18h20v3H2Z']],
  socket: [['#9a93ab', 'M5 5h14v3l-2 1.500v7L19 18v3H5v-3l2-1.500v-7L5 8Z']],
  book: [['#fbfaf4', 'M2.500 5c4-1.500 7-1 9.500 1 2.500-2 5.500-2.500 9.500-1v14c-4-1.500-7-1-9.500 1-2.500-2-5.500-2.500-9.500-1Z'], ['#7a3ff2', 'M11.300 6.500h1.400V20h-1.400Z']],
  settings: [['#8d86a0', 'M10.500 2.500h3l.5 2.700 2 .9 2.300-1.600 2.100 2.100-1.600 2.300.9 2 2.800.6v3l-2.800.5-.9 2 1.600 2.300-2.100 2.100L16 19.800l-2 .9-.5 2.800h-3L10 20.700l-2-.9-2.300 1.600-2.100-2.100L5.200 17l-.9-2-2.800-.5v-3l2.800-.6.9-2-1.600-2.300 2.100-2.100L8 6.100l2-.9Z'], ['#2d2140', 'M12 9a3.500 3.500 0 1 0 0 7a3.500 3.500 0 0 0 0-7Z']],
  play: [['#ffcf33', 'M6 3.500l14 8.500-14 8.500Z']],
  pause: [['#17a3b8', 'M5 4h5v16H5ZM14 4h5v16h-5Z']],
  speed: [['#f2471f', 'M3 5l8 7-8 7ZM12 5l9 7-9 7Z']],
  strike0: [['#f2471f', 'M20 3L9 9.500a5.500 5.500 0 1 0 5.500 6Z'], ['#46365f', 'M9.500 11a4 4 0 1 0 0 8a4 4 0 0 0 0-8Z']],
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
            <circle cx="12" cy="12" r="11.500" fill="var(--bulle)" />
            <circle cx="12" cy="12" r="9.500" fill="var(--kraft)" />
            <text x="12" y="16.500" text-anchor="middle" font-family="var(--titre)" font-size="13" fill="var(--encre)">{name[0]?.toUpperCase()}</text>
          </>
        )}
    </svg>
  );
}
