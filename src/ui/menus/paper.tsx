import type { ComponentChildren, CSSProperties, HTMLAttributes, JSX } from 'preact';
import { useId, useMemo } from 'preact/hooks';
import { art, assetUrl, icon } from '../../app/assets';
import { Icon, grainUrl, hash, uiSound, wobble } from '../kit/index';
import { useFocus } from './keys';

/**
 * Grandes feuilles des menus : affiches, programmes, cartes. Le kit suffit pour les étiquettes ; ici le papier est une
 * vraie matière photographiée, et le contour est écrit en pourcentages. Il suit donc la taille de la feuille sans la mesurer.
 */

export type Sheet = 'bulle' | 'kraft' | 'encre' | 'recit' | 'baffe' | 'lagon' | 'rideau' | 'ok';

interface Cut {
  seed?: number;
  /** Travers des coins, en px. */
  skew?: number;
  /** Côtés déchirés au lieu d'être coupés aux ciseaux. */
  torn?: readonly ('top' | 'right' | 'bottom' | 'left')[];
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** Contour de papier : quatre coins de travers, des bords presque droits, ou déchirés. */
export function outline({ seed = 1, skew = 5, torn = [] }: Cut): string {
  const corner = (i: number): [number, number] => [wobble(seed, i * 2) * skew, wobble(seed, i * 2 + 1) * skew];
  const points: string[] = [];
  SIDES.forEach((side, s) => {
    const [ax, ay] = corner(s);
    const [bx, by] = corner((s + 1) % 4);
    const rough = torn.includes(side);
    const steps = rough ? 34 : 4;
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      // La déchirure mélange de grandes vagues et de petites dents ; elle n'entre que vers l'intérieur.
      const bite = i === 0 ? 0 : rough
        ? 3.5 + wobble(seed, 90 + s * 50 + (i >> 2)) * 2.5 + wobble(seed, 300 + s * 50 + i) * 2.2
        : wobble(seed, 40 + s * 9 + i) * 1.3;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t;
      const pct = `${(t * 100).toFixed(1)}%`;
      const far = `${(100 - t * 100).toFixed(1)}%`;
      const px = (n: number): string => `${n.toFixed(1)}px`;
      if (side === 'top') points.push(`calc(${pct} + ${px(x)}) ${px(y + bite)}`);
      else if (side === 'right') points.push(`calc(100% + ${px(x - bite)}) calc(${pct} + ${px(y)})`);
      else if (side === 'bottom') points.push(`calc(${far} + ${px(x)}) calc(100% + ${px(y - bite)})`);
      else points.push(`${px(x + bite)} calc(${far} + ${px(y)})`);
    }
  });
  return `polygon(${points.join(',')})`;
}

/** Le papier lui-même : ombre nette, tranche blanc cassé, matière. À placer dans un élément de classe « m-papier ». */
export function Cutout({ seed = 1, skew = 5, torn }: Cut): JSX.Element {
  const clip = useMemo(() => ({ clipPath: outline({ seed, skew, ...(torn ? { torn } : {}) }) }), [seed, skew, torn?.join()]);
  return <><i class="m-ombre" style={clip} /><i class="m-tranche" style={clip} /><i class="m-matiere" style={clip} /></>;
}

type DivProps = Omit<HTMLAttributes<HTMLDivElement>, 'class' | 'style'>;

export function Paper({ sheet = 'bulle', seed, skew, torn, class: cls = '', style, children, ...rest }: Cut & DivProps & {
  sheet?: Sheet; class?: string; style?: CSSProperties; children?: ComponentChildren;
}): JSX.Element {
  return (
    <div class={`m-papier ${sheet} ${cls}`} {...(style ? { style } : {})} {...rest}>
      <Cutout {...(seed !== undefined ? { seed } : {})} {...(skew !== undefined ? { skew } : {})} {...(torn ? { torn } : {})} />
      {children}
    </div>
  );
}

/** Bouton de papier. Une seule action rouge par écran : la principale. */
export function Btn({ children, onClick, sheet = 'bulle', size = '', disabled = false, seed, class: cls = '', autoFocus = false, sound = 'click', label }: {
  children: ComponentChildren; onClick: () => void; sheet?: Sheet; size?: '' | 'gros' | 'petit'; disabled?: boolean; seed?: number;
  class?: string; autoFocus?: boolean; sound?: 'click' | 'back';
  /** Nom lu à voix haute quand le bouton n'est qu'un dessin. */
  label?: string;
}): JSX.Element {
  const id = useId();
  const ref = useFocus<HTMLButtonElement>(autoFocus);
  return (
    <button
      ref={ref} type="button" class={`m-papier m-btn ${sheet} ${size} ${cls}`} disabled={disabled} {...(label ? { 'aria-label': label } : {})}
      onMouseEnter={() => !disabled && uiSound.play('hover')}
      onClick={() => {
        uiSound.play(sound);
        onClick();
      }}
    >
      <Cutout seed={seed ?? hash(id)} skew={4} />
      {children}
    </button>
  );
}

/** Matières disponibles, en variables CSS. Une texture absente laisse la couleur unie et le grain du kit. */
export function textures(): CSSProperties {
  const vars: Record<string, string> = { '--grain': `url(${grainUrl()})` };
  for (const name of ['kraft', 'paper', 'dark', 'wood']) {
    const e = art(`tex_${name}`);
    if (e) vars[`--tex-${name}`] = `url(${assetUrl(e.file)})`;
  }
  return vars as CSSProperties;
}

/** Ordre des accessoires dans la planche ui_bits. */
const BITS = ['tape', 'clear', 'redTape', 'split', 'pin', 'staple', 'clip', 'peg', 'tag', 'sign', 'note', 'ribbon', 'seal', 'arrow', 'bubble', 'curl'] as const;
export type Bit = (typeof BITS)[number];

/** Une case d'une planche d'images. Le navigateur connaît la taille de l'atlas, pas nous : le SVG recadre sans elle. */
export function Sprite({ name, frame, class: cls = '', style }: { name: string; frame: number; class?: string; style?: CSSProperties }): JSX.Element | null {
  const e = art(name);
  const f = e?.frames?.[frame];
  if (!e || !f) return null;
  return (
    <svg class={cls} viewBox={`${f[0]} ${f[1]} ${f[2]} ${f[3]}`} aria-hidden="true" {...(style ? { style } : {})}>
      <image href={assetUrl(e.file)} />
    </svg>
  );
}

/** Icône du jeu, en rem : elle grandit avec la fenêtre comme le texte voisin. Décorative, le texte porte le sens. */
export function Glyph({ name, size, class: cls = '' }: { name: string; size: number; class?: string }): JSX.Element {
  const i = icon(name);
  if (!i) return <Icon name={name} size={size * 16} class={cls} />;
  const k = size / i.size;
  return (
    <i class={`icone ${cls}`} aria-hidden="true" style={{
      width: `${size}rem`, height: `${size}rem`, backgroundImage: `url(${i.url})`, backgroundSize: `${i.w * k}rem ${i.h * k}rem`,
      backgroundPosition: `${-i.x * k}rem ${-i.y * k}rem`,
    }} />
  );
}

/** Accessoire de bricolage posé sur une feuille : scotch, punaise, attache. Dessiné à la main si la planche manque. */
export function Craft({ bit, class: cls = '', style }: { bit: 'tape' | 'pin' | 'split' | 'clip'; class?: string; style?: CSSProperties }): JSX.Element {
  const real = Sprite({ name: 'ui_bits', frame: BITS.indexOf(bit), class: `m-bout ${bit} ${cls}`, ...(style ? { style } : {}) });
  if (real) return real;
  return (
    <svg class={`m-bout ${bit} ${cls}`} viewBox={bit === 'tape' ? '0 0 100 34' : '0 0 40 40'} aria-hidden="true" {...(style ? { style } : {})}>
      {bit === 'tape' && <path d="M2 4 8 1 96 3 99 9 96 15 99 22 95 31 6 33 1 27 5 19 0 12Z" fill="#ecdca6" opacity=".92" stroke="#1a1126" stroke-opacity=".16" />}
      {bit === 'pin' && (
        <>
          <circle cx="22" cy="23" r="13" fill="#1a1126" opacity=".35" />
          <circle cx="19" cy="19" r="13" fill="#f2471f" stroke="#b92c0d" stroke-width="2" />
          <circle cx="15" cy="14" r="4" fill="#ffb7a3" />
        </>
      )}
      {bit === 'split' && (
        <>
          <circle cx="21" cy="22" r="12" fill="#1a1126" opacity=".35" />
          <circle cx="19" cy="19" r="12" fill="#e5ab12" stroke="#8a6207" stroke-width="2" />
          <circle cx="15" cy="14" r="3.5" fill="#fff0b8" />
        </>
      )}
      {bit === 'clip' && <path d="M14 34V10a6 6 0 0 1 12 0v20a9 9 0 0 1-18 0V14" fill="none" stroke="#7f8792" stroke-width="3" stroke-linecap="round" />}
    </svg>
  );
}

/** Étoiles gagnées. Pleines ou creuses : la forme le dit autant que la couleur. */
export function Stars({ n, max = 3, class: cls = '', label }: { n: number; max?: number; class?: string; label?: string }): JSX.Element {
  return (
    <span class={`m-etoiles ${cls}`} role="img" aria-label={label ?? `${n} / ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <svg key={i} viewBox="0 0 40 40" class={i < n ? 'pleine' : 'creuse'} aria-hidden="true">
          <path d="M20 3 25 14 37 15 28 23 31 36 20 29 9 36 12 23 3 15 15 14Z" />
        </svg>
      ))}
    </span>
  );
}
