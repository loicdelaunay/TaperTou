import type { ComponentChildren, JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import { PATIENCE_MS, hideTip, tipFor } from '../kit/index';
import {
  AGES, CRUMBLE_TIME, DAMAGE_TABLE, DIFFICULTIES, PERSONALITIES, POWERS, RACES, RALLY_AT, ROLE_LEVEL_BONUS, ROLE_LEVEL_MAX, SHOP_ROLES, TECH_BY_ID, TICK_RATE,
  TRAP_LEVELS, TURRETS, TURRET_SOCKETS_BY_AGE, WALL_LEVELS, WALL_TIME, check, computeStats, evolveInfo, foesAtWall, getUnit, incomePerSec, mineMax, popCap, popGain,
  popUsed, roleUpgradeCost, shopUnit, techCost, techTicks, trainTicks, turretUpgradeCost, unitFor, upcomingWave, wallHpAt,
  type AgeId, type ArmorType, type BaseRole, type DamageType, type PlayerCommand, type PlayerState, type ShopRole, type SkillSpec, type Unit, type UnitDef,
} from '../../sim/index';
import { learn } from './advice';
import { decayOf } from './decay';
import { isPortal, mixed, nameOf, underField } from './foes';
import { clock, countdown, dec, int, lasting, name, pct, priceOf, say, secs, whyNot } from './format';
import { HudContext, type HudModel, useHud, useLive } from './model';
import { Ico, Portrait } from './pictures';
import { ARMOR_ICON, ARMOR_NAME, DAMAGE_ICON, DAMAGE_NAME, ROLE_TEXT, describe, reachWord, shotsPerSecond, speedWord } from './skills';

/** Infobulles. Elles relisent l'état tant qu'elles sont affichées : le prix et la raison d'un refus restent justes. */

/** Une fiche vient de se fermer : la suivante s'ouvre tout de suite, pour comparer. */
const WARM_MS = 350;
let timer = 0;
let closedAt = -1e9;
let anchor: Element | null = null;
/** Fiche ouverte en laissant le doigt sur l'étiquette. */
let held = false;

type TipHandlers = ReturnType<typeof tipFor> & { onPointerDown: (e: PointerEvent) => void; onClickCapture: (e: MouseEvent) => void };

/** L'étiquette entre encore en scène : sa fiche attend qu'elle soit posée, sinon elle s'ouvrirait hors de l'écran. */
const sliding = (el: Element): boolean =>
  !!el.closest('.hud-play > *')?.getAnimations().some((a) => a instanceof CSSTransition && a.transitionProperty === 'transform');

/** L'infobulle est affichée à la racine de la page, hors de l'interface de bataille : on lui redonne son contexte. */
export function useTip(): (body: ComponentChildren) => TipHandlers {
  const hud = useHud();
  return (body) => {
    const t = tipFor(<HudContext.Provider value={hud}><div class="hud-tip">{body}</div></HudContext.Provider>);
    const open = (el: EventTarget | null): void => {
      if (!(el instanceof Element) || !el.isConnected) return;
      if (sliding(el)) {
        timer = window.setTimeout(() => open(el), 120);
        return;
      }
      anchor = el;
      t.onPointerEnter({ currentTarget: el } as unknown as Event);
    };
    const close = (): void => {
      clearTimeout(timer);
      if (anchor) closedAt = performance.now();
      anchor = null;
      t.onPointerLeave();
    };
    return {
      onPointerEnter: (e) => {
        const el = e.currentTarget;
        clearTimeout(timer);
        if ((e as PointerEvent).pointerType === 'touch') return;
        if (performance.now() - closedAt < WARM_MS) open(el);
        else timer = window.setTimeout(() => open(el), PATIENCE_MS);
      },
      onPointerLeave: close,
      onPointerDown: ({ pointerType, currentTarget }) => {
        close();
        held = false;
        if (pointerType !== 'touch') return;
        timer = window.setTimeout(() => {
          held = true;
          open(currentTarget);
        }, PATIENCE_MS);
      },
      // Le doigt se lève : on lisait, on n'achetait pas.
      onClickCapture: (e) => {
        if (held) e.stopPropagation();
        held = false;
      },
      onFocus: (e) => {
        if ((e.currentTarget as Element).matches(':focus-visible')) open(e.currentTarget);
      },
      onBlur: close,
    };
  };
}

/** Ferme la fiche d'un élément qui vient de disparaître (troupe sortie de la file, par exemple). */
export function sweepTip(): void {
  if (!anchor || anchor.isConnected) return;
  anchor = null;
  hideTip();
}

/* ───────────────────────── Morceaux ───────────────────────── */

/** Ligne rouge : pourquoi ce n'est pas possible maintenant. */
function Refusal({ cmd }: { cmd: PlayerCommand }): JSX.Element | null {
  const text = useLive((h) => {
    const no = check(h.state, h.player, cmd);
    return no ? whyNot(h.state, h.player, cmd, no) : '';
  }, JSON.stringify(cmd));
  return text ? <p class="tip-no"><Ico name="lock" size={20} />{text}</p> : null;
}

const Chip = ({ icon, children }: { icon: string; children: ComponentChildren }): JSX.Element => <span class="chip"><Ico name={icon} size={22} />{children}</span>;

function Cost({ cmd }: { cmd: PlayerCommand }): JSX.Element {
  const cost = useLive((h) => priceOf(h.player, cmd), JSON.stringify(cmd));
  return <Chip icon="gold"><b>{int(cost)}</b></Chip>;
}

const Stat = ({ icon, label, children }: { icon: string; label: string; children: ComponentChildren }): JSX.Element => (
  <span class="stat"><Ico name={icon} size={26} /><small>{label}</small><b>{children}</b></span>
);

const Skill = ({ k, cdMul, late = false }: { k: SkillSpec; cdMul: number; late?: boolean }): JSX.Element => {
  const d = describe(k, cdMul);
  return (
    <li class={late ? 'late' : ''}>
      <b>{name(d.title)}</b>
      {late && <i class="when">★★★</i>}
      {d.cd !== null && <i>{say('hud.tip.every', { t: secs(d.cd) })}</i>}
      <span>{name(d.text)}</span>
    </li>
  );
};

/* ───────────────────────── Troupes ───────────────────────── */

const STRONG = 1.12;
const WEAK = 0.76;
const ARMORS: readonly ArmorType[] = ['flesh', 'leather', 'mail', 'plate', 'shield', 'structure'];
const TYPES: readonly DamageType[] = ['slash', 'pierce', 'blunt', 'explosive', 'energy'];

/** Troupes que l'adversaire peut envoyer en ce moment, pour des comparaisons concrètes plutôt qu'un tableau. */
function rivals(h: HudModel): { defs: UnitDef[]; owner: number } {
  const wave = upcomingWave(h.state);
  const foes = h.state.players.filter((p) => p.team !== h.player.team && p.alive).sort((a, b) => a.slot - b.slot);
  const foe: PlayerState | undefined = foes[0];
  if (wave) return { defs: [...new Set(wave.units.map((u) => u.def))].map(getUnit), owner: foe?.id ?? 0 };
  if (!foe) return { defs: [], owner: 0 };
  return { defs: SHOP_ROLES.filter((r) => r !== 'champion').map((r) => unitFor(foe.race, foe.age, r)), owner: foe.id };
}

function Versus({ def }: { def: UnitDef }): JSX.Element {
  const hud = useHud();
  const { defs, owner } = rivals(hud);
  const type = def.weapon.type;
  const color = hud.color(owner);
  const strong = defs.filter((d) => DAMAGE_TABLE[type][d.armorType] >= STRONG);
  const weak = defs.filter((d) => DAMAGE_TABLE[type][d.armorType] <= WEAK);
  const armors = (list: ArmorType[]): string => list.map((a) => name(ARMOR_NAME[a])).join(', ');
  const good = armors(ARMORS.filter((a) => DAMAGE_TABLE[type][a] >= STRONG));
  const bad = armors(ARMORS.filter((a) => DAMAGE_TABLE[type][a] <= WEAK));
  const fears = TYPES.filter((t) => DAMAGE_TABLE[t][def.armorType] >= STRONG);
  return (
    <div class="versus">
      {good && (
        <p class="good"><Ico name="check" size={22} /><span>{say('hud.tip.strong', { list: good })}</span>
          <span class="heads">{strong.slice(0, 5).map((d) => <Portrait key={d.id} def={d.id} color={color} />)}</span>
        </p>
      )}
      {bad && (
        <p><Ico name="cross" size={22} /><span>{say('hud.tip.weak', { list: bad })}</span>
          <span class="heads">{weak.slice(0, 5).map((d) => <Portrait key={d.id} def={d.id} color={color} />)}</span>
        </p>
      )}
      {fears.length > 0 && <p><Ico name="skull" size={22} /><span>{say('hud.tip.fears', { list: fears.map((t) => name(DAMAGE_NAME[t])).join(', ') })}</span></p>}
    </div>
  );
}

export function UnitTip({ role }: { role: ShopRole }): JSX.Element {
  const hud = useHud();
  useEffect(() => learn('tips'), []);
  const v = useLive((h) => ({ def: shopUnit(h.player, role).id, level: role === 'champion' ? h.player.champion.level : 1, up: role in h.player.roleLevel ? h.player.roleLevel[role as BaseRole] : 0, techs: h.player.techs.length }), role);
  const p = hud.player;
  const def = getUnit(v.def);
  const { stats, maxHp } = computeStats(p, { def: def.id, level: v.level } as Unit, def);
  const w = def.weapon;
  const melee = w.kind === 'melee' || w.kind === 'cone';
  const rate = shotsPerSecond(w, stats.haste);
  return (
    <div class="tip-unit">
      <header>
        <span class="tip-face"><Portrait def={def.id} color={hud.color(p.id)} /></span>
        <div><h3>{name(def.name)}</h3><p class="joke">{name(def.flavor)}</p></div>
      </header>
      <div class="chips">
        <Chip icon={role}>{name(ROLE_TEXT[role].name)}</Chip>
        <Cost cmd={{ k: 'train', role }} />
        <Chip icon="pop">{def.pop}</Chip>
        <Chip icon="clock">{secs(trainTicks(p, role) / TICK_RATE)}</Chip>
        {role === 'champion' && v.level > 1 && <Chip icon="star">{v.level}</Chip>}
      </div>
      <div class="stats">
        <Stat icon="heart" label={say('hud.stat.hp')}>{int(maxHp)}</Stat>
        <Stat icon={DAMAGE_ICON[w.type]} label={say('hud.stat.damage')}>{int(w.dmg * stats.dmg)}<small>{name(DAMAGE_NAME[w.type])}</small></Stat>
        <Stat icon={ARMOR_ICON[def.armorType]} label={say('hud.stat.armor')}>{int(stats.armor)}<small>{name(ARMOR_NAME[def.armorType])}</small></Stat>
        <Stat icon="bolt" label={say('hud.stat.rate')}>{say('hud.stat.perSec', { n: dec(rate) })}</Stat>
        <Stat icon="scope" label={say('hud.stat.range')}>{name(reachWord(w.range * (melee ? 1 : stats.range), melee))}</Stat>
        <Stat icon="fast" label={say('hud.stat.speed')}>{name(speedWord(stats.speed))}</Stat>
      </div>
      <Versus def={def} />
      <p class="role-line">{name(ROLE_TEXT[role].good)} {name(ROLE_TEXT[role].bad)}</p>
      <ul class="skills">
        {def.skills.map((k) => <Skill key={k.id} k={k} cdMul={stats.skillCd} />)}
        {def.technique && <Skill k={def.technique} cdMul={stats.skillCd} late />}
        {RACES[def.race].traits.map((k) => <Skill key={`trait${k.id}`} k={k} cdMul={1} />)}
      </ul>
      <Refusal cmd={{ k: 'train', role }} />
      <p class="tip-how">{say('hud.tip.shopHow')}</p>
    </div>
  );
}

export function UpgradeTip({ role }: { role: BaseRole }): JSX.Element {
  const level = useLive((h) => h.player.roleLevel[role], role);
  return (
    <div>
      <h3>{say('hud.shop.upgrade', { role: say(`hud.role.${role}`) })}</h3>
      <p>{say('hud.tip.upgradeText', { n: pct(ROLE_LEVEL_BONUS), half: pct(ROLE_LEVEL_BONUS / 2) })}</p>
      <div class="chips"><Chip icon="star">{level} / {ROLE_LEVEL_MAX}</Chip>{level < ROLE_LEVEL_MAX && <CostOf read={(h) => roleUpgradeCost(h.player, role)} />}</div>
      <Refusal cmd={{ k: 'upgradeRole', role }} />
      <p class="tip-how">{say('hud.tip.upgradeHow', { n: SHOP_ROLES.indexOf(role) + 1 })}</p>
    </div>
  );
}
const CostOf = ({ read }: { read: (h: HudModel) => number }): JSX.Element => <Chip icon="gold"><b>{int(useLive(read))}</b></Chip>;

export function QueueTip({ index }: { index: number }): JSX.Element | null {
  const v = useLive((h) => {
    const q = h.player.queue[index];
    if (!q) return null;
    const full = popUsed(h.state, h.player) + getUnit(q.def).pop > popCap(h.state, h.player);
    return { def: q.def, left: index === 0 ? countdown(q.t) : '', full: index === 0 && q.t <= 0 && full, paid: q.paid };
  }, index);
  if (!v) return null;
  return (
    <div>
      <h3>{name(getUnit(v.def).name)}</h3>
      <p>{v.full ? say('hud.queue.full') : v.left ? say('hud.queue.left', { t: v.left }) : say('hud.queue.waiting')}</p>
      <p class="tip-how">{say('hud.queue.cancelHow', { n: int(v.paid) })}</p>
    </div>
  );
}

/* ───────────────────────── Défenses ───────────────────────── */

export function SocketTip({ index }: { index: number }): JSX.Element {
  const v = useLive((h) => {
    const p = h.player;
    const t = p.base.sockets[index];
    const wait = Object.entries(TURRET_SOCKETS_BY_AGE).find(([, n]) => n + p.mods.sockets > index)?.[0];
    return { open: index < p.base.sockets.length, type: t?.type ?? null, age: t?.age ?? 0, from: wait === undefined ? -1 : Number(wait), up: t && t.age < p.age ? turretUpgradeCost(p, index) : 0 };
  }, index);
  if (!v.open) return <div><h3>{say('hud.def.locked')}</h3><p>{v.from >= 0 ? say('hud.def.lockedText', { age: say(`hud.age.at.${v.from as AgeId}`) }) : say('hud.def.lockedTech')}</p></div>;
  if (!v.type) return <div><h3>{say('hud.def.free')}</h3><p>{say('hud.def.freeText')}</p></div>;
  const d = TURRETS[v.type][v.age as AgeId]!;
  return (
    <div>
      <h3>{name(d.name)}</h3>
      <p>{name(d.desc)}</p>
      <div class="stats">
        <Stat icon={DAMAGE_ICON[d.weapon.type]} label={say('hud.stat.damage')}>{int(d.weapon.dmg)}<small>{name(DAMAGE_NAME[d.weapon.type])}</small></Stat>
        <Stat icon="scope" label={say('hud.stat.range')}>{name(reachWord(d.weapon.range, false))}</Stat>
        <Stat icon="bolt" label={say('hud.stat.rate')}>{say('hud.stat.perSec', { n: dec(shotsPerSecond(d.weapon, 1)) })}</Stat>
      </div>
      <p class="tip-how">{say(v.up ? 'hud.def.socketUp' : 'hud.def.socketFine', { n: int(v.up) })}</p>
    </div>
  );
}

export function WallTip(): JSX.Element {
  const v = useLive((h) => {
    const { wall } = h.player.base;
    return {
      level: wall.level, hp: Math.round(wall.hp), max: wall.maxHp, next: wallHpAt(h.player, Math.min(WALL_LEVELS, wall.level + 1)),
      work: wall.work ? countdown(wall.work) : '', halted: !!wall.work && foesAtWall(h.state, h.player),
    };
  });
  return (
    <div>
      <h3>{say('hud.def.wall')}</h3>
      <p>{say('hud.def.wallText')}</p>
      <p class="tip-how">{say('hud.def.wallHow', { t: lasting(WALL_TIME) })}</p>
      <div class="stats">
        {v.level > 0 && <Stat icon="wall" label={say('hud.def.level', { n: v.level })}>{int(v.hp)} / {int(v.max)}</Stat>}
        <Stat icon="xp" label={v.level >= WALL_LEVELS ? say('hud.def.rebuilt') : say('hud.def.level', { n: v.level + 1 })}>{say('hud.stat.hpN', { n: int(v.next) })}</Stat>
      </div>
      <div class="chips"><Cost cmd={{ k: 'upgradeWall' }} /></div>
      {v.work && <p class={v.halted ? 'tip-no' : 'plus'}><Ico name="hammer" size={22} />{say(v.halted ? 'hud.def.wallHalted' : 'hud.def.wallWork', { t: v.work })}</p>}
      {!v.work && <Refusal cmd={{ k: 'upgradeWall' }} />}
    </div>
  );
}

export function TrapTip(): JSX.Element {
  const v = useLive((h) => ({ level: h.player.base.trap.level, cd: h.player.base.trap.level > 0 && h.player.base.trap.cd > 0 ? countdown(h.player.base.trap.cd) : '' }));
  return (
    <div>
      <h3>{say('hud.def.trap')}</h3>
      <p>{say('hud.def.trapText')}</p>
      <div class="chips"><Chip icon="trap">{v.level} / {TRAP_LEVELS}</Chip>{v.level < TRAP_LEVELS && <Cost cmd={{ k: 'upgradeTrap' }} />}{v.cd && <Chip icon="hourglass">{v.cd}</Chip>}</div>
      <Refusal cmd={{ k: 'upgradeTrap' }} />
    </div>
  );
}

export function MineTip(): JSX.Element {
  const v = useLive((h) => {
    const p = h.player;
    const now = incomePerSec(p);
    return { level: p.mine, max: mineMax(p), now: dec(now), next: dec(incomePerSec({ ...p, mine: p.mine + 1 })), banned: p.mods.goldMine <= 0 };
  });
  if (v.banned) return <div><h3>{say('hud.def.mine')}</h3><Refusal cmd={{ k: 'upgradeMine' }} /></div>;
  return (
    <div>
      <h3>{say('hud.def.mine')}</h3>
      <p>{say('hud.def.mineText')}</p>
      <div class="stats">
        <Stat icon="mine" label={say('hud.def.mineLevel')}>{v.level} / {v.max}</Stat>
        <Stat icon="coins" label={say('hud.def.mineIncome')}>{v.now} → {v.next}</Stat>
      </div>
      <div class="chips"><Cost cmd={{ k: 'upgradeMine' }} /></div>
      <Refusal cmd={{ k: 'upgradeMine' }} />
    </div>
  );
}

/* ───────────────────────── Progression ───────────────────────── */

export function EvolveTip(): JSX.Element {
  const v = useLive((h) => {
    const e = evolveInfo(h.player);
    return e && e.next <= h.state.config.maxAge ? { next: e.next, xp: Math.floor(h.player.xp), need: e.xp, gold: e.gold, time: e.ticks / TICK_RATE, sockets: TURRET_SOCKETS_BY_AGE[e.next] - TURRET_SOCKETS_BY_AGE[h.player.age], pop: popGain(h.state, h.player) ?? 0 } : null;
  });
  if (!v) return <div><h3>{say('hud.no.lastAge')}</h3><p>{say('hud.evo.lastText')}</p></div>;
  return (
    <div>
      <h3>{say('hud.evo.to', { age: say(`hud.age.to.${v.next}`) })}</h3>
      <p>{say('hud.evo.text')}</p>
      <div class="chips">
        <Chip icon="xp">{int(Math.min(v.xp, v.need))} / {int(v.need)} XP</Chip>
        <Chip icon="gold"><b>{int(v.gold)}</b></Chip>
        <Chip icon="clock">{secs(v.time)}</Chip>
      </div>
      {v.pop > 0 && <p class="plus"><Ico name="pop" size={22} />{say('hud.evo.pop', { n: v.pop })}</p>}
      {v.sockets > 0 && <p class="plus"><Ico name="socket" size={22} />{say('hud.evo.socket')}</p>}
      <Refusal cmd={{ k: 'evolve' }} />
      <p class="tip-how">{say('hud.evo.how')}</p>
    </div>
  );
}

export function TechButtonTip(): JSX.Element {
  const id = useLive((h) => h.player.research?.tech ?? '');
  const t = id ? TECH_BY_ID[id] : null;
  return (
    <div>
      <h3>{t ? name(t.name) : say('hud.tech.title')}</h3>
      <p>{t ? name(t.desc) : say('hud.tech.text')}</p>
      <p class="tip-how">{say('hud.tech.openHow')}</p>
    </div>
  );
}

export function TechTip({ id }: { id: string }): JSX.Element {
  const hud = useHud();
  const t = TECH_BY_ID[id]!;
  return (
    <div>
      <h3>{name(t.name)}</h3>
      <p>{name(t.desc)}</p>
      <div class="chips">
        <Chip icon="gold"><b>{int(techCost(hud.player, t))}</b></Chip>
        <Chip icon="clock">{secs(Math.round(techTicks(hud.player, t) / TICK_RATE))}</Chip>
      </div>
      {!hud.player.techs.includes(id) && hud.player.research?.tech !== id && <Refusal cmd={{ k: 'research', tech: id }} />}
    </div>
  );
}

export function PowerTip({ slot }: { slot: 0 | 1 | 2 }): JSX.Element {
  const hud = useHud();
  const v = useLive((h) => ({ race: h.player.race, age: h.player.age, cd: h.player.mods.powerCd }));
  const d = POWERS[v.race][slot];
  return (
    <div>
      <h3>{name(d.names[slot === 0 ? v.age : 0] ?? d.names[0]!)}</h3>
      <p>{name(d.desc)}</p>
      <div class="chips"><Chip icon="hourglass">{say('hud.tip.every', { t: secs(Math.round(d.cd * v.cd)) })}</Chip></div>
      <Refusal cmd={{ k: 'power', slot, x: hud.view.camera.x }} />
      <p class="tip-how">{say('hud.power.how')}</p>
    </div>
  );
}

/* ───────────────────────── Haut de l'écran ───────────────────────── */

/** Ce que cette base a encore dans le ventre : ses sursauts passés et à venir. */
export function RallyLine({ id }: { id: number }): JSX.Element | null {
  const used = useLive((h) => {
    const p = h.state.players[id]!;
    return !p.alive || p.base.portal ? -1 : p.base.rallies ?? 0;
  }, id);
  if (used < 0) return null;
  const [a, b] = [pct(RALLY_AT[0]!), pct(RALLY_AT[1]!)];
  return <p class="plus"><Ico name="fist" size={22} />{say(used === 0 ? 'hud.top.rally0' : used === 1 ? 'hud.top.rally1' : 'hud.top.rally2', { a, b })}</p>;
}

export function FighterTip({ id }: { id: number }): JSX.Element {
  const v = useLive((h) => {
    const p = h.state.players[id]!;
    return { hp: Math.ceil(p.base.hp), max: p.base.maxHp, wall: Math.ceil(p.base.wall.hp), wallMax: p.base.wall.maxHp, shield: Math.ceil(p.base.shield), age: p.age, portal: isPortal(p), field: underField(p) };
  }, id);
  const hud = useHud();
  const p = hud.state.players[id]!;
  const c = p.controller;
  return (
    <div>
      <h3>{nameOf(p)}</h3>
      <p class="joke">{!mixed(p, hud.state) && `${name(RACES[p.race].people)} · `}{name(AGES[v.age]!.name)}</p>
      {!v.portal && (
        <div class="stats">
          <Stat icon="home" label={say('hud.top.base')}>{int(v.hp)} / {int(v.max)}</Stat>
          {v.wall > 0 && <Stat icon="wall" label={say('hud.def.wall')}>{int(v.wall)} / {int(v.wallMax)}</Stat>}
          {v.shield > 0 && <Stat icon="shield" label={say('hud.stat.shield')}>{int(v.shield)}</Stat>}
        </div>
      )}
      <p>{c.kind === 'ai' ? say('hud.top.ai', { level: name(DIFFICULTIES[c.difficulty].name), temper: name(PERSONALITIES[c.personality].name) }) : c.kind === 'horde' ? say(v.portal ? 'hud.top.horde' : 'hud.top.script') : say('hud.top.human')}</p>
      {v.field && <p>{say('hud.top.fieldText')}</p>}
      <RallyLine id={id} />
      {(hud.acting || !v.portal) && <p class="tip-how">{say(!hud.acting ? 'hud.top.follow' : v.portal ? 'hud.top.clickPortal' : 'hud.top.click')}</p>}
    </div>
  );
}

/** En dessous, le coup de pouce ne vaut pas la peine d'être dit : les deux camps vont aussi mal l'un que l'autre. */
export const AID_SHOWN = 0.01;

export function GoldTip(): JSX.Element {
  const v = useLive((h) => {
    const p = h.player;
    const alone = { ...p, aid: 0 };
    const base = incomePerSec({ ...alone, mine: 0 });
    const own = incomePerSec(alone);
    const aid = p.aid ?? 0;
    return {
      base: dec(base), mine: dec(own - base), aid: aid >= AID_SHOWN ? pct(Math.round(aid * 100) / 100) : '', more: dec(incomePerSec(p) - own), none: own <= 0,
      own: h.acting && !h.state.players.some((q) => q.team === p.team && q.id !== p.id),
    };
  });
  if (v.none) return <div><h3>{say('common.gold')}</h3><p>{say('hud.top.goldNone')}</p></div>;
  return (
    <div>
      <h3>{say('common.gold')}</h3>
      <p>{say('hud.top.goldText')}</p>
      <div class="stats">
        <Stat icon="coins" label={say('hud.top.steady')}>+{v.base}/s</Stat>
        <Stat icon="mine" label={say('hud.def.mine')}>+{v.mine}/s</Stat>
        {v.aid && <Stat icon="heart" label={say('hud.top.aid')}>+{v.more}/s</Stat>}
      </div>
      {v.aid && <p>{say(v.own ? 'hud.top.aidText' : 'hud.top.aidTeam', { n: v.aid })}</p>}
    </div>
  );
}

/** Ce que le temps qui passe fait aux bases, et quand il décidera tout seul. */
export function ClockTip(): JSX.Element {
  useEffect(() => learn('wear'), []);
  const v = useLive((h) => {
    const d = decayOf(h.state);
    return { mode: h.state.config.mode, wear: d ? dec(d.wear) : '', at: d ? clock(d.at) : '', on: h.state.suddenDeath >= 0 };
  });
  if (v.mode !== 'skirmish') return <TextTip title={say('hud.clock.title')} text={say(v.mode === 'survival' ? 'hud.clock.waves' : 'hud.clock.mission')} />;
  return (
    <div>
      <h3>{say('hud.clock.title')}</h3>
      <p>{say(v.on ? 'hud.clock.now' : 'hud.clock.text')}</p>
      <div class="stats">
        <Stat icon="crit" label={say('hud.clock.wear')}>×{v.wear}</Stat>
        {!v.on && <Stat icon="hourglass" label={say('hud.sudden.soon')}>{v.at}</Stat>}
      </div>
      {!v.on && <p>{say('hud.clock.then', { t: lasting(CRUMBLE_TIME) })}</p>}
    </div>
  );
}

export function PopTip(): JSX.Element {
  const more = useLive((h) => popGain(h.state, h.player));
  return (
    <div>
      <h3>{say('hud.top.pop')}</h3><p>{say('hud.top.popText')}</p>
      {more !== null && <p>{more > 0 ? say('hud.top.popMore', { n: `+${more}` }) : say('hud.top.popLast')}</p>}
    </div>
  );
}

/** Phrase simple, pour les boutons sans mystère. */
export const TextTip = ({ title, text }: { title: string; text?: string }): JSX.Element => <div><h3>{title}</h3>{text && <p>{text}</p>}</div>;

