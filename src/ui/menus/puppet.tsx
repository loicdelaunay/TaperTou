import type { CSSProperties, JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { POSE, art, assetUrl, dyeCloth, insist, unitSheet, type Frame, type UnitSheet } from '../../app/assets';
import { PLAYER_COLORS, type AgeId, type RaceId } from '../../sim/index';

/**
 * Marionnettes dans les menus : la même image que sur scène, avec son tissu teint, sans démarrer le moteur WebGL.
 * Toute la géométrie est exprimée en fractions de la hauteur du corps (variable CSS --h, choisie par la feuille de style).
 */

export type Pose = keyof typeof POSE;

/** Teinte de présentation, quand la marionnette ne représente aucun joueur : la même pour chaque peuple partout. */
export const RACE_TINT: Readonly<Record<RaceId, number>> = { humans: 0, reptiles: 3, machines: 4, undead: 8 };

const loading = new Map<string, Promise<HTMLImageElement>>();
const loaded = new Map<string, HTMLImageElement>();

function load(file: string): Promise<HTMLImageElement> {
  let p = loading.get(file);
  if (!p) {
    p = insist(async () => {
      const img = new Image();
      img.src = assetUrl(file);
      await img.decode();
      loaded.set(file, img);
      return img;
    });
    // Connexion coupée trop longtemps : le prochain écran redemandera l'image.
    p.catch(() => loading.delete(file));
    loading.set(file, p);
  }
  return p;
}

/** Prépare les images d'une troupe : sa prochaine pose s'affichera sans attendre. */
export function preloadPuppet(unit: string): void {
  const s = sheetOf(unit);
  if (s) load(s.file).catch(() => {});
}

/** Planche de la troupe ou d'une cousine de la même race. Jamais celle d'un autre peuple : un pantin dessiné trompe moins. */
function sheetOf(unit: string): UnitSheet | null {
  const s = unitSheet(unit);
  return s?.file.startsWith(`units/${raceOf(unit)}_`) ? s : null;
}
const raceOf = (unit: string): RaceId => unit.split('_')[0] as RaceId;

/** Largeur de fenêtre : les images sont redessinées à la bonne finesse quand elle change. */
const width = signal(typeof innerWidth === 'number' ? innerWidth : 1920);
/** Retours du réseau : les images qui n'étaient pas arrivées se redemandent. */
const returns = signal(0);
if (typeof addEventListener === 'function') {
  addEventListener('resize', () => (width.value = innerWidth));
  addEventListener('online', () => returns.value++);
}

/** Toile de travail partagée, pour teindre et découper. */
const dye = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');

/** Dessine une pose dans `cv`, dont l'origine correspond au point (ox, oy) de la pose et l'échelle à `s`. */
function paint(cv: HTMLCanvasElement, img: HTMLImageElement, f: Frame, color: string, ox: number, oy: number, s: number): void {
  const g = cv.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, cv.width, cv.height);
  g.imageSmoothingQuality = 'high';
  const box = [-ox * s, -oy * s, f[2] * s, f[3] * s] as const;
  g.drawImage(img, f[0], f[1], f[2], f[3], ...box);
  if (f.length !== 10) return;
  const [, , , , , , cx, cy, cw, ch] = f;
  if (!dye) return;
  dye.canvas.width = cw;
  dye.canvas.height = ch;
  dyeCloth(dye, img, [cx, cy, cw, ch], color);
  g.drawImage(dye.canvas, 0, 0, cw, ch, ...box);
}

function usePaint(sheet: { file: string } | null, draw: (cv: HTMLCanvasElement, img: HTMLImageElement) => void, deps: unknown[]): { current: HTMLCanvasElement | null } {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!sheet) return;
    let live = true;
    const go = (img: HTMLImageElement): void => {
      if (live && ref.current) draw(ref.current, img);
    };
    const ready = loaded.get(sheet.file);
    if (ready) go(ready);
    else load(sheet.file).then(go, () => {});
    return () => {
      live = false;
    };
  }, [sheet, width.value, returns.value, ...deps]);
  return ref;
}

const cloth = (color: number): string => PLAYER_COLORS[color] ?? PLAYER_COLORS[0];
const dpr = (): number => Math.min(2, globalThis.devicePixelRatio || 1);

/** Marionnette en pied, posée sur ses deux jambes au bas de sa boîte. */
export function Puppet({ unit, color, pose = 'idle', flip = false, shade = false, fit = false, class: cls = '' }: {
  unit: string; color: number; pose?: Pose; flip?: boolean;
  /** Compte l'arme levée dans la hauteur : la pose entière tient dans sa boîte, même immense. */
  fit?: boolean;
  /** Découpée dans du carton noir, bordée de blanc : on devine sans voir. */
  shade?: boolean; class?: string;
}): JSX.Element {
  const sheet = sheetOf(unit);
  const f = sheet?.frames[POSE[pose]];
  const ref = usePaint(f ? sheet : null, (cv, img) => {
    const s = Math.min(1, ((cv.clientWidth || f![2]) * dpr()) / f![2]);
    cv.width = Math.max(1, Math.round(f![2] * s));
    cv.height = Math.max(1, Math.round(f![3] * s));
    paint(cv, img, f!, cloth(color), 0, 0, s);
    if (shade) blacken(cv);
  }, [color, pose, shade]);
  const body = !sheet || !f ? 1 : fit ? Math.max(f[3], f[2] * 1.1) : sheet.h * sheet.k;
  const h = (px: number): string => `calc(var(--h) * ${(px / body).toFixed(4)})`;
  return (
    <span class={`m-pantin ${flip ? 'miroir' : ''} ${cls}`} aria-hidden="true">
      {f
        ? <canvas ref={ref} style={{ width: h(f[2]), height: h(f[3]), left: `calc(50% - ${h(f[4])})`, bottom: h(f[5] - f[3]) }} />
        : <Dummy race={raceOf(unit)} color={shade ? INK : cloth(color)} />}
    </span>
  );
}

const INK = '#2d2140';
/** Remplit la silhouette d'encre et garde un liseré clair, comme la tranche des autres découpes. */
function blacken(cv: HTMLCanvasElement): void {
  const g = cv.getContext('2d')!;
  dye!.canvas.width = cv.width;
  dye!.canvas.height = cv.height;
  dye!.drawImage(cv, 0, 0);
  dye!.globalCompositeOperation = 'source-in';
  dye!.fillStyle = INK;
  dye!.fillRect(0, 0, cv.width, cv.height);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#fbfaf4';
  g.fillRect(0, 0, cv.width, cv.height);
  g.globalCompositeOperation = 'source-atop';
  const m = Math.max(1.5, cv.height * 0.009);
  g.drawImage(dye!.canvas, m, m, cv.width - 2 * m, cv.height - 2 * m);
  g.globalCompositeOperation = 'source-over';
}

/** Portrait carré, cadré comme dans la boutique de la bataille. Le côté est fixé par la feuille de style. */
export function Face({ unit, color, class: cls = '' }: { unit: string; color: number; class?: string }): JSX.Element {
  const sheet = sheetOf(unit);
  const ref = usePaint(sheet, (cv, img) => {
    const [x, y, side] = sheet!.face;
    const n = Math.max(16, Math.round((cv.clientWidth || 64) * dpr()));
    cv.width = cv.height = n;
    paint(cv, img, sheet!.frames[POSE.idle]!, cloth(color), x, y, n / side);
  }, [color]);
  return (
    <span class={`m-visage ${cls}`} aria-hidden="true">
      {sheet ? <canvas ref={ref} /> : <Dummy race={raceOf(unit)} color={cloth(color)} bust />}
    </span>
  );
}

/** Affiche d'un peuple à un âge donné, drapeaux et étoffes à la couleur du joueur. */
export function EraPoster({ race, age, color, class: cls = '' }: { race: RaceId; age: AgeId; color: number; class?: string }): JSX.Element | null {
  const e = art(`era_${race}_${age}`);
  const ref = usePaint(e, (cv, img) => {
    const s = Math.min(1, ((cv.clientWidth || e!.w!) * dpr()) / e!.w!);
    cv.width = Math.round(e!.w! * s);
    cv.height = Math.round(e!.h! * s);
    const [cx, cy, cw, ch] = e!.c ?? [0, 0, 0, 0];
    paint(cv, img, cw ? [0, 0, e!.w!, e!.h!, 0, 0, cx, cy, cw, ch] : [0, 0, e!.w!, e!.h!, 0, 0], cloth(color), 0, 0, s);
  }, [color]);
  return e?.w ? <canvas ref={ref} class={cls} aria-hidden="true" /> : null;
}

/** Bâtiment d'un joueur, tourné vers l'adversaire. Rien si l'image manque : le combattant suffit. */
export function Building({ race, age, color, flip = false, class: cls = '', style }: {
  race: RaceId; age: AgeId; color: number; flip?: boolean; class?: string; style?: CSSProperties;
}): JSX.Element | null {
  const e = art(`base_${race}_${age}`);
  const f = e?.frames?.[0];
  const ref = usePaint(f ? e : null, (cv, img) => {
    const s = Math.min(1, ((cv.clientWidth || f![2]) * dpr()) / f![2]);
    cv.width = Math.round(f![2] * s);
    cv.height = Math.round(f![3] * s);
    paint(cv, img, f!, cloth(color), 0, 0, s);
  }, [color]);
  return f ? <canvas ref={ref} class={`${flip ? 'miroir' : ''} ${cls}`} aria-hidden="true" {...(style ? { style } : {})} /> : null;
}

const ANYONE: readonly RaceId[] = ['humans', 'reptiles', 'machines', 'undead'];
const TURN_MS = 1100;

/** Peuple surprise : les silhouettes des quatre champions défilent, comme une feuille qu'on retourne. */
export function Mystery({ class: cls = '', flip = false, start = 0 }: { class?: string; flip?: boolean; start?: number }): JSX.Element {
  const [i, setI] = useState(start);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setI((n) => n + 1), TURN_MS);
    return () => clearInterval(timer);
  }, []);
  const race = ANYONE[i % 4]!;
  return (
    <span class={`m-mystere ${cls}`} aria-hidden="true">
      <Puppet key={race} unit={`${race}_champion`} color={0} flip={flip} shade />
      <b>?</b>
    </span>
  );
}

/* ───────────────────────── Pantin dessiné ───────────────────────── */

const SKIN: Record<RaceId, string> = { humans: '#e9b48a', reptiles: '#5f9b45', machines: '#a9adb5', undead: '#e8e2cf' };
const HEAD: Record<RaceId, string> = {
  humans: 'M34 30Q34 8 52 8 70 8 70 30L68 44Q60 54 50 53 38 52 35 42Z',
  reptiles: 'M32 34Q30 10 52 12L80 24 86 34 78 42 56 44Q46 54 36 46Z',
  machines: 'M32 12 70 10 72 48 34 50Z',
  undead: 'M32 28Q32 8 51 8 71 8 71 28L68 40 62 42 61 52 42 52 41 43 34 40Z',
};

/** Quand l'image d'un peuple n'est pas encore arrivée : le même genre de pantin, découpé à la main. */
function Dummy({ race, color, bust = false }: { race: RaceId; color: string; bust?: boolean }): JSX.Element {
  const parts: [string, string][] = [
    ['M38 104 50 104 48 142 56 150 56 156 34 156 34 148Z', '#4a3b5c'],
    ['M54 104 67 104 68 142 78 150 78 156 56 156 56 148Z', '#5b4a70'],
    ['M30 60 40 56 32 88 26 104 16 100 22 84Z', SKIN[race]],
    ['M33 54 70 53 74 110 30 111Z', color],
    ['M66 57 76 62 88 80 92 98 82 102 77 88 66 74Z', SKIN[race]],
    [HEAD[race], SKIN[race]],
  ];
  return (
    <svg viewBox={bust ? '18 -2 68 68' : '0 0 104 158'} class="m-dessin">
      {parts.map(([d], i) => <path key={i} d={d} fill="#fbfaf4" stroke="#fbfaf4" stroke-width="7" stroke-linejoin="round" />)}
      {parts.map(([d, fill], i) => <path key={`f${i}`} d={d} fill={fill} stroke="#1a1126" stroke-width="2" stroke-linejoin="round" />)}
      {race === 'humans' && <path d="M31 28Q33 3 52 3 72 3 73 28L73 32 32 34Z" fill="#8d94a0" stroke="#1a1126" stroke-width="2" />}
      {race === 'reptiles' && <path d="M58 37 62 43 66 36 70 41 74 34 78 38 82 33" fill="none" stroke="#fbfaf4" stroke-width="3" />}
      {race === 'undead' && <path d="M46 44V52M51 45V52M56 44V52" stroke="#1a1126" stroke-width="2" />}
      {race === 'machines'
        ? <><circle cx="58" cy="28" r="8" fill="#ffcf33" stroke="#1a1126" stroke-width="3" /><path d="M42 42H64" stroke="#1a1126" stroke-width="3" /></>
        : <><circle cx="48" cy="29" r="4" fill="#1a1126" /><circle cx="61" cy="28" r="4" fill="#1a1126" /></>}
      {[[36, 62], [70, 61], [44, 106], [61, 106]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3.4" fill="#e5ab12" stroke="#6d4d06" />)}
    </svg>
  );
}
