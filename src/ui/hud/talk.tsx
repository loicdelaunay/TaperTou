import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Case } from '../kit/index';
import { within } from '../kit/zone';
import { check, type LText, type PingKind, type Team } from '../../sim/index';
import { Key } from './bits';
import { Cut } from './cut';
import { int, name, say } from './format';
import { useHud, useLive } from './model';
import { Ico } from './pictures';
import { PING_ICON } from './react';
import { TextTip, useTip } from './tips';

/** Se parler sans quitter la scène : discussion, petites phrases, signaux posés sur le terrain, dons d'or. */

/* ───────────────────────── Petites phrases ───────────────────────── */

/** L'identifiant envoyé sur le réseau est la place dans cette liste : on n'en retire jamais, on ajoute à la fin. */
export const EMOTES: readonly LText[] = [
  { fr: 'Bien joué !', en: 'Well played!' },
  { fr: 'À l\'aide !', en: 'Help!' },
  { fr: 'On y va !', en: 'Let\'s go!' },
  { fr: 'Merci !', en: 'Thanks!' },
  { fr: 'Oups…', en: 'Oops…' },
  { fr: 'Même pas mal !', en: 'Didn\'t even hurt!' },
  { fr: 'Baston !', en: 'Fight!' },
  { fr: 'Attends-moi !', en: 'Wait for me!' },
];

/** Bulles qui sortent des étiquettes des joueurs, en haut de l'écran. */
export function Bubbles({ team }: { team: Team }): JSX.Element {
  const hud = useHud();
  const mates = useLive((h) => h.state.players.filter((p) => p.team === team).sort((a, b) => a.slot - b.slot).map((p) => p.id), team);
  return (
    <>
      {hud.bubbles.value.filter((b) => mates.includes(b.player)).map((b) => (
        <span key={`${b.player}${b.until}`} class="bubble" style={{ '--row': mates.indexOf(b.player), '--rows': mates.length }}>
          <Case tone="bulle" seed={b.player + 40} skew={3} shadow={3}>{name(EMOTES[b.emote] ?? EMOTES[0]!)}</Case>
        </span>
      ))}
    </>
  );
}

/* ───────────────────────── Don d'or ───────────────────────── */

/** Parts de la bourse proposées à un allié. */
const SHARES = [0.1, 0.25, 0.5] as const;

export function GiftButton({ to, team }: { to: number; team: Team }): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const [open, setOpen] = useState(false);
  const gold = useLive((h) => Math.floor(h.player.gold / 10) * 10);
  const mate = hud.state.players[to]!.name;
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent): void => {
      if (!(e.target as Element).closest('.gift')) setOpen(false);
    };
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [open]);
  return (
    <span class={`gift side${team}`}>
      <button type="button" class="gift-open on" aria-label={say('hud.gift.title', { name: mate })} onClick={() => setOpen(!open)} {...tip(<TextTip title={say('hud.gift.title', { name: mate })} text={say('hud.gift.text')} />)}>
        <Ico name="coins" size={30} />
      </button>
      {open && (
        <Case tone="bulle" seed={77} class="gift-menu on">
          <b>{say('hud.gift.title', { name: mate })}</b>
          <span>
            {SHARES.map((share) => {
              const amount = Math.max(10, Math.round((gold * share) / 10) * 10);
              return (
                <button
                  key={share} type="button" class="gift-sum" disabled={check(hud.state, hud.player, { k: 'giveGold', to, amount }) !== null}
                  onClick={() => {
                    hud.order({ k: 'giveGold', to, amount }, 'coin');
                    setOpen(false);
                  }}
                >
                  <Cut w={86} h={38} seed={80 + share * 100} tone="recit" worn={false} skew={3} shadow={2} margin={2} />
                  <Ico name="gold" size={20} />{int(amount)}
                </button>
              );
            })}
          </span>
        </Case>
      )}
    </span>
  );
}

/* ───────────────────────── Discussion ───────────────────────── */

export function Chat(): JSX.Element | null {
  const hud = useHud();
  const open = hud.chatOpen.value;
  const lines = hud.chat.value.filter((l) => open || l.until > hud.now).slice(open ? -8 : -4);
  if (!open && lines.length === 0) return null;
  return (
    <div class={`chat ${open ? 'open' : ''}`}>
      <ol aria-live="polite">
        {lines.map((l) => (
          <li key={l.id} style={{ '--player': l.player >= 0 ? hud.color(l.player) : 'var(--bulle)' }}>
            <b>{l.name}</b>{l.team && <i>{say('hud.chat.toTeam')}</i>}<span>{l.text}</span>
          </li>
        ))}
      </ol>
      {open && <ChatBox />}
    </div>
  );
}

function ChatBox(): JSX.Element {
  const hud = useHud();
  const input = useRef<HTMLInputElement>(null);
  const mates = useLive((h) => h.state.players.filter((p) => p.team === h.side && p.id !== h.me).length);
  const [team, setTeam] = useState(false);
  useEffect(() => input.current?.focus(), []);
  const close = (): void => {
    hud.chatOpen.value = false;
  };
  const send = (): void => {
    const text = input.current?.value.trim().slice(0, 160) ?? '';
    if (text) hud.session.chat(text, team && mates > 0);
    close();
  };
  return (
    <Case tone="bulle" seed={91} class="chat-box on">
      <div class="chat-line">
        {mates > 0 && <button type="button" class={`chat-to ${team ? 'team' : ''}`} onClick={() => setTeam(!team)}>{say(team ? 'hud.chat.team' : 'hud.chat.all')}</button>}
        <input
          ref={input} maxLength={160} placeholder={say('hud.chat.placeholder')} aria-label={say('hud.chat.title')}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') send();
            else if (e.key === 'Escape') close();
            else if (e.key === 'Tab' && mates > 0) {
              e.preventDefault();
              setTeam(!team);
            }
          }}
        />
        <Key>⏎</Key>
      </div>
      {hud.me >= 0 && (
        <div class="emotes">
          {EMOTES.map((e, i) => (
            <button
              key={i} type="button"
              onClick={() => {
                hud.session.send({ k: 'emote', id: i });
                close();
              }}
            >
              {name(e)}
            </button>
          ))}
        </div>
      )}
    </Case>
  );
}

/* ───────────────────────── Signaux ───────────────────────── */

const PINGS: readonly { kind: PingKind; dx: number; dy: number }[] = [
  { kind: 'attack', dx: 0, dy: -1 }, { kind: 'gold', dx: 1, dy: 0 }, { kind: 'look', dx: 0, dy: 1 }, { kind: 'defend', dx: -1, dy: 0 },
];

/** Roue des signaux : Alt + clic, puis on choisit ; ou on glisse vers un côté et on relâche. */
export function PingWheel(): JSX.Element | null {
  const hud = useHud();
  const at = hud.wheel.value;
  const [hot, setHot] = useState<PingKind | null>(null);
  useEffect(() => {
    if (!at) return;
    const pick = (e: PointerEvent): PingKind | null => {
      const dx = e.clientX - at.sx;
      const dy = e.clientY - at.sy;
      if (Math.hypot(dx, dy) < 26 * hud.unit.value) return null;
      return PINGS.reduce((a, b) => (b.dx * dx + b.dy * dy > a.dx * dx + a.dy * dy ? b : a)).kind;
    };
    const move = (e: PointerEvent): void => setHot(pick(e));
    const done = (e: PointerEvent): void => {
      const kind = pick(e);
      if (!kind) return; // simple clic : la roue reste ouverte
      hud.session.send({ k: 'ping', x: at.x, kind });
      hud.wheel.value = null;
    };
    setHot(null);
    addEventListener('pointermove', move);
    addEventListener('pointerup', done);
    return () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', done);
    };
  }, [at]);
  if (!at) return null;
  return (
    <div class="wheel on" style={{ left: `${at.sx}px`, top: `${at.sy}px` }}>
      {PINGS.map((p, i) => (
        <span key={p.kind} class={`wheel-item ${hot === p.kind ? 'hot' : ''}`} style={{ '--dx': p.dx, '--dy': p.dy }}>
          <Cut w={92} h={74} seed={630 + i * 5} tone={hot === p.kind ? 'recit' : 'encre'} worn={false} skew={4} />
          <Ico name={PING_ICON[p.kind]} size={38} />
          <b>{say(`hud.ping.${p.kind}`)}</b>
        </span>
      ))}
    </div>
  );
}

/** Signaux plantés sur le terrain ; hors champ, ils attendent au bord de l'écran. */
export function Markers(): JSX.Element | null {
  const hud = useHud();
  const refs = useRef(new Map<number, HTMLElement>());
  const list = hud.markers.value;
  useEffect(() => {
    if (list.length === 0) return;
    let frame = 0;
    const place = (): void => {
      frame = requestAnimationFrame(place);
      for (const m of list) {
        const el = refs.current.get(m.id);
        if (!el) continue;
        const p = hud.view.worldToScreen(m.x, 65, 0);
        const pad = 56 * hud.unit.value;
        const x = within(p.x, 0, pad);
        el.style.transform = `translate(${x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        el.classList.toggle('away', x !== p.x);
      }
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [list, hud]);
  if (list.length === 0) return null;
  return (
    <>
      {list.map((m) => (
        <span
          key={m.id} class="marker" style={{ '--player': hud.color(m.player) }}
          ref={(el) => {
            if (el) refs.current.set(m.id, el);
            else refs.current.delete(m.id);
          }}
        >
          <span class="marker-ring" />
          <span class="marker-flag"><Ico name={PING_ICON[m.kind]} size={44} /><b>{hud.state.players[m.player]?.name}</b></span>
        </span>
      ))}
    </>
  );
}
