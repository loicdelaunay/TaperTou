import { afterEach, describe, expect, it } from 'vitest';
import { settings } from '../../src/app/store';
import { t, typeset } from '../../src/i18n/index';

const speak = (lang: 'fr' | 'en'): void => {
  settings.value = { ...settings.value, lang };
};
afterEach(() => speak('fr'));

describe('noms insérés dans une phrase', () => {
  it('accordent le « de » qui les précède, sur les affiches de bataille comme dans les menus', () => {
    const base = (name: string): string => t('hud.show.fallen', { name });
    expect(base('Zoé')).toBe('La base de Zoé est tombée !');
    expect(base('Alex')).toBe("La base d'Alex est tombée !");
    expect(base('émilie')).toBe("La base d'émilie est tombée !");
    expect(base('Yves')).toBe("La base d'Yves est tombée !");
    expect(base('Yann')).toBe('La base de Yann est tombée !');
    expect(t('hud.show.champFoe', { name: 'Les Plaignants' })).toBe('Champion des Plaignants');
    expect(t('hud.show.champFoe', { name: 'La Coalition' })).toBe('Champion de la Coalition');
    expect(t('campaign.version', { name: 'Le Comte Goutte' })).toBe('La version du Comte Goutte');
    // Rien d'autre ne bouge dans la phrase, et un nom qui commence comme un article n'en est pas un.
    expect(base('Lesly')).toBe('La base de Lesly est tombée !');
  });
  it('prennent la bonne apostrophe en anglais', () => {
    speak('en');
    expect(t('hud.show.fallen', { name: 'Alex' })).toBe("Alex's base has fallen!");
    expect(t('hud.show.champFoe', { name: 'The Plaintiffs' })).toBe("The Plaintiffs' champion");
  });
  it('s\'affichent tels quels, même avec des signes bizarres', () => {
    expect(t('hud.show.fallen', { name: '$& {name}' })).toBe('La base de $& {name} est tombée !');
  });
});

describe('typographie', () => {
  it('colle à leur mot les signes doubles, et à leur nombre les unités', () => {
    expect(typeset('Prêt ? « Oui » !')).toBe('Prêt\u00a0? «\u00a0Oui\u00a0»\u00a0!');
    expect(typeset('« L\'ami »')).toBe('«\u00a0L’ami\u00a0»');
    expect(typeset('Abats 10 000 ennemis')).toBe('Abats 10\u00a0000 ennemis');
    expect(typeset('à ses côtés (4 au maximum)')).toBe('à ses côtés (4\u00a0au maximum)');
    expect(typeset('Il manque 40 or, 3 s')).toBe('Il manque 40\u00a0or, 3\u00a0s');
    expect(typeset('Ready? 3 orders')).toBe('Ready? 3 orders');
  });
});
