import type { ComponentChildren, JSX } from 'preact';
import { useState } from 'preact/hooks';
import { lobby, profile, route } from '../../app/store';
import type { LobbyState } from '../../net/lobby';
import { getMission, type GameMode } from '../../sim/index';
import { tipFor } from '../kit/index';
import { Chat } from './chat';
import { Corner } from './corner';
import { useBack } from './keys';
import { leaveRoom } from './lan';
import { ME, inPlay, openLobby, seatOf, watch } from './local';
import { missionOptions, nextMission } from './missions';
import { Btn, Glyph, Paper, Stars } from './paper';
import { Ring } from './ring';
import { Rules } from './rules';
import { blocker, busy, salon, type Salon } from './salon';
import { say, tr } from './text';
import { Choice, Header, Modal, Screen, Switch } from './widgets';

/** Salon sur ce PC : escarmouche, survie, ou mission avec des IA alliées. */
export function LocalLobby({ mode }: { mode: 'skirmish' | 'survival' }): JSX.Element | null {
  // L'écran peut être ouvert directement, par exemple en revenant d'une partie en réseau : le salon est alors recréé.
  useState(() => {
    const l = lobby.value;
    if (l?.hostId !== ME || (l.mode !== mode && !(mode === 'skirmish' && l.mode === 'campaign'))) openLobby(mode);
  });
  const s = salon();
  const back = (): void => {
    route.value = { k: s?.l.mode === 'campaign' ? 'campaign' : 'menu' };
  };
  useBack(back);
  if (!s) return null;
  const { l } = s;
  const title = l.mode === 'campaign' && l.missionId ? say(getMission(l.missionId).title) : tr(l.mode === 'survival' ? 'home.survival' : 'home.skirmish');
  return (
    <Table s={s} title={title} tools={l.mode === 'skirmish' ? (
      <>
        <TeamSize s={s} />
        <Switch label={tr('lobby.watch')} hint={tr('lobby.watch.hint')} on={seatOf(l, ME) < 0} onFlip={watch} />
      </>
    ) : <Record l={l} />} left={<Advice l={l} />} />
  );
}

/** Ce qu'il y a à battre : la meilleure vague, ou les étoiles déjà décrochées dans cette mission. */
function Record({ l }: { l: LobbyState }): JSX.Element | null {
  const { stats, missions } = profile.value;
  if (l.mode === 'survival') return stats.bestWave > 0 ? <p class="m-record"><Glyph name="trophy" size={2.38} />{tr('home.record', { n: stats.bestWave })}</p> : null;
  return l.missionId ? <p class="m-record"><Stars n={missions[l.missionId] ?? 0} /></p> : null;
}

/** Salon en réseau. Le quitter se confirme : chez l'hôte, la partie ferme pour tout le monde. */
export function LanLobby(): JSX.Element | null {
  const [leaving, setLeaving] = useState(false);
  useBack(() => setLeaving(true));
  const s = salon();
  if (!s?.room) return null;
  const quit = (): void => {
    leaveRoom();
    route.value = { k: 'browse' };
  };
  return (
    <Table s={s} title={s.l.name} tools={<><Modes s={s} />{s.l.mode === 'skirmish' && <TeamSize s={s} />}</>} left={<Chat s={s} />}
      note={s.host && <Address list={s.room.addresses} />}
      overlay={leaving && (
        <Modal title={tr(s.host ? 'lan.leave.host' : 'lan.leave')} class="m-petite" onClose={() => setLeaving(false)}>
          <p>{tr(s.host ? 'lan.leave.host.text' : 'lan.leave.text')}</p>
          <div class="m-boutons">
            <Btn sheet="baffe" autoFocus onClick={quit}>{tr(s.host ? 'lan.leave.host.yes' : 'lan.leave.yes')}</Btn>
            <Btn sound="back" onClick={() => setLeaving(false)}>{tr('leave.stay')}</Btn>
          </div>
        </Modal>
      )} />
  );
}

function Table({ s, title, note, tools, left, overlay }: {
  s: Salon; title: string; note?: ComponentChildren; tools: ComponentChildren; left: ComponentChildren; overlay?: ComponentChildren;
}): JSX.Element {
  const [picked, setPicked] = useState(-1);
  const mine = seatOf(s.l, s.me);
  // Sans choix, la fiche ouverte est la mienne, et elle me suit si l'hôte me déplace.
  const at = picked >= 0 && inPlay(s.l, picked) ? picked : Math.max(0, mine);
  const pick = (slot: number): void => setPicked(slot === mine ? -1 : slot);
  return (
    <Screen name="salon" label={title} overlay={overlay}>
      <Header title={title} note={note}>{tools}</Header>
      <Ring s={s} picked={at} onPick={pick} />
      <div class="m-table">
        <Paper sheet="kraft" seed={101} skew={6} class="m-volet"><Corner s={s} slot={s.l.slots[at]!} onPick={pick} /></Paper>
        <Paper sheet="kraft" seed={102} skew={6} class="m-volet"><Rules s={s} /></Paper>
      </div>
      <footer class="m-depart">
        <div class="m-gauche">{left}</div>
        <Go s={s} />
      </footer>
    </Screen>
  );
}

/** Bouton de départ, et la raison précise quand il est bloqué, avec de quoi la régler. */
function Go({ s }: { s: Salon }): JSX.Element {
  const { l } = s;
  const stop = blocker(l);
  if (!s.host) {
    const ready = l.slots[seatOf(l, s.me)]?.ready ?? false;
    return (
      <>
        <p class="m-raison" role="status">{tr(ready ? 'lobby.waitHost' : 'lobby.pressReady')}</p>
        <Btn size="gros" sheet={ready ? 'bulle' : 'baffe'} onClick={() => s.act({ k: 'ready', ready: !ready })}>{tr(ready ? 'lobby.unready' : 'lobby.setReady')}</Btn>
      </>
    );
  }
  const side = stop?.why === 'needOpponent' ? 3 : 0;
  const spare = l.slots.find((q) => q.id >= side && q.id < side + 3 && inPlay(l, q.id) && !busy(q));
  return (
    <>
      {stop && (
        <p class="m-raison" role="status">
          {tr(`blocked.${stop.why}`, { names: stop.names.join(', ') })}
          {(stop.why === 'needOpponent' || stop.why === 'needAlly') && spare && (
            <Btn size="petit" onClick={() => s.act({ k: 'slotKind', slot: spare.id, kind: 'ai' })}>{tr('lobby.addAi')}</Btn>
          )}
        </p>
      )}
      <Btn size="gros" sheet="baffe" disabled={stop !== null} onClick={s.start}>{tr(`lobby.start.${l.mode}`)}</Btn>
    </>
  );
}

function Advice({ l }: { l: LobbyState }): JSX.Element {
  const key = l.mode === 'survival' ? 'survival.advice' : l.mode === 'campaign' ? 'campaign.allies' : l.teamSize > 1 ? 'lobby.order' : 'lobby.advice';
  return <p class="m-conseil">{tr(key)}</p>;
}

const humans = (l: LobbyState): number => l.slots.filter((q) => q.kind === 'human').length;

function TeamSize({ s }: { s: Salon }): JSX.Element {
  return (
    <Choice<1 | 2 | 3> label={tr('lobby.size')} value={s.l.teamSize} disabled={!s.host} onPick={(teamSize) => s.act({ k: 'options', options: { teamSize } })}
      options={([1, 2, 3] as const).map((v) => ({ v, label: tr('lobby.size.n', { n: v }), disabled: humans(s.l) > v * 2 }))} />
  );
}

/** L'hôte peut changer de spectacle sans rouvrir de partie. Les modes coopératifs se jouent à trois au plus. */
function Modes({ s }: { s: Salon }): JSX.Element {
  const crowd = humans(s.l) > 3;
  const pick = (mode: GameMode): void => {
    if (mode !== 'campaign') {
      // Les âges d'une mission ne la suivent pas dans les autres modes.
      const ages = s.l.mode === 'campaign' ? { startAge: 0, maxAge: 5 } as const : {};
      return s.act({ k: 'options', options: { mode, missionId: null, teamSize: mode === 'survival' ? 3 : humans(s.l) > 2 ? 2 : 1, ...ages } });
    }
    s.act({ k: 'options', options: missionOptions(nextMission().id) });
  };
  return (
    <Choice<GameMode> label={tr('lobby.mode')} value={s.l.mode} disabled={!s.host} onPick={pick}
      options={(['skirmish', 'survival', 'campaign'] as const).map((v) => ({
        v, label: tr(`home.${v}`), disabled: v !== 'skirmish' && crowd, ...(v !== 'skirmish' && crowd ? { tip: tr('lobby.coopMax') } : {}),
      }))} />
  );
}

/** Ce que l'hôte dicte à un ami dont la liste reste vide. */
function Address({ list }: { list: readonly string[] }): JSX.Element | null {
  const [copied, setCopied] = useState(false);
  const [best, ...others] = list;
  if (!best) return null;
  return (
    <p class="m-adresse">
      <b {...(others.length > 0 ? tipFor(<p>{tr('lan.address.others', { list: others.join(', ') })}</p>) : {})}>{best}</b>
      <button type="button" class="m-lien" onClick={() => void navigator.clipboard.writeText(best).then(() => setCopied(true), () => {})}>{tr(copied ? 'lan.copied' : 'lan.copy')}</button>
      {tr('lan.address')}
    </p>
  );
}
