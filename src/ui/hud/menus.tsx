import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { patchSettings, settings, touch } from '../../app/store';
import { Btn, Case } from '../kit/index';
import { Key } from './bits';
import { say } from './format';
import { powerKeys } from './input';
import { useHud } from './model';
import { Ico } from './pictures';

/** Écrans par-dessus la partie : entracte, réglages, touches, attente d'un joueur. */

function Sheet({ title, children, class: cls = '' }: { title: string; children: ComponentChildren; class?: string }): JSX.Element {
  return (
    <div class="veil on">
      <Case tone="bulle" seed={95} skew={8} shadow={8} margin={0} class={`sheet ${cls}`} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </Case>
    </div>
  );
}

/* ───────────────────────── Entracte ───────────────────────── */

export function PauseMenu(): JSX.Element {
  const hud = useHud();
  const [ask, setAsk] = useState<'surrender' | 'quit' | null>(null);
  const lan = hud.session.kind === 'lan';
  if (ask) {
    const leaving = hud.session.host ? 'hud.menu.quitHost' : lan ? 'hud.menu.quitLan' : hud.state.survival?.cleared ? 'hud.menu.quitWaves' : 'hud.menu.quitText';
    return (
      <Sheet title={say(ask === 'quit' ? 'hud.menu.quitAsk' : 'hud.menu.surrenderAsk')}>
        <p>{say(ask === 'quit' ? leaving : hud.allied ? 'hud.menu.surrenderText' : 'hud.menu.surrenderAlone')}</p>
        <div class="row">
          <Btn tone="bulle" sound="back" onClick={() => setAsk(null)} autoFocus>{say('hud.menu.stay')}</Btn>
          <Btn
            tone="baffe"
            onClick={() => {
              if (ask === 'quit') return hud.quit();
              hud.session.send({ k: 'surrender' });
              hud.close();
            }}
          >
            {say(ask === 'quit' ? 'hud.menu.quit' : 'hud.menu.surrender')}
          </Btn>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title={say('hud.menu.title')} class="pause">
      <p>{say(lan ? 'hud.menu.lanText' : 'hud.menu.text')}</p>
      <Btn size="gros" tone="recit" onClick={() => hud.close()} autoFocus>{say('hud.menu.resume')}</Btn>
      <Btn tone="lagon" onClick={() => hud.open('options')}>{say('hud.menu.options')}</Btn>
      <Btn tone="lagon" onClick={() => hud.open('help')}>{say('hud.help.title')}</Btn>
      <div class="row">
        {hud.acting && <Btn tone="bulle" onClick={() => setAsk('surrender')}>{say('hud.menu.surrender')}</Btn>}
        <Btn tone="baffe" onClick={() => setAsk('quit')}>{say('hud.menu.quit')}</Btn>
      </div>
    </Sheet>
  );
}

/* ───────────────────────── Réglages rapides ───────────────────────── */

/** Mêmes mots et mêmes limites que l'écran d'options du menu principal. */
const SLIDERS = [['master', 'options.master', 'sound', 1], ['music', 'options.music', 'music', 1], ['sfx', 'options.sfx', 'fist', 1], ['shake', 'options.shake', 'blast', 1.5]] as const;
const FLAGS = [['voices', 'options.voices'], ['damageNumbers', 'options.numbers'], ['onomatopoeia', 'options.words'], ['edgeScroll', 'options.edge']] as const;

export function Options(): JSX.Element {
  const hud = useHud();
  const s = settings.value;
  return (
    <Sheet title={say('hud.menu.options')} class="options">
      <div class="opt-cols">
        <div>
          {SLIDERS.map(([key, label, icon, max]) => <Slide key={key} icon={icon} label={say(label)} value={s[key]} min={0} max={max} set={(v) => patchSettings({ [key]: v })} />)}
          {FLAGS.map(([key, label]) => <Flag key={key} label={say(label)} on={s[key]} set={(on) => patchSettings({ [key]: on })} />)}
        </div>
        <div>
          <Choose label={say('options.lang')} value={s.lang} set={(lang) => patchSettings({ lang })} options={[['fr', 'Français'], ['en', 'English']]} />
          <Choose label={say('options.quality')} value={s.quality} set={(quality) => patchSettings({ quality })} options={(['low', 'medium', 'high'] as const).map((v) => [v, say(`options.quality.${v}`)])} />
          <Flag label={say('options.autoRes')} on={s.autoResolution} set={(autoResolution) => patchSettings({ autoResolution })} />
          {!s.autoResolution && <Slide icon="search" label={say('options.resolution')} value={s.resolution} min={0.4} max={1} set={(resolution) => patchSettings({ resolution })} />}
          <Flag label={say('options.fps')} on={s.showFps} set={(showFps) => patchSettings({ showFps })} />
          <Choose label={say('options.bars')} value={s.healthBars} set={(healthBars) => patchSettings({ healthBars })} options={(['always', 'hurt', 'never'] as const).map((v) => [v, say(`options.bars.${v}`)])} />
          <Choose label={say('options.gore')} value={s.gore} set={(gore) => patchSettings({ gore })} options={([0, 1, 2] as const).map((v) => [v, say(`options.gore.${v}`)])} />
          <Slide icon="search" label={say('options.uiScale')} value={s.uiScale} min={0.8} max={1.2} set={(uiScale) => patchSettings({ uiScale })} />
          <button type="button" class="opt link" onClick={() => hud.resetHints()}><Ico name="refresh" size={28} />{say('hud.opt.hints')}</button>
        </div>
      </div>
      <Btn tone="recit" sound="back" onClick={() => hud.back()} autoFocus>{say('common.back')}</Btn>
    </Sheet>
  );
}

const Flag = ({ label, on, set }: { label: string; on: boolean; set: (on: boolean) => void }): JSX.Element => (
  <label class="opt">
    <input type="checkbox" checked={on} onChange={(e) => set(e.currentTarget.checked)} />
    <span>{label}</span>
  </label>
);

const Slide = ({ icon, label, value, min, max, set }: { icon: string; label: string; value: number; min: number; max: number; set: (v: number) => void }): JSX.Element => (
  <label class="opt">
    <Ico name={icon} size={30} /><span>{label}</span>
    <input type="range" min={min} max={max} step={0.05} value={value} onInput={(e) => set(Number(e.currentTarget.value))} />
    <b>{Math.round(value * 100)}</b>
  </label>
);

function Choose<T extends string | number>({ label, value, options, set }: { label: string; value: T; options: readonly (readonly [T, string])[]; set: (v: T) => void }): JSX.Element {
  return (
    <div class="opt pick" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <span class="choices">
        {options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={v === value} class={v === value ? 'chosen' : ''} onClick={() => set(v)}>{text}</button>)}
      </span>
    </div>
  );
}

/* ───────────────────────── Touches ───────────────────────── */

export function Help(): JSX.Element {
  const hud = useHud();
  const lan = hud.session.kind === 'lan';
  const [a, z, e] = powerKeys.value;
  const rows: [ComponentChildren, string][] = [
    [<><Key>1</Key> … <Key>7</Key></>, say('hud.help.shop')],
    [<><Key>⇧</Key> + <Key>1</Key> … <Key>5</Key></>, say('hud.help.upgrade')],
    [<><Key>{a}</Key> <Key>{z}</Key> <Key>{e}</Key></>, say('hud.help.powers')],
    [<Key>M</Key>, say('hud.help.mine')],
    [<Key>V</Key>, say('hud.help.evolve')],
    [<Key>T</Key>, say('hud.help.tech')],
    [<Key>Tab</Key>, say('hud.help.scores')],
    [<><Key>{say('hud.key.space')}</Key> <Key>⇱</Key></>, say('hud.help.home')],
    [<Key>F</Key>, say('hud.help.fight')],
    [<><Key>←</Key> <Key>→</Key></>, say('hud.help.camera')],
    [<Key>{say('hud.key.esc')}</Key>, say('hud.help.menu')],
    ...(lan ? [[<Key>⏎</Key>, say('hud.help.chat')] as [ComponentChildren, string]] : []),
  ];
  const fingers = touch.value;
  const moves: [string, string][] = (fingers ? [
    ['hud.touch.drag', 'hud.help.camera'], ['hud.touch.pinch', 'hud.help.zoom'], ['hud.touch.map', 'hud.help.map'], ['hud.touch.look', 'hud.help.look'], ['hud.touch.hold', 'hud.help.read'],
  ] : [
    ['hud.mouse.edges', 'hud.help.camera'], ['hud.mouse.right', 'hud.help.drag'], ['hud.mouse.wheel', 'hud.help.zoom'], ['hud.mouse.map', 'hud.help.map'], ['hud.mouse.cancel', 'hud.help.cancel'],
    ['hud.mouse.alt', 'hud.help.ping'],
  ]).map(([m, h]) => [say(m as 'hud.mouse.edges'), say(h as 'hud.help.camera')]);
  return (
    <Sheet title={say('hud.help.title')} class="help">
      <div class="help-cols">
        {!fingers && <dl>{rows.map(([k, text]) => <div key={text}><dt>{k}</dt><dd>{text}</dd></div>)}</dl>}
        <dl class="mouse">
          {!fingers && <Ico name="mouse" size={64} />}
          {moves.map(([k, text]) => <div key={text}><dt>{k}</dt><dd>{text}</dd></div>)}
        </dl>
      </div>
      <Btn tone="recit" sound="back" onClick={() => hud.back()} autoFocus>{say('common.back')}</Btn>
    </Sheet>
  );
}

/* ───────────────────────── Attentes et coupures ───────────────────────── */

export function Holding(): JSX.Element | null {
  const hud = useHud();
  const h = hud.hold.value;
  const [voted, setVoted] = useState(false);
  // Un vote ne vaut que pour cette attente, et un nouvel absent remet les voix à zéro.
  const fresh = h?.k !== 'pause' || h.votes === 0;
  useEffect(() => {
    if (fresh) setVoted(false);
  }, [h === null, fresh]);
  if (!h) return null;
  if (h.k === 'waiting') {
    return <div class="holding"><Case tone="recit" seed={101} skew={6} shadow={6}><Ico name="hourglass" size={56} /><div><h3>{say('hud.wait.loading')}</h3><p>{h.names.join(', ')}</p></div></Case></div>;
  }
  if (h.k === 'hostLost') {
    const alone = hud.session.continueAlone && !h.broken;
    const why = alone ? 'hud.wait.hostLostText' : h.broken ? 'hud.wait.brokenEnd' : h.online ? 'hud.wait.linkLostEnd' : 'hud.wait.hostLostEnd';
    return (
      <Sheet title={say(h.broken ? 'hud.wait.broken' : h.online ? 'hud.wait.own' : 'hud.wait.hostLost')}>
        <p>{say(why)}</p>
        <div class="row">
          {alone && <Btn tone="recit" onClick={() => hud.continueAlone()} autoFocus>{say('hud.wait.alone')}</Btn>}
          <Btn tone="baffe" onClick={() => hud.quit()}>{say('hud.menu.quit')}</Btn>
        </div>
      </Sheet>
    );
  }
  const own = h.player === hud.me;
  return (
    <div class="holding">
      <Case tone="recit" seed={103} skew={6} shadow={6} class="on">
        <b class="holding-count">{h.seconds}</b>
        <div>
          <h3>{own ? say('hud.wait.own') : say('hud.wait.other', { name: h.name })}</h3>
          <p>{say(own ? 'hud.wait.ownText' : 'hud.wait.otherText')}</p>
          <Btn
            tone="baffe" size="petit" disabled={voted && !own}
            onClick={() => {
              setVoted(true);
              hud.session.skipWait();
            }}
          >
            {own ? say('hud.wait.giveUp') : say('hud.wait.vote', { n: h.votes, max: h.needed })}
          </Btn>
        </div>
      </Case>
    </div>
  );
}
