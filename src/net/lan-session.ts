/**
 * Partie en réseau local, vue du jeu. La simulation tourne ici, au rythme des ticks fermés par le relais.
 *
 * Les ticks arrivent toutes les 50 ms, mais jamais régulièrement. On les joue donc avec environ deux ticks de
 * retard, et la vitesse de lecture varie de quelques pour cent pour garder ce tampon petit sans le vider.
 */
import {
  createMatch, hashState, step, TICK_RATE, type CommandEnvelope, type MatchConfig, type PlayerCommand, type SimEvent,
  type SimState,
} from '../sim/index';
import type { GameSession, SessionNotice } from '../app/contracts';
import { LocalSession } from '../app/local-session';
import { HASH_EVERY, type ClientMessage } from './protocol';

const TICK_MS = 1000 / TICK_RATE;
/** Retard visé, en ticks. Il s'allonge un peu à chaque trou du réseau, puis revient lentement à la normale. */
const DELAY = 2;
const MAX_DELAY = 6;
const DELAY_STEP = 0.5;
const DELAY_DECAY = 1 / 30_000;
/** Vitesse de lecture ajoutée par tick de retard en trop, et ses limites. */
const GAIN = 0.1;
const MIN_RATE = 0.9;
const MAX_RATE = 3;
/** Lissage du retard mesuré : il saute d'un tick à chaque arrivée. */
const SMOOTHING_MS = 200;
/** Au-delà de ce retard, on rattrape au plus vite, par tranches assez courtes pour que l'image reste fluide. */
const RUSH = 40;
const RUSH_BUDGET_MS = 10;
/** Quand l'image rame, ces dix millisecondes ne suffiraient pas : une machine lente prendrait du retard sans fin. */
const RUSH_SHARE = 1 / 3;
const RUSH_MAX_MS = 300;
/** Sans appel à update() pendant ce temps, la session avance seule. */
const IDLE_MS = 250;

/** Événements gardés pendant un rattrapage : ceux qui changent durablement la partie. Le reste n'est que bruit et fumée. */
const LASTING: ReadonlySet<SimEvent['k']> = new Set<SimEvent['k']>([
  'evolveStart', 'evolve', 'research', 'build', 'wallDown', 'rally', 'baseDown', 'outpost', 'wave', 'waveClear', 'objective', 'dialog', 'controller',
  'suddenDeath', 'end',
]);

export interface Frame {
  tick: number;
  cmds: CommandEnvelope[];
}

/** Ce que la session attend de sa connexion (voir client.ts). */
export interface SessionLink {
  readonly isHost: boolean;
  /** Code de la partie en ligne, null en réseau local. */
  readonly code: string | null;
  /** Faux pendant une coupure. */
  readonly online: boolean;
  send(m: ClientMessage): void;
  /** Renonce à rétablir la liaison. */
  giveUp(): void;
  leave(): void;
}

/** Tous les ticks de `from` exclu à `upTo` compris, à partir de ceux où il s'est passé quelque chose. */
export function fill(from: number, upTo: number, busy: readonly Frame[]): Frame[] {
  const cmds = new Map(busy.map((f) => [f.tick, f.cmds]));
  return Array.from({ length: Math.max(0, upTo - from) }, (_, i) => ({ tick: from + 1 + i, cmds: cmds.get(from + 1 + i) ?? [] }));
}

type TickListener = (state: SimState, events: readonly SimEvent[]) => void;

export class LanSession implements GameSession {
  readonly kind = 'lan' as const;
  readonly speed = 1;
  readonly state: SimState;
  alpha = 0;
  paused = false;

  private queue: Frame[] = [];
  /** Avancement vers le prochain tick, 0..1. */
  private acc = 0;
  private delay = DELAY;
  /** Retard mesuré, lissé. */
  private level = DELAY;
  /** Faux tant que le tampon n'est pas rempli : au départ et après une pause. */
  private primed = false;
  private starving = false;
  private loaded = false;
  private stopped = false;
  /** Le salon a rouvert : plus rien n'arrivera, il reste à jouer les ticks déjà reçus. */
  private closing = false;
  private last = -1;
  private calledAt = -1;
  /** Dernier avis encore valable, répété à qui s'abonne en retard. */
  private standing: SessionNotice | null = null;
  private readonly ticks = new Set<TickListener>();
  private readonly notices = new Set<(n: SessionNotice) => void>();

  constructor(config: MatchConfig, readonly me: number, private readonly link: SessionLink, state?: SimState) {
    this.state = state ?? createMatch(config);
  }

  /** Celle de l'état : en survie et en campagne, la simulation complète la configuration du salon. */
  get config(): MatchConfig {
    return this.state.config;
  }

  get over(): boolean {
    return this.state.winner !== null;
  }

  /** Notre départ arrêterait la partie. En ligne, jamais : un autre joueur prend la suite. */
  get host(): boolean {
    return this.link.isHost && this.link.code === null;
  }

  get active(): boolean {
    return !this.stopped;
  }

  /* ── Boucle ── */

  update(nowMs: number): void {
    const dt = this.last < 0 ? 0 : Math.max(0, nowMs - this.last);
    this.last = Math.max(this.last, nowMs);
    this.calledAt = performance.now();
    if (this.stopped) return;
    try {
      if (this.queue.length > RUSH) this.rush(dt);
      else this.play(dt);
    } catch (e) {
      // Un état reçu d'un autre joueur s'est révélé abîmé : mieux vaut le dire que planter à chaque image.
      console.error(e);
      this.notify({ k: 'hostLost', broken: true });
      this.stop();
      return this.link.leave();
    }
    if (this.closing) return this.conclude();
    if (!this.loaded && this.queue.length <= RUSH) {
      this.loaded = true;
      this.link.send({ t: 'loaded' });
    }
  }

  /** Fenêtre réduite ou masquée : le navigateur peut cesser d'appeler update(), pas la partie. */
  keepAlive(): void {
    if (this.calledAt < 0) return;
    const elapsed = performance.now() - this.calledAt;
    if (elapsed > IDLE_MS) this.update(this.last + elapsed);
  }

  private play(dt: number): void {
    if (!this.primed) {
      if (this.queue.length < DELAY && !this.closing) return;
      this.primed = true;
      this.level = this.queue.length - this.acc;
    }
    this.level += (this.queue.length - this.acc - this.level) * Math.min(1, dt / SMOOTHING_MS);
    this.delay = Math.max(DELAY, this.delay - dt * DELAY_DECAY);
    const rate = Math.min(MAX_RATE, Math.max(MIN_RATE, 1 + (this.level - this.delay) * GAIN));
    this.acc += (dt / TICK_MS) * rate;
    while (this.acc >= 1 && this.queue.length > 0 && !this.stopped) {
      this.acc--;
      this.emit(this.run(this.queue.shift()!));
    }
    // Tampon vide : l'image attend sur la dernière position connue.
    const starving = this.acc >= 1;
    if (starving && !this.starving && !this.paused) this.delay = Math.min(MAX_DELAY, this.delay + DELAY_STEP);
    this.starving = starving;
    this.acc = Math.min(1, this.acc);
    this.alpha = this.acc;
  }

  /** Gros retard : autant de ticks que possible dans le temps accordé, annoncés en une fois. */
  private rush(dt: number): void {
    const until = performance.now() + Math.min(RUSH_MAX_MS, Math.max(RUSH_BUDGET_MS, dt * RUSH_SHARE));
    const lasting: SimEvent[] = [];
    let n = 0;
    do {
      for (const e of this.run(this.queue[n++]!)) if (LASTING.has(e.k)) lasting.push(e);
    } while (this.queue.length - n > DELAY && performance.now() < until);
    this.queue.splice(0, n);
    this.acc = 0;
    this.alpha = 0;
    this.primed = true;
    this.level = this.queue.length;
    this.emit(lasting);
  }

  private run(f: Frame): SimEvent[] {
    const events = step(this.state, f.cmds);
    const { tick } = this.state;
    if (tick % HASH_EVERY === 0 && !this.closing) {
      const hash = hashState(this.state);
      this.link.send(this.link.isHost ? { t: 'hash', tick, hash, out: this.idle() } : { t: 'hash', tick, hash });
    }
    return events;
  }

  /** Joueurs dont le relais n'a plus à attendre le retour : il ne simule rien, il ne peut pas le savoir. */
  private idle(): number[] {
    return this.state.players.filter((p) => this.over || !p.alive).map((p) => p.id);
  }

  private emit(events: readonly SimEvent[]): void {
    for (const cb of this.ticks) cb(this.state, events);
  }

  /* ── Messages transmis par la connexion ── */

  /** Dernier tick reçu, joué ou non. */
  get received(): number {
    return this.queue.at(-1)?.tick ?? this.state.tick;
  }

  /** Un tick fermé par le relais. Faux s'il en manque un : l'état ne serait plus celui des autres. */
  frame(f: Frame): boolean {
    if (this.stopped) return true;
    const expected = this.received + 1;
    if (f.tick === expected) this.queue.push(f);
    return f.tick <= expected;
  }

  /** Remplace l'état fautif ou périmé par celui de l'hôte ; les ticks suivants seront rattrapés par update(). */
  resync(fresh: SimState, frames: Frame[]): void {
    const mine = this.state as unknown as Record<string, unknown>;
    // Le même objet racine est conservé : le rendu ou l'interface peuvent en garder la référence.
    for (const key of Object.keys(mine)) if (!(key in fresh)) delete mine[key];
    Object.assign(mine, fresh);
    this.queue = frames;
    this.acc = 0;
    this.alpha = 0;
    this.primed = false;
    this.loaded = false;
    this.emit([]);
    this.notify({ k: 'resync' });
    this.notify({ k: 'resume' });
  }

  /** Retour après une coupure, la partie encore en mémoire : il ne manquait que ces ticks. */
  resume(frames: Frame[]): void {
    this.queue.push(...frames);
    this.primed = false;
    this.loaded = false;
    this.notify({ k: 'resume' });
  }

  /** Premier état d'un joueur qui rejoint une partie déjà commencée. */
  preload(frames: Frame[]): void {
    this.queue = frames;
  }

  notify(n: SessionNotice): void {
    if (n.k === 'pause' || n.k === 'hostLost') this.paused = true;
    if (n.k === 'resume' || n.k === 'go') {
      this.paused = false;
      this.primed = false;
    }
    if (n.k !== 'chat' && n.k !== 'latency' && n.k !== 'resync') this.standing = n.k === 'go' || n.k === 'resume' ? null : n;
    for (const cb of [...this.notices]) cb(n);
  }

  /**
   * Le salon a rouvert : la partie est finie. Un joueur en retard (réseau qui tousse, PC figé) n'en a pas encore vu la fin,
   * mais elle est dans les ticks déjà reçus : il les joue d'abord, sinon il resterait devant une scène immobile.
   */
  conclude(): void {
    this.closing = true;
    if (!this.over && this.queue.length > 0) return;
    this.notify({ k: 'backToLobby' });
    this.stop();
  }

  /** Arrête de simuler, sans toucher à la connexion. L'état reste lisible, pour un instantané par exemple. */
  stop(): void {
    this.stopped = true;
    this.ticks.clear();
    this.notices.clear();
  }

  /* ── GameSession ── */

  onTick(cb: TickListener): () => void {
    this.ticks.add(cb);
    return () => this.ticks.delete(cb);
  }

  onNotice(cb: (n: SessionNotice) => void): () => void {
    this.notices.add(cb);
    if (this.standing) cb(this.standing);
    return () => this.notices.delete(cb);
  }

  send(cmd: PlayerCommand): void {
    if (this.me >= 0 && !this.closing) this.link.send({ t: 'cmd', cmd });
  }

  chat(text: string, team: boolean): void {
    this.link.send({ t: 'chat', text, team });
  }

  setPaused(): void {}

  setSpeed(): void {}

  skipWait(): void {
    if (this.link.online) this.link.send({ t: 'skipWait' });
    else this.link.giveUp();
  }

  leave(): void {
    this.stop();
    if (!this.over) this.link.leave();
  }

  continueAlone(): LocalSession {
    this.stop();
    const next = new LocalSession(this.config, this.me, this.state);
    for (const p of this.state.players) {
      const mine = p.id === this.me;
      if (mine ? p.controller.kind === 'human' : p.controller.kind !== 'human') continue;
      next.system({
        player: -1,
        cmd: { k: 'setController', target: p.id, controller: mine ? { kind: 'human' } : { kind: 'ai', difficulty: 'normal', personality: 'balanced' } },
      });
    }
    return next;
  }
}
