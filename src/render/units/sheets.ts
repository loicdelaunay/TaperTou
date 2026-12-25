import { type Frame, type Manifests, POSE, unitSheet, type UnitSheet } from '../../app/assets';
import { UNITS } from '../../sim/index';
import type { UnitDef } from '../../sim/types';

/** Lecture des planches : quelle image pour quelle unité, et où se trouve chaque pose. Sans PixiJS. */

/** Hauteur d'un humain standard, en px-monde. */
export const HUMAN = 120;

/** Rectangle dans une texture, en coordonnées 0..1. */
export interface UvRect {
  u: number;
  v: number;
  du: number;
  dv: number;
}

/** Une pose découpée : sa place dans la texture et sa taille en px-monde autour de l'ancre, y vers le haut. */
export interface Figure {
  uv: UvRect;
  cloth: UvRect | null;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Poses dessinées dans l'autre sens que le reste de la planche. On les retourne au chargement : la figure regarde toujours
 * à droite et, au tapis, la tête est toujours du côté où elle regarde (le corps tombe alors dans le sens du coup).
 * Clé = unité, valeurs = index de pose. À revoir si une de ces planches est redessinée.
 */
const MIRRORED: Readonly<Record<string, readonly number[]>> = {
  humans_2_fast: [POSE.hurt],
  humans_champion: [POSE.ko],
  machines_2_ranged: [POSE.ko],
  machines_3_melee: [POSE.ko],
  machines_5_heavy: [POSE.ko],
  reptiles_0_ranged: [POSE.ko],
  reptiles_1_melee: [POSE.ko],
  reptiles_champion: [POSE.ko],
  undead_1_heavy: [POSE.ko],
  undead_1_melee: [POSE.ko],
  undead_1_special: [POSE.ko],
  undead_2_heavy: [POSE.ko],
  undead_2_melee: [POSE.ko],
  undead_3_heavy: [POSE.ko],
  undead_3_melee: [POSE.ko],
  undead_4_giant: [POSE.ko],
  undead_5_heavy: [POSE.ko],
};
/** Poses à retourner dans cette planche : « units/undead_5_heavy.webp », avec une empreinte avant l'extension sur la version web. */
export const mirroredIn = (file: string): readonly number[] => MIRRORED[/([^/.]+)\.[^/]*$/.exec(file)?.[1] ?? ''] ?? [];

/** Planche à utiliser : la bonne, sinon une cousine de même gabarit, sinon le repli général. */
export function sheetFor(def: UnitDef, known: Manifests['units']): UnitSheet | null {
  const own = known[def.id];
  if (own) return own;
  let best: UnitSheet | null = null;
  let gap = 1e9;
  for (const [id, sheet] of Object.entries(known)) {
    const d = UNITS[id];
    if (!d || d.race !== def.race || d.look.rig !== def.look.rig) continue;
    const far = Math.abs(d.age - def.age) + Math.abs(d.look.scale - def.look.scale) * 2 + (d.role === def.role ? 0 : 1.5);
    if (far < gap) {
      gap = far;
      best = sheet;
    }
  }
  return best ?? unitSheet(def.id);
}

/** Range une pose dans l'espace du jeu. `mirror` retourne un dessin tourné du mauvais côté. */
export function figureOf(f: Frame, k: number, scale: number, w: number, h: number, mirror: boolean): Figure {
  const [x, y, fw, fh, ax, ay] = f;
  // On rogne un cheveu : au bord exact, le lissage irait chercher la pose voisine dans la planche.
  const e = Math.min(1.25, fw / 8, fh / 8);
  const s = scale / k;
  const uv: UvRect = { u: (x + e) / w, v: (y + e) / h, du: (fw - 2 * e) / w, dv: (fh - 2 * e) / h };
  const cloth: UvRect | null = f.length === 10
    ? { u: (f[6] + (e * f[8]) / fw) / w, v: (f[7] + (e * f[9]) / fh) / h, du: (f[8] - (2 * e * f[8]) / fw) / w, dv: (f[9] - (2 * e * f[9]) / fh) / h }
    : null;
  let x0 = (e - ax) * s;
  let x1 = (fw - e - ax) * s;
  if (mirror) {
    [x0, x1] = [-x1, -x0];
    for (const r of [uv, cloth]) {
      if (!r) continue;
      r.u += r.du;
      r.du = -r.du;
    }
  }
  return { uv, cloth, x0, x1, y0: (ay - fh + e) * s, y1: (ay - e) * s };
}
