import {
  createMatch, shopUnit, spawnUnit, step, TICK_RATE,
  type AgeId, type Controller, type MatchConfig, type PlayerCommand, type RaceId, type ShopRole, type SimEvent, type SimState,
} from '../../src/sim/index';
import type { Caption } from './captions';

/** Ce que la caméra montre : milieu de l'image en px-monde, et zoom du jeu. */
export interface View { x: number; zoom: number }
export interface Order { player: number; cmd: PlayerCommand }

/** Un plan de la bande-annonce. Tout s'y compte en secondes depuis sa première image. */
export interface Shot {
  id: string;
  seconds: number;
  match: Partial<Omit<MatchConfig, 'players'>> & { cast: Actor[] };
  /** Secondes jouées avant la première image. */
  before?: number;
  /** Mise en place, avant la toute première seconde jouée. */
  setup?: (s: SimState) => void;
  /** Indications données aux acteurs ; at < 0 = pendant les secondes jouées avant la première image. */
  cues?: { at: number; run: (s: SimState) => Order[] | void }[];
  /** Fabrique : la caméra peut garder une mémoire (inertie) le temps d'une prise. */
  camera: () => (t: number, s: SimState) => View;
  captions?: Caption[];
  /** Image pleine à la place de la scène : l'affiche du jeu et son logo. */
  poster?: { under?: string; note?: string };
  /** Garde toute la hauteur, place de l'interface comprise (le théâtre et son rideau). */
  whole?: boolean;
  /** Plan tourné dans la vraie application, interface comprise, avec ces gestes. Le joueur est le premier acteur. */
  play?: Step[];
  /** Portion de l'écran que montre un plan joué, au format 16/9 : coin haut gauche et largeur, sur 1920. */
  crop?: { x: number; y: number; w: number };
  bars?: 'always' | 'hurt' | 'never';
  /** Lever et tomber de rideau. */
  curtain?: { open?: number; close?: number };
  /** Volume des bruitages du plan, 1 par défaut. */
  loud?: number;
}

/** Geste du joueur : aller sur un élément de l'interface ou un point de l'image (1920 × 1080), y cliquer, presser une touche. */
export interface Step { at: number; to?: string | [number, number]; click?: boolean; key?: string }

export interface Actor { name: string; race: RaceId; color: number; age?: AgeId; ai?: Extract<Controller, { kind: 'ai' }> }

function configOf(shot: Shot): MatchConfig {
  const { cast, ...rest } = shot.match;
  const half = cast.length / 2;
  return {
    mode: 'skirmish', seed: 7, pace: 'normal', map: 'canyon', mutators: [], startAge: 0, maxAge: 5, missionId: null, ...rest,
    players: cast.map((a, i) => ({
      name: a.name, title: 'rookie', team: i < half ? 0 : 1, slot: i % half, race: a.race, color: a.color, controller: a.ai ?? { kind: 'human' },
      ...(a.age !== undefined ? { age: a.age } : {}),
    })),
  };
}

/** Une prise : la même partie, au bit près, que l'on filme ou que l'on enregistre son. */
export class Take {
  readonly state: SimState;
  private readonly cues: NonNullable<Shot['cues']>;
  /** Tick de la première image. */
  private readonly start: number;

  /** played : ordres notés pendant le tournage d'un plan joué, à redonner aux mêmes instants. */
  constructor(readonly shot: Shot, played: { tick: number; cmd: PlayerCommand }[] = []) {
    this.state = createMatch(configOf(shot));
    // La partie a commencé depuis une minute : son affiche d'ouverture est déjà passée.
    this.state.tick = 60 * TICK_RATE;
    this.start = this.state.tick + Math.round((shot.before ?? 0) * TICK_RATE);
    const again = played.map((o) => ({ at: o.tick / TICK_RATE, run: () => [{ player: 0, cmd: o.cmd }] }));
    this.cues = [...(shot.cues ?? []), ...again].sort((a, b) => a.at - b.at);
    shot.setup?.(this.state);
  }

  /** Ticks restants avant la première image. */
  get ahead(): number {
    return this.start - this.state.tick;
  }

  next(): SimEvent[] {
    const orders: Order[] = [];
    while (this.cues.length > 0 && Math.round(this.cues[0]!.at * TICK_RATE) + this.start <= this.state.tick) orders.push(...(this.cues.shift()!.run(this.state) ?? []));
    return step(this.state, orders);
  }
}

/* ── Indications courantes ── */

/** Place une troupe sur scène ; at = distance devant sa porte. */
export function enter(s: SimState, player: number, def: string, at: number, o: { y?: number; level?: number } = {}): void {
  const p = s.players[player]!;
  const dir = p.team === 0 ? 1 : -1;
  spawnUnit(s, p, def, { x: p.base.gate + dir * at, act: 'walk', ...o });
}

/** Place une troupe à un endroit précis du couloir. */
export function place(s: SimState, player: number, def: string, x: number, o: { y?: number; level?: number } = {}): void {
  spawnUnit(s, s.players[player]!, def, { x, act: 'walk', ...o });
}

/** Tout de suite, sans payer ni attendre : l'âge suivant arrive en `seconds`. */
export function evolve(s: SimState, player: number, seconds: number): void {
  const total = Math.round(seconds * TICK_RATE);
  s.players[player]!.evolving = { t: total, total };
}

/** Commandée et déjà payée : la troupe sort dès que la précédente est sortie. */
export function queue(s: SimState, player: number, role: ShopRole): void {
  const p = s.players[player]!;
  p.queue.push({ role, def: shopUnit(p, role).id, paid: 0, t: 14, total: 14 });
}
