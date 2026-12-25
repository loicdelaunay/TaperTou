import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { grip, listen } from '../../src/ui/hud/input';
import { headless } from './hud-harness';

/** Tout ce que le doigt touche ici est la scène. */
class Scene extends EventTarget {
  contains = (): boolean => false;
  closest = (): null => null;
}
let page: Scene;
const WIDTH = 1000;
vi.stubGlobal('Element', Scene);
vi.stubGlobal('HTMLElement', class extends Scene {});
vi.stubGlobal('window', globalThis);
vi.stubGlobal('innerWidth', WIDTH);
vi.stubGlobal('requestAnimationFrame', () => 0);
vi.stubGlobal('cancelAnimationFrame', () => {});
vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true, documentElement: new EventTarget() }));
vi.stubGlobal('addEventListener', (...a: Parameters<EventTarget['addEventListener']>) => page.addEventListener(...a));
vi.stubGlobal('removeEventListener', (...a: Parameters<EventTarget['removeEventListener']>) => page.removeEventListener(...a));
afterAll(() => void vi.unstubAllGlobals());

const finger = (type: 'down' | 'move' | 'up' | 'cancel', pointerId: number, clientX: number, clientY = 300): void =>
  void page.dispatchEvent(Object.assign(new Event(`pointer${type}`), { pointerId, clientX, clientY, pointerType: 'touch', button: 0 }));

const cast = vi.fn<(x: number) => void>();
const pan = vi.fn<(dx: number) => void>();
const zoom = vi.fn<(by: number, at: number) => void>();
const pick = vi.fn(() => null);
beforeEach(() => {
  page = new Scene();
  vi.clearAllMocks();
  const { hud, camera } = headless();
  Object.assign(camera, { pan, zoomBy: zoom, span: 2000 });
  Object.assign(hud.view, { screenToWorld: (x: number) => ({ x: x * 2, y: 0 }), pick, setHighlight() {} });
  hud.cast = cast;
  hud.aim.value = 0;
  listen(hud, new Scene() as unknown as HTMLElement);
});

describe('doigts sur la scène', () => {
  it('tiennent un point, ou un milieu et un écart', () => {
    expect(grip([{ x: 40, y: 10 }])).toEqual({ x: 40, gap: 1 });
    expect(grip([{ x: 40, y: 10 }, { x: 100, y: 90 }])).toEqual({ x: 70, gap: 100 });
  });
  it('visent d’un toucher bref, même un peu tremblant', () => {
    finger('down', 1, 400);
    finger('move', 1, 405);
    finger('up', 1, 406);
    expect(cast.mock.calls).toEqual([[812]]);
    expect(pan).not.toHaveBeenCalled();
  });
  it('déplacent la vue en glissant, sans rien lancer', () => {
    finger('down', 1, 400);
    finger('move', 1, 300);
    finger('up', 1, 300);
    expect(pan.mock.calls).toEqual([[200]]);
    expect(cast).not.toHaveBeenCalled();
  });
  it('zooment à deux, et ne lancent rien en se levant l’un après l’autre', () => {
    finger('down', 1, 400);
    finger('down', 2, 600);
    finger('up', 2, 600);
    finger('up', 1, 400);
    finger('down', 1, 400);
    finger('down', 2, 600);
    finger('move', 2, 800);
    expect(zoom.mock.calls).toEqual([[2, 600]]);
    finger('up', 2, 800);
    finger('up', 1, 400);
    expect(cast).not.toHaveBeenCalled();
    // Le doigt suivant repart de zéro.
    finger('down', 3, 100);
    finger('up', 3, 100);
    expect(cast.mock.calls).toEqual([[200]]);
  });
  it('n’ont rien fait quand le système leur reprend l’écran', () => {
    finger('down', 1, 400);
    finger('cancel', 1, 400);
    expect(cast).not.toHaveBeenCalled();
    expect(pick).not.toHaveBeenCalled();
  });
});
