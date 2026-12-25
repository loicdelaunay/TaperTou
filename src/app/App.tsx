import { effect } from '@preact/signals';
import type { JSX } from 'preact';
import { useEffect } from 'preact/hooks';
import { audio } from '../audio/index';
import { type MatchConfig, type SimState } from '../sim/index';
import { hideTip, TipLayer, uiSound } from '../ui/kit/index';
import { watchZone } from '../ui/kit/zone';
import { actions } from '../ui/menus/actions';
import { Menus, TurnDevice, UpdateBanner } from '../ui/menus/index';
import { loadManifests } from './assets';
import { settleInApp, settleInBrowser, upright } from './browser';
import type { GameSession } from './contracts';
import { LocalSession } from './local-session';
import { MatchScreen } from './match';
import { featOf, settleMatch } from './profile';
import { patchSettings, profile, result, route, session, settings, update } from './store';

function enter(s: GameSession): void {
  hideTip();
  result.value = null;
  session.value = s;
  route.value = { k: 'match' };
}

/** Range la partie dans le profil et quitte la bataille pour cet écran. */
function close(state: SimState, next: 'end' | 'menu'): void {
  const s = session.peek();
  if (!s) return;
  const settled = settleMatch(profile.peek(), state, s.me);
  profile.value = settled.profile;
  result.value = settled.result;
  s.leave();
  session.value = null;
  route.value = { k: next };
}

/** En réseau, on reste dans le salon : l'hôte y ramène tout le monde après l'écran de fin. */
const finish = (state: SimState): void => close(state, 'end');

function quit(): void {
  const s = session.peek();
  if (!s) return;
  // Base tombée avant celles des alliés, ou vagues déjà repoussées : la partie compte, autant montrer ce qu'elle rapporte.
  // En réseau, partir ferme aussi le salon : l'écran de fin n'aurait plus personne à qui parler.
  close(s.state, s.kind === 'local' && featOf(s.state, s.me) ? 'end' : 'menu');
}

Object.assign(actions, {
  startMatch: (config: MatchConfig, me: number) => enter(new LocalSession(config, me)),
  joinMatch: enter,
});

/** Réglages appliqués en continu à la page, au son et à la fenêtre. */
function followSettings(): void {
  uiSound.play = (id) => audio.ui(id);
  effect(() => {
    const s = settings.value;
    audio.setSettings(s);
    document.documentElement.lang = s.lang;
    document.documentElement.style.setProperty('--ui', String(s.uiScale));
  });
  effect(() => {
    const r = route.value.k;
    if (r === 'menu' || r === 'profile' || r === 'options' || r === 'credits' || r === 'campaign') audio.music({ k: 'menu' });
    else if (r === 'skirmish' || r === 'mission' || r === 'lobby' || r === 'browse' || r === 'survival') audio.music({ k: 'lobby' });
    else if (r === 'end') audio.music({ k: result.value?.won === false ? 'defeat' : 'victory' });
  });

  const native = window.tapertou;
  if (native?.platform === 'desktop') {
    let asked: boolean | null = null;
    effect(() => {
      const on = settings.value.fullscreen;
      if (on !== asked) native.window.setFullscreen(on);
      asked = on;
    });
    // F11 et Alt+Entrée passent par Electron : la case des options doit suivre.
    native.window.onFullscreen?.((on) => {
      asked = on;
      if (settings.peek().fullscreen !== on) patchSettings({ fullscreen: on });
    });
  } else if (native) settleInApp();
  else settleInBrowser();

  // Les navigateurs exigent un geste avant le premier son ; Electron l'autorise dès le lancement. Un doigt ne compte qu'une fois
  // levé, et un appel téléphonique peut recouper le son : on redemande à chaque geste, sans effet si tout va bien.
  const unlock = (): void => void audio.unlock().catch(() => {});
  if (native) unlock();
  // Onglet caché, téléphone rangé : la musique jouerait encore au fond d'une poche.
  if (native?.platform !== 'desktop') document.addEventListener('visibilitychange', () => audio.hush?.(document.hidden));
  for (const e of ['pointerdown', 'pointerup', 'keydown'] as const) window.addEventListener(e, unlock);

  // Hors bataille, personne d'autre ne fait avancer le mixeur.
  window.setInterval(() => route.peek().k !== 'match' && audio.update(100), 100);
}

/** Une police ne se charge que quand un texte s'en sert : sans cela, les titres s'écriraient un instant dans une autre. */
async function loadFonts(): Promise<void> {
  const wanted = ["400 1em 'Protest Strike'", "400 1em 'Bangers'", "500 1em 'Barlow Semi Condensed'", "600 1em 'Barlow Semi Condensed'", "700 1em 'Barlow Semi Condensed'"];
  const late = new Promise((r) => setTimeout(r, 3000));
  await Promise.race([Promise.allSettled(wanted.map((f) => document.fonts?.load(f))), late]);
}

async function boot(): Promise<void> {
  watchZone();
  followSettings();
  await Promise.all([loadManifests(), loadFonts()]);
  route.value = { k: 'menu' };
  void lookForUpdate();
  // Pas de réseau au lancement : on redemande dès qu'il revient.
  window.addEventListener('online', () => void lookForUpdate());
}

/** Une annonce déjà faite, même écartée, n'est pas répétée. */
async function lookForUpdate(): Promise<void> {
  if (update.peek().k !== 'none') return;
  const info = await window.tapertou?.updater.check().catch(() => null);
  if (info && update.peek().k === 'none') update.value = { k: 'offer', info };
}

let booted = false;

export function App(): JSX.Element {
  useEffect(() => {
    if (booted) return;
    booted = true;
    void boot();
  }, []);
  const s = session.value;
  return (
    <>
      {route.value.k === 'match' && s ? <MatchScreen key={s.config.seed} session={s} onEnd={finish} onQuit={quit} /> : <Menus />}
      <UpdateBanner />
      <TipLayer />
      {upright.value && <TurnDevice />}
    </>
  );
}
