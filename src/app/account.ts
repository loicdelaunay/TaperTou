import { signal } from '@preact/signals';
import { AccountError, askAccount, loginKey, type AccountAsk, type AccountProblem, type AccountReply } from '../net/account';
import { ONLINE_SERVER, parseServer } from '../net/index';
import type { Profile } from './contracts';
import { DEFAULT_PROFILE } from './defaults';
import { hasPlayed, mergeProfiles, readProfile, sameProfile } from './profile';
import { clearLocalProfile, copyOf, linked, markCopy, localProfile, profile, refresh, settings, switchTo, type Linked } from './store';

/**
 * Le compte du joueur. On joue toujours sur le profil de l'appareil, avec ou sans Internet ; ce qu'il gagne est envoyé dès que possible, et
 * ce qui a été gagné ailleurs s'y ajoute (mergeProfiles). Perdre le réseau, la page ou la réponse du serveur ne perd ni ne double rien.
 */

/** Où en est la progression : à jour, en route, en attente de réseau, ou à reconnecter. */
export const sync = signal<'fresh' | 'busy' | 'late' | 'out'>(linked.peek()?.token === null ? 'out' : 'late');

/** Laisse finir ce que le joueur est en train de changer. */
const SETTLE_MS = 1500;
const RETRY_MS = 60_000;
/** Revenu sur la page après ce temps, on regarde si un autre appareil a joué. */
const STALE_MS = 60_000;
/** Deux appareils qui envoient en même temps se départagent en un tour ou deux. */
const ROUNDS = 6;

const serverNow = (): string => parseServer(settings.peek().server) ?? ONLINE_SERVER;
/** Quelque chose attend encore d'être envoyé. */
export function unsent(): boolean {
  const l = linked.peek();
  return l !== null && !sameProfile(mine(), l.base);
}
/** Relu comme le sera la réponse du serveur : un signe qu'il ne garderait pas ferait repartir le même envoi sans fin. */
const mine = (): Profile => readProfile(profile.peek());
const theirsOf = (r: AccountReply): Profile => readProfile(r.profile);

/* ───────────────────────── Entrer et sortir ───────────────────────── */

/** Relie cet appareil. Le profil sans compte est mis de côté, intact. */
function link(server: string, r: AccountReply): void {
  const theirs = r.profile === null ? null : readProfile(r.profile);
  const { name, color, title } = profile.peek();
  const start = theirs ?? { ...structuredClone(DEFAULT_PROFILE), name, color, title: DEFAULT_PROFILE.unlockedTitles.includes(title) ? title : DEFAULT_PROFILE.title };
  switchTo({ server, id: r.id, login: r.login, token: r.token ?? null, rev: r.rev, base: theirs ?? structuredClone(DEFAULT_PROFILE), pending: null }, start);
  sync.value = 'late';
}

/** Crée le compte et y verse ce qui a été joué ici. Rend le code de secours, à montrer une seule fois. */
export async function createAccount(login: string, password: string): Promise<string> {
  const server = serverNow();
  const r = await askAccount(server, { k: 'create', login, password });
  link(server, r);
  takeLocal();
  return r.recovery ?? '';
}

/** Ouvre un compte existant. true : cet appareil a sa propre progression, au joueur de dire s'il l'ajoute (takeLocal). */
export const signIn = (login: string, password: string): Promise<boolean> => enter({ k: 'login', login, password }).then((r) => r.local);

/** Mot de passe oublié. */
export async function recover(login: string, code: string, next: string): Promise<{ local: boolean; recovery: string }> {
  const { local, reply } = await enter({ k: 'recover', login, code, next });
  return { local, recovery: reply.recovery ?? '' };
}

async function enter(ask: Extract<AccountAsk, { k: 'login' | 'recover' }>): Promise<{ local: boolean; reply: AccountReply }> {
  const known = linked.peek();
  // Un appareil que son compte ne reconnaissait plus : sa progression en attente l'y attend toujours.
  const back = known && loginKey(known.login) === loginKey(ask.login) ? known : null;
  const server = back?.server ?? serverNow();
  const reply = await askAccount(server, ask);
  if (back && (reply.id !== back.id || reply.rev < back.rev)) {
    // Le même identifiant, mais un autre compte, ou une sauvegarde plus ancienne : sans passé commun, on garde le meilleur des deux.
    const theirs = theirsOf(reply);
    switchTo({ ...back, id: reply.id, token: reply.token ?? null, rev: reply.rev, base: theirs, pending: null }, mergeProfiles(theirs, mine(), theirs));
  } else if (back) linked.value = { ...back, token: reply.token ?? null };
  else link(server, reply);
  void syncNow();
  return { local: !back && hasPlayed(localProfile()), reply };
}

/** Ajoute au compte ce qui a été joué sur cet appareil sans lui. Le profil sans compte repart de zéro : l'ajouter deux fois compterait double. */
export function takeLocal(): void {
  const mine = localProfile();
  // Une copie de ce même compte : on garde le meilleur des deux, sans additionner.
  const from = copyOf() === linked.peek()?.id ? profile.peek() : DEFAULT_PROFILE;
  // Seule la progression s'ajoute : le nom et la tenue restent ceux du compte.
  const base: Profile = { ...structuredClone(from), name: mine.name, color: mine.color, title: mine.title };
  const merged = mergeProfiles(base, mine, profile.peek());
  const fresh = !hasPlayed(profile.peek());
  profile.value = { ...merged, name: merged.name || mine.name, ...(fresh && { color: mine.color, title: mine.title }) };
  clearLocalProfile();
  void syncNow();
}

export async function changePassword(password: string, next: string): Promise<string> {
  const l = need();
  const r = await askAccount(l.server, { k: 'password', login: l.login, token: l.token, password, next });
  const now = linked.peek();
  if (now?.login === l.login) linked.value = { ...now, token: r.token ?? null };
  return r.recovery ?? '';
}

/**
 * Rend l'appareil à son profil sans compte. false : une partie de la progression n'a pas pu être envoyée, et sortir la perdrait ; c'est au
 * joueur de le vouloir (`anyway`).
 */
export async function signOut(anyway = false): Promise<boolean> {
  if (unsent()) await syncNow();
  if (unsent() && !anyway) return false;
  const l = linked.peek();
  if (!l) return true;
  switchTo(null, localProfile());
  if (l.token) await askAccount(l.server, { k: 'logout', login: l.login, token: l.token }).catch(() => {});
  return true;
}

/** Efface le compte du serveur. Ce que le joueur a gagné reste sur cet appareil. */
export async function deleteAccount(password: string): Promise<void> {
  const l = need();
  await askAccount(l.server, { k: 'delete', login: l.login, token: l.token, password });
  keepCopy();
}

/** Quitte le compte en gardant sa progression sur l'appareil, avec ce qui y avait été joué sans lui. Pour un compte effacé ou perdu. */
export function keepCopy(): void {
  const l = linked.peek();
  if (!l) return;
  const aside = localProfile();
  const base: Profile = { ...structuredClone(DEFAULT_PROFILE), name: aside.name, color: aside.color, title: aside.title };
  switchTo(null, mergeProfiles(base, aside, profile.peek()));
  markCopy(l.id);
}

function need(): Linked & { token: string } {
  const l = linked.peek();
  if (!l?.token) throw new AccountError('session');
  return l as Linked & { token: string };
}

/* ───────────────────────── Garder les appareils d'accord ───────────────────────── */

let running: Promise<void> | null = null;
let again = false;
let last = -Infinity;

/** Envoie ce qui attend et prend ce qui est nouveau. Ne rejette jamais : `sync` dit où l'on en est. */
export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await settle();
    } while (again && sync.peek() === 'fresh');
    running = null;
  })();
  return running;
}

async function settle(): Promise<void> {
  for (let i = 0; i < ROUNDS; i++) {
    refresh();
    const l = linked.peek();
    if (!l?.token) return;
    sync.value = 'busy';
    // Un envoi resté sans réponse repart tel quel : le serveur reconnaît celui qu'il a déjà pris.
    const push = l.pending ?? (unsent() ? { id: crypto.randomUUID(), profile: mine() } : null);
    const sent: Linked = { ...l, pending: push };
    linked.value = sent;
    let r: AccountReply;
    try {
      r = await askAccount(l.server, { k: 'sync', login: l.login, token: l.token, rev: l.rev, push });
    } catch (e) {
      const problem: AccountProblem = e instanceof AccountError ? e.problem : 'unreachable';
      refresh();
      if (linked.peek() !== sent) continue;
      if (problem === 'session') linked.value = { ...sent, token: null };
      if (problem === 'bad') linked.value = { ...sent, pending: null };
      sync.value = problem === 'session' ? 'out' : 'late';
      return;
    }
    // Pendant le voyage, le joueur a pu sortir, ou un autre onglet avancer : cette réponse ne vaut plus pour ce qu'on a maintenant.
    refresh();
    if (linked.peek() !== sent) continue;
    const theirs = theirsOf(r);
    // Un serveur revenu en arrière (sauvegarde rétablie) ne connaît plus nos derniers envois : on garde le meilleur des deux.
    const base = push && r.accepted ? readProfile(push.profile) : r.rev < l.rev ? theirs : l.base;
    const merged = readProfile(mergeProfiles(base, mine(), theirs));
    switchTo({ ...sent, id: r.id, rev: r.rev, base: theirs, pending: null }, sameProfile(merged, profile.peek()) ? profile.peek() : merged);
    last = performance.now();
    if (sameProfile(merged, theirs)) {
      sync.value = 'fresh';
      return;
    }
  }
  sync.value = 'late';
}

/** À appeler une fois, au démarrage. */
export function watchAccount(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  void syncNow();
  profile.subscribe(() => {
    if (!unsent()) return;
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), SETTLE_MS);
  });
  setInterval(() => sync.peek() === 'late' && linked.peek() && void syncNow(), RETRY_MS);
  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden ? unsent() : performance.now() - last > STALE_MS) void syncNow();
  });
  window.addEventListener('storage', refresh);
}
