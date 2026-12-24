/**
 * Relevés faits sur les pixels d'une image de carton : sol, silhouette, drapeaux, fenêtres sombres, teintes lumineuses.
 * Calcul pur, sans DOM ni PixiJS. Les images de base sont lues à demi-résolution : c'est assez précis et quatre fois
 * plus rapide.
 */

/** Pixels RVBA, non prémultipliés. */
export interface Raster {
  readonly data: Uint8ClampedArray;
  readonly w: number;
  readonly h: number;
}

const SOLID = 128;
const luma = (d: Uint8ClampedArray, p: number): number => d[p]! * 0.3 + d[p + 1]! * 0.59 + d[p + 2]! * 0.11;

export interface Bounds {
  left: number;
  right: number;
  top: number;
  /** Ligne du sol : l'image peut contenir une bande vide ou des poussières en dessous. */
  ground: number;
}

/** Cadre utile de l'image. Bornes en pixels, droite et sol exclus. */
export function contentBounds(px: Raster): Bounds {
  const rows = new Int32Array(px.h);
  const cols = new Int32Array(px.w);
  for (let y = 0, p = 3; y < px.h; y++) for (let x = 0; x < px.w; x++, p += 4) {
    if (px.data[p]! < SOLID) continue;
    rows[y]!++;
    cols[x]!++;
  }
  const first = (a: Int32Array, min: number): number => Math.max(0, a.findIndex((n) => n >= min));
  const last = (a: Int32Array, min: number): number => {
    for (let i = a.length - 1; i >= 0; i--) if (a[i]! >= min) return i + 1;
    return a.length;
  };
  return { left: first(cols, 3), right: last(cols, 3), top: first(rows, 2), ground: last(rows, Math.max(3, px.w * 0.1)) };
}

/* ───────── Taches ───────── */

export interface Blob {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
}

/** Taches d'un masque, séparées par du vide. `label` reçoit le numéro (à partir de 1) de la tache de chaque pixel. */
export function blobs(mask: Uint8Array, w: number, h: number, label = new Int32Array(w * h)): Blob[] {
  const out: Blob[] = [];
  const stack: number[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || label[s]) continue;
    const id = out.length + 1;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, area = 0;
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (mask[q] && !label[q]) {
          label[q] = id;
          stack.push(q);
        }
      }
    }
    out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area });
  }
  return out;
}

/** Épaissit un masque de r pixels (carré), en deux passes. */
export function thicken(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const pass = (src: Uint8Array, step: number, count: number, lines: number, jump: number): Uint8Array => {
    const out = new Uint8Array(src.length);
    for (let l = 0; l < lines; l++) {
      let left = -1;
      for (let i = -r; i < count; i++) {
        const ahead = i + r;
        if (ahead < count && src[l * jump + ahead * step]) left = r * 2 + 1;
        if (i >= 0 && left > 0) out[l * jump + i * step] = 1;
        left--;
      }
    }
    return out;
  };
  return pass(pass(mask, 1, w, h, w), w, h, w, 1);
}

/* ───────── Drapeaux ───────── */

export interface Cloth extends Blob {
  /** flag : tenu par une hampe, flotte sur le côté · banner : pend d'une barre. */
  kind: 'flag' | 'banner';
  /** 1 : la hampe est à gauche, le tissu part vers la droite. */
  side: 1 | -1;
}

/**
 * Pièces de tissu d'une image. `cloth` et `body` ont la même taille ; `minArea` écarte les rubans.
 */
export function findCloth(cloth: Raster, body: Raster, minArea: number): Cloth[] {
  const { w, h } = cloth;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = cloth.data[i * 4 + 3]! > 90 ? 1 : 0;
  // Un pli sombre ou une attache coupe parfois un drapeau en deux : on recolle ce qui se touche presque.
  const label = new Int32Array(w * h);
  const groups = blobs(thicken(mask, w, h, 2), w, h, label);
  const out: Cloth[] = [];
  groups.forEach((_, g) => {
    let x0 = w, x1 = -1, y0 = h, y1 = -1, area = 0;
    const b = groups[g]!;
    for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
      const i = y * w + x;
      if (!mask[i] || label[i] !== g + 1) continue;
      area++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (area < minArea) return;
    const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area };
    out.push({ ...box, kind: box.w > box.h * 0.95 ? 'flag' : 'banner', side: poleSide(body, box) });
  });
  return out;
}

/** La hampe est une bande sombre qui continue sous le drapeau, d'un côté ou de l'autre. */
function poleSide(body: Raster, b: Blob): 1 | -1 {
  const count = (from: number, to: number): number => {
    let n = 0;
    for (let y = b.y; y < Math.min(body.h, b.y + b.h * 1.6); y++) for (let x = Math.max(0, from); x < Math.min(body.w, to); x++) {
      const p = (y * body.w + x) * 4;
      if (body.data[p + 3]! >= SOLID && luma(body.data, p) < 165) n++;
    }
    return n;
  };
  const reach = Math.max(4, Math.round(b.w * 0.1));
  return count(b.x + b.w - reach, b.x + b.w + reach) > count(b.x - reach, b.x + reach) * 1.25 ? -1 : 1;
}

/**
 * Bord du tissu côté hampe, ligne par ligne. Les attaches font le tour de la hampe : on les ignore, sinon le drapeau
 * emporterait un bout de bois. La hampe peut être penchée : le bord est la droite qui passe par le haut et le bas du drapeau.
 */
export function poleEdge(mask: Uint8Array, w: number, h: number, side: 1 | -1): (y: number) => number {
  const all: { y: number; x: number }[] = [];
  let far = side === 1 ? w : -1;
  let wide = 0;
  for (let y = 0; y < h; y++) {
    const line = mask.subarray(y * w, (y + 1) * w);
    const first = line.indexOf(1);
    if (first < 0) continue;
    const last = line.lastIndexOf(1);
    const x = side === 1 ? first : last;
    all.push({ y, x });
    far = side === 1 ? Math.min(far, x) : Math.max(far, x);
    wide = Math.max(wide, last - first);
  }
  // Le bas d'un drapeau qui ondule commence loin de la hampe : ces lignes ne disent rien de son bord.
  const rows = all.filter((r) => Math.abs(r.x - far) < wide * 0.24);
  if (rows.length < 6) return () => (side === 1 ? 0 : w);
  const typical = (part: { y: number; x: number }[]): { y: number; x: number } => {
    const xs = part.map((r) => r.x).sort((a, b) => (a - b) * side);
    return { x: xs[Math.floor(xs.length * 0.62)]!, y: part[part.length >> 1]!.y };
  };
  const a = typical(rows.slice(0, rows.length >> 1));
  const b = typical(rows.slice(rows.length >> 1));
  const slope = (b.x - a.x) / Math.max(1, b.y - a.y);
  return (y) => a.x + (y - a.y) * slope;
}

/* ───────── Lumières ───────── */

/**
 * Remplit une fenêtre à partir d'un point posé dedans : tout ce qui touche et reste presque aussi sombre.
 * Renvoie les indices des pixels, ou une liste vide si le point ne tombe pas sur du sombre.
 */
export function floodDark(px: Raster, sx: number, sy: number, reach: number, spread = 34): number[] {
  const { data, w, h } = px;
  let seed = -1;
  let low = 96;
  for (let y = sy - 4; y <= sy + 4; y++) for (let x = sx - 4; x <= sx + 4; x++) {
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const p = (y * w + x) * 4;
    if (data[p + 3]! < SOLID) continue;
    // À égalité, le pixel le plus proche du point donné.
    const l = luma(data, p) + Math.hypot(x - sx, y - sy) * 1.5;
    if (l < low) {
      low = l;
      seed = y * w + x;
    }
  }
  if (seed < 0) return [];
  const limit = Math.min(100, low + spread);
  const seen = new Set<number>([seed]);
  const list = [seed];
  for (let i = 0; i < list.length; i++) {
    const p = list[i]!;
    const x = p % w;
    const y = (p - x) / w;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || Math.abs(nx - sx) > reach || Math.abs(ny - sy) > reach * 1.7) continue;
      const q = ny * w + nx;
      if (seen.has(q) || data[q * 4 + 3]! < SOLID || luma(data, q * 4) > limit) continue;
      seen.add(q);
      list.push(q);
    }
  }
  return list;
}

/**
 * Fenêtres probables d'une image inconnue : petites taches bien plus sombres que leur entourage, plus hautes que larges et
 * bien pleines. Sévère exprès : mieux vaut une fenêtre éteinte qu'une lumière au milieu d'un mur.
 */
export function guessWindows(px: Raster, scale: number): { x: number; y: number }[] {
  const { data, w, h } = px;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3]! >= SOLID && luma(data, i * 4) < 58 ? 1 : 0;
  const world = (n: number): number => n / scale;
  const out: { x: number; y: number }[] = [];
  for (const b of blobs(mask, w, h)) {
    const bw = world(b.w);
    const bh = world(b.h);
    if (bw < 6 || bw > 30 || bh < 10 || bh > 46 || b.h < b.w * 1.15 || b.h > b.w * 3 || b.area < b.w * b.h * 0.7) continue;
    let ring = 0;
    let n = 0;
    for (let x = b.x - 3; x <= b.x + b.w + 2; x++) for (const y of [b.y - 3, b.y + b.h + 2]) {
      if (x < 0 || y < 0 || x >= w || y >= h || data[(y * w + x) * 4 + 3]! < SOLID) continue;
      ring += luma(data, (y * w + x) * 4);
      n++;
    }
    if (n && ring / n > 88) out.push({ x: b.x + (b.w >> 1), y: b.y + (b.h >> 1) });
  }
  return out.slice(0, 14);
}

/** Teinte en degrés, saturation et valeur 0..1. */
export function hsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return [0, 0, max / 255];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / max, max / 255];
}

/** Flou carré en deux passes, sur un seul canal. */
export function soften(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const pass = (a: Float32Array, step: number, count: number, lines: number, jump: number): Float32Array => {
    const out = new Float32Array(a.length);
    const k = 1 / (r * 2 + 1);
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      for (let i = -r; i < count; i++) {
        if (i + r < count) sum += a[l * jump + (i + r) * step]!;
        if (i - r - 1 >= 0) sum -= a[l * jump + (i - r - 1) * step]!;
        if (i >= 0) out[l * jump + i * step] = sum * k;
      }
    }
    return out;
  };
  return pass(pass(src, 1, w, h, w), w, h, w, 1);
}

/** Silhouette grossière : une case par bloc de `cell` pixels, 1 si le bloc est surtout plein. */
export function footprint(px: Raster, cell: number): { cols: number; rows: number; solid: Uint8Array } {
  const cols = Math.ceil(px.w / cell);
  const rows = Math.ceil(px.h / cell);
  const count = new Int32Array(cols * rows);
  for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) {
    if (px.data[(y * px.w + x) * 4 + 3]! >= SOLID) count[Math.floor(y / cell) * cols + Math.floor(x / cell)]!++;
  }
  return { cols, rows, solid: Uint8Array.from(count, (n) => (n > cell * cell * 0.45 ? 1 : 0)) };
}
