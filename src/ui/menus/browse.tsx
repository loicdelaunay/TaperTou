import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { appVersion, profile, route } from '../../app/store';
import type { LanGame } from '../../net/protocol';
import { parseAddress, seatKept } from '../../net/index';
import { RACE_IDS, type AgeId } from '../../sim/index';
import { hash, uiSound } from '../kit/index';
import { useBack } from './keys';
import { dialing, hostGame, joinGame, trouble, type Trouble } from './lan';
import { Btn, Craft, Cutout, Glyph, Paper } from './paper';
import { EraPoster } from './puppet';
import { tr, trn } from './text';
import { RELEASES, checkForUpdate, openLink } from './update';
import { newer } from './versions';
import { Field, Header, Screen } from './widgets';

/** La palissade de la ville : chaque partie trouvée sur le réseau y colle son affiche toute seule. */
export function Browse(): JSX.Element {
  useBack(() => {
    trouble.value = null;
    route.value = { k: 'menu' };
  });
  const native = window.tapertou;
  const [games, setGames] = useState<LanGame[]>([]);
  useEffect(() => native?.lan.discover(setGames), []);
  return (
    <Screen name="palissade" label={tr('home.lan')}>
      <Leftovers />
      <Header title={tr('home.lan')} />
      {native ? (
        <div class="m-mur">
          <section class="m-affiches" aria-label={tr('lan.games')}>
            {trouble.value && <Explain t={trouble.value} />}
            {games.length === 0 ? <Searching /> : (
              <div class="m-collage">{[...games].sort((a, b) => Number(joinable(b) === null) - Number(joinable(a) === null) || a.name.localeCompare(b.name)).map((g) => <Poster key={g.id} g={g} />)}</div>
            )}
          </section>
          <aside class="m-guichet">
            <Create />
            <ByAddress />
            <p class="m-papier m-parefeu"><Cutout seed={143} skew={4} /><Glyph name="shield" size={2.5} /><span>{tr('lan.firewall')}</span></p>
          </aside>
        </div>
      ) : <NeedsGame />}
    </Screen>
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

/** Raison pour laquelle cette partie ne s'ouvre pas à nous, null si on peut entrer. */
function joinable(g: LanGame): 'version' | 'started' | 'full' | null {
  if (g.version !== appVersion()) return 'version';
  // Commencée, mais avec nous : le jeu a planté ou s'est fermé, et notre place attend.
  if (g.inGame) return seatKept(g.id) ? null : 'started';
  return g.players >= g.max ? 'full' : null;
}

const MODES = { skirmish: 'home.skirmish', survival: 'home.survival', campaign: 'home.campaign' } as const;

function Poster({ g }: { g: LanGame }): JSX.Element {
  const no = joinable(g);
  const address = `${g.address}:${g.port}`;
  const calling = dialing.value === address;
  const n = hash(g.id);
  const why = no === 'version' ? tr('lan.poster.version', { v: g.version }) : no ? tr(`lan.poster.${no}`) : tr(calling ? 'lan.calling' : g.inGame ? 'lan.poster.mine' : 'lan.join');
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
        void joinGame(address);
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

function Searching(): JSX.Element {
  return (
    <Paper class="m-recherche" seed={151} skew={7} torn={['bottom']}>
      <Craft bit="tape" class="g" /><Craft bit="tape" class="d" />
      <span class="m-longuevue" aria-hidden="true"><Glyph name="scope" size={6} /></span>
      <h2>{tr('lan.none')}</h2>
      <p role="status">{tr('lan.none.text')}</p>
    </Paper>
  );
}

function Create(): JSX.Element {
  const usual = tr('lan.create.usual', { name: profile.value.name });
  const [name, setName] = useState('');
  const open = (): void => void hostGame(name.trim() || usual);
  return (
    <Paper sheet="kraft" seed={141} skew={6}>
      <h2>{tr('lan.create')}</h2>
      <Field label={tr('lan.create.name')} value={name} onType={setName} onEnter={open} placeholder={usual} max={40} />
      <Btn sheet="baffe" size="gros" disabled={dialing.value !== null} onClick={open}>{tr(dialing.value === 'host' ? 'lan.opening' : 'lan.create.go')}</Btn>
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
  let text: ComponentChildren = t.text ?? tr(`lan.trouble.${t.why}`, { address: t.address ?? '' });
  let action: JSX.Element | null = null;
  if (t.why === 'version' && t.hostVersion) {
    const behind = newer(t.hostVersion, mine);
    text = tr(behind ? 'lan.trouble.behind' : 'lan.trouble.ahead', { theirs: t.hostVersion, mine });
    const search = async (): Promise<void> => {
      setSearched('busy');
      setSearched((await checkForUpdate()) ? 'no' : 'none');
    };
    if (behind) {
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
        {t.why === 'unreachable' && <p>{tr('lan.trouble.firewall')}</p>}
        {action && <div class="m-suite">{action}</div>}
      </div>
      <Btn size="petit" sound="back" onClick={() => (trouble.value = null)}>{tr('common.close')}</Btn>
    </Paper>
  );
}

function NeedsGame(): JSX.Element {
  return (
    <div class="m-mur seul">
      <Paper class="m-recherche" seed={152} skew={7} torn={['bottom']}>
        <Craft bit="tape" class="g" /><Craft bit="tape" class="d" />
        <Glyph name="network" size={6} />
        <h2>{tr('lan.browser')}</h2>
        <p>{tr('lan.browser.text')}</p>
        <Btn sheet="baffe" size="gros" onClick={() => openLink(RELEASES)}>{tr('lan.browser.get')}</Btn>
      </Paper>
    </div>
  );
}
