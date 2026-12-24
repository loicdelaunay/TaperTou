import type { JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import { TICK_RATE, UNITS, currentWave, getMission, missionObjectives, upcomingWave, type RaceId, type Wave } from '../../sim/index';
import { Case } from '../kit/index';
import { Pin } from './cut';
import { clock, int, name, say } from './format';
import { type HudModel, useHud, useLive } from './model';
import { Ico, Portrait } from './pictures';

/** Ce que racontent les modes de jeu : objectifs et répliques de campagne, programme des vagues de survie. */

/* ───────────────────────── Campagne ───────────────────────── */

export function Objectives(): JSX.Element | null {
  const list = useLive((h) => (h.state.campaign ? JSON.stringify(missionObjectives(h.state).map((o) => [o.id, o.status, o.progress, o.target, o.secondsLeft === null ? -1 : Math.ceil(o.secondsLeft)])) : ''));
  const hud = useHud();
  if (!list || !hud.state.campaign) return null;
  const all = missionObjectives(hud.state);
  const { title } = getMission(hud.state.campaign.missionId);
  // Les étapes déjà remplies s'effacent pour laisser la place aux suivantes ; les objectifs bonus restent visibles.
  const main = all.filter((o) => o.main);
  const shown = [...main.filter((o) => o.status !== 'done').slice(0, 3), ...all.filter((o) => !o.main)];
  const done = main.filter((o) => o.status === 'done').length;
  return (
    <Case tone="bulle" seed={63} skew={4} shadow={4} class="objectives on">
      <Pin x="50%" y="0" />
      <h3>{name(title)}{done > 0 && <small><Ico name="check" size={18} />{done}</small>}</h3>
      <ul>
        {shown.map((o) => (
          <li key={o.id} class={`${o.status} ${o.main ? 'main' : 'bonus'}`}>
            <span class="box">{o.status === 'done' ? <Ico name="check" size={24} /> : o.status === 'failed' ? <Ico name="cross" size={24} /> : !o.main && <Ico name="star" size={20} />}</span>
            <span class="what">
              <span>{name(o.text)}</span>
              {o.status === 'active' && progress(o.show, o.progress, o.target)}
              {o.status === 'active' && o.secondsLeft !== null && <em class={o.secondsLeft < 60 ? 'hot' : ''}><Ico name="clock" size={18} />{clock(o.secondsLeft * TICK_RATE)}</em>}
            </span>
          </li>
        ))}
      </ul>
    </Case>
  );
}

function progress(show: 'count' | 'percent' | 'time' | 'none', now: number, target: number): JSX.Element | null {
  if (show === 'none') return null;
  const text = show === 'percent' ? `${Math.floor(now)}\u00a0%` : show === 'time' ? `${clock(now * TICK_RATE)} / ${clock(target * TICK_RATE)}` : `${now} / ${target}`;
  return <b>{text}</b>;
}

/** Couleur de celui qui parle : celle du joueur de son peuple, l'adversaire d'abord. */
function speakerColor(h: HudModel, race: RaceId | undefined): string {
  const same = h.state.players.filter((p) => p.race === race);
  const who = same.find((p) => p.team === h.side) ?? same[0];
  return who ? h.color(who.id) : '#8d86a0';
}

export function Dialog(): JSX.Element | null {
  const hud = useHud();
  const s = hud.speech.value;
  if (!s) return null;
  const color = speakerColor(hud, UNITS[s.portrait]?.race);
  return (
    <button key={s.id} type="button" class="dialog on" onClick={() => hud.nextSpeech()}>
      <Case tone="bulle" seed={67 + (s.id % 5)} skew={5} shadow={5}>
        <span class="dialog-face" style={{ '--player': color }}><Portrait def={s.portrait} color={color} /></span>
        <span class="dialog-text"><strong>{name(s.name)}</strong><span>{name(s.text)}</span></span>
        <small>{say('hud.dialog.skip')}</small>
      </Case>
    </button>
  );
}

/* ───────────────────────── Survie ───────────────────────── */

export function Waves(): JSX.Element | null {
  const hud = useHud();
  const key = useLive((h) => {
    const v = h.state.survival;
    return v ? `${v.wave}|${v.phase}|${h.state.players.filter((p) => p.team === 0 && p.alive).length}` : '';
  });
  const wave = useMemo<Wave | null>(() => (key ? (key.split('|')[1] === 'prep' ? upcomingWave(hud.state) : currentWave(hud.state)) : null), [key, hud]);
  const left = useLive((h) => (h.state.survival?.phase === 'prep' ? Math.ceil(h.state.survival.t / TICK_RATE) : -1));
  if (!wave) return null;
  const horde = hud.state.players.find((p) => p.base.portal)?.id ?? 0;
  const prep = left >= 0;
  // Mêmes troupes de niveaux différents : une seule ligne.
  const groups = new Map<string, number>();
  for (const u of wave.units) groups.set(u.def, (groups.get(u.def) ?? 0) + u.count);
  return (
    <Case tone="encre" seed={69} skew={4} shadow={4} class={`waves on ${prep ? 'prep' : ''}`}>
      <h3>{prep ? say('hud.wave.next', { n: wave.n, s: left }) : say('hud.wave.n', { n: wave.n })}</h3>
      <strong>{name(wave.theme)}</strong>
      <div class="wave-units">
        {wave.boss && <span class="wave-boss"><Portrait def={wave.boss.def} color={hud.color(horde)} /><b>{say('hud.wave.boss')}</b></span>}
        {[...groups].map(([def, n]) => <span key={def}><Portrait def={def} color={hud.color(horde)} /><b>×{n}</b></span>)}
      </div>
      {prep && <p>{name(wave.hint)}</p>}
      <small><Ico name="coins" size={22} />{say('hud.wave.reward', { n: int(wave.reward) })}</small>
    </Case>
  );
}
