import { isMainThread, parentPort, Worker } from 'node:worker_threads';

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
