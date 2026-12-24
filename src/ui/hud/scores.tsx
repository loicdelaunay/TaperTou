import type { JSX } from 'preact';
import { AGES, UNITS, type Team } from '../../sim/index';
import { Case } from '../kit/index';
import { ROMAN, int, name, say } from './format';
import { useHud, useLive } from './model';
import { Ico, Portrait } from './pictures';

/** Feuille de match, affichée tant que Tab est enfoncé. */
export function Scores(): JSX.Element | null {
  const hud = useHud();
  if (!hud.scores.value) return null;
  return (
    <Case tone="bulle" seed={81} skew={6} shadow={6} class="scores">
      <h2>{say('hud.scores.title')}</h2>
      <table>
        <thead>
          <tr>
            <th />
            {(['age', 'kills', 'losses', 'damage', 'siege', 'gold', 'techs', 'best'] as const).map((c) => <th key={c}>{say(`hud.scores.${c}`)}</th>)}
          </tr>
        </thead>
        {([0, 1] as const).map((team) => <Rows key={team} team={team} />)}
      </table>
    </Case>
  );
}

function Rows({ team }: { team: Team }): JSX.Element {
  const hud = useHud();
  const list = useLive((h) => h.state.players.filter((p) => p.team === team && !p.base.portal).map((p) => p.id), team);
  // Les totaux bougent à chaque coup : on suit le battement, une seule fois pour tout le camp.
  void hud.beat.value;
  return (
    <tbody class={`side${team}`}>
      {list.map((id) => {
        const p = hud.state.players[id]!;
        const st = p.stats;
        const best = UNITS[st.bestUnit.def];
        return (
          <tr key={id} class={`${p.alive ? '' : 'out'} ${id === hud.me ? 'me' : ''}`}>
            <th scope="row" style={{ '--player': hud.color(id) }}><i />{p.name}{p.controller.kind === 'ai' && <Ico name="ai" size={22} />}{!p.alive && <Ico name="skull" size={22} />}</th>
            <td title={name(AGES[p.age]!.name)}>{ROMAN[p.age]}</td>
            <td>{int(st.kills)}</td>
            <td>{int(st.losses)}</td>
            <td>{int(st.dmgUnits)}</td>
            <td>{int(st.dmgStructs)}</td>
            <td>{int(st.goldEarned)}</td>
            <td>{st.techs}</td>
            <td class="best">{best ? <><span><Portrait def={best.id} color={hud.color(id)} /></span>{name(best.name)} · {st.bestUnit.kills}</> : '–'}</td>
          </tr>
        );
      })}
    </tbody>
  );
}
