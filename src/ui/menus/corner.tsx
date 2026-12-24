import type { JSX } from 'preact';
import type { LobbySlot, PersonalityChoice, RaceChoice } from '../../net/lobby';
import { levelOf, titleText } from '../../app/profile';
import { patchProfile, profile } from '../../app/store';
import { CHAMPIONS, DIFFICULTIES, PERSONALITIES, RACES, RACE_IDS, type Difficulty, type Personality } from '../../sim/index';
import { tipFor, uiSound } from '../kit/index';
import { Btn, Cutout } from './paper';
import { Face, RACE_TINT } from './puppet';
import { across, beside, busy, canMove, move, raceOf, type Salon } from './salon';
import { quote, say, tr } from './text';
import { Choice, Swatches } from './widgets';

/** Le coin du combattant : tout ce qui concerne la place choisie sur l'affiche. */
export function Corner({ s, slot, onPick }: { s: Salon; slot: LobbySlot; onPick: (slot: number) => void }): JSX.Element {
  const mine = slot.clientId === s.me;
  const ai = slot.kind === 'ai';
  const edit = mine || (ai && s.host);
  if (!busy(slot)) return <Nobody s={s} slot={slot} />;
  const setRace = (race: RaceChoice): void => s.act(mine ? { k: 'race', race } : { k: 'ai', slot: slot.id, race });
  const setColor = (color: number): void => {
    // Sa propre couleur est une préférence : on la retrouve dans le profil et dans les prochains salons.
    if (mine) patchProfile({ color });
    s.act(mine ? { k: 'color', color } : { k: 'ai', slot: slot.id, color });
  };
  const go = (to: number): void => {
    move(s, slot.id, to);
    onPick(to);
  };
  const race = raceOf(s.l, slot);
  // Peuple imposé par la mission : le choix du joueur est gardé, mais ne joue pas ici.
  const cast = s.l.mode === 'campaign' && slot.id === s.l.slots.find(busy)?.id && race !== 'random' ? race : null;
  return (
    <section class="m-coin" aria-label={slot.name}>
      <header>
        <h2>{mine ? tr('lobby.you') : slot.name}</h2>
        {!ai && !mine && <span>{say(titleText(slot.title))}</span>}
        <div class="m-placer">
          <MoveBtn show={canMove(s, slot.id, beside(slot.id, -1))} label={tr('lobby.forward')} turn={slot.id < 3 ? 0 : 180} onClick={() => go(beside(slot.id, -1))} />
          <MoveBtn show={canMove(s, slot.id, beside(slot.id, 1))} label={tr('lobby.backward')} turn={slot.id < 3 ? 180 : 0} onClick={() => go(beside(slot.id, 1))} />
          {s.l.mode === 'skirmish' && canMove(s, slot.id, across(slot.id)) && <Btn size="petit" onClick={() => go(across(slot.id))}>{tr('lobby.switch')}</Btn>}
          {ai && s.host && <Btn size="petit" onClick={() => s.act({ k: 'slotKind', slot: slot.id, kind: s.room ? 'open' : 'closed' })}>{tr('lobby.removeAi')}</Btn>}
          {!ai && !mine && s.host && <Btn size="petit" onClick={() => s.act({ k: 'kick', slot: slot.id })}>{tr('lobby.kick')}</Btn>}
        </div>
      </header>
      {edit ? (
        <>
          <RacePicker value={race} onPick={setRace} locked={cast !== null} />
          {cast ? <p class="m-note">{tr('lobby.cast', { race: say(RACES[cast].name) })}</p> : !ai && <Perks race={race} />}
          <Swatches label={tr('lobby.color')} value={slot.color} onPick={setColor} {...(mine ? { level: levelOf(profile.value.xp) } : {})}
            taken={s.l.slots.filter((q) => busy(q) && q.id !== slot.id).map((q) => q.color)} />
          {ai && (
            <div class="m-cerveau">
              <span>{tr('lobby.difficulty')}</span>
              <Choice<Difficulty> label={tr('lobby.difficulty')} value={slot.difficulty} onPick={(difficulty) => s.act({ k: 'ai', slot: slot.id, difficulty })}
                options={(['easy', 'normal', 'hard', 'brutal'] as const).map((v) => ({ v, label: say(DIFFICULTIES[v].name), tip: say(DIFFICULTIES[v].desc) }))} />
              <span>{tr('lobby.personality')}</span>
              <Choice<PersonalityChoice> label={tr('lobby.personality')} value={slot.personality} onPick={(personality) => s.act({ k: 'ai', slot: slot.id, personality })}
                options={(['random', 'rusher', 'turtle', 'economist', 'balanced'] as const).map((v) => ({
                  v, label: v === 'random' ? tr('persona.random') : say(PERSONALITIES[v as Personality].name), tip: tr(`persona.${v}.tip`),
                }))} />
            </div>
          )}
        </>
      ) : <Perks race={race} full />}
    </section>
  );
}

function MoveBtn({ show, label, turn, onClick }: { show: boolean; label: string; turn: number; onClick: () => void }): JSX.Element | null {
  if (!show) return null;
  return (
    <Btn size="petit" onClick={onClick}>
      <svg class="m-fleche" viewBox="0 0 24 24" aria-hidden="true" style={{ rotate: `${turn}deg` }}><path d="M10 4 19 12l-9 8v-5H4V9h6Z" fill="currentColor" /></svg>
      {label}
    </Btn>
  );
}

function Nobody({ s, slot }: { s: Salon; slot: LobbySlot }): JSX.Element {
  return (
    <section class="m-coin" aria-label={tr('lobby.empty')}>
      <header><h2>{!s.room ? tr('lobby.empty') : slot.kind === 'open' ? tr('lobby.open') : tr('lobby.closed')}</h2></header>
      <p>{tr(!s.room ? 'lobby.empty.text' : slot.kind === 'open' ? 'lobby.open.text' : 'lobby.closed.text')}</p>
    </section>
  );
}

const CHOICES: readonly RaceChoice[] = [...RACE_IDS, 'random'];

/** Choix du peuple : le portrait de son champion, ses atouts au survol et au clavier. */
function RacePicker({ value, onPick, locked = false }: { value: RaceChoice; onPick: (r: RaceChoice) => void; locked?: boolean }): JSX.Element {
  return (
    <div class="m-peuples" role="radiogroup" aria-label={tr('lobby.race')}>
      {CHOICES.map((r, i) => {
        const on = r === value;
        return (
          <button
            key={r} type="button" role="radio" aria-checked={on} disabled={locked && !on} class={`m-papier ${on ? 'recit' : ''}`}
            {...tipFor(<RaceCard race={r} />)} onMouseEnter={() => !on && uiSound.play('hover')}
            onClick={() => {
              if (on) return;
              uiSound.play('click');
              onPick(r);
            }}
          >
            <Cutout seed={i + 90} skew={3} />
            {r === 'random' ? <span class="m-visage"><b class="m-question">?</b></span> : <Face unit={`${r}_champion`} color={RACE_TINT[r]} />}
            <b>{r === 'random' ? tr('race.random') : say(RACES[r].name)}</b>
          </button>
        );
      })}
    </div>
  );
}
function RaceCard({ race }: { race: RaceChoice }): JSX.Element {
  if (race === 'random') return <><h3>{tr('race.random')}</h3><p>{tr('race.random.text')}</p></>;
  const r = RACES[race];
  return (
    <>
      <h3>{say(r.people)}</h3>
      <p>{quote(r.motto)}</p>
      <ul class="m-atouts">{r.perks.map((p) => <li key={p.fr}>{say(p)}</li>)}</ul>
      <p>{tr('race.champion', { name: say(CHAMPIONS[race].name) })}</p>
    </>
  );
}

function Perks({ race, full = false }: { race: RaceChoice; full?: boolean }): JSX.Element {
  if (race === 'random') return <p class="m-note">{tr('race.random.text')}</p>;
  const r = RACES[race];
  return (
    <div class="m-note">
      {full && <h3>{say(r.name)}</h3>}
      <ul class="m-atouts">{r.perks.map((p) => <li key={p.fr}>{say(p)}</li>)}</ul>
    </div>
  );
}
