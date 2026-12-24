import { type Job, runToEnd } from './render';

/** Atelier de synthèse : reçoit un travail, rend les échantillons sans jamais bloquer la page. */
self.onmessage = (e: MessageEvent<{ id: number; job: Job }>): void => {
  const { channels, apex } = runToEnd(e.data.job);
  self.postMessage({ id: e.data.id, channels, apex }, { transfer: channels.map((c) => c.buffer) });
};
