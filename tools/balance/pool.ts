import { isMainThread, parentPort, Worker } from 'node:worker_threads';
import { PERSONALITIES, RACE_IDS, type Personality, type RaceId } from '../../src/sim/index';

const MOODS = Object.keys(PERSONALITIES) as Personality[];
/** Qui affronte qui : sur 16 graines de suite, chaque race croise une fois chaque race d'en face et chaque caractère. */
export function cross(seed: number): { me: RaceId; foe: RaceId; mood: Personality } {
  const a = seed % 4;
  const b = (seed >> 2) % 4;
  return { me: RACE_IDS[a]!, foe: RACE_IDS[a ^ b]!, mood: MOODS[a ^ [0, 2, 3, 1][b]!]! };
}

/** Répartit des tâches entre plusieurs fils : chacun en redemande une dès qu'il a fini. Les résultats gardent l'ordre des tâches. */
export function spread<J, R>(file: string, jobs: readonly J[], workers: number, tick?: (done: number) => void): Promise<R[]> {
  const out: R[] = new Array(jobs.length);
  if (jobs.length === 0) return Promise.resolve(out);
  let next = 0;
  let done = 0;
  return new Promise((resolve, reject) => {
    const pool = Array.from({ length: Math.min(workers, jobs.length) }, () => {
      const w = new Worker(new URL(file));
      let job = -1;
      const feed = (): void => {
        if (next >= jobs.length) {
          void w.terminate();
          return;
        }
        job = next++;
        w.postMessage(jobs[job]);
      };
      w.on('message', (r: R) => {
        out[job] = r;
        done++;
        tick?.(done);
        if (done === jobs.length) resolve(out);
        feed();
      });
      w.on('error', (e) => {
        for (const x of pool) void x.terminate();
        reject(e);
      });
      feed();
      return w;
    });
  });
}

/** Le même fichier sert de chef d'orchestre et d'ouvrier : à appeler à la fin, quand tout ce qui précède est défini. */
export async function stage<J, R>(main: () => Promise<void>, work: (job: J) => R): Promise<void> {
  // Lire le début d'un rapport avec « | head » ne doit pas faire planter l'outil.
  process.stdout.on('error', () => process.exit(0));
  if (isMainThread) await main();
  else parentPort!.on('message', (job: J) => parentPort!.postMessage(work(job)));
}
