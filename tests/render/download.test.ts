import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchAsset, insist } from '../../src/app/assets';
import { mirroredIn } from '../../src/render/units/sheets';

/** Serveur de théâtre : un code de réponse par demande, null quand la connexion est coupée. */
function server(...lines: (number | null)[]): ReturnType<typeof vi.fn> {
  const ask = vi.fn(async () => {
    const code = lines.shift() ?? null;
    if (code === null) throw new TypeError('Failed to fetch');
    return new Response(code === 200 ? 'dessin' : 'oups', { status: code });
  });
  vi.stubGlobal('fetch', ask);
  return ask;
}
afterEach(() => void vi.unstubAllGlobals());

describe('téléchargement des images', () => {
  it('recommence quand la connexion ou le serveur flanche', async () => {
    const ask = server(null, 503, 200);
    expect(await (await fetchAsset('a.webp', [0, 0]))?.text()).toBe('dessin');
    expect(ask).toHaveBeenCalledTimes(3);
  });
  it('n’insiste pas pour un fichier qui n’existe pas', async () => {
    const ask = server(404, 200);
    expect(await fetchAsset('a.webp', [0, 0])).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
  });
  it('finit par renoncer, et le dit : ce n’est pas un fichier absent', async () => {
    const ask = server(null, null, null, 200);
    await expect(fetchAsset('a.webp', [0, 0])).rejects.toThrow('Failed to fetch');
    expect(ask).toHaveBeenCalledTimes(3);
  });
  it('repart dès que le réseau revient, sans attendre la fin de sa pause', async () => {
    const page = new EventTarget();
    vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
    vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page));
    const ask = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('coupé')).mockResolvedValue('arrivé');
    const got = insist(ask, [3600_000]);
    await vi.waitFor(() => expect(ask).toHaveBeenCalled());
    page.dispatchEvent(new Event('online'));
    expect(await got).toBe('arrivé');
  });
});

describe('poses dessinées à l’envers', () => {
  it('se retrouvent aussi quand la version web a ajouté une empreinte au nom de la planche', () => {
    expect(mirroredIn('units/undead_5_heavy.webp')).toHaveLength(1);
    expect(mirroredIn('units/undead_5_heavy.0123456789.webp')).toEqual(mirroredIn('units/undead_5_heavy.webp'));
    expect(mirroredIn('units/humans_0_melee.0123456789.webp')).toEqual([]);
  });
});
