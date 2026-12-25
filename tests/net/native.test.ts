import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppUpdater } from 'electron-updater';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { releaseNotes } from '../../build/release-notes';
import { resolveAsset, serveAsset } from '../../electron/assets';
import { FAILURES, NativeError } from '../../electron/ipc';
import { diagnose, plainNotes, Updater } from '../../electron/updater';
import { defaultSize, restoreState } from '../../electron/window-state';

const read = (file: string): string => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

/** Doublure d'electron-updater : seulement ce dont le jeu se sert. */
class FakeUpdater extends EventEmitter {
  autoDownload = true;
  autoInstallOnAppQuit = true;
  logger: unknown = console;
  checkForUpdates = vi.fn(async (): Promise<unknown> => null);
  downloadUpdate = vi.fn(async (): Promise<unknown> => []);
  quitAndInstall = vi.fn();
  netSession = { closeAllConnections: vi.fn(async () => {}) };
  get real(): AppUpdater {
    return this as unknown as AppUpdater;
  }
}
/** Un fichier qui existe, en guise d'installeur. */
const HERE = fileURLToPath(import.meta.url);
const release = { version: '0.2.0', releaseNotes: '### Combats\n- **Mieux** équilibrés', files: [{ url: 'x.exe', size: 98_765_432, sha512: '' }] };

describe('mises à jour', () => {
  it('ne cherche rien dans une version de développement', async () => {
    const load = vi.fn();
    expect(await new Updater(false, load).check()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('propose la nouvelle version sans rien télécharger', async () => {
    const fake = new FakeUpdater();
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: release });
    expect(await new Updater(true, () => fake.real).check()).toEqual({ version: '0.2.0', notes: 'Combats\n• Mieux équilibrés', size: 98.8 });
    expect([fake.autoDownload, fake.autoInstallOnAppQuit]).toEqual([false, false]);
    expect(fake.downloadUpdate).not.toHaveBeenCalled();
  });

  it('distingue « à jour » de « pas de réponse », même quand GitHub se tait', async () => {
    const fake = new FakeUpdater();
    const updater = new Updater(true, () => fake.real, { checkMs: 30 });
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: false, updateInfo: release });
    expect(await updater.check()).toBeNull();
    // La version Mac arrive après les autres : ce n'est pas une panne.
    fake.checkForUpdates.mockRejectedValue(Object.assign(new Error('Cannot find latest-mac.yml'), { code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' }));
    expect(await updater.check()).toBeNull();
    fake.checkForUpdates.mockRejectedValue(new Error('net::ERR_INTERNET_DISCONNECTED'));
    await expect(updater.check()).rejects.toMatchObject({ code: 'updateNetwork' });
    fake.checkForUpdates.mockReturnValue(new Promise(() => {}));
    const t = performance.now();
    await expect(updater.check()).rejects.toMatchObject({ code: 'updateNetwork' });
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it('suit le téléchargement, puis installe sans fenêtre et relance', async () => {
    const fake = new FakeUpdater();
    fake.downloadUpdate.mockImplementation(async () => {
      fake.emit('download-progress', { percent: 42.5, bytesPerSecond: 3_500_000 });
      return [HERE];
    });
    const updater = new Updater(true, () => fake.real);
    const seen: unknown[] = [];
    await updater.download((p) => seen.push(p));
    expect(seen).toEqual([{ percent: 42.5, mbPerSec: 3.5 }]);
    expect(fake.listenerCount('download-progress')).toBe(0);
    updater.install();
    expect(fake.quitAndInstall).toHaveBeenCalledWith(true, true);
  });

  it('dit quand l’installation n’a pas commencé, au lieu de laisser cliquer dans le vide', async () => {
    const fake = new FakeUpdater();
    const updater = new Updater(true, () => fake.real);
    const outcome = (): unknown => {
      try {
        return updater.install();
      } catch (e) {
        return (e as NativeError).code;
      }
    };
    // Rien de téléchargé, ou un fichier disparu entre-temps : surtout ne pas laisser effacer le jeu en place.
    expect(outcome()).toBe('updateGone');
    fake.downloadUpdate.mockResolvedValue(['/nulle/part/TaperTou.AppImage']);
    await updater.download(() => {});
    expect(outcome()).toBe('updateGone');
    expect(fake.quitAndInstall).not.toHaveBeenCalled();
    // electron-updater ne lève rien : mot de passe refusé, dossier protégé... tout passe par son événement « error ».
    fake.on('error', () => {});
    fake.downloadUpdate.mockResolvedValue([HERE]);
    fake.quitAndInstall.mockImplementation(() => void fake.emit('error', new Error('Command pkexec exited with code 126')));
    await updater.download(() => {});
    expect(outcome()).toBe('updateInstall');
    // Le joueur réessaie, et cette fois accepte.
    fake.quitAndInstall.mockImplementation(() => {});
    expect(outcome()).toBeUndefined();
    expect(fake.listenerCount('error')).toBe(1);
  });

  it('raccroche quand plus rien n’arrive, mais laisse leur temps aux connexions lentes', async () => {
    const fake = new FakeUpdater();
    const updater = new Updater(true, () => fake.real, { stallMs: 80 });
    // Un réseau figé : ni donnée, ni erreur. Le joueur a sa réponse, et le téléchargement est vraiment annulé.
    fake.downloadUpdate.mockReturnValue(new Promise(() => {}));
    const failure = await updater.download(() => {}).catch((e: unknown) => e);
    expect((failure as NativeError).code).toBe('updateNetwork');
    expect((fake.downloadUpdate.mock.lastCall as unknown as [{ cancelled: boolean }])[0].cancelled).toBe(true);
    expect(fake.netSession.closeAllConnections).toHaveBeenCalledOnce();
    // Trois fois le délai, mais des nouvelles à temps : on ne coupe rien.
    fake.downloadUpdate.mockImplementation(async () => {
      for (let i = 1; i <= 12; i++) {
        await new Promise((r) => setTimeout(r, 20));
        fake.emit('download-progress', { percent: i, bytesPerSecond: 1000 });
      }
      return [HERE];
    });
    await updater.download(() => {});
    expect(fake.netSession.closeAllConnections).toHaveBeenCalledOnce();
  });

  it('explique un échec de téléchargement', async () => {
    const fake = new FakeUpdater();
    fake.downloadUpdate.mockRejectedValue(Object.assign(new Error('sha512 checksum mismatch'), { code: 'ERR_CHECKSUM_MISMATCH' }));
    const failure = await new Updater(true, () => fake.real).download(() => {}).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(NativeError);
    expect((failure as NativeError).code).toBe('updateCorrupt');
    expect(fake.listenerCount('download-progress')).toBe(0);
  });

  it.each([
    [{ code: 'ENOSPC', message: 'no space left' }, 'updateDisk'],
    [new Error('net::ERR_CONNECTION_RESET'), 'updateNetwork'],
    [{ code: 'ENOTFOUND', message: 'getaddrinfo' }, 'updateNetwork'],
    [new Error('503 Service Unavailable'), 'updateNetwork'],
    [new Error('quoi encore'), 'updateFailed'],
    [undefined, 'updateFailed'],
  ])('range %o dans %s', (error, code) => {
    expect(diagnose(error)).toBe(code);
  });

  it('chaque échec est expliqué en français et en anglais', () => {
    for (const { fr, en } of Object.values(FAILURES)) {
      expect(fr.length).toBeGreaterThan(20);
      expect(en.length).toBeGreaterThan(20);
    }
  });
});

describe('notes de version', () => {
  it('lit le HTML du flux de GitHub', () => {
    const html = '<h3>Combats</h3>\n<ul>\n<li><strong>Moins</strong> d&#39;esquives &amp; plus de b&eacute;ton</li>\n<li>5 &lt; 6</li>\n</ul>\n<p>Merci !<br>À&nbsp;bientôt</p>';
    expect(plainNotes(html)).toBe("Combats\n\n• Moins d'esquives & plus de b&eacute;ton\n\n• 5 < 6\n\nMerci !\nÀ bientôt");
    expect(plainNotes([{ version: '0.3.0', note: '- a' }, { version: '0.2.0', note: null }])).toBe('0.3.0\n• a\n\n0.2.0');
    expect(plainNotes(null)).toBe('');
  });

  it('lit le Markdown de CHANGELOG.md, liens et mise en forme compris', () => {
    expect(plainNotes('## Titre\n\n- un [lien](https://a.fr) et `du code`\n  - __dessous__\n\n\n\nFin')).toBe('Titre\n\n• un lien et du code\n  • dessous\n\nFin');
  });

  it('la version actuelle a sa section, propre une fois affichée dans le jeu', () => {
    const { version } = JSON.parse(read('package.json')) as { version: string };
    const notes = releaseNotes(read('CHANGELOG.md'), version);
    expect(notes).not.toMatch(/^## /m);
    expect(plainNotes(notes)).not.toMatch(/\*\*|^#|^- |<|\]\(/m);
  });

  it('isole une section et refuse celle qui manque', () => {
    const log = '# Nouveautés\r\n\r\n## 1.1.0 (mai)\r\n\r\n- b\r\n\r\n### Détails\r\n\r\n- c\r\n\r\n## 1.0.0\r\n\r\n- a\r\n\r\n## 0.9.0\r\n';
    expect(releaseNotes(log, '1.1.0')).toBe('- b\n\n### Détails\n\n- c');
    expect(releaseNotes(log, '1.0.0')).toBe('- a');
    expect(() => releaseNotes(log, '1.0')).toThrow(/pas de section/);
    expect(() => releaseNotes(log, '0.9.0')).toThrow(/vide/);
  });
});

describe('page servie par app://', () => {
  const root = path.join(mkdtempSync(path.join(tmpdir(), 'tapertou-')), 'renderer');
  beforeAll(() => {
    mkdirSync(path.join(root, 'été'), { recursive: true });
    writeFileSync(path.join(root, 'index.html'), '<!doctype html>');
    writeFileSync(path.join(root, 'été', 'son 1.ogg'), '0123456789');
    writeFileSync(path.join(root, '..', 'secret.txt'), 'non');
  });
  afterAll(() => rmSync(path.dirname(root), { recursive: true, force: true }));

  it('reste dans son dossier', () => {
    expect(resolveAsset(root, 'app://game/')).toBe(path.join(root, 'index.html'));
    expect(resolveAsset(root, 'app://game/a/../index.html')).toBe(path.join(root, 'index.html'));
    for (const url of ['app://game/..%2fsecret.txt', 'app://game/%2e%2e%2fsecret.txt', 'app://autre/index.html', 'app://game/%E0%A4%A', 'n’importe quoi']) {
      expect(resolveAsset(root, url)).toBeNull();
    }
  });

  const get = (url: string, range?: string): Promise<Response> => serveAsset(root, new Request(url, range ? { headers: { range } } : {}));

  it('donne le type, la politique de sécurité et les morceaux demandés', async () => {
    const page = await get('app://game/');
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('content-security-policy')).toMatch(/script-src 'self';.*connect-src 'self' data: blob: ws:/);
    const sound = 'app://game/%C3%A9t%C3%A9/son%201.ogg';
    expect(await (await get(sound)).text()).toBe('0123456789');
    const part = await get(sound, 'bytes=2-4');
    expect([part.status, await part.text(), part.headers.get('content-range')]).toEqual([206, '234', 'bytes 2-4/10']);
    const rest = await get(sound, 'bytes=7-');
    expect([await rest.text(), rest.headers.get('content-range')]).toEqual(['789', 'bytes 7-9/10']);
    expect((await get(sound, 'bytes=20-')).status).toBe(416);
    expect((await get('app://game/absent.png')).status).toBe(404);
  });
});

describe('fenêtre', () => {
  const screens = [{ x: 0, y: 0, width: 1920, height: 1040 }];
  const saved = (bounds: object, more: object = {}): string => JSON.stringify({ bounds, maximized: false, fullscreen: false, ...more });

  it('retrouve sa place et son mode', () => {
    const bounds = { x: 100, y: 50, width: 1280, height: 720 };
    expect(restoreState(saved(bounds, { maximized: true }), screens)).toEqual({ bounds, maximized: true, fullscreen: false });
  });

  it('tient sur un petit écran : la barre de titre reste à portée de souris', () => {
    expect(defaultSize({ width: 2560, height: 1400 })).toEqual({ width: 1600, height: 900 });
    // Portable courant : 1920 sur 1080 agrandi à 125 %.
    expect(defaultSize({ width: 1536, height: 824 })).toEqual({ width: 1536, height: 824 });
  });

  it('démarre en plein écran la première fois', () => {
    expect(restoreState('', screens)).toEqual({ bounds: null, maximized: false, fullscreen: true });
  });

  it.each([
    ['écran débranché', saved({ x: 2500, y: 50, width: 1280, height: 720 })],
    ['presque entièrement dehors', saved({ x: 1850, y: 50, width: 1280, height: 720 })],
    ['barre de titre au-dessus de l’écran', saved({ x: 100, y: -500, width: 1280, height: 720 })],
    ['barre de titre sous l’écran', saved({ x: 100, y: 1035, width: 1280, height: 720 })],
    ['trop petite', saved({ x: 0, y: 0, width: 200, height: 100 })],
    ['valeurs absurdes', saved({ x: null, y: 'a', width: 1280, height: 720 })],
    ['fichier abîmé', '{"bounds":'],
  ])('revient au centre : %s', (_, json) => {
    expect(restoreState(json, screens).bounds).toBeNull();
  });
});
