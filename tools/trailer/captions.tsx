import type { JSX } from 'preact';
import { Frame, type Tone } from '../../src/ui/kit/index';

/** Carton de texte : pancarte descendue des cintres (haut), étiquette (bas) ou affiche (centre). */
export interface Caption {
  from: number;
  to: number;
  text: string;
  /** Seconde ligne, plus petite. */
  under?: string;
  place?: 'top' | 'low' | 'centre';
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
  const swing = place === 'top' ? Math.sin((t - c.from) * 9) * 2.2 * Math.exp(-(t - c.from) * 2.6) : 0;
  const tilt = (c.tilt ?? (place === 'top' ? -1 : -2.2)) + swing;
  const move = place === 'top' ? `translate(-50%, ${(inside - 1 - gone * 1.3) * 420}px)`
    : place === 'low' ? `translate(${(inside - 1 - gone * 1.2) * 900}px, 0)`
      : `translate(-50%, -50%) scale(${inside * (1 - 0.35 * gone)})`;
  return (
    <div class={`carton ${place}`} style={{ transform: `${move} rotate(${tilt}deg)`, opacity: place === 'centre' ? 1 - gone : 1 }}>
      {place === 'top' && <i class="ficelles" />}
      <div class="case carton-corps">
        <Frame tone={c.tone ?? 'bulle'} seed={c.seed ?? c.text.length * 7 + 3} skew={9} shadow={9} margin={7} />
        <b style={{ fontSize: `${size}px` }}>{c.text}</b>
        {c.under && <span style={{ fontSize: `${size * 0.42}px` }}>{c.under}</span>}
      </div>
    </div>
  );
}

export const Captions = ({ list, t }: { list: readonly Caption[]; t: number }): JSX.Element => (
  <>{list.map((c) => <Card key={`${c.from}${c.text}`} c={c} t={t} />)}</>
);
