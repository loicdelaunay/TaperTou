import type { JSX } from 'preact';
import { art, assetUrl } from '../../src/app/assets';
import './captions.css';
import { Case, type Tone } from '../../src/ui/kit/index';

/** Carton de texte : pancarte descendue des cintres (haut), étiquette (bas) ou affiche (centre). */
export interface Caption {
  from: number;
  to: number;
  text: string;
  /** Seconde ligne, plus petite. */
  under?: string;
  /** side : à droite, sous la barre du haut, quand l'interface du jeu est visible. */
  place?: 'top' | 'low' | 'centre' | 'side';
  tone?: Tone;
  size?: number;
  /** Penché, en degrés. */
  tilt?: number;
  seed?: number;
}

const IN = 0.34;
const OUT = 0.16;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** Dépasse un peu, puis revient : un carton a du poids. */
const drop = (t: number): number => {
  const u = clamp01(t) - 1;
  return 1 + 2.4 * u * u * u + 1.4 * u * u;
};

function Card({ c, t }: { c: Caption; t: number }): JSX.Element | null {
  if (t < c.from || t >= c.to) return null;
  const inside = drop((t - c.from) / IN);
  const gone = clamp01((t - (c.to - OUT)) / OUT) ** 2;
  const place = c.place ?? 'low';
  const size = c.size ?? (place === 'centre' ? 150 : 92);
  // Se balance un peu au bout de ses ficelles, de moins en moins.
  const hung = place === 'top' || place === 'side';
  const swing = hung ? Math.sin((t - c.from) * 9) * 2.2 * Math.exp(-(t - c.from) * 2.6) : 0;
  const tilt = (c.tilt ?? (place === 'top' ? -1 : place === 'side' ? 1.6 : -2.2)) + swing;
  const move = place === 'top' ? `translate(-50%, ${(inside - 1 - gone * 1.3) * 420}px)`
    : place === 'low' ? `translate(${(inside - 1 - gone * 1.2) * 900}px, 0)`
      : place === 'side' ? `translate(${(1 - inside + gone * 1.2) * 1000}px, 0)`
        : `translate(-50%, -50%) scale(${inside * (1 - 0.35 * gone)})`;
  return (
    <div class={`carton ${place}`} style={{ transform: `${move} rotate(${tilt}deg)`, opacity: place === 'centre' ? 1 - gone : 1 }}>
      {place === 'top' && <i class="ficelles" />}
      <Case tone={c.tone ?? 'bulle'} seed={c.seed ?? c.text.length * 7 + 3} skew={9} shadow={9} margin={7} class="carton-corps">
        <b style={{ fontSize: `${size}px` }}>{c.text}</b>
        {c.under && <span style={{ fontSize: `${size * 0.42}px` }}>{c.under}</span>}
      </Case>
    </div>
  );
}

export const Captions = ({ list, t }: { list: readonly Caption[]; t: number }): JSX.Element => (
  <>{list.map((c) => <Card key={`${c.from}${c.text}`} c={c} t={t} />)}</>
);

/** Affiche du jeu : le fond avance lentement, le logo tombe et rebondit, puis les étiquettes se posent. */
export function Poster({ under, note, t, seconds }: { under?: string; note?: string; t: number; seconds: number }): JSX.Element {
  const cover = art('cover_b');
  const logo = art('logo_b');
  const fall = drop(t / 0.42);
  const push = 1.04 + 0.07 * (t / seconds);
  return (
    <div class="affiche" style={{ overflow: 'hidden' }}>
      {cover && <img src={assetUrl(cover.file)} alt="" style={{ left: 0, top: 0, width: '1920px', transform: `scale(${push})`, transformOrigin: '62% 60%' }} />}
      {logo && (
        <img src={assetUrl(logo.file)} alt="" style={{
          left: '470px', top: '120px', width: '900px', transform: `translate(-50%, ${(fall - 1) * 900}px) rotate(${-3 + Math.sin(t * 8) * 3 * Math.exp(-t * 3)}deg)`,
          filter: 'drop-shadow(0 14px 0 #1a112688)',
        }} />
      )}
      {under && <Card t={t} c={{ from: 0.55, to: seconds + 1, text: under, place: 'low', size: 76, tone: 'recit' }} />}
      {note && <div class="affiche-note"><Card t={t} c={{ from: 0.95, to: seconds + 1, text: note, place: 'low', size: 44, tone: 'encre', seed: 41, tilt: -1.4 }} /></div>}
    </div>
  );
}

/** Pointeur en carton, pour suivre ce que fait le joueur : une capture ne montre jamais le vrai. */
export const Pointer = ({ x, y, pressed }: { x: number; y: number; pressed: boolean }): JSX.Element => (
  <svg class="souris" viewBox="0 0 74 92" style={{ transform: `translate(${x - 8}px, ${y - 6}px) scale(${pressed ? 0.82 : 1})` }}>
    <path d="M8 6 L62 50 L37 53 L52 82 L39 88 L25 58 L8 74 Z" fill="#fbfaf4" stroke="#1a1126" stroke-width="6" stroke-linejoin="round" />
    <path d="M14 18 L46 45 L28 47 Z" fill="#ffcf33" />
  </svg>
);
