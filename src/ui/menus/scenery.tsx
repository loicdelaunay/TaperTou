import type { ComponentChildren, CSSProperties, JSX } from 'preact';
import { art, assetUrl } from '../../app/assets';
import type { MapId } from '../../sim/index';
import { hash, wobble } from '../kit/index';

/** Décors miniatures : les mêmes plans de carton que sur le champ de bataille, empilés dans une boîte. */

type Plane = 'far' | 'mid' | 'ground' | 'front';
const PLANES: readonly Plane[] = ['far', 'mid', 'ground', 'front'];

/** Couleurs des plans dessinés, quand l'image d'un plan manque : [ciel haut, ciel bas, lointain, milieu, sol, premier plan]. */
const INKS: Record<MapId, readonly [string, string, string, string, string, string]> = {
  canyon: ['#8cc4c4', '#f6d6a0', '#dca273', '#b9643f', '#c98d55', '#5b2d23'],
  jungle: ['#8fcfc0', '#eef0b2', '#8dbd8d', '#3f7d4e', '#56713a', '#173629'],
  scrapyard: ['#e9b75c', '#c8683f', '#b59271', '#7b5a48', '#8c7763', '#2f2630'],
  tundra: ['#2f5080', '#b4e6d6', '#d3e6ef', '#8db3ca', '#eef5f7', '#27425f'],
  necropolis: ['#152c46', '#35736e', '#40706d', '#284850', '#52614f', '#111f29'],
};

/** Silhouette de collines déchirées, de la gauche vers la droite. */
function hills(seed: number, base: number, amp: number): string {
  let d = `M0 100L0 ${base}`;
  for (let i = 1; i <= 24; i++) d += `L${((i / 24) * 200).toFixed(1)} ${(base + wobble(seed, i) * amp + wobble(seed, 60 + (i >> 2)) * amp * 1.4).toFixed(1)}`;
  return `${d}L200 100Z`;
}
const SHAPE: Record<Plane, [number, number]> = { far: [46, 9], mid: [66, 7], ground: [78, 1.6], front: [96, 4] };

export function Scenery({ map, class: cls = '', children }: { map: MapId; class?: string; children?: ComponentChildren }): JSX.Element {
  const ink = INKS[map];
  const sky = art(`map_${map}_sky`);
  return (
    <div class={`m-decor ${cls}`}>
      <i class="m-ciel" style={sky ? { backgroundImage: `url(${assetUrl(sky.file)})` } : { backgroundImage: `linear-gradient(${ink[0]}, ${ink[1]} 72%)` }} />
      {!sky && <i class="m-astre" style={{ background: map === 'tundra' || map === 'necropolis' ? '#fff3b8' : '#ffd769' }} />}
      {PLANES.map((plane, i) => {
        const real = art(`map_${map}_${plane}`);
        const [base, amp] = SHAPE[plane];
        return real
          ? <img key={plane} class={`m-plan ${plane}`} src={assetUrl(real.file)} alt="" decoding="async" draggable={false} style={{ '--r': (real.w ?? 6) / (real.h ?? 1) } as CSSProperties} />
          : (
            <svg key={plane} class={`m-plan dessin ${plane}`} viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={hills(hash(map + plane), base - 2.2, amp)} fill="#fbfaf4" opacity=".75" />
              <path d={hills(hash(map + plane), base, amp)} fill={ink[i + 2]} />
            </svg>
          );
      })}
      {children}
    </div>
  );
}

/** Rideau de scène plein cadre. Sans son image, des plis de papier rouge. */
export function Curtain({ class: cls = '' }: { class?: string }): JSX.Element {
  const e = art('stage_curtain');
  return <i class={`m-rideau ${e ? '' : 'dessin'} ${cls}`} aria-hidden="true" {...(e ? { style: { backgroundImage: `url(${assetUrl(e.file)})` } } : {})} />;
}

/** Cadre du théâtre, posé par-dessus une scène. */
export function StageFrame(): JSX.Element {
  const e = art('stage_frame');
  if (e) return <img class="m-cadre" src={assetUrl(e.file)} alt="" draggable={false} />;
  return (
    <div class="m-cadre dessin" aria-hidden="true">
      <svg viewBox="0 0 1600 90" preserveAspectRatio="none">
        <path d={`M0 0H1600V34${Array.from({ length: 16 }, (_, i) => `Q${1550 - i * 100} 96 ${1500 - i * 100} 34`).join('')}Z`} fill="#e5ab12" transform="translate(0 6)" />
        <path d={`M0 0H1600V34${Array.from({ length: 16 }, (_, i) => `Q${1550 - i * 100} 90 ${1500 - i * 100} 34`).join('')}Z`} fill="var(--rideau)" />
      </svg>
      <b /><b />
    </div>
  );
}
