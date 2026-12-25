import { signal } from '@preact/signals';

/**
 * Zone sûre de l'écran : ce que ni une caméra, ni un coin arrondi, ni la barre de gestes d'un téléphone ne cache. Le décor remplit tout
 * l'écran ; ce qui se lit ou se touche reste dedans. Les feuilles de style ont les mêmes marges (--sur-*, dans theme.css).
 */
export interface Zone {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const whole = (): Zone => ({ left: 0, top: 0, right: globalThis.innerWidth ?? 0, bottom: globalThis.innerHeight ?? 0 });

/** Change quand l'écran tourne, se plie ou se déplie. En px, comme innerWidth. */
export const zone = signal<Zone>(whole());

/** Une boîte invisible posée sur la zone : le navigateur fait lui-même le calcul des marges, et la prévient de tout changement. */
export function watchZone(): void {
  if (typeof document === 'undefined') return;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;inset:var(--sur-t) var(--sur-r) var(--sur-b) var(--sur-l)';
  document.body.append(probe);
  const look = (): void => {
    const { left, top, right, bottom } = probe.getBoundingClientRect();
    const old = zone.peek();
    if (old.left !== left || old.top !== top || old.right !== right || old.bottom !== bottom) zone.value = { left, top, right, bottom };
  };
  new ResizeObserver(look).observe(probe);
  // Une marge qui passe d'un côté à l'autre, quand on retourne le téléphone, ne change pas la taille de la boîte.
  addEventListener('resize', look);
  screen.orientation?.addEventListener?.('change', () => setTimeout(look, 60));
  look();
}

/** Ramène une boîte de cette largeur dans la zone, à `pad` px de ses bords. Reçoit et rend le bord gauche. */
export function within(left: number, width: number, pad = 12): number {
  const z = zone.peek();
  return Math.min(z.right - width - pad, Math.max(z.left + pad, left));
}
