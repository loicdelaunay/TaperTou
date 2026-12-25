import type { CSSProperties, JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { COLORS, featOf, levelInfo, missionOpen, played, rewardColor, titleText, xpLines, xpStops } from '../../app/profile';
import { lobby, patchProfile, profile, result, route, type MatchResult } from '../../app/store';
import { AGES, MAPS, PLAYER_COLORS, getMission, getUnit, missionObjectives, missionStars, type PlayerState } from '../../sim/index';
import { Gauge, tipFor } from '../kit/index';
import { actions } from './actions';
import { useBack } from './keys';
import { leaveRoom, reopened, room, leading } from './lan';
import { ME, newSeed, startMission } from './local';
import { ROUTE, ROUTE_IDS } from './missions';
import { Btn, Craft, Cutout, Glyph, Paper, Stars } from './paper';
import { Puppet } from './puppet';
import { Curtain } from './scenery';
import { clock, nameOf, num, quote, say, tr, trn } from './text';
import { LeaveRoom, Screen } from './widgets';

/** Le rideau est tombé : le programme du spectacle, avec le verdict, la vedette du soir et les comptes. */
export function End(): JSX.Element | null {
  const r = result.value;
  const [leaving, setLeaving] = useState(false);
  const go = (): void => {
    leaveRoom();
    route.value = { k: 'menu' };
  };
  // Une touche Échap de trop au baisser du rideau ne doit pas renvoyer les amis de l'hôte chez eux.
  const menu = (): void => (room.value ? setLeaving(true) : go());
  useBack(menu);
  if (!r) return null;
  const title = verdict(r);
  return (
    <Screen name="fin" label={title} overlay={leaving && room.value ? <LeaveRoom conn={room.value.conn} onLeave={go} onStay={() => setLeaving(false)} /> : null}>
      <Curtain />
      {r.won && <div class="m-confettis" aria-hidden="true">{Array.from({ length: 34 }, (_, i) => <i key={i} style={{ '--i': i } as CSSProperties} />)}</div>}
      <div class="m-programme">
        <Paper class="m-page g" seed={301} skew={5}>
          <h1 class={r.won === true ? 'gagne' : r.won === false ? 'perdu' : ''}>{title}</h1>
          <p class="m-lieu">{say(MAPS.find((m) => m.id === r.config.map)!.name)}, {clock(played(r.state))}</p>
          <Outcome r={r} />
          <Star r={r} />
        </Paper>
        <Paper class="m-page d" seed={302} skew={5}>
          <Craft bit="split" class="haut" /><Craft bit="split" class="bas" />
          <Scores r={r} />
          {r.me >= 0 && <Pay r={r} />}
          {r.me >= 0 && r.state.players.length <= 2 && <Details p={r.state.players[r.me]!} />}
        </Paper>
      </div>
      <Exits r={r} onMenu={menu} />
    </Screen>
  );
}

function verdict(r: MatchResult): string {
  const { winner, survival } = r.state;
  if (survival) return survival.cleared > 0 ? tr('end.survival', { n: survival.cleared }) : tr('end.survival.none');
  if (r.won !== null) return tr(r.won ? 'end.win' : 'end.lose');
  return tr(winner === 0 ? 'end.left' : winner === 1 ? 'end.right' : 'end.draw');
}

/** Ce qui compte en plus de la victoire : record de vagues, ou objectifs et étoiles de la mission. */
function Outcome({ r }: { r: MatchResult }): JSX.Element | null {
  const s = r.state;
  if (s.survival) {
    const best = profile.value.stats.bestWave;
    if (r.me < 0 || best === 0) return null;
    return <p class="m-bilan">{tr(s.survival.cleared >= best ? 'end.record' : 'end.recordIs', { n: best })}</p>;
  }
  if (!s.campaign) return null;
  return (
    <div class="m-bilan">
      <p><b>{say(getMission(s.campaign.missionId).title)}</b> <Stars n={missionStars(s)} /></p>
      <ul>
        {missionObjectives(s).filter((o) => !o.main).map((o) => (
          <li key={o.id}><Glyph name={o.status === 'done' ? 'check' : 'cross'} size={1.38} />{say(o.text)}</li>
        ))}
      </ul>
    </div>
  );
}

/** La troupe qui a mis le plus d'adversaires au tapis, tous joueurs confondus. */
function Star({ r }: { r: MatchResult }): JSX.Element {
  const p = r.state.players.filter((q) => q.stats.bestUnit.def && q.stats.bestUnit.kills > 0).sort((a, b) => b.stats.bestUnit.kills - a.stats.bestUnit.kills)[0];
  if (!p) return <p class="m-personne">{tr('end.star.none')}</p>;
  const { def, kills, level } = p.stats.bestUnit;
  const d = getUnit(def);
  return (
    <section class="m-vedette">
      <i class="m-halo" />
      <Puppet unit={def} color={p.color} pose="cast" fit />
      <div>
        <h2>{tr('end.star')}</h2>
        <strong>{say(d.name)}</strong>
        <p>{trn('end.star.of', kills, { name: nameOf(p) })} <Stars n={level} max={5} label={trn('end.star.level', level)} /></p>
        <p>{quote(d.flavor)}</p>
      </div>
    </section>
  );
}

/* ───────────────────────── Les comptes ───────────────────────── */

const COLUMNS: readonly { k: 'kills' | 'losses' | 'damage' | 'gold' | 'crits' | 'ricochets'; icon: string; of: (p: PlayerState) => number }[] = [
  { k: 'kills', icon: 'melee', of: (p) => p.stats.kills },
  { k: 'losses', icon: 'skull', of: (p) => p.stats.losses },
  { k: 'damage', icon: 'blast', of: (p) => p.stats.dmgUnits + p.stats.dmgStructs },
  { k: 'gold', icon: 'coins', of: (p) => p.stats.goldEarned },
  { k: 'crits', icon: 'crit', of: (p) => p.stats.crits },
  { k: 'ricochets', icon: 'pierce', of: (p) => p.stats.ricochets },
];
const short = (n: number): string => (n >= 10000 ? tr('end.thousand', { n: num(n / 1000) }) : num(n));

function Scores({ r }: { r: MatchResult }): JSX.Element {
  // La horde et les figurants de mission n'ont pas de comptes à rendre.
  const players = r.state.players.filter((p) => p.controller.kind !== 'horde');
  const top = COLUMNS.map((c) => Math.max(1, ...players.map(c.of)));
  return (
    <table class="m-comptes">
      <caption class="m-cache">{tr('end.scores')}</caption>
      <thead>
        <tr>
          <th scope="col">{tr('end.player')}</th>
          {COLUMNS.map((c) => <th key={c.k} scope="col" tabIndex={0} {...tipFor(tr(`end.col.${c.k}.tip`))}><Glyph name={c.icon} size={1.88} /><span>{tr(`end.col.${c.k}`)}</span></th>)}
        </tr>
      </thead>
      {([0, 1] as const).map((team) => (
        <tbody key={team}>
          {players.filter((p) => p.team === team).map((p) => (
            <tr key={p.id} class={p.id === r.me ? 'moi' : ''} style={{ '--c': PLAYER_COLORS[p.color] } as CSSProperties}>
              <th scope="row">
                <i /><span>{nameOf(p)}<small>{say(AGES[p.age]!.name)}</small></span>
                {r.state.winner === team && !r.state.campaign && <Glyph name="trophy" size={1.9} />}
              </th>
              {COLUMNS.map((c, i) => {
                const n = c.of(p);
                return <td key={c.k} class={n === top[i] && players.length > 1 ? 'meilleur' : ''}>{short(n)}<i style={{ width: `${(100 * n) / top[i]!}%` }} /></td>;
              })}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

/** À un ou deux, la page a de la place : le détail de sa propre partie. */
function Details({ p }: { p: PlayerState }): JSX.Element {
  const { trained, dmgStructs, parries, powers, techs, goldSpent } = p.stats;
  const rows = [['trained', trained], ['structs', dmgStructs], ['parries', parries], ['powers', powers], ['techs', techs], ['spent', goldSpent]] as const;
  return <dl class="m-conduite m-detail">{rows.map(([k, n]) => <div key={k}><dt>{tr(`end.detail.${k}`)}</dt><dd>{num(n)}</dd></div>)}</dl>;
}

/* ───────────────────────── Le cachet de l'artiste ───────────────────────── */

/** Temps laissé à la page pour se poser, à la jauge pour se remplir (voir programme.css), et à une jauge neuve pour s'afficher vide. */
const SETTLE_MS = 600;
const FILL_MS = 950;
const FRESH_MS = 60;

function Pay({ r }: { r: MatchResult }): JSX.Element {
  const [stops] = useState(() => xpStops(profile.value.xp - r.xp, profile.value.xp));
  const [at, setAt] = useState(0);
  const { level, into, need } = levelInfo(stops[at]!);
  useEffect(() => {
    if (at === stops.length - 1) return;
    const timer = setTimeout(() => setAt(at + 1), at === 0 ? SETTLE_MS : into === 0 ? FRESH_MS : FILL_MS);
    return () => clearTimeout(timer);
  }, [at]);
  const lines = xpLines(featOf(r.state, r.me));
  return (
    <section class="m-cachet">
      <header>
        <h2>{r.xp > 0 ? tr('end.xp', { n: num(r.xp) }) : tr('end.xp.none')}</h2>
        <p>{lines.map((l) => <span key={l.why}>{tr(`end.xp.${l.why}`)} <b>+{l.xp}</b></span>)}</p>
      </header>
      <div class="m-regle">
        <b>{tr('profile.level', { n: level })}</b>
        <Gauge key={level} value={into} max={need} color="var(--recit)" label={tr('profile.xp', { n: num(into), max: num(need) })} />
        <span>{tr('profile.xp', { n: num(into), max: num(need) })}</span>
      </div>
      {(r.levelAfter > r.levelBefore || r.unlocked.length > 0) && (
        <ul class="m-gains">
          {r.levelAfter > r.levelBefore && <li class="m-papier baffe"><Cutout seed={311} skew={4} /><b>{tr('end.levelUp', { n: r.levelAfter })}</b></li>}
          {r.unlocked.map((u, i) => <Reward key={u} id={u} seed={312 + i} />)}
        </ul>
      )}
    </section>
  );
}

function Reward({ id, seed }: { id: string; seed: number }): JSX.Element {
  const color = rewardColor(id);
  const worn = profile.value.title === id;
  return (
    <li class="m-papier recit">
      <Cutout seed={seed} skew={4} />
      {color !== null ? (
        <><i class="m-pastille" style={{ background: PLAYER_COLORS[color] }} /><span>{tr('end.newColor')} <b>{say(COLORS[color]!.name)}</b></span></>
      ) : (
        <>
          <span>{tr('end.newTitle')} <b>{say(titleText(id))}</b></span>
          <button type="button" class="m-lien" disabled={worn} onClick={() => patchProfile({ title: id })}>{tr(worn ? 'end.worn' : 'end.wear')}</button>
        </>
      )}
    </li>
  );
}

/* ───────────────────────── La sortie ───────────────────────── */

function Exits({ r, onMenu }: { r: MatchResult; onMenu: () => void }): JSX.Element {
  const lan = room.value;
  const wasLan = lobby.value !== null && lobby.value.hostId !== ME;
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (waiting && reopened.value) route.value = { k: 'lobby' };
    // L'hôte est parti pendant qu'on l'attendait : c'est à nous de rouvrir le salon.
    else if (waiting && leading.value) lan?.conn.backToLobby?.();
  }, [waiting, reopened.value, leading.value]);

  if (wasLan) {
    const back = (): void => {
      if (lan!.conn.isHost) lan!.conn.backToLobby?.();
      setWaiting(true);
    };
    return (
      <footer class="m-sorties">
        {lan
          ? <Btn sheet="baffe" size="gros" autoFocus disabled={waiting} onClick={back}>{tr(waiting ? 'end.waitHost' : 'end.lobby')}</Btn>
          : <p>{tr('end.hostGone')}</p>}
        <Btn onClick={onMenu}>{tr('end.menu')}</Btn>
      </footer>
    );
  }
  const again = (): void => actions.startMatch({ ...r.config, seed: newSeed() }, r.me);
  const at = ROUTE_IDS.indexOf(r.config.missionId ?? '');
  const next = at >= 0 && r.won ? ROUTE[at + 1] : undefined;
  return (
    <footer class="m-sorties">
      {next && missionOpen(profile.value, ROUTE_IDS, next.id)
        ? <><Btn sheet="baffe" size="gros" autoFocus onClick={() => startMission(next.id)}>{tr('end.next')}</Btn><Btn onClick={again}>{tr('end.again')}</Btn></>
        : <Btn sheet="baffe" size="gros" autoFocus onClick={again}>{tr('end.again')}</Btn>}
      {at >= 0
        ? <Btn onClick={() => (route.value = { k: 'campaign' })}>{tr('end.map')}</Btn>
        : <Btn onClick={() => (route.value = { k: r.config.mode === 'survival' ? 'survival' : 'skirmish' })}>{tr('end.lobby')}</Btn>}
      <Btn onClick={onMenu}>{tr('end.menu')}</Btn>
    </footer>
  );
}
