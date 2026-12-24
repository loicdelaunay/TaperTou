import type { JSX } from 'preact';
import './menus.css';
import { route } from '../../app/store';
import { Home } from './home';
import { Keys } from './keys';
import { textures } from './paper';
import { updateOpen } from './update';

export { actions } from './actions';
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
    </div>
  );
}
