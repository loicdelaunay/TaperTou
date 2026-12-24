import type { JSX } from 'preact';
import {
  AGES, POWERS, RACES, TECH_BY_ID, getUnit, incomePerSec, popCap, popUsed,
  type BaseRole,
} from '../../sim/index';
import { Bar, Block, Pips } from './bits';
import { Cut } from './cut';
import { isPortal, nameOf } from './foes';
import { ROMAN, countdown, dec, int, name, say } from './format';
import { useHud, useLive } from './model';
import { Ico, Portrait } from './pictures';
import { powerIcon } from './powers';
import { TechTip, TextTip, useTip } from './tips';

/** Loge du spectateur : tout savoir du joueur suivi, sans rien pouvoir toucher. */
export function Spectator(): JSX.Element | null {
  const hud = useHud();
  const alone = useLive((h) => h.me >= 0 && !h.allied);
  const list = useLive((h) => h.state.players.filter((p) => !isPortal(p)).map((p) => p.id));
  const dead = hud.me >= 0;
  const p = hud.player;
  // Dernière base de son camp : la partie est jouée, il ne reste que les mots de la fin à écouter.
  if (alone) return null;
  return (
    <footer class="spectator">
      <div class="seats on">
        <span class="seats-title"><Ico name="spectate" size={34} />{say(dead ? 'hud.spec.dead' : 'hud.spec.title')}</span>
        {list.map((id, i) => <Seat key={id} id={id} index={i} />)}
      </div>
      <Folder key={p.id} />
      {hud.session.kind === 'local' && <Speed />}
    </footer>
  );
}

function Seat({ id, index }: { id: number; index: number }): JSX.Element {
  const hud = useHud();
  const v = useLive((h) => ({ on: h.player.id === id, alive: h.state.players[id]!.alive, name: nameOf(h.state.players[id]) }), id);
  return (
    <button
      type="button" class={`seat ${v.on ? 'on-seat' : ''} ${v.alive ? '' : 'out'}`} style={{ '--player': hud.color(id) }} aria-pressed={v.on}
      onClick={() => {
        hud.audio.ui('click');
        hud.watch(id);
      }}
    >
      <Cut w={196} h={40} seed={801 + id * 7} fill={v.on ? hud.color(id) : 'var(--encre-2)'} worn={false} skew={4} shadow={3} />
      <kbd class="key">{index + 1}</kbd><b>{v.name}</b>
    </button>
  );
}

const ROLES: readonly BaseRole[] = ['melee', 'ranged', 'heavy', 'fast', 'special'];

/** Dossier du joueur suivi : bourse, file, améliorations, technologies, pouvoirs. */
function Folder(): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const p = hud.player;
  const v = useLive((h) => ({ gold: int(h.player.gold), inc: dec(incomePerSec(h.player)), pop: `${popUsed(h.state, h.player)} / ${popCap(h.state, h.player)}`, mine: h.player.mine, age: h.player.age, kills: h.player.stats.kills, losses: h.player.stats.losses }));
  const queue = useLive((h) => h.player.queue.map((q) => q.def).join(' '));
  const techs = useLive((h) => h.player.techs.join(' '));
  const research = useLive((h) => h.player.research?.tech ?? '');
  const levels = useLive((h) => ROLES.map((r) => h.player.roleLevel[r]).join(''));
  const learned = techs.split(' ').filter(Boolean);
  // Jusqu'à vingt-quatre pièces dans le dossier : au-delà de deux rangées, elles rapetissent au lieu de déborder.
  const size = learned.length + (research ? 1 : 0) > 12 ? 26 : 34;
  return (
    <Block w={1330} h={124} seed={821} class="folder">
      <span class="folder-face" style={{ '--player': hud.color(p.id) }}><b>{ROMAN[v.age]}</b><small>{name(AGES[v.age]!.name)}</small><em>{name(RACES[p.race].people)}</em></span>
      <span class="folder-nums">
        <span><Ico name="gold" size={28} /><b>{v.gold}</b><small>+{v.inc}/s</small></span>
        <span><Ico name="pop" size={28} /><b>{v.pop}</b></span>
        <span><Ico name="mine" size={28} /><b>{v.mine}</b></span>
        <span><Ico name="skull" size={28} /><b>{int(v.kills)}</b><small>/ {int(v.losses)}</small></span>
      </span>
      <span class="folder-army">
        <span class="folder-roles">{ROLES.map((r, i) => <span key={r} {...tip(<TextTip title={say(`hud.role.${r}`)} />)}><Ico name={r} size={26} /><Pips level={Number(levels[i])} open={5} max={5} /></span>)}</span>
        <span class="folder-queue">
          {queue ? queue.split(' ').map((d, i) => <span key={`${i}${d}`} title={name(getUnit(d).name)}><Portrait def={d} color={hud.color(p.id)} />{i === 0 && <Bar read={(h) => (h.player.queue[0] ? 1 - h.player.queue[0].t / h.player.queue[0].total : 0)} />}</span>) : <small>{say('hud.spec.noQueue')}</small>}
        </span>
      </span>
      <span class="folder-techs">
        {learned.map((id) => <span key={id} {...tip(<TechTip id={id} />)}><Ico name={TECH_BY_ID[id]!.icon} size={size} /></span>)}
        {research && <span class="now" {...tip(<TechTip id={research} />)}><Ico name={TECH_BY_ID[research]!.icon} size={size} /><Bar read={(h) => (h.player.research ? 1 - h.player.research.t / h.player.research.total : 0)} /></span>}
        {!techs && !research && <small>{say('hud.spec.noTech')}</small>}
      </span>
      <span class="folder-powers">{([0, 1, 2] as const).map((slot) => <PowerState key={slot} slot={slot} />)}</span>
    </Block>
  );
}

function PowerState({ slot }: { slot: 0 | 1 | 2 }): JSX.Element {
  const v = useLive((h) => ({ race: h.player.race, age: h.player.age, left: h.player.powers[slot] > 0 ? countdown(h.player.powers[slot]) : '', locked: h.player.age < POWERS[h.player.race][slot].minAge }), slot);
  return <span class={v.locked ? 'locked' : v.left ? 'waiting' : ''}><Ico name={powerIcon(v.race, slot, v.age)} size={46} /><small>{v.locked ? <Ico name="lock" size={20} /> : v.left || '✓'}</small></span>;
}

const SPEEDS = [0.5, 1, 2, 4] as const;

/** Vitesse de lecture d'une partie locale. */
export function Speed(): JSX.Element {
  const hud = useHud();
  void hud.beat.value;
  const { speed, paused } = hud.session;
  return (
    <div class="speed on">
      <Cut w={236} h={52} seed={841} worn={false} skew={4} />
      <button type="button" class={paused ? 'chosen' : ''} aria-label={say('hud.speed.pause')} onClick={() => { hud.session.setPaused(!paused); hud.refresh(); }}><Ico name={paused ? 'play' : 'pause'} size={28} /></button>
      {SPEEDS.map((x) => (
        <button key={x} type="button" class={!paused && speed === x ? 'chosen' : ''} aria-label={say('hud.speed.set', { x })} onClick={() => { hud.session.setPaused(false); hud.session.setSpeed(x); hud.refresh(); }}>×{dec(x)}</button>
      ))}
    </div>
  );
}

