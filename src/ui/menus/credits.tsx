import type { JSX } from 'preact';
import { appVersion, route } from '../../app/store';
import { useBack } from './keys';
import { Craft, Paper } from './paper';
import { Curtain } from './scenery';
import { tr } from './text';
import { Header, Screen } from './widgets';

const FONTS = [
  ['Protest Strike', 'The Protest Project Authors'], ['Bangers', 'The Bangers Project Authors'], ['Barlow Semi Condensed', 'The Barlow Project Authors'],
] as const;
const TOOLS = ['Electron', 'PixiJS', 'Preact', 'ws', 'electron-updater', 'Vite'];

/** Le générique, au dos du programme. */
export function Credits(): JSX.Element {
  useBack(() => {
    route.value = { k: 'options' };
  });
  return (
    <Screen name="generique" label={tr('options.credits')}>
      <Curtain />
      <Header title={tr('options.credits')} />
      <Paper class="m-generique-page" seed={331} skew={6}>
        <Craft bit="split" class="haut" /><Craft bit="split" class="bas" />
        <div>
          <h2>TaperTou</h2>
          <p>{tr('credits.game', { v: appVersion() })}</p>
          <h3>{tr('credits.images')}</h3>
          <p>{tr('credits.images.text')}</p>
          <h3>{tr('credits.music')}</h3>
          <p>{tr('credits.music.text')}</p>
          <h3>{tr('credits.sounds')}</h3>
          <p>{tr('credits.sounds.text')}</p>
        </div>
        <div>
          <h3>{tr('credits.fonts')}</h3>
          <dl class="m-conduite">{FONTS.map(([name, by]) => <div key={name}><dt>{name}</dt><dd>{by}</dd></div>)}</dl>
          <p>{tr('credits.fonts.text')}</p>
          <h3>{tr('credits.tools')}</h3>
          <p>{tr('credits.tools.text', { list: TOOLS.join(', ') })}</p>
          <h3>{tr('credits.thanks')}</h3>
          <p>{tr('credits.thanks.text')}</p>
        </div>
      </Paper>
    </Screen>
  );
}
