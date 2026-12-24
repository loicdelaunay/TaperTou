import type { AgeId, RaceId, TurretType } from '../../sim/types';
import {
  bar, canvas, chance, cog, CREAM, cut, flutes, GOLD, grain, halo, INK, mixHex, pin, plank, poly, round, slab, snip, star, WOOD, type Pen, type Pt,
} from './paper';
import type { Sheet } from './plate';

/**
 * Les doublures : une image absente est remplacée par un carton dessiné ici, dans le même format que les planches (dessin,
 * puis couche de tissu à demi-taille). Le reste du code ne voit pas la différence.
 */

interface Palette {
  wall: string;
  roof: string;
  trim: string;
}
const BY_AGE: readonly Palette[] = [
  { wall: '#9c6e45', roof: '#cf9443', trim: '#6b452a' }, { wall: '#d9ccb2', roof: '#c65c37', trim: '#a58b61' },
  { wall: '#8f939a', roof: '#4f5c73', trim: '#6c7078' }, { wall: '#b9604a', roof: '#8a4b33', trim: '#93836f' },
  { wall: '#9ba192', roof: '#6d7365', trim: '#e2b434' }, { wall: '#ebe7dd', roof: '#c09c45', trim: '#57d6ee' },
];
const BY_RACE: Record<RaceId, { tint: string; dose: number }> = {
  humans: { tint: '#ffffff', dose: 0 }, reptiles: { tint: '#5d8038', dose: 0.38 }, machines: { tint: '#a8653a', dose: 0.34 }, undead: { tint: '#3d5462', dose: 0.46 },
};

function palette(race: RaceId, age: AgeId): Palette {
  const p = BY_AGE[age]!;
  const { tint, dose } = BY_RACE[race];
  return { wall: mixHex(p.wall, tint, dose), roof: mixHex(p.roof, tint, dose * 0.6), trim: p.trim };
}

/** Deux canevas : le dessin, et le tissu seul (gris clair) à demi-taille, rangé dessous. */
function stage(w: number, h: number, k: number, paint: (g: Pen, cloth: (path: Path2D) => void) => void): Sheet {
  const W = Math.round(w * k);
  const H = Math.round(h * k);
  const { canvas: c, g } = canvas(W, H + 2 + Math.ceil(H / 2));
  const c2 = canvas(Math.ceil(W / 2), Math.ceil(H / 2));
  g.save();
  g.beginPath();
  g.rect(0, 0, W, H);
  g.clip();
  g.scale(k, k);
  c2.g.scale(k / 2, k / 2);
  paint(g, (path) => {
    cut(g, path, '#d6d6d6', { margin: 3.5, drop: 3 });
    cut(c2.g, path, '#f4f4f4');
  });
  g.restore();
  grain(g, W, H);
  g.drawImage(c2.canvas, 0, H + 2);
  return { image: c, k, body: { x: 0, y: 0, w: W, h: H }, cloth: { x: 0, y: H + 2, w: c2.canvas.width, h: c2.canvas.height } };
}

const flag = (x: number, y: number, w: number, h: number): Path2D =>
  poly([[x, y], [x + w * 0.45, y + h * 0.12], [x + w, y], [x + w * 0.82, y + h * 0.45], [x + w, y + h * 0.95], [x + w * 0.45, y + h], [x, y + h * 0.9]]);
const banner = (x: number, y: number, w: number, h: number): Path2D => poly([[x, y], [x + w, y], [x + w, y + h], [x + w / 2, y + h * 0.84], [x, y + h]]);

function bricks(g: Pen, path: Path2D, x: number, y: number, w: number, h: number, age: AgeId, seed: number): void {
  g.save();
  g.clip(path);
  const n = Math.round((w * h) / 1500);
  for (let i = 0; i < n; i++) {
    const bx = x + chance(seed, i * 3) * w;
    const by = y + chance(seed, i * 3 + 1) * h;
    const dark = chance(seed, i * 3 + 2) > 0.5;
    g.fillStyle = dark ? 'rgba(26, 17, 38, 0.13)' : 'rgba(255, 250, 235, 0.16)';
    if (age === 0) g.fillRect(x + Math.round((bx - x) / 14) * 14, y, 6, h);
    else g.fillRect(bx, by, age >= 4 ? 40 : 18, age >= 4 ? 26 : 9);
  }
  g.restore();
}

const hole = (x: number, y: number, w: number, h: number): Path2D => {
  const p = new Path2D();
  p.moveTo(x - w / 2, y);
  p.lineTo(x - w / 2, y - h + w / 2);
  p.arc(x, y - h + w / 2, w / 2, Math.PI, 0);
  p.lineTo(x + w / 2, y);
  p.closePath();
  return p;
};

/** Un bâtiment en boîtes de carton : deux tours, un corps, une entrée à droite. */
export function paintBuilding(race: RaceId, age: AgeId): Sheet {
  const c = palette(race, age);
  const seed = 40 + age * 7 + race.length;
  const W = 620;
  const H = 590;
  const floor = H - 6;
  return stage(W, H, 1.5, (g, cloth) => {
    const towers: readonly (readonly [number, number, number])[] = [[60, 130, 250 + age * 14], [205, 150, 370 + age * 12], [345, 120, 300]];
    const halls: readonly (readonly [number, number, number])[] = [[22, 370, 185], [350, 250, 232]];
    const shapes = [...towers, ...halls].map(([x, w, h], i) => ({ x, w, h, path: slab(x, floor - h, w, h, seed + i, 2.4) }));
    const roofs: Path2D[] = [];
    towers.forEach(([x, w, h], i) => {
      const y = floor - h;
      const tall = age === 4 ? 22 : age === 5 ? 46 : 84;
      roofs.push(age === 4 ? slab(x - 12, y - tall, w + 24, tall, seed + 9 + i, 2) : snip([[x - 16, y + 4], [x + w / 2 - (age === 5 ? 34 : 4), y - tall], [x + w / 2 + (age === 5 ? 34 : 4), y - tall], [x + w + 16, y + 4]], seed + i, 1.6));
    });
    const poles = [[towers[1]![0] + 75, floor - towers[1]![2] - (age === 4 ? 22 : 80)], [towers[2]![0] + 70, floor - towers[2]![2] - (age === 4 ? 22 : 78)]] as const;
    const masts = poles.map(([x, y]) => slab(x - 3, y - 92, 6, 100, 3, 0.4));
    halo(g, [...shapes.map((s) => s.path), ...roofs, ...masts], 6);
    masts.forEach((p) => cut(g, p, WOOD));
    shapes.forEach((s, i) => {
      cut(g, s.path, mixHex(c.wall, INK, i < 3 ? 0.13 : 0), { drop: 5 });
      bricks(g, s.path, s.x, floor - s.h, s.w, s.h, age, seed + i);
      if (roofs[i]) {
        cut(g, roofs[i]!, c.roof, { drop: 5 });
        flutes(g, s.x - 10, floor - s.h - 1, s.w + 20, 7);
      }
      const lit = Math.max(1, Math.round(s.w / 60));
      for (let j = 0; j < lit; j++) {
        const x = s.x + (s.w * (j + 0.7)) / (lit + 0.4);
        const y = floor - s.h + 74;
        if (i === 4) break;
        cut(g, hole(x, y + 3, 24, 40), c.trim, { drop: 2 });
        cut(g, hole(x, y, 15, 31), '#231a26');
      }
    });
    for (const [x, w, h] of halls) plank(g, x - 8, floor - h - 10, w + 16, 14, seed, c.trim, { drop: 4 });
    cut(g, hole(476, floor, 132, 170), c.trim, { drop: 4 });
    cut(g, hole(476, floor, 104, 150), '#1f1624');
    if (race === 'machines') {
      cut(g, cog(140, floor - 120, 11, 46, 36), mixHex(c.trim, '#7a4a2b', 0.4), { drop: 4 });
      cut(g, round(140, floor - 120, 14), INK);
      cut(g, cog(208, floor - 82, 9, 30, 23), c.trim, { drop: 3 });
      pin(g, 208, floor - 82, 6);
    } else if (race === 'reptiles') {
      for (let i = 0; i < 6; i++) cut(g, poly([[428 + i * 17, floor - 150 + Math.abs(i - 2.5) * 10], [441 + i * 17, floor - 150 + Math.abs(i - 2.5) * 10], [434 + i * 17, floor - 118 + Math.abs(i - 2.5) * 10]]), CREAM, { drop: 2 });
    } else if (race === 'undead') {
      cut(g, round(476, floor - 186, 25, 23), CREAM, { drop: 3 });
      cut(g, slab(464, floor - 172, 24, 13, 4), CREAM);
      for (const dx of [-9, 9]) cut(g, round(476 + dx, floor - 186, 6.5, 7.5), INK);
    } else cut(g, star(476, floor - 188, 5, 20, 9), GOLD, { drop: 3 });
    poles.forEach(([x, y], i) => cloth(flag(x + 4, y - 88, 96 - i * 8, 46)));
    cloth(banner(376, floor - 178, 40, 112));
    pin(g, 380, floor - 180, 3.5);
    pin(g, 412, floor - 180, 3.5);
  });
}

/** Tourelle : un socle rond, un affût, et une arme qui dit ce qu'elle fait. */
export function paintTurret(type: TurretType, age: AgeId): Sheet {
  const c = BY_AGE[age]!;
  const metal = age < 2 ? WOOD : age < 4 ? '#a67a35' : '#6c7580';
  return stage(150, 128, 2, (g, cloth) => {
    const gun: Record<TurretType, Path2D[]> = {
      gunner: [slab(38, 32, 100, 9, 1), slab(38, 45, 100, 9, 2), slab(28, 26, 44, 34, 3, 2)],
      mortar: [snip([[26, 78], [92, 14], [124, 44], [62, 100]], 4, 2)],
      breaker: [slab(26, 38, 116, 13, 5), snip([[132, 30], [147, 44], [132, 59]], 6, 1), slab(34, 28, 50, 34, 7, 2)],
      control: [round(62, 54, 36, 32, 16, 5), slab(90, 44, 40, 20, 8, 1.5)],
    };
    const foot = [round(62, 114, 48, 11), slab(46, 66, 32, 46, 9, 2)];
    halo(g, [...foot, ...gun[type]], 4);
    cut(g, foot[0]!, WOOD, { drop: 2 });
    flutes(g, 22, 113, 80, 6);
    cut(g, foot[1]!, mixHex(c.wall, INK, 0.2), { drop: 3 });
    gun[type].forEach((p, i) => cut(g, p, i ? mixHex(metal, INK, 0.12) : metal, { drop: 3 }));
    if (type === 'mortar') cut(g, round(108, 29, 17, 14), INK);
    if (type === 'control') cut(g, round(128, 54, 5, 10), age >= 4 ? '#57d6ee' : '#7fae3a');
    for (const dx of [-7, 11]) {
      cut(g, round(60 + dx, 44, 7), CREAM);
      cut(g, round(62 + dx, 45, 3), INK);
    }
    cloth(banner(48, 66, 28, 36));
    pin(g, 62, 108, 4);
  });
}

export function paintWall(age: AgeId): Sheet[] {
  const c = BY_AGE[age]!;
  return [105, 148, 190].map((h, i) => stage(104, h, 2, (g, cloth) => {
    if (age === 0 || i === 0) {
      const logs = Array.from({ length: 5 }, (_, j) => {
        const x = 8 + j * 18;
        const y = 10 + chance(5 + i, j) * 16;
        return snip([[x, h - 4], [x, y + 14], [x + 8, y], [x + 16, y + 14], [x + 16, h - 4]], j, 1);
      });
      halo(g, logs, 4);
      logs.forEach((p, j) => cut(g, p, mixHex(c.wall, '#5f3b22', 0.25 + chance(9, j) * 0.3), { drop: 2 }));
      plank(g, 6, h * 0.42, 92, 11, 3, WOOD, { drop: 3 });
    } else {
      const body = slab(12, 24, 80, h - 28, 11 + i, 1.6);
      const teeth = [0, 1, 2].map((j) => slab(10 + j * 31, 6, 22, 24, 20 + j));
      halo(g, [body, ...teeth], 4);
      teeth.forEach((p) => cut(g, p, c.wall, { drop: 2 }));
      cut(g, body, c.wall, { drop: 3 });
      bricks(g, body, 12, 24, 80, h, age, 6 + i);
      if (i === 2) for (let j = 0; j < 4; j++) cut(g, poly([[88, 50 + j * 32], [103, 57 + j * 32], [88, 64 + j * 32]]), c.trim, { drop: 2 });
    }
    cloth(flag(18, h * 0.3, 40, 15));
  }));
}

export function paintTraps(): Sheet[] {
  return Array.from({ length: 6 }, (_, age) => stage(150, 78, 2, (g) => {
    const base = snip([[8, 60], [142, 60], [128, 74], [22, 74]], age, 1);
    const spikes = Array.from({ length: 7 }, (__, i) => poly([[18 + i * 17, 62], [25 + i * 17, 12 + chance(age, i) * 14], [32 + i * 17, 62]]));
    halo(g, [base, ...spikes], 4);
    spikes.forEach((p) => cut(g, p, age >= 5 ? '#57d6ee' : age ? '#7d8590' : '#c9a06a', { drop: 2 }));
    cut(g, base, WOOD, { drop: 2 });
    flutes(g, 22, 66, 106, 7);
  }));
}

/** Tour de guet : trois époques. */
export function paintOutposts(): Sheet[] {
  return [0, 2, 4].map((age) => stage(176, 330, 2, (g, cloth) => {
    const c = BY_AGE[age]!;
    const legs: Path2D[] = age === 0
      ? [bar([42, 324], [58, 168], 11), bar([128, 324], [112, 168], 11), bar([46, 290], [122, 210], 7), bar([124, 290], [48, 210], 7)]
      : [snip([[40, 324], [54, 160], [116, 160], [130, 324]], age, 2)];
    const deck = slab(30, 140, 110, 26, 3, 1.5);
    const mast = slab(82, 6, 7, 140, 5, 0.5);
    halo(g, [...legs, deck, mast], 5);
    cut(g, mast, WOOD);
    legs.forEach((p) => cut(g, p, age === 0 ? WOOD : c.wall, { drop: 4 }));
    if (age) bricks(g, legs[0]!, 40, 160, 90, 164, age as AgeId, 8);
    cut(g, deck, c.trim, { drop: 4 });
    flutes(g, 30, 160, 110, 8);
    const pts: Pt[] = [[34, 140], [66, 140], [98, 140], [130, 140]];
    pts.forEach(([x, y], i) => cut(g, slab(x - 3, y - 20, 14, 24, i), c.trim, { drop: 2 }));
    cloth(flag(90, 10, 78, 58));
  }));
}
