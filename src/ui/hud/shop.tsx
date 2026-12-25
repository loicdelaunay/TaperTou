import type { JSX } from 'preact';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { hideTip } from '../kit/index';
import {
  ROLE_LEVEL_MAX, SHOP_ROLES, check, getUnit, popCap, popUsed, roleUpgradeCost, roleUpgradeMax, shopUnit, unitCost,
  type BaseRole, type ShopRole,
} from '../../sim/index';
import { Cut } from './cut';
import { Key, Pips, Price, U, shakeNo } from './bits';
import { countdown, name, say } from './format';
import { Ico, Portrait } from './pictures';
import { useFill, useHud, useLive, useShaken } from './model';
import { QueueTip, UnitTip, UpgradeTip, useTip } from './tips';

/** La boutique : cinq troupes, le géant et le champion. Un clic, une troupe. */
export function Shop(): JSX.Element {
  return (
    <div class="shop">
      <Queue />
      {SHOP_ROLES.map((role, i) => <Card key={role} role={role} index={i} />)}
    </div>
  );
}

const STAR: ReadonlySet<ShopRole> = new Set<ShopRole>(['giant', 'champion']);

function Card({ role, index }: { role: ShopRole; index: number }): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const ref = useShaken<HTMLDivElement>();
  const star = STAR.has(role);
  const v = useLive((h) => {
    const p = h.player;
    const def = shopUnit(p, role);
    return {
      def: def.id, pop: def.pop, cost: unitCost(p, role), no: check(h.state, p, { k: 'train', role }), owner: p.id,
      queued: p.queue.filter((q) => q.role === role).length,
      // Comme pour la population, les renforts de passage ne comptent pas. Les troupes des âges d'avant, si.
      out: role === 'champion' ? 0 : h.state.units.reduce((n, u) => n + Number(u.owner === p.id && u.life === 0 && getUnit(u.def).role === role), 0),
      status: role === 'champion' ? p.champion.status : 'ready',
    };
  }, role);
  const back = useLive((h) => (role === 'champion' && h.player.champion.status === 'dead' ? countdown(h.player.champion.t) : ''), role);
  const w = star ? 112 : 104;
  const h = star ? 156 : 122;
  const buy = (e: MouseEvent): void => {
    const el = e.currentTarget as Element;
    // Le champion est déjà dehors : on va le voir plutôt que de refuser.
    if (role === 'champion' && v.status === 'alive') {
      const u = hud.state.units.find((q) => q.id === hud.player.champion.unit);
      if (u) hud.goTo(u.x);
      return;
    }
    if (!hud.order({ k: 'train', role }, 'train', el)) shakeNo(el);
  };
  const undo = (e: MouseEvent): void => {
    e.preventDefault();
    const at = hud.player.queue.map((q) => q.role).lastIndexOf(role);
    if (at >= 0) hud.order({ k: 'cancel', index: at }, 'back');
  };
  return (
    <div ref={ref} class={`card ${star ? 'star' : ''} ${role}`}>
      <button
        type="button" class={`card-main on ${v.no && v.status !== 'alive' ? 'no' : ''} is-${v.status}`}
        style={{ width: U(w), height: U(h) }} onClick={buy} onContextMenu={undo}
        aria-label={[name(getUnit(v.def).name), v.cost, v.out && say('hud.shop.out', { n: v.out }), v.queued && say('hud.shop.queued', { n: v.queued })].filter(Boolean).join(', ')} {...tip(<UnitTip role={role} />)}
      >
        <Cut w={w} h={h} seed={11 + index * 7} fill={role === 'giant' ? '#5e1a2e' : role === 'champion' ? '#5b3f0e' : undefined} />
        {star && <Rays warm={role === 'giant'} />}
        <span class="card-light" />
        <span class="card-face"><Portrait def={v.def} color={hud.color(v.owner)} /></span>
        <Key class="card-key">{index + 1}</Key>
        <span class="card-pop"><b>{v.pop}</b><Ico name="pop" size={20} /></span>
        <span class="card-counts">
          {v.out > 0 && <b class="card-out"><Ico name="fist" size={16} />{v.out}</b>}
          {v.queued > 0 && <b class="card-count">×{v.queued}</b>}
        </span>
        {v.status === 'alive' && <ChampionLife />}
        {v.status === 'dead' && <span class="card-back"><Ico name="hourglass" size={24} /><b>{back}</b></span>}
        <Price cost={v.cost} />
      </button>
      {!star && <Upgrade role={role as BaseRole} index={index} />}
    </div>
  );
}

/** Rayons de papier derrière les vedettes. */
const Rays = ({ warm }: { warm: boolean }): JSX.Element => (
  <svg class="rays" viewBox="-50 -50 100 100" aria-hidden="true">
    {Array.from({ length: 9 }, (_, i) => (
      <path key={i} d="M0 0L-9 -72H9Z" transform={`rotate(${i * 40 + 8})`} fill={warm ? 'var(--baffe)' : 'var(--recit)'} opacity="0.5" />
    ))}
  </svg>
);

/** Le champion se bat : ses étoiles et sa vie remplacent son prix. */
function ChampionLife(): JSX.Element {
  const ref = useFill<HTMLElement>((h) => {
    const u = h.state.units.find((q) => q.id === h.player.champion.unit);
    return u ? u.hp / u.maxHp : 0;
  }, (el, v) => (el.style.transform = `scaleX(${v.toFixed(3)})`));
  return <span class="card-life"><span class="bar"><i ref={ref} /></span><b>{say('hud.shop.fighting')}</b></span>;
}

function Upgrade({ role, index }: { role: BaseRole; index: number }): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const v = useLive((h) => ({
    level: h.player.roleLevel[role], open: roleUpgradeMax(h.player), cost: roleUpgradeCost(h.player, role),
    no: check(h.state, h.player, { k: 'upgradeRole', role }),
  }), role);
  const full = v.no === 'max' || v.no === 'age';
  return (
    <button
      type="button" class={`upgrade on ${v.no ? 'no' : 'yes'}`} aria-label={say('hud.shop.upgrade', { role: say(`hud.role.${role}`) })}
      onClick={(e) => {
        if (!hud.order({ k: 'upgradeRole', role }, 'build', e.currentTarget)) shakeNo(e.currentTarget);
      }}
      {...tip(<UpgradeTip role={role} />)}
    >
      <Cut w={104} h={31} seed={70 + index * 5} tone="encre3" skew={3} shadow={2} margin={2} />
      <Ico name={role} size={24} />
      <Pips level={v.level} open={v.open} max={ROLE_LEVEL_MAX} />
      {full ? <Ico name={v.level >= ROLE_LEVEL_MAX ? 'star' : 'lock'} size={18} /> : <Coins cost={v.cost} />}
    </button>
  );
}

/** Prix sans étiquette, pour les petits boutons : jaune quand on peut payer. */
export function Coins({ cost }: { cost: number }): JSX.Element {
  const rich = useLive((h) => h.player.gold >= cost, cost);
  return <b class={`coins ${rich ? 'rich' : ''}`}>{cost}</b>;
}

/* ───────────────────────── File d'attente ───────────────────────── */

/**
 * La file de la simulation n'a pas d'identifiants. On les retrouve en comparant avec l'instant d'avant, pour que
 * chaque troupe garde sa pince à linge et glisse vers la sortie quand la première s'en va.
 */
export function rename(before: readonly { id: number; def: string }[], defs: readonly string[], fresh: () => number): { id: number; def: string }[] {
  let from = 0;
  return defs.map((def) => {
    const at = before.findIndex((q, i) => i >= from && q.def === def);
    if (at < 0) return { id: fresh(), def };
    from = at + 1;
    return before[at]!;
  });
}

/** Les prochaines troupes sèchent sur une corde à linge, dans l'ordre de sortie. */
function Queue(): JSX.Element | null {
  const hud = useHud();
  const tip = useTip();
  const list = useLive((h) => h.player.queue.map((q) => q.def).join(' '));
  const stuck = useLive((h) => {
    const q = h.player.queue[0];
    return !!q && q.t <= 0 && popUsed(h.state, h.player) + getUnit(q.def).pop > popCap(h.state, h.player);
  });
  const fill = useFill<HTMLElement>((h) => {
    const q = h.player.queue[0];
    return q ? 1 - q.t / q.total : 0;
  }, (el, v) => (el.style.transform = `scaleX(${v.toFixed(3)})`), list);
  useEffect(() => {
    if (stuck) hud.crowded();
  }, [stuck, hud]);
  const pegs = useRef<{ id: number; def: string }[]>([]);
  pegs.current = useMemo(() => rename(pegs.current, list ? list.split(' ') : [], () => hud.newId()), [list, hud]);
  if (!list) return null;
  const defs = pegs.current;
  const wide = defs.length * 48 + 22;
  return (
    <div class="queue" style={{ width: U(wide) }}>
      <svg class="rope" viewBox={`0 0 ${wide} 20`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0 3Q${wide / 2} ${10 + defs.length} ${wide} 4`} fill="none" stroke="var(--encre)" stroke-opacity="0.45" stroke-width="3.5" transform="translate(1 2)" />
        <path d={`M0 3Q${wide / 2} ${10 + defs.length} ${wide} 4`} fill="none" stroke="#e8d3a6" stroke-width="2.6" />
        <path d={`M0 3Q${wide / 2} ${10 + defs.length} ${wide} 4`} fill="none" stroke="#a47f4a" stroke-width="2.6" stroke-dasharray="2 4" />
      </svg>
      {defs.map(({ id, def }, i) => {
        // Même parabole que la corde, pour que chacun pende à la bonne hauteur.
        const x = (i * 48 + 35) / wide;
        const y = 3 + 2 * (7 + defs.length) * x * (1 - x);
        return (
          <button
            key={id} type="button" class={`hung on ${i === 0 && stuck ? 'stuck' : ''}`} style={{ left: U(i * 48 + 11), top: U(y) }}
            aria-label={say('hud.queue.cancel', { name: name(getUnit(def).name) })}
            onClick={() => {
              hideTip();
              hud.order({ k: 'cancel', index: i }, 'back');
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              hideTip();
              hud.order({ k: 'cancel', index: i }, 'back');
            }}
            {...tip(<QueueTip index={i} />)}
          >
            <Cut w={44} h={42} seed={140 + i * 3} tone="encre3" skew={3} shadow={2} margin={2} worn={false} />
            <Portrait def={def} color={hud.color(hud.player.id)} />
            {i === 0 && <span class="bar"><i ref={fill} /></span>}
            {i === 0 && stuck && <Ico name="pop" size={24} class="hung-stuck" />}
            <Ico name="cross" size={28} class="hung-x" />
            <span class="peg" />
          </button>
        );
      })}
    </div>
  );
}
