/**
 * L'atelier de découpe : de quoi fabriquer du papier sur un canevas 2D (couches superposées, ombre douce, tranche
 * éclairée, grain). Sert aux pièces que les planches ne fournissent pas, et à remplacer une planche absente.
 * Toutes les cotes sont en px-monde ; l'origine de chaque pièce est son ancre.
 */

export type Pen = CanvasRenderingContext2D;

export const INK = '#1a1126';
export const CREAM = '#fbfaf4';
export const WHITE = '#f3f1eb';
export const YELLOW = '#f9be1b';
export const ORANGE = '#f07a1f';
export const RED = '#d9342b';
export const KRAFT = '#b98a55';
export const LIME = '#a9d02f';
export const GREEN = '#3e9a3e';
export const CYAN = '#35c4e0';
export const BLUE = '#2b7fc4';
export const VIOLET = '#7a4fb0';

/** Hasard reproductible : une pièce a la même forme à chaque lancement. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ───────── Formes ───────── */

export type Pt = readonly [number, number];

export function poly(pts: readonly Pt[], x = 0, y = 0): Path2D {
  const p = new Path2D();
  pts.forEach(([a, b], i) => (i === 0 ? p.moveTo(a + x, b + y) : p.lineTo(a + x, b + y)));
  p.closePath();
  return p;
}

export interface StarShape {
  seed?: number;
  /** Irrégularité des pointes, 0..1. */
  jitter?: number;
  /** Étirement. */
  sx?: number;
  sy?: number;
  turn?: number;
}

/** Étoile à n pointes, coupée aux ciseaux. R = pointe, r = creux. */
export function star(n: number, R: number, r: number, o: StarShape = {}): Path2D {
  const rnd = dice(o.seed ?? 1);
  const pts: Pt[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (o.turn ?? -Math.PI / 2) + (i * Math.PI) / n;
    const d = (i % 2 === 0 ? R : r) * (1 - (o.jitter ?? 0.18) * rnd());
    pts.push([Math.cos(a) * d * (o.sx ?? 1), Math.sin(a) * d * (o.sy ?? 1)]);
  }
  return poly(pts);
}

/** Nuage festonné. */
export function cloud(n: number, R: number, o: { seed?: number; depth?: number; sy?: number; x?: number; y?: number } = {}): Path2D {
  const rnd = dice(o.seed ?? 3);
  const lobes = Array.from({ length: n }, () => 0.82 + 0.3 * rnd());
  const p = new Path2D();
  const steps = n * 12;
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * n;
    const k = Math.floor(t) % n;
    const d = R * (1 - (o.depth ?? 0.24) + (o.depth ?? 0.24) * Math.sin((t % 1) * Math.PI)) * lobes[k]!;
    const a = (i / steps) * Math.PI * 2;
    const x = (o.x ?? 0) + Math.cos(a) * d;
    const y = (o.y ?? 0) + Math.sin(a) * d * (o.sy ?? 1);
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}

export function disc(R: number, x = 0, y = 0, sy = 1): Path2D {
  const p = new Path2D();
  p.ellipse(x, y, R, R * sy, 0, 0, Math.PI * 2);
  return p;
}

/** Bande de papier aux bords un peu irréguliers. */
export function strip(w: number, h: number, seed = 5, x = -w / 2, y = -h / 2): Path2D {
  const rnd = dice(seed);
  const n = Math.max(2, Math.round(w / 14));
  const pts: Pt[] = [];
  for (let i = 0; i <= n; i++) pts.push([x + (w * i) / n, y + (rnd() - 0.5) * h * 0.16]);
  for (let i = n; i >= 0; i--) pts.push([x + (w * i) / n, y + h + (rnd() - 0.5) * h * 0.16]);
  return poly(pts);
}

/** Tracé SVG, pour les silhouettes dessinées à la main. */
export const drawn = (d: string): Path2D => new Path2D(d);

/* ───────── Papier ───────── */

/** Pixels de canevas par px-monde du dessin en cours : les ombres de canevas ignorent l'échelle du pinceau. */
let ratio = 2;
const setRatio = (k: number): void => {
  ratio = k;
};

export interface Cut {
  /** Hauteur de la couche au-dessus de celle du dessous, 0 = posée sur du vide. */
  lift?: number;
  /** Marge blanc cassé. */
  margin?: number;
  marginColor?: string;
}

/** Pose une couche de papier découpé. */
export function cut(g: Pen, path: Path2D, fill: string, o: Cut = {}): void {
  const lift = o.lift ?? 0;
  g.save();
  g.lineJoin = 'round';
  if (lift > 0) {
    g.shadowColor = 'rgba(26, 17, 38, 0.5)';
    g.shadowBlur = lift * 1.5 * ratio;
    g.shadowOffsetY = lift * 0.8 * ratio;
  }
  if (o.margin) {
    g.strokeStyle = g.fillStyle = o.marginColor ?? CREAM;
    g.lineWidth = o.margin * 2;
    g.stroke(path);
    g.shadowColor = 'transparent';
  }
  g.fillStyle = fill;
  g.fill(path);
  g.shadowColor = 'transparent';
  // Tranche du papier : un filet de lumière en haut, un filet d'ombre en bas.
  g.clip(path);
  g.lineWidth = 1.6;
  g.translate(0, 0.7);
  g.strokeStyle = 'rgba(255, 255, 255, 0.34)';
  g.stroke(path);
  g.translate(0, -1.5);
  g.strokeStyle = 'rgba(26, 17, 38, 0.13)';
  g.stroke(path);
  g.restore();
}

/** Étoile d'impact en couches, de la plus grande à la plus petite. */
export function burst(g: Pen, n: number, R: number, colors: readonly string[], o: StarShape & { lift?: number } = {}): void {
  colors.forEach((c, i) => {
    const k = 1 - (i * 0.72) / Math.max(1, colors.length - 0.4);
    const shape = star(n, R * k, R * k * 0.56, { ...o, seed: (o.seed ?? 1) + i, turn: (o.turn ?? -Math.PI / 2) + i * 0.09 });
    cut(g, shape, c, { lift: i === 0 ? 0 : (o.lift ?? R * 0.035) });
  });
}

/** Lettres découpées une à une, posées un peu de travers. (0, 0) = centre du mot. */
export function letters(g: Pen, text: string, font: string, size: number, fill: string, back: string, o: { edge?: number; seed?: number; swing?: number } = {}): number {
  const rnd = dice(o.seed ?? 11);
  const swing = o.swing ?? 1;
  g.save();
  g.font = font;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'center';
  g.lineJoin = 'round';
  const wide = [...text].map((c) => g.measureText(c).width);
  const total = wide.reduce((a, b) => a + b, 0);
  const at: { c: string; x: number; y: number; r: number }[] = [];
  let x = -total / 2;
  [...text].forEach((c, i) => {
    at.push({ c, x: x + wide[i]! / 2, y: size * 0.36 + (rnd() - 0.5) * size * 0.09 * swing, r: (rnd() - 0.5) * 0.16 * swing });
    x += wide[i]!;
  });
  // Le carton du dessous d'abord, d'un seul tenant, puis chaque lettre.
  const each = (paint: (c: string) => void): void => {
    for (const l of at) {
      g.save();
      g.translate(l.x, l.y);
      g.rotate(l.r);
      paint(l.c);
      g.restore();
    }
  };
  g.strokeStyle = g.fillStyle = back;
  g.lineWidth = (o.edge ?? size * 0.12) * 2;
  g.shadowColor = 'rgba(26, 17, 38, 0.5)';
  g.shadowBlur = size * 0.09 * ratio;
  g.shadowOffsetY = size * 0.05 * ratio;
  each((c) => g.strokeText(c, 0, 0));
  g.shadowColor = 'transparent';
  each((c) => g.strokeText(c, 0, 0));
  g.fillStyle = fill;
  each((c) => g.fillText(c, 0, 0));
  g.restore();
  return total;
}

/* ───────── Atlas ───────── */

/** Une pièce : son encombrement autour de l'ancre [gauche, haut, droite, bas] et son dessin. */
export interface Piece {
  box: readonly [number, number, number, number];
  draw(g: Pen): void;
}
/** Pièce centrée. */
export const piece = (w: number, h: number, draw: (g: Pen) => void): Piece => ({ box: [w / 2, h / 2, w / 2, h / 2], draw });
/** Pièce posée sur sa base. */
export const standing = (w: number, h: number, draw: (g: Pen) => void): Piece => ({ box: [w / 2, h, w / 2, 0], draw });

export interface Atlas {
  canvas: HTMLCanvasElement;
  k: number;
  /** [x, y, l, h, ancreX, ancreY], comme dans art.json. */
  frames: [number, number, number, number, number, number][];
}

/** Fibres et grain, posés d'un coup sur tout l'atlas. */
function grain(g: Pen, w: number, h: number): void {
  const n = 160;
  const tile = document.createElement('canvas');
  tile.width = tile.height = n;
  const t = tile.getContext('2d')!;
  const img = t.createImageData(n, n);
  const rnd = dice(77);
  for (let i = 0; i < n * n; i++) {
    const v = rnd() + rnd() - 1;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v > 0 ? 255 : 26;
    img.data[i * 4 + 3] = Math.abs(v) * 27;
  }
  t.putImageData(img, 0, 0);
  for (let i = 0; i < 46; i++) {
    const x = rnd() * n;
    const y = rnd() * n;
    const a = rnd() * Math.PI;
    t.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(26,17,38,0.09)';
    t.beginPath();
    t.moveTo(x, y);
    t.quadraticCurveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5 + 2, x + Math.cos(a) * 10, y + Math.sin(a) * 10);
    t.stroke();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = g.createPattern(tile, 'repeat')!;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
}

/** Range et dessine des pièces dans un seul canevas, k pixels par px-monde. */
export function buildAtlas(pieces: readonly Piece[], k: number, width = 1024): Atlas {
  const GAP = 3;
  const size = pieces.map((p) => [Math.ceil((p.box[0] + p.box[2]) * k), Math.ceil((p.box[1] + p.box[3]) * k)] as const);
  const order = pieces.map((_, i) => i).sort((a, b) => size[b]![1] - size[a]![1]);
  const wide = Math.max(width, ...size.map(([w]) => w + GAP * 2));
  const frames: Atlas['frames'] = [];
  let x = GAP;
  let y = GAP;
  let row = 0;
  for (const i of order) {
    const [w, h] = size[i]!;
    if (x + w + GAP > wide) {
      x = GAP;
      y += row + GAP;
      row = 0;
    }
    const { box } = pieces[i]!;
    frames[i] = [x, y, w, h, box[0] * k, box[1] * k];
    x += w + GAP;
    row = Math.max(row, h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = wide;
  canvas.height = y + row + GAP;
  const g = canvas.getContext('2d')!;
  setRatio(k);
  pieces.forEach((p, i) => {
    const [fx, fy, w, h, ax, ay] = frames[i]!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.save();
    g.beginPath();
    g.rect(fx, fy, w, h);
    g.clip();
    g.setTransform(k, 0, 0, k, fx + ax, fy + ay);
    p.draw(g);
    g.restore();
  });
  grain(g, canvas.width, canvas.height);
  return { canvas, k, frames };
}

/**
 * Recoupe des images déjà peintes en leur laissant la marge claire des marionnettes : sans elle, une flèche de bois se perd
 * sur le sable. `bare` : images laissées telles quelles.
 */
export function withMargin(image: ImageBitmap, k: number, frames: readonly (readonly [number, number, number, number, number, number, ...number[]])[], margin: number, bare: readonly number[]): Atlas {
  return buildAtlas(frames.map(([x, y, w, h, ax, ay], i): Piece => {
    const m = bare.includes(i) ? 0 : margin;
    const put = (g: Pen, from: CanvasImageSource, sx: number, sy: number, dx: number, dy: number): void =>
      g.drawImage(from, sx, sy, w, h, dx - ax / k, dy - ay / k, w / k, h / k);
    return {
      box: [ax / k + m, ay / k + m, (w - ax) / k + m, (h - ay) / k + m],
      draw(g) {
        if (m > 0) {
          const shape = document.createElement('canvas');
          shape.width = w;
          shape.height = h;
          const s = shape.getContext('2d')!;
          s.drawImage(image, x, y, w, h, 0, 0, w, h);
          s.globalCompositeOperation = 'source-in';
          s.fillStyle = CREAM;
          s.fillRect(0, 0, w, h);
          for (let a = 0; a < 6.28; a += Math.PI / 7) put(g, shape, 0, 0, Math.cos(a) * m, Math.sin(a) * m);
        }
        put(g, image, x, y, 0, 0);
      },
    };
  }), k);
}
