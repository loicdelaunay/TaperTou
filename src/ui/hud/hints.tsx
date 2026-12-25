import type { JSX } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { profile } from '../../app/store';
import { LANE_DEPTH, MUSTER_TIME, evolveInfo } from '../../sim/index';
import { Case } from '../kit/index';
import { type HintId, gathering, hintFor, learn } from './advice';
import { int, lasting, say } from './format';
import { powerKeys } from './input';
import { useHud, useLive } from './model';

/** Bulles d'aide des premières parties : une seule à la fois, posée sur ce dont elle parle, et oubliée une fois comprise. */

/** Au-delà de ce nombre de parties, on suppose que le joueur connaît la maison. */
const VETERAN = 12;
/** Ce que chaque bulle montre du doigt. Celle du rassemblement montre les troupes, sur la scène. */
const TARGET: Record<Exclude<HintId, 'muster'>, string> = {
  train: '.card.melee', camera: '.minimap', mine: '.mine', power: '.power', evolve: '.evolution', save: '.evolution', wear: '.clock', tech: '.tech-door', turret: '.socket.free', role: '.upgrade', tips: '.card.ranged',
};
/** Rangée serrée : la mine et les socles sont dans un tiroir fermé, c'est lui qu'on montre. */
const DRAWER = '.drawer-door';
/** Hauteur des têtes au-dessus du sol, en px-monde. */
const HEADS = 165;
/**
 * Bulles bonnes à savoir, sans plus : lues, elles ne reviennent pas. Sinon, elles clignoteraient au gré de l'or et des assauts.
 * Une bulle est lue au bout de READ_MS millisecondes à l'écran, en une ou plusieurs fois.
 */
const TOLD: ReadonlySet<HintId> = new Set(['muster', 'wear', 'role', 'tips']);
const READ_MS = 4000;
const shown = new Map<HintId, number>();

export function Hints(): JSX.Element | null {
  const hud = useHud();
  const id = useLive((h) => {
    if (!h.acting || h.panel.value || h.aim.value !== null || h.socket.value !== null || h.hold.value || profile.value.stats.games >= VETERAN) return null;
    // Mission jouée : place aux mots de la fin.
    if (h.state.campaign?.vars.end !== undefined) return null;
    const known = h.learned.value;
    const spot = gathering(h.state, h.player);
    // Le rassemblement se montre du doigt : quand la vue est ailleurs, on parle d'autre chose.
    const next = hintFor(h.state, h.player, spot && h.sees(spot.x) ? known : new Set([...known, 'muster']));
    // Viser des ennemis hors champ ne s'apprend pas : d'abord, comment aller les voir.
    const blind = next === 'power' && !known.has('camera') && !h.state.units.some((u) => u.team !== h.side && h.sees(u.x));
    return blind ? 'camera' : next;
  });
  return id ? <Hint key={id} id={id} unit={hud.unit.value} /> : null;
}

function Hint({ id, unit }: { id: HintId; unit: number }): JSX.Element {
  const hud = useHud();
  const ref = useRef<HTMLButtonElement>(null);
  // Combien il en faut : des troupes pour partir en bande, de l'or pour changer d'âge.
  const n = useLive((h) => (id === 'save' ? int(evolveInfo(h.player)?.gold ?? 0) : gathering(h.state, h.player)?.n ?? 0), id);
  // Compté dès l'affichage : un effet ordinaire, lancé après coup, manquerait les bulles les plus brèves.
  useLayoutEffect(() => {
    if (!TOLD.has(id)) return;
    const since = performance.now();
    return () => {
      const ms = (shown.get(id) ?? 0) + performance.now() - since;
      shown.set(id, ms > READ_MS ? 0 : ms);
      if (ms > READ_MS) learn(id);
    };
  }, [id]);
  // Au-dessus des troupes qui se rassemblent, même quand la vue bouge.
  useLayoutEffect(() => {
    if (id !== 'muster') return;
    const el = ref.current!;
    let frame = 0;
    const follow = (): void => {
      frame = requestAnimationFrame(follow);
      const spot = gathering(hud.state, hud.player);
      if (!spot) return;
      const at = hud.view.worldToScreen(spot.x, LANE_DEPTH / 2, HEADS);
      const left = Math.min(innerWidth - el.offsetWidth - 12, Math.max(12, at.x - el.offsetWidth / 2));
      el.style.left = `${left}px`;
      el.style.top = `${at.y - 16 * unit - el.offsetHeight}px`;
      el.style.setProperty('--tip', `${at.x - left}px`);
      el.classList.add('above');
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [id, unit]);
  // La rangée du bas s'étire avec l'écran : on mesure la cible au lieu de supposer sa place.
  useLayoutEffect(() => {
    if (id === 'muster') return;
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
      // Au-dessus de toute l'étiquette, des titres voisins et de la file, ou sous la carte : elle ne cache rien de ce qu'on pourrait vouloir lire.
      const near = below ? row.querySelectorAll('.minimap') : [aim.closest('.block, .card') ?? aim, ...row.querySelectorAll('.tab, .queue')];
      const around = [...near].map((e) => e.getBoundingClientRect()).filter((r) => r.left < left + el.offsetWidth && r.right > left);
      const edge = below ? Math.max(target.bottom, ...around.map((r) => r.bottom)) : Math.min(target.top, ...around.map((r) => r.top));
      el.style.left = `${left}px`;
      el.style.top = `${below ? edge + gap : edge - gap - el.offsetHeight}px`;
      el.style.setProperty('--tip', `${mid - left}px`);
      el.style.setProperty('--reach', `${Math.abs(edge - (below ? target.bottom : target.top))}px`);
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
        <b>{say(`hud.hint.${id}`, { key: powerKeys.value[0], n, t: lasting(MUSTER_TIME) })}</b>
        <small>{say('hud.hint.close')}</small>
      </Case>
    </button>
  );
}
