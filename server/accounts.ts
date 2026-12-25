/**
 * Comptes des joueurs : un identifiant, un mot de passe et une progression, que le joueur retrouve sur tous ses appareils.
 *
 * Aucune adresse e-mail n'est demandée. Le mot de passe, le code de secours et les laissez-passer ne sont gardés que sous une forme dont
 * on ne peut pas les retrouver. Le profil est rangé tel quel, sans être compris : ajouter une statistique au jeu ne change rien ici.
 *
 * Ouvert à tout Internet : chaque provenance, et chaque compte, a un nombre d'essais compté. Rien de tout cela n'est écrit.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { ACCOUNT_VERSION, loginKey, passwordFlaw, type AccountAnswer, type AccountAsk, type AccountProblem, type AccountReply, type Push } from '../src/net/account';
import { CODE_LETTERS } from '../src/net/protocol';
import { systemClock, type Clock } from '../src/net/server';

/** Poids maximal d'un profil : un joueur de longue date en occupe un ou deux Ko. */
export const PROFILE_MAX = 12 * 1024;
const PROFILE_DEPTH = 5;
/** Appareils reliés à un même compte. Au-delà, le plus anciennement vu sort. */
const SESSIONS_MAX = 12;
const SESSION_DAYS = 400;
/** Envois dont on se souvient, pour reconnaître celui dont la réponse s'est perdue. */
const PUSHES_MAX = 24;
const DAY = 86_400_000;
const RECOVERY_LENGTH = 16;
/** Un compte où rien n'a jamais été envoyé, après ce temps, ne sert à personne. */
const EMPTY_DAYS = 30;
/** Un abonné IPv6 en reçoit souvent des milliers de blocs : un voisinage les réunit, avec une réserve un peu plus large. */
const WIDE = 4;
const wide = (from: string): string => (from.includes(':') ? from.split(':').slice(0, 3).join(':') : from);

export interface AccountLimits {
  accounts: number;
  /** Comptes créés : réserve, et secondes pour en regagner une. Par provenance, puis pour tout le monde. */
  creations: number;
  creationSeconds: number;
  creationsAll: number;
  creationAllSeconds: number;
  /** Mots de passe et codes essayés, justes ou faux, par provenance. */
  tries: number;
  trySeconds: number;
  /** Échecs de connexion sur un même compte, d'où qu'ils viennent : deviner à plusieurs machines n'avance pas plus vite. */
  misses: number;
  missSeconds: number;
  /** Une fois ces échecs épuisés, chaque voisinage garde quelques essais à lui : harceler un compte n'enferme pas son joueur dehors. */
  spare: number;
  spareSeconds: number;
  /** Calculs de mot de passe à la fois, et en attente. Chacun occupe 32 Mo et un processeur pendant un dixième de seconde. */
  hashing: number;
  waiting: number;
  /** Dont, pour un même voisinage : une foule n'occupe pas toute la file. */
  waitingEach: number;
  /** Demandes en attente sur un même compte. */
  queue: number;
}
export const ACCOUNT_LIMITS: AccountLimits = {
  accounts: 20_000, creations: 5, creationSeconds: 1200, creationsAll: 200, creationAllSeconds: 60, tries: 12, trySeconds: 20,
  misses: 40, missSeconds: 120, spare: 3, spareSeconds: 1200, hashing: 2, waiting: 30, waitingEach: 4, queue: 8,
};

interface Secret {
  salt: string;
  hash: string;
  /** Coût du calcul, gardé avec lui : on pourra l'augmenter sans perdre les comptes d'avant. */
  cost: number;
}
interface Session {
  hash: string;
  seen: number;
  /** Dernier envoi pris : un appareil n'en a jamais qu'un en attente, et il peut revenir le redire des semaines plus tard. */
  push?: string;
}
/** Un compte, tel qu'il est écrit. */
export interface Account {
  v: 1;
  id: string;
  login: string;
  password: Secret;
  recovery: string;
  sessions: Session[];
  rev: number;
  profile: unknown;
  pushes: string[];
  made: number;
}

/** Où les comptes sont rangés. `key` : une empreinte, sûre comme nom de fichier. */
export interface AccountStore {
  readonly size: number;
  read(key: string): Promise<Account | null>;
  write(key: string, account: Account): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): string[];
}

export interface AccountsOptions {
  store: AccountStore;
  clock?: Clock;
  limits?: Partial<AccountLimits>;
  cost?: number;
  /** Le jour, compté depuis 1970. */
  today?: () => number;
}

/** Refus prévu : il devient une réponse. */
class Refusal extends Error {
  constructor(readonly problem: AccountProblem) {
    super(problem);
  }
}
const refuse = (problem: AccountProblem): never => {
  throw new Refusal(problem);
};

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
/** Compare sans que la durée renseigne sur l'endroit où deux textes diffèrent. */
function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}
const newToken = (): string => randomBytes(32).toString('base64url');
function newRecovery(): string {
  let code = '';
  while (code.length < RECOVERY_LENGTH) for (const x of randomBytes(RECOVERY_LENGTH)) if (x < 240 && code.length < RECOVERY_LENGTH) code += CODE_LETTERS[x % CODE_LETTERS.length];
  return code.replace(/(.{4})(?=.)/g, '$1-');
}
const bareCode = (code: string): string => code.toUpperCase().replace(/[^A-Z]/g, '');

export class Accounts {
  private readonly clock: Clock;
  private readonly limits: AccountLimits;
  private readonly store: AccountStore;
  private readonly cost: number;
  private readonly today: () => number;
  /** Une demande à la fois par compte : deux appareils qui envoient ensemble ne s'écrasent pas. */
  private readonly lines = new Map<string, { last: Promise<unknown>; length: number }>();
  private readonly buckets = new Map<string, { left: number; stamp: number; size: number; seconds: number }>();
  private hashing = 0;
  private readonly waiting: { from: string; go: () => void }[] = [];
  private pruned = 0;
  /** Comptes en cours de création : le plafond en tient compte. */
  private making = 0;
  private swept = 0;

  constructor({ store, clock = systemClock, limits, cost = 2 ** 15, today = () => Math.floor(Date.now() / DAY) }: AccountsOptions) {
    this.store = store;
    this.clock = clock;
    this.limits = { ...ACCOUNT_LIMITS, ...limits };
    this.cost = cost;
    this.today = today;
  }

  /** Répond toujours, et ne lève jamais d'erreur. */
  async handle(v: unknown, raw: unknown, from: string): Promise<AccountAnswer> {
    try {
      const ask = readAccountAsk(v, raw) ?? refuse('bad');
      return await this.answer(ask, from);
    } catch (e) {
      if (e instanceof Refusal) return { t: 'account', problem: e.problem };
      // Le disque, le plus souvent. Rien du joueur dans le journal.
      console.error(`Comptes : ${e instanceof Error ? ((e as NodeJS.ErrnoException).code ?? e.name) : 'erreur'}`);
      return { t: 'account', problem: 'busy' };
    }
  }

  private async answer(ask: AccountAsk, from: string): Promise<AccountAnswer> {
    const login = loginKey(ask.login) ?? refuse(ask.k === 'create' ? 'bad' : 'wrong');
    const key = sha256(login);
    // Le long calcul se fait hors de la file : des essais au hasard ne retardent pas les appareils déjà reliés.
    if (ask.k === 'login') return this.enter(key, ask, from);
    return this.inLine(key, () => {
      switch (ask.k) {
        case 'create': return this.create(key, ask, from);
        case 'recover': return this.recover(key, ask, from);
        case 'sync': return this.sync(key, ask);
        case 'password': return this.change(key, ask, from);
        case 'logout': return this.leave(key, ask);
        case 'delete': return this.erase(key, ask, from);
      }
    });
  }

  /* ── Demandes ── */

  private async create(key: string, ask: Extract<AccountAsk, { k: 'create' }>, from: string): Promise<AccountAnswer> {
    if (passwordFlaw(ask.password, ask.login)) refuse('bad');
    // Demander si un identifiant est pris compte aussi comme un essai : sinon, on les passerait tous en revue.
    this.allow(from);
    if (await this.store.read(key)) refuse('taken');
    this.prune();
    if (this.store.size + this.making >= this.limits.accounts) refuse('busy');
    this.spend(`c ${from}`, this.limits.creations, this.limits.creationSeconds);
    this.spend(`C ${wide(from)}`, this.limits.creations * WIDE, this.limits.creationSeconds / WIDE);
    this.spend('c', this.limits.creationsAll, this.limits.creationAllSeconds);
    this.making++;
    try {
      const recovery = newRecovery();
      const account: Account = {
        v: 1, id: randomBytes(12).toString('base64url'), login: ask.login.trim().normalize('NFKC'), password: await this.seal(ask.password, from), recovery: sha256(bareCode(recovery)), sessions: [], rev: 0,
        profile: null, pushes: [], made: this.today(),
      };
      const token = this.admit(account);
      await this.store.write(key, account);
      return { ...this.show(account), token, recovery };
    } finally {
      this.making--;
    }
  }

  private async enter(key: string, ask: Extract<AccountAsk, { k: 'login' }>, from: string): Promise<AccountAnswer> {
    this.allow(from);
    if (this.level(`m ${key}`, this.limits.misses, this.limits.missSeconds) < 1) this.spend(`s ${key} ${wide(from)}`, this.limits.spare, this.limits.spareSeconds);
    const proof = await this.matches(await this.store.read(key), key, ask.password, from);
    if (!proof) {
      if (this.level(`m ${key}`, this.limits.misses, this.limits.missSeconds) >= 1) this.spend(`m ${key}`, this.limits.misses, this.limits.missSeconds);
      return refuse('wrong');
    }
    return this.inLine(key, async () => {
      const account = await this.store.read(key);
      // Le mot de passe a pu changer pendant le calcul.
      if (account?.password.hash !== proof.password.hash) return refuse('wrong');
      const token = this.admit(account);
      await this.store.write(key, account);
      return { ...this.show(account), token };
    });
  }

  private async recover(key: string, ask: Extract<AccountAsk, { k: 'recover' }>, from: string): Promise<AccountAnswer> {
    if (passwordFlaw(ask.next, ask.login)) refuse('bad');
    // Le code ne se devine pas : seule l'adresse est comptée, et le joueur harcelé a toujours cette porte.
    this.allow(from);
    const account = await this.store.read(key);
    if (!account || !same(sha256(bareCode(ask.code)), account.recovery)) return refuse('wrong');
    // Qui a perdu son mot de passe l'a peut-être perdu au profit d'un autre : tous les appareils sortent, et le code ne resservira pas.
    return this.reopen(key, account, ask.next, from);
  }

  /** Nouveau mot de passe, nouveau code, et tous les autres appareils dehors. */
  private async reopen(key: string, account: Account, next: string, from: string): Promise<AccountAnswer> {
    const recovery = newRecovery();
    account.password = await this.seal(next, from);
    account.recovery = sha256(bareCode(recovery));
    account.sessions = [];
    const token = this.admit(account);
    await this.store.write(key, account);
    return { ...this.show(account), token, recovery };
  }

  private async sync(key: string, ask: Extract<AccountAsk, { k: 'sync' }>): Promise<AccountAnswer> {
    const { account, session } = await this.recognize(key, ask.token);
    const today = this.today();
    let changed = session.seen !== today;
    session.seen = today;
    const { push } = ask;
    let accepted = push !== null && (session.push === push.id || account.pushes.includes(push.id));
    if (push && !accepted && ask.rev === account.rev) {
      account.profile = push.profile;
      account.rev++;
      account.pushes = [...account.pushes, push.id].slice(-PUSHES_MAX);
      session.push = push.id;
      accepted = changed = true;
    }
    if (changed) await this.store.write(key, account);
    return { ...this.show(account), accepted };
  }

  private async change(key: string, ask: Extract<AccountAsk, { k: 'password' }>, from: string): Promise<AccountAnswer> {
    if (passwordFlaw(ask.next, ask.login)) refuse('bad');
    // Un nouveau code avec : c'est aussi la façon d'en ravoir un quand on a égaré le premier.
    return this.reopen(key, await this.confirm(key, ask, from), ask.next, from);
  }

  private async leave(key: string, ask: Extract<AccountAsk, { k: 'logout' }>): Promise<AccountAnswer> {
    const { account, session } = await this.recognize(key, ask.token);
    account.sessions = account.sessions.filter((s) => s !== session);
    await this.store.write(key, account);
    return this.show(account);
  }

  private async erase(key: string, ask: Extract<AccountAsk, { k: 'delete' }>, from: string): Promise<AccountAnswer> {
    const account = await this.confirm(key, ask, from);
    await this.store.remove(key);
    return this.show(account);
  }

  /* ── Qui est là ? ── */

  private show(a: Account): { t: 'account' } & AccountReply {
    return { t: 'account', id: a.id, login: a.login, rev: a.rev, profile: a.profile };
  }

  /** Ouvre un laissez-passer pour cet appareil. */
  private admit(a: Account): string {
    const token = newToken();
    const old = this.today() - SESSION_DAYS;
    const kept = a.sessions.filter((s) => s.seen >= old).sort((x, y) => x.seen - y.seen).slice(-(SESSIONS_MAX - 1));
    a.sessions = [...kept, { hash: sha256(token), seen: this.today() }];
    return token;
  }

  private async recognize(key: string, token: string): Promise<{ account: Account; session: Session }> {
    const account = await this.store.read(key);
    const hash = sha256(token);
    const session = account?.sessions.find((s) => same(s.hash, hash) && s.seen >= this.today() - SESSION_DAYS);
    return account && session ? { account, session } : refuse('session');
  }

  /** Un appareil relié redonne le mot de passe. Pas de compte d'échecs ici : sans laissez-passer, on n'arrive pas jusque-là. */
  private async confirm(key: string, ask: { token: string; password: string }, from: string): Promise<Account> {
    const { account } = await this.recognize(key, ask.token);
    this.allow(from);
    return (await this.matches(account, key, ask.password, from)) ?? refuse('wrong');
  }

  /** Ce compte, si c'est bien son mot de passe. Un compte inconnu coûte le même calcul : la durée ne dit pas qui existe. */
  private async matches(account: Account | null, key: string, password: string, from: string): Promise<Account | null> {
    const { salt, hash, cost } = account?.password ?? { salt: key.slice(0, 32), hash: '', cost: this.cost };
    return same(await this.stretch(password, salt, cost, from), hash) ? account : null;
  }

  /** Un essai de plus pour cette adresse, et pour son voisinage. */
  private allow(from: string): void {
    this.spend(`t ${from}`, this.limits.tries, this.limits.trySeconds);
    this.spend(`T ${wide(from)}`, this.limits.tries * WIDE, this.limits.trySeconds / WIDE);
  }

  /** Une fois par jour, rend la place des comptes créés puis jamais utilisés. */
  private prune(): void {
    const today = this.today();
    if (this.pruned === today) return;
    this.pruned = today;
    void (async () => {
      for (const key of this.store.keys()) {
        await this.inLine(key, async () => {
          const a = await this.store.read(key);
          if (a && a.rev === 0 && a.made < today - EMPTY_DAYS) await this.store.remove(key);
        }).catch(() => {});
      }
    })();
  }

  /* ── Mots de passe ── */

  private async seal(password: string, from: string): Promise<Secret> {
    const salt = randomBytes(16).toString('hex');
    return { salt, hash: await this.stretch(password, salt, this.cost, from), cost: this.cost };
  }

  private async stretch(password: string, salt: string, cost: number, from: string): Promise<string> {
    if (this.hashing >= this.limits.hashing) {
      const near = wide(from);
      if (this.waiting.length >= this.limits.waiting || this.waiting.filter((w) => w.from === near).length >= this.limits.waitingEach) refuse('busy');
      await new Promise<void>((go) => this.waiting.push({ from: near, go }));
    } else this.hashing++;
    try {
      const options: ScryptOptions = { N: cost, r: 8, p: 1, maxmem: 256 * cost * 8 };
      return await new Promise<string>((resolve, reject) => {
        scrypt(password.normalize('NFKC'), Buffer.from(salt, 'hex'), 32, options, (e, key) => (e ? reject(e) : resolve(key.toString('hex'))));
      });
    } finally {
      // La place passe au suivant sans se libérer.
      const next = this.waiting.shift();
      if (next) next.go();
      else this.hashing--;
    }
  }

  /* ── File et réserves ── */

  private async inLine<T>(key: string, job: () => Promise<T>): Promise<T> {
    const line = this.lines.get(key) ?? { last: Promise.resolve(), length: 0 };
    if (line.length >= this.limits.queue) refuse('busy');
    line.length++;
    this.lines.set(key, line);
    const mine = line.last.then(job);
    line.last = mine.catch(() => {});
    try {
      return await mine;
    } finally {
      if (--line.length === 0) this.lines.delete(key);
    }
  }

  private level(name: string, size: number, seconds: number): number {
    const now = this.clock.now();
    this.sweep(now);
    const b = this.buckets.get(name);
    if (!b) return size;
    b.left = Math.min(size, b.left + (now - b.stamp) / 1000 / seconds);
    b.stamp = now;
    return b.left;
  }
  private spend(name: string, size: number, seconds: number): void {
    const left = this.level(name, size, seconds);
    if (left < 1) refuse('busy');
    this.buckets.set(name, { left: left - 1, stamp: this.clock.now(), size, seconds });
  }
  /** Une réserve pleine n'apprend plus rien : on l'oublie. */
  private sweep(now: number): void {
    if (now - this.swept < 60_000) return;
    this.swept = now;
    for (const [name, b] of this.buckets) if (b.left + (now - b.stamp) / 1000 / b.seconds >= b.size) this.buckets.delete(name);
  }
}

/* ───────────────────────── Relecture ───────────────────────── */

const text = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;

/** Le profil est rangé sans être compris, mais pas n'importe quoi : un objet léger, sans profondeur. */
function light(x: unknown, depth = PROFILE_DEPTH): boolean {
  if (x === null || typeof x !== 'object') return true;
  return depth > 0 && Object.values(x).every((y) => light(y, depth - 1));
}
function readPush(x: unknown): Push | null {
  const { id, profile } = (x ?? {}) as Partial<Push>;
  if (!text(id, 64) || typeof profile !== 'object' || profile === null || Array.isArray(profile)) return null;
  return light(profile) && Buffer.byteLength(JSON.stringify(profile)) <= PROFILE_MAX ? { id, profile } : null;
}

export function readAccountAsk(v: unknown, raw: unknown): AccountAsk | null {
  if (v !== ACCOUNT_VERSION || typeof raw !== 'object' || raw === null) return null;
  const { k, login, password, next, code, token, rev, push } = raw as Record<string, unknown>;
  if (!text(login, 100)) return null;
  const pass = (x: unknown): x is string => text(x, 400);
  switch (k) {
    case 'create':
    case 'login':
      return pass(password) ? { k, login, password } : null;
    case 'recover':
      return text(code, 60) && pass(next) ? { k, login, code, next } : null;
    case 'sync': {
      if (!text(token, 100) || !Number.isSafeInteger(rev)) return null;
      const sent = push === null || push === undefined ? null : readPush(push);
      return sent || push === null || push === undefined ? { k, login, token, rev: rev as number, push: sent } : null;
    }
    case 'password':
      return text(token, 100) && pass(password) && pass(next) ? { k, login, token, password, next } : null;
    case 'logout':
      return text(token, 100) ? { k, login, token } : null;
    case 'delete':
      return text(token, 100) && pass(password) ? { k, login, token, password } : null;
  }
  return null;
}
