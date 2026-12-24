import { describe, expect, it, vi } from 'vitest';
import { Hover } from '../../src/ui/kit/hover';

describe('infobulles et souris au repos', () => {
  it('montre tout de suite ce que la souris vient survoler', () => {
    const h = new Hover();
    const show = vi.fn();
    h.move(10, 10);
    h.over(80, 40);
    h.ask(show);
    expect(show).toHaveBeenCalledTimes(1);
  });
  it('attend un vrai mouvement quand c’est l’écran qui change sous la souris', () => {
    const h = new Hover();
    const show = vi.fn();
    h.move(80, 40);
    // Le bouton « Lancer la partie » laisse sa place à un pouvoir, au même endroit.
    h.over(80, 40);
    h.ask(show);
    expect(show).not.toHaveBeenCalled();
    h.move(81, 40);
    expect(show).toHaveBeenCalledTimes(1);
    h.move(82, 40);
    expect(show).toHaveBeenCalledTimes(1);
  });
  it('oublie la demande si l’élément disparaît avant que la souris bouge', () => {
    const h = new Hover();
    const show = vi.fn();
    h.move(80, 40);
    h.over(80, 40);
    h.ask(show);
    h.forget();
    h.move(90, 40);
    expect(show).not.toHaveBeenCalled();
  });
  it('sait où est la souris après un clic, même si elle n’a jamais bougé', () => {
    const h = new Hover();
    const show = vi.fn();
    h.press(80, 40);
    h.over(80, 40);
    h.ask(show);
    expect(show).not.toHaveBeenCalled();
  });
});
