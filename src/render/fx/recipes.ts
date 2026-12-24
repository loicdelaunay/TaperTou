import { LANE_DEPTH } from '../../sim/index';
import type { Bit, LayerName } from './bits';
import type { Fx } from './context';
import type { PieceName } from './pieces';
import { between, clamp, maybe, pick, rnd, wide } from './random';
import type { Cell } from './sheets';

/** Papiers de couleur, pour teinter les pièces blanches. */
export const TINT = {
  kraft: 0xc89a62, sand: 0xe2c79c, dust: 0xd8c3a0, red: 0xd9342b, blood: 0xb3222a, ink: 0x2a1f3a, cream: 0xfbfaf4, gold: 0xffcf33, orange: 0xf58a2a,
  grey: 0xa7a3ad, steel: 0xb9c2ce, bone: 0xefe6d2, lime: 0xa9d02f, green: 0x4a9a3c, cyan: 0x54d2ea, blue: 0x2f86d0, violet: 0x8a5cc4, ghost: 0xa9e6ba,
} as const;

/** Éclaircit une couleur vers le blanc, k = 0..1. */
export function pale(c: number, k: number): number {
  const mix = (shift: number): number => {
    const v = (c >> shift) & 255;
    return Math.round(v + (255 - v) * k) << shift;
  };
  return mix(16) | mix(8) | mix(0);
}

/** Aplatissement d'un cercle posé au sol : la scène est vue d'un peu plus haut que les troupes. */
export const FLAT = 0.42;
/** Aplatissement d'un cercle de rayon r : une très grande onde reste couchée dans le couloir. */
export const flatness = (r: number): number => Math.min(FLAT, (LANE_DEPTH * 0.72) / r);
/** Couche une image au sol, quelle que soit la perspective dans laquelle elle a été dessinée. */
export function lay(b: Bit): Bit {
  b.sy = Math.min(1, ((FLAT + 0.04) * b.cell.w) / b.cell.h);
  return b;
}

/** Débris par matière, dans l'ordre de la planche fx_debris. */
export const DEBRIS = {
  card: [0, 0, 1, 19, 13], wood: [1, 1, 0], metal: [3, 4, 9, 11, 16, 2], bone: [5, 6, 14], stone: [10, 10, 0], cloth: [19, 19, 0, 13], odd: [7, 8, 12, 15, 18, 6],
} as const satisfies Record<string, readonly number[]>;
export type Matter = keyof typeof DEBRIS;

/** Étoiles d'impact de la planche : sobres, puis hérissées pour les coups qui comptent. */
export const STARS = { plain: [0, 2, 3, 5, 7, 8], loud: [1, 4, 6, 9, 11], ground: [10] } as const;
export const star = (c: Fx, kind: keyof typeof STARS): Cell => c.sheets.sheet.fx_impact[pick(STARS[kind])]!;

/** Étoile qui claque : grande dès la première image, tenue un instant, puis repliée. */
export function clap(c: Fx, cell: Cell, x: number, y: number, width: number, life = 0.2, layer: LayerName = 'pop'): Bit {
  const b = c.bits.add(layer, cell, x, y, life).fit(width);
  b.pop = Math.min(0.075, life * 0.4);
  b.out = life * 0.42;
  b.rot = rnd() * 6.28;
  b.jig = 0.13;
  return b;
}

export interface Shower {
  tints: readonly number[];
  /** Sens de la gerbe ; absent = tout autour. */
  dir?: 1 | -1;
  speed?: number;
  /** Ouverture du cône, en radians. */
  spread?: number;
  /** Inclinaison vers le haut du cône, en radians. */
  lift?: number;
  size?: number;
  /** Secondes au sol, 0 = rien ne reste. */
  rest?: number;
  shapes?: readonly PieceName[];
}
const SCRAPS: readonly PieceName[] = ['scrapA', 'scrapB', 'scrapC', 'scrapD', 'scrapA', 'scrapC', 'curl', 'dot'];

/** Chutes de papier : lancées fort, freinées par l'air, elles redescendent en se retournant et restent un moment par terre. */
export function scraps(c: Fx, n: number, x: number, y: number, floor: number, o: Shower): void {
  const speed = o.speed ?? 420;
  const rest = o.rest ?? 5;
  for (let i = 0; i < n; i++) {
    const a = o.dir ? -(o.lift ?? 0.55) + wide(o.spread ?? 0.75) : rnd() * 6.28;
    const v = speed * between(0.35, 1.15);
    const b = c.bits.add('pop', c.sheets.piece[pick(o.shapes ?? SCRAPS)], x + wide(7), y + wide(7), 2.6);
    b.tint = pick(o.tints);
    b.vx = Math.cos(a) * v * (o.dir ?? 1);
    b.vy = Math.sin(a) * v - (o.dir ? 0 : speed * 0.3);
    b.g = 1050;
    b.drag = 3.4;
    b.floor = Math.max(y + 4, floor + wide(12));
    b.rest = rest > 0 ? rest * c.tier.stay * between(0.5, 1.2) : 0;
    b.flutter = between(5, 15);
    b.spin = wide(8);
    b.size = (o.size ?? 0.85) * between(0.6, 1.2);
    b.out = 0.3;
  }
}

/** Débris lourds : ils rebondissent et roulent. */
export function debris(c: Fx, n: number, x: number, y: number, floor: number, matter: Matter, o: { power?: number; dir?: 1 | -1; size?: number; rest?: number } = {}): void {
  const power = o.power ?? 1;
  for (let i = 0; i < n; i++) {
    const b = c.bits.add('pop', c.sheets.sheet.fx_debris[pick(DEBRIS[matter])]!, x + wide(12), y + wide(10), 3);
    b.vx = (o.dir ? o.dir * between(40, 330) : wide(330)) * power;
    b.vy = -between(230, 560) * power;
    b.g = 1500;
    b.floor = Math.max(y + 4, floor + wide(14));
    b.bounce = 0.38;
    b.rest = (o.rest ?? 4) * c.tier.stay * between(0.6, 1.2);
    b.spin = wide(13);
    b.rot = rnd() * 6.28;
    b.size = (o.size ?? 0.55) * between(0.75, 1.25);
    b.out = 0.3;
  }
}

/** Petites boules de poussière au ras du sol. */
export function dust(c: Fx, n: number, x: number, floor: number, o: { spread?: number; up?: number; size?: number; tint?: number; layer?: LayerName; dir?: 1 | -1 } = {}): void {
  const spread = o.spread ?? 120;
  for (let i = 0; i < n; i++) {
    const side = o.dir ?? (i % 2 ? 1 : -1);
    const b = c.bits.add(o.layer ?? 'air', c.sheets.piece[i % 2 ? 'puffA' : 'puffB'], x + side * rnd() * spread * 0.12, floor - between(2, 12), between(0.32, 0.6));
    b.tint = o.tint ?? TINT.dust;
    b.vx = side * between(0.4, 1.5) * spread;
    b.vy = -between(0.2, 1) * (o.up ?? 70);
    b.drag = 4.5;
    b.size = (o.size ?? 0.42) * between(0.7, 1.25);
    b.grow = 1.1;
    b.spin = wide(2);
    b.out = b.life * 0.62;
  }
}

/** Volutes de coton : la planche les donne de la plus dense à la plus fine, on les déroule dans cet ordre. */
export function volutes(c: Fx, n: number, x: number, y: number, R: number, o: { from?: number; delay?: number; up?: number; push?: number; tint?: number; layer?: LayerName } = {}): void {
  const all = c.sheets.sheet.fx_smoke;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + wide(0.5);
    const first = Math.min(6, (o.from ?? 1) + (i % 3));
    const run = all.slice(first);
    const fps = between(8.5, 12);
    const b = c.bits.add(o.layer ?? 'air', run[0]!, x + Math.cos(a) * R * 0.34, y + Math.sin(a) * R * 0.26, run.length / fps);
    b.run = run;
    b.fps = fps;
    // Même échelle pour toute la série : la volute maigrit d'elle-même.
    b.size = ((R * between(0.95, 1.35)) / all[first]!.w) * (1 + first * 0.06);
    b.vx = Math.cos(a) * R * (o.push ?? 1.5);
    b.vy = Math.sin(a) * R * (o.push ?? 1.5) * 0.6 - (o.up ?? 60);
    b.drag = 3;
    b.rot = rnd() * 6.28;
    b.spin = wide(1.1);
    b.delay = (o.delay ?? 0) + rnd() * 0.06;
    b.pop = 0.1;
    if (o.tint !== undefined) b.tint = o.tint;
  }
}

/** Onde de papier qui s'élargit. flat : couchée au sol. */
export function ring(c: Fx, x: number, y: number, from: number, to: number, life: number, tint: number, o: { flat?: boolean; layer?: LayerName; alpha?: number; delay?: number } = {}): Bit {
  const b = c.bits.add(o.layer ?? (o.flat ? 'mark' : 'air'), c.sheets.piece.ring, x, y, life).fit(from * 2);
  b.swell = to / from;
  b.tint = tint;
  b.alpha = o.alpha ?? 0.9;
  if (o.flat) b.sy = flatness(to);
  else b.rot = rnd() * 6;
  b.exit = 'fade';
  b.out = life * 0.5;
  b.delay = o.delay ?? 0;
  return b;
}

/** Traits de force : des pointes de papier qui jaillissent du point d'impact. */
export function spikes(c: Fx, n: number, x: number, y: number, r0: number, length: number, tint: number, o: { dir?: 1 | -1; spread?: number; life?: number } = {}): void {
  for (let i = 0; i < n; i++) {
    const a = o.dir ? (o.dir > 0 ? 0 : Math.PI) + wide(o.spread ?? 0.7) : (i / n) * 6.28 + wide(0.22);
    const b = c.bits.add('pop', c.sheets.piece.spike, x + Math.cos(a) * r0, y + Math.sin(a) * r0, (o.life ?? 0.15) * between(0.8, 1.2)).fit(length * between(0.6, 1.15));
    b.rot = a;
    b.vx = Math.cos(a) * length * 5;
    b.vy = Math.sin(a) * length * 5;
    b.drag = 5;
    b.tint = tint;
    b.out = b.life * 0.6;
  }
}

/** Trace au sol, dans l'ordre de fx_ground. */
export const GROUND = { crater: 0, burnt: 1, goo: 2, oil: 3, cracks: 4, light: 5, bones: 6, scorch: 7 } as const;
export function decal(c: Fx, what: keyof typeof GROUND, x: number, floor: number, width: number, life = 8): Bit {
  const b = lay(c.bits.add('decal', c.sheets.sheet.fx_ground[GROUND[what]]!, x, floor, life * c.tier.stay).fit(width));
  b.pop = 0.12;
  b.out = 0.5;
  b.exit = 'fade';
  b.dir = maybe(0.5) ? 1 : -1;
  c.keepDecal(b);
  return b;
}

/** Signe qui s'élève au-dessus d'une tête, puis se retourne. */
export function rise(c: Fx, cell: Cell, x: number, y: number, width: number, o: { life?: number; up?: number; tint?: number; delay?: number; tilt?: number } = {}): Bit {
  const life = o.life ?? 0.7;
  const b = c.bits.add('talk', cell, x, y, life).fit(width * c.legible);
  b.vy = -(o.up ?? 60) * 2.4;
  b.drag = 3;
  b.pop = 0.12;
  b.out = 0.14;
  b.exit = 'flip';
  b.rot = wide(o.tilt ?? 0.16);
  b.delay = o.delay ?? 0;
  if (o.tint !== undefined) b.tint = o.tint;
  return b;
}

/** Scintillement : petites étoiles à quatre branches. */
export function sparkle(c: Fx, n: number, x: number, y: number, R: number, tint: number, o: { speed?: number; up?: number; size?: number; life?: number } = {}): void {
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28;
    const b = c.bits.add('pop', c.sheets.piece.star4, x + Math.cos(a) * R * rnd(), y + Math.sin(a) * R * rnd() * 0.8, (o.life ?? 0.36) * between(0.6, 1.3));
    b.vx = Math.cos(a) * (o.speed ?? 150) * between(0.3, 1);
    b.vy = Math.sin(a) * (o.speed ?? 150) * between(0.3, 1) - (o.up ?? 0);
    b.drag = 3.5;
    b.size = (o.size ?? 0.45) * between(0.5, 1.2);
    b.tint = tint;
    b.rot = wide(0.5);
    b.pop = 0.08;
    b.out = b.life * 0.55;
  }
}

/** Étincelles de métal : des languettes brillantes qui retombent. */
export function sparks(c: Fx, n: number, x: number, y: number, floor: number, dir: 1 | -1, tint: number = TINT.gold, speed = 520): void {
  for (let i = 0; i < n; i++) {
    const a = -between(0.1, 1.35);
    const v = speed * between(0.5, 1.1);
    const b = c.bits.add('pop', c.sheets.piece.strip, x, y, between(0.18, 0.36));
    b.dir = dir;
    b.vx = Math.cos(a) * v * dir;
    b.vy = Math.sin(a) * v;
    b.rot = a;
    b.g = 1300;
    b.floor = floor;
    b.size = between(0.35, 0.7);
    b.tint = maybe(0.4) ? TINT.cream : tint;
    b.out = 0.1;
  }
}

/* ───────── Explosions ───────── */

/** Déroulé de la planche fx_explosion, en pas de 42 ms : l'étoile est énorme tout de suite, la fumée traîne. */
const BOOM = [2, 3, 3, 4, 4, 5, 5, 6, 6, 7];
const SMALL_BOOM = [1, 2, 3, 4, 5, 6];

/**
 * Explosion en couches : étincelle blanche, étoiles empilées, volutes de coton, débris et trace au sol.
 * R = rayon réel de la zone touchée : ce qu'on voit dit où ça fait mal.
 */
export function explosion(c: Fx, x: number, y: number, floor: number, R: number, o: { matter?: Matter; scorch?: boolean; embers?: boolean } = {}): void {
  const big = clamp((R - 30) / 90, 0, 1);
  const all = c.sheets.sheet.fx_explosion;
  const b = c.bits.add('pop', all[2]!, x, y, 1);
  b.run = (R < 48 ? SMALL_BOOM : BOOM).map((i) => all[i]!);
  b.fps = R < 48 ? 26 : 23 - 3 * big;
  b.life = b.run.length / b.fps;
  b.size = (R * 2.5) / all[3]!.w;
  b.pop = 0.08;
  b.rot = wide(0.5);
  b.jig = 0.04;
  // Éclair blanc derrière l'étoile, le temps de deux images.
  const flash = clap(c, c.sheets.piece.rays, x, y, R * (2.9 + big), 0.11, 'air');
  flash.tint = 0xfff3c4;
  volutes(c, 1 + c.few(2 + 4 * big), x, y - R * 0.15, R * 0.8, { delay: 0.16, from: 1, up: 50 + R * 0.5 });
  if (R > 40) debris(c, c.few(2 + 6 * big), x, y - 8, floor, o.matter ?? 'card', { power: 0.8 + 0.4 * big });
  scraps(c, c.few(3 + 8 * big), x, y - 6, floor, { tints: [TINT.kraft, TINT.ink, TINT.orange, c.settings.gore === 2 ? TINT.red : TINT.sand], speed: 420 + 240 * big, rest: 4 });
  if (o.scorch !== false && R > 34) decal(c, R > 90 ? 'crater' : 'burnt', x, floor, R * 1.9, 9);
  if (R > 60) {
    ring(c, x, floor, R * 0.5, R * 1.35, 0.26, TINT.cream, { flat: true, alpha: 0.75 });
    dust(c, c.few(4 + 4 * big), x, floor, { spread: R * 3, up: 60, size: 0.5 });
  }
  if (o.embers !== false) sparkle(c, c.few(3 + 3 * big), x, y, R * 0.7, TINT.gold, { speed: R * 4, up: 60, size: 0.5 });
}

/** Rochers et masses : pas de feu, de la terre et des cailloux. */
export function thud(c: Fx, x: number, floor: number, R: number, matter: Matter = 'stone'): void {
  const big = clamp((R - 30) / 90, 0, 1);
  const s = clap(c, star(c, 'ground'), x, floor, R * 1.35, 0.2);
  s.rot = wide(0.08);
  s.y = floor - s.cell.h * s.size * 0.44;
  ring(c, x, floor, R * 0.4, R * 1.3, 0.3, TINT.sand, { flat: true });
  dust(c, 4 + c.few(6 + 6 * big), x, floor, { spread: R * 3.4, up: 120, size: 0.72 + 0.34 * big });
  debris(c, 1 + c.few(2 + 5 * big), x, floor - 14, floor, matter, { power: 0.75 + 0.4 * big, size: 0.6 });
  if (R > 34) decal(c, 'cracks', x, floor, R * 2.1, 7);
}

/** Éclaboussure de matière visqueuse. */
export function splotch(c: Fx, x: number, y: number, floor: number, R: number, o: { puddle?: boolean } = {}): void {
  const s = clap(c, c.sheets.piece.splat, x, y, R * 2.1, 0.32);
  s.jig = 0.05;
  drops(c, 3 + c.few(5), x, y, floor, R * 6);
  if (o.puddle !== false) decal(c, 'goo', x, floor, R * 2.1, 5);
}

/** Gouttes qui retombent. */
export function drops(c: Fx, n: number, x: number, y: number, floor: number, speed: number, tint: number = TINT.lime): void {
  for (let i = 0; i < n; i++) {
    const a = -between(0.25, 2.9);
    const v = speed * between(0.4, 1);
    const b = c.bits.add('pop', c.sheets.piece.dot, x, y, 0.9);
    b.vx = Math.cos(a) * v;
    b.vy = Math.sin(a) * v;
    b.g = 1500;
    b.floor = floor + wide(6);
    b.size = between(0.7, 1.7);
    b.tint = tint;
    b.out = 0.08;
  }
}

/** Décharge : étoile bleue, éclairs brisés autour. */
export function zap(c: Fx, x: number, y: number, R: number, n = 3): void {
  clap(c, c.sheets.piece[maybe(0.5) ? 'popCyan' : 'popCyan2'], x, y, R * 2, 0.2).jig = 0.5;
  crackle(c, n, x, y, R);
}

/** Petits éclairs qui grésillent. */
export function crackle(c: Fx, n: number, x: number, y: number, R: number, spread = 0.08): void {
  for (let i = 0; i < n; i++) {
    const a = rnd() * 6.28;
    const b = c.bits.add('pop', c.sheets.piece.crackle, x + Math.cos(a) * R * between(0.5, 1), y + Math.sin(a) * R * between(0.4, 0.85), between(0.1, 0.2));
    b.size = between(0.5, 1) * clamp(R / 40, 0.6, 1.7);
    b.rot = a;
    b.jig = 0.7;
    b.delay = rnd() * spread;
    b.out = 0.05;
  }
}
