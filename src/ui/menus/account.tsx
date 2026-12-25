import type { ComponentChildren, JSX } from 'preact';
import { signal } from '@preact/signals';
import { useState } from 'preact/hooks';
import { changePassword, createAccount, deleteAccount, keepCopy, recover, signIn, signOut, sync, syncNow, takeLocal } from '../../app/account';
import { levelOf } from '../../app/profile';
import { linked, localProfile } from '../../app/store';
import { AccountError, LOGIN_MAX, loginKey, PASSWORD_MAX, passwordFlaw } from '../../net/account';
import { Btn, Paper } from './paper';
import { tr } from './text';
import { Field, Modal } from './widgets';

/** Le guichet : créer un compte, s'y connecter, le gérer. Une fenêtre, et une étape à la fois. */

type Step =
  | { k: 'create' | 'login' | 'recover' | 'manage' | 'password' | 'delete' | 'leave' | 'add' }
  /** Code de secours, montré une seule fois. `next` : l'étape d'après. */
  | { k: 'code'; code: string; next: 'add' | null };

const step = signal<Step | null>(null);
export const accountOpen = (): boolean => step.value !== null;
export const openAccount = (k: 'create' | 'login' | 'manage'): void => void (step.value = { k });
const close = (): void => void (step.value = null);

/** Sans compte, un navigateur peut tout effacer de lui-même ; une appli installée, non. */
export const inBrowser = (): boolean => window.tapertou === undefined;

/** Où est gardée la progression, en une phrase. */
export function keepingText(): string {
  const l = linked.value;
  if (!l) return tr(inBrowser() ? 'account.local.browser' : 'account.local.app');
  return tr(`account.sync.${sync.value}`, { login: l.login });
}

export function AccountDesk(): JSX.Element | null {
  const s = step.value;
  switch (s?.k) {
    case undefined: return null;
    case 'create': return <Create />;
    case 'login': return <Login />;
    case 'recover': return <Recover />;
    case 'code': return <Code code={s.code} next={s.next} />;
    case 'add': return <Add />;
    case 'manage': return <Manage />;
    case 'password': return <Password />;
    case 'delete': return <Delete />;
    case 'leave': return <Leave />;
  }
}

/* ───────────────────────── Formulaire commun ───────────────────────── */

const said = (e: unknown): string => tr(`account.problem.${e instanceof AccountError ? e.problem : 'unreachable'}`);
/** Ce qui ne va pas dans un nouveau mot de passe, avant de déranger le serveur. */
function flaw(password: string, login: string): string | null {
  const why = passwordFlaw(password, login);
  return why && tr(`account.flaw.${why}`);
}

/** Vrai formulaire : les gestionnaires de mots de passe le reconnaissent, et Entrée l'envoie. */
function Form({ title, send, check, children, links, danger = false, action, busy: working }: {
  title: string; action: string; busy: string; danger?: boolean;
  /** Raison de ne pas envoyer, ou null. */
  check: () => string | null; send: () => Promise<void>; children: ComponentChildren; links?: ComponentChildren;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async (): Promise<void> => {
    if (busy) return;
    const no = check();
    setProblem(no);
    if (no) return;
    setBusy(true);
    try {
      await send();
    } catch (e) {
      setProblem(said(e));
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={close} class="m-guichet" seed={17}>
      <form onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}>
        {children}
        <p class="m-souci" role="alert">{problem}</p>
        <div class="m-boutons">
          <Btn sheet={danger ? 'baffe' : 'recit'} disabled={busy} onClick={() => void submit()}>{busy ? working : action}</Btn>
          <Btn sound="back" onClick={close}>{tr('account.cancel')}</Btn>
        </div>
        {/* Entrée n'envoie un formulaire que s'il a un bouton d'envoi. */}
        <button type="submit" hidden tabIndex={-1} />
        {links && <p class="m-liens">{links}</p>}
      </form>
    </Modal>
  );
}
const Link = ({ to, children }: { to: 'create' | 'login' | 'recover'; children: ComponentChildren }): JSX.Element => (
  <button type="button" class="m-lien" onClick={() => void (step.value = { k: to })}>{children}</button>
);

function LoginField({ value, onType, autoFocus = false }: { value: string; onType: (v: string) => void; autoFocus?: boolean }): JSX.Element {
  return <Field label={tr('account.login')} value={value} onType={onType} max={LOGIN_MAX} autoFocus={autoFocus} fill="username" />;
}
function PasswordField({ value, onType, fresh = false, label = 'account.password', autoFocus = false }: {
  value: string; onType: (v: string) => void; /** À inventer, et non à retrouver. */ fresh?: boolean; autoFocus?: boolean;
  label?: 'account.password' | 'account.password.old' | 'account.password.new';
}): JSX.Element {
  const [shown, show] = useState(false);
  return (
    <div class="m-secret">
      <Field label={tr(label)} value={value} onType={onType} max={PASSWORD_MAX} autoFocus={autoFocus} secret={!shown} fill={fresh ? 'new-password' : 'current-password'} />
      <button type="button" class="m-lien" aria-pressed={shown} onClick={() => show(!shown)}>{tr(shown ? 'account.hide' : 'account.show')}</button>
    </div>
  );
}

/* ───────────────────────── Entrer ───────────────────────── */

function Create(): JSX.Element {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  return (
    <Form
      title={tr('account.create')} action={tr('account.create.do')} busy={tr('account.create.busy')} links={<Link to="login">{tr('account.create.have')}</Link>}
      check={() => (loginKey(login) ? flaw(password, login) : tr('account.flaw.login'))}
      send={async () => void (step.value = { k: 'code', code: await createAccount(login, password), next: null })}
    >
      <p>{tr('account.create.text')}</p>
      <LoginField value={login} onType={setLogin} autoFocus />
      <PasswordField value={password} onType={setPassword} fresh />
      <p class="m-note">{tr('account.create.kept')}</p>
    </Form>
  );
}

function Login(): JSX.Element {
  // Compte que le serveur ne reconnaît plus sur cet appareil : c'est à celui-là qu'il faut revenir.
  const known = linked.value?.login;
  const [login, setLogin] = useState(known ?? '');
  const [password, setPassword] = useState('');
  return (
    <Form
      title={tr(known ? 'account.again' : 'account.login.title')} action={tr('account.login.do')} busy={tr('account.login.busy')}
      links={<><Link to="recover">{tr('account.login.lost')}</Link>{!known && <Link to="create">{tr('account.login.none')}</Link>}</>}
      check={() => (loginKey(login) && password ? null : tr('account.flaw.both'))}
      send={async () => void (step.value = (await signIn(login, password)) ? { k: 'add' } : null)}
    >
      {known ? <p>{tr('account.again.text', { login: known })}</p> : <LoginField value={login} onType={setLogin} autoFocus />}
      <PasswordField value={password} onType={setPassword} autoFocus={known !== undefined} />
    </Form>
  );
}

function Recover(): JSX.Element {
  const known = linked.value?.login;
  const [login, setLogin] = useState(known ?? '');
  const [code, setCode] = useState('');
  const [next, setNext] = useState('');
  return (
    <Form
      title={tr('account.recover')} action={tr('account.recover.do')} busy={tr('account.login.busy')} links={<Link to="login">{tr('account.recover.back')}</Link>}
      check={() => (loginKey(login) && code.trim() ? flaw(next, login) : tr('account.flaw.code'))}
      send={async () => {
        const r = await recover(login, code, next);
        step.value = { k: 'code', code: r.recovery, next: r.local ? 'add' : null };
      }}
    >
      <p>{tr('account.recover.text')}</p>
      {!known && <LoginField value={login} onType={setLogin} autoFocus />}
      <Field label={tr('account.code')} value={code} onType={(v) => setCode(v.toUpperCase())} max={30} fill="off" />
      <PasswordField label="account.password.new" value={next} onType={setNext} fresh />
    </Form>
  );
}

function Code({ code, next }: { code: string; next: 'add' | null }): JSX.Element {
  const [copied, setCopied] = useState(false);
  const done = (): void => void (step.value = next && { k: next });
  return (
    <Modal title={tr('account.code.title')} onClose={done} class="m-guichet" seed={18}>
      <p>{tr('account.code.text')}</p>
      <Paper sheet="recit" seed={7} skew={4} class="m-code-secours"><output>{code}</output></Paper>
      <p>{tr('account.code.how')}</p>
      <div class="m-boutons">
        <Btn sheet="baffe" onClick={done}>{tr('account.code.done')}</Btn>
        <Btn onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => {})}>{tr(copied ? 'lan.copied' : 'account.code.copy')}</Btn>
      </div>
    </Modal>
  );
}

/** Cet appareil avait sa propre progression : l'ajouter au compte, ou la laisser de côté. */
function Add(): JSX.Element {
  const mine = localProfile();
  return (
    <Modal title={tr('account.add')} onClose={close} class="m-guichet" seed={21}>
      <p>{tr('account.add.text', { name: mine.name, n: levelOf(mine.xp), login: linked.value?.login ?? '' })}</p>
      <p>{tr('account.add.else')}</p>
      <div class="m-boutons">
        <Btn sheet="recit" autoFocus onClick={() => {
          takeLocal();
          close();
        }}>{tr('account.add.do')}</Btn>
        <Btn onClick={close}>{tr('account.add.no')}</Btn>
      </div>
    </Modal>
  );
}

/* ───────────────────────── Gérer ───────────────────────── */

function Manage(): JSX.Element | null {
  const l = linked.value;
  if (!l) return null;
  const out = sync.value === 'out';
  return (
    <Modal title={tr('account.manage', { login: l.login })} onClose={close} class="m-guichet" seed={23}>
      <p role="status">{keepingText()}</p>
      <div class="m-boutons">
        {out ? <Btn sheet="recit" autoFocus onClick={() => openAccount('login')}>{tr('account.again.do')}</Btn>
          : <Btn sheet="recit" disabled={sync.value === 'busy'} onClick={() => void syncNow()}>{tr('account.sync.do')}</Btn>}
        {!out && <Btn onClick={() => void (step.value = { k: 'password' })}>{tr('account.password.change')}</Btn>}
        <Btn onClick={() => void (step.value = { k: 'leave' })}>{tr('account.leave')}</Btn>
      </div>
      {!out && <p class="m-liens"><button type="button" class="m-lien" onClick={() => void (step.value = { k: 'delete' })}>{tr('account.delete')}</button></p>}
    </Modal>
  );
}

function Password(): JSX.Element {
  const [old, setOld] = useState('');
  const [next, setNext] = useState('');
  return (
    <Form
      title={tr('account.password.change')} action={tr('account.password.do')} busy={tr('account.login.busy')}
      check={() => (old ? flaw(next, linked.value?.login ?? '') : tr('account.flaw.old'))}
      send={async () => void (step.value = { k: 'code', code: await changePassword(old, next), next: null })}
    >
      <p>{tr('account.password.text')}</p>
      <PasswordField label="account.password.old" value={old} onType={setOld} autoFocus />
      <PasswordField label="account.password.new" value={next} onType={setNext} fresh />
    </Form>
  );
}

function Leave(): JSX.Element {
  const [state, setState] = useState<'ask' | 'busy' | 'risk'>('ask');
  const go = async (anyway: boolean): Promise<void> => {
    setState('busy');
    if (await signOut(anyway)) close();
    else setState('risk');
  };
  return (
    <Modal title={tr('account.leave.title')} onClose={close} class="m-guichet" seed={24}>
      <p role="status">{tr(state === 'risk' ? 'account.leave.risk' : 'account.leave.text')}</p>
      <div class="m-boutons">
        <Btn sheet={state === 'risk' ? 'baffe' : 'recit'} disabled={state === 'busy'} onClick={() => void go(state === 'risk')}>{tr(state === 'risk' ? 'account.leave.anyway' : 'account.leave')}</Btn>
        {(state === 'risk' || sync.value === 'out') && <Btn onClick={() => {
          keepCopy();
          close();
        }}>{tr('account.leave.copy')}</Btn>}
        <Btn sound="back" onClick={close}>{tr('account.cancel')}</Btn>
      </div>
    </Modal>
  );
}

function Delete(): JSX.Element {
  const [password, setPassword] = useState('');
  return (
    <Form
      title={tr('account.delete.title')} action={tr('account.delete')} busy={tr('account.delete.busy')} danger check={() => (password ? null : tr('account.flaw.old'))}
      send={async () => {
        await deleteAccount(password);
        close();
      }}
    >
      <p>{tr('account.delete.text')}</p>
      <PasswordField value={password} onType={setPassword} autoFocus />
    </Form>
  );
}
