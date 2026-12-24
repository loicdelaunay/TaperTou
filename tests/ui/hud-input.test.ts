import { describe, expect, it } from 'vitest';
import { actionOf, relabel, trioFor, type KeyPress } from '../../src/ui/hud/input';

/** Ce que le navigateur envoie quand on presse la touche placée en `code` : la lettre dépend du clavier. */
const AZERTY: Record<string, string> = { KeyQ: 'a', KeyW: 'z', KeyE: 'e', KeyT: 't', KeyV: 'v', KeyF: 'f', KeyM: ',', Semicolon: 'm', Digit1: '&', Digit2: 'é', Digit7: 'è' };
const QWERTY: Record<string, string> = { KeyQ: 'q', KeyW: 'w', KeyE: 'e', KeyT: 't', KeyV: 'v', KeyF: 'f', KeyM: 'm', Semicolon: ';', Digit1: '1', Digit2: '2', Digit7: '7' };
const RUSSIAN: Record<string, string> = { KeyQ: 'й', KeyT: 'е', KeyV: 'м', KeyM: 'ь' };
const on = (board: Record<string, string>, code: string, shiftKey = false): KeyPress => ({ code, key: board[code] ?? code, shiftKey });

describe('touches', () => {
  it('range la boutique et le trio des pouvoirs au même endroit sur tous les claviers', () => {
    for (const board of [AZERTY, QWERTY]) {
      expect(actionOf(on(board, 'Digit1'))).toEqual({ k: 'train', index: 0 });
      expect(actionOf(on(board, 'Digit7'))).toEqual({ k: 'train', index: 6 });
      expect(actionOf(on(board, 'KeyQ'))).toEqual({ k: 'power', slot: 0 });
      expect(actionOf(on(board, 'KeyW'))).toEqual({ k: 'power', slot: 1 });
      expect(actionOf(on(board, 'KeyE'))).toEqual({ k: 'power', slot: 2 });
    }
    expect(actionOf(on(RUSSIAN, 'KeyQ'))).toEqual({ k: 'power', slot: 0 });
  });

  it('lit T, V, M et F par leur lettre : le M d\'un clavier français n\'est pas à la place de la virgule', () => {
    expect(actionOf(on(AZERTY, 'Semicolon'))).toEqual({ k: 'mine' });
    expect(actionOf(on(AZERTY, 'KeyM'))).toBeNull();
    expect(actionOf(on(QWERTY, 'KeyM'))).toEqual({ k: 'mine' });
    expect(actionOf(on(QWERTY, 'Semicolon'))).toBeNull();
    for (const board of [AZERTY, QWERTY]) {
      expect(actionOf(on(board, 'KeyT'))).toEqual({ k: 'tech' });
      expect(actionOf(on(board, 'KeyV'))).toEqual({ k: 'evolve' });
      expect(actionOf(on(board, 'KeyF'))).toEqual({ k: 'fight' });
    }
  });

  it('revient à la position quand l\'alphabet n\'est pas latin', () => {
    expect(actionOf(on(RUSSIAN, 'KeyT'))).toEqual({ k: 'tech' });
    expect(actionOf(on(RUSSIAN, 'KeyM'))).toEqual({ k: 'mine' });
  });

  it('améliore avec Maj, sauf le géant et le champion', () => {
    expect(actionOf(on(AZERTY, 'Digit2', true))).toEqual({ k: 'upgrade', index: 1 });
    expect(actionOf(on(QWERTY, 'Digit7', true))).toBeNull();
    expect(actionOf({ code: 'Numpad3', key: '3' })).toEqual({ k: 'train', index: 2 });
  });

  it('connaît la caméra et les panneaux, et ignore le reste', () => {
    expect(actionOf({ code: 'Space', key: ' ' })).toEqual({ k: 'home' });
    expect(actionOf({ code: 'Home', key: 'Home' })).toEqual({ k: 'home' });
    expect(actionOf({ code: 'End', key: 'End' })).toEqual({ k: 'fight' });
    expect(actionOf({ code: 'ArrowLeft', key: 'ArrowLeft' })).toEqual({ k: 'move', dir: -1 });
    expect(actionOf({ code: 'Escape', key: 'Escape' })).toEqual({ k: 'menu' });
    expect(actionOf({ code: 'Tab', key: 'Tab' })).toEqual({ k: 'scores' });
    expect(actionOf({ code: 'KeyP', key: 'p' })).toBeNull();
    expect(actionOf({ code: 'Digit9', key: '9' })).toBeNull();
    expect(actionOf({ code: 'F5', key: 'F5' })).toBeNull();
  });
});

describe('lettres affichées', () => {
  it('viennent du clavier quand il se laisse lire, sinon de la langue', () => {
    expect(trioFor(new Map(Object.entries(AZERTY)), 'en')).toEqual(['A', 'Z', 'E']);
    expect(trioFor(new Map(Object.entries(QWERTY)), 'fr')).toEqual(['Q', 'W', 'E']);
    expect(trioFor(null, 'fr')).toEqual(['A', 'Z', 'E']);
    expect(trioFor(null, 'en')).toEqual(['Q', 'W', 'E']);
    expect(trioFor(new Map(), 'fr')).toEqual(['A', 'Z', 'E']);
  });

  it('se corrigent toutes à la première frappe : jamais un mélange de deux claviers', () => {
    expect(relabel(['A', 'Z', 'E'], 1, 'W')).toEqual(['Q', 'W', 'E']);
    expect(relabel(['Q', 'W', 'E'], 0, 'A')).toEqual(['A', 'Z', 'E']);
    // E est au même endroit partout : cette touche n'apprend rien.
    expect(relabel(['A', 'Z', 'E'], 2, 'E')).toEqual(['A', 'Z', 'E']);
    // Clavier inconnu : on ne corrige que ce qu'on a vu.
    expect(relabel(['Q', 'W', 'E'], 2, 'F')).toEqual(['Q', 'W', 'F']);
  });
});
