import type { CSSProperties, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { artAny, assetUrl } from '../../app/assets';
import { campaignStars, favouriteRace, levelInfo, titleText } from '../../app/profile';
import { asked, askForUpdate } from '../../app/updates';
import { sync } from '../../app/account';
import { appVersion, linked, patchProfile, patchSettings, profile, route, settings, update, type Route } from '../../app/store';
import { CHAMPIONS, RACE_IDS } from '../../sim/index';
import { Gauge, uiSound } from '../kit/index';
import { AccountDesk, accountOpen, inBrowser, openAccount } from './account';
import { useBack, useFocus } from './keys';
import { invitation, joinOnline, leaveRoom, trouble } from './lan';
import { startMission } from './local';
import { Btn, Craft, Cutout, Paper, Sprite, Stars } from './paper';
import { Face, Puppet } from './puppet';
import { Scenery, StageFrame } from './scenery';
import { num, say, tr } from './text';
import { GAME, openLink, openUpdate } from './update';
import { Choice, Field, Modal, Screen, Swatches } from './widgets';

/* ───────────────────────── L'affiche du spectacle ───────────────────────── */

/** Dernière enseigne ouverte : on la retrouve sous la main en revenant. */
let visited: Route['k'] = 'skirmish';

export function Home(): JSX.Element {
  const [leaving, setLeaving] = useState(false);
  const first = profile.value.name === '';
  // Depuis l'affiche, « retour » propose de quitter le jeu ; dans un navigateur il n'y a rien à fermer.
  useBack(() => {
    if (window.tapertou && !first) setLeaving(true);
  });
  // Quitter une partie en cours ramène ici sans passer par le salon : la connexion est à fermer de ce côté aussi.
  useEffect(() => {
    leaveRoom();
    trouble.value = null;
  }, []);
  // Venu par le lien d'un ami : dès que le joueur a un nom, on l'y emmène.
  useEffect(() => {
    const code = invitation.value;
    if (first || !code) return;
    invitation.value = null;
    route.value = { k: 'browse' };
    void joinOnline(code);
  }, [first]);
  const go = (k: Route['k']) => (): void => {
    visited = k;
    route.value = { k } as Route;
  };
  const here = (k: Route['k']): boolean => !first && visited === k;
  const stars = campaignStars(profile.value);
  const wave = profile.value.stats.bestWave;
  return (
    <Screen name="accueil" label="TaperTou" overlay={accountOpen() ? <AccountDesk /> : first ? <Welcome /> : leaving ? <Leave onStay={() => setLeaving(false)} /> : null}>
      <Show />
      <nav class="m-enseignes" aria-label={tr('home.menu')}>
        <Logo />
        <Sign sheet="baffe" seed={3} label={tr('home.skirmish')} note={tr('home.skirmish.note')} onClick={go('skirmish')} autoFocus={here('skirmish')} />
        <Sign seed={8} label={tr('home.campaign')} note={tr('home.campaign.note')} onClick={go('campaign')} autoFocus={here('campaign')}
          extra={stars > 0 ? <span class="m-total"><Stars n={1} max={1} label="" />{tr('home.stars', { n: stars })}</span> : null} />
        <Sign seed={14} label={tr('home.survival')} note={wave > 0 ? tr('home.record', { n: wave }) : tr('home.survival.note')} onClick={go('survival')} autoFocus={here('survival')} />
        <Sign seed={21} label={tr('home.lan')} note={tr('home.lan.note')} onClick={go('browse')} autoFocus={here('browse')} />
        <div class="m-petites">
          <Btn seed={31} onClick={go('profile')} autoFocus={here('profile')}>{tr('home.profile')}</Btn>
          <Btn seed={32} onClick={go('options')} autoFocus={here('options')}>{tr('home.options')}</Btn>
          {window.tapertou
            ? <Btn seed={33} sound="back" onClick={() => setLeaving(true)}>{tr('home.quit')}</Btn>
            : <Btn seed={33} onClick={() => openLink(GAME)}>{tr('lan.browser.get')}</Btn>}
        </div>
      </nav>
      {!first && <Nameplate onClick={go('profile')} />}
      {!first && <Reminder />}
      <Billing />
      <Version />
    </Screen>
  );
}

/** Enseigne de carton pendue à deux ficelles. */
function Sign({ label, note, onClick, sheet = 'bulle', seed, extra, autoFocus = false }: {
  label: string; note: string; onClick: () => void; sheet?: 'bulle' | 'baffe'; seed: number; extra?: JSX.Element | null; autoFocus?: boolean;
}): JSX.Element {
  const ref = useFocus<HTMLButtonElement>(autoFocus);
  return (
    <button
      ref={ref} type="button" class={`m-papier m-enseigne ${sheet}`}
      // Le survol prend le focus : une seule enseigne allumée, que l'on joue à la souris ou au clavier.
      onMouseEnter={(e) => {
        uiSound.play('hover');
        e.currentTarget.focus({ preventScroll: true });
      }}
      onClick={() => {
        uiSound.play('click');
        onClick();
      }}
    >
      <Cutout seed={seed} skew={6} />
      <strong>{label}</strong>
      <small>{note}</small>
      {extra}
    </button>
  );
}

export function Logo(): JSX.Element {
  const e = artAny('logo_b', 'logo_a');
  if (e) return <h1 class="m-logo"><img src={assetUrl(e.file)} alt="TaperTou" draggable={false} /></h1>;
  return (
    <h1 class="m-logo dessin" aria-label="TaperTou">
      {[...'TaperTou'].map((c, i) => <b key={i} aria-hidden="true" style={{ '--i': i } as CSSProperties}>{c}</b>)}
    </h1>
  );
}

function Nameplate({ onClick }: { onClick: () => void }): JSX.Element {
  const p = profile.value;
  const { level, into, need } = levelInfo(p.xp);
  return (
    <button
      type="button" class="m-papier encre m-plaque" onMouseEnter={() => uiSound.play('hover')}
      onClick={() => {
        uiSound.play('click');
        onClick();
      }}
    >
      <Cutout seed={27} />
      <Face unit={`${favouriteRace(p)}_champion`} color={p.color} />
      <strong>{p.name}</strong>
      <span>{say(titleText(p.title))}</span>
      <em>{tr('profile.level', { n: level })}</em>
      <Gauge value={into} max={need} color="var(--recit)" label={tr('profile.xp', { n: num(into), max: num(need) })} />
    </button>
  );
}

/** Sous la plaque : ce qui met la progression en danger, et quoi y faire. « Plus tard » vaut jusqu'à la prochaine visite. */
let later = false;
function Reminder(): JSX.Element | null {
  const [hidden, hide] = useState(later);
  const out = linked.value !== null && sync.value === 'out';
  if (!out && (hidden || linked.value || !inBrowser())) return null;
  return (
    <Paper sheet="recit" seed={46} skew={4} class="m-rappel">
      <p>{tr(out ? 'account.sync.out' : 'account.warn', { login: linked.value?.login ?? '' })}</p>
      <div>
        <Btn size="petit" onClick={() => openAccount(out ? 'login' : 'create')}>{tr(out ? 'account.again.do' : 'account.create.do')}</Btn>
        {!out && <button type="button" class="m-lien" onClick={() => hide((later = true))}>{tr('account.later')}</button>}
      </div>
    </Paper>
  );
}

/** Les vedettes, au bas de l'affiche. */
function Billing(): JSX.Element {
  // Au milieu d'une phrase : « et le Comte Goutte ».
  const [a, b, c, d] = RACE_IDS.map((r) => say(CHAMPIONS[r].name).replace(/^Le /, 'le '));
  return (
    <p class="m-papier encre m-vedettes">
      <Cutout seed={41} skew={4} />
      {tr('home.with')} <b>{a}</b>, <b>{b}</b>, <b>{c}</b> {tr('home.and')} <b>{d}</b>
    </p>
  );
}

function Version(): JSX.Element {
  const u = update.value;
  const news = u.k === 'none' ? null
    : u.k === 'downloading' ? tr('home.update.downloading', { v: u.info.version, n: Math.round(u.percent) })
      : tr(`home.update.${u.k}`, { v: u.info.version });
  return (
    <p class="m-version">
      <span>{tr('home.version', { v: appVersion() })}</span>
      {news ? <Btn size="petit" sheet="recit" seed={44} onClick={openUpdate}>{news}</Btn> : window.tapertou && <Search />}
    </p>
  );
}

/** « Chercher une mise à jour ». Le jeu cherche déjà tout seul ; ce bouton est pour qui ne veut pas attendre. */
function Search(): JSX.Element {
  const state = asked.value;
  // La réponse s'écrit dans le bouton : posée sur l'affiche, elle serait illisible.
  return (
    <span role="status">
      <Btn size="petit" seed={43} sheet={state === 'fresh' ? 'ok' : state === 'failed' ? 'recit' : 'bulle'} disabled={state === 'busy'}
        onClick={() => void askForUpdate().then((found) => found === 'news' && openUpdate())}>
        {tr(state === 'idle' || state === 'news' ? 'home.search' : `home.search.${state}`)}
      </Btn>
    </span>
  );
}

/* ───────────────────────── La scène, en plusieurs plans ───────────────────────── */

const CAST: readonly { unit: string; color: number; pose?: 'strike' | 'windup' | 'cast'; right?: boolean }[] = [
  { unit: 'machines_champion', color: 1 }, { unit: 'humans_3_melee', color: 0, pose: 'windup' }, { unit: 'humans_champion', color: 0, pose: 'strike' },
  { unit: 'undead_champion', color: 5, right: true }, { unit: 'reptiles_0_giant', color: 4, right: true }, { unit: 'reptiles_champion', color: 3, pose: 'windup', right: true },
];

function Show(): JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const cover = artAny('cover_b', 'cover_a');
  const plain = settings.value.quality === 'low';
  useEffect(() => {
    if (plain || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // Les plans glissent selon leur profondeur ; le lissage est laissé aux transitions CSS.
    const move = (e: PointerEvent): void => {
      box.current?.style.setProperty('--mx', (e.clientX / innerWidth - 0.5).toFixed(3));
      box.current?.style.setProperty('--my', (e.clientY / innerHeight - 0.5).toFixed(3));
    };
    addEventListener('pointermove', move);
    return () => removeEventListener('pointermove', move);
  }, [plain]);
  return (
    <div ref={box} class={`m-spectacle ${cover ? '' : 'diorama'}`} aria-hidden="true">
      {cover
        ? (
          <>
            <div class="m-fond"><img src={assetUrl(cover.file)} alt="" draggable={false} /></div>
            {!plain && <><i class="m-projecteur g" /><i class="m-projecteur d" /></>}
            {/* Les rideaux de la même image, redécoupés : ils glissent devant la scène. */}
            {cover.file.includes('cover_b') && <div class="m-fond devant"><img src={assetUrl(cover.file)} alt="" draggable={false} /></div>}
          </>
        ) : (
          <Scenery map="canyon">
            <div class="m-troupe">
              {CAST.map((c, i) => <Puppet key={c.unit} unit={c.unit} color={c.color} pose={c.pose ?? 'idle'} flip={c.right === true} class={`p${i}`} />)}
              <Sprite name="fx_impact" frame={0} class="m-choc" />
            </div>
          </Scenery>
        )}
      {!plain && <div class="m-confettis">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>}
      {!cover && <StageFrame />}
    </div>
  );
}

/* ───────────────────────── Première visite ───────────────────────── */

const STAGE_NAMES = {
  fr: ['Jean Castagne', 'Lola Mandale', 'Marcel Torgnole', 'Gigi la Gifle', 'Paula Patate', 'René Rififi', 'Bob la Bagarre'],
  en: ['Joe Knuckles', 'Wanda Wallop', 'Sir Slaps-a-Lot', 'Betty Bonk', 'Max Thwack', 'Penny Pummel', 'Uncle Uppercut'],
};
const drawName = (not = ''): string => {
  const list = STAGE_NAMES[settings.value.lang].filter((n) => n !== not);
  return list[Math.floor(Math.random() * list.length)]!;
};

/** D'abord où garder sa progression, puis le costume. Un compte retrouvé a déjà le sien : l'accueil s'efface de lui-même. */
function Welcome(): JSX.Element {
  const [alone, setAlone] = useState(false);
  return alone || linked.value ? <Costume /> : <Keep onAlone={() => setAlone(true)} />;
}

function Keep({ onAlone }: { onAlone: () => void }): JSX.Element {
  return (
    <div class="m-voile">
      <div role="dialog" aria-modal="true" aria-labelledby="m-bienvenue" class="m-fenetre m-garder">
        <Paper seed={12} skew={7}>
          <Craft bit="tape" class="g" /><Craft bit="tape" class="d" />
          <Choice label={tr('options.lang')} value={settings.value.lang} class="m-langue"
            options={[{ v: 'fr', label: 'Français' }, { v: 'en', label: 'English' }]} onPick={(lang) => patchSettings({ lang })} />
          <h2 id="m-bienvenue">{tr('welcome.title')}</h2>
          <p>{tr('welcome.keep')}</p>
          <div class="m-boutons">
            <Btn sheet="baffe" size="gros" autoFocus onClick={() => openAccount('create')}>{tr('account.create.do')}</Btn>
            <Btn sheet="recit" size="gros" onClick={() => openAccount('login')}>{tr('account.login.do')}</Btn>
          </div>
          <div class="m-lecon">
            <p>{tr(inBrowser() ? 'welcome.alone.browser' : 'welcome.alone.app')}</p>
            <Btn onClick={onAlone}>{tr('welcome.alone')}</Btn>
          </div>
        </Paper>
      </div>
    </div>
  );
}

function Costume(): JSX.Element {
  const [name, setName] = useState(() => drawName());
  const [touched, setTouched] = useState(false);
  const [color, setColor] = useState(profile.value.color);
  const save = (): void => patchProfile({ name: name.trim() || drawName(), color });
  return (
    <div class="m-voile">
      <div role="dialog" aria-modal="true" aria-labelledby="m-bienvenue" class="m-fenetre m-bienvenue">
        <Paper seed={12} skew={7}>
          <Craft bit="tape" class="g" /><Craft bit="tape" class="d" />
          <Choice label={tr('options.lang')} value={settings.value.lang} class="m-langue"
            options={[{ v: 'fr', label: 'Français' }, { v: 'en', label: 'English' }]}
            onPick={(lang) => {
              patchSettings({ lang });
              if (!touched) setName(drawName());
            }} />
          <div class="m-essayage">
            <Paper sheet="kraft" seed={5} skew={4}><Puppet unit="humans_champion" color={color} pose="cast" /></Paper>
          </div>
          <div class="m-formulaire">
            <h2 id="m-bienvenue">{tr('welcome.title')}</h2>
            <p>{tr('welcome.text')}</p>
            <div class="m-nomscene">
              <Field label={tr('welcome.name')} value={name} max={20} autoFocus onEnter={save}
                onType={(v) => {
                  setName(v);
                  setTouched(true);
                }} />
              <Btn size="petit" onClick={() => setName(drawName(name))}>{tr('welcome.dice')}</Btn>
            </div>
            <Swatches label={tr('welcome.color')} value={color} level={1} onPick={setColor} />
            <p class="m-lecon">{tr('welcome.tutorial')}</p>
            <div class="m-boutons">
              <Btn sheet="baffe" size="gros" onClick={() => {
                save();
                startMission('humans_1');
              }}>{tr('welcome.learn')}</Btn>
              <Btn sheet="recit" onClick={save}>{tr('welcome.skip')}</Btn>
            </div>
          </div>
        </Paper>
      </div>
    </div>
  );
}

function Leave({ onStay }: { onStay: () => void }): JSX.Element {
  return (
    <Modal title={tr('leave.title')} onClose={onStay} class="m-petite" seed={19}>
      <p>{tr('leave.text')}</p>
      <div class="m-boutons">
        <Btn sheet="baffe" autoFocus onClick={() => window.tapertou?.window.quit()}>{tr('home.quit')}</Btn>
        <Btn sound="back" onClick={onStay}>{tr('leave.stay')}</Btn>
      </div>
    </Modal>
  );
}
