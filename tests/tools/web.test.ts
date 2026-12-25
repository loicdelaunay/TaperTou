import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { serveAsset } from '../../electron/assets';
import { filesIn, MANIFESTS, stamp, stampAssets, tarball } from '../../tools/web/pack';

const root = fileURLToPath(new URL('../..', import.meta.url));
const lab = mkdtempSync(path.join(tmpdir(), 'tapertou-paquet-'));
afterAll(() => rmSync(lab, { recursive: true, force: true }));

const from = path.join(lab, 'assets');
const to = path.join(lab, 'web');
const put = (file: string, data: string): void => {
  mkdirSync(path.dirname(path.join(from, file)), { recursive: true });
  writeFileSync(path.join(from, file), data);
};
const json = (file: string): unknown => JSON.parse(readFileSync(path.join(to, file), 'utf8'));
/** Nouveau nom de chaque fichier après un passage de stampAssets. */
function names(recipe = 'mp3'): Record<string, string> {
  rmSync(to, { recursive: true, force: true });
  stampAssets(from, to, recipe);
  return Object.fromEntries(filesIn(to).map((f) => [f.replace(/\.[0-9a-f]{10}\./, '.'), f]));
}

beforeEach(() => {
  rmSync(from, { recursive: true, force: true });
  put('units/units.json', JSON.stringify({ lola: { file: 'units/lola.webp', k: 2, frames: [[0, 0, 5, 5, 1.5, 5]] }, kevin: { file: 'units/kevin.webp', k: 1 } }));
  put('art/art.json', JSON.stringify({ wall_0: { file: 'art/wall_0.webp', names: ['file', 'x'] } }));
  put('music/manifest.json', JSON.stringify({ tracks: [{ id: 'menu', file: 'menu.ogg', gain: 0.9 }] }));
  for (const file of ['units/lola.webp', 'units/kevin.webp', 'art/wall_0.webp', 'music/menu.ogg']) put(file, `contenu de ${file}`);
});

describe('noms à empreinte', () => {
  it('ne changent qu’avec le contenu', () => {
    expect(stamp('units/loup.webp', 'a')).toMatch(/^units\/loup\.[0-9a-f]{10}\.webp$/);
    expect(stamp('units/loup.webp', 'a')).toBe(stamp('units/loup.webp', 'a'));
    expect(stamp('units/loup.webp', 'a')).not.toBe(stamp('units/loup.webp', 'b'));
  });

  it('les manifestes désignent les fichiers renommés, et rien d’autre ne bouge', () => {
    const named = names();
    expect(filesIn(to)).toHaveLength(7);
    expect(json('units/units.json')).toEqual({ lola: { file: named['units/lola.webp'], k: 2, frames: [[0, 0, 5, 5, 1.5, 5]] }, kevin: { file: named['units/kevin.webp'], k: 1 } });
    expect(json('art/art.json')).toEqual({ wall_0: { file: named['art/wall_0.webp'], names: ['file', 'x'] } });
    expect(json('music/manifest.json')).toEqual({ tracks: [{ id: 'menu', file: named['music/menu.ogg']!.slice('music/'.length), gain: 0.9 }] });
    expect(readFileSync(path.join(to, named['units/lola.webp']!), 'utf8')).toBe('contenu de units/lola.webp');
  });

  it('une image retouchée est la seule à changer de nom', () => {
    const before = names();
    put('units/lola.webp', 'retouchée');
    const after = names();
    expect(Object.keys(after).filter((f) => after[f] !== before[f])).toEqual(['units/lola.webp']);
  });

  it('une autre recette de MP3 renomme les musiques, et elles seules', () => {
    const before = names();
    const after = names('mp3 plus léger');
    expect(Object.keys(after).filter((f) => after[f] !== before[f])).toEqual(['music/menu.ogg']);
  });

  it('un fichier absent ou oublié arrête la construction', () => {
    rmSync(path.join(from, 'units/kevin.webp'));
    expect(() => names()).toThrow('units/kevin.webp');
    put('units/kevin.webp', 'de retour');
    put('art/perdu.webp', 'dans aucun manifeste');
    expect(() => names()).toThrow('art/perdu.webp');
  });
});

describe('archive', () => {
  it('est la même d’une fois sur l’autre, sans rien de la machine', () => {
    names();
    const archive = path.join(lab, 'essai.tar.gz');
    writeFileSync(archive, tarball(to, 1_700_000_000));
    names();
    expect(tarball(to, 1_700_000_000).equals(readFileSync(archive))).toBe(true);
    const list = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n');
    expect(list.filter((f) => !f.endsWith('/'))).toEqual(filesIn(to));
    expect(list.filter((f) => f.endsWith('/'))).toEqual(['art/', 'music/', 'units/']);
    const details = execFileSync('tar', ['--numeric-owner', '-tvzf', archive], { encoding: 'utf8' }).trim().split('\n');
    for (const line of details) expect(line).toMatch(/^(-rw-r--r--|drwxr-xr-x)\s+(\d+\s+)?0[/\s]+0\s/);
  });

  it('rend chaque fichier à l’octet près', () => {
    put('units/lola.webp', 'x'.repeat(512));
    put('units/kevin.webp', '');
    names();
    const out = path.join(lab, 'ouvert');
    mkdirSync(out);
    writeFileSync(path.join(lab, 'octets.tar.gz'), tarball(to, 1_700_000_000));
    execFileSync('tar', ['-xzf', path.join(lab, 'octets.tar.gz'), '-C', out]);
    expect(filesIn(out)).toEqual(filesIn(to));
    for (const file of filesIn(to)) expect(readFileSync(path.join(out, file)).equals(readFileSync(path.join(to, file)))).toBe(true);
  });
});

describe('contrôle du paquet', () => {
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
  const release = path.join(lab, 'release');
  const web = path.join(lab, 'site');
  /** Un petit site complet, abîmé par `spoil`, mis en paquet puis contrôlé : ce que dit tools/web/check.mjs. */
  function verdict(spoil: () => void, announce: object = {}): string {
    rmSync(web, { recursive: true, force: true });
    stampAssets(from, path.join(web, 'assets'), 'mp3');
    for (const file of filesIn(web)) if (file.endsWith('.ogg')) writeFileSync(path.join(web, file.replace(/ogg$/, 'mp3')), 'mp3');
    writeFileSync(path.join(web, 'assets/index.0123456789.js'), 'import("./suite.0123456789.js")');
    writeFileSync(path.join(web, 'assets/suite.0123456789.js'), '1');
    writeFileSync(path.join(web, 'assets/share.0123456789.jpg'), 'jpg');
    writeFileSync(path.join(web, 'licences.txt'), 'licences');
    writeFileSync(path.join(web, 'version.json'), JSON.stringify({ version }));
    writeFileSync(path.join(web, 'index.html'),
      '<script src="./assets/index.0123456789.js"></script><meta property="og:url" content="https://exemple.fr/jeu/"><meta property="og:image" content="https://exemple.fr/jeu/assets/share.0123456789.jpg">');
    spoil();
    const archive = tarball(web, 1_700_000_000);
    const file = `TaperTou-${version}-web.tar.gz`;
    mkdirSync(release, { recursive: true });
    writeFileSync(path.join(release, file), archive);
    writeFileSync(path.join(release, 'latest-web.json'), JSON.stringify({ version, file, sha256: createHash('sha256').update(archive).digest('hex'), size: archive.length, ...announce }));
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(root, 'tools/web/check.mjs'), release], { encoding: 'utf8' });
    expect(status).toBe(stderr === '' ? 0 : 1);
    return stderr || stdout;
  }
  const erase = (start: string) => (): void => rmSync(path.join(web, filesIn(web).find((f) => f.startsWith(start))!));

  it('accepte un paquet complet', () => {
    expect(verdict(() => {})).toContain('tous là, tous utiles');
  });

  it('voit ce qui manque, ce qui traîne et une annonce fausse', () => {
    expect(verdict(erase('assets/units/lola'))).toMatch(/units\.json demande assets\/units\/lola\.\w+\.webp, absent/);
    expect(verdict(erase('assets/music/menu.'))).toMatch(/manifest\.json demande assets\/music\/menu\.\w+\.mp3, absent/);
    expect(verdict(erase('assets/suite'))).toContain('index.0123456789.js demande assets/suite.0123456789.js, absent');
    expect(verdict(erase('assets/share'))).toContain('og:image demande');
    expect(verdict(erase('licences'))).toContain('il manque licences.txt');
    expect(verdict(() => writeFileSync(path.join(web, 'assets/oubli.0123456789.webp'), 'x'))).toContain('rien ne se sert de assets/oubli');
    expect(verdict(() => writeFileSync(path.join(web, '.cache'), 'x'))).toContain('nom refusé par le serveur : .cache');
    expect(verdict(() => {}, { sha256: '0'.repeat(64) })).toContain("n'est pas celle de");
    expect(verdict(() => {}, { version: '9.9.9' })).toContain('annonce 9.9.9');
  });
});

/** Le paquet et la recette de nginx sont écrits à deux endroits : ils doivent parler des mêmes fichiers. */
describe('recette de nginx', () => {
  const script = readFileSync(path.join(root, 'deploy/web/install.sh'), 'utf8');

  it('garde pour toujours les noms à empreinte, et eux seuls', () => {
    const pattern = new RegExp(/location ~ "(.+)\\\$" \{/.exec(script)![1]! + '$');
    for (const name of ['units/lola.webp', 'art/icons_1.webp', 'music/age0b.ogg', 'music/age0b.mp3', 'assets/index.js']) expect(stamp(name, 'x')).toMatch(pattern);
    for (const name of ['index.html', 'version.json', 'licences.txt', ...MANIFESTS.map((m) => m.file)]) expect(name).not.toMatch(pattern);
  });

  it('l’installateur accepte les mêmes noms que le contrôle du paquet', () => {
    const accepted = /grep -vE -m 1 '(.+?)' "\$tmp\/names"/.exec(script)![1]!;
    expect(readFileSync(path.join(root, 'tools/web/check.mjs'), 'utf8')).toContain(`/${accepted.replaceAll('/', '\\/')}/.test(name)`);
  });

  it('a la politique de contenu du jeu installé, sauf qu’elle ne joint que son serveur de jeu', async () => {
    const desktop = (await serveAsset(path.resolve(root), new Request('app://game/package.json'))).headers.get('content-security-policy')!;
    const web = /Content-Security-Policy \\"(.+?)\\" always/.exec(script)![1]!;
    // Le jeu installé peut joindre n'importe quel serveur de jeu ; le site, seulement le sien.
    expect(desktop).toContain(' ws: wss:');
    expect(web).toBe(desktop.replace(' ws: wss:', ' wss://$DOMAIN'));
  });

  it('connaît le type de tous les fichiers du jeu', () => {
    const types = new Set([.../\n {4}types \{\n([^}]+)\}/.exec(script)![1]!.matchAll(/ (\w+);/g)].map((m) => m[1]!));
    const used = new Set(filesIn(path.join(root, 'public')).map((f) => path.extname(f).slice(1)));
    for (const ext of [...used, 'html', 'js', 'css', 'woff2', 'woff', 'mp3', 'png', 'jpg', 'txt']) expect(types).toContain(ext);
  });
});
