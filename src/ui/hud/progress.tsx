import type { JSX } from 'preact';
import { AGES, TECHS, TECH_BY_ID, check, evolveInfo, type AgeId, type PlayerState, type SimState } from '../../sim/index';
import { Bar, Block, Key, Price, shakeNo } from './bits';
import { countdown, int, name, say } from './format';
import { Ico, Picture } from './pictures';
import { useFill, useHud, useLive } from './model';
import { EvolveTip, TechButtonTip, useTip } from './tips';

/** Progression : l'âge suivant et la recherche en cours. */

/* ───────────────────────── Évolution ───────────────────────── */

export function Evolution(): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const v = useLive((h) => {
    const p = h.player;
    const e = evolveInfo(p);
    return {
      race: p.race, owner: p.id, next: e?.next ?? null, gold: e?.gold ?? 0, no: check(h.state, p, { k: 'evolve' }), busy: !!p.evolving,
      enough: !!e && p.xp >= e.xp,
    };
  });
  const ready = v.no === null;
  const top = v.no === 'max' || v.next === null;
  const next = (v.next ?? 5) as AgeId;
  return (
    <Block w={hud.tight.value ? 214 : 262} h={160} seed={311} title={say('hud.evo.title')} tab="baffe" class={`evolution ${ready ? 'ready' : ''} ${v.busy ? 'busy' : ''}`} cut={ready ? { fill: 'var(--baffe)' } : {}}>
      {ready && <Sunrays />}
      <button
        type="button" class="evolve on" disabled={top || !hud.acting}
        onClick={(e) => {
          if (!hud.order({ k: 'evolve' }, 'evolve', e.currentTarget)) shakeNo(e.currentTarget);
        }}
        {...tip(<EvolveTip />)}
      >
        <span class="evolve-pic">
          {top
            ? <Ico name="trophy" size={74} />
            : <Picture name={`base_${v.race}_${next}`} color={hud.color(v.owner)} max={260} spare={<Ico name="xp" size={74} />} />}
        </span>
        <span class="evolve-text">
          {top && <strong>{say('hud.evo.last')}</strong>}
          {!top && v.busy && <><strong>{say('hud.evo.running')}</strong><Countdown /></>}
          {!top && !v.busy && ready && <><strong class="go">{say('hud.evo.go')}</strong><em>{name(AGES[next]!.name)}</em></>}
          {!top && !v.busy && !ready && <><small>{say('hud.evo.next')}</small><strong>{name(AGES[next]!.name)}</strong></>}
          {!top && !v.busy && <Price cost={v.gold} class="mini" />}
        </span>
        {!top && <Key class="evolve-key">V</Key>}
      </button>
      {!top && <Xp busy={v.busy} enough={v.enough} />}
    </Block>
  );
}

const Countdown = (): JSX.Element => <em>{useLive((h) => countdown(h.player.evolving?.t ?? 0))}</em>;

function Xp({ busy, enough }: { busy: boolean; enough: boolean }): JSX.Element {
  const text = useLive((h) => {
    const p = h.player;
    const e = evolveInfo(p);
    return e ? `${int(Math.min(p.xp, e.xp))} / ${int(e.xp)}` : '';
  });
  return (
    <span class={`xp ${enough ? 'full' : ''}`}>
      <Bar
        read={(h) => {
          const p = h.player;
          if (p.evolving) return 1 - p.evolving.t / p.evolving.total;
          return p.xp / (evolveInfo(p)?.xp || 1);
        }}
      />
      {!busy && <b>{enough ? say('hud.evo.xpFull') : `${text} XP`}</b>}
    </span>
  );
}

/** Soleil de papier qui tourne lentement derrière le bouton prêt. */
const Sunrays = (): JSX.Element => (
  <span class="sun" aria-hidden="true">
    <svg viewBox="-100 -100 200 200">
      {Array.from({ length: 12 }, (_, i) => <path key={i} d="M0 0L-14 -150H14Z" transform={`rotate(${i * 30})`} fill="var(--recit)" />)}
    </svg>
  </span>
);

/* ───────────────────────── Technologies ───────────────────────── */

/** Nombre de technologies que le joueur pourrait lancer tout de suite. */
const affordable = (s: SimState, p: PlayerState): number => TECHS.reduce((n, t) => n + (check(s, p, { k: 'research', tech: t.id }) === null ? 1 : 0), 0);

export function TechButton(): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const v = useLive((h) => ({ now: h.player.research?.tech ?? '', free: h.player.research ? 0 : affordable(h.state, h.player), done: h.player.techs.length }));
  const left = useLive((h) => (h.player.research ? countdown(h.player.research.t) : ''));
  const t = v.now ? TECH_BY_ID[v.now] : null;
  const ring = useFill<SVGCircleElement>((h) => (h.player.research ? 1 - h.player.research.t / h.player.research.total : 0), (el, x) => el.setAttribute('stroke-dashoffset', String(Math.round(170 * (1 - x)))), v.now);
  return (
    <Block w={hud.tight.value ? 118 : 138} h={160} seed={331} title={say('hud.tech.short')} tab="neon" class={`tech-door ${v.free > 0 ? 'ready' : ''}`} cut={{ fill: v.free > 0 ? 'var(--neon-2)' : 'var(--encre-2)' }}>
      <button type="button" class="tech-open on" onClick={() => hud.open('tech')} {...tip(<TechButtonTip />)}>
        <Key class="tech-key">T</Key>
        {t
          ? (
            <>
              <svg class="tech-ring" viewBox="0 0 64 64" aria-hidden="true">
                <circle cx="32" cy="32" r="27" fill="none" stroke="var(--encre)" stroke-opacity="0.5" stroke-width="6" />
                <circle ref={ring} cx="32" cy="32" r="27" fill="none" stroke="var(--recit)" stroke-width="6" stroke-dasharray="170" stroke-dashoffset="170" transform="rotate(-90 32 32)" />
              </svg>
              <Ico name={t.icon} size={48} class="tech-icon" />
              <b class="tech-left">{left}</b>
            </>
          )
          : (
            <>
              <Ico name="book" size={66} class="tech-icon" />
              <span class="tech-say">{v.free > 0 ? say('hud.tech.pick') : say('hud.tech.idle')}</span>
            </>
          )}
      </button>
    </Block>
  );
}

