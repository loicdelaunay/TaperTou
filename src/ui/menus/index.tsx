import type { JSX } from 'preact';
import './styles/base.css';
import './styles/affiche.css';
import './styles/salon.css';
import './styles/palissade.css';
import './styles/tournee.css';
import './styles/programme.css';
import './styles/loge.css';
import './styles/regie.css';
import './styles/mouvement.css';
import { route } from '../../app/store';
import { Browse } from './browse';
import { Campaign } from './campaign';
import { Career } from './career';
import { Credits } from './credits';
import { End } from './end';
import { Home } from './home';
import { Keys } from './keys';
import { LanLobby, LocalLobby } from './lobby';
import { Options } from './options';
import { textures } from './paper';
import { updateOpen } from './update';

export { actions } from './actions';
export { TurnDevice } from './turn';
export { UpdateBanner, checkForUpdate } from './update';

/**
 * Tout ce qui entoure la bataille. À monter une fois, avec <UpdateBanner /> et <TipLayer /> à côté, après loadManifests().
 * N'affiche rien pendant une partie.
 */
export function Menus(): JSX.Element | null {
  const k = route.value.k;
  if (k === 'match' || k === 'boot') return null;
  return (
    <div class="menus" style={textures()} inert={updateOpen.value}>
      <Keys />
      {k === 'menu' && <Home />}
      {(k === 'skirmish' || k === 'survival' || k === 'mission') && <LocalLobby key={k} kind={k} />}
      {k === 'browse' && <Browse />}
      {k === 'campaign' && <Campaign />}
      {k === 'profile' && <Career />}
      {k === 'options' && <Options />}
      {k === 'credits' && <Credits />}
      {k === 'end' && <End />}
      {k === 'lobby' && <LanLobby />}
    </div>
  );
}
