import type { JSX } from 'preact';
import { AGES, CHAMPIONS, getUnit } from '../../sim/index';
import { Case } from '../kit/index';
import { U } from './bits';
import { Cut, Pin, TapeStrip } from './cut';
import { nameOf } from './foes';
import { name, say } from './format';
import { type Show, useHud } from './model';
import { Ico, Picture, Portrait } from './pictures';

/** Grandes affiches qui descendent des cintres, une à la fois, deux secondes au plus. */
export function Stage(): JSX.Element | null {
  const hud = useHud();
  const s = hud.show.value;
  if (!s) return null;
  return (
    <div
      key={`${s.k}${'player' in s ? s.player : ''}`} class={`stage on show-${s.k}`} role="status"
      onClick={() => hud.billboard.skip(hud.now)}
    >
      <span class="string left" /><span class="string right" />
      <Poster s={s} />
    </div>
  );
}

function Poster({ s }: { s: Show }): JSX.Element {
  const hud = useHud();
  const st = hud.state;
  switch (s.k) {
    case 'era': {
      const p = st.players[s.player]!;
      return (
        <div class="poster era">
          <Cut w={900} h={400} seed={701} tone="bulle" worn={false} margin={0} shadow={8} skew={8} />
          <span class="era-pic"><Picture name={`era_${p.race}_${s.age}`} color={hud.color(p.id)} max={1500} spare={<EraSpare race={p.race} age={s.age} color={hud.color(p.id)} />} /></span>
          <h2><Cut w={620} h={96} seed={707} tone="recit" worn={false} shadow={5} />{name(AGES[s.age]!.name)}</h2>
          <p>{say(`hud.show.era.${s.age}`)}</p>
          <svg class="era-tape" viewBox="0 0 900 400" aria-hidden="true"><TapeStrip x={24} y={26} turn={-42} long={110} /><TapeStrip x={878} y={24} turn={40} long={110} /></svg>
        </div>
      );
    }
    case 'star': {
      const def = getUnit(s.def);
      const color = hud.color(s.player);
      const foe = st.players[s.player]?.team !== hud.side;
      return (
        <div class={`poster star ${s.boss ? 'boss' : ''} ${foe ? 'foe' : ''}`}>
          <Cut w={880} h={s.boss ? 250 : 210} seed={711} fill={s.boss ? '#5e1026' : foe ? '#6b1d14' : '#0b4a57'} worn={false} margin={5} shadow={8} skew={10} />
          <span class="star-rays" />
          <Photo def={def.id} color={color} size={s.boss ? 246 : 206} seed={713} turn={-3} />
          <div class="star-text">
            <small>{s.boss ? say('hud.show.boss') : say(foe ? 'hud.show.champFoe' : 'hud.show.champMine', { name: nameOf(st.players[s.player]) })}</small>
            <h2>{name(def.name)}</h2>
            <p>{name(s.line)}</p>
          </div>
        </div>
      );
    }
    case 'wave':
      return (
        <div class="poster wave">
          <Cut w={760} h={150} seed={719} fill="#4a1633" worn={false} margin={5} shadow={7} skew={9} />
          <Ico name="wave" size={110} />
          <div class="star-text"><small>{say('hud.wave.n', { n: s.n })}</small><h2>{name(s.title)}</h2><p>{name(s.line)}</p></div>
        </div>
      );
    case 'fallen': {
      const p = st.players[s.player]!;
      const own = s.player === hud.me;
      return (
        <div class="poster fallen">
          <Cut w={820} h={170} seed={727} fill={own ? '#5e1026' : 'var(--encre-2)'} worn={false} margin={5} shadow={7} skew={10} />
          <Ico name="skull" size={120} />
          <div class="star-text"><h2>{own ? say('hud.show.fallenMe') : say('hud.show.fallen', { name: nameOf(p) })}</h2><p>{say(!own ? 'hud.show.fallenText' : hud.allied ? 'hud.show.fallenMeText' : 'hud.show.fallenAlone')}</p></div>
        </div>
      );
    }
    case 'sudden':
      return (
        <div class="poster sudden">
          <Cut w={820} h={160} seed={733} tone="baffe" worn={false} margin={5} shadow={7} skew={10} />
          <Ico name="hourglass" size={110} />
          <div class="star-text"><h2>{say('hud.sudden.title')}</h2><p>{say('hud.sudden.text')}</p></div>
        </div>
      );
    case 'versus': return <Versus />;
    case 'mission':
      return (
        <div class="poster mission">
          <Cut w={760} h={150} seed={739} tone="recit" worn={false} margin={5} shadow={7} skew={9} />
          <div class="star-text"><small>{say('hud.show.mission')}</small><h2>{name(s.title)}</h2></div>
        </div>
      );
  }
}

/** Photo de vedette collée sur une affiche : le fond à la couleur du joueur, le personnage qui dépasse un peu en haut. */
function Photo({ def, color, size, seed, turn }: { def: string; color: string; size: number; seed: number; turn: number }): JSX.Element {
  return (
    <span class="photo" style={{ width: U(size), height: U(size), rotate: `${turn}deg` }}>
      <Cut w={size} h={size} seed={seed} fill={color} margin={Math.max(3, size * 0.028)} shadow={Math.max(2, size * 0.025)} skew={4} worn={false} />
      <Portrait def={def} color={color} big={size > 100} />
    </span>
  );
}

/** Affiche de catch du début : les champions des deux camps, face à face. */
function Versus(): JSX.Element {
  const hud = useHud();
  const side = (team: 0 | 1): JSX.Element => {
    const list = hud.state.players.filter((p) => p.team === team).sort((a, b) => a.slot - b.slot);
    return (
      <div class={`versus-side side${team}`}>
        <span class="versus-faces">
          {list.map((p, i) => <Photo key={p.id} def={CHAMPIONS[p.race].id} color={hud.color(p.id)} size={list.length > 2 ? 142 : 170} seed={761 + p.id * 7} turn={(i % 2 ? 4 : -4) * (team === 0 ? 1 : -1)} />)}
        </span>
        {list.map((p) => <strong key={p.id} style={{ '--player': hud.color(p.id) }}>{nameOf(p)}</strong>)}
      </div>
    );
  };
  return (
    <div class="poster versus-poster">
      <Cut w={1040} h={270} seed={743} fill="#7d1526" worn={false} margin={6} shadow={8} skew={10} />
      {side(0)}
      <span class="versus-vs"><Cut w={130} h={110} seed={751} tone="recit" worn={false} skew={12} shadow={5} /><b>VS</b></span>
      {side(1)}
    </div>
  );
}

function EraSpare({ race, age, color }: { race: string; age: number; color: string }): JSX.Element {
  return (
    <span class="era-spare" style={{ '--player': color }}>
      <Picture name={`base_${race}_${age}`} color={color} max={400} spare={<Ico name="xp" size={160} />} />
    </span>
  );
}

/** Une fois rangée sur le côté, l'affiche se lit tranquillement. */
export function Docked(): JSX.Element | null {
  const hud = useHud();
  const s = hud.docked.value;
  if (!s || (s.k !== 'star' && s.k !== 'wave')) return null;
  const title = s.k === 'star' ? getUnit(s.def).name : s.title;
  return (
    <div class="docked on" onClick={() => (hud.docked.value = null)}>
      <Case tone="bulle" seed={61} skew={4} shadow={4}>
        <Pin x="50%" y="0" />
        {s.k === 'star' ? <Photo def={s.def} color={hud.color(s.player)} size={72} seed={767} turn={-3} /> : <Ico name="wave" size={56} />}
        <div><h3>{name(title)}</h3><p>{name(s.line)}</p></div>
      </Case>
    </div>
  );
}

