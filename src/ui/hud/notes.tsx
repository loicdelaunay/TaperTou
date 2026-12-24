import type { JSX } from 'preact';
import { getUnit } from '../../sim/index';
import { Case, type Tone } from '../kit/index';
import { nameOf } from './foes';
import { name } from './format';
import { type Note, type NoteTone, useHud } from './model';
import { Ico, Portrait } from './pictures';
import { Stars } from './bits';

/** Colonne de droite : avis cliquables et palmarès des belles prises. Discret, jamais plus de quatre à la fois. */

const TONE: Record<NoteTone, Tone> = { info: 'bulle', good: 'bulle', bad: 'baffe', tech: 'neon' };

export function Notes(): JSX.Element | null {
  const hud = useHud();
  const list = hud.notes.value;
  if (list.length === 0) return null;
  return <div class="notes" aria-live="polite">{list.map((n) => <NoteCard key={n.key} n={n} />)}</div>;
}

function NoteCard({ n }: { n: Note }): JSX.Element {
  const hud = useHud();
  const go = n.go;
  return (
    <button
      type="button" class={`note on ${n.tone} ${go === undefined ? '' : 'go'}`}
      onClick={() => {
        if (go !== undefined) hud.goTo(go);
        hud.dismiss(n.id);
      }}
    >
      <Case tone={TONE[n.tone]} seed={n.id} skew={4} shadow={3} margin={3}>
        <span class="note-pic">
          {n.def ? <Portrait def={n.def} color={hud.color(n.player ?? 0)} /> : <Ico name={n.icon ?? 'scroll'} size={38} />}
        </span>
        <span class="note-text"><b>{n.text}</b>{n.sub && <small>{n.sub}</small>}</span>
        {go !== undefined && <Ico name="search" size={24} />}
      </Case>
    </button>
  );
}

/** Seules les prises qui comptent : champions, géants et vétérans. */
export function Feats(): JSX.Element | null {
  const hud = useHud();
  const list = hud.feats.value;
  if (list.length === 0) return null;
  return (
    <ol class="feats">
      {list.map((f) => (
        <li key={f.id}>
          <b style={{ '--player': hud.color(f.killer) }}>{nameOf(hud.state.players[f.killer])}</b>
          <Ico name="skull" size={20} />
          <span style={{ '--player': hud.color(f.victim) }}>{name(getUnit(f.def).name)}</span>
          {f.stars > 1 && <Stars n={f.stars} />}
        </li>
      ))}
    </ol>
  );
}

/** Refus : un petit papier rouge, juste à côté de ce qui a été cliqué. */
export function Refused(): JSX.Element | null {
  const r = useHud().refusal.value;
  if (!r) return null;
  return (
    <div key={r.id} class="refused" role="status" style={{ left: `${r.x}px`, top: `${r.y}px` }}>
      <Case tone="baffe" seed={r.id} skew={3} shadow={3}>{r.text}</Case>
    </div>
  );
}

