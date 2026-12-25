import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settleInBrowser, upright } from '../../src/app/browser';
import { route } from '../../src/app/store';

/** Page de théâtre : juste assez de fenêtre pour y installer le jeu. */
let page: EventTarget;
let turn: (standing: boolean) => void;
const fullscreen = vi.fn(() => Promise.reject(new Error('refusé')));
vi.stubGlobal('addEventListener', (...a: Parameters<EventTarget['addEventListener']>) => page.addEventListener(...a));
vi.stubGlobal('removeEventListener', (...a: Parameters<EventTarget['removeEventListener']>) => page.removeEventListener(...a));
vi.stubGlobal('document', { documentElement: { requestFullscreen: fullscreen } });
vi.stubGlobal('HTMLInputElement', class {});

function open(fingers: boolean, side: number, standing = false): void {
  page = new EventTarget();
  fullscreen.mockClear();
  vi.stubGlobal('screen', { width: side * 2, height: side });
  vi.stubGlobal('matchMedia', (query: string) => {
    if (!query.includes('portrait')) return { matches: fingers };
    let tell = (): void => {};
    const list = { matches: standing, addEventListener: (_: string, f: () => void) => void (tell = f) };
    turn = (now) => {
      list.matches = now;
      tell();
    };
    return list;
  });
  settleInBrowser();
}
/** La page demande-t-elle au navigateur de retenir celui qui part ? */
const held = (): boolean => !page.dispatchEvent(new Event('beforeunload', { cancelable: true }));

beforeEach(() => {
  route.value = { k: 'menu' };
});

describe('le jeu dans un navigateur', () => {
  it('ne retient le joueur que pendant une partie', () => {
    open(false, 1080);
    expect(held()).toBe(false);
    route.value = { k: 'match' };
    expect(held()).toBe(true);
    route.value = { k: 'end' };
    expect(held()).toBe(false);
  });
  it('demande de coucher un téléphone tenu debout, et suit ses mouvements', () => {
    open(true, 412, true);
    expect(upright.value).toBe(true);
    turn(false);
    expect(upright.value).toBe(false);
  });
  it('ne demande le plein écran qu’une fois, sur un téléphone, et accepte un refus', () => {
    open(true, 412);
    for (let i = 0; i < 3; i++) page.dispatchEvent(new Event('click'));
    expect(fullscreen).toHaveBeenCalledTimes(1);
    for (const [fingers, side] of [[true, 820], [false, 412]] as const) {
      open(fingers, side);
      page.dispatchEvent(new Event('click'));
      expect(fullscreen).not.toHaveBeenCalled();
    }
  });
});

describe('un navigateur qui bloque les cookies', () => {
  it('ne retient rien, mais laisse jouer', async () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new DOMException('refusé', 'SecurityError'); } });
    try {
      vi.resetModules();
      const { patchSettings, settings } = await import('../../src/app/store');
      patchSettings({ lang: 'en' });
      expect(settings.value.lang).toBe('en');
    } finally {
      if (real) Object.defineProperty(globalThis, 'localStorage', real);
      else Reflect.deleteProperty(globalThis, 'localStorage');
    }
  });
});
