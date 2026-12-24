/**
 * Papier découpé dessiné au canevas, pour les accessoires qu'aucune planche ne fournit (échafaudage, consoles, mine...)
 * et pour les doublures des images absentes. Cotes en px-monde, y vers le bas.
 */
export type Pen = CanvasRenderingContext2D;
export type Pt = readonly [number, number];

export const INK = '#1a1126';
export const CREAM = '#f3ecdc';
export const KRAFT = '#c79b62';
export const WOOD = '#8a5a34';
export const WOOD_DARK = '#5f3b22';
export const GOLD = '#ffc52e';

/** Hasard reproductible, 0..1. */
export function dice(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hasard sans mémoire : toujours la même valeur pour un même indice. */
export function chance(seed: number, i: number): number {
  let t = (Math.imul(seed + 1, 374761393) ^ Math.imul(i + 1, 668265263)) >>> 0;
  t = Math.imul(t ^ (t >>> 13), 1274126177) >>> 0;
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}

export const mixHex = (a: string, b: string, t: number): string => {
  const p = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
};

/* ───────── Formes ───────── */

export function poly(pts: readonly Pt[]): Path2D {
  const p = new Path2D();
  pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  p.closePath();
  return p;
}

/** Contour coupé aux ciseaux : de petites facettes le long de chaque côté. */
export function snip(pts: readonly Pt[], seed: number, amp = 1, step = 26): Path2D {
  const rnd = dice(seed);
  const out: Pt[] = [];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push([a[0] + (b[0] - a[0]) * t + (rnd() - 0.5) * 2 * amp, a[1] + (b[1] - a[1]) * t + (rnd() - 0.5) * 2 * amp]);
    }
  });
  return poly(out);
}

export const slab = (x: number, y: number, w: number, h: number, seed = 1, amp = 0.8): Path2D =>
  snip([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], seed, amp);

/** Barre entre deux points. */
export function bar(a: Pt, b: Pt, thick: number, seed = 1): Path2D {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = (-(b[1] - a[1]) / l) * thick * 0.5;
  const ny = ((b[0] - a[0]) / l) * thick * 0.5;
  return snip([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]], seed, 0.5, 40);
}

/** Rond à facettes. */
export function round(x: number, y: number, rx: number, ry = rx, n = 18, seed = 3, amp = 0.02): Path2D {
  const rnd = dice(seed);
  return poly(Array.from({ length: n }, (_, i): Pt => {
    const a = (i / n) * Math.PI * 2;
    const k = 1 + (rnd() - 0.5) * 2 * amp;
    return [x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k];
  }));
}

export function star(x: number, y: number, n: number, R: number, r: number, turn = -Math.PI / 2): Path2D {
  return poly(Array.from({ length: n * 2 }, (_, i): Pt => {
    const a = turn + (i * Math.PI) / n;
    const d = i % 2 ? r : R;
    return [x + Math.cos(a) * d, y + Math.sin(a) * d];
  }));
}

/** Roue dentée pleine. */
export function cog(x: number, y: number, n: number, R: number, r: number): Path2D {
  return poly(Array.from({ length: n * 4 }, (_, i): Pt => {
    const a = ((i + 0.5) / (n * 4)) * Math.PI * 2;
    const d = i % 4 < 2 ? R : r;
    return [x + Math.cos(a) * d, y + Math.sin(a) * d];
  }));
}

/* ───────── Papier ───────── */

export interface Cut {
  /** Marge blanc cassé autour de la forme. */
  margin?: number;
  /** Décalage de l'ombre nette sur la couche du dessous. */
  drop?: number;
}

/** Pose une feuille de papier découpé : ombre nette, marge, aplat, tranche éclairée d'en haut. */
export function cut(g: Pen, path: Path2D, fill: string | CanvasGradient, o: Cut = {}): void {
  g.save();
  g.lineJoin = 'round';
  if (o.drop) {
    g.save();
    g.translate(o.drop * 0.7, o.drop);
    g.fillStyle = g.strokeStyle = 'rgba(26, 17, 38, 0.34)';
    g.fill(path);
    if (o.margin) {
      g.lineWidth = o.margin * 2;
      g.stroke(path);
    }
    g.restore();
  }
  if (o.margin) {
    g.fillStyle = g.strokeStyle = CREAM;
    g.lineWidth = o.margin * 2;
    g.stroke(path);
  }
  g.fillStyle = fill;
  g.fill(path);
  g.clip(path);
  g.lineWidth = 1.8;
  g.translate(0, 0.9);
  g.strokeStyle = 'rgba(255, 250, 235, 0.42)';
  g.stroke(path);
  g.translate(0, -1.9);
  g.strokeStyle = 'rgba(26, 17, 38, 0.24)';
  g.stroke(path);
  g.restore();
}

/** Silhouette crème sous un assemblage : la marge des figurines découpées. */
export function halo(g: Pen, paths: readonly Path2D[], margin: number): void {
  g.save();
  g.lineJoin = 'round';
  g.fillStyle = g.strokeStyle = CREAM;
  g.lineWidth = margin * 2;
  for (const p of paths) {
    g.stroke(p);
    g.fill(p);
  }
  g.restore();
}

/** Veines du bois le long d'un rectangle. */
function veins(g: Pen, path: Path2D, x: number, y: number, w: number, h: number, seed: number): void {
  const rnd = dice(seed);
  const along = w > h;
  g.save();
  g.clip(path);
  g.strokeStyle = 'rgba(38, 20, 12, 0.3)';
  g.lineWidth = 0.9;
  const n = Math.max(2, Math.round((along ? h : w) / 4));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.3 + rnd() * 0.5) / n;
    g.beginPath();
    if (along) {
      g.moveTo(x, y + h * t);
      g.bezierCurveTo(x + w * 0.3, y + h * t + (rnd() - 0.5) * 4, x + w * 0.7, y + h * t + (rnd() - 0.5) * 4, x + w, y + h * t);
    } else {
      g.moveTo(x + w * t, y);
      g.bezierCurveTo(x + w * t + (rnd() - 0.5) * 4, y + h * 0.3, x + w * t + (rnd() - 0.5) * 4, y + h * 0.7, x + w * t, y + h);
    }
    g.stroke();
  }
  g.restore();
}

export function plank(g: Pen, x: number, y: number, w: number, h: number, seed: number, color = WOOD, o: Cut = {}): void {
  const p = slab(x, y, w, h, seed, 1);
  cut(g, p, color, o);
  veins(g, p, x, y, w, h, seed);
}

/** Tranche de carton ondulé, comme sur les plateformes des images. */
export function flutes(g: Pen, x: number, y: number, w: number, h: number): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.fillStyle = '#6d4a28';
  g.fillRect(x, y, w, h);
  g.strokeStyle = '#d9b27c';
  g.lineWidth = Math.max(1.2, h * 0.2);
  g.beginPath();
  const step = h * 0.95;
  for (let i = 0; i <= w / step + 1; i++) {
    const px = x + i * step;
    if (i) g.lineTo(px, i % 2 ? y + h * 0.86 : y + h * 0.14);
    else g.moveTo(px, y + h * 0.14);
  }
  g.stroke();
  g.restore();
}

/** Attache parisienne. */
export function pin(g: Pen, x: number, y: number, r = 3): void {
  g.fillStyle = 'rgba(26, 17, 38, 0.4)';
  g.beginPath();
  g.arc(x + r * 0.3, y + r * 0.45, r, 0, 7);
  g.fill();
  g.fillStyle = '#c99a3a';
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
  g.fillStyle = 'rgba(255, 244, 200, 0.75)';
  g.beginPath();
  g.arc(x - r * 0.3, y - r * 0.35, r * 0.4, 0, 7);
  g.fill();
}

/** Corde torsadée le long d'une ligne brisée. */
export function rope(g: Pen, pts: readonly Pt[], thick = 3): void {
  g.save();
  g.lineCap = g.lineJoin = 'round';
  const path = new Path2D();
  pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  g.strokeStyle = '#6b4a26';
  g.lineWidth = thick + 1.4;
  g.stroke(path);
  g.strokeStyle = '#d2ab6e';
  g.lineWidth = thick;
  g.stroke(path);
  g.strokeStyle = 'rgba(90, 58, 26, 0.75)';
  g.lineWidth = thick;
  g.setLineDash([1.1, 2.6]);
  g.stroke(path);
  g.restore();
}

/** Grain et fibres sur tout ce qui est déjà peint. */
export function grain(g: Pen, w: number, h: number): void {
  const n = 180;
  const tile = document.createElement('canvas');
  tile.width = tile.height = n;
  const t = tile.getContext('2d')!;
  const img = t.createImageData(n, n);
  const rnd = dice(77);
  for (let i = 0; i < n * n; i++) {
    const v = rnd() + rnd() - 1;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v > 0 ? 255 : 26;
    img.data[i * 4 + 3] = Math.abs(v) * 34;
  }
  t.putImageData(img, 0, 0);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = g.createPattern(tile, 'repeat')!;
  g.fillRect(0, 0, w, h);
  g.restore();
}

export function canvas(w: number, h: number, reading = false): { canvas: HTMLCanvasElement; g: Pen } {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return { canvas: c, g: c.getContext('2d', reading ? { willReadFrequently: true } : undefined)! };
}

/* ───────── Rangement ───────── */

export interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Range des rectangles par étagères, avec une marge vide autour de chacun. */
export function shelve(sizes: readonly (readonly [number, number])[], width: number, gap: number): { slots: Slot[]; height: number } {
  const slots: Slot[] = [];
  let x = gap;
  let y = gap;
  let row = 0;
  for (const i of sizes.map((_, k) => k).sort((a, b) => sizes[b]![1] - sizes[a]![1])) {
    const [w, h] = sizes[i]!;
    if (x + w + gap > width && x > gap) {
      x = gap;
      y += row + gap;
      row = 0;
    }
    slots[i] = { x, y, w, h };
    x += w + gap;
    row = Math.max(row, h);
  }
  return { slots, height: y + row + gap };
}
