import type { JSX } from 'preact';
import { tipFor } from '../kit/index';
import { AGES, POWERS, TICK_RATE, powerReady, type AgeId, type RaceId } from '../../sim/index';
import { Key, U, shakeNo } from './bits';
import { Cut } from './cut';
import { countdown, name, say } from './format';
import { powerKeys } from './input';
import { Ico } from './pictures';
import { useFill, useHud, useLive, useShaken } from './model';
import { PowerTip } from './tips';

/** Les trois pouvoirs : un clic pour viser, un second sur le champ de bataille pour lancer. */
export function Powers(): JSX.Element {
  return <div class="powers">{([0, 1, 2] as const).map((slot) => <Power key={slot} slot={slot} />)}</div>;
}

/** La frappe change de forme à chaque âge, et d'icône avec elle. */
export const powerIcon = (race: RaceId, slot: 0 | 1 | 2, age: AgeId): string => (slot === 0 ? `strike${age}` : POWERS[race][slot].icon);

function Power({ slot }: { slot: 0 | 1 | 2 }): JSX.Element {
  const hud = useHud();
  const ref = useShaken<HTMLDivElement>();
  const v = useLive((h) => {
    const p = h.player;
    return { race: p.race, age: p.age, no: powerReady(p, slot) };
  }, slot);
  const left = useLive((h) => (h.player.powers[slot] > 0 ? countdown(h.player.powers[slot]) : ''), slot);
  const d = POWERS[v.race][slot];
  // Le cache de carton redescend au rythme de la recharge.
  const lid = useFill<HTMLElement>((h) => h.player.powers[slot] / Math.max(1, d.cd * TICK_RATE * h.player.mods.powerCd), (el, x) => (el.style.transform = `scaleY(${x.toFixed(3)})`), slot, v.race);
  const locked = v.no === 'age';
  const aiming = hud.aim.value === slot;
  const label = name(d.names[slot === 0 ? v.age : 0] ?? d.names[0]!);
  return (
    <div ref={ref} class={`power ${locked ? 'locked' : v.no ? 'waiting' : 'ready'} ${aiming ? 'aiming' : ''}`}>
      <button
        type="button" class="power-main on" style={{ width: U(98), height: U(130) }} aria-label={label}
        onClick={(e) => {
          hud.startAim(slot, e.currentTarget);
          if (hud.aim.value !== slot && v.no) shakeNo(e.currentTarget);
        }}
        {...tipFor(<PowerTip slot={slot} />)}
      >
        <Cut w={98} h={130} seed={351 + slot * 11} fill={aiming ? 'var(--recit)' : undefined} />
        <Key class="power-key">{powerKeys.value[slot]}</Key>
        <span class="power-disc"><Ico name={powerIcon(v.race, slot, v.age)} size={72} /></span>
        {!locked && <span class="power-lid"><i ref={lid} /></span>}
        {locked && <Ico name="lock" size={34} class="power-lock" />}
        <b class="power-foot">{locked ? name(AGES[d.minAge]!.name) : left || say(aiming ? 'hud.power.aiming' : 'hud.power.ready')}</b>
      </button>
    </div>
  );
}
