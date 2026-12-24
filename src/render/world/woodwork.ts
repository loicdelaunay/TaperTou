/** Pièces de menuiserie dessinées par le code : rebord et façade de la scène, rideau de secours. */
export const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext('2d')!];
};

/** Tranche de carton ondulé, raccord en largeur : deux feuilles et la cannelure entre elles. */
export function drawEdge(): HTMLCanvasElement {
  const W = 512;
  const H = 58;
  const [cv, g] = canvas(W, H);
  const step = 32;
  // Ombre courte et nette sur la façade.
  g.fillStyle = 'rgb(26 17 38 / 0.55)';
  g.fillRect(0, 40, W, 18);
  g.fillStyle = '#3b2418';
  g.fillRect(0, 8, W, 32);
  const wave = (dy: number): void => {
    g.beginPath();
    for (let x = -8; x <= W + 8; x += 2) g.lineTo(x, 24 + dy + 11 * Math.sin((x / step) * Math.PI * 2));
    g.stroke();
  };
  g.lineWidth = 9;
  g.strokeStyle = '#8a6237';
  wave(1.5);
  g.lineWidth = 6;
  g.strokeStyle = '#c4985f';
  wave(-0.5);
  g.lineWidth = 1.5;
  g.strokeStyle = '#e8cb9b';
  wave(-3);
  // Feuille du dessus, un peu mâchée, et feuille du dessous.
  const sheetAt = (y: number, h: number, light: string, body: string, seed: number): void => {
    const rough = (x: number): number => 0.9 * Math.sin(x * 0.196 + seed) + 0.7 * Math.sin(x * 0.4418 + seed * 2);
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    for (let x = W; x >= 0; x -= 4) g.lineTo(x, y + h + rough((x / W) * 512));
    g.fill();
    g.fillStyle = light;
    g.fillRect(0, y, W, 2.5);
  };
  sheetAt(0, 11, '#efd3a4', '#c89c63', 1);
  sheetAt(36, 7, '#d9b27c', '#a67b48', 4);
  return cv;
}

/** Façade de la scène, si la matière sombre manque. */
export function drawPanel(): HTMLCanvasElement {
  const [cv, g] = canvas(64, 64);
  g.fillStyle = '#211830';
  g.fillRect(0, 0, 64, 64);
  return cv;
}

/** Rideau fermé, si l'image manque : mêmes proportions que la vraie, pour que la découpe tombe juste. */
export function drawCurtain(w: number, h: number): HTMLCanvasElement {
  const [cv, g] = canvas(w, h);
  g.scale(w / 2560, h / 1440);
  g.fillStyle = '#7d1424';
  g.fillRect(0, 0, 2560, 1440);
  for (let x = 90; x < 2480; x += 118) {
    g.fillStyle = '#4d0b18';
    g.fillRect(x + 74, 150, 44, 1150);
    g.fillStyle = '#a3182a';
    g.fillRect(x, 150, 76, 1150);
    g.fillStyle = '#c2323f';
    g.fillRect(x + 8, 150, 24, 1150);
    g.fillStyle = '#e5ab12';
    g.fillRect(x, 1180, 76, 116);
    g.fillStyle = '#ffcf33';
    g.fillRect(x, 1180, 76, 16);
  }
  // Lambrequin en festons
  for (const [x, half] of [[290, 200], [710, 240], [1280, 330], [1850, 240], [2270, 200]] as const) {
    g.fillStyle = '#4d0b18';
    g.beginPath();
    g.ellipse(x + 6, 120, half + 14, 270, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#b0202f';
    g.beginPath();
    g.ellipse(x, 110, half + 10, 265, 0, 0, Math.PI * 2);
    g.fill();
  }
  // Arche, montants, plancher
  g.fillStyle = '#c89c63';
  g.fillRect(0, 0, 2560, 130);
  g.fillRect(0, 0, 110, 1330);
  g.fillRect(2450, 0, 110, 1330);
  g.fillStyle = '#e8cb9b';
  g.fillRect(0, 118, 2560, 12);
  g.fillRect(96, 130, 12, 1200);
  g.fillRect(2452, 130, 12, 1200);
  g.fillStyle = '#7a4a2b';
  g.fillRect(0, 1304, 2560, 136);
  g.fillStyle = '#5d371f';
  for (let x = 0; x < 2560; x += 160) g.fillRect(x, 1304, 5, 136);
  g.fillRect(0, 1368, 2560, 10);
  return cv;
}

/** Écriteau de fin : lettres de carton jaune sur une planche sombre, pendue à deux ficelles. */
export function drawSign(word: string): HTMLCanvasElement {
  const font = '400 300px "Protest Strike", "Barlow Semi Condensed", sans-serif';
  const [probe, m] = canvas(8, 8);
  m.font = font;
  const letters = [...word];
  const gap = 10;
  const widths = letters.map((c) => m.measureText(c).width);
  const tall = m.measureText(word).actualBoundingBoxAscent;
  probe.width = 0;
  const text = widths.reduce((a, b) => a + b, 0) + gap * (letters.length - 1);
  const rope = 330;
  const [bw, bh] = [text + 170, 350];
  const [cv, g] = canvas(Math.ceil(bw + 60), rope + bh + 50);
  const x0 = 30;
  // Ficelles
  for (const x of [x0 + bw * 0.16, x0 + bw * 0.84]) {
    g.strokeStyle = 'rgb(26 17 38 / 0.35)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(x + 8, 0);
    g.lineTo(x + 8, rope + 26);
    g.stroke();
    g.strokeStyle = '#d9c39a';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, rope + 26);
    g.stroke();
  }
  // Planche coupée un peu de travers : ombre, marge claire, carton sombre
  const plank = (dx: number, dy: number, grow: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x0 + 6 - grow + dx, rope + 8 - grow + dy);
    g.lineTo(x0 + bw * 0.5 + dx, rope - 3 - grow + dy);
    g.lineTo(x0 + bw - 4 + grow + dx, rope + 5 - grow + dy);
    g.lineTo(x0 + bw + 3 + grow + dx, rope + bh - 10 + grow + dy);
    g.lineTo(x0 + bw * 0.45 + dx, rope + bh + 3 + grow + dy);
    g.lineTo(x0 - 2 - grow + dx, rope + bh - 6 + grow + dy);
    g.closePath();
    g.fill();
  };
  plank(12, 16, 9, 'rgb(26 17 38 / 0.42)');
  plank(0, 0, 9, '#fbfaf4');
  plank(0, 0, 0, '#2d2140');
  for (const x of [x0 + bw * 0.16, x0 + bw * 0.84]) {
    g.fillStyle = '#e5ab12';
    g.beginPath();
    g.arc(x, rope + 26, 11, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffe9a6';
    g.beginPath();
    g.arc(x - 3, rope + 23, 4, 0, Math.PI * 2);
    g.fill();
  }
  // Chaque lettre est collée à part, un peu penchée
  g.font = font;
  g.lineJoin = 'round';
  let x = x0 + (bw - text) / 2;
  letters.forEach((c, i) => {
    const w = widths[i]!;
    g.save();
    g.translate(x + w / 2, rope + (bh + tall) / 2 + (i % 2 ? 9 : -5));
    g.rotate((i % 2 ? 1 : -1) * 0.035);
    g.fillStyle = 'rgb(0 0 0 / 0.4)';
    g.fillText(c, -w / 2 + 8, 11);
    g.strokeStyle = '#fbfaf4';
    g.lineWidth = 18;
    g.strokeText(c, -w / 2, 0);
    g.fillStyle = '#ffcf33';
    g.fillText(c, -w / 2, 0);
    g.restore();
    x += w + gap;
  });
  return cv;
}
