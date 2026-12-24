import { createMatch, step, TICK_RATE, type CommandEnvelope, type MatchConfig, type PlayerCommand, type SimEvent, type SimState } from '../sim/index';
import type { GameSession, SessionNotice } from './contracts';

const TICK_MS = 1000 / TICK_RATE;
/** Au-delà, on préfère ralentir la partie que figer l'image (onglet en arrière-plan, gros à-coup). */
const MAX_CATCHUP = 8;

type TickListener = (state: SimState, events: readonly SimEvent[]) => void;

/** Partie locale : la simulation tourne ici, sans réseau. Sert aussi à continuer seul quand l'hôte disparaît. */
export class LocalSession implements GameSession {
  readonly kind = 'local' as const;
  readonly state: SimState;
  alpha = 0;
  paused = false;
  speed = 1;
  private last = -1;
  private acc = 0;
  private queue: CommandEnvelope[] = [];
  private ticks = new Set<TickListener>();
  private notices = new Set<(n: SessionNotice) => void>();

  /** Configuration complète : en survie et en campagne, la simulation y ajoute le camp adverse et ses règles. */
  readonly config: MatchConfig;

  constructor(config: MatchConfig, readonly me: number, from?: SimState) {
    this.state = from ?? createMatch(config);
    this.config = this.state.config;
  }

  update(nowMs: number): void {
    if (this.last < 0) this.last = nowMs;
    const dt = Math.min(500, nowMs - this.last);
    this.last = nowMs;
    if (this.paused) return;
    this.acc += dt * this.speed;
    const max = MAX_CATCHUP * Math.max(1, this.speed);
    let n = 0;
    while (this.acc >= TICK_MS && n < max) {
      this.acc -= TICK_MS;
      n++;
      const cmds = this.queue;
      this.queue = [];
      const events = step(this.state, cmds);
      for (const cb of this.ticks) cb(this.state, events);
    }
    if (n >= max) this.acc = 0;
    this.alpha = Math.min(1, this.acc / TICK_MS);
  }

  /** Injecte une commande système (remplacement d'un joueur par une IA). */
  system(cmd: CommandEnvelope): void {
    this.queue.push(cmd);
  }

  send(cmd: PlayerCommand): void {
    if (this.me >= 0) this.queue.push({ player: this.me, cmd });
  }

  onTick(cb: TickListener): () => void {
    this.ticks.add(cb);
    return () => this.ticks.delete(cb);
  }

  onNotice(cb: (n: SessionNotice) => void): () => void {
    this.notices.add(cb);
    return () => this.notices.delete(cb);
  }

  chat(text: string, team: boolean): void {
    const name = this.state.players[this.me]?.name ?? '';
    for (const cb of this.notices) cb({ k: 'chat', player: this.me, name, text, team });
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  setSpeed(x: number): void {
    this.speed = Math.max(0.25, Math.min(8, x));
  }

  skipWait(): void {}

  leave(): void {
    this.ticks.clear();
    this.notices.clear();
  }
}
