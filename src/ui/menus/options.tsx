import type { ComponentChildren, CSSProperties, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { Settings } from '../../app/contracts';
import { DEFAULT_SETTINGS, patchSettings, route, settings } from '../../app/store';
import { ONLINE_SERVER, parseServer } from '../../net/index';
import { Btn, Paper, Sprite } from './paper';
import { Puppet, preloadPuppet } from './puppet';
import { Scenery } from './scenery';
import { tr } from './text';
import { Choice, Field, Header, Screen, Slider, Switch } from './widgets';
import { useBack } from './keys';

/** La régie : les réglages à gauche, et une vraie baffe à droite pour voir ce qu'ils changent. */
export function Options(): JSX.Element {
  useBack(() => {
    route.value = { k: 'menu' };
  });
  const s = settings.value;
  const pct = (n: number): string => tr('options.pct', { n: Math.round(n * 100) });
  return (
    <Screen name="regie" label={tr('home.options')}>
      <Header title={tr('home.options')}>
        <Btn onClick={() => patchSettings({ ...DEFAULT_SETTINGS, lang: s.lang, fullscreen: s.fullscreen, server: s.server })}>{tr('options.reset')}</Btn>
        <Btn onClick={() => (route.value = { k: 'credits' })}>{tr('options.credits')}</Btn>
      </Header>
      <div class="m-pupitre">
        <Paper sheet="kraft" seed={321} skew={6} class="m-etale">
          <Group title={tr('options.display')}>
            <Row label={tr('options.lang')}>
              <Choice<Settings['lang']> label={tr('options.lang')} value={s.lang} onPick={(lang) => patchSettings({ lang })} options={[{ v: 'fr', label: 'Français' }, { v: 'en', label: 'English' }]} />
            </Row>
            <Fullscreen />
            <Slider label={tr('options.uiScale')} value={s.uiScale} min={0.8} max={1.2} step={0.05} show={pct(s.uiScale)} onSlide={(uiScale) => patchSettings({ uiScale })} />
          </Group>
          <Group title={tr('options.image')}>
            <Row label={tr('options.quality')}>
              <Choice<Settings['quality']> label={tr('options.quality')} value={s.quality} onPick={(quality) => patchSettings({ quality })}
                options={(['low', 'medium', 'high'] as const).map((v) => ({ v, label: tr(`options.quality.${v}`), tip: tr(`options.quality.${v}.tip`) }))} />
            </Row>
            <Switch label={tr('options.autoRes')} hint={tr('options.autoRes.hint')} on={s.autoResolution} onFlip={(autoResolution) => patchSettings({ autoResolution })} />
            {!s.autoResolution && (
              <div>
                <Slider label={tr('options.resolution')} value={s.resolution} min={0.4} max={1} step={0.05} show={pct(s.resolution)} onSlide={(resolution) => patchSettings({ resolution })} />
                <p class="m-note">{tr('options.resolution.hint')}</p>
              </div>
            )}
            <Switch label={tr('options.fps')} hint={tr('options.fps.hint')} on={s.showFps} onFlip={(showFps) => patchSettings({ showFps })} />
          </Group>
          {window.tapertou && <Group title={tr('options.online')}><GameServer /></Group>}
        </Paper>
        <Paper sheet="kraft" seed={322} skew={6} class="m-etale">
          <Group title={tr('options.sound')}>
            <Slider label={tr('options.master')} value={s.master} show={pct(s.master)} onSlide={(master) => patchSettings({ master })} />
            <Slider label={tr('options.music')} value={s.music} show={pct(s.music)} onSlide={(music) => patchSettings({ music })} />
            <Slider label={tr('options.sfx')} value={s.sfx} show={pct(s.sfx)} onSlide={(sfx) => patchSettings({ sfx })} />
            <Switch label={tr('options.voices')} hint={tr('options.voices.hint')} on={s.voices} onFlip={(voices) => patchSettings({ voices })} />
          </Group>
          <Group title={tr('options.fight')}>
            <Row label={tr('options.gore')}>
              <Choice<Settings['gore']> label={tr('options.gore')} value={s.gore} onPick={(gore) => patchSettings({ gore })}
                options={([0, 1, 2] as const).map((v) => ({ v, label: tr(`options.gore.${v}`) }))} />
            </Row>
            <Row label={tr('options.bars')}>
              <Choice<Settings['healthBars']> label={tr('options.bars')} value={s.healthBars} onPick={(healthBars) => patchSettings({ healthBars })}
                options={(['always', 'hurt', 'never'] as const).map((v) => ({ v, label: tr(`options.bars.${v}`) }))} />
            </Row>
            <Slider label={tr('options.shake')} value={s.shake} max={1.5} step={0.1} show={pct(s.shake)} onSlide={(shake) => patchSettings({ shake })} />
            <Switch label={tr('options.numbers')} hint={tr('options.numbers.hint')} on={s.damageNumbers} onFlip={(damageNumbers) => patchSettings({ damageNumbers })} />
            <Switch label={tr('options.words')} hint={tr('options.words.hint')} on={s.onomatopoeia} onFlip={(onomatopoeia) => patchSettings({ onomatopoeia })} />
            <Switch label={tr('options.edge')} hint={tr('options.edge.hint')} on={s.edgeScroll} onFlip={(edgeScroll) => patchSettings({ edgeScroll })} />
          </Group>
        </Paper>
        <Rehearsal />
      </div>
    </Screen>
  );
}

const Group = ({ title, children }: { title: string; children: ComponentChildren }): JSX.Element => (
  <section class="m-groupe"><h2>{title}</h2>{children}</section>
);
const Row = ({ label, children }: { label: string; children: ComponentChildren }): JSX.Element => (
  <div class="m-reglage"><span>{label}</span>{children}</div>
);

/** Dans le jeu installé, l'application applique le réglage à la fenêtre ; dans un navigateur, il faut le demander à la page. */
function Fullscreen(): JSX.Element | null {
  const native = window.tapertou !== undefined;
  const [page, setPage] = useState(document.fullscreenElement !== null);
  useEffect(() => {
    // La page change d'état un peu après le clic, ou sans nous quand on appuie sur Échap.
    const follow = (): void => setPage(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', follow);
    return () => document.removeEventListener('fullscreenchange', follow);
  }, []);
  const flip = (fullscreen: boolean): void => {
    patchSettings({ fullscreen });
    if (!native) void (fullscreen ? document.documentElement.requestFullscreen() : document.exitFullscreen()).catch(() => {});
  };
  // Les iPhone ne savent mettre en grand que des vidéos.
  if (window.tapertou?.platform === 'android' || (!native && !document.fullscreenEnabled)) return null;
  return <Switch label={tr('options.fullscreen')} hint={tr('options.fullscreen.hint')} on={native ? settings.value.fullscreen : page} onFlip={flip} />;
}

/** Qui veut son propre serveur de jeu le désigne ici, et ses amis aussi. Une adresse inutilisable n'est pas retenue. */
function GameServer(): JSX.Element {
  const [text, setText] = useState(settings.value.server);
  const good = text.trim() === '' || parseServer(text) !== null;
  const type = (v: string): void => {
    setText(v);
    if (v.trim() === '' || parseServer(v)) patchSettings({ server: v.trim() });
  };
  return (
    <>
      <Field label={tr('options.server')} value={text} onType={type} placeholder={ONLINE_SERVER.replace('wss://', '')} max={120} />
      <p class="m-note" role="status">{tr(good ? 'options.server.hint' : 'options.server.odd')}</p>
    </>
  );
}

/* ───────────────────────── La répétition ───────────────────────── */

/** Temps de la boucle : on se jauge, on arme, on frappe, on accuse le coup. */
const BEATS = [{ k: 'calm', ms: 1000 }, { k: 'aim', ms: 420 }, { k: 'hit', ms: 650 }, { k: 'after', ms: 1100 }] as const;
const HERO = 'humans_champion';
const VICTIM = 'reptiles_2_heavy';

/** Une baffe en boucle. Chaque réglage de combat s'y voit aussitôt. */
function Rehearsal(): JSX.Element {
  const s = settings.value;
  const [i, setI] = useState(0);
  useEffect(() => {
    preloadPuppet(VICTIM);
    const timer = setTimeout(() => setI((n) => n + 1), BEATS[i % 4]!.ms);
    return () => clearTimeout(timer);
  }, [i]);
  const beat = BEATS[i % 4]!.k;
  const round = Math.floor(i / 4);
  const struck = beat === 'hit' || beat === 'after';
  const bar = s.healthBars === 'always' || (s.healthBars === 'hurt' && struck);
  return (
    <Paper class="m-repetition" seed={323} skew={6}>
      <div class={`m-essai ${beat === 'hit' ? 'secoue' : ''}`} style={{ '--force': s.shake } as CSSProperties}>
        <Scenery map="canyon">
          <Puppet unit={HERO} color={0} pose={beat === 'aim' ? 'windup' : struck ? 'strike' : 'idle'} class="heros" />
          <span class={`m-cible ${beat}`}>
            {bar && <i class="m-vie"><b style={{ width: struck ? '38%' : '100%' }} /></i>}
            <Puppet unit={VICTIM} color={3} pose={struck ? 'hurt' : 'idle'} flip />
          </span>
          {struck && s.gore > 0 && <Splash key={`g${round}`} ink={s.gore === 1} />}
          {struck && s.onomatopoeia && <Sprite key={`w${round}`} name="fx_words" frame={2} class="m-paf" />}
          {struck && s.damageNumbers && <b key={`n${round}`} class="m-degats">128</b>}
        </Scenery>
      </div>
      <p>{tr('options.preview')}</p>
    </Paper>
  );
}

/** Le sang de carton : confettis rouges, ou les mêmes passés à l'encre noire. */
function Splash({ ink }: { ink: boolean }): JSX.Element {
  return Sprite({ name: 'fx_confetti', frame: 7, class: `m-giclee ${ink ? 'encre' : ''}` }) ?? (
    <svg class={`m-giclee ${ink ? 'encre' : ''}`} viewBox="0 0 100 70" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => <rect key={i} x={(i * 23) % 90} y={(i * 17) % 60} width={5 + (i % 4) * 2} height="5" fill="#d42a20" transform={`rotate(${i * 40} ${(i * 23) % 90} ${(i * 17) % 60})`} />)}
    </svg>
  );
}
