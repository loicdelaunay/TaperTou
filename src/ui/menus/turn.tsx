import type { JSX } from 'preact';
import { Notice } from '../kit/index';
import { tr } from './text';

/** Téléphone tenu debout : l'interface y serait illisible, mieux vaut demander un quart de tour. */
export function TurnDevice(): JSX.Element {
  return (
    <Notice title={tr('turn.title')} class="debout">
      <svg viewBox="-60 -60 120 120" aria-hidden="true">
        <path d="M-52 -14A54 54 0 0 1 22 -49" fill="none" stroke="var(--baffe)" stroke-width="7" stroke-linecap="round" />
        <path d="M17 -62L41 -42 12 -33Z" fill="var(--baffe)" />
        <g>
          <path d="M-20 -31L18 -33 20 44 -18 45Z" fill="var(--encre)" />
          <path d="M-14 -23L13 -24 15 34 -13 35Z" fill="var(--lagon)" />
          <path d="M-6 1L-6 -10M6 -11L6 0M-9 15Q0 23 10 14" fill="none" stroke="var(--bulle)" stroke-width="4" stroke-linecap="round" />
        </g>
      </svg>
      <p>{tr('turn.text')}</p>
    </Notice>
  );
}
