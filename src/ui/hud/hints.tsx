import type { JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { profile } from '../../app/store';
import { Case } from '../kit/index';
import { type HintId, hintFor, learn } from './advice';
import { say } from './format';
import { powerKeys } from './input';
import { useHud, useLive } from './model';

/** Bulles d'aide des premières parties : une seule à la fois, posée sur ce dont elle parle, et oubliée une fois comprise. */

/** Au-delà de ce nombre de parties, on suppose que le joueur connaît la maison. */
const VETERAN = 12;
/** Ce que chaque bulle montre du doigt. */
const TARGET: Record<HintId, string> = {
  train: '.card.melee', camera: '.minimap', mine: '.mine', power: '.power', evolve: '.evolution', tech: '.tech-door', turret: '.socket.free', role: '.upgrade', tips: '.card.ranged',
};
/** Rangée serrée : la mine et les socles sont dans un tiroir fermé, c'est lui qu'on montre. */
const DRAWER = '.drawer-door';

export function Hints(): JSX.Element | null {
  const hud = useHud();
  const id = useLive((h) => {
    if (!h.acting || h.panel.value || h.aim.value !== null || h.socket.value !== null || h.hold.value || profile.value.stats.games >= VETERAN) return null;
    return hintFor(h.state, h.player, h.learned.value);
  });
  return id ? <Hint key={id} id={id} unit={hud.unit.value} /> : null;
}

function Hint({ id, unit }: { id: HintId; unit: number }): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null);
  // La rangée du bas s'étire avec l'écran : on mesure la cible au lieu de supposer sa place.
  useLayoutEffect(() => {
    const el = ref.current!;
    const row = el.parentElement!;
    const place = (): void => {
      const aim = row.querySelector(TARGET[id]) ?? row.querySelector(DRAWER);
      if (!aim) return;
      const target = aim.getBoundingClientRect();
      const below = target.top < innerHeight / 2;
      const gap = 26 * unit;
      const mid = target.left + target.width / 2;
      const left = Math.min(innerWidth - el.offsetWidth - 12, Math.max(12, mid - el.offsetWidth / 2));
      // Au-dessus de toute l'étiquette, et des titres voisins qu'elle surplombe : elle ne cache rien de ce qu'on pourrait vouloir lire.
      const around = [aim.closest('.block, .card') ?? aim, ...row.querySelectorAll('.tab')].map((e) => e.getBoundingClientRect());
      const roof = Math.min(target.top, ...around.filter((r) => r.left < left + el.offsetWidth && r.right > left).map((r) => r.top));
      el.style.left = `${left}px`;
      el.style.top = `${below ? target.bottom + gap : roof - gap - el.offsetHeight}px`;
      el.style.setProperty('--tip', `${mid - left}px`);
      el.style.setProperty('--reach', `${below ? 0 : target.top - roof}px`);
      el.classList.toggle('below', below);
      el.classList.toggle('above', !below);
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    // Les étiquettes entrent en glissant, le tiroir s'ouvre : on revise une fois tout le monde en place.
    for (const settled of ['transitionend', 'animationend'] as const) row.addEventListener(settled, place);
    return () => {
      ro.disconnect();
      for (const settled of ['transitionend', 'animationend'] as const) row.removeEventListener(settled, place);
    };
  }, [id, unit]);
  return (
    <button ref={ref} type="button" class="hint on" onClick={() => learn(id)}>
      <Case tone="recit" seed={51 + id.length} skew={4} shadow={4}>
        <b>{say(`hud.hint.${id}`, { key: powerKeys.value[0] })}</b>
        <small>{say('hud.hint.close')}</small>
      </Case>
    </button>
  );
}
