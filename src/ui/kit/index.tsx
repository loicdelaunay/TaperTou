import type { ComponentChildren, CSSProperties, HTMLAttributes, JSX } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';

/**
 * Kit d'interface « bande dessinée ». Tout panneau est une case : un quadrilatère un peu de travers,
 * tracé à l'encre, avec une ombre décalée nette. La forme dépend de `seed`, donc elle est stable.
 */

export type Tone = 'recit' | 'bulle' | 'encre' | 'baffe' | 'lagon' | 'neon' | 'ok';
const FILL: Record<Tone, string> = {
  recit: 'var(--recit)', bulle: 'var(--bulle)', encre: 'var(--encre-2)', baffe: 'var(--baffe)', lagon: 'var(--lagon)', neon: 'var(--neon)', ok: 'var(--ok)',
};
const DARK: ReadonlySet<Tone> = new Set(['encre', 'baffe', 'lagon', 'neon', 'ok']);

export function wobble(seed: number, i: number): number {
  let x = Math.imul(seed * 374761393 + i * 668265263, 1274126177) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 1103515245) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 2147483648 - 1;
}

export function hash(text: string): number {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h % 9973;
}

function useSize<T extends Element>(): [{ current: T | null }, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [size, set] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const read = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      set((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export interface FrameProps {
  tone?: Tone;
  seed?: number;
  /** Amplitude du travers, en px. */
  skew?: number;
  /** Décalage de l'ombre d'encre, 0 pour aucune. */
  shadow?: number;
  stroke?: number;
  fill?: string;
  /** 0..1 : fissures et scotch (interface qui encaisse). */
  damage?: number;
}

/** Tracé d'encre d'une case, à placer dans un conteneur en position relative et isolation: isolate. */
export function Frame({ tone = 'bulle', seed = 1, skew = 5, shadow = 5, stroke = 3.5, fill, damage = 0 }: FrameProps): JSX.Element {
  const [ref, { w, h }] = useSize<SVGSVGElement>();
  const k = Math.min(skew, w * 0.06, h * 0.16);
  const j = (i: number): number => wobble(seed, i) * k;
  const p: [number, number][] = [
    [j(1), j(2)], [w + j(3), j(4)], [w + j(5), h + j(6)], [j(7), h + j(8)],
  ];
  const d = `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
  const cracks = damage > 0.05 ? crackPaths(seed, w, h, damage) : [];
  return (
    <svg ref={ref} class="case-trait" aria-hidden="true">
      {w > 0 && (
        <>
          {shadow > 0 && <path d={d} transform={`translate(${shadow} ${shadow})`} fill="var(--encre)" />}
          <path d={d} fill={fill ?? FILL[tone]} stroke="var(--encre)" stroke-width={stroke} stroke-linejoin="miter" />
          {/* Second trait, plus fin et mal repassé : c'est lui qui donne le côté dessiné. */}
          <path
            d={`M${(p[0]![0] + 2).toFixed(1)} ${(p[0]![1] - 1.5).toFixed(1)}L${(p[1]![0] - w * 0.18).toFixed(1)} ${(p[1]![1] - 2).toFixed(1)}M${(p[2]![0] + 1.5).toFixed(1)} ${(p[2]![1] - h * 0.3).toFixed(1)}L${(p[2]![0] + 2).toFixed(1)} ${p[2]![1].toFixed(1)}`}
            stroke="var(--encre)" stroke-width={1.4} fill="none"
          />
          {cracks.map((c) => <path key={c} d={c} stroke="var(--encre)" stroke-width={1.8} fill="none" stroke-linejoin="bevel" />)}
        </>
      )}
    </svg>
  );
}

function crackPaths(seed: number, w: number, h: number, damage: number): string[] {
  const n = Math.round(damage * 5);
  return Array.from({ length: n }, (_, i) => {
    let x = (wobble(seed, 20 + i) * 0.5 + 0.5) * w;
    let y = wobble(seed, 40 + i) > 0 ? 0 : h;
    const dir = y === 0 ? 1 : -1;
    let s = `M${x.toFixed(1)} ${y.toFixed(1)}`;
    const steps = 3 + (i % 3);
    for (let k = 0; k < steps; k++) {
      x += wobble(seed, 60 + i * 9 + k) * 16;
      y += dir * (h * 0.5 * damage) * (0.25 + 0.2 * Math.abs(wobble(seed, 90 + i * 9 + k)));
      s += `L${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return s;
  });
}

type DivProps = Omit<HTMLAttributes<HTMLDivElement>, 'class' | 'style'>;
export function Case({ children, class: cls = '', style, tone = 'bulle', seed, skew, shadow, stroke, fill, damage, ...rest }: FrameProps & DivProps & {
  children?: ComponentChildren; class?: string; style?: CSSProperties;
}): JSX.Element {
  return (
    <div class={`case ${DARK.has(tone) ? 'sombre' : ''} ${cls}`} {...(style ? { style } : {})} {...rest}>
      <Frame tone={tone} {...(seed !== undefined ? { seed } : {})} {...(skew !== undefined ? { skew } : {})} {...(shadow !== undefined ? { shadow } : {})}
        {...(stroke !== undefined ? { stroke } : {})} {...(fill ? { fill } : {})} {...(damage !== undefined ? { damage } : {})} />
      {children}
    </div>
  );
}

/** Son d'interface : branché par l'application (évite de lier le kit au moteur audio). */
export const uiSound: { play: (id: 'hover' | 'click' | 'back' | 'error') => void } = { play: () => {} };

export function Btn({ children, onClick, tone = 'recit', size = 'normal', disabled = false, title, seed, class: cls = '', autoFocus = false, sound = 'click' }: {
  children: ComponentChildren; onClick?: (e: MouseEvent) => void; tone?: Tone; size?: 'petit' | 'normal' | 'gros'; disabled?: boolean; title?: string;
  seed?: number; class?: string; autoFocus?: boolean; sound?: 'click' | 'back';
}): JSX.Element {
  const id = useId();
  return (
    <button
      type="button" class={`btn ${size} ${DARK.has(tone) ? 'clair' : ''} ${cls}`} disabled={disabled} autoFocus={autoFocus}
      {...(title ? { title } : {})}
      onMouseEnter={() => !disabled && uiSound.play('hover')}
      onClick={(e) => {
        uiSound.play(sound);
        onClick?.(e);
      }}
    >
      <Frame tone={tone} seed={seed ?? hash(id)} skew={4} shadow={size === 'petit' ? 3 : 4} stroke={3} />
      {children}
    </button>
  );
}

/** Jauge avec traînée blanche : on voit ce qui vient d'être perdu. */
export function Gauge({ value, max, color, label, class: cls = '' }: { value: number; max: number; color?: string; label?: string; class?: string }): JSX.Element {
  const pct = max > 0 ? Math.max(0, Math.min(100, (100 * value) / max)) : 0;
  return (
    <div class={`jauge ${cls}`} role="meter" aria-valuenow={Math.round(value)} aria-valuemax={Math.round(max)} aria-label={label ?? ''}
      style={color ? ({ '--couleur': color } as CSSProperties) : {}}>
      <b style={{ width: `${pct}%` }} />
      <i style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ── Infobulle unique, suivant l'élément survolé ── */
interface TipState { x: number; y: number; body: ComponentChildren; below: boolean }
const tip = signal<TipState | null>(null);

/** À étaler sur n'importe quel élément : <button {...tipFor(<b>…</b>)} />. S'affiche aussi au focus clavier. */
export function tipFor(body: ComponentChildren): {
  onPointerEnter: (e: Event) => void; onPointerLeave: () => void; onFocus: (e: Event) => void; onBlur: () => void;
} {
  const show = (e: Event): void => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const below = r.top < innerHeight * 0.35;
    tip.value = { x: r.left + r.width / 2, y: below ? r.bottom + 10 : r.top - 10, body, below };
  };
  const hide = (): void => {
    tip.value = null;
  };
  return { onPointerEnter: show, onPointerLeave: hide, onFocus: show, onBlur: hide };
}

/** À monter une seule fois à la racine. */
export function TipLayer(): JSX.Element | null {
  const t = tip.value;
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (ref.current) setW(ref.current.offsetWidth);
  }, [t]);
  if (!t) return null;
  const left = Math.max(12, Math.min(innerWidth - w - 16, t.x - w / 2));
  return (
    <div ref={ref} class="tip case" role="tooltip" style={{ left: `${left}px`, top: `${t.y}px`, transform: t.below ? 'none' : 'translateY(-100%)', opacity: w ? 1 : 0 }}>
      <Frame tone="bulle" seed={17} skew={5} shadow={5} />
      {t.body}
    </div>
  );
}

export const hideTip = (): void => {
  tip.value = null;
};
