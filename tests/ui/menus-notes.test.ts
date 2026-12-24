import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { releaseNotes } from '../../build/release-notes';
import { plainNotes } from '../../electron/updater';
import { noteBlocks } from '../../src/ui/menus/notes';

const root = new URL('../../', import.meta.url);
const { version } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as { version: string };

describe('notes de version dans le jeu', () => {
  it('retrouve titres, listes et paragraphes dans le texte simple', () => {
    expect(noteBlocks('Une grosse mise à jour.\n\nAu programme\n\n• Des sandales\n• Un pont\n\nMerci à tous !')).toEqual([
      { k: 'text', text: 'Une grosse mise à jour.' }, { k: 'title', text: 'Au programme' }, { k: 'item', text: 'Des sandales' }, { k: 'item', text: 'Un pont' }, { k: 'text', text: 'Merci à tous !' },
    ]);
  });
  it('ne prend pas pour un titre une phrase courte au milieu d’un paragraphe', () => {
    expect(noteBlocks('Voici\nla suite.').map((b) => b.k)).toEqual(['text', 'text']);
  });
  it('se passe d’une puce laissée vide par une coupe', () => expect(noteBlocks('• Un\n•')).toEqual([{ k: 'item', text: 'Un' }]));
  it('affiche les vraies notes de cette version, chaque partie du journal à sa place', () => {
    const md = releaseNotes(readFileSync(new URL('CHANGELOG.md', root), 'utf8'), version);
    const blocks = noteBlocks(plainNotes(md));
    expect(blocks.filter((b) => b.k === 'title').map((b) => b.text)).toEqual([...md.matchAll(/^### (.+)$/gm)].map((m) => m[1]));
    expect(blocks.filter((b) => b.k === 'item')).toHaveLength([...md.matchAll(/^- /gm)].length);
    expect(blocks.some((b) => /[*#`]/.test(b.text))).toBe(false);
  });
});
