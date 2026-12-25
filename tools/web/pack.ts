/**
 * Fabrique du paquet web (tools/web/build.mjs). Chaque fichier porte l'empreinte de son contenu dans son nom : les navigateurs
 * peuvent le garder pour toujours, et une mise à jour ne fait télécharger que ce qui a changé.
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

/** Les manifestes du jeu, et le dossier depuis lequel chacun désigne ses fichiers (src/app/assets.ts, src/audio/music/manifest.ts). */
export const MANIFESTS = [
  { file: 'units/units.json', from: '' },
  { file: 'art/art.json', from: '' },
  { file: 'music/manifest.json', from: 'music/' },
];

/** « loup.webp » devient « loup.0123456789.webp ». La recette nginx (deploy/web/install.sh) reconnaît ces dix chiffres. */
export function stamp(file: string, ...content: (string | Uint8Array)[]): string {
  const hash = createHash('sha256');
  for (const part of content) hash.update(part);
  const ext = path.posix.extname(file);
  return `${file.slice(0, file.length - ext.length)}.${hash.digest('hex').slice(0, 10)}${ext}`;
}

/** Tous les fichiers d'un dossier, par chemin relatif et dans un ordre qui ne dépend pas de la machine. */
export function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => !e.isDirectory())
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replaceAll(path.sep, '/'))
    .sort((a, b) => (a < b ? -1 : 1));
}

/**
 * Copie public/assets sous des noms à empreinte, et réécrit les manifestes pour qu'ils les désignent. Un fichier annoncé mais
 * absent, ou présent mais dans aucun manifeste, arrête tout : en ligne, il manquerait sans rien dire.
 * `musicRecipe` compte dans l'empreinte des musiques, dont le jumeau MP3 porte le même nom : une autre recette, un autre nom.
 */
export function stampAssets(from: string, to: string, musicRecipe: string): void {
  const files = new Set(filesIn(from));
  const used = new Set(MANIFESTS.map((m) => m.file));
  for (const manifest of MANIFESTS) {
    const json: unknown = JSON.parse(readFileSync(path.join(from, manifest.file), 'utf8'), (key, value: unknown) => {
      if (key !== 'file' || typeof value !== 'string') return value;
      const file = manifest.from + value;
      if (!files.has(file)) throw new Error(`${manifest.file} annonce ${file}, absent de ${from}.`);
      used.add(file);
      const named = stamp(value, readFileSync(path.join(from, file)), file.endsWith('.ogg') ? musicRecipe : '');
      cpSync(path.join(from, file), path.join(to, manifest.from + named));
      return named;
    });
    mkdirSync(path.dirname(path.join(to, manifest.file)), { recursive: true });
    writeFileSync(path.join(to, manifest.file), JSON.stringify(json));
  }
  const forgotten = [...files].filter((f) => !used.has(f));
  if (forgotten.length > 0) throw new Error(`Dans aucun manifeste : ${forgotten.join(', ')}.`);
}

/** Archive .tar.gz d'un dossier, qui ne dépend que de son contenu : noms triés, ni propriétaire ni droits particuliers, une seule date. */
export function tarball(dir: string, seconds: number): Buffer {
  const blocks: Buffer[] = [];
  const add = (name: string, folder: boolean, data: Buffer): void => {
    if (Buffer.byteLength(name) > 100) throw new Error(`Nom trop long pour une archive : ${name}`);
    const head = Buffer.alloc(512);
    const octal = (value: number, at: number, digits: number): void => void head.write(value.toString(8).padStart(digits, '0'), at);
    head.write(name);
    octal(folder ? 0o755 : 0o644, 100, 7);
    octal(0, 108, 7);
    octal(0, 116, 7);
    octal(data.length, 124, 11);
    octal(seconds, 136, 11);
    head.write(folder ? '5' : '0', 156);
    head.write('ustar\u000000', 257);
    // La somme de contrôle se calcule comme si sa propre place était remplie d'espaces.
    head.write(' '.repeat(8), 148);
    head.write(`${head.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\u0000`, 148);
    blocks.push(head, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  };
  const seen = new Set(['.']);
  for (const file of filesIn(dir)) {
    const folders: string[] = [];
    for (let up = path.posix.dirname(file); !seen.has(up); up = path.posix.dirname(up)) {
      seen.add(up);
      folders.unshift(up);
    }
    for (const folder of folders) add(`${folder}/`, true, Buffer.alloc(0));
    add(file, false, readFileSync(path.join(dir, file)));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]), { level: 9 });
}
