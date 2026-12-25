import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Pick } from '../../render/contracts';
import { AGES, DAMAGE_TABLE, TURRETS, getUnit, type DamageType, type EffectKind } from '../../sim/index';
import { Case } from '../kit/index';
import { waits } from './advice';
import { Bar, Stars } from './bits';
import { isPortal, nameOf, underField } from './foes';
import { ROMAN, int, name, say } from './format';
import { useHud, useLive } from './model';
import { Ico, Picture, Portrait, turretArt } from './pictures';
import { ARMOR_ICON, ARMOR_NAME, DAMAGE_ICON, DAMAGE_NAME } from './skills';
import { RallyLine } from './tips';

/** Ce qu'on montre du doigt sur la scène : une fiche courte, rangée dans la colonne de gauche, loin du combat. */

/** Temps d'arrêt de la souris avant de sortir la fiche, en ms : traverser la mêlée ne doit rien déclencher. */
const DWELL_MS = 320;

export const pickKey = (p: Pick): string => (!p ? '' : p.k === 'unit' ? `u${p.id}` : p.k === 'outpost' ? `o${p.index}` : p.k === 'base' ? `b${p.player}` : `t${p.player}.${p.socket}`);

export function Inspect(): JSX.Element | null {
  const hud = useHud();
  const p = hud.pointed.value;
  const key = pickKey(p);
  const [shown, show] = useState('');
  useEffect(() => {
    if (!key) return show('');
    const t = setTimeout(() => show(key), DWELL_MS);
    return () => clearTimeout(t);
  }, [key]);
  if (!p || shown !== key) return null;
  return (
    <Case tone="bulle" seed={73} skew={4} shadow={4} class="inspect">
      {p.k === 'unit' ? <UnitCard key={key} id={p.id} /> : p.k === 'turret' ? <TurretCard key={key} player={p.player} socket={p.socket} /> : p.k === 'base' ? <BaseCard key={key} player={p.player} /> : <OutpostCard key={key} index={p.index} />}
    </Case>
  );
}

const TYPES: readonly DamageType[] = ['slash', 'pierce', 'blunt', 'explosive', 'energy'];
const EFFECT_ICON: Partial<Record<EffectKind, string>> = {
  poison: 'poisoned', burn: 'burn', bleed: 'drop', stun: 'stun', slow: 'slow', root: 'root', sunder: 'sunder', weak: 'breath', mark: 'attack', haste: 'bolt', might: 'fist', guard: 'armor', regen: 'heart', evade: 'breath', invuln: 'dome',
};

function UnitCard({ id }: { id: number }): JSX.Element | null {
  const hud = useHud();
  const v = useLive((h) => {
    const u = h.state.units.find((q) => q.id === id);
    if (!u) return null;
    // Les auras se renouvellent sans cesse : un ensemble trié évite que les pastilles clignotent.
    const fx = [...new Set(u.fx.map((e) => EFFECT_ICON[e.k]).filter(Boolean))].sort().slice(0, 6).join(' ');
    return { def: u.def, owner: u.owner, level: u.level, hp: int(Math.ceil(u.hp)), max: int(u.maxHp), kills: u.kills, boss: !!u.boss, fx, waits: waits(h.state, u) };
  }, id);
  if (!v) return null;
  const d = getUnit(v.def);
  const foe = hud.state.players[v.owner]!.team !== hud.side;
  const weak = TYPES.filter((t) => DAMAGE_TABLE[t][d.armorType] >= 1.12);
  return (
    <div class="inspect-in" style={{ '--player': hud.color(v.owner) }}>
      <span class="inspect-face"><Portrait def={d.id} color={hud.color(v.owner)} /></span>
      <div>
        <h3>{name(d.name)} {v.level > 1 && <Stars n={v.level} />}</h3>
        <span class="inspect-hp"><Bar color={hud.color(v.owner)} read={(h) => { const u = h.state.units.find((q) => q.id === id); return u ? u.hp / u.maxHp : 0; }} /><b>{v.hp} / {v.max}</b></span>
        <p>
          <Ico name={DAMAGE_ICON[d.weapon.type]} size={22} />{name(DAMAGE_NAME[d.weapon.type])}
          <Ico name={ARMOR_ICON[d.armorType]} size={22} />{name(ARMOR_NAME[d.armorType])}
          {v.kills > 0 && <><Ico name="skull" size={22} />{v.kills}</>}
          {v.fx.split(' ').filter(Boolean).map((i) => <Ico key={i} name={i} size={22} />)}
        </p>
        {v.waits && <p><Ico name="hourglass" size={22} />{say('hud.inspect.muster')}</p>}
        {foe && weak.length > 0 && <p class="weak">{say('hud.tip.fears', { list: weak.map((t) => name(DAMAGE_NAME[t])).join(', ') })}</p>}
      </div>
    </div>
  );
}

function TurretCard({ player, socket }: { player: number; socket: number }): JSX.Element | null {
  const hud = useHud();
  const v = useLive((h) => {
    const t = h.state.players[player]?.base.sockets[socket];
    return t ? { type: t.type, age: t.age } : null;
  }, player, socket);
  if (!v) return <div class="inspect-in"><Ico name="socket" size={54} /><div><h3>{say('hud.def.free')}</h3>{player === hud.me && <p>{say('hud.def.freeText')}</p>}</div></div>;
  const d = TURRETS[v.type][v.age]!;
  return (
    <div class="inspect-in" style={{ '--player': hud.color(player) }}>
      <span class="inspect-face"><Picture name={turretArt(v.type, v.age)} color={hud.color(player)} max={220} spare={<Ico name={v.type} size={60} />} /></span>
      <div><h3>{name(d.name)} · {ROMAN[v.age]}</h3><p>{name(d.desc)}</p>{player === hud.me && <p class="weak">{say('hud.inspect.turret')}</p>}</div>
    </div>
  );
}

function BaseCard({ player }: { player: number }): JSX.Element {
  const hud = useHud();
  const v = useLive((h) => {
    const p = h.state.players[player]!;
    const life = isPortal(p) ? say('hud.top.portal') : underField(p) ? say('hud.top.field') : `${int(Math.ceil(p.base.hp))} / ${int(p.base.maxHp)} ${say('hud.stat.hp')}`;
    return { name: nameOf(p), age: p.age, life };
  }, player);
  return (
    <div class="inspect-in" style={{ '--player': hud.color(player) }}>
      <Ico name="home" size={54} />
      <div><h3>{v.name}</h3><p>{name(AGES[v.age]!.name)} · {v.life}</p><RallyLine id={player} /></div>
    </div>
  );
}

function OutpostCard({ index }: { index: number }): JSX.Element {
  const hud = useHud();
  const owner = useLive((h) => h.state.outposts[index]?.owner ?? -1, index);
  const pays = hud.player.mods.goldPassive > 0;
  return (
    <div class="inspect-in">
      <Ico name="flag" size={54} />
      <div><h3>{say('hud.inspect.outpost')}</h3><p>{say(owner === -1 ? 'hud.inspect.outpostFree' : owner === hud.side ? (pays ? 'hud.inspect.outpostOurs' : 'hud.inspect.outpostGuard') : 'hud.inspect.outpostTheirs')}</p></div>
    </div>
  );
}
