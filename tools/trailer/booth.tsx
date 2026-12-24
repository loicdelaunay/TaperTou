/**
 * Régie des plans joués dans la vraie application : film.mjs y importe ce module. La partie est jouée d'avance jusqu'à la
 * première image, puis chaque ordre et chaque bruit d'interface est noté pour que le son du plan se rejoue à l'identique.
 */
import { render } from 'preact';
import { LocalSession } from '../../src/app/local-session';
import { profile, settings } from '../../src/app/store';
import { audio } from '../../src/audio/index';
import type { PlayerCommand } from '../../src/sim/index';
import { actions } from '../../src/ui/menus/actions';
import { Captions, Pointer } from './captions';
import { SHOTS } from './shots';
import { Take, type Shot } from './take';

let shot: Shot;
let session: LocalSession;
let from = 0;
const orders: { tick: number; cmd: PlayerCommand }[] = [];
const clicks: { tick: number; id: string }[] = [];
let overlay: HTMLElement;

export function open(id: string): void {
  shot = SHOTS.find((s) => s.id === id)!;
  settings.value = { ...settings.value, quality: 'high', gore: 2, healthBars: shot.bars ?? 'hurt' };
  // Un habitué : plus de conseils de première partie.
  profile.value = { ...profile.value, tutorialDone: true, stats: { ...profile.value.stats, games: 99 } };
  const take = new Take(shot);
  while (take.ahead > 0) take.next();
  session = new LocalSession(take.state.config, 0, take.state);
  session.paused = true;
  from = take.state.tick;
  const send = session.send.bind(session);
  session.send = (cmd) => {
    orders.push({ tick: session.state.tick - from, cmd });
    send(cmd);
  };
  const ui = audio.ui.bind(audio);
  audio.ui = (name) => {
    clicks.push({ tick: session.state.tick - from, id: name });
    ui(name);
  };
  actions.joinMatch(session);
  overlay = document.createElement('div');
  overlay.id = 'cartons';
  document.body.append(overlay);
}

export const roll = (): void => {
  session.paused = false;
};
export const log = (): { orders: typeof orders; clicks: typeof clicks } => ({ orders, clicks });

const seen = new WeakMap<Animation, number>();
/** Une image : cartons, pointeur, et animations CSS avancées à la main de dt millisecondes. */
export function draw(t: number, dt: number, x: number, y: number, pressed: boolean): void {
  for (const a of document.getAnimations()) {
    const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
    const now = (seen.get(a) ?? 0) + dt;
    seen.set(a, now);
    if (now >= end) a.finish();
    else a.currentTime = now;
  }
  const { crop, captions = [] } = shot;
  render(
    <>
      {/* Les cartons se placent dans la portion filmée, le pointeur sur l'écran entier. */}
      <div style={crop ? { position: 'absolute', left: `${crop.x}px`, top: `${crop.y}px`, width: '1920px', height: '1080px', transform: `scale(${crop.w / 1920})`, transformOrigin: '0 0' } : {}}>
        <Captions list={captions} t={t} />
      </div>
      <Pointer x={x} y={y} pressed={pressed} />
    </>, overlay,
  );
}
