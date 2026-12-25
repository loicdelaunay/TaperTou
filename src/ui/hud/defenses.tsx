import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { hideTip } from '../kit/index';
import {
  MAX_SOCKETS, TRAP_LEVELS, TURRETS, TURRET_TYPES, WALL_LEVELS, check, foesAtWall, incomePerSec, mineCost, mineMax, trapCost, turretCost,
  turretRefund, turretUpgradeCost, wallCost,
  type AgeId, type PlayerCommand, type TurretType,
} from '../../sim/index';
import { Bar, Block, Key, Pips, Price, shakeNo } from './bits';
import { Cut } from './cut';
import { ROMAN, countdown, dec, int, name, say } from './format';
import { Ico, Picture, turretArt } from './pictures';
import { useHud, useLive } from './model';
import { MineTip, SocketTip, TrapTip, WallTip, useTip } from './tips';

/** Écran étroit ou interface agrandie : les défenses tiennent dans un tiroir, ouvert d'un clic. */
export function DefensesDrawer(): JSX.Element {
  const hud = useHud();
  const [open, setOpen] = useState(false);
  const v = useLive((h) => ({ guns: h.player.base.sockets.filter((t) => t).length, room: h.player.base.sockets.length, wall: h.player.base.wall.level, mine: check(h.state, h.player, { k: 'upgradeMine' }) === null }));
  return (
    <Block w={116} h={160} seed={201} title={say('hud.def.title')} class={`drawer ${open ? 'open' : ''}`}>
      <button
        type="button" class="drawer-door on" aria-expanded={open}
        onClick={() => {
          hud.audio.ui(open ? 'close' : 'open');
          hud.socket.value = null;
          setOpen(!open);
        }}
      >
        <Ico name="turret" size={62} />
        <Pips level={v.guns} open={v.room} max={MAX_SOCKETS} />
        <span class="drawer-more"><Ico name="mine" size={30} />{v.mine && <Ico name="xp" size={24} />}</span>
      </button>
      {open && <div class="drawer-body"><Defenses /></div>}
    </Block>
  );
}

/** Défenses de la base : socles de tourelles, mur, piège, et la mine qui paie tout ça. */
export function Defenses(): JSX.Element {
  const hud = useHud();
  const banned = useLive((h) => h.state.config.mutators.includes('noTurrets'));
  const open = hud.socket.value;
  return (
    <Block w={316} h={160} seed={211} title={say('hud.def.title')} class="defenses">
      <div class="sockets">
        {Array.from({ length: MAX_SOCKETS }, (_, i) => <Socket key={i} index={i} />)}
      </div>
      <div class="works">
        <Work cmd={{ k: 'upgradeWall' }} what="wall" />
        <Work cmd={{ k: 'upgradeTrap' }} what="trap" />
        <Mine />
      </div>
      {banned && <p class="banned"><Ico name="lock" size={26} />{say('hud.no.mutator')}</p>}
      {open !== null && hud.acting && <SocketMenu index={open} />}
    </Block>
  );
}

function Socket({ index }: { index: number }): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const v = useLive((h) => {
    const p = h.player;
    const t = p.base.sockets[index];
    const open = index < p.base.sockets.length;
    const cmd: PlayerCommand = t ? { k: 'upgradeTurret', socket: index } : { k: 'buildTurret', socket: index, turret: 'gunner' };
    return { open, type: t?.type ?? null, age: t?.age ?? 0, no: open ? check(h.state, p, cmd) : 'locked', owner: p.id, next: p.age };
  }, index);
  const { type } = v;
  const chosen = hud.socket.value === index;
  const upgrade = type !== null && v.no !== 'max';
  return (
    <button
      type="button" disabled={!v.open} class={`socket on ${v.open ? '' : 'shut'} ${type ? 'built' : 'free'} ${chosen ? 'chosen' : ''} ${v.no === null ? 'yes' : ''}`}
      aria-label={say('hud.def.socket', { n: index + 1 })}
      onClick={(e) => {
        hideTip();
        if (!hud.acting) return;
        if (v.no === 'mutator') return hud.refuse(say('hud.no.mutator'), e.currentTarget);
        hud.audio.ui(chosen ? 'close' : 'open');
        hud.stopAim();
        hud.socket.value = chosen ? null : index;
      }}
      {...tip(<SocketTip index={index} />)}
    >
      <svg class="plinth" viewBox="0 0 70 34" aria-hidden="true">
        <path d="M10 6H60L66 15L62 31H8L4 15Z" fill="var(--bulle)" />
        <path d="M12.5 8.5H57.5L62.5 15.5L59.5 28.5H10.5L7.5 15.5Z" fill={v.open ? '#8a8399' : 'var(--encre-3)'} />
        <path d="M7.5 15.5H62.5L59.5 28.5H10.5Z" fill="var(--encre)" opacity="0.28" />
      </svg>
      {type && <Picture name={turretArt(type, v.age as AgeId)} color={hud.color(v.owner)} max={140} class="socket-gun" spare={<Ico name={type} size={48} class="socket-gun" />} />}
      {type && <b class="socket-age">{ROMAN[v.age]}</b>}
      {upgrade && <Ico name="xp" size={26} class="socket-up" />}
      {!type && v.open && <span class="socket-plus">+</span>}
      {!v.open && <Ico name="lock" size={26} class="socket-lock" />}
    </button>
  );
}

/** Mur et piège : un clic, un niveau. */
function Work({ cmd, what }: { cmd: PlayerCommand; what: 'wall' | 'trap' }): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const v = useLive((h) => {
    const p = h.player;
    const level = what === 'wall' ? p.base.wall.level : p.base.trap.level;
    const work = what === 'wall' && p.base.wall.work ? countdown(p.base.wall.work) : '';
    return { level, cost: what === 'wall' ? wallCost(p) : trapCost(p), no: check(h.state, p, cmd), age: p.age, owner: p.id, work, halted: work !== '' && foesAtWall(h.state, p) };
  }, what);
  const max = what === 'wall' ? WALL_LEVELS : TRAP_LEVELS;
  return (
    <button
      type="button" class={`work on ${what} ${v.no ? 'no' : 'yes'} ${v.level === 0 ? 'absent' : ''} ${v.work ? 'site' : ''}`} aria-label={say(`hud.def.${what}`)}
      onClick={(e) => {
        if (!hud.order(cmd, 'build', e.currentTarget)) shakeNo(e.currentTarget);
      }}
      {...tip(what === 'wall' ? <WallTip /> : <TrapTip />)}
    >
      <Cut w={92} h={66} seed={what === 'wall' ? 231 : 237} tone="encre3" skew={3} shadow={2} margin={2} />
      <Picture
        name={what === 'wall' ? `wall_${v.age}` : 'traps'} frame={what === 'wall' ? Math.max(0, v.level - 1) : v.age} color={hud.color(v.owner)} max={120}
        class="work-pic" spare={<Ico name={what} size={38} class="work-pic" />}
      />
      <Pips level={v.level} open={max} max={max} />
      {what === 'wall' && v.level > 0 && <Bar read={(h) => h.player.base.wall.hp / Math.max(1, h.player.base.wall.maxHp)} />}
      {v.work ? <Site left={v.work} halted={v.halted} /> : v.no === 'max' ? <Ico name="check" size={22} class="work-ok" /> : <Price cost={v.cost} class="mini" />}
    </button>
  );
}

/** Mur en travaux : le temps qui reste, à la place du prix. L'ennemi au pied du mur arrête le chantier. */
const Site = ({ left, halted }: { left: string; halted: boolean }): JSX.Element => (
  <span class={`site-sign ${halted ? 'halted' : ''}`}>{halted ? say('hud.def.halted') : <><Ico name="hammer" size={20} />{left}</>}</span>
);

function Mine(): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const v = useLive((h) => {
    const p = h.player;
    return {
      level: p.mine, cost: mineCost(p), no: check(h.state, p, { k: 'upgradeMine' }), full: p.mine >= mineMax(p), banned: p.mods.goldMine <= 0,
      more: dec(incomePerSec({ ...p, mine: p.mine + 1 }) - incomePerSec(p)),
    };
  });
  return (
    <button
      type="button" class={`work mine on ${v.no ? 'no' : 'yes'} ${v.banned ? 'forbidden' : ''}`} aria-label={say('hud.def.mine')}
      onClick={(e) => {
        if (!hud.order({ k: 'upgradeMine' }, 'build', e.currentTarget)) shakeNo(e.currentTarget);
      }}
      {...tip(<MineTip />)}
    >
      <Cut w={100} h={66} seed={241} fill="#6b4a12" skew={3} shadow={2} margin={2} />
      <Ico name="mine" size={42} class="work-pic" />
      <Key class="mine-key">M</Key>
      <b class={v.banned ? 'mine-ban' : 'mine-more'}>{v.banned ? say('hud.def.banned') : v.full ? say('hud.def.lv', { n: v.level }) : `+${v.more}/s`}</b>
      {v.banned || v.full ? <Ico name="lock" size={22} class="work-ok" /> : <Price cost={v.cost} class="mini" />}
    </button>
  );
}

/* ───────────────────────── Menu d'un socle ───────────────────────── */

function SocketMenu({ index }: { index: number }): JSX.Element {
  const hud = useHud();
  const ref = useRef<HTMLDivElement>(null);
  const v = useLive((h) => {
    const t = h.player.base.sockets[index];
    return { type: t?.type ?? null, age: t?.age ?? 0, mine: h.player.age };
  }, index);
  // Un clic ailleurs referme le menu, sans gêner ce qui est cliqué.
  useEffect(() => {
    const away = (e: PointerEvent): void => {
      const el = e.target as Element;
      if (!ref.current?.contains(el) && !el.closest('.socket')) hud.socket.value = null;
    };
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [hud]);
  return (
    <div ref={ref} class="socket-menu on" role="dialog" aria-label={say('hud.def.socket', { n: index + 1 })}>
      {v.type
        ? <Built index={index} type={v.type} age={v.age as AgeId} next={v.mine as AgeId} />
        : TURRET_TYPES.map((type, i) => <Offer key={type} index={index} type={type} age={v.mine as AgeId} seed={260 + i * 9} />)}
    </div>
  );
}

function Offer({ index, type, age, seed }: { index: number; type: TurretType; age: AgeId; seed: number }): JSX.Element {
  const hud = useHud();
  const d = TURRETS[type][age]!;
  const cost = useLive((h) => turretCost(h.player, type), type);
  return (
    <button
      type="button" class="offer"
      onClick={(e) => {
        if (hud.order({ k: 'buildTurret', socket: index, turret: type }, 'build', e.currentTarget)) hud.socket.value = null;
        else shakeNo(e.currentTarget);
      }}
    >
      <Cut w={176} h={222} seed={seed} worn={false} />
      <span class="offer-pic"><Picture name={turretArt(type, age)} color={hud.color(hud.player.id)} max={220} spare={<Ico name={type} size={70} />} /></span>
      <strong>{name(d.name)}</strong>
      <span class="offer-desc">{name(d.desc)}</span>
      <Price cost={cost} />
    </button>
  );
}

function Built({ index, type, age, next }: { index: number; type: TurretType; age: AgeId; next: AgeId }): JSX.Element {
  const hud = useHud();
  const v = useLive((h) => ({ up: turretUpgradeCost(h.player, index), back: turretRefund(h.player, index), no: check(h.state, h.player, { k: 'upgradeTurret', socket: index }) }), index);
  const better = v.no !== 'max' ? TURRETS[type][next]! : null;
  return (
    <div class="gun-sheet">
      <Cut w={360} h={222} seed={291} worn={false} />
      <span class="offer-pic"><Picture name={turretArt(type, age)} color={hud.color(hud.player.id)} max={220} spare={<Ico name={type} size={70} />} /></span>
      <div class="gun-text">
        <strong>{name(TURRETS[type][age]!.name)}</strong>
        <span class="offer-desc">{name(TURRETS[type][age]!.desc)}</span>
      </div>
      {better
        ? (
          <button
            type="button" class="gun-up"
            onClick={(e) => {
              if (hud.order({ k: 'upgradeTurret', socket: index }, 'build', e.currentTarget)) hud.socket.value = null;
              else shakeNo(e.currentTarget);
            }}
          >
            <Cut w={196} h={62} seed={297} tone="ok" worn={false} skew={3} shadow={3} />
            <span><b>{say('hud.def.upgrade')}</b><small>{name(better.name)}</small></span>
            <Price cost={v.up} class="mini" />
          </button>
        )
        : <p class="gun-up fine"><Ico name="check" size={24} />{say('hud.no.turretFine')}</p>}
      <button
        type="button" class="gun-sell"
        onClick={() => {
          if (hud.order({ k: 'sellTurret', socket: index }, 'coin')) hud.socket.value = null;
        }}
      >
        <Cut w={124} h={62} seed={299} tone="baffe" worn={false} skew={3} shadow={3} />
        <b>{say('hud.def.sell')}</b><small>+{int(v.back)} <Ico name="gold" size={18} /></small>
      </button>
    </div>
  );
}
