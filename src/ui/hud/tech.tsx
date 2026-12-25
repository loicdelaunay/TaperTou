import type { JSX } from 'preact';
import { useMemo } from 'preact/hooks';
import { signal } from '@preact/signals';
import { keep, profile, recall, touch } from '../../app/store';
import {
  AGES, RACES, TECH_BY_ID, TICK_RATE, techCost, techStatus, techTicks, techTree,
  type RaceId, type TechBranch, type TechDef, type TechStatus,
} from '../../sim/index';
import { wobble } from '../kit/index';
import { zone } from '../kit/zone';
import { nextAdvice } from './advice';
import { Key, U, shakeNo } from './bits';
import { Pin } from './cut';
import { countdown, int, name, say, secs } from './format';
import { useFill, useHud, useLive } from './model';
import { Ico } from './pictures';
import { TechTip, useTip } from './tips';

/**
 * L'arbre des technologies est un patron de couture : du papier de soie posé sur la scène, qui laisse deviner le
 * combat. Une pièce apprise est cousue dans le tissu de sa branche, une pièce en cours se coud sous nos yeux, une
 * pièce future n'est qu'un tracé en pointillés. Aux paliers à choix, un coup de ciseaux sépare A de B.
 */

const BRANCHES: readonly TechBranch[] = ['war', 'economy', 'defense', 'race'];
const CLOTH: Record<TechBranch, { fill: string; thread: string; dark: boolean }> = {
  war: { fill: '#c93a18', thread: '#f2471f', dark: true },
  economy: { fill: '#f0bd2a', thread: '#c98f0a', dark: false },
  defense: { fill: '#0b6f80', thread: '#0b7f93', dark: true },
  race: { fill: '#6a35d8', thread: '#6a35d8', dark: true },
};
const BRANCH_ICON: Record<Exclude<TechBranch, 'race'>, string> = { war: 'melee', economy: 'coins', defense: 'turret' };
const RACE_ICON: Record<RaceId, string> = { humans: 'human', reptiles: 'dino', machines: 'gears', undead: 'skull' };

/** Mesures du patron, en pixels de maquette. */
const W = 1880;
const H = 768;
const LEFT = 134;
const COL = 288;
const ROW = 161;
const TOP = 112;
const PIECE = 264;
const SOLO = 104;
const HALF = 72;
/** Place prise au-dessus et au-dessous par le reste de l'interface, à son échelle à elle. */
const OVER = 114;
const UNDER = 190;
/** Hauteur d'écran, en px, sous laquelle le patron recouvre la rangée du bas : sur un téléphone, il tiendrait sinon sur un timbre-poste. */
const PHONE = 540;

const GUIDE_KEY = 'tapertou.techGuide';
/** Tracé conseillé : affiché d'office pendant les premières parties, puis selon le choix du joueur. */
const guide = signal<boolean | null>(null);
function guided(): boolean {
  if (guide.value !== null) return guide.value;
  const saved = recall(GUIDE_KEY);
  return saved ? saved === '1' : profile.value.stats.games < 8;
}
function setGuide(on: boolean): void {
  guide.value = on;
  keep(GUIDE_KEY, on ? '1' : '0');
}

const colX = (tier: number): number => LEFT + (tier - 1) * COL + (COL - PIECE) / 2;
const rowY = (row: number): number => TOP + row * ROW;

export function TechTree(): JSX.Element {
  const hud = useHud();
  const race = useLive((h) => h.player.race);
  const age = useLive((h) => h.player.age);
  const tree = useMemo(() => techTree(race), [race]);
  const advice = useLive((h) => (guided() && h.acting ? nextAdvice(h.state, h.player, 3).map((t) => t.id) : []));
  // Le patron se glisse entre le haut et la rangée du bas : il a sa propre échelle quand l'interface est agrandie.
  const u = hud.unit.value;
  const z = zone.value;
  const high = z.bottom - z.top;
  const own = Math.min(u, (z.right - z.left) / (W + 24), (high - (OVER + (high < PHONE ? 0 : UNDER)) * u) / H);
  // Au doigt ou dans une petite fenêtre de navigateur, les textes rapetissent avec le patron au lieu de sortir des pièces : pour lire,
  // on laisse le doigt ou la souris dessus.
  const floor = touch.value || !window.tapertou ? { '--px': `${Math.min(1, own * 1.5)}px` } : {};
  return (
    <div class="tech-panel on" style={{ '--u': `${own}px`, ...floor, top: `${z.top + OVER * u}px`, left: `${(z.left + z.right) / 2}px`, width: U(W), height: U(H) }} role="dialog" aria-label={say('hud.tech.title')}>
      <Tissue age={age} />
      <header>
        <h2>{say('hud.tech.title')}</h2>
        <Current />
        <label class="guide">
          <input type="checkbox" checked={guided()} onChange={(e) => setGuide(e.currentTarget.checked)} />
          <span>{say('hud.tech.guide')}</span>
        </label>
        <button type="button" class="tech-close" aria-label={say('common.close')} onClick={() => hud.close()}><Ico name="cross" size={34} /><Key>T</Key></button>
      </header>
      <Ruler age={age} tree={tree.war} />
      <Threads tree={tree} />
      {BRANCHES.map((b, row) => (
        <section key={b} aria-label={branchName(b, race)}>
          <Swatch branch={b} race={race} row={row} />
          {[1, 2, 3, 4, 5, 6].map((tier) => {
            const cell = tree[b].filter((t) => t.tier === tier);
            return cell.map((t, i) => (
              <Piece
                key={t.id} t={t} x={colX(tier)} y={rowY(row) + (cell.length > 1 ? (i === 0 ? 0 : ROW - HALF - 5) : (ROW - 5 - SOLO) / 2)}
                h={cell.length > 1 ? HALF : SOLO} step={advice.indexOf(t.id)}
              />
            )).concat(cell.length > 1 ? [<Snip key={`${b}${tier}`} x={colX(tier)} y={rowY(row) + (ROW - 5) / 2} />] : []);
          })}
        </section>
      ))}
    </div>
  );
}

const branchName = (b: TechBranch, race: RaceId): string => (b === 'race' ? name(RACES[race].people) : say(`hud.tech.${b}`));

/** Papier de soie : translucide, quadrillé, plié en huit, épinglé aux quatre coins. */
function Tissue({ age }: { age: number }): JSX.Element {
  return (
    <>
      <svg class="tissue" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <pattern id="hud-grid" width="28" height="28" patternUnits="userSpaceOnUse">
            <path d="M28 0H0V28" fill="none" stroke="#9a7440" stroke-opacity="0.2" stroke-width="1" />
          </pattern>
        </defs>
        <path d={sheet(8)} fill="var(--encre)" opacity="0.35" transform="translate(5 8)" />
        <path d={sheet(8)} fill="#f3e4c1" fill-opacity="0.88" />
        <path d={sheet(8)} fill="url(#hud-grid)" />
        {/* Au-delà de l'âge atteint, le papier est encore plus transparent. */}
        {age < 5 && <rect x={LEFT + (age + 1) * COL} y={TOP - 58} width={(5 - age) * COL + 8} height={4 * ROW + 56} fill="var(--encre)" opacity="0.1" />}
        {[1, 2, 3].map((i) => <path key={i} d={`M${(W / 4) * i} 0V${H}`} stroke="#fff" stroke-opacity="0.45" stroke-width="3" />)}
        {[1, 2, 3].map((i) => <path key={i} d={`M${(W / 4) * i + 2} 0V${H}`} stroke="#7a4a2b" stroke-opacity="0.16" stroke-width="2" />)}
        <path d={`M0 ${H / 2 + 22}H${W}`} stroke="#fff" stroke-opacity="0.45" stroke-width="3" />
        <path d={`M0 ${H / 2 + 24}H${W}`} stroke="#7a4a2b" stroke-opacity="0.16" stroke-width="2" />
        {[0, 1, 2].map((i) => <path key={i} d={`M${LEFT - 8} ${rowY(i + 1) - 2.5}H${W - 24}`} stroke="#7a4a2b" stroke-opacity="0.4" stroke-width="1.5" stroke-dasharray="10 7" />)}
      </svg>
      <Pin x={U(24)} y={U(18)} /><Pin x={U(W - 24)} y={U(18)} color="var(--lagon)" /><Pin x={U(24)} y={U(H - 16)} color="var(--recit-2)" /><Pin x={U(W - 24)} y={U(H - 16)} />
    </>
  );
}
function sheet(seed: number): string {
  const p: string[] = [];
  const side = (n: number, f: (t: number, j: number) => [number, number], at: number): void => {
    for (let i = 0; i < n; i++) {
      const [x, y] = f(i / n, wobble(seed, at + i) * 3.5);
      p.push(`${x.toFixed(1)} ${y.toFixed(1)}`);
    }
  };
  side(16, (t, j) => [t * W, 4 + j], 0);
  side(8, (t, j) => [W - 4 + j, t * H], 40);
  side(16, (t, j) => [W - t * W, H - 4 + j], 80);
  side(8, (t, j) => [4 + j, H - t * H], 120);
  return `M${p.join('L')}Z`;
}

/** Mètre ruban : un repère par âge, avec le prix et la durée des pièces de cette colonne. */
function Ruler({ age, tree }: { age: number; tree: TechDef[] }): JSX.Element {
  const costs = useLive((h) => [1, 2, 3, 4, 5, 6].map((tier) => {
    const t = tree.find((q) => q.tier === tier)!;
    return `${int(techCost(h.player, t))}|${secs(Math.round(techTicks(h.player, t) / TICK_RATE))}`;
  }));
  return (
    <div class="ruler" style={{ left: U(LEFT), top: U(TOP - 58), width: U(6 * COL) }}>
      <svg viewBox={`0 0 ${6 * COL} 46`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0 3H${6 * COL}V43H0Z`} fill="var(--encre)" opacity="0.3" transform="translate(2 4)" />
        <path d={`M0 2H${6 * COL}V42H0Z`} fill="#ffd64d" />
        {Array.from({ length: 6 * 20 }, (_, i) => <path key={i} d={`M${(i * COL) / 20} 42v${i % 10 === 0 ? -14 : i % 5 === 0 ? -10 : -6}`} stroke="var(--encre)" stroke-width="1.4" />)}
      </svg>
      {costs.map((c, i) => {
        const [cost, time] = c.split('|');
        return (
          <span key={i} class={`ruler-mark ${i === age ? 'now' : i > age ? 'later' : ''}`} style={{ left: U(i * COL), width: U(COL) }}>
            <b>{name(AGES[i]!.name)}</b>
            <small><Ico name="gold" size={18} />{cost} · {time}</small>
          </span>
        );
      })}
      <Pin x={U((age + 0.5) * COL)} y={U(44)} />
    </div>
  );
}

/** Coupon de tissu aux bords crantés : le nom et la couleur de la branche. */
function Swatch({ branch, race, row }: { branch: TechBranch; race: RaceId; row: number }): JSX.Element {
  const c = CLOTH[branch];
  const zig = (n: number, dx: number, dy: number, ox: number, oy: number): string =>
    `l${dx / n / 2 + ox} ${dy / n / 2 + oy}l${dx / n / 2 - ox} ${dy / n / 2 - oy}`.repeat(n);
  const d = `M6 6${zig(13, 112, 0, 0, -5)}${zig(12, 0, 106, 5, 0)}${zig(13, -112, 0, 0, 5)}${zig(12, 0, -106, -5, 0)}Z`;
  return (
    <div class={`swatch ${c.dark ? 'dark' : ''}`} style={{ left: U(6), top: U(rowY(row) + 16) }}>
      <svg viewBox="0 0 124 118" aria-hidden="true">
        <path d={d} fill="var(--encre)" opacity="0.35" transform="translate(2 4)" />
        <path d={d} fill={c.fill} />
        <path d={d} fill="url(#hud-grain)" />
        <path d="M14 14H110V104H14Z" fill="none" stroke={c.dark ? '#fff' : 'var(--encre)'} stroke-opacity="0.45" stroke-width="1.6" stroke-dasharray="7 5" />
      </svg>
      <Ico name={branch === 'race' ? RACE_ICON[race] : BRANCH_ICON[branch]} size={54} />
      <b>{branchName(branch, race)}</b>
    </div>
  );
}

/** Fil qui relie les pièces : tendu entre deux pièces cousues, en pointillés vers la suite. */
function Threads({ tree }: { tree: Record<TechBranch, TechDef[]> }): JSX.Element {
  const done = useLive((h) => h.player.techs.join(' '));
  const has = new Set(done.split(' '));
  const lines: JSX.Element[] = [];
  BRANCHES.forEach((b, row) => {
    const mid = rowY(row) + (ROW - 5) / 2;
    const portY = (t: TechDef): number => (t.choice ? mid + (t.choice === 'A' ? -1 : 1) * (ROW - 5 - HALF) / 2 : mid);
    for (const t of tree[b]) {
      for (const n of tree[b]) {
        if (n.tier !== t.tier + 1) continue;
        const x1 = colX(t.tier) + PIECE - 6;
        const x2 = colX(n.tier) + 6;
        const sewn = has.has(t.id) && has.has(n.id);
        const cx = (x1 + x2) / 2;
        lines.push(
          <path
            key={`${t.id}${n.id}`} d={`M${x1} ${portY(t)}C${cx} ${portY(t)} ${cx} ${portY(n)} ${x2} ${portY(n)}`} fill="none"
            stroke={sewn ? CLOTH[b].thread : '#7a4a2b'} stroke-width={sewn ? 4.5 : 2} stroke-opacity={sewn ? 1 : has.has(t.id) ? 0.8 : 0.35} stroke-dasharray={sewn ? '' : '6 6'}
          />,
        );
      }
    }
  });
  return <svg class="threads" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">{lines}</svg>;
}

/** Entre A et B : « ou », et le trait de coupe. */
const Snip = ({ x, y }: { x: number; y: number }): JSX.Element => (
  <span class="snip" style={{ left: U(x), top: U(y), width: U(PIECE) }} aria-hidden="true">
    <svg viewBox="0 0 30 20">
      <path d="M11 9L29 3M11 11L29 17" stroke="var(--encre)" stroke-width="2.6" stroke-linecap="round" />
      <circle cx="6" cy="5" r="4" fill="none" stroke="var(--baffe)" stroke-width="2.6" /><circle cx="6" cy="15" r="4" fill="none" stroke="var(--baffe)" stroke-width="2.6" />
    </svg>
    <i />
    <b>{say('hud.tech.or')}</b>
    <i />
  </span>
);

/** Silhouette d'une pièce de patron : un côté galbé, des crans de montage. */
function outline(id: string, h: number, grow: number): string {
  const s = id.length * 7 + id.charCodeAt(0) + id.charCodeAt(id.length - 1);
  const b = 3 + 3 * wobble(s, 1);
  const l = grow;
  const w = PIECE - grow;
  const t = grow;
  const d = h - grow;
  return `M${l + 5} ${t}Q${w / 2} ${t - b} ${w - 4} ${t + 1}Q${w + 5} ${h * 0.5} ${w - 3} ${d}Q${w / 2} ${d + b} ${l + 3} ${d - 1}Q${l - 5} ${h * 0.55} ${l + 5} ${t}Z`;
}

const LOCKED: ReadonlySet<TechStatus> = new Set<TechStatus>(['needAge', 'needPrev']);

function Piece({ t, x, y, h, step }: { t: TechDef; x: number; y: number; h: number; step: number }): JSX.Element {
  const hud = useHud();
  const tip = useTip();
  const v = useLive((q) => ({ st: techStatus(q.player, t), rich: q.player.gold >= techCost(q.player, t), idle: !q.player.research }), t.id);
  const c = CLOTH[t.branch];
  const sew = useFill<SVGPathElement>((q) => (q.player.research?.tech === t.id ? 1 - q.player.research.t / q.player.research.total : 0), (el, p) => el.setAttribute('stroke-dashoffset', String(100 - 100 * p)), t.id, v.st);
  const state = LOCKED.has(v.st) ? 'locked' : v.st;
  return (
    <button
      type="button" class={`piece ${state} ${t.choice ? '' : 'solo'} ${v.st === 'available' && v.rich && v.idle ? 'open' : ''} ${v.st === 'done' && c.dark ? 'dark' : ''}`}
      style={{ left: U(x), top: U(y), width: U(PIECE), height: U(h) }}
      onClick={(e) => {
        if (v.st === 'done' || v.st === 'researching') return;
        if (!hud.order({ k: 'research', tech: t.id }, 'research', e.currentTarget)) shakeNo(e.currentTarget);
      }}
      {...tip(<TechTip id={t.id} />)}
    >
      <svg viewBox={`0 0 ${PIECE} ${h}`} aria-hidden="true">
        {state !== 'locked' && state !== 'excluded' && <path d={outline(t.id, h, 0)} fill="var(--encre)" opacity="0.32" transform="translate(2.5 4)" />}
        <path class="piece-paper" d={outline(t.id, h, 0)} fill={v.st === 'done' ? c.fill : undefined} />
        {v.st === 'done' && <path d={outline(t.id, h, 0)} fill="url(#hud-grain)" />}
        <path d={outline(t.id, h, 5.5)} class="piece-seam" />
        {v.st === 'researching' && (
          <>
            <path d={outline(t.id, h, 5.5)} fill="none" stroke={c.fill} stroke-width="5" pathLength={100} stroke-dasharray="100" stroke-dashoffset="100" ref={sew} />
            <path d={outline(t.id, h, 5.5)} fill="none" stroke="#fbfaf4" stroke-width="5" pathLength={100} stroke-dasharray="0.8 1.2" />
          </>
        )}
        {/* Crans de montage */}
        <path d={`M0 ${h / 2 - 5}l7 5l-7 5Z`} fill={v.st === 'done' ? '#f3e4c1' : 'var(--encre)'} opacity={state === 'locked' ? 0.4 : 1} />
      </svg>
      <Ico name={t.icon} size={t.choice ? 36 : 42} class="piece-icon" />
      <strong>{name(t.name)}</strong>
      <span>{name(t.desc)}</span>
      {t.choice && <b class="piece-letter">{t.choice}</b>}
      {v.st === 'done' && <Ico name="check" size={28} class="piece-mark" />}
      {v.st === 'needAge' && <Ico name="lock" size={24} class="piece-mark" />}
      {v.st === 'researching' && <Left />}
      {step >= 0 && <b class={`chalk ${step === 0 ? 'first' : ''}`}>{step === 0 ? say('hud.tech.advised') : step + 1}</b>}
    </button>
  );
}
const Left = (): JSX.Element => <em class="piece-left">{useLive((h) => countdown(h.player.research?.t ?? 0))}</em>;

function Current(): JSX.Element {
  const hud = useHud();
  const id = useLive((h) => h.player.research?.tech ?? '');
  const left = useLive((h) => countdown(h.player.research?.t ?? 0));
  const t = id ? TECH_BY_ID[id] : undefined;
  if (!t) return <p class="tech-now idle"><Ico name="scroll" size={30} />{say('hud.tech.none')}</p>;
  return (
    <p class="tech-now">
      <Ico name={t.icon} size={34} />
      <span>{say('hud.tech.now', { tech: name(t.name), t: left })}</span>
      {hud.acting && <button type="button" class="tech-cancel" onClick={() => hud.order({ k: 'cancelResearch' }, 'back')}>{say('hud.tech.cancel')}</button>}
    </p>
  );
}

