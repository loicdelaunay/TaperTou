import type { JSX } from 'preact';
import { icon } from '../../app/assets';
import { missionOpen } from '../../app/profile';
import { profile } from '../../app/store';
import type { LobbyState } from '../../net/lobby';
import { AGES, MAPS, MUTATORS, getMission, type AgeId, type MutatorDef, type Pace } from '../../sim/index';
import { tipFor, uiSound } from '../kit/index';
import { ROUTE, ROUTE_IDS, missionOptions } from './missions';
import { Cutout, Glyph } from './paper';
import type { Salon } from './salon';
import { say, tr } from './text';
import { Choice, Stepper } from './widgets';

type Options = Extract<Parameters<Salon['act']>[0], { k: 'options' }>['options'];

/** La feuille de match : décor, rythme, âges et défis. Les invités la lisent, l'hôte la remplit. */
export function Rules({ s }: { s: Salon }): JSX.Element {
  const { l, host } = s;
  const set = (options: Options): void => s.act({ k: 'options', options });
  return (
    <section class="m-regles" aria-label={tr('lobby.rules')}>
      {l.mode === 'campaign' ? <MissionPick l={l} host={host} set={set} /> : (
        <>
          <Row label={tr('lobby.map')}>
            <Choice<LobbyState['map']> label={tr('lobby.map')} value={l.map} disabled={!host} onPick={(map) => set({ map })}
              options={[{ v: 'random' as const, label: tr('map.random'), tip: tr('map.random.tip') }, ...MAPS.map((m) => ({ v: m.id, label: say(m.name) }))]} />
          </Row>
          <Row label={tr('lobby.pace')}>
            <Choice<Pace> label={tr('lobby.pace')} value={l.pace} disabled={!host} onPick={(pace) => set({ pace })}
              options={(['fast', 'normal', 'epic'] as const).map((v) => ({ v, label: <>{tr(`pace.${v}`)} <small>{tr(l.mode === 'survival' ? `pace.${v}.waves` : `pace.${v}.time`)}</small></> }))} />
          </Row>
          <Row label={tr('lobby.ages')}>
            <Ages l={l} host={host} set={set} />
          </Row>
        </>
      )}
      <Mutators l={l} host={host} set={set} />
    </section>
  );
}

function Row({ label, children }: { label: string; children: JSX.Element }): JSX.Element {
  return <div class="m-ligne"><span>{label}</span>{children}</div>;
}

interface Part {
  l: LobbyState;
  host: boolean;
  set: (o: Options) => void;
}

/** Âge de départ et dernier âge. S'arrêter avant le futur, c'est le défi « Bloqués dans le temps ». */
function Ages({ l, host, set }: Part): JSX.Element {
  const last = l.mutators.includes('ageLock') ? l.maxAge : 5;
  const others = l.mutators.filter((m) => m !== 'ageLock');
  const apply = (startAge: number, maxAge: number): void =>
    set({ startAge: startAge as AgeId, maxAge: maxAge as AgeId, mutators: maxAge < 5 ? [...others, 'ageLock'] : others });
  const names = AGES.map((a) => say(a.name));
  return (
    <div class="m-ages">
      <Stepper label={tr('lobby.startAge')} value={l.startAge} names={names} disabled={!host} onStep={(a) => apply(a, Math.max(a, last))} />
      <span>{tr('lobby.toAge')}</span>
      <Stepper label={tr('lobby.maxAge')} value={last} min={l.startAge} names={names} disabled={!host} onStep={(a) => apply(l.startAge, a)} />
    </div>
  );
}

/** Défis cumulables, en cartes à cocher. Celui des âges se règle juste au-dessus. */
function Mutators({ l, host, set }: Part): JSX.Element {
  const forced = l.mode === 'campaign' && l.missionId ? getMission(l.missionId).mutators ?? [] : [];
  const flip = (id: MutatorDef['id']): void => set({ mutators: l.mutators.includes(id) ? l.mutators.filter((m) => m !== id) : [...l.mutators, id] });
  const n = l.mutators.filter((m) => m !== 'ageLock').length;
  return (
    <div class="m-defis">
      <h3>{tr('lobby.mutators')}</h3>
      <div role="group" aria-label={tr('lobby.mutators')}>
        {MUTATORS.filter((m) => m.id !== 'ageLock').map((m, i) => {
          const locked = forced.includes(m.id);
          const on = locked || l.mutators.includes(m.id);
          return (
            <button
              key={m.id} type="button" aria-pressed={on} aria-disabled={!host || locked} class={`m-papier m-defi ${on ? 'recit' : ''}`}
              {...tipFor(<><h3>{say(m.name)}</h3><p>{say(m.desc)}</p>{locked && <p>{tr('lobby.mutators.forced')}</p>}</>)}
              onMouseEnter={() => host && uiSound.play('hover')}
              onClick={() => {
                if (!host || locked) return;
                uiSound.play('click');
                flip(m.id);
              }}
            >
              <Cutout seed={i + 110} skew={3} />
              <Glyph name={icon(m.icon) ? m.icon : `${m.icon}0`} size={2.12} />
              <span>{say(m.name)}</span>
            </button>
          );
        })}
        {n > 0 && host && <button type="button" class="m-lien" onClick={() => set({ mutators: l.mutators.filter((m) => m === 'ageLock') })}>{tr('lobby.mutators.clear')}</button>}
      </div>
    </div>
  );
}

/** Mission jouée à plusieurs : l'hôte choisit parmi celles qu'il a débloquées. */
function MissionPick({ l, host, set }: Part): JSX.Element {
  const m = l.missionId ? getMission(l.missionId) : ROUTE[0]!;
  const open = ROUTE.filter((q) => missionOpen(profile.value, ROUTE_IDS, q.id) || q.id === m.id);
  return (
    <div class="m-mission">
      <Stepper label={tr('campaign.mission')} value={open.indexOf(m)} names={open.map((q) => `${q.order}. ${say(q.title)}`)} disabled={!host} wide
        onStep={(i) => set(missionOptions(open[i]!.id))} />
      <p>{say(m.briefing)}</p>
      <ul class="m-atouts">{m.rules.map((r) => <li key={r.fr}>{say(r)}</li>)}</ul>
    </div>
  );
}
