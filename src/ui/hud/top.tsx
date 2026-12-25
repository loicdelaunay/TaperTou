import type { JSX } from 'preact';
import { AGES, CHAMPIONS, RACES, RALLY_AT, TICK_RATE, WEAR_END, incomePerSec, popCap, popUsed, type Team } from '../../sim/index';
import { Bar, Key, U } from './bits';
import { Cut, Pin } from './cut';
import { LAST_ACT, decayOf } from './decay';
import { isPortal, mixed, nameOf, underField } from './foes';
import { ROMAN, clock, countdown, dec, int, name, say } from './format';
import { Minimap } from './minimap';
import { useHud, useLive, useShaken } from './model';
import { Ico, Portrait } from './pictures';
import { Bubbles, GiftButton } from './talk';
import { AID_SHOWN, ClockTip, FighterTip, GoldTip, PopTip, TextTip, useTip } from './tips';

/** Haut de l'écran : les deux camps face à face, comme sur une affiche de catch. Au centre, l'horloge et la bourse. */
export function Top(): JSX.Element {
  return (
    <header class="hud-top">
      <Corner team={0} />
      <Purse />
      <Corner team={1} />
    </header>
  );
}

function Corner({ team }: { team: Team }): JSX.Element {
  const ids = useLive((h) => h.state.players.filter((p) => p.team === team).sort((a, b) => a.slot - b.slot).map((p) => p.id), team);
  return (
    <div class={`corner side${team} n${ids.length}`}>
      {ids.map((id) => <Fighter key={id} id={id} n={ids.length} team={team} />)}
      <Bubbles team={team} />
    </div>
  );
}

const SIZE: Record<number, { h: number; face: number }> = { 1: { h: 92, face: 92 }, 2: { h: 50, face: 50 }, 3: { h: 36, face: 36 } };

function Fighter({ id, n, team }: { id: number; n: number; team: Team }): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const ref = useShaken<HTMLDivElement>();
  const v = useLive((h) => {
    const p = h.state.players[id]!;
    return {
      name: nameOf(p), race: p.race, age: p.age, alive: p.alive, portal: isPortal(p), field: underField(p), wall: p.base.wall.hp > 0, shield: p.base.shield > 1,
      low: p.alive && p.base.hp < p.base.maxHp * 0.25, followed: !h.acting && h.player.id === id, ally: h.acting && id !== h.me && p.team === h.side && p.alive,
      busy: !!p.evolving, mixed: mixed(p, h.state), rallies: p.base.rallies ?? 0,
    };
  }, id);
  const hp = useLive((h) => int(Math.ceil(h.state.players[id]!.base.hp)), id);
  const { h, face } = SIZE[n] ?? SIZE[3]!;
  const color = hud.color(id);
  const w = 566;
  return (
    <div ref={ref} class={`fighter ${v.alive ? '' : 'out'} ${v.low ? 'low' : ''} ${v.followed ? 'followed' : ''}`} style={{ height: U(h), '--player': color }}>
      <button
        type="button" class="fighter-main on"
        onClick={() => {
          if (hud.acting) hud.goTo(hud.homeX(id));
          else hud.watch(id);
        }}
        {...tip(<FighterTip id={id} />)}
      >
        <Cut w={w} h={h} seed={401 + id * 13} worn={id === hud.me} quiet="top" skew={4} />
        <span class="fighter-face" style={{ width: U(face), height: U(face - 6) }}><Portrait def={CHAMPIONS[v.race].id} color={color} /></span>
        <span class="fighter-text">
          <strong>{v.name}</strong>
          <small>
            {v.busy && <Ico name="xp" size={18} />}
            {n === 1 && !hud.tight.value ? <><span>{name(AGES[v.age]!.name)}</span>{!v.mixed && <span>{name(RACES[v.race].people)} ·</span>}</> : ROMAN[v.age]}
          </small>
        </span>
        {v.portal
          ? <span class="fighter-portal">{hud.state.survival ? <Horde /> : say('hud.top.portal')}</span>
          : (
            <span class={`fighter-life ${v.field ? 'field' : ''}`}>
              {/* Les sursauts qui restent à cette base : un repère s'efface une fois franchi. */}
              <Bar
                read={(q) => q.state.players[id]!.base.hp / q.state.players[id]!.base.maxHp} color={color} class="hp"
                marks={v.alive && !v.field ? RALLY_AT.slice(v.rallies) : []}
              />
              {v.shield && !v.field && <Bar read={(q) => q.state.players[id]!.base.shield / Math.max(1, q.state.players[id]!.base.maxShield)} class="aegis" />}
              {v.wall && <Bar read={(q) => q.state.players[id]!.base.wall.hp / Math.max(1, q.state.players[id]!.base.wall.maxHp)} class="brick" />}
              <b>{v.field ? say('hud.top.field') : v.alive ? hp : say('hud.top.out')}</b>
            </span>
          )}
      </button>
      {v.ally && <GiftButton to={id} team={team} />}
    </div>
  );
}

/** Survie : ce qu'il reste de la vague, à la place d'une base. */
function Horde(): JSX.Element {
  const left = useLive((h) => {
    const v = h.state.survival;
    if (!v) return 0;
    const horde = h.state.players.find((p) => p.base.portal)?.id;
    return v.toSpawn.length + h.state.units.reduce((n, u) => n + (u.owner === horde ? 1 : 0), 0);
  });
  const phase = useLive((h) => h.state.survival?.phase ?? 'prep');
  return <>{phase === 'prep' ? say('hud.wave.resting') : say(left === 1 ? 'hud.wave.leftOne' : 'hud.wave.left', { n: left })}</>;
}

/* ───────────────────────── Bourse et horloge ───────────────────────── */

function Purse(): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const ref = useShaken<HTMLDivElement>();
  const gold = useLive((h) => int(h.player.gold));
  const inc = useLive((h) => dec(incomePerSec(h.player)));
  const aided = useLive((h) => (h.player.aid ?? 0) >= AID_SHOWN);
  const pop = useLive((h) => ({ n: popUsed(h.state, h.player), max: popCap(h.state, h.player) }));
  return (
    <div class="purse">
      <div ref={ref} class="purse-row">
        <span class="gold on" {...tip(<GoldTip />)}>
          <Cut w={236} h={54} seed={501} tone="recit" skew={4} />
          <Ico name="gold" size={42} />
          <b>{gold}</b>
          <small>+{inc}/s</small>
          {aided && <Ico name="heart" size={30} class="aided" />}
        </span>
        <Clock />
        <span class={`pop on ${pop.n >= pop.max ? 'full' : ''}`} {...tip(<PopTip />)}>
          <Cut w={160} h={54} seed={509} skew={4} />
          <Ico name="pop" size={40} />
          <b>{pop.n}<small>/{pop.max}</small></b>
        </span>
      </div>
      <Minimap />
      {hud.aim.value !== null && <p class="aim-help">{say('hud.power.aimHelp')}</p>}
    </div>
  );
}

/** Secondes avant la mort subite, au moment de l'annoncer. */
const WARN = 60;

/** L'horloge s'use comme les bases : intacte tant qu'elles encaissent bien, écornée ensuite, roussie à la mort subite seulement, car l'heure doit se lire. */
const frayed = (wear: number): number => (Math.round(8 * Math.min(1, Math.max(0, (wear - 1) / (WEAR_END - 1)))) / 8) * 0.55;

function Clock(): JSX.Element {
  const tip = useTip();
  const v = useLive((h) => {
    const s = h.state;
    if (s.survival) {
      const prep = s.survival.phase === 'prep';
      return { time: prep ? countdown(s.survival.t) : clock(s.tick), sub: say('hud.wave.n', { n: s.survival.wave + (prep ? 1 : 0) }), hot: prep && s.survival.t < 5 * TICK_RATE, worn: 0 };
    }
    const d = decayOf(s);
    if (!d) return { time: clock(s.tick), sub: '', hot: false, worn: 0 };
    if (s.suddenDeath >= 0) return { time: clock(s.tick), sub: say('hud.sudden.on'), hot: true, worn: 1 };
    const worn = frayed(d.wear);
    const left = d.at - s.tick;
    if (left <= WARN * TICK_RATE) return { time: countdown(left), sub: say('hud.sudden.soon'), hot: true, worn };
    return { time: clock(s.tick), sub: d.share >= LAST_ACT ? say('hud.sudden.at', { t: clock(d.at) }) : '', hot: false, worn };
  });
  return (
    <span class={`clock on ${v.hot ? 'hot' : ''} ${v.sub ? 'two' : ''}`} {...tip(<ClockTip />)}>
      <Cut w={148} h={60} seed={517} tone={v.hot ? 'baffe' : 'bulle'} skew={4} worn={v.worn} />
      <Pin x="50%" y="0" />
      <b>{v.time}</b>
      {v.sub && <small>{v.sub}</small>}
    </span>
  );
}

/* ───────────────────────── Boutons ───────────────────────── */

export function Tools(): JSX.Element {
  const hud = useHud();
  return (
    <nav class="tools">
      <Tool icon="settings" keyName={say('hud.key.esc')} title={say('hud.menu.title')} run={() => hud.open('menu')} seed={601} />
      <Tool icon="key" keyName="F1" title={say('hud.help.title')} run={() => hud.open('help')} seed={607} />
    </nav>
  );
}

/** En réseau seulement : la discussion et la qualité de la liaison, là où s'affichent les messages. */
export function Social(): JSX.Element | null {
  const hud = useHud();
  const tip = useTip();
  const ms = hud.latency.value;
  if (hud.session.kind !== 'lan' || hud.chatOpen.value) return null;
  return (
    <nav class="social">
      <Tool icon="chat" keyName="⏎" title={say('hud.chat.title')} run={() => (hud.chatOpen.value = true)} seed={613} />
      {ms >= 0 && <span class={`lag on ${ms < 60 ? 'good' : ms < 140 ? 'fair' : 'poor'}`} {...tip(<TextTip title={say('hud.lag.title')} text={say('hud.lag.text')} />)}><i /><i /><i />{ms} ms</span>}
    </nav>
  );
}

function Tool({ icon, keyName, title, run, seed }: { icon: string; keyName: string; title: string; run: () => void; seed: number }): JSX.Element {
  const tip = useTip();
  return (
    <button type="button" class="tool on" aria-label={title} onClick={run} {...tip(<TextTip title={title} />)}>
      <Cut w={44} h={44} seed={seed} tone="bulle" skew={3} shadow={3} margin={0} worn={false} />
      <Ico name={icon} size={30} />
      <Key>{keyName}</Key>
    </button>
  );
}
