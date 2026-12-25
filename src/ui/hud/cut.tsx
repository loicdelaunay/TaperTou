import type { JSX } from 'preact';
import { useId, useMemo } from 'preact/hooks';
import { grainUrl, wobble } from '../kit/index';
import { useHud } from './model';

/**
 * Étiquettes de la bataille. Même papier que le kit (coins de travers, marge blanc cassé, ombre nette), mais ici
 * chaque étiquette a une taille fixe et s'use vraiment : bords arrachés jusqu'au carton, coins perdus, scotch, plis,
 * roussi. C'est l'idée forte de l'interface : elle encaisse avec la base du joueur.
 */

type Pt = [number, number];

export interface Tear {
  /** Position le long du contour (0..1), demi-largeur et profondeur en px, usure à partir de laquelle elle apparaît. */
  s: number;
  half: number;
  deep: number;
  from: number;
}

/** Déchirures possibles d'une étiquette, toujours les mêmes pour une même graine : l'usure ne fait que les révéler. */
export function tearsOf(seed: number, w: number, h: number): Tear[] {
  const round = 2 * (w + h);
  const n = Math.max(3, Math.min(9, Math.round(round / 130)));
  const start = (wobble(seed, 400) + 1) / 2;
  return Array.from({ length: n }, (_, i) => {
    // Réparties sur tout le tour, dans un ordre d'apparition qui saute d'un côté à l'autre.
    const s = (start + (i * 0.618034) + wobble(seed, 410 + i) * 0.04 + 1) % 1;
    const r = (wobble(seed, 430 + i) + 1) / 2;
    return { s, half: 9 + r * 13, deep: Math.min(h * 0.2, w * 0.2, 7 + r * 11), from: 0.18 + (0.74 * i) / n };
  });
}

const CORNERS: readonly Pt[] = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Contour coupé aux ciseaux, entamé par les déchirures. `bite` = part de leur profondeur que subit cette couche. */
export function ring(seed: number, w: number, h: number, skew: number, grow: number, tears: readonly Tear[], damage: number, bite: number): Pt[] {
  const k = Math.min(skew, w * 0.05, h * 0.09);
  const at = (i: number): Pt => {
    const c = CORNERS[i % 4]!;
    return [
      c[0] * w + wobble(seed, (i % 4) * 2 + 1) * k + (c[0] ? grow : -grow),
      c[1] * h + wobble(seed, (i % 4) * 2 + 2) * k + (c[1] ? grow : -grow),
    ];
  };
  const round = 2 * (w + h);
  const offsets = [0, w, w + h, 2 * w + h, round];
  const open = tears.filter((t) => damage > t.from);
  const pts: Pt[] = [];
  for (let side = 0; side < 4; side++) {
    const a = at(side);
    const b = at(side + 1);
    const long = offsets[side + 1]! - offsets[side]!;
    const nx = -(b[1] - a[1]) / long;
    const ny = (b[0] - a[0]) / long;
    // Quelques facettes de ciseaux, plus un échantillonnage serré là où le bord est arraché.
    const steps = new Set<number>([0]);
    const facets = Math.max(1, Math.round(long / 80));
    for (let i = 1; i < facets; i++) steps.add(i / facets);
    for (const t of open) {
      for (const wrap of [-1, 0, 1]) {
        const c = (t.s + wrap) * round - offsets[side]!;
        for (let i = -5; i <= 5; i++) {
          const x = (c + (i / 5) * t.half) / long;
          if (x > 0 && x < 1) steps.add(Math.round(x * 1000) / 1000);
        }
      }
    }
    for (const x of [...steps].sort((p, q) => p - q)) {
      const s = offsets[side]! + x * long;
      let deep = x === 0 ? 0 : wobble(seed, 30 + side * 17 + Math.round(x * 97)) * 0.9;
      for (const t of open) {
        const d = Math.min(Math.abs(s - t.s * round), round - Math.abs(s - t.s * round));
        if (d >= t.half) continue;
        const u = 1 - d / t.half;
        // Le papier s'arrache en dents irrégulières, de plus en plus creusées quand l'usure augmente.
        const jag = 0.72 + 0.28 * wobble(seed, 600 + Math.round(s));
        deep += t.deep * Math.min(1, u * 1.7) * jag * bite * Math.min(1, 0.55 + (damage - t.from) * 1.2);
      }
      // Près d'un coin, on creuse en diagonale : le coin disparaît au lieu de former une pointe.
      const near = Math.min(x * long, (1 - x) * long);
      const slant = Math.max(0, 1 - near / 14);
      const way = x < 0.5 ? 1 : -1;
      const tx = ((b[0] - a[0]) / long) * way;
      const ty = ((b[1] - a[1]) / long) * way;
      pts.push([a[0] + (b[0] - a[0]) * x + (nx + tx * slant) * deep, a[1] + (b[1] - a[1]) * x + (ny + ty * slant) * deep]);
    }
  }
  return pts;
}

const path = (p: readonly Pt[]): string => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;

/** Point du contour à l'abscisse curviligne `s`, et angle du bord à cet endroit. */
function edgeAt(s: number, w: number, h: number): { x: number; y: number; a: number } {
  const d = s * 2 * (w + h);
  if (d < w) return { x: d, y: 0, a: 0 };
  if (d < w + h) return { x: w, y: d - w, a: 90 };
  if (d < 2 * w + h) return { x: 2 * w + h - d, y: h, a: 180 };
  return { x: 0, y: 2 * (w + h) - d, a: 270 };
}

export type Tone = 'encre' | 'encre3' | 'bulle' | 'recit' | 'baffe' | 'lagon' | 'neon' | 'ok' | 'kraft' | 'rideau';
const FILL: Record<Tone, string> = {
  encre: 'var(--encre-2)', encre3: 'var(--encre-3)', bulle: 'var(--bulle)', recit: 'var(--recit)', baffe: 'var(--baffe)', lagon: 'var(--lagon-2)',
  neon: 'var(--neon-2)', ok: 'var(--ok)', kraft: 'var(--kraft)', rideau: '#7d1526',
};

export interface CutProps {
  w: number;
  h: number;
  seed: number;
  tone?: Tone;
  fill?: string;
  skew?: number;
  margin?: number;
  shadow?: number;
  /** false : reste neuve quoi qu'il arrive à la base. Un nombre, 0..1 : s'use pour une autre raison qu'elle. */
  worn?: boolean | number;
  /** Bord le long duquel se lit un texte : on n'y colle pas de scotch. */
  quiet?: 'top' | 'bottom';
}

/** Fond d'une étiquette de taille fixe, en pixels de maquette (1080p). À placer dans un conteneur en position relative. */
export function Cut({ w, h, seed, tone = 'encre', fill, skew = 5, margin = 3, shadow = 4, worn = true, quiet = 'bottom' }: CutProps): JSX.Element {
  const hud = useHud();
  const damage = worn === true ? hud.wear.value : Number(worn);
  const id = useId();
  const shape = useMemo(() => {
    const tears = tearsOf(seed, w, h);
    const face = path(ring(seed, w, h, skew, 0, tears, damage, 1));
    const rim = path(ring(seed, w, h, skew, margin, tears, damage, 0.86));
    const flesh = damage > 0.18 ? path(ring(seed, w, h, skew, margin, tears, damage, 0.42)) : rim;
    const open = tears.filter((t) => damage > t.from);
    return { face, rim, flesh, open };
  }, [seed, w, h, skew, margin, damage]);
  // On rafistole les premières déchirures, jamais par-dessus un texte : ni le long du bord écrit, ni en haut et en bas
  // des étiquettes basses, ni sur les toutes petites.
  const silent = quiet === 'top' ? 0 : 180;
  const tapes = Math.min(w, h) < 36 ? [] : shape.open.filter((t) => {
    const { a } = edgeAt(t.s, w, h);
    return a !== silent && (h >= 64 || a === 90 || a === 270);
  }).slice(0, 3);
  const burnt = damage > 0.55 ? edgeAt(shape.open[1]?.s ?? 0.1, w, h) : null;
  return (
    <svg class="cut" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      {burnt && (
        <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={burnt.x} cy={burnt.y} r={Math.max(30, Math.min(w, h) * 0.75)}>
          <stop offset="0" stop-color="#1b0d06" stop-opacity="0.85" />
          <stop offset="0.45" stop-color="#54290f" stop-opacity="0.5" />
          <stop offset="1" stop-color="#54290f" stop-opacity="0" />
        </radialGradient>
      )}
      {shadow > 0 && <path d={shape.flesh} transform={`translate(${shadow * 0.6} ${shadow})`} fill="var(--encre)" opacity="0.45" />}
      {shape.flesh !== shape.rim && <path d={shape.flesh} fill="#c99a63" />}
      {shape.flesh !== shape.rim && <path d={shape.flesh} fill="url(#hud-flute)" />}
      {margin > 0 && <path d={shape.rim} fill="var(--bulle)" />}
      <path d={shape.face} fill={fill ?? FILL[tone]} />
      <path d={shape.face} fill="url(#hud-grain)" />
      {burnt && <path d={shape.face} fill={`url(#${id})`} />}
      {damage > 0.36 && <Creases seed={seed} w={w} h={h} many={damage > 0.7} />}
      <path d={shape.face} fill="none" stroke="var(--encre)" stroke-opacity="0.22" stroke-width="1.2" />
      {tapes.map((t) => {
        const e = edgeAt(t.s, w, h);
        const turn = e.a + 90 + wobble(seed, 700 + Math.round(t.s * 100)) * 34;
        return <TapeStrip key={t.s} x={e.x} y={e.y} turn={turn} long={h < 64 ? 26 : Math.min(44, Math.max(28, t.half * 2.1))} />;
      })}
    </svg>
  );
}

/** Plis : une arête claire et son ombre. */
function Creases({ seed, w, h, many }: { seed: number; w: number; h: number; many: boolean }): JSX.Element {
  const line = (i: number): string => {
    const x = w * (0.5 + wobble(seed, 800 + i) * 0.36);
    const lean = wobble(seed, 810 + i) * h * 0.5;
    const mid = wobble(seed, 820 + i) * 6;
    return `M${(x - lean).toFixed(1)} 2L${(x + mid).toFixed(1)} ${(h * 0.5).toFixed(1)}L${(x + lean).toFixed(1)} ${h - 2}`;
  };
  return (
    <g fill="none" stroke-width="1.4">
      {(many ? [0, 1] : [0]).map((i) => (
        <g key={i}>
          <path d={line(i)} stroke="var(--encre)" stroke-opacity="0.35" transform="translate(1.2 0.6)" />
          <path d={line(i)} stroke="#fff" stroke-opacity="0.3" />
        </g>
      ))}
    </g>
  );
}

export function TapeStrip({ x, y, turn, long }: { x: number; y: number; turn: number; long: number }): JSX.Element {
  const a = long / 2;
  // Bouts déchirés à la main, en petites dents.
  const d = `M${-a} -6l2.5 2.4l-2.5 2.4l2.5 2.4l-2.5 2.4l2.4 2.4H${a}l-2.5 -2.4l2.5 -2.4l-2.5 -2.4l2.5 -2.4l-2.4 -2.4Z`;
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(0)})`}>
      <path d={d} fill="var(--encre)" opacity="0.25" transform="translate(0.8 1.4)" />
      <path d={d} fill="#efdfa8" opacity="0.93" />
      <path d={`M${-a + 4} -3H${a - 5}`} stroke="#fff" stroke-opacity="0.55" stroke-width="1.5" />
    </g>
  );
}

/** Motifs partagés par toutes les étiquettes : un seul exemplaire dans la page. */
export function CutDefs(): JSX.Element {
  return (
    <svg class="hud-defs" aria-hidden="true">
      <defs>
        <pattern id="hud-grain" width="96" height="96" patternUnits="userSpaceOnUse">
          <image href={grainUrl()} width="96" height="96" />
        </pattern>
        {/* Cannelure du carton ondulé, visible dans les déchirures. */}
        <pattern id="hud-flute" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(24)">
          <path d="M0 3.5H7" stroke="#8a6238" stroke-width="1.6" stroke-opacity="0.75" />
        </pattern>
      </defs>
    </svg>
  );
}

/** Tête de punaise : plantée au bord d'une étiquette. */
export function Pin({ x, y, color = 'var(--baffe)' }: { x: string; y: string; color?: string }): JSX.Element {
  return (
    <svg class="hud-pin" viewBox="0 0 20 22" style={{ left: x, top: y }} aria-hidden="true">
      <ellipse cx="11.5" cy="14" rx="7.5" ry="6.5" fill="var(--encre)" opacity="0.4" />
      <circle cx="10" cy="10" r="8" fill={color} stroke="var(--encre)" stroke-opacity="0.35" />
      <circle cx="10" cy="9.4" r="4.6" fill="#fff" opacity="0.16" />
      <ellipse cx="7.4" cy="6.6" rx="2.6" ry="1.8" fill="#fff" opacity="0.75" transform="rotate(-32 7.4 6.6)" />
    </svg>
  );
}
