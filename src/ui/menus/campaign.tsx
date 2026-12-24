import type { CSSProperties, JSX } from 'preact';
import { useState } from 'preact/hooks';
import { campaignStars, missionOpen } from '../../app/profile';
import { profile, route } from '../../app/store';
import { AGES, CHAMPIONS, MAPS, RACE_IDS, getMission, type MissionDef, type RaceId } from '../../sim/index';
import { hash, uiSound } from '../kit/index';
import { useBack, useFocus } from './keys';
import { dialing, hostMission } from './lan';
import { prepareMission, startMission } from './local';
import { ROUTE, ROUTE_IDS, nextMission } from './missions';
import { Btn, Cutout, Glyph, Paper, Stars } from './paper';
import { Building, Puppet, RACE_TINT } from './puppet';
import { Scenery } from './scenery';
import { say, tr, trn } from './text';
import { Header, Screen } from './widgets';

/**
 * La carte de la tournée : le théâtre ambulant s'arrête douze fois, trois par version de l'histoire. La route serpente
 * comme un jeu de l'oie, et la roulotte attend à la prochaine étape.
 */

/** Étapes sur la carte, en % : aller par le haut, retour par le bas. */
const STOPS: readonly (readonly [number, number])[] = [
  [7.5, 33], [21, 21.5], [34.5, 30.5], [57.5, 21], [71, 33], [88, 22],
  [90.5, 62], [76, 71], [59.5, 62], [41, 71], [26, 62], [9, 72],
];
/** Coin de chaque région ; place de son monument et de son champion, en % de la carte. */
const LANDS: Record<RaceId, { box: CSSProperties; age: 1 | 2 | 3 | 4; base: readonly [number, number]; hero: readonly [number, number]; flip?: boolean }> = {
  humans: { box: { left: '1%', top: '3%' }, age: 2, base: [20.5, 47.5], hero: [45.5, 47] },
  reptiles: { box: { right: '1%', top: '3%' }, age: 1, base: [88, 48], hero: [57, 47.5] },
  machines: { box: { right: '1%', bottom: '3%' }, age: 3, base: [90.5, 95.5], hero: [78, 94.5], flip: true },
  undead: { box: { left: '1%', bottom: '3%' }, age: 2, base: [40.5, 95.5], hero: [30.5, 89], flip: true },
};

/** Courbe lisse passant par les étapes a à b (Catmull-Rom en Bézier). */
function road(a: number, b: number): string {
  const p = (i: number): readonly [number, number] => STOPS[Math.max(0, Math.min(STOPS.length - 1, i))]!;
  let d = `M${p(a).join(' ')}`;
  for (let i = a; i < b; i++) {
    const [p0, p1, p2, p3] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    d += `C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]} ${p2[1]}`;
  }
  return d;
}

const WHOLE_ROAD = road(0, STOPS.length - 1);

export function Campaign(): JSX.Element {
  useBack(() => {
    route.value = { k: 'menu' };
  });
  const p = profile.value;
  const open = (id: string): boolean => missionOpen(p, ROUTE_IDS, id);
  const next = ROUTE.indexOf(nextMission());
  const [picked, setPicked] = useState(ROUTE[next]!.id);
  return (
    <Screen name="tournee" label={tr('home.campaign')}>
      <Header title={tr('home.campaign')}>
        <p class="m-record"><Stars n={1} max={1} label="" />{trn('campaign.total', campaignStars(p))}</p>
      </Header>
      <div class="m-voyage">
        <Paper class="m-carte" seed={171} skew={6} torn={['right']}>
          {RACE_IDS.map((r) => (
            <div key={r} class={`m-region ${r}`} style={LANDS[r].box} aria-hidden="true">
              <h3 class="m-papier"><Cutout seed={hash(r)} skew={3} />{tr('campaign.version', { name: say(CHAMPIONS[r].name) })}</h3>
            </div>
          ))}
          <svg class="m-route" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d={WHOLE_ROAD} class="trace" />
            <path d={road(0, next)} class="faite" />
          </svg>
          {RACE_IDS.map((r) => <Landmark key={r} race={r} reached={open(ROUTE.find((m) => m.race === r)!.id)} />)}
          <ol class="m-etapes">
            {ROUTE.map((m, i) => (
              <Stop key={m.id} m={m} i={i} open={open(m.id)} stars={p.missions[m.id] ?? 0} picked={picked === m.id} here={i === next} onPick={() => setPicked(m.id)} />
            ))}
          </ol>
        </Paper>
        <Briefing key={picked} m={getMission(picked)} open={open(picked)} stars={p.missions[picked] ?? 0} />
      </div>
    </Screen>
  );
}

/** Le monument et le champion d'une région. Tant que la tournée n'y est pas passée, on n'en voit que l'ombre. */
function Landmark({ race, reached }: { race: RaceId; reached: boolean }): JSX.Element {
  const { age, base, hero, flip = false } = LANDS[race];
  const at = ([x, y]: readonly [number, number]): CSSProperties => ({ left: `${x}%`, top: `${y}%` });
  return (
    <>
      <Building race={race} age={age} color={RACE_TINT[race]} class={`m-monument ${reached ? '' : 'lointain'}`} style={at(base)} />
      <span class="m-guide" style={at(hero)}><Puppet unit={`${race}_champion`} color={RACE_TINT[race]} flip={flip} shade={!reached} /></span>
    </>
  );
}

function Stop({ m, i, open, stars, picked, here, onPick }: {
  m: MissionDef; i: number; open: boolean; stars: number; picked: boolean; here: boolean; onPick: () => void;
}): JSX.Element {
  const [x, y] = STOPS[i]!;
  const ref = useFocus<HTMLButtonElement>(here);
  const title = say(m.title);
  const state = !open ? 'fermee' : stars > 0 ? 'faite' : 'ouverte';
  const name = !open ? tr('campaign.stop.locked', { n: m.order, title }) : stars > 0 ? tr('campaign.stop.done', { n: m.order, title, stars }) : tr('campaign.stop', { n: m.order, title });
  return (
    <li style={{ left: `${x}%`, top: `${y}%` }} class={picked ? 'choisie' : ''}>
      {/* En haut de la carte, au-dessus de l'étape, elle cacherait le nom de la région : elle attend alors sur la route. */}
      {here && <Caravan side={y < 25} />}
      <button
        ref={ref} type="button" class={`m-papier m-etape ${state}`} aria-label={name} aria-pressed={picked}
        onMouseEnter={() => uiSound.play('hover')} onFocus={onPick}
        onClick={() => {
          uiSound.play('click');
          onPick();
        }}
      >
        <Cutout seed={i + 180} skew={5} />
        {open ? <b>{m.order}</b> : <Glyph name="lock" size={1.88} />}
      </button>
      {open && <span class="m-papier m-ecriteau" aria-hidden="true"><Cutout seed={i + 200} skew={3} />{title}{stars > 0 && <Stars n={stars} />}</span>}
    </li>
  );
}

/** La roulotte du théâtre ambulant. */
function Caravan({ side }: { side: boolean }): JSX.Element {
  return (
    <svg class={`m-roulotte ${side ? 'cote' : ''}`} viewBox="0 0 120 100" aria-hidden="true">
      <g stroke="#fbfaf4" stroke-width="9" stroke-linejoin="round" fill="#fbfaf4">
        <path d="M10 34Q60 4 110 34L104 78H16Z" /><circle cx="34" cy="82" r="13" /><circle cx="86" cy="82" r="13" /><path d="M60 20V2L82 8 60 14" />
      </g>
      <path d="M60 22V2" stroke="#7a4a2b" stroke-width="3" /><path d="M61 2 82 8 61 14Z" fill="#17a3b8" />
      <path d="M16 38H104L99 78H21Z" fill="#ffcf33" />
      {[0, 1, 2, 3].map((i) => <path key={i} d={`M${24 + i * 20} 38h10l-1 40h-9z`} fill="#f2471f" />)}
      <path d="M8 40Q60 4 112 40Z" fill="#a3182a" /><path d="M8 40q8.7 9 17.3 0q8.7 9 17.3 0q8.7 9 17.3 0q8.7 9 17.3 0q8.7 9 17.3 0q8.7 9 17.3 0" fill="#ffcf33" stroke="#1a1126" stroke-opacity=".25" />
      <path d="M46 50H74V78H46Z" fill="#2d2140" /><path d="M46 50q7 12 0 26M74 50q-7 12 0 26" fill="none" stroke="#f2471f" stroke-width="5" />
      {[34, 86].map((x) => (
        <g key={x} fill="none" stroke="#7a4a2b" stroke-width="4"><circle cx={x} cy="82" r="12" fill="#d6ad78" /><path d={`M${x} 70V94M${x - 12} 82H${x + 12}`} stroke-width="3" /></g>
      ))}
    </svg>
  );
}

/** L'affiche de l'étape choisie : ce qui se joue, les règles spéciales, et comment décrocher les trois étoiles. */
function Briefing({ m, open, stars }: { m: MissionDef; open: boolean; stars: number }): JSX.Element {
  const map = MAPS.find((q) => q.id === m.map)!;
  const extras = m.objectives.filter((o) => !o.main);
  const before = ROUTE[m.order - 2];
  const foes = m.foes.filter((f) => (f.from ?? 1) === 1);
  const ages = m.maxAge > m.startAge ? tr('campaign.ages', { from: say(AGES[m.startAge]!.name), to: say(AGES[m.maxAge]!.name) }) : say(AGES[m.startAge]!.name);
  return (
    <Paper class={`m-briefing ${open ? '' : 'fermee'}`} seed={m.order + 220} skew={7} aria-live="polite">
      <Scenery map={m.map} class="m-tableau">
        <Puppet unit={`${m.race}_champion`} color={RACE_TINT[m.race]} class="heros" />
        {foes.map((f, i) => <Puppet key={f.name} unit={`${f.race}_champion`} color={RACE_TINT[f.race]} flip pose={i % 2 ? 'cast' : 'windup'} class={`ennemi e${i}`} />)}
      </Scenery>
      <div class="m-texte" tabIndex={0} role="region" aria-label={say(m.title)}>
        <h2>{say(m.title)}</h2>
        <p class="m-lieu">{say(map.name)}, {ages}{stars > 0 && <Stars n={stars} />}</p>
        {open ? (
          <>
            <p>{say(m.briefing)}</p>
            <ul class="m-atouts">{m.rules.map((r) => <li key={r.fr}>{say(r)}</li>)}</ul>
            <ul class="m-trois">
              <li><Stars n={stars > 0 ? 1 : 0} max={1} label="" />{tr('campaign.star.win')}</li>
              {extras.map((o) => <li key={o.id}><Stars n={stars > extras.length ? 1 : 0} max={1} label="" />{say(o.text)}</li>)}
            </ul>
            {/* Le profil retient la meilleure note, pas le détail : on dit ce qui manque plutôt que de cocher au hasard. */}
            {stars > 1 && stars <= extras.length && <p class="m-note">{tr('campaign.star.both')}</p>}
          </>
        ) : <p class="m-verrouillee"><Glyph name="lock" size={2.12} />{tr('campaign.locked', { title: before ? say(before.title) : '' })}</p>}
      </div>
      {open && (
        <div class="m-boutons">
          <Btn sheet="baffe" size="gros" onClick={() => startMission(m.id)}>{tr(stars > 0 ? 'campaign.replay' : 'campaign.play')}</Btn>
          <Btn onClick={() => prepareMission(m.id)}>{tr('campaign.withAi')}</Btn>
          {window.tapertou && <Btn disabled={dialing.value !== null} onClick={() => void hostMission(m.id, say(m.title))}>{tr('campaign.withFriends')}</Btn>}
        </div>
      )}
    </Paper>
  );
}
