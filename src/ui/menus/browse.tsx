import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { appVersion, profile, route } from '../../app/store';
import type { LanCloseReason } from '../../app/contracts';
import type { LanGame, OnlineGame } from '../../net/protocol';
import { CODE_LENGTH, onlineSeat, parseAddress, parseCode, seatKept, watchRooms } from '../../net/index';
import { RACE_IDS, type AgeId } from '../../sim/index';
import { hash, uiSound } from '../kit/index';
import { useBack } from './keys';
import { dialing, gameServer, homeNetwork, hostGame, joinGame, joinOnline, place, trouble, type Trouble } from './lan';
import { Btn, Craft, Cutout, Glyph, Paper } from './paper';
import { EraPoster } from './puppet';
import { tr, trn } from './text';
import { RELEASES, openLink, openUpdate } from './update';
import { lookForUpdate } from '../../app/updates';
import { newer } from './versions';
import { Choice, Field, Header, Screen, Switch } from './widgets';

/** La palissade de la ville : chaque partie trouvée, en ligne ou sur le réseau local, y colle son affiche toute seule. */
export function Browse(): JSX.Element {
  useBack(() => {
    trouble.value = null;
    route.value = { k: 'menu' };
  });
  const online = !homeNetwork() || place.value === 'online';
  return (
    <Screen name="palissade" label={tr('home.lan')}>
      <Leftovers />
      <Header title={tr('home.lan')}>
        {homeNetwork() && (
          <Choice<'online' | 'home'> label={tr('online.where')} value={place.value} disabled={dialing.value !== null}
            onPick={(v) => {
              trouble.value = null;
              place.value = v;
            }}
            options={[{ v: 'online', label: tr('online.tab') }, { v: 'home', label: tr('lan.tab') }]} />
        )}
      </Header>
      {online ? <Online /> : <Local />}
    </Screen>
  );
}

function Wall({ label, posters, none, children }: { label: string; posters: JSX.Element[]; none: JSX.Element; children: ComponentChildren }): JSX.Element {
  return (
    <div class="m-mur">
      <section class="m-affiches" aria-label={label}>
        {trouble.value && <Explain t={trouble.value} />}
        {posters.length === 0 ? none : <div class="m-collage">{posters}</div>}
      </section>
      <aside class="m-guichet">{children}</aside>
    </div>
  );
}

function Local(): JSX.Element {
  const [games, setGames] = useState<LanGame[]>([]);
  useEffect(() => window.tapertou?.lan?.discover(setGames), []);
  const list = [...games].sort((a, b) => Number(joinable(b) === null) - Number(joinable(a) === null) || a.name.localeCompare(b.name));
  return (
    <Wall label={tr('lan.games')} none={<Searching title={tr('lan.none')} text={tr('lan.none.text')} />} posters={list.map((g) => {
      const address = `${g.address}:${g.port}`;
      return <Poster key={g.id} g={g} id={g.id} no={joinable(g)} calling={dialing.value === address} mine={g.inGame} onJoin={() => void joinGame(address)} />;
    })}>
      <Create />
      <ByAddress />
      <p class="m-papier m-parefeu"><Cutout seed={143} skew={4} /><Glyph name="shield" size={2.5} /><span>{tr('lan.firewall')}</span></p>
    </Wall>
  );
}

function Online(): JSX.Element {
  // undefined : on n'a pas encore de réponse du serveur.
  const [games, setGames] = useState<OnlineGame[] | null | undefined>(undefined);
  const [why, setWhy] = useState<LanCloseReason | null>(null);
  const server = gameServer();
  useEffect(() => watchRooms(server, (list, reason) => {
    setGames(list);
    setWhy(reason ?? null);
  }), [server]);
  const mine = onlineSeat();
  const none = games ? <Searching title={tr('online.none')} text={tr('online.none.text')} />
    : games === undefined ? <Searching title={tr('online.looking')} text="" />
      : <Searching title={tr('online.down')} text={tr(why === 'server' ? 'lan.trouble.server' : why === 'busy' ? 'lan.trouble.busy' : 'online.down.text')} />;
  return (
    <Wall label={tr('online.games')} none={none} posters={(games ?? []).map((g) => {
      const no = g.version !== appVersion() ? 'version' : g.inGame && g.code !== mine ? 'started' : !g.inGame && g.players >= g.max ? 'full' : null;
      return <Poster key={g.code} g={g} id={g.code} no={no} calling={dialing.value === g.code} mine={g.inGame} onJoin={() => void joinOnline(g.code)} />;
    })}>
      <Create online />
      <ByCode seat={mine} />
    </Wall>
  );
}

const TORN = ['top', 'right', 'bottom', 'left'] as const;

/** Lambeaux d'affiches des spectacles passés : la palissade a déjà servi. */
const Leftovers = (): JSX.Element => (
  <div class="m-lambeaux" aria-hidden="true">
    {(['humans', 'undead', 'reptiles', 'machines'] as const).map((race, i) => (
      <Paper key={race} seed={170 + i * 7} skew={14} torn={TORN}><EraPoster race={race} age={(i + 1) as AgeId} color={i * 3} /></Paper>
    ))}
  </div>
);

type Shut = 'version' | 'started' | 'full';
/** Raison pour laquelle cette partie ne s'ouvre pas à nous, null si on peut entrer. */
function joinable(g: LanGame): Shut | null {
  if (g.version !== appVersion()) return 'version';
  // Commencée, mais avec nous : le jeu a planté ou s'est fermé, et notre place attend.
  if (g.inGame) return seatKept(g.id) ? null : 'started';
  return g.players >= g.max ? 'full' : null;
}

const MODES = { skirmish: 'home.skirmish', survival: 'home.survival', campaign: 'home.campaign' } as const;

function Poster({ g, id, no, calling, mine, onJoin }: {
  g: Pick<OnlineGame, 'version' | 'name' | 'host' | 'mode' | 'players' | 'max'>; id: string; no: Shut | null; calling: boolean;
  /** Partie commencée où notre place attend. */
  mine: boolean; onJoin: () => void;
}): JSX.Element {
  const n = hash(id);
  const why = no === 'version' ? tr('lan.poster.version', { v: g.version }) : no ? tr(`lan.poster.${no}`) : tr(calling ? 'lan.calling' : mine ? 'lan.poster.mine' : 'lan.join');
  return (
    <button
      type="button" class={`m-papier m-placard ${no ? 'perime' : ''}`} aria-disabled={no !== null || dialing.value !== null} style={{ rotate: `${(n % 5) - 2}deg` }}
      onMouseEnter={() => !no && uiSound.play('hover')}
      onClick={() => {
        if (dialing.value) return;
        // Une version différente mérite une explication, pas un bouton mort.
        if (no === 'version') return void (trouble.value = { why: 'version', hostVersion: g.version });
        if (no) return uiSound.play('error');
        uiSound.play('click');
        onJoin();
      }}
    >
      <Cutout seed={n} skew={6} torn={n % 2 ? ['bottom'] : ['bottom', 'right']} />
      <Craft bit="tape" class="g" /><Craft bit="tape" class="d" />
      <EraPoster race={RACE_IDS[n % 4]!} age={(n % 6) as AgeId} color={n % 12} class="m-vignette" />
      <strong>{g.name}</strong>
      <span>{tr('lan.at', { host: g.host })}</span>
      <span>{tr(MODES[g.mode as keyof typeof MODES] ?? 'home.skirmish')}, {trn('lan.players', g.players, { max: g.max })}</span>
      <em class={no ?? 'ouvert'}>{why}</em>
    </button>
  );
}

function Searching({ title, text }: { title: string; text: string }): JSX.Element {
  return (
    <Paper class="m-recherche" seed={151} skew={7} torn={['bottom']}>
      <Craft bit="tape" class="g" /><Craft bit="tape" class="d" />
      <span class="m-longuevue" aria-hidden="true"><Glyph name="scope" size={6} /></span>
      <h2>{title}</h2>
      <p role="status">{text}</p>
    </Paper>
  );
}

function Create({ online = false }: { online?: boolean }): JSX.Element {
  const usual = tr('lan.create.usual', { name: profile.value.name });
  const [name, setName] = useState('');
  const [shown, setShown] = useState(false);
  const open = (): void => void hostGame(name.trim() || usual, shown);
  return (
    <Paper sheet="kraft" seed={141} skew={6}>
      <h2>{tr('lan.create')}</h2>
      <Field label={tr('lan.create.name')} value={name} onType={setName} onEnter={open}  placeholder={usual} max={40} />
      {online && <Switch label={tr('online.show')} hint={tr('online.show.hint')} on={shown} onFlip={setShown} />}
      <Btn sheet="baffe" size="gros" disabled={dialing.value !== null} onClick={open}>{tr(dialing.value === 'host' ? 'lan.opening' : 'lan.create.go')}</Btn>
    </Paper>
  );
}

function ByCode({ seat }: { seat: string | null }): JSX.Element {
  const [text, setText] = useState('');
  const code = parseCode(text);
  const go = (): void => {
    if (code) void joinOnline(code);
    else uiSound.play('error');
  };
  // Un code complet mais avec une lettre impossible : mieux vaut le dire que laisser un bouton mort.
  const odd = !code && text.replace(/[\s.-]/g, '').length >= CODE_LENGTH;
  return (
    <Paper sheet="kraft" seed={142} skew={6}>
      <h2>{tr('online.byCode')}</h2>
      <p role="status">{tr(odd ? 'online.byCode.odd' : 'online.byCode.text')}</p>
      <div class="m-adresser">
        <Field class="m-code" label={tr('online.byCode.field')} hideLabel value={text} onType={setText} onEnter={go} placeholder="BKTRM" max={80} />
        <Btn disabled={!code || dialing.value !== null} onClick={go}>{tr(dialing.value && dialing.value === code ? 'lan.calling' : 'lan.join')}</Btn>
      </div>
      {seat && <Btn disabled={dialing.value !== null} onClick={() => void joinOnline(seat)}>{tr(dialing.value === seat ? 'lan.calling' : 'online.again', { code: seat })}</Btn>}
    </Paper>
  );
}

function ByAddress(): JSX.Element {
  const [address, setAddress] = useState('');
  const good = parseAddress(address) !== null;
  const go = (): void => {
    if (good) void joinGame(address.trim());
    else uiSound.play('error');
  };
  return (
    <Paper sheet="kraft" seed={142} skew={6}>
      <h2>{tr('lan.byAddress')}</h2>
      <p>{tr('lan.byAddress.text')}</p>
      <div class="m-adresser">
        <Field label={tr('lan.byAddress.field')} hideLabel value={address} onType={setAddress} onEnter={go} placeholder="192.168.1.20" max={60} />
        <Btn disabled={!good || dialing.value !== null} onClick={go}>{tr(dialing.value && dialing.value === address.trim() ? 'lan.calling' : 'lan.join')}</Btn>
      </div>
    </Paper>
  );
}

/** Ce qui a mal tourné, et ce qu'on peut y faire. */
function Explain({ t }: { t: Trouble }): JSX.Element {
  const mine = appVersion();
  const [searched, setSearched] = useState<'no' | 'busy' | 'none'>('no');
  let text: ComponentChildren = t.text ?? tr(t.online && (t.why === 'unreachable' || t.why === 'lost') ? `online.trouble.${t.why}` : `lan.trouble.${t.why}`, { address: t.address ?? '' });
  let action: JSX.Element | null = null;
  if (t.why === 'version' && t.hostVersion) {
    const behind = newer(t.hostVersion, mine);
    text = tr(behind ? 'lan.trouble.behind' : 'lan.trouble.ahead', { theirs: t.hostVersion, mine });
    const search = async (): Promise<void> => {
      setSearched('busy');
      const found = await lookForUpdate();
      if (found === 'news') openUpdate();
      setSearched(found === 'news' ? 'no' : 'none');
    };
    if (behind && !window.tapertou) action = <Btn size="petit" onClick={() => location.reload()}>{tr('online.reload')}</Btn>;
    else if (behind) {
      action = searched === 'none'
        ? <><span>{tr('lan.trouble.noUpdate')}</span><Btn size="petit" onClick={() => openLink(RELEASES)}>{tr('update.github')}</Btn></>
        : <Btn size="petit" disabled={searched === 'busy'} onClick={() => void search()}>{tr('lan.trouble.update')}</Btn>;
    }
  }
  return (
    <Paper sheet="recit" class="m-pepin" seed={161} skew={5} role="alert">
      <Glyph name={t.why === 'kicked' ? 'exit' : 'cross'} size={2.75} />
      <div>
        <p>{text}</p>
        {t.why === 'unreachable' && !t.online && <p>{tr('lan.trouble.firewall')}</p>}
        {action && <div class="m-suite">{action}</div>}
      </div>
      <Btn size="petit" sound="back" onClick={() => (trouble.value = null)}>{tr('common.close')}</Btn>
    </Paper>
  );
}
