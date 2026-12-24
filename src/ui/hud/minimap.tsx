import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { effect } from '@preact/signals';
import { LANE_DEPTH, POWERS, getUnit } from '../../sim/index';
import { learn } from './advice';
import { U } from './bits';
import { Cut } from './cut';
import { isPortal, underField } from './foes';
import { say } from './format';
import { type HudModel, useHud, useShaken } from './model';

/** Le couloir entier sur une bande de papier. Clic ou glisser : la vue s'y déplace ; en visée, le clic lance le pouvoir. */

const W = 560;
const H = 38;
/** Marge intérieure de la bande, pour que rien ne touche le bord découpé. */
const PAD = 10;

export function Minimap(): JSX.Element {
  const hud = useHud();
  const box = useShaken<HTMLDivElement>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const eye = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const stop = effect(() => {
      void hud.beat.value;
      void hud.markers.value;
      if (hud.aim.value !== null) void hud.aimX.value;
      if (canvas.current) paint(canvas.current, hud, hud.unit.value);
    });
    // Le cadre de la vue suit la caméra image par image, sans redessiner la carte.
    let frame = 0;
    let was = '';
    const follow = (): void => {
      frame = requestAnimationFrame(follow);
      const { x, span } = hud.view.camera;
      const all = hud.state.width;
      const a = Math.max(0, (x - span / 2) / all);
      const b = Math.min(1, (x + span / 2) / all);
      const now = `${(a * 100).toFixed(2)}|${((b - a) * 100).toFixed(2)}`;
      if (now === was || !eye.current) return;
      was = now;
      eye.current.style.left = `${a * 100}%`;
      eye.current.style.width = `${(b - a) * 100}%`;
    };
    frame = requestAnimationFrame(follow);
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [hud]);

  const at = (e: PointerEvent): number => {
    const r = canvas.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * hud.state.width;
  };
  return (
    <div
      ref={box} class="minimap on" style={{ width: U(W), height: U(H) }} role="slider" aria-label={say('hud.map.title')}
      aria-valuenow={0} aria-valuemin={0} aria-valuemax={100}
      onPointerDown={(e) => {
        const x = at(e);
        if (e.altKey && hud.me >= 0) {
          hud.wheel.value = { sx: e.clientX, sy: e.clientY, x };
          return;
        }
        if (e.button !== 0) return;
        if (hud.aim.value !== null) return hud.cast(x);
        e.currentTarget.setPointerCapture(e.pointerId);
        hud.view.camera.moveTo(x, true);
        learn('camera');
      }}
      onPointerMove={(e) => {
        if (hud.aim.value !== null) hud.aimAt(at(e));
        else if (e.currentTarget.hasPointerCapture(e.pointerId)) hud.view.camera.moveTo(at(e), true);
      }}
    >
      <Cut w={W} h={H} seed={531} fill="#cfae7c" skew={3} shadow={3} />
      <div class="map-area" style={{ inset: `0 ${U(PAD)}` }}>
        <canvas ref={canvas} />
        <span ref={eye} class="map-eye" />
      </div>
    </div>
  );
}

const INK = '#1a1126';

function paint(cv: HTMLCanvasElement, hud: HudModel, u: number): void {
  const k = u * Math.min(2, devicePixelRatio || 1);
  const w = Math.round((W - 2 * PAD) * k);
  const h = Math.round(H * k);
  if (cv.width !== w || cv.height !== h) {
    cv.width = w;
    cv.height = h;
  }
  const g = cv.getContext('2d');
  if (!g) return;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, W, H);
  const s = hud.state;
  const X = (x: number): number => (x / s.width) * (W - 2 * PAD);
  // Le chemin
  g.fillStyle = 'rgb(122 74 43 / 0.35)';
  g.fillRect(0, 12, W, 17);

  // Zones au sol et pouvoirs qui tombent
  for (const z of s.zones) disc(g, X(z.x), 20, X(z.r), z.kind === 'supply' ? 'rgb(59 156 54 / 0.4)' : z.kind === 'burn' ? 'rgb(242 71 31 / 0.4)' : 'rgb(60 120 30 / 0.45)');
  for (const e of s.scheduled) if (e.k !== 'rise' && e.k !== 'shot') disc(g, X(e.x), 20, Math.max(3, X(e.r)), 'rgb(242 71 31 / 0.5)');

  // Avant-postes : un drapeau à la couleur du camp
  for (const o of s.outposts) {
    const x = X(o.x);
    g.fillStyle = INK;
    g.fillRect(x - 1, 4, 2, 27);
    const team = o.owner >= 0 ? s.players.find((p) => p.team === o.owner) : undefined;
    g.fillStyle = team ? hud.color(team.id) : '#fbfaf4';
    g.strokeStyle = INK;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + 1, 4.5);
    g.lineTo(x + 13, 8.5);
    g.lineTo(x + 1, 12.5);
    g.closePath();
    g.fill();
    g.stroke();
  }

  // Bases : de petites maisons, écroulées une fois tombées
  for (const p of s.players) {
    const x = X(p.base.x);
    g.fillStyle = p.alive ? hud.color(p.id) : '#6b6076';
    g.strokeStyle = INK;
    g.lineWidth = 1.6;
    g.beginPath();
    if (!p.alive) {
      g.moveTo(x - 9, 29);
      g.lineTo(x - 4, 23);
      g.lineTo(x + 1, 26);
      g.lineTo(x + 5, 22);
      g.lineTo(x + 9, 29);
    } else if (isPortal(p)) g.ellipse(x, 18, 5.5, 11, 0, 0, Math.PI * 2);
    else {
      g.moveTo(x - 9, 29);
      g.lineTo(x - 9, 14);
      g.lineTo(x, 6);
      g.lineTo(x + 9, 14);
      g.lineTo(x + 9, 29);
    }
    g.closePath();
    g.fill();
    g.stroke();
    if (underField(p)) {
      g.strokeStyle = '#d8f6ff';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, 29, 17, Math.PI, 0);
      g.stroke();
    }
  }

  // Troupes : têtes d'épingle rondes chez nous, pointues en face, plus grosses pour les gros
  for (const pass of [0, 1]) {
    for (const m of s.units) {
      const big = m.boss ? 5.5 : getUnit(m.def).pop >= 4 ? 4.2 : 2.3;
      const r = big + (pass === 0 ? 1.1 : 0);
      const x = X(m.x);
      const y = 14 + (m.y / LANE_DEPTH) * 13;
      g.fillStyle = pass === 0 ? INK : hud.color(m.owner);
      g.beginPath();
      if (m.team === hud.side) g.arc(x, y, r, 0, Math.PI * 2);
      else {
        const d = r * 1.35;
        g.moveTo(x, y - d);
        g.lineTo(x + d, y);
        g.lineTo(x, y + d);
        g.lineTo(x - d, y);
      }
      g.fill();
    }
  }

  // Signaux des joueurs
  for (const m of hud.markers.value) {
    const t = 1 - (m.until - hud.now) / 5000;
    const r = 5 + ((t * 5) % 1) * 11;
    g.strokeStyle = hud.color(m.player);
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(X(m.x), 19, r, 0, Math.PI * 2);
    g.stroke();
  }
  // Visée en cours : la bande jaunit, et la zone touchée se découpe dessus. On vise ainsi juste, même hors champ.
  const slot = hud.aim.value;
  if (slot !== null) {
    g.fillStyle = 'rgb(255 207 51 / 0.25)';
    g.fillRect(0, 0, W, H);
    const { radius } = POWERS[hud.player.race][slot];
    const [a, b] = [X(hud.aimX.value - radius), X(hud.aimX.value + radius)];
    g.globalAlpha = 0.5;
    g.fillStyle = hud.color(hud.me);
    g.fillRect(a, 0, b - a, H);
    g.globalAlpha = 1;
    g.fillStyle = INK;
    for (const x of [a, b]) g.fillRect(x - 1, 0, 2, H);
  }
}

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, r, Math.min(r, 13), 0, 0, Math.PI * 2);
  g.fill();
}
