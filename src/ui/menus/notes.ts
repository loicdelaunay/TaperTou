/** Un morceau de notes de version : titre de partie, ligne de liste ou paragraphe. */
export interface NoteBlock {
  k: 'title' | 'item' | 'text';
  text: string;
}

const TITLE_MAX = 60;

/**
 * Redonne leur forme aux notes de version, qui arrivent en texte simple (plainNotes, dans electron/updater.ts). Une ligne
 * courte et sans ponctuation finale, suivie d'une ligne vide, y était un titre.
 */
export function noteBlocks(notes: string): NoteBlock[] {
  const lines = notes.split('\n').map((l) => l.trim());
  return lines.flatMap((line, i): NoteBlock[] => {
    if (line === '' || line === '•') return [];
    if (line.startsWith('• ')) return [{ k: 'item', text: line.slice(2) }];
    const title = line.length <= TITLE_MAX && !/[.!?…:;,»]$/.test(line) && lines[i + 1] === '';
    return [{ k: title ? 'title' : 'text', text: line }];
  });
}
