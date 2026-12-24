/** Toutes les fiches d'unités, lues directement dans les fichiers de races (à lancer avec tsx). */
import * as H from '../../src/sim/data/units/humans.ts';
import * as M from '../../src/sim/data/units/machines.ts';
import * as R from '../../src/sim/data/units/reptiles.ts';
import * as U from '../../src/sim/data/units/undead.ts';

export const ROSTER = [H, R, M, U]
  .flatMap((m) => Object.values(m))
  .filter(Array.isArray)
  .flat()
  .filter((u) => u?.look?.prompt);
