import type { ComponentChildren, CSSProperties, HTMLAttributes, JSX } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { icon } from '../../app/assets';
import { Hover } from './hover';
import { within, zone } from './zone';

/**
 * Kit d'interface « papier découpé ». Tout panneau est une étiquette de carton : un quadrilatère un peu de
 * travers, coupé aux ciseaux, avec une marge blanc cassé et une ombre courte et nette. La forme dépend de
 * `seed`, donc elle est stable d'un affichage à l'autre.
 */

export type Tone = 'recit' | 'bulle' | 'encre' | 'baffe' | 'lagon' | 'neon' | 'ok' | 'kraft';
const FILL: Record<Tone, string> = {
  recit: 'var(--recit)', bulle: 'var(--bulle)', encre: 'var(--encre-2)', baffe: 'var(--baffe)', lagon: 'var(--lagon)', neon: 'var(--neon)',
  ok: 'var(--ok)', kraft: 'var(--kraft)',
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

/** Grain de papier, fabriqué une seule fois : une petite tuile de bruit très léger. */
let grain = '';
export function grainUrl(): string {
  if (grain || typeof document === 'undefined') return grain;
  const n = 96;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d');
  if (!g) return '';
  const img = g.createImageData(n, n);
  for (let i = 0; i < n * n; i++) {
    const v = wobble(91, i);
    // Fibres : quelques points sombres et clairs, le reste presque neutre.
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v > 0 ? 255 : 26;
    img.data[i * 4 + 3] = Math.abs(v) > 0.93 ? 34 : Math.abs(v) * 13;
  }
  g.putImageData(img, 0, 0);
  grain = cv.toDataURL();
  return grain;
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
  /** Décalage de l'ombre, 0 pour aucune. */
  shadow?: number;
  /** Largeur de la marge blanc cassé, 0 pour aucune. */
  margin?: number;
  fill?: string;
  /** 0..1 : le carton se déchire et se couvre de scotch (interface qui encaisse). */
  damage?: number;
}

type Pt = [number, number];

/** Contour coupé aux ciseaux : 4 coins de travers, et de petites facettes le long des bords. */
function outline(seed: number, w: number, h: number, skew: number, grow: number, damage: number): Pt[] {
  const k = Math.min(skew, w * 0.06, h * 0.16);
  const c = (i: number): number => wobble(seed, i) * k;
  const corners: Pt[] = [
    [c(1) - grow, c(2) - grow], [w + c(3) + grow, c(4) - grow], [w + c(5) + grow, h + c(6) + grow], [c(7) - grow, h + c(8) + grow],
  ];
  const pts: Pt[] = [];
  corners.forEach((a, side) => {
    const b = corners[(side + 1) % 4]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / 90));
    // Normale vers l'intérieur : les déchirures entaillent le bord.
    const nx = -(b[1] - a[1]) / len;
    const ny = (b[0] - a[0]) / len;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const j = i === 0 ? 0 : wobble(seed, 30 + side * 17 + i) * 1.4;
      pts.push([a[0] + (b[0] - a[0]) * t + nx * j, a[1] + (b[1] - a[1]) * t + ny * j]);
      if (damage > 0.15 && i > 0 && wobble(seed, 200 + side * 13 + i) < damage * 1.5 - 0.75) {
        const deep = (0.35 + 0.65 * damage) * Math.min(15, h * 0.22);
        const m = t + 0.32 / n;
        pts.push([a[0] + (b[0] - a[0]) * m + nx * deep, a[1] + (b[1] - a[1]) * m + ny * deep]);
        const e = t + 0.6 / n;
        pts.push([a[0] + (b[0] - a[0]) * e + nx * 1.5, a[1] + (b[1] - a[1]) * e + ny * 1.5]);
      }
    }
  });
  return pts;
}

const path = (p: Pt[]): string => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;

/** Papier découpé, à placer dans un conteneur en position relative et isolation: isolate. */
export function Frame({ tone = 'bulle', seed = 1, skew = 5, shadow = 4, margin = 3.5, fill, damage = 0 }: FrameProps): JSX.Element {
  const [ref, { w, h }] = useSize<SVGSVGElement>();
  const id = useId();
  if (w === 0) return <svg ref={ref} class="case-trait" aria-hidden="true" />;
  const inner = path(outline(seed, w, h, skew, 0, damage));
  const outer = path(outline(seed, w, h, skew, margin, damage));
  const tapes = damage > 0.3 ? Math.round(damage * 3) : 0;
  return (
    <svg ref={ref} class="case-trait" aria-hidden="true">
      <defs>
        <pattern id={id} width="96" height="96" patternUnits="userSpaceOnUse">
          <image href={grainUrl()} width="96" height="96" />
        </pattern>
      </defs>
      {shadow > 0 && <path d={outer} transform={`translate(${shadow * 0.7} ${shadow})`} fill="var(--encre)" opacity="0.42" />}
      {margin > 0 && <path d={outer} fill="var(--bulle)" />}
      <path d={inner} fill={fill ?? FILL[tone]} />
      <path d={inner} fill={`url(#${id})`} />
      {/* Épaisseur du carton : un filet sombre en bas, un clair en haut. */}
      <path d={inner} fill="none" stroke="var(--encre)" stroke-opacity="0.2" stroke-width="1.2" />
      {Array.from({ length: tapes }, (_, i) => {
        const x = (wobble(seed, 300 + i) * 0.42 + 0.5) * w;
        const y = wobble(seed, 310 + i) > 0 ? 2 : h - 2;
        return (
          <rect key={i} x={x - 19} y={y - 7} width="38" height="14" fill="#ecdca6" opacity="0.9" stroke="var(--encre)" stroke-opacity="0.18"
            transform={`rotate(${(wobble(seed, 320 + i) * 38).toFixed(0)} ${x.toFixed(0)} ${y})`} />
        );
      })}
    </svg>
  );
}

type DivProps = Omit<HTMLAttributes<HTMLDivElement>, 'class' | 'style'>;
export function Case({ children, class: cls = '', style, tone = 'bulle', seed, skew, shadow, margin, fill, damage, ...rest }: FrameProps & DivProps & {
  children?: ComponentChildren; class?: string; style?: CSSProperties;
}): JSX.Element {
  return (
    <div class={`case ${DARK.has(tone) ? 'sombre' : ''} ${cls}`} {...(style ? { style } : {})} {...rest}>
      <Frame tone={tone} {...(seed !== undefined ? { seed } : {})} {...(skew !== undefined ? { skew } : {})} {...(shadow !== undefined ? { shadow } : {})}
        {...(margin !== undefined ? { margin } : {})} {...(fill ? { fill } : {})} {...(damage !== undefined ? { damage } : {})} />
      {children}
    </div>
  );
}

/** Avis punaisé au rideau fermé, quand la scène ne peut pas se montrer. */
export function Notice({ title, class: cls = '', children }: { title: string; class?: string; children: ComponentChildren }): JSX.Element {
  return (
    <div class={`avis ${cls}`} role="alert">
      <Case seed={95} skew={8} shadow={8}><h2>{title}</h2>{children}</Case>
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
      <Frame tone={tone} seed={seed ?? hash(id)} skew={4} shadow={size === 'petit' ? 3 : 4} margin={size === 'petit' ? 2.5 : 3.5} />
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
interface TipState { anchor: HTMLElement; x: number; y: number; body: ComponentChildren; below: boolean }
const tip = signal<TipState | null>(null);

/** Survol, ou doigt posé, nécessaire avant d'afficher une fiche, en ms : en plein combat, on clique sans vouloir lire. */
export const PATIENCE_MS = 420;
let hold = 0;
const hover = new Hover();
if (typeof addEventListener === 'function') {
  // En capture : ces gestes doivent être connus avant que l'élément survolé réagisse.
  const quiet = { capture: true, passive: true };
  addEventListener('pointerover', (e) => hover.over(e.clientX, e.clientY), quiet);
  addEventListener('pointermove', (e) => hover.move(e.clientX, e.clientY), quiet);
  addEventListener('pointerdown', (e) => hover.press(e.clientX, e.clientY), quiet);
}

export const hideTip = (): void => {
  clearTimeout(hold);
  hover.forget();
  tip.value = null;
};

/** À étaler sur n'importe quel élément : <button {...tipFor(<b>…</b>)} />. S'affiche aussi au focus clavier. */
export function tipFor(body: ComponentChildren): {
  onPointerEnter: (e: Event) => void; onPointerLeave: () => void; onFocus: (e: Event) => void; onBlur: () => void;
} {
  const show = (anchor: HTMLElement): void => {
    const r = anchor.getBoundingClientRect();
    const below = r.top < innerHeight * 0.35;
    tip.value = { anchor, x: r.left + r.width / 2, y: below ? r.bottom + 10 : r.top - 10, body, below };
  };
  const focus = (e: Event): void => {
    const el = e.currentTarget as HTMLElement;
    if (el.matches(':focus-visible')) show(el);
  };
  return {
    onPointerEnter: (e) => {
      const el = e.currentTarget as HTMLElement;
      const reveal = (): void => {
        if (el.isConnected) show(el);
      };
      // Au clavier, l'infobulle n'a pas à attendre la souris.
      if (el.matches(':focus-visible')) show(el);
      // Un toucher bref est un clic. Pour lire, on laisse le doigt : en se levant, il quitte l'élément et referme l'infobulle.
      else if ((e as PointerEvent).pointerType === 'touch') hold = window.setTimeout(reveal, PATIENCE_MS);
      else hover.ask(reveal);
    },
    onPointerLeave: hideTip, onFocus: focus, onBlur: hideTip,
  };
}

/** À monter une seule fois à la racine. */
export function TipLayer(): JSX.Element | null {
  const t = tip.value;
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    setW(ref.current.offsetWidth);
    setH(ref.current.offsetHeight);
  }, [t]);
  useEffect(() => {
    if (!t) return;
    // Un élément retiré de la page ne dit pas que la souris l'a quitté : sans ce guet, son infobulle suivrait le joueur d'écran en écran.
    const gone = new MutationObserver(() => !t.anchor.isConnected && hideTip());
    gone.observe(document.body, { childList: true, subtree: true });
    return () => gone.disconnect();
  }, [t]);
  if (!t) return null;
  const left = within(t.x - w / 2, w, 14);
  // Sur un téléphone couché, une longue fiche dépasserait par le haut : elle descend sur ce qu'elle décrit.
  const top = t.below ? t.y : Math.max(t.y, h + 4 + zone.peek().top);
  return (
    <div ref={ref} class="tip case" role="tooltip" style={{ left: `${left}px`, top: `${top}px`, transform: t.below ? 'none' : 'translateY(-100%)', opacity: w ? 1 : 0 }}>
      <Frame tone="bulle" seed={17} skew={5} shadow={5} />
      {t.body}
    </div>
  );
}

/** Icône des planches icons_1..8, par son nom (voir ICON_NAMES dans tools/art/pack.py). Décorative : le texte voisin porte le sens. */
export function Icon({ name, size = 32, class: cls = '' }: { name: string; size?: number; class?: string }): JSX.Element {
  const i = icon(name);
  if (!i) {
    // Planche absente : une pastille de papier avec l'initiale, pour ne jamais laisser un trou.
    return (
      <i class={`icone vide ${cls}`} aria-hidden="true" style={{ width: `${size}px`, height: `${size}px`, fontSize: `${size * 0.55}px` }}>
        {name[0]?.toUpperCase()}
      </i>
    );
  }
  const k = size / i.size;
  return (
    <i
      class={`icone ${cls}`} aria-hidden="true"
      style={{
        width: `${size}px`, height: `${size}px`, backgroundImage: `url(${i.url})`, backgroundSize: `${i.w * k}px ${i.h * k}px`,
        backgroundPosition: `${-i.x * k}px ${-i.y * k}px`,
      }}
    />
  );
}
