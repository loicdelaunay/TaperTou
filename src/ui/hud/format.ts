import { settings } from '../../app/store';
import { type Key, L, t, typeset } from '../../i18n/index';
import {
  AGES, POWERS, QUEUE_MAX, TECH_BY_ID, TICK_RATE, evolveInfo, foesAtWall, incomePerSec, mineCost, roleUpgradeCost, techCost, techStatus, trapCost,
  turretCost, turretUpgradeCost, unitCost, wallCost,
  type DenyReason, type LText, type PlayerCommand, type PlayerState, type SimState,
} from '../../sim/index';

/** Nombres, durées et raisons de refus, écrits comme on les écrit dans la langue choisie. */

export type Lang = 'fr' | 'en';
export const lang = (): Lang => settings.value.lang;

const cache = new Map<string, Intl.NumberFormat>();
function format(l: Lang, digits: number): Intl.NumberFormat {
  const key = l + digits;
  let f = cache.get(key);
  if (!f) cache.set(key, (f = new Intl.NumberFormat(l === 'fr' ? 'fr-FR' : 'en-US', { maximumFractionDigits: digits })));
  return f;
}

/** 12 345 : jamais arrondi vers le haut, sinon l'or affiché dépasserait l'or disponible. */
export const int = (n: number, l: Lang = lang()): string => format(l, 0).format(Math.floor(n + 1e-6));
export const dec = (n: number, l: Lang = lang(), digits = 1): string => format(l, digits).format(n);
/** 0.15 -> « 15 % ». Une décimale seulement quand elle compte (0,5 %). */
export const pct = (x: number, l: Lang = lang()): string => `${format(l, Math.abs(x) < 0.1 ? 1 : 0).format(x * 100)}${l === 'fr' ? '\u00a0%' : '%'}`;
export const times = (x: number, l: Lang = lang()): string => `×${format(l, 2).format(x)}`;
export const secs = (s: number, l: Lang = lang()): string => `${format(l, 1).format(s)}\u00a0s`;
/** Compte à rebours en secondes entières : « 1 s » reste affiché jusqu'au bout. */
export const countdown = (ticks: number): string => `${Math.max(0, Math.ceil(ticks / TICK_RATE))}\u00a0s`;
export function clock(ticks: number): string {
  const s = Math.max(0, Math.floor(ticks / TICK_RATE));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** Durée d'une règle : « 6 s », « 3 min 30 s ». */
export const lasting = (s: number): string => (s < 60 ? `${s}\u00a0s` : `${Math.floor(s / 60)}\u00a0min${s % 60 ? `\u00a0${s % 60}\u00a0s` : ''}`);

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

export const say = (key: Key, params?: Record<string, string | number>): string => typeset(t(key, params));
export const name = (text: LText): string => typeset(L(text));

/* ───────────────────────── Prix et refus ───────────────────────── */

/** Prix d'une commande, tel que la simulation le fera payer. 0 si elle est gratuite. */
export function priceOf(p: PlayerState, cmd: PlayerCommand): number {
  switch (cmd.k) {
    case 'train': return unitCost(p, cmd.role);
    case 'evolve': return evolveInfo(p)?.gold ?? 0;
    case 'research': return techCost(p, TECH_BY_ID[cmd.tech]!);
    case 'upgradeRole': return roleUpgradeCost(p, cmd.role);
    case 'buildTurret': return turretCost(p, cmd.turret);
    case 'upgradeTurret': return turretUpgradeCost(p, cmd.socket);
    case 'upgradeWall': return wallCost(p);
    case 'upgradeTrap': return trapCost(p);
    case 'upgradeMine': return mineCost(p);
    default: return 0;
  }
}

/** Une recherche en cours cache les autres raisons. Or une pièce fermée le sera encore quand elle finira : autant le dire tout de suite. */
function closed(p: PlayerState, tech: string): DenyReason | null {
  const st = techStatus(p, TECH_BY_ID[tech]!);
  return st === 'needAge' ? 'age' : st === 'available' || st === 'researching' ? null : 'locked';
}

/** Phrase claire qui dit pourquoi c'est impossible maintenant, et quand ce le sera si on peut le savoir. */
export function whyNot(s: SimState, p: PlayerState, cmd: PlayerCommand, why: DenyReason): string {
  switch ((why === 'busy' && cmd.k === 'research' && closed(p, cmd.tech)) || why) {
    case 'gold': {
      const n = Math.max(1, Math.ceil(priceOf(p, cmd) - p.gold));
      const wait = Math.ceil(n / Math.max(0.1, incomePerSec(p)));
      return say(wait <= 90 ? 'hud.no.goldSoon' : 'hud.no.gold', { n: int(n), s: wait });
    }
    case 'xp': return say('hud.no.xp', { n: int(Math.max(1, Math.ceil((evolveInfo(p)?.xp ?? 0) - p.xp))) });
    case 'pop': return say('hud.no.pop');
    case 'queue': return say('hud.no.queue', { n: QUEUE_MAX });
    case 'mutator': return say(cmd.k === 'upgradeMine' ? 'hud.no.mineBanned' : 'hud.no.mutator');
    case 'dead': return say('hud.no.dead');
    case 'cooldown':
      if (cmd.k === 'train') return say('hud.no.championBack', { t: countdown(p.champion.t) });
      return say('hud.no.cooldown', { t: countdown(cmd.k === 'power' ? p.powers[cmd.slot] : 0) });
    case 'age':
      if (cmd.k === 'power') return say('hud.no.fromAge', { age: say(`hud.age.at.${POWERS[p.race][cmd.slot].minAge}`) });
      if (cmd.k === 'research') return say('hud.no.fromAge', { age: say(`hud.age.at.${AGES[TECH_BY_ID[cmd.tech]!.tier - 1]!.id}`) });
      return say('hud.no.nextAge');
    case 'busy':
      if (cmd.k === 'train') return say(p.champion.status === 'queued' ? 'hud.no.championQueued' : 'hud.no.championOut');
      if (cmd.k === 'research') return say('hud.no.researching');
      if (cmd.k === 'evolve') return say('hud.no.evolving');
      if (cmd.k === 'upgradeWall') {
        const { work } = p.base.wall;
        // Chantier arrêté par l'ennemi : annoncer des secondes qui ne passent pas serait mentir.
        if (foesAtWall(s, p)) return say(work ? 'hud.def.wallHalted' : 'hud.no.wallFoes');
        return say('hud.no.wallWork', { t: countdown(work ?? 0) });
      }
      return say('hud.no.socketTaken');
    case 'max':
      if (cmd.k === 'evolve') return say('hud.no.lastAge');
      if (cmd.k === 'upgradeWall') return say('hud.no.wallFine');
      if (cmd.k === 'upgradeTurret') return say('hud.no.turretFine');
      return say('hud.no.max');
    case 'locked': {
      const st = cmd.k === 'research' ? techStatus(p, TECH_BY_ID[cmd.tech]!) : 'needPrev';
      return say(st === 'done' ? 'hud.no.techDone' : st === 'excluded' ? 'hud.no.techExcluded' : 'hud.no.techPrev');
    }
    case 'invalid': return say('hud.no.invalid');
  }
}
