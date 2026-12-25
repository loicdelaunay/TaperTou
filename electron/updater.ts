/** Mises à jour depuis les publications GitHub. Rien n'est téléchargé ni installé sans l'accord du joueur. */
import { existsSync } from 'node:fs';
import { CancellationToken, type AppUpdater, type ProgressInfo } from 'electron-updater';
import type { UpdateInfo } from '../src/app/contracts';
import { NativeError, type Failure } from './ipc';

const NOTES_MAX = 4000;

interface Tuning {
  /** Temps laissé à GitHub pour répondre. Le menu s'affiche sans attendre : autant être patient avec les connexions lentes. */
  checkMs: number;
  /** Un réseau figé ne signale aucune erreur : sans rien recevoir pendant ce temps, on raccroche et le joueur peut réessayer. */
  stallMs: number;
  platform: string;
}

export class Updater {
  private readonly auto: () => AppUpdater;
  private readonly tuning: Tuning;
  /** Mise à jour téléchargée, prête à installer. */
  private file: string | undefined;

  /** `load` n'est appelé que dans le jeu installé : electron-updater suppose qu'il l'est. */
  constructor(private readonly packaged: boolean, load: () => AppUpdater, tuning: Partial<Tuning> = {}) {
    this.tuning = { checkMs: 20_000, stallMs: 60_000, platform: process.platform, ...tuning };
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

  /** null = à jour, ou version de développement. Lève une erreur si GitHub ne répond pas, au plus tard après `checkMs`. */
  async check(): Promise<UpdateInfo | null> {
    if (!this.packaged) return null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new NativeError('updateNetwork')), this.tuning.checkMs)));
      const found = await Promise.race([this.auto().checkForUpdates(), late]);
      if (!found?.isUpdateAvailable) return null;
      const { version, releaseNotes, files } = found.updateInfo;
      return {
        version, notes: plainNotes(releaseNotes), size: Math.round((files[0]?.size ?? 0) / 1e5) / 10,
        // macOS refuse qu'une application non certifiée se remplace elle-même.
        ...(this.tuning.platform === 'darwin' ? { manual: true } : {}),
      };
    } catch (e) {
      // Publiée, mais pas encore pour ce système : la version Mac arrive un peu après les autres. Rien de neuf pour ce joueur.
      if ((e as { code?: string } | null)?.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') return null;
      throw e instanceof NativeError ? e : new NativeError(diagnose(e));
    } finally {
      clearTimeout(timer);
    }
  }

  async download(onProgress: (p: { percent: number; mbPerSec: number }) => void): Promise<void> {
    const auto = this.auto();
    const token = new CancellationToken();
    let hangUp = (): void => {};
    const stalled = new Promise<never>((_, reject) => {
      hangUp = () => {
        // L'un arrête le téléchargement complet, l'autre celui des seuls morceaux changés. Dans tous les cas, le joueur a sa réponse.
        token.cancel();
        void auto.netSession.closeAllConnections();
        reject(new NativeError('updateNetwork'));
      };
    });
    let timer = setTimeout(hangUp, this.tuning.stallMs);
    const report = (p: ProgressInfo): void => {
      clearTimeout(timer);
      timer = setTimeout(hangUp, this.tuning.stallMs);
      onProgress({ percent: p.percent, mbPerSec: p.bytesPerSecond / 1e6 });
    };
    auto.on('download-progress', report);
    try {
      [this.file] = await Promise.race([auto.downloadUpdate(token), stalled]);
    } catch (e) {
      throw e instanceof NativeError ? e : new NativeError(diagnose(e));
    } finally {
      clearTimeout(timer);
      auto.off('download-progress', report);
    }
  }

  /**
   * Sans fenêtre d'installation, puis relance le jeu. Lève une erreur si l'installation n'a pas commencé : electron-updater
   * n'en dit rien, et le joueur cliquerait dans le vide.
   */
  install(): void {
    // Sous Linux, l'ancien jeu est effacé avant que le nouveau prenne sa place : autant être sûr que celui-ci est là.
    if (!this.file || !existsSync(this.file)) throw new NativeError('updateGone');
    const auto = this.auto();
    let failed = false;
    const note = (): void => void (failed = true);
    auto.on('error', note);
    try {
      auto.quitAndInstall(true, true);
    } finally {
      auto.off('error', note);
    }
    if (failed) throw new NativeError('updateInstall');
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
