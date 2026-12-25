/**
 * Comptes des joueurs, côté page : une demande, une réponse, et la liaison se ferme. Ils passent par le serveur de jeu en ligne, à la
 * même adresse que les parties, mais avec leur propre version : les changer n'oblige pas à augmenter PROTOCOL.
 *
 * Le serveur garde le profil sans le comprendre. C'est la page qui réunit ce qui a été joué sur plusieurs appareils (src/app/account.ts).
 */
export const ACCOUNT_VERSION = 1;
export const LOGIN_MIN = 3;
export const LOGIN_MAX = 24;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

/** Une progression envoyée. `id` la désigne : la renvoyer, faute de réponse, ne la compte pas deux fois. */
export interface Push {
  id: string;
  profile: unknown;
}

export type AccountAsk =
  | { k: 'create'; login: string; password: string }
  | { k: 'login'; login: string; password: string }
  /** Mot de passe oublié : le code de secours en fait choisir un autre. */
  | { k: 'recover'; login: string; code: string; next: string }
  /** `rev` : version du compte que cet appareil connaît. Un envoi fondé sur une version dépassée est refusé, et la réponse donne la bonne. */
  | { k: 'sync'; login: string; token: string; rev: number; push: Push | null }
  /** Donne aussi un nouveau code de secours, et déconnecte les autres appareils. */
  | { k: 'password'; login: string; token: string; password: string; next: string }
  | { k: 'logout'; login: string; token: string }
  | { k: 'delete'; login: string; token: string; password: string };
export interface AccountRequest {
  t: 'account';
  v: number;
  ask: AccountAsk;
}

export type AccountProblem =
  /** Ce serveur ne garde pas de comptes. */
  | 'off'
  | 'taken'
  /** Identifiant, mot de passe ou code de secours faux : on ne dit pas lequel. */
  | 'wrong'
  /** Cet appareil n'est plus relié au compte. */
  | 'session'
  /** Trop d'essais, ou trop de monde. */
  | 'busy'
  /** Demande mal formée, ou d'une autre époque que ce serveur. */
  | 'bad'
  /** Pas de réponse. */
  | 'unreachable';

export interface AccountState {
  /** Propre à ce compte : effacé puis recréé sous le même identifiant, il en a un autre. */
  id: string;
  rev: number;
  /** null : rien n'a encore été envoyé. */
  profile: unknown;
}
export interface AccountReply extends AccountState {
  /** Tel que le joueur l'a écrit en créant son compte. */
  login: string;
  /** Laissez-passer de cet appareil, donné à la connexion. */
  token?: string;
  /** Code de secours, montré une seule fois. */
  recovery?: string;
  /** L'envoi joint à la demande est dans le compte. */
  accepted?: boolean;
}
export type AccountAnswer = { t: 'account'; problem: AccountProblem } | ({ t: 'account'; problem?: undefined } & AccountReply);

export class AccountError extends Error {
  constructor(readonly problem: AccountProblem) {
    super(`Compte : ${problem}`);
    this.name = 'AccountError';
  }
}

/** Ce qui désigne un compte : les majuscules et la façon de taper les accents n'y changent rien. null si ce n'est pas un identifiant. */
export function loginKey(login: string): string | null {
  const key = login.trim().normalize('NFKC').toLowerCase();
  return key.length >= LOGIN_MIN && key.length <= LOGIN_MAX && /^[\p{L}\p{N}](?:[\p{L}\p{N}._-]*[\p{L}\p{N}])?$/u.test(key) ? key : null;
}

/** Les mots de passe qu'on essaie en premier. Le serveur ralentit les essais ; ceux-là tomberaient quand même. */
const OBVIOUS = /^(?:(.)\1*|(?:azerty|qwerty|qwertz|password|motdepasse|tapertou|iloveyou|jetaime|football|abcdefgh|doudou|soleil|loulou|chouchou|princesse|marseille)[\d!.]*)$/i;
/** 12345678, 87654321... */
const RUNS = '01234567890123456789 98765432109876543210';
export type PasswordFlaw = 'short' | 'obvious';
export function passwordFlaw(password: string, login: string): PasswordFlaw | null {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) return 'short';
  const bare = password.normalize('NFKC').toLowerCase();
  const key = loginKey(login);
  return OBVIOUS.test(bare) || RUNS.includes(bare) || (key !== null && bare.replace(/[\d!.]+$/, '') === key.replace(/\d+$/, '')) ? 'obvious' : null;
}

const ANSWER_MS = 15_000;

type Heard = Partial<AccountReply> & { t?: string; reason?: string; problem?: AccountProblem };
function parse(data: unknown): Heard | null {
  try {
    return JSON.parse(String(data)) as Heard | null;
  } catch {
    return null;
  }
}

/** Une demande au serveur. Rejette avec un AccountError qui dit pourquoi. */
export function askAccount(server: string, ask: AccountAsk): Promise<AccountReply> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    const end = (then: () => void): void => {
      clearTimeout(timer);
      if (ws) ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      ws?.close();
      then();
    };
    const fail = (problem: AccountProblem): void => end(() => reject(new AccountError(problem)));
    const timer = setTimeout(() => fail('unreachable'), ANSWER_MS);
    try {
      ws = new WebSocket(server);
    } catch {
      return fail('unreachable');
    }
    ws.onerror = ws.onclose = () => fail('unreachable');
    ws.onopen = () => ws.send(JSON.stringify({ t: 'account', v: ACCOUNT_VERSION, ask } satisfies AccountRequest));
    ws.onmessage = (e) => {
      const m = parse(e.data);
      // Un serveur d'avant les comptes prend la demande pour une erreur.
      if (m?.t === 'reject') return fail(m.reason === 'busy' ? 'busy' : m.reason === 'closed' ? 'unreachable' : 'off');
      if (m?.t !== 'account') return fail('bad');
      if (m.problem) return fail(m.problem);
      const { login, id, rev } = m as AccountReply;
      if (typeof login !== 'string' || typeof id !== 'string' || !Number.isSafeInteger(rev)) return fail('bad');
      end(() => resolve(m as AccountReply));
    };
  });
}
