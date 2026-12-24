import { effect } from '@preact/signals';
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { audio } from '../audio/index';
import { createRenderer } from '../render/index';
import type { BattleRenderer } from '../render/contracts';
import { Hud } from '../ui/hud/index';
import { t } from '../i18n/index';
import type { SimEvent, SimState } from '../sim/index';
import type { GameSession } from './contracts';
import { settings } from './store';

/** Temps laissé à l'effondrement de la dernière base avant que le rideau tombe. */
const FINALE_MS = 3600;

interface Props {
  session: GameSession;
  /** La partie est finie et le rideau est tombé. */
  onEnd(state: SimState): void;
  /** Le joueur quitte avant la fin. */
  onQuit(): void;
}

/** Musique : celle de l'âge du joueur local ; pour un spectateur, celle de l'âge le plus avancé. */
function musicAge(s: SimState, me: number): SimState['players'][number]['age'] {
  const mine = s.players[me];
  if (mine?.alive) return mine.age;
  return s.players.reduce<SimState['players'][number]['age']>((a, p) => (p.alive && p.controller.kind !== 'horde' && p.age > a ? p.age : a), 0);
}

/** Écran de bataille : assemble la partie, le rendu, le son et l'interface, puis fait tourner la boucle. */
export function MatchScreen({ session, onEnd, onQuit }: Props): JSX.Element {
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<BattleRenderer | null>(null);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState('');

  useEffect(() => {
    let gone = false;
    let frame = 0;
    let slow = 0;
    let renderer: BattleRenderer | null = null;
    const undo: (() => void)[] = [];

    const start = async (): Promise<void> => {
      const r = await createRenderer(stage.current!, settings.peek());
      renderer = r;
      if (gone) return r.destroy();
      await r.load(session.config, session.me, (p) => !gone && setProgress(p));
      // Retour dans une partie déjà commencée : les troupes en jeu ne sont pas celles du premier âge.
      if (!gone && session.state.tick > 0) await r.prepare?.(session.state);
      if (gone) return;
      setView(r);
      undo.push(effect(() => r.setSettings(settings.value)));

      let age = -1;
      let over = false;
      const listen = (state: SimState, events: readonly SimEvent[]): void => {
        r.onTick(state, events);
        audio.onTick(state, events, session.me, r.camera.x, r.camera.span);
        const now = musicAge(state, session.me);
        if (now !== age && state.winner === null) {
          age = now;
          audio.music({ k: 'battle', age: now });
        }
        if (!over && state.winner !== null) {
          over = true;
          window.setTimeout(() => {
            if (gone) return;
            void (r.closeCurtain?.() ?? Promise.resolve()).then(() => !gone && onEnd(session.state));
          }, FINALE_MS);
        }
      };
      undo.push(session.onTick(listen));

      let last = performance.now();
      const loop = (now: number): void => {
        if (gone) return;
        frame = requestAnimationFrame(loop);
        const dt = Math.min(100, now - last);
        last = now;
        session.update(now);
        r.frame(dt, session.alpha);
        audio.update(dt);
      };
      frame = requestAnimationFrame(loop);
      // Fenêtre réduite ou masquée : plus d'images, mais la partie doit continuer, surtout en réseau.
      slow = window.setInterval(() => {
        if (document.hidden) session.update(performance.now());
      }, 50);
      void r.openCurtain?.();
    };
    start().catch((e: unknown) => {
      console.error(e);
      if (!gone) setFailed(e instanceof Error ? e.message : String(e));
    });

    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      clearInterval(slow);
      for (const f of undo) f();
      renderer?.destroy();
    };
  }, [session]);

  return (
    <div class="partie">
      <div ref={stage} class="partie-scene" />
      {view && <Hud session={session} view={view} audio={audio} onQuit={onQuit} />}
      {!view && !failed && (
        <div class="partie-attente" role="status">
          <p>{t('match.loading')}</p>
          <div class="jauge"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        </div>
      )}
      {failed && (
        <div class="partie-attente" role="alert">
          <h2>{t('match.failed')}</h2>
          <p>{failed}</p>
          <button type="button" onClick={onQuit}>{t('common.back')}</button>
        </div>
      )}
    </div>
  );
}
