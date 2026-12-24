import type { AgeId, RaceId, TurretType } from '../../sim/types';
import type { Pt } from './paper';

/**
 * Relevés faits à la main sur les 24 bâtiments et les 24 tourelles. Repère d'un bâtiment : x = 0 au centre de la base,
 * vers l'ennemi ; z = hauteur, en px-monde. Chaque relevé vaut pour une image précise (`size`) : si elle est refaite,
 * il est ignoré et le bâtiment est animé d'après la détection automatique.
 */

/** Bord droit du dessin : 30 px au-delà de la porte de la simulation (GATE_OFFSET). */
export const RIGHT_EDGE = 280;

/** Un rang de la porte, de bas en haut : hauteur, bord gauche, bord droit. */
export type Row = readonly [z: number, left: number, right: number];

export interface Door {
  rows: readonly Row[];
  /** leaves : deux battants · single : un battant · up : rideau qui se lève · gap : ouverture béante. */
  open: 'leaves' | 'single' | 'up' | 'gap';
}

export interface Site {
  /** Taille de l'image relevée, en pixels d'atlas. */
  size: readonly [number, number];
  door: Door;
  /** Couleur des lampes, rvb 0..1. */
  lamp: readonly [number, number, number];
  /** Un point dans chaque fenêtre sombre, la lumière épouse la découpe. Troisième cote : portée, pour les grandes ouvertures. */
  windows?: readonly (readonly [x: number, z: number, reach?: number])[];
  /** Écart de clarté admis dans une même fenêtre : à resserrer quand les murs sont presque aussi sombres. */
  dark?: number;
  /** Halos : x, z, rayon. */
  lamps?: readonly (readonly [number, number, number])[];
  /** Vitraux : x, z, demi-largeur, demi-hauteur. Ils brillent de leurs propres couleurs. */
  glass?: readonly (readonly [number, number, number, number])[];
  /** Teintes qui brillent d'elles-mêmes, en degrés. */
  glow?: readonly (readonly [number, number])[];
  /** Flammes : x, z du pied, hauteur. */
  fires?: readonly (readonly [number, number, number])[];
  /** Cheminées : x, z, grosseur. */
  smoke?: readonly (readonly [number, number, number])[];
  /** Voyants rouges qui clignotent. */
  beacons?: readonly Pt[];
  /** Roues : x, z, rayon, vitesse. */
  wheels?: readonly (readonly [number, number, number, number])[];
  /** Fumée et flammes teintées (vert des reptiles et des morts). */
  eerie?: boolean;
}

const box = (left: number, right: number, z0: number, z1: number): Row[] => [[z0, left, right], [z1, left, right]];
/** Porte en arc : droite jusqu'à `spring`, puis demi-ellipse jusqu'à `top`. */
const arch = (left: number, right: number, z0: number, spring: number, top: number): Row[] => {
  const c = (left + right) / 2;
  const half = (right - left) / 2;
  return [[z0, left, right], [spring, left, right], ...[0.25, 0.5, 0.75, 0.94].map((t): Row => {
    const a = (t * Math.PI) / 2;
    return [spring + (top - spring) * Math.sin(a), c - half * Math.cos(a), c + half * Math.cos(a)];
  })];
};

const WARM = [1, 0.74, 0.34] as const;
const EMBER = [1, 0.56, 0.2] as const;
const NEON = [0.35, 0.93, 1] as const;
const ACID = [0.68, 1, 0.3] as const;
const GHOST = [0.36, 1, 0.58] as const;

export const SITES: Readonly<Record<string, Site>> = {
  humans_0: {
    size: [938, 852], lamp: WARM, door: { rows: arch(100, 195, 10, 95, 148), open: 'gap' },
    windows: [[50, 308], [-20, 300], [-102, 245], [18, 238], [-125, 143]], smoke: [[-198, 388, 0.6], [-176, 264, 0.6]],
  },
  humans_1: {
    size: [1116, 1113], lamp: WARM, door: { rows: arch(75, 181, 12, 110, 163), open: 'leaves' },
    windows: [[-155, 452], [-117, 452], [-78, 452], [-18, 344], [-86, 262], [-250, 98], [-195, 98], [-88, 98], [-30, 98], [-180, 232], [75, 300]],
    fires: [[-300, 220, 36], [-16, 290, 36], [210, 290, 36]],
  },
  humans_2: {
    size: [857, 872], lamp: WARM, door: { rows: arch(117, 182, 12, 80, 118), open: 'gap' },
    windows: [
      [-178, 404], [-139, 404], [-165, 333], [-88, 388], [20, 297], [22, 250], [85, 363], [112, 275], [144, 270], [-277, 163], [-177, 195], [-52, 188],
      [18, 138], [240, 135], [-230, 122], [-198, 122], [-164, 122], [-116, 115],
    ],
    smoke: [[5, 368, 0.8]],
  },
  humans_3: {
    size: [872, 859], lamp: WARM, door: { rows: arch(127, 206, 12, 85, 127), open: 'leaves' },
    windows: [[43, 468], [-34, 370], [-154, 402], [-92, 326], [48, 300], [102, 302], [138, 302], [145, 232], [110, 232], [32, 123]],
    lamps: [[-92, 400, 34]],
  },
  humans_4: {
    size: [910, 882], lamp: [1, 0.9, 0.62], door: { rows: box(117, 214, 10, 155), open: 'up' },
    windows: [[-202, 357], [-57, 284], [15, 288], [90, 288], [143, 286], [-250, 97], [-175, 97], [-34, 97]],
    lamps: [[-288, 370, 26], [-112, 380, 26], [108, 180, 26], [262, 178, 26], [186, 297, 22], [172, 178, 18]], beacons: [[-85, 594]],
  },
  humans_5: {
    size: [1116, 1123], lamp: NEON, door: { rows: [[14, 58, 122], [42, 40, 142], [102, 40, 142], [138, 62, 120]], open: 'leaves' },
    windows: [[-83, 425], [-131, 222], [100, 222], [91, 75, 20]], beacons: [[-184, 554], [-262, 425], [54, 533]],
  },
  reptiles_0: {
    size: [1116, 1082], lamp: EMBER, door: { rows: [[18, 10, 180], [60, 10, 180], [110, 15, 185], [165, 60, 170]], open: 'gap' },
    windows: [[45, 90, 75], [140, 90, 60]],
  },
  reptiles_1: {
    size: [929, 854], lamp: EMBER, door: { rows: [[45, 152, 203], [90, 145, 203], [130, 147, 203], [163, 172, 200]], open: 'gap' },
    windows: [[165, 110, 70]], lamps: [[157, 190, 14]], fires: [[-90, 352, 40], [47, 261, 40], [-106, 190, 40]],
  },
  reptiles_2: {
    size: [885, 890], lamp: ACID, door: { rows: [[50, 142, 194], [75, 135, 198], [98, 146, 188]], open: 'gap' },
    windows: [[-129, 430], [-250, 300], [85, 352], [2, 310], [-42, 188], [152, 75, 40]], lamps: [[140, 133, 12]],
  },
  reptiles_3: {
    size: [1116, 1108], lamp: WARM, door: { rows: arch(44, 142, 12, 95, 130), open: 'leaves' },
    windows: [[-198, 247]], lamps: [[-319, 360, 26], [-164, 475, 26], [12, 483, 26], [-296, 263, 15], [-272, 262, 15], [-246, 261, 15]],
  },
  reptiles_4: {
    size: [1116, 1113], lamp: [1, 0.92, 0.6], door: { rows: [[20, 55, 160], [60, 60, 170], [110, 60, 185], [145, 70, 185]], open: 'gap' },
    windows: [[-160, 415], [-82, 433], [20, 335], [-88, 257], [-68, 257], [-255, 110], [-203, 110], [110, 90, 80]], dark: 17,
    lamps: [[-228, 420, 26], [105, 452, 26]], smoke: [[-90, 214, 0.6]],
  },
  reptiles_5: {
    size: [870, 841], lamp: ACID, eerie: true, door: { rows: [[15, 98, 178], [60, 98, 174], [122, 104, 168]], open: 'gap' },
    windows: [[120, 45, 60], [150, 110, 40]], dark: 22, glow: [[68, 118]], smoke: [[-297, 206, 0.6], [-210, 209, 0.6], [142, 343, 0.6], [187, 342, 0.6]],
  },
  machines_0: {
    size: [1116, 1052], lamp: WARM, door: { rows: box(128, 178, 12, 105), open: 'gap' },
    windows: [[150, 60, 50], [138, 255], [-100, 310]], dark: 24, lamps: [[104, 118, 18], [227, 120, 18]],
  },
  machines_1: {
    size: [1116, 1142], lamp: EMBER, door: { rows: arch(113, 182, 12, 80, 108), open: 'gap' },
    windows: [[135, 60, 55], [117, 195], [174, 195], [-142, 470], [-164, 378], [98, 400], [-109, 133], [-86, 133], [-62, 133], [-5, 133]], dark: 24,
    smoke: [[-248, 432, 1], [-15, 412, 1.1], [-47, 547, 0.7]], wheels: [[-168, 232, 28, 1], [-187, 160, 43, -0.65], [-169, 87, 38, 0.74]],
  },
  machines_2: {
    size: [1116, 1132], lamp: EMBER, door: { rows: arch(75, 150, 10, 60, 95), open: 'gap' },
    windows: [[-122, 418], [113, 378], [86, 215], [-213, 188], [-169, 180], [-150, 180], [-131, 180], [8, 155], [190, 155]], dark: 16,
    lamps: [[-12, 352, 70]], smoke: [[45, 506, 0.9], [130, 264, 0.5]],
  },
  machines_3: {
    size: [1116, 1092], lamp: EMBER, door: { rows: arch(85, 184, 14, 90, 140), open: 'leaves' },
    windows: [[0, 375], [50, 285], [88, 285], [126, 285]], lamps: [[108, 168, 24], [162, 168, 24]], smoke: [[-102, 510, 1.1], [-168, 446, 0.9]],
    wheels: [[-107, 112, 29, 1]],
  },
  machines_4: {
    size: [890, 834], lamp: [1, 0.68, 0.24], door: { rows: box(102, 193, 14, 152), open: 'gap' },
    lamps: [[-263, 365, 26], [-285, 240, 24], [250, 218, 26], [228, 347, 24], [-65, 115, 16], [-200, 67, 14]],
    smoke: [[-157, 306, 1.3], [-222, 284, 1.1], [22, 482, 1]],
  },
  machines_5: {
    size: [871, 860], lamp: NEON, door: { rows: box(138, 172, 14, 148), open: 'gap' },
    windows: [[155, 80, 80]], dark: 14, glow: [[165, 200], [344, 376]], beacons: [[-122, 606]],
  },
  undead_0: {
    size: [895, 864], lamp: EMBER, door: { rows: [[25, 20, 170], [80, 0, 185], [140, 10, 170], [190, 60, 140]], open: 'gap' },
    windows: [[10, 110, 45], [40, 110, 45], [70, 105, 45], [100, 100, 45], [-65, 395]], glow: [[28, 48]],
  },
  undead_1: {
    size: [920, 767], lamp: GHOST, eerie: true, door: { rows: box(121, 158, 20, 122), open: 'gap' },
    windows: [[138, 70, 60], [-105, 328], [93, 270]],
    fires: [[-187, 206, 25], [-102, 206, 25], [-168, 79, 25], [-63, 79, 25], [71, 91, 28], [210, 91, 28]],
  },
  undead_2: {
    size: [883, 913], lamp: WARM, door: { rows: [[24, 112, 166], [130, 98, 178], [188, 116, 162]], open: 'single' },
    windows: [[-68, 320], [-42, 240], [12, 240], [137, 245]], glass: [[-190, 250, 24, 50], [-50, 120, 15, 44], [20, 120, 15, 44]],
    lamps: [
      [-263, 182, 16], [-250, 194, 16], [-155, 195, 16], [-143, 188, 16], [84, 49, 18], [95, 35, 16], [188, 45, 18], [-70, 335, 12], [-42, 248, 12],
      [10, 250, 12], [-196, 74, 12],
    ],
  },
  undead_3: {
    size: [801, 879], lamp: GHOST, door: { rows: box(94, 168, 14, 98), open: 'leaves' },
    windows: [
      [-79, 498], [36, 403], [36, 310], [-228, 162], [-205, 160], [-138, 157], [-208, 117], [-168, 107], [-118, 102], [-70, 102],
    ],
    lamps: [[-137, 485, 32], [167, 518, 34], [-304, 185, 30], [236, 128, 30]],
  },
  undead_4: {
    size: [915, 881], lamp: [0.86, 1, 0.62], door: { rows: box(62, 208, 14, 168), open: 'gap' },
    windows: [[-162, 365], [-225, 222], [-152, 222], [-76, 222], [30, 277], [106, 275], [-242, 85], [-162, 85], [-75, 60]],
    lamps: [[-240, 388, 24], [183, 298, 24], [-317, 110, 24], [-78, 118, 20]], beacons: [[110, 133], [210, 125]],
  },
  undead_5: {
    size: [938, 870], lamp: [0.4, 1, 0.9], eerie: true, door: { rows: arch(115, 185, 12, 85, 122), open: 'gap' },
    glow: [[84, 140], [165, 200]],
  },
};

/** À défaut de relevé : une porte au bon endroit, et la couleur de lampe du peuple. */
export function plainSite(race: RaceId, age: AgeId): Site {
  const lamp = age === 5 ? { humans: NEON, reptiles: ACID, machines: NEON, undead: GHOST }[race] : race === 'undead' ? GHOST : race === 'machines' ? EMBER : WARM;
  return {
    size: [0, 0], lamp, door: { rows: arch(82, 178, 12, 85, 130), open: 'gap' }, eerie: race === 'undead',
    ...(age === 5 ? { glow: [[70, 200]] as const } : {}),
  };
}

/* ───────── Tourelles ───────── */

/** En px-monde depuis le coin bas gauche de l'image (128 de haut) : pied, axe de rotation, bouche. */
export type Barrel = readonly [foot: number, axisX: number, axisZ: number, tipX: number, tipZ: number];

const B: Record<TurretType, readonly Barrel[]> = {
  gunner: [[51, 45, 90, 130, 95], [75, 68, 55, 146, 96], [62, 58, 77, 124, 98], [61, 48, 88, 131, 98], [68, 60, 48, 163, 86], [56, 56, 32, 146, 78]],
  mortar: [[69, 74, 84, 118, 112], [70, 56, 100, 131, 86], [73, 73, 90, 131, 98], [58, 45, 72, 131, 80], [68, 58, 62, 163, 75], [61, 62, 40, 133, 85]],
  breaker: [[60, 49, 62, 122, 76], [51, 50, 48, 136, 81], [50, 47, 52, 128, 75], [60, 52, 88, 150, 97], [78, 78, 32, 209, 88], [55, 55, 24, 125, 67]],
  control: [[75, 65, 82, 152, 97], [54, 50, 32, 128, 77], [60, 42, 76, 106, 85], [62, 61, 36, 130, 67], [41, 34, 92, 100, 102], [62, 60, 28, 160, 68]],
};
export const barrelOf = (type: TurretType, age: AgeId): Barrel => B[type][age] ?? [60, 60, 50, 130, 80];
/** Largeur des images relevées : une image refaite n'a plus la même. */
const WIDTHS: Record<TurretType, readonly number[]> = {
  gunner: [271, 302, 257, 272, 334, 304], mortar: [278, 286, 300, 289, 342, 286], breaker: [251, 280, 262, 315, 433, 261], control: [320, 295, 242, 269, 279, 359],
};
export const isMeasured = (type: TurretType, age: AgeId, width: number): boolean => WIDTHS[type][age] === width;
