import type { ButtonHTMLAttributes, CSSProperties, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { titleText } from '../../app/profile';
import type { LobbySlot } from '../../net/lobby';
import { DIFFICULTIES, PERSONALITIES, PLAYER_COLORS, RACES, getMission, type MapId } from '../../sim/index';
import { uiSound } from '../kit/index';
import { chat } from './lan';
import { Btn, Cutout, Glyph, Sprite } from './paper';
import { Building, Mystery, Puppet } from './puppet';
import { busy, canMove, move, raceOf, row, type Salon } from './salon';
import { Curtain, Scenery } from './scenery';
import { foe, say, tr } from './text';

/**
 * L'affiche de catch : les deux camps face à face, chacun devant sa base, dans l'ordre du champ de bataille. Le décor
 * choisi sert de fond ; carte au hasard, le rideau reste fermé.
 */

/** Marionnette soulevée par sa ficelle : place d'origine, déplacement en px, place survolée (-1 = aucune). */
interface Lift {
  from: number;
  x: number;
  y: number;
  over: number;
}

export function Ring({ s, picked, onPick }: { s: Salon; picked: number; onPick: (slot: number) => void }): JSX.Element {
  const { l } = s;
  const [lift, setLift] = useState<Lift | null>(null);
  const grab = useRef<{ from: number; x: number; y: number; lifted: boolean } | null>(null);

  useEffect(() => {
    if (!lift) return;
    const drop = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      grab.current = null;
      setLift(null);
    };
    addEventListener('keydown', drop, true);
    return () => removeEventListener('keydown', drop, true);
  }, [lift !== null]);

  /** Glisser-déposer. Le même geste sans bouger reste un simple clic. */
  const hold = (from: number): ButtonHTMLAttributes<HTMLButtonElement> => ({
    onPointerDown: (e) => {
      if (e.button !== 0 || !l.slots.some((q) => canMove(s, from, q.id))) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { from, x: e.clientX, y: e.clientY, lifted: false };
    },
    onPointerMove: (e) => {
      const g = grab.current;
      if (!g) return;
      // Bouton relâché sans que la page l'ait su : la marionnette ne reste pas collée à la souris.
      if (e.buttons === 0) {
        grab.current = null;
        return setLift(null);
      }
      const [x, y] = [e.clientX - g.x, e.clientY - g.y];
      if (!g.lifted && Math.hypot(x, y) < 9) return;
      g.lifted = true;
      const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el instanceof HTMLElement && el.dataset.slot !== undefined);
      const over = under ? Number((under as HTMLElement).dataset.slot) : -1;
      setLift({ from, x, y, over: canMove(s, from, over) ? over : -1 });
    },
    onPointerUp: () => {
      if (!grab.current?.lifted || !lift) return;
      if (lift.over >= 0) {
        uiSound.play('click');
        move(s, from, lift.over);
        onPick(lift.over);
      }
      setLift(null);
    },
    onPointerCancel: () => {
      grab.current = null;
      setLift(null);
    },
    onClick: () => {
      // Le clic qui termine un déplacement ne compte pas.
      const lifted = grab.current?.lifted;
      grab.current = null;
      if (lifted) return;
      uiSound.play('click');
      onPick(from);
    },
  });

  const side = (right: boolean): JSX.Element => (
    <div class={`m-rangee ${right ? 'd' : 'g'}`} role="group" aria-label={tr(right ? 'lobby.right' : 'lobby.left')}>
      {row(l, right).map((slot) => (
        <Place key={slot.id} s={s} slot={slot} picked={picked === slot.id} lift={lift} hold={hold(slot.id)} onPick={() => onPick(slot.id)} />
      ))}
    </div>
  );
  const map = l.mode === 'campaign' && l.missionId ? getMission(l.missionId).map : l.map;
  return (
    <section class={`m-ring n${l.teamSize} ${l.mode} ${lift ? 'glisse' : ''}`}>
      <div class={`m-toile ${map === 'random' ? 'ferme' : ''}`} aria-hidden="true">
        {map === 'random' ? <Curtain /> : <Scenery map={map as MapId} />}
        <i class="m-camp g" /><i class="m-camp d" /><i class="m-dechirure" />
      </div>
      {side(false)}
      <div class="m-contre" aria-hidden="true"><Sprite name="fx_impact" frame={0} /><b>VS</b></div>
      {l.mode === 'skirmish' ? side(true) : l.mode === 'survival' ? <Horde /> : <Foes s={s} />}
    </section>
  );
}

function Place({ s, slot, picked, lift, hold, onPick }: {
  s: Salon; slot: LobbySlot; picked: boolean; lift: Lift | null; hold: ButtonHTMLAttributes<HTMLButtonElement>; onPick: () => void;
}): JSX.Element {
  const { l } = s;
  const right = slot.id >= 3;
  const race = raceOf(l, slot);
  const lifted = lift?.from === slot.id;
  const state = [busy(slot) ? 'pris' : 'vide', picked ? 'choisi' : '', lifted ? 'souleve' : '', lift?.over === slot.id ? 'cible' : ''].join(' ');
  const style = { '--c': PLAYER_COLORS[slot.color], '--i': slot.id, ...(lifted ? { '--dx': `${lift.x}px`, '--dy': `${lift.y}px` } : {}) } as CSSProperties;
  return (
    <div class={`m-place ${state}`} data-slot={slot.id} style={style}>
      {busy(slot) ? (
        <button {...hold} type="button" class="m-combattant" aria-pressed={picked}>
          {race !== 'random' && <Building race={race} age={l.startAge} color={slot.color} flip={right} class="m-base" />}
          <i class="m-sol" />
          <span class="m-corps">
            <i class="m-fil" />
            {race === 'random' ? <Mystery flip={right} start={slot.id} /> : <Puppet unit={`${race}_champion`} color={slot.color} flip={right} />}
          </span>
          <Bubble name={slot.name} />
          <Plate s={s} slot={slot} />
        </button>
      ) : <Vacant s={s} slot={slot} picked={picked} onPick={onPick} />}
    </div>
  );
}

/** Le nom en gros, comme sur une affiche de catch, à la couleur du joueur. */
function Plate({ s, slot }: { s: Salon; slot: LobbySlot }): JSX.Element {
  const ai = slot.kind === 'ai';
  return (
    <span class="m-papier m-nom">
      <Cutout seed={slot.id + 60} skew={4} />
      <Rank s={s} id={slot.id} />
      <b class={slot.name.length > 13 ? 'long' : ''}>{slot.name}</b>
      <span>
        {ai
          ? <><Glyph name="ai" size={1.25} />{[say(DIFFICULTIES[slot.difficulty].name), ...(slot.personality === 'random' ? [] : [say(PERSONALITIES[slot.personality].name).toLowerCase()])].join(', ')}</>
          : say(titleText(slot.title))}
      </span>
      {!ai && s.room && (
        <em class={slot.ready && !slot.away ? 'pret' : ''}>
          <Glyph name={slot.away ? 'hourglass' : slot.clientId === s.l.hostId ? 'champion' : slot.ready ? 'check' : 'hourglass'} size={1.38} />
          {slot.away ? tr('online.away') : slot.clientId === s.l.hostId ? tr('lobby.host') : slot.ready ? tr('lobby.ready') : tr('lobby.waiting')}
        </em>
      )}
    </span>
  );
}

/** Rang de la base sur le champ de bataille. Seul dans son équipe, il n'y a rien à dire. */
const Rank = ({ s: { l }, id }: { s: Salon; id: number }): JSX.Element | null =>
  l.teamSize > 1 ? <i class="m-rang">{tr(`lobby.rank.${id % 3 === 0 ? 0 : id % 3 === l.teamSize - 1 ? 2 : 1}`)}</i> : null;

/** Place sans combattant : un piquet et une pancarte, qui dit ce qu'on peut y faire. */
function Vacant({ s, slot, picked, onPick }: { s: Salon; slot: LobbySlot; picked: boolean; onPick: () => void }): JSX.Element {
  const label = !s.room ? tr('lobby.empty') : slot.kind === 'open' ? tr('lobby.open') : tr('lobby.closed');
  const addAi = (): void => {
    s.act({ k: 'slotKind', slot: slot.id, kind: 'ai' });
    onPick();
  };
  return (
    <div class="m-pancarte" aria-current={picked}>
      <i class="m-piquet" />
      <div class="m-papier kraft">
        <Cutout seed={slot.id + 70} skew={6} />
        <Rank s={s} id={slot.id} />
        <b>{label}</b>
        {s.host && <Btn size="petit" onClick={addAi}>{tr('lobby.addAi')}</Btn>}
        {s.room && s.host && (
          <Btn size="petit" onClick={() => s.act({ k: 'slotKind', slot: slot.id, kind: slot.kind === 'open' ? 'closed' : 'open' })}>
            {tr(slot.kind === 'open' ? 'lobby.close' : 'lobby.reopen')}
          </Btn>
        )}
        {!s.host && slot.kind === 'open' && <Btn size="petit" onClick={() => s.act({ k: 'move', slot: slot.id })}>{tr('lobby.sit')}</Btn>}
      </div>
    </div>
  );
}

const BUBBLE_MS = 7000;

/** Dernier message du joueur, dans une bulle au-dessus de sa marionnette. */
function Bubble({ name }: { name: string }): JSX.Element | null {
  const last = chat.value.findLast((m) => m.name === name);
  const [gone, setGone] = useState(last?.id ?? 0);
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setGone(last.id), BUBBLE_MS);
    return () => clearTimeout(timer);
  }, [last?.id]);
  if (!last || last.id <= gone) return null;
  return <span class="m-papier m-bulle" key={last.id}><Cutout seed={last.id} skew={5} />{last.text}</span>;
}

/* ───────────────────────── En face, dans les modes coopératifs ───────────────────────── */

const MOB = ['machines_2_heavy', 'undead_1_melee', 'reptiles_2_heavy', 'undead_2_melee', 'humans_2_fast', 'reptiles_0_melee', 'machines_1_melee', 'undead_0_melee'];

/** La horde sort du décor par un trou dans le papier. */
function Horde(): JSX.Element {
  return (
    <div class="m-rangee d m-horde">
      <i class="m-trou" />
      <div class="m-meute">{MOB.map((u, i) => <Puppet key={u} unit={u} color={11} flip pose={i % 3 === 0 ? 'cast' : i % 3 === 1 ? 'walkA' : 'windup'} class={`h${i}`} />)}</div>
      <span class="m-papier rideau m-nom"><Cutout seed={77} skew={4} /><b>{tr('survival.horde')}</b><span>{tr('survival.horde.note')}</span></span>
    </div>
  );
}

function Foes({ s }: { s: Salon }): JSX.Element | null {
  if (!s.l.missionId) return null;
  const allies = s.l.slots.filter((q) => q.id < 3 && busy(q)).length;
  const foes = getMission(s.l.missionId).foes.filter((f) => (f.from ?? 1) <= allies);
  return (
    <div class="m-rangee d">
      {foes.map((f, i) => (
        <div key={f.name} class="m-place pris adverse" style={{ '--c': PLAYER_COLORS[3 + i], '--i': i } as CSSProperties}>
          <span class="m-combattant">
            <Building race={f.race} age={f.age ?? s.l.startAge} color={3 + i} flip class="m-base" />
            <i class="m-sol" />
            <span class="m-corps"><Puppet unit={`${f.race}_champion`} color={3 + i} flip /></span>
            <span class="m-papier m-nom"><Cutout seed={i + 80} skew={4} /><b class={foe(f.name).length > 13 ? 'long' : ''}>{foe(f.name)}</b><span>{say(RACES[f.race].name)}</span></span>
          </span>
        </div>
      ))}
    </div>
  );
}
