/**
 * Extrait de CHANGELOG.md la section d'une version, pour la page de publication et la fenêtre de mise à jour du jeu.
 * Usage : node build/release-notes.ts fichier-de-sortie.md [version]   (version de package.json par défaut)
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Texte sous « ## <version> », jusqu'au titre de même niveau suivant. */
export function releaseNotes(changelog: string, version: string): string {
  const lines = changelog.replace(/\r/g, '').split('\n');
  const start = lines.findIndex((l) => l.startsWith('## ') && l.slice(3).trim().split(/\s/)[0] === version);
  if (start < 0) throw new Error(`CHANGELOG.md n'a pas de section « ## ${version} » : ajoute-la avant de publier.`);
  const length = lines.slice(start + 1).findIndex((l) => l.startsWith('## '));
  const notes = lines.slice(start + 1, length < 0 ? undefined : start + 1 + length).join('\n').trim();
  if (!notes) throw new Error(`La section « ## ${version} » de CHANGELOG.md est vide.`);
  return notes;
}

if (import.meta.filename === process.argv[1]) {
  const root = new URL('../', import.meta.url);
  const [output, asked] = process.argv.slice(2);
  if (!output) throw new Error('Usage : node build/release-notes.ts fichier-de-sortie.md [version]');
  const version = asked ?? (JSON.parse(readFileSync(new URL('package.json', root), 'utf8')) as { version: string }).version;
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${releaseNotes(readFileSync(new URL('CHANGELOG.md', root), 'utf8'), version)}\n`);
}
