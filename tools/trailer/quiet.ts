/**
 * Travaux de fond de la page : téléchargements, décodages, calculs découpés en tranches (setTimeout très courts).
 * Une prise de vue fige le temps entre deux images : sans attendre ces travaux, une image demandée en route n'arriverait
 * qu'après la capture. À importer avant tout le reste, puisque les fonctions du navigateur sont remplacées ici.
 */
let pending = 0;

const watch = <A extends unknown[], R>(fn: (...a: A) => Promise<R>) => (...a: A): Promise<R> => {
  pending++;
  return fn(...a).finally(() => {
    pending--;
  });
};
globalThis.fetch = watch(globalThis.fetch.bind(globalThis));
globalThis.createImageBitmap = watch(globalThis.createImageBitmap.bind(globalThis) as (...a: unknown[]) => Promise<ImageBitmap>) as typeof createImageBitmap;

const later = globalThis.setTimeout.bind(globalThis);
const forget = globalThis.clearTimeout.bind(globalThis);
const slices = new Set<number>();
globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms = 0, ...a: unknown[]): number => {
  if (ms > 40) return later(fn, ms, ...a) as unknown as number;
  const id = later(() => {
    if (slices.delete(id)) pending--;
    fn(...a);
  }, ms) as unknown as number;
  slices.add(id);
  pending++;
  return id;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id?: number): void => {
  if (id !== undefined && slices.delete(id)) pending--;
  forget(id);
}) as typeof clearTimeout;

export const busy = (): boolean => pending > 0;

/** Attend que plus rien ne travaille depuis trois regards de suite. */
export async function quiet(): Promise<void> {
  for (let calm = 0; calm < 3; calm = pending === 0 ? calm + 1 : 0) await new Promise((done) => later(done, 6));
}
