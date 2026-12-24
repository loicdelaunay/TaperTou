/** Mises à jour depuis les publications GitHub. Rien n'est téléchargé ni installé sans l'accord du joueur. */
import type { AppUpdater, ProgressInfo } from 'electron-updater';
import type { UpdateInfo } from '../src/app/contracts';
import { NativeError, type Failure } from './ipc';

const CHECK_MS = 8000;
const NOTES_MAX = 4000;

export class Updater {
  private readonly auto: () => AppUpdater;

  /** `load` n'est appelé que dans le jeu installé : electron-updater suppose qu'il l'est. */
  constructor(
    private readonly packaged: boolean, load: () => AppUpdater, private readonly checkMs = CHECK_MS, private readonly platform: string = process.platform,
  ) {
    let auto: AppUpdater | null = null;
    this.auto = () => {
      if (auto) return auto;
      auto = load();
      auto.autoDownload = false;
      auto.autoInstallOnAppQuit = false;
      auto.logger = null;
      return auto;
    };
  }

  /** null = à jour, hors ligne ou version de développement. Répond toujours vite : le menu n'attend pas GitHub. */
  async check(): Promise<UpdateInfo | null> {
    if (!this.packaged) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), this.checkMs)));
      const found = await Promise.race([this.auto().checkForUpdates(), late]);
      if (!found?.isUpdateAvailable) return null;
      const { version, releaseNotes, files } = found.updateInfo;
      return {
        version, notes: plainNotes(releaseNotes), size: Math.round((files[0]?.size ?? 0) / 1e5) / 10,
        // macOS refuse qu'une application non certifiée se remplace elle-même.
        ...(this.platform === 'darwin' ? { manual: true } : {}),
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async download(onProgress: (p: { percent: number; mbPerSec: number }) => void): Promise<void> {
    const auto = this.auto();
    const report = (p: ProgressInfo): void => onProgress({ percent: p.percent, mbPerSec: p.bytesPerSecond / 1e6 });
    auto.on('download-progress', report);
    try {
      await auto.downloadUpdate();
    } catch (e) {
      throw new NativeError(diagnose(e));
    } finally {
      auto.off('download-progress', report);
    }
  }

  /** Sans fenêtre d'installation, puis relance le jeu. */
  install(): void {
    this.auto().quitAndInstall(true, true);
  }
}

export function diagnose(e: unknown): Failure {
  const { code = '', message = '' } = (e ?? {}) as { code?: string; message?: string };
  const text = `${code} ${message}`;
  if (/ENOSPC/.test(text)) return 'updateDisk';
  if (/CHECKSUM|sha512/i.test(text)) return 'updateCorrupt';
  if (/net::|ENOTFOUND|EAI_AGAIN|ECONN|ENET|EHOST|ETIMEDOUT|EPIPE|socket hang up|timed? ?out|\b5\d\d\b/i.test(text)) return 'updateNetwork';
  return 'updateFailed';
}

type Notes = string | { version: string; note: string | null }[] | null | undefined;

/** Notes de version en texte simple. Elles arrivent en Markdown (latest.yml) ou en HTML (flux de GitHub). */
export function plainNotes(notes: Notes): string {
  const raw = Array.isArray(notes) ? notes.map((n) => `${n.version}\n${n.note ?? ''}`).join('\n\n') : (notes ?? '');
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return raw
    .replace(/\r/g, '')
    .replace(/<li[^>]*>\s*/gi, '\n• ')
    .replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol|li)>/gi, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, name: string) => {
      if (name[0] !== '#') return entities[name.toLowerCase()] ?? all;
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-*]\s+/gm, '$1• ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, NOTES_MAX);
}
