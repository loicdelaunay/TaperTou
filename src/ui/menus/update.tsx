import type { JSX } from 'preact';
import { computed, signal } from '@preact/signals';
import { appVersion, profile, route, update, type Route } from '../../app/store';
import type { UpdateInfo } from '../../app/contracts';
import { settled } from '../../app/updates';
import { typeset } from '../../i18n/index';
import { Gauge } from '../kit/index';
import { Btn, Paper, textures } from './paper';
import { noteBlocks } from './notes';
import { num, tr } from './text';
import { Modal } from './widgets';

/** Mise à jour : rien ne se télécharge ni ne s'installe sans un oui du joueur, et « Plus tard » est toujours respecté. */

export const RELEASES = 'https://github.com/loicdelaunay/TaperTou/releases';
/** Où mène « Télécharger le jeu » : droit à l'appli sur un téléphone Android, à la page des publications ailleurs. */
export const GAME = /android/i.test(globalThis.navigator?.userAgent ?? '') ? `${RELEASES}/latest/download/TaperTou-android.apk` : RELEASES;

/** Annonce déjà écartée par le joueur (« offre 0.2.0 », « prête 0.2.0 »...). */
const later = signal('');
const key = (): string => (update.value.k === 'none' ? '' : `${update.value.k} ${update.value.info.version}`);
/** On ne dérange jamais une partie, son verdict compris, ni la toute première visite. */
const BUSY: ReadonlySet<Route['k']> = new Set(['boot', 'match', 'end']);
const quiet = computed(() => update.value.k === 'none' || BUSY.has(route.value.k) || profile.value.name === '');
/** Dans un salon, on se prépare à plusieurs : la nouvelle attend le retour au menu. La suite d'un téléchargement déjà accepté, non. */
const waits = computed(() => update.value.k === 'offer' && route.value.k === 'lobby');
/** Fenêtre de mise à jour ouverte : les menus deviennent inertes derrière elle. */
export const updateOpen = computed(() => !quiet.value && !waits.value && update.value.k !== 'downloading' && later.value !== key());

/** Rouvre l'annonce écartée, depuis la mention discrète du menu. */
export const openUpdate = (): void => {
  later.value = '';
};
const dismiss = (): void => {
  later.value = key();
};

async function download(shown: UpdateInfo): Promise<void> {
  await settled();
  // Une version encore plus récente a pu sortir pendant que le joueur lisait l'annonce : c'est elle qui viendrait.
  const info = update.value.k === 'offer' ? update.value.info : shown;
  update.value = { k: 'downloading', info, percent: 0, mbPerSec: 0 };
  try {
    await window.tapertou!.updater.download(({ percent, mbPerSec }) => {
      if (update.value.k === 'downloading') update.value = { k: 'downloading', info, percent, mbPerSec };
    });
    update.value = { k: 'ready', info };
  } catch (e) {
    update.value = { k: 'failed', info, message: (e as Error).message };
  }
}

/** Si tout va bien, le jeu se ferme et cette fonction ne se termine jamais. */
async function install(info: UpdateInfo): Promise<void> {
  try {
    await window.tapertou!.updater.install();
  } catch (e) {
    update.value = { k: 'failed', info, message: (e as Error).message };
  }
}

export function openLink(url: string): void {
  if (window.tapertou) return window.tapertou.openExternal(url);
  // Un lien cliqué plutôt que open() : Safari sur iPhone n'ouvre pas d'onglet à la demande du code.
  Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener' }).click();
}

/** À monter une fois à la racine, après <Menus />. */
export function UpdateBanner(): JSX.Element | null {
  const u = update.value;
  if (u.k === 'none' || quiet.value) return null;
  if (u.k === 'downloading') return <Download info={u.info} percent={u.percent} speed={u.mbPerSec} />;
  if (!updateOpen.value) return null;
  const { version, notes, size } = u.info;
  const wait = <Btn sound="back" onClick={dismiss}>{tr('update.later')}</Btn>;
  return (
    <div class="menus m-calque" style={textures()}>
      {u.k === 'offer' && (
        <Modal key="offer" title={tr('update.offer', { v: version })} onClose={dismiss} class="m-maj">
          <p>{tr('update.current', { v: appVersion() })} {size > 0 && tr('update.size', { n: num(size, 1) })}</p>
          {notes && <Notes text={notes} />}
          {u.info.manual && <p>{tr('update.manual')}</p>}
          <div class="m-boutons">
            {u.info.manual
              ? <Btn sheet="baffe" autoFocus onClick={() => openLink(RELEASES)}>{tr('update.open')}</Btn>
              : <Btn sheet="baffe" autoFocus onClick={() => void download(u.info)}>{tr('update.download')}</Btn>}
            {wait}
          </div>
        </Modal>
      )}
      {u.k === 'ready' && (
        <Modal key="ready" title={tr('update.ready', { v: version })} onClose={dismiss} class="m-maj">
          <p>{tr(window.tapertou?.platform === 'android' ? 'update.ready.android' : 'update.ready.text')}</p>
          <div class="m-boutons">
            <Btn sheet="baffe" autoFocus onClick={() => void install(u.info)}>{tr(window.tapertou?.platform === 'android' ? 'update.install.android' : 'update.install')}</Btn>
            {wait}
          </div>
        </Modal>
      )}
      {u.k === 'failed' && (
        <Modal key="failed" title={tr('update.failed')} onClose={dismiss} class="m-maj">
          <p>{u.message}</p>
          <div class="m-boutons">
            <Btn sheet="baffe" autoFocus onClick={() => void download(u.info)}>{tr('update.retry')}</Btn>
            <Btn sheet="recit" onClick={() => openLink(RELEASES)}>{tr('update.github')}</Btn>
            {wait}
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Elles sont écrites en français, pour tout le monde : autant l'annoncer. */
function Notes({ text }: { text: string }): JSX.Element {
  return (
    <>
      <h3>{tr('update.notes')}</h3>
      <div class="m-notes" tabIndex={0} role="region" aria-label={tr('update.notes')} lang="fr">
        {noteBlocks(text).map((b, i) => (b.k === 'title' ? <h4 key={i}>{typeset(b.text)}</h4> : <p key={i} class={b.k === 'item' ? 'puce' : ''}>{typeset(b.text)}</p>))}
      </div>
    </>
  );
}

/** Pendant le téléchargement, on continue à préparer sa partie. L'affiche du menu donne déjà la progression. */
function Download({ info, percent, speed }: { info: UpdateInfo; percent: number; speed: number }): JSX.Element | null {
  if (route.value.k === 'menu') return null;
  const label = tr('update.downloading', { v: info.version });
  return (
    <div class="menus m-calque passe" style={textures()}>
      <Paper sheet="encre" seed={52} skew={3} class="m-telechargement" title={speed > 0 ? `${label}, ${tr('update.speed', { n: num(speed, 1) })}` : label}>
        <span>{tr('update.progress', { n: Math.round(percent) })}</span>
        <Gauge value={percent} max={100} color="var(--recit)" label={label} />
      </Paper>
    </div>
  );
}
