import type { ComponentChildren, JSX } from 'preact';
import { Cut, type CutProps, type Tone } from './cut';
import { int } from './format';
import { Ico } from './pictures';
import { type HudModel, useFill, useLive, useShaken } from './model';
import { settings, touch } from '../../app/store';

/** Petites pièces communes : touche, étiquette de prix, étoiles, bloc à onglet, jauge directe. */

/** Longueur en pixels de maquette (1080p). */
export const U = (n: number): string => `calc(${n} * var(--u))`;

/** Touche de clavier en papier. Au doigt, elle ne servirait qu'à cacher le dessin. */
export const Key = ({ children, class: cls = '' }: { children: ComponentChildren; class?: string }): JSX.Element | null =>
  touch.value ? null : <kbd class={`key ${cls}`}>{children}</kbd>;

/**
 * Prix sur un bout de papier jaune. Tant que l'or manque, l'étiquette se colorie au fur et à mesure qu'il rentre :
 * on voit d'un coup d'œil ce qui sera bientôt possible.
 */
export function Price({ cost, class: cls = '' }: { cost: number; class?: string }): JSX.Element {
  const rich = useLive((h) => h.player.gold >= cost, cost);
  const fill = useFill<HTMLElement>((h) => (cost > 0 ? h.player.gold / cost : 1), (el, v) => (el.style.transform = `scaleX(${v.toFixed(3)})`), cost);
  return (
    <span class={`price ${rich ? '' : 'short'} ${cls}`}>
      <i ref={fill} class="fill" />
      <Ico name="gold" size={20} />
      <b>{int(cost)}</b>
    </span>
  );
}

/** Niveaux : cases pleines, cases accessibles, cases d'un âge futur. */
export const Pips = ({ level, open, max }: { level: number; open: number; max: number }): JSX.Element => (
  <span class="pips" aria-hidden="true">
    {Array.from({ length: max }, (_, i) => <i key={i} class={i < level ? 'on' : i < open ? 'open' : ''} />)}
  </span>
);

export const Stars = ({ n }: { n: number }): JSX.Element => <span class="stars" aria-label={`${n}`}>{'★'.repeat(n)}</span>;

/** Barre dont la longueur suit l'état sans redessiner le composant. `marks` : repères en pointillé, en part de la barre. */
export function Bar({ read, class: cls = '', color, marks = [] }: { read: (h: HudModel) => number; class?: string; color?: string; marks?: readonly number[] }): JSX.Element {
  const ref = useFill<HTMLElement>(read, (el, v) => (el.style.transform = `scaleX(${v.toFixed(4)})`));
  return (
    <span class={`bar ${cls}`}>
      <i ref={ref} {...(color ? { style: { background: color } } : {})} />
      {marks.map((m) => <em key={m} style={{ '--at': m }} />)}
    </span>
  );
}

/** Étiquette à onglet, qui sursaute et s'abîme avec la base. */
export function Block({ w, h, seed, title, tab = 'lagon', tone = 'encre', class: cls = '', cut, children }: {
  w: number; h: number; seed: number; title?: string; tab?: Tone; tone?: Tone; class?: string; cut?: Partial<CutProps>; children: ComponentChildren;
}): JSX.Element {
  const ref = useShaken<HTMLElement>();
  return (
    <section ref={ref} class={`block ${cls}`} style={{ width: U(w), height: U(h) }} aria-label={title}>
      <Cut w={w} h={h} seed={seed} tone={tone} {...cut} />
      {title && <h2 class={`tab ${tab}`}>{title}</h2>}
      {children}
    </section>
  );
}

/** Petit refus : l'élément secoue la tête. */
export function shakeNo(el: Element | null | undefined): void {
  if (!el || settings.value.shake <= 0) return;
  el.animate([{ transform: 'none' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'none' }], { duration: 220 });
}
