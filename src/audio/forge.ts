import type { Finished } from './dsp/shaping';
import { type Job, runJob } from './render';

/**
 * File d'attente de la synthèse. Un Worker fait le travail ; s'il ne démarre pas (page ouverte sans
 * serveur, règle de sécurité), on calcule dans la page par petites tranches.
 */
interface Order {
  job: Job;
  done: (r: Finished) => void;
}
/** Tranche de calcul et pause, en ms, quand il n'y a pas de Worker. */
const SLICE = 5;
const REST = 11;

export class Forge {
  private queue: Order[] = [];
  private current: Order | null = null;
  private worker: Worker | null = null;
  private serial = 0;

  constructor(useWorker = true) {
    if (!useWorker || typeof Worker === 'undefined') return;
    try {
      this.worker = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module', name: 'son' });
      this.worker.onmessage = (e: MessageEvent<{ id: number } & Finished>) => {
        if (e.data.id === this.serial) this.finish(e.data);
      };
      this.worker.onerror = (e) => {
        e.preventDefault();
        this.abandonWorker();
      };
    } catch {
      this.worker = null;
    }
  }

  /** `urgent` passe devant tout ce qui attend. */
  add(job: Job, done: (r: Finished) => void, urgent = false): void {
    const o: Order = { job, done };
    if (urgent) this.queue.unshift(o);
    else this.queue.push(o);
    this.next();
  }

  /** Fait passer devant les travaux qui répondent à la question. */
  hurry(match: (j: Job) => boolean): void {
    const first = this.queue.filter((o) => match(o.job));
    if (first.length > 0 && first.length < this.queue.length) this.queue = [...first, ...this.queue.filter((o) => !match(o.job))];
  }

  get pending(): number {
    return this.queue.length + (this.current ? 1 : 0);
  }

  close(): void {
    this.queue = [];
    this.current = null;
    this.serial++;
    this.worker?.terminate();
    this.worker = null;
  }

  private next(): void {
    if (this.current) return;
    const o = this.queue.shift();
    if (!o) return;
    this.current = o;
    this.serial++;
    if (this.worker) this.worker.postMessage({ id: this.serial, job: o.job });
    else this.slice(runJob(o.job), this.serial);
  }

  private finish(r: Finished): void {
    const o = this.current;
    this.current = null;
    o?.done({ channels: r.channels, apex: r.apex });
    this.next();
  }

  private slice(g: Generator<void, Finished>, serial: number): void {
    setTimeout(() => {
      if (serial !== this.serial) return;
      const until = performance.now() + SLICE;
      let r = g.next();
      while (!r.done && performance.now() < until) r = g.next();
      if (r.done) this.finish(r.value);
      else this.slice(g, serial);
    }, REST);
  }

  /** Le Worker n'a pas pu démarrer : on reprend le travail en cours dans la page. */
  private abandonWorker(): void {
    this.worker?.terminate();
    this.worker = null;
    if (this.current) {
      this.serial++;
      this.slice(runJob(this.current.job), this.serial);
    }
  }
}
