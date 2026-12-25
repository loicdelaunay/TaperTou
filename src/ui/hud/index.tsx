import { effect } from '@preact/signals';
import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { GameSession } from '../../app/contracts';
import { drawn, settings, touch } from '../../app/store';
import type { AudioEngine } from '../../audio/contracts';
import type { BattleRenderer } from '../../render/contracts';
import { hideTip } from '../kit/index';
import { Defenses, DefensesDrawer } from './defenses';
import { CutDefs } from './cut';
import { say } from './format';
import { Hints } from './hints';
import { listen } from './input';
import { Inspect } from './inspect';
import { Help, Holding, Options, PauseMenu } from './menus';
import { CURTAIN_MS, HudContext, HudModel, useHud, useLive } from './model';
import { Docked, Stage } from './stage';
import { Feats, Notes, Refused } from './notes';
import { Powers } from './powers';
import { Evolution, TechButton } from './progress';
import { Scores } from './scores';
import { Shop } from './shop';
import { Spectator } from './spectate';
import { Dialog, Objectives, Waves } from './story';
import { Chat, Markers, PingWheel } from './talk';
import { TechTree } from './tech';
import { sweepTip } from './tips';
import { Social, Tools, Top } from './top';
import './hud.css';

export interface HudProps {
  session: GameSession;
  view: BattleRenderer;
  audio: AudioEngine;
  onQuit: () => void;
  /** « Continuer seul » après la perte de l'hôte. Par défaut, la nouvelle partie remplace celle du store. */
  onSession?: (next: GameSession) => void;
}

/** Interface de bataille. À poser par-dessus la scène : seules ses étiquettes arrêtent la souris. */
export function Hud({ session, view, audio, onQuit, onSession }: HudProps): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const hud = useMemo(() => new HudModel(session, view, audio, onQuit, onSession), [session, view, audio]);
  useScale(hud, root);
  useEffect(() => {
    const stops = [hud.mount(), listen(hud, root.current!)];
    return () => {
      for (const stop of stops) stop();
      hideTip();
    };
  }, [hud]);
  return (
    <HudContext.Provider value={hud}>
      <div
        ref={root} class={`hud ${settings.value.quality === 'low' ? 'calm' : ''}`}
        // Un clic ne prend pas le clavier : sinon Espace rappuierait sur le dernier bouton au lieu de revenir à la base.
        onMouseDown={(e) => {
          if (!(e.target as Element).closest('input, .veil')) e.preventDefault();
        }}
      >
        <CutDefs />
        <Layers />
      </div>
    </HudContext.Provider>
  );
}

function Layers(): JSX.Element {
  const hud = useHud();
  const over = useLive((h) => h.state.winner !== null);
  const acting = useLive((h) => h.acting);
  const panel = hud.panel.value;
  useEffect(() => effect(() => {
    void hud.beat.value;
    sweepTip();
  }), [hud]);
  const veiled = panel !== null && panel !== 'tech';
  // Au lever de rideau, les étiquettes entrent une fois la scène visible ; en rejoignant une partie, tout de suite.
  const [entered, enter] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => enter(true), hud.state.tick < 60 ? CURTAIN_MS : 60);
    return () => clearTimeout(t);
  }, [hud]);
  return (
    <>
      <Markers />
      <div class={`hud-play ${over || !entered ? 'over' : ''} ${panel === 'tech' ? 'sewing' : ''} ${hud.tight.value ? 'tight' : ''}`}>
        <Top />
        <div class="col-left"><Meter /><Dialog /><Inspect /></div>
        <div class="col-right"><Waves /><Objectives /><Docked /><Notes /><Feats /></div>
        <Chat />
        <Social />
        {acting ? <footer class="hud-bottom"><Shop />{hud.tight.value ? <DefensesDrawer /> : <Defenses />}<Evolution /><TechButton /><Powers /></footer> : <Spectator />}
        <Hints />
        <Tools />
      </div>
      {!veiled && <Stage />}
      {panel === 'tech' && <TechTree />}
      <PingWheel />
      <Scores />
      <Holding />
      {panel === 'menu' && <PauseMenu />}
      {panel === 'options' && <Options />}
      {panel === 'help' && <Help />}
      <Refused />
    </>
  );
}

/** Pour qui règle sa machine : ce que la bataille dessine vraiment, relevé chaque seconde. */
function Meter(): JSX.Element | null {
  const now = drawn.value;
  if (!settings.value.showFps || !now) return null;
  return <p class="meter">{say('options.fps.now', { n: now.fps, r: Math.round(now.share * 100) })}</p>;
}

/** Largeurs nécessaires à la rangée du bas, en pixels de maquette : normale, puis serrée. */
const WIDE = 1850;
const NARROW = 1600;
/** Intérieur de la plus petite fenêtre du jeu installé, en px. Les textes n'y descendent pas sous leur plancher (voir hud.css). */
const SMALLEST = { w: 1000, h: 600 };
/** Hauteur d'écran, en px, sous laquelle l'interface ne rapetisse plus pour des doigts : sur un téléphone, ils rateraient ses boutons. */
const FINGERS = 540;

/**
 * Taille de l'interface : celle de l'écran et le réglage du joueur, dans la limite de la largeur disponible.
 * La mesure est posée sur la racine de la page, car les infobulles vivent hors de l'interface.
 */
function useScale(hud: HudModel, root: { current: HTMLElement | null }): void {
  const wish = settings.value.uiScale;
  const least = touch.value ? FINGERS : 0;
  useLayoutEffect(() => {
    // La zone sûre de l'écran, pas l'écran : c'est la place que l'interface a vraiment.
    const el = root.current!.querySelector<HTMLElement>('.hud-play')!;
    const page = document.documentElement;
    const fit = (): void => {
      const { clientWidth: w, clientHeight: h } = el;
      if (w === 0 || h === 0) return;
      const want = (Math.max(h, least) / 1080) * wish;
      // Plutôt que de tout rapetisser, on resserre la rangée du bas quand la place manque vraiment.
      const tight = w / WIDE < want * 0.9;
      const u = Math.min(want, w / (tight ? NARROW : WIDE));
      hud.tight.value = tight;
      hud.unit.value = u;
      page.style.setProperty('--u', `${u.toFixed(4)}px`);
      page.style.setProperty('--px', `${Math.min(1, w / SMALLEST.w, h / SMALLEST.h).toFixed(4)}px`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => {
      ro.disconnect();
      page.style.removeProperty('--u');
      page.style.removeProperty('--px');
    };
  }, [hud, wish, least]);
}
