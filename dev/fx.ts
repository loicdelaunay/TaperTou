import '../src/ui/theme.css';
import { buildAtlas } from '../src/render/fx/paper';
import { allPieces } from '../src/render/fx/pieces';
import { drawSheet, SHEET_NAMES } from '../src/render/fx/fallback';
await Promise.all([document.fonts.load('700 38px "Barlow Semi Condensed"'), document.fonts.load('400 38px Bangers')]);
document.body.style.cssText = 'background:#96a196;overflow:auto;height:auto';
const which = new URLSearchParams(location.search).get('v') ?? 'atlas';
const t = performance.now();
const list = which === 'atlas' ? [buildAtlas(allPieces(), 2, 1536)] : SHEET_NAMES.filter((n) => which.split(',').includes(n)).map((n) => drawSheet(n));
console.warn('ms', (performance.now() - t).toFixed(0), list.map((a) => `${a.canvas.width}x${a.canvas.height}`).join(' '));
for (const a of list) { a.canvas.style.cssText = 'display:block;margin:4px;width:' + (a.canvas.width / 1.35) + 'px'; document.body.append(a.canvas); }
