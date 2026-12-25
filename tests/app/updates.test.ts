import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UpdateInfo } from '../../src/app/contracts';
import { update } from '../../src/app/store';
import { asked, askForUpdate, EVERY_MS, lookForUpdate, watchUpdates } from '../../src/app/updates';

const info = (version: string): UpdateInfo => ({ version, notes: '', size: 90 });

describe('recherche de mises à jour', () => {
  const check = vi.fn<() => Promise<UpdateInfo | null>>();
  const page = new Map<string, () => void>();
  const doc = { hidden: false, addEventListener: (e: string, cb: () => void) => page.set(e, cb), removeEventListener: (e: string) => page.delete(e) };
  let stop = (): void => {};
  beforeEach(() => {
    vi.useFakeTimers();
    check.mockReset().mockResolvedValue(null);
    update.value = { k: 'none' };
    doc.hidden = false;
    vi.stubGlobal('window', { tapertou: { updater: { check } }, addEventListener: doc.addEventListener, removeEventListener: doc.removeEventListener });
    vi.stubGlobal('document', doc);
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('cherche au démarrage, puis toutes les cinq minutes', async () => {
    stop = watchUpdates();
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(EVERY_MS - 1);
    expect(check).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(check).toHaveBeenCalledTimes(2);
    check.mockResolvedValue(info('0.2.0'));
    await vi.advanceTimersByTimeAsync(EVERY_MS);
    expect(update.value).toEqual({ k: 'offer', info: info('0.2.0') });
    stop();
    await vi.advanceTimersByTimeAsync(EVERY_MS * 3);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it('ne cherche pas dans une poche, mais dès le retour du joueur', async () => {
    stop = watchUpdates();
    doc.hidden = true;
    await vi.advanceTimersByTimeAsync(EVERY_MS * 4);
    expect(check).toHaveBeenCalledTimes(1);
    doc.hidden = false;
    page.get('visibilitychange')!();
    expect(check).toHaveBeenCalledTimes(2);
    // Un aller-retour rapide ne relance rien.
    await vi.advanceTimersByTimeAsync(1000);
    page.get('visibilitychange')!();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('remplace une annonce dépassée, sans répéter la même', async () => {
    check.mockResolvedValue(info('0.2.0'));
    await lookForUpdate();
    const first = update.value;
    await lookForUpdate();
    expect(update.value).toBe(first);
    check.mockResolvedValue(info('0.2.1'));
    await lookForUpdate();
    expect(update.value).toMatchObject({ k: 'offer', info: { version: '0.2.1' } });
  });

  it('ne dérange pas un téléchargement', async () => {
    update.value = { k: 'downloading', info: info('0.2.0'), percent: 10, mbPerSec: 1 };
    expect(await lookForUpdate()).toBe('news');
    expect(check).not.toHaveBeenCalled();
    // Commencé pendant une recherche : sa réponse arrive trop tard pour y toucher.
    update.value = { k: 'none' };
    check.mockResolvedValue(info('0.3.0'));
    const late = lookForUpdate();
    update.value = { k: 'downloading', info: info('0.2.0'), percent: 10, mbPerSec: 1 };
    await late;
    expect(update.value).toMatchObject({ k: 'downloading', info: { version: '0.2.0' } });
  });

  it('répond toujours à qui appuie sur le bouton, puis le lui rend', async () => {
    const seen: string[] = [];
    const off = asked.subscribe((s) => seen.push(s));
    expect(await askForUpdate()).toBe('fresh');
    await vi.advanceTimersByTimeAsync(7000);
    check.mockRejectedValue(new Error('hors ligne'));
    expect(await askForUpdate()).toBe('failed');
    await vi.advanceTimersByTimeAsync(7000);
    check.mockResolvedValue(info('0.2.0'));
    expect(await askForUpdate()).toBe('news');
    off();
    expect(seen).toEqual(['idle', 'busy', 'fresh', 'idle', 'busy', 'failed', 'idle', 'busy', 'news']);
  });

  it('une panne en tâche de fond ne dit rien, et deux recherches n’en font qu’une', async () => {
    check.mockRejectedValue(new Error('hors ligne'));
    stop = watchUpdates();
    void lookForUpdate();
    await vi.advanceTimersByTimeAsync(10);
    expect(check).toHaveBeenCalledTimes(1);
    expect(update.value).toEqual({ k: 'none' });
  });

  it('ne fait rien dans un navigateur', async () => {
    vi.stubGlobal('window', {});
    stop = watchUpdates();
    expect(await lookForUpdate()).toBe('fresh');
    expect(check).not.toHaveBeenCalled();
  });
});
