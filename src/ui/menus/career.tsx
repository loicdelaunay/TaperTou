import type { CSSProperties, JSX } from 'preact';
import { useState } from 'preact/hooks';
import { TITLES, favouriteRace, levelInfo, titleProgress, titleText, type TitleDef } from '../../app/profile';
import { sync } from '../../app/account';
import { linked, patchProfile, profile, route } from '../../app/store';
import { RACES, RACE_IDS, type RaceId } from '../../sim/index';
import { Gauge, uiSound } from '../kit/index';
import { AccountDesk, accountOpen, inBrowser, keepingText, openAccount } from './account';
import { useBack } from './keys';
import { Btn, Craft, Cutout, Glyph, Paper } from './paper';
import { Face, Puppet } from './puppet';
import { num, say, tr } from './text';
import { Field, Header, Screen, Swatches } from './widgets';

/** La loge de l'artiste : le miroir où l'on se prépare, le palmarès punaisé à côté, les titres gagnés sur scène. */
export function Career(): JSX.Element {
  useBack(() => {
    route.value = { k: 'menu' };
  });
  return (
    <Screen name="loge" label={tr('home.profile')} overlay={accountOpen() ? <AccountDesk /> : null}>
      <Header title={tr('home.profile')} note={<p class={`m-garde ${linked.value ? '' : inBrowser() ? 'alerte' : ''}`} role="status">{keepingText()}</p>}>
        {linked.value
          ? <Btn sheet={sync.value === 'out' ? 'baffe' : 'bulle'} onClick={() => openAccount('manage')}>{tr('account.mine')}</Btn>
          : <>
            <Btn sheet="recit" onClick={() => openAccount('create')}>{tr('account.create.do')}</Btn>
            <Btn onClick={() => openAccount('login')}>{tr('account.login.do')}</Btn>
          </>}
      </Header>
      <div class="m-coulisses">
        <Mirror />
        <Record />
        <Titles />
      </div>
    </Screen>
  );
}

function Mirror(): JSX.Element {
  const p = profile.value;
  const [name, setName] = useState(p.name);
  const { level, into, need } = levelInfo(p.xp);
  const [model, setModel] = useState<RaceId>(() => favouriteRace(p));
  const type = (v: string): void => {
    setName(v);
    // Un nom vidé n'est pas gardé : personne n'entre en scène sans nom.
    if (v.trim()) patchProfile({ name: v.trim() });
  };
  return (
    <section class="m-miroir-loge" aria-label={tr('profile.costume')}>
      <div class="m-glace">
        {Array.from({ length: 16 }, (_, i) => <i key={i} class="m-ampoule" style={{ '--i': i } as CSSProperties} />)}
        <div class="m-reflet"><Puppet key={model} unit={`${model}_champion`} color={p.color} /></div>
        <div class="m-modeles" role="radiogroup" aria-label={tr('lobby.race')}>
          {RACE_IDS.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={r === model} aria-label={say(RACES[r].name)} onClick={() => {
              uiSound.play('click');
              setModel(r);
            }}><Face unit={`${r}_champion`} color={p.color} /></button>
          ))}
        </div>
      </div>
      <Paper class="m-fiche" seed={241} skew={5}>
        <Field label={tr('welcome.name')} value={name} max={20} onType={type} />
        <p class="m-titre-porte">{say(titleText(p.title))}</p>
        <Swatches label={tr('lobby.color')} value={p.color} level={level} onPick={(color) => patchProfile({ color })} />
        <div class="m-regle">
          <b>{tr('profile.level', { n: level })}</b>
          <Gauge value={into} max={need} color="var(--recit)" label={tr('profile.xp', { n: num(into), max: num(need) })} />
          <span>{tr('profile.xp', { n: num(into), max: num(need) })}</span>
        </div>
      </Paper>
    </section>
  );
}

/** Palmarès, imprimé comme un programme : l'intitulé, des points de conduite, le chiffre. */
function Record(): JSX.Element {
  const { stats } = profile.value;
  const counted = Object.values(stats.byRace).reduce((n, r) => n + r.games, 0);
  const rows: [string, string][] = [
    [tr('profile.games'), num(stats.games)],
    [tr('profile.wins'), counted > 0 ? tr('profile.wins.rate', { n: num(stats.wins), p: Math.round((100 * stats.wins) / counted) }) : num(stats.wins)],
    [tr('profile.kills'), num(stats.kills)],
    [tr('profile.losses'), num(stats.losses)],
    [tr('profile.crits'), num(stats.crits)],
    [tr('profile.ricochets'), num(stats.ricochets)],
    [tr('profile.ages'), num(stats.ages)],
    [tr('profile.wave'), stats.bestWave > 0 ? num(stats.bestWave) : tr('profile.wave.none')],
  ];
  return (
    <div class="m-palmares">
      <Paper seed={242} skew={6} sheet="kraft">
        <Craft bit="pin" />
        <h2>{tr('profile.record')}</h2>
        <dl class="m-conduite">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </Paper>
      <Paper seed={243} skew={6} sheet="kraft">
        <Craft bit="pin" />
        <h2>{tr('profile.byRace')}</h2>
        <ul class="m-peuple-bilan">
          {RACE_IDS.map((r) => {
            const { games, wins } = stats.byRace[r] ?? { games: 0, wins: 0 };
            return (
              <li key={r}>
                <Face unit={`${r}_champion`} color={profile.value.color} />
                <span>{say(RACES[r].name)}</span>
                <b>{games > 0 ? tr('profile.rate', { p: Math.round((100 * wins) / games), wins, games }) : tr('profile.never')}</b>
                <Gauge value={wins} max={Math.max(1, games)} color="var(--baffe)" label={say(RACES[r].name)} />
              </li>
            );
          })}
        </ul>
      </Paper>
    </div>
  );
}

function Titles(): JSX.Element {
  const p = profile.value;
  const mine = (t: TitleDef): boolean => p.unlockedTitles.includes(t.id);
  const list = [...TITLES].sort((a, b) => Number(mine(b)) - Number(mine(a)));
  return (
    <section class="m-titres" aria-label={tr('profile.titles')}>
      <h2>{tr('profile.titles.count', { n: p.unlockedTitles.length, max: TITLES.length })}</h2>
      <div role="radiogroup" aria-label={tr('profile.titles')} class="m-billets">
        {list.map((t, i) => {
          const own = mine(t);
          const on = p.title === t.id;
          const goal = own ? null : titleProgress(t, p);
          return (
            <button
              key={t.id} type="button" role="radio" aria-checked={on} aria-disabled={!own} class={`m-papier m-billet ${on ? 'recit' : ''} ${own ? '' : 'verrou'}`}
              onMouseEnter={() => own && uiSound.play('hover')}
              onClick={() => {
                if (!own) return uiSound.play('error');
                uiSound.play('click');
                patchProfile({ title: t.id });
              }}
            >
              <Cutout seed={i + 260} skew={3} />
              <strong>{say(t.name)}</strong>
              <span>{say(t.how)}</span>
              {!own && <Glyph name="lock" size={1.5} />}
              {goal && goal.to > 1 && <em>{num(goal.done)} / {num(goal.to)}</em>}
            </button>
          );
        })}
      </div>
    </section>
  );
}
