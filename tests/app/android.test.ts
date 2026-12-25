import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settleInAndroid, type Shell } from '../../src/app/android';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

/** L'appli, jouée à la main. */
function shell() {
  const calls: string[] = [];
  const log = (name: string) => (...a: unknown[]): void => void calls.push([name, ...a].join(' '));
  const s: Shell = { version: () => '0.1.5', edges: () => '12,14,0,44', check: log('check'), download: log('download'), install: log('install'), share: log('share'), open: log('open'), quit: log('quit') };
  return { s, calls };
}

describe('jeu dans l’appli Android', () => {
  const style = new Map<string, string>();
  let keys: string[] = [];
  beforeEach(() => {
    style.clear();
    keys = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('KeyboardEvent', class { constructor(readonly type: string, readonly init: { key: string }) {} });
    vi.stubGlobal('document', {
      documentElement: { lang: 'fr', style: { setProperty: (k: string, v: string) => style.set(k, v) } },
      activeElement: { dispatchEvent: (e: { type: string; init: { key: string } }) => keys.push(`${e.type} ${e.init.key}`) },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ne change rien ailleurs', () => {
    settleInAndroid(undefined);
    expect(window.tapertou).toBeUndefined();
  });

  it('se présente comme un téléphone, sans réseau local', () => {
    settleInAndroid(shell().s);
    expect(window.tapertou).toMatchObject({ platform: 'android', version: '0.1.5' });
    expect(window.tapertou!.lan).toBeUndefined();
  });

  it('reprend les marges de l’écran, au départ et quand il se plie', () => {
    settleInAndroid(shell().s);
    expect(Object.fromEntries(style)).toEqual({ '--bord-t': '12px', '--bord-r': '14px', '--bord-b': '0px', '--bord-l': '44px' });
    window.tapertouDesk!.edges('8,40,8,8');
    expect(style.get('--bord-r')).toBe('40px');
    window.tapertouDesk!.edges('x,,-3,9,12');
    expect(Object.fromEntries(style)).toEqual({ '--bord-t': '8px', '--bord-r': '40px', '--bord-b': '8px', '--bord-l': '9px' });
  });

  it('attend la bonne réponse, et traduit les pannes', async () => {
    const { s, calls } = shell();
    settleInAndroid(s);
    const [news, file] = [window.tapertou!.updater.check(), window.tapertou!.updater.download(() => {})];
    expect(calls).toEqual(['check 1', 'download 2']);
    window.tapertouDesk!.answer(2, false, 'space');
    window.tapertouDesk!.answer(1, true, { version: '0.2.0', notes: '', size: 88 });
    window.tapertouDesk!.answer(1, false, 'network');
    expect(await news).toMatchObject({ version: '0.2.0' });
    await expect(file).rejects.toThrow('plus assez de place');
    const odd = window.tapertou!.updater.install();
    window.tapertouDesk!.answer(3, false, 'constructor');
    await expect(odd).rejects.toThrow('Android a refusé');
  });

  it('suit le téléchargement', () => {
    settleInAndroid(shell().s);
    const seen: number[] = [];
    void window.tapertou!.updater.download((p) => seen.push(p.percent));
    window.tapertouDesk!.progress(12.5, 3);
    window.tapertouDesk!.progress(80, 4);
    expect(seen).toEqual([12.5, 80]);
  });

  it('« retour » vaut la touche Échap', () => {
    settleInAndroid(shell().s);
    window.tapertouDesk!.back();
    expect(keys).toEqual(['keydown Escape', 'keyup Escape']);
  });
});

describe('les deux moitiés de l’appli', () => {
  const java = (name: string): string => read(`android/src/com/loicdelaunay/tapertou/${name}.java`);

  it('se connaissent par les mêmes noms', () => {
    const page = read('src/app/android.ts');
    const offered = [...java('Bridge').matchAll(/@JavascriptInterface\s+public \w+ (\w+)\(/g)].map((m) => m[1]).sort();
    expect(offered).toEqual([...page.split('export interface Shell {')[1]!.split('}')[0]!.matchAll(/^ {2}(\w+)\(/gm)].map((m) => m[1]).sort());
    // Tout code de panne envoyé par Java a son message.
    const codes = [...java('Updates').matchAll(/(?:Trouble|refuse)\("(\w+)"\)|,false,'(\w+)'\)"|\? "(\w+)" :/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    expect(codes.length).toBeGreaterThan(6);
    for (const code of codes) expect(page, code).toMatch(new RegExp(`^ {2}${code}: \\{`, 'm'));
  });

  it('servent la page avec la politique de contenu du jeu installé, sans liaison en clair', () => {
    const desktop = [...read('electron/assets.ts').split('const CSP = [')[1]!.split(']')[0]!.matchAll(/"(.+)"/g)].map((m) => m[1]).join('; ');
    const phone = java('Pages').split('POLICY = ')[1]!.split(';\n')[0]!.replace(/"\s*\+\s*"/g, '').replace(/^"|"$/g, '');
    expect(phone).toBe(desktop.replace(' ws: wss:', ' wss:'));
  });

  it('connaissent le type de tous les fichiers du jeu', () => {
    for (const ext of ['html', 'js', 'css', 'json', 'webp', 'woff2', 'ogg', 'txt']) expect(java('Pages')).toContain(`{"${ext}", `);
  });

  it('ne laissent aucune clé dans le dépôt', () => {
    expect(read('android/certificat.txt')).toMatch(/^[0-9a-f]{64}$/m);
    expect(read('.gitignore')).toMatch(/\*\.p12/);
  });
});
