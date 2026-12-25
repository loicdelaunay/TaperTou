/** Les comptes dans un dossier : un fichier par compte. Une coupure de courant laisse l'ancien fichier ou le nouveau, jamais un mélange. */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Account, AccountStore } from './accounts';

const NAME = /^[0-9a-f]{64}\.json$/;

export class Files implements AccountStore {
  private readonly names: Set<string>;
  private serial = 0;

  /** Lève une erreur si le dossier est inutilisable : mieux vaut le savoir au démarrage. */
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const all = readdirSync(dir);
    // Restes d'une écriture coupée.
    for (const f of all) if (/^[0-9a-f]{64}\.\d+\.neuf$/.test(f)) rmSync(path.join(dir, f), { force: true });
    this.names = new Set(all.filter((f) => NAME.test(f)));
  }

  get size(): number {
    return this.names.size;
  }

  keys(): string[] {
    return [...this.names].map((n) => n.slice(0, 64));
  }

  async read(key: string): Promise<Account | null> {
    const name = `${key}.json`;
    if (!this.names.has(name)) return null;
    return JSON.parse(await readFile(path.join(this.dir, name), 'utf8')) as Account;
  }

  async write(key: string, account: Account): Promise<void> {
    const file = path.join(this.dir, `${key}.json`);
    const fresh = path.join(this.dir, `${key}.${++this.serial}.neuf`);
    try {
      const f = await open(fresh, 'wx', 0o600);
      try {
        await f.writeFile(JSON.stringify(account));
        await f.sync();
      } finally {
        await f.close();
      }
      await rename(fresh, file);
      // Le changement de nom aussi doit survivre à une coupure de courant.
      const d = await open(this.dir, 'r');
      await d.sync().finally(() => d.close());
    } catch (e) {
      await rm(fresh, { force: true }).catch(() => {});
      throw e;
    }
    this.names.add(`${key}.json`);
  }

  async remove(key: string): Promise<void> {
    await rm(path.join(this.dir, `${key}.json`), { force: true });
    this.names.delete(`${key}.json`);
  }
}
