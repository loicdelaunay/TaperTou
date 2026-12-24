import type { Settings } from '../../app/contracts';
import { LANE_DEPTH } from '../../sim/constants';
import type { Team, UnitRole } from '../../sim/types';
import { groundY } from '../contracts';
import type { Actor } from './actors';
import type { Camera } from './camera';
import { arrange, lift, type Tag } from './overhead-layout';
import { QuadBatch, tint } from './quads';
import { EFFECT_ICONS, STRIP, type TagAtlas } from './tag-atlas';

/** Ce qui flotte au-dessus d'une troupe : barre de vie, étoiles de vétéran, effets en cours. */
export interface Label extends Tag {
  alpha: number;
  /** Hauteur affichée, en pixels : rejoint doucement le cran choisi. */
  rise: number;
  bar: boolean;
  stars: number;
  icons: number[];
  /** Décalage du centre de la barre : les icônes la prolongent à droite. */
  shift: number;
}

const GAP = 5;
/** Le placement n'est revu que quelques fois par seconde ; entre deux, chaque étiquette suit sa troupe. */
const REPLAN = 0.12;
const ICON = 19;
/** Pas entre deux icônes : elles se chevauchent un peu, comme des gommettes. */
const ICON_STEP = 14;
const STAR = 11;
/** Part de la première icône qui mord sur le bout de la barre. */
const TUCK = 6;
const RANK: Record<UnitRole, number> = { champion: 60, giant: 45, heavy: 14, special: 13, ranged: 10, fast: 10, melee: 10, summon: 4 };
const WHITE = 0xfbfaf4;
/** Bord des barres d'en face : papier clair chez nous, carton sombre chez eux. Six couleurs de joueurs ne disent pas assez vite qui est qui. */
const FOE_EDGE = 0x33204a;
/** Durée pendant laquelle la barre d'une troupe tombée finit de se vider. */
const FAREWELL = 0.42;

export const newLabel = (): Label => ({ x: 0, y: 0, w: 0, h: 0, rank: 0, slot: -1, still: 9, alpha: 0, rise: 0, bar: false, stars: 0, icons: [], shift: 0 });

const barWidth = (a: Actor): number => Math.min(150, 26 + a.def.radius * a.size * 1.25);

export class Overhead {
  readonly batch: QuadBatch;
  private readonly order: Label[] = [];
  private readonly shown: Actor[] = [];
  private wait = 0;
  /** Icônes par troupe : moins dans la cohue. */
  private most = 3;
  private side: Team = 0;

  constructor(private readonly atlas: TagAtlas, private readonly camera: Camera) {
    this.batch = new QuadBatch(atlas.texture, 6000);
  }

  /**
   * side : notre camp. pointer : point de l'écran que la flèche de sélection doit montrer. aim : zone visée ; ses limites
   * restent visibles par-dessus la mêlée, qui cache le dessin au sol.
   */
  update(
    dt: number, actors: readonly Actor[], mode: Settings['healthBars'], me: number, side: Team, focus: number,
    pointer: { x: number; y: number } | null, bob: number, aim: { x: number; radius: number } | null,
  ): void {
    this.side = side;
    const cam = this.camera;
    const k = cam.base * Math.min(1.3, Math.max(0.68, Math.sqrt(cam.zoom)));
    const half = cam.width / 2 + 90 * k;
    this.wait -= dt;
    const plan = this.wait <= 0;
    if (plan) {
      this.wait = REPLAN;
      this.most = this.order.length > 50 ? 1 : this.order.length > 28 ? 2 : 3;
      this.order.length = 0;
    }
    this.shown.length = 0;
    const { scale, height } = cam;
    const x0 = cam.width / 2 + cam.offX - cam.x * scale;
    const y0 = cam.horizon + cam.offY;
    for (const a of actors) {
      this.drain(a, dt);
      const l = a.label;
      l.still += dt;
      if (!a.onScreen) {
        l.alpha = 0;
        continue;
      }
      if (plan || a.hurt < REPLAN) this.compose(a, mode, me, a.id === focus, k);
      const x = x0 + (a.sx + a.push) * scale;
      l.x = x + l.shift;
      // Un géant vu de près garde sa barre sous les étiquettes du haut de l'écran.
      l.y = Math.max(y0 + (groundY(a.sy) - a.sz - a.view.height * a.size - 7) * scale, height * 0.1 + l.h);
      const wanted = l.h > 0 && Math.abs(x - cam.width / 2) < half;
      if (plan && wanted) this.order.push(l);
      if (!wanted && l.alpha <= 0.01) {
        l.alpha = 0;
        continue;
      }
      this.shown.push(a);
    }
    if (plan) arrange(this.order, GAP * k);

    const quick = 1 - Math.exp(-14 * dt);
    this.shown.sort((a, b) => a.label.rank - b.label.rank);
    this.batch.begin();
    for (const a of this.shown) {
      const l = a.label;
      const on = l.h > 0 && l.slot >= 0;
      l.alpha += ((on ? 1 : 0) - l.alpha) * quick;
      if (on) l.rise += (lift(l, l.slot, GAP * k) - l.rise) * quick;
      if (l.alpha > 0.03) this.draw(a, k);
    }
    if (aim) this.limits(aim, k);
    if (pointer) {
      const own = this.shown.find((a) => a.id === focus)?.label;
      const y = (own ? Math.min(pointer.y, own.y - own.rise - own.h) : pointer.y) - (3 + bob * 7) * k;
      this.batch.frame(pointer.x, y, 0, k);
      this.batch.quad(-20, -46, 20, 0, this.atlas.arrow, tint(0xffffff, 1));
    }
    this.batch.end();
  }

  /** Pointillés verticaux aux deux bords de la zone visée, plus discrets en montant. */
  private limits(aim: { x: number; radius: number }, k: number): void {
    const cam = this.camera;
    const { dot } = this.atlas;
    for (const side of [-1, 1]) {
      const foot = cam.toScreen(aim.x + side * aim.radius, LANE_DEPTH / 2, 0);
      const tall = 210 * cam.scale;
      const n = 9;
      for (let i = 0; i < n; i++) {
        const y = foot.y - (tall * i) / n;
        const fade = (1 - i / n) ** 1.2;
        this.batch.frame(foot.x, y, 0, 1);
        const h = tall / n / 1.7;
        this.batch.quad(1.5 - 2 * k, 2 - h, 1.5 + 2 * k, 2, dot, tint(0x1a1126, 0.5 * fade));
        this.batch.quad(-2 * k, -h, 2 * k, 0, dot, tint(WHITE, fade));
      }
    }
  }

  /** PV perdus : la traînée attend un instant, puis fond vers la vraie valeur. */
  private drain(a: Actor, dt: number): void {
    const { hp, maxHp } = a.unit;
    if (a.dying) a.fell += dt;
    if (a.trail <= hp) a.trail = hp;
    else if (a.hurt > 0.22 || a.dying) a.trail = Math.max(hp, a.trail - (maxHp * 0.35 + (a.trail - hp) * 5) * dt);
  }

  /** Décide de ce que l'étiquette montre, de sa taille et de son importance. */
  private compose(a: Actor, mode: Settings['healthBars'], me: number, focus: boolean, k: number): void {
    const l = a.label;
    const u = a.unit;
    l.icons.length = 0;
    l.stars = 0;
    l.bar = false;
    if (a.dying ? a.fell < FAREWELL && l.alpha > 0.1 : u.act !== 'spawn') {
      const hurt = u.hp < u.maxHp - 0.5 || a.trail > u.hp + 0.5 || (u.maxShield > 0 && u.shield < u.maxShield - 0.5);
      l.bar = focus || mode === 'always' || (mode === 'hurt' && hurt);
      if (!a.dying && (mode !== 'never' || focus)) {
        if (u.level > 1) l.stars = u.level;
        for (let i = 0; i < EFFECT_ICONS.length && l.icons.length < this.most; i++) {
          for (const e of u.fx) {
            // Les auras se rafraîchissent sans cesse avec une durée très courte : on ne les montre pas.
            if (e.k === EFFECT_ICONS[i]![0] && (e.t > 7 || i < 3)) l.icons.push(i);
          }
        }
      }
    }
    const lost = 1 - u.hp / Math.max(1, u.maxHp);
    l.rank = (u.boss ? 100 : 0) + RANK[a.def.role] + lost * 8 + (a.hurt < 2.5 ? 10 : 0) + u.level * 1.5 + (a.owner === me ? 3 : 0)
      + (l.icons.length ? 4 : 0) + (l.bar ? 6 : 0) + (focus ? 1000 : 0);
    const n = l.icons.length;
    const row = n > 0 ? (n - 1) * ICON_STEP + ICON : 0;
    const stars = l.stars ? l.stars * 8 + 4 : 0;
    if (l.bar) {
      const tail = n > 0 ? row - TUCK : 0;
      l.w = (Math.max(barWidth(a), stars) + tail) * k;
      l.h = (11.5 + (stars ? 6 : 0)) * k;
      l.shift = (tail / 2) * k;
    } else {
      l.w = Math.max(stars, row) * k;
      l.h = ((n > 0 ? ICON - 2 : 0) + (stars ? STAR : 0)) * k;
      l.shift = 0;
    }
  }

  private draw(a: Actor, k: number): void {
    const { atlas, batch: b } = this;
    const l = a.label;
    const u = a.unit;
    const { alpha } = l;
    // La barre est accrochée à la marionnette : un coup la fait pencher. À la mort, elle tombe.
    const drop = a.dying ? (a.fell / FAREWELL) ** 2 * 16 * k : 0;
    const angle = Math.max(-0.16, Math.min(0.16, a.push * 0.012)) + (a.dying ? a.fell * 0.5 * a.unit.face : 0);
    // Une équipe penche ses barres vers la droite, l'autre vers la gauche : la couleur n'est pas le seul repère.
    b.frame(l.x - l.shift, l.y - l.rise + drop, angle, k, a.team === 0 ? -0.22 : 0.22);
    let top = 0;
    if (l.bar) {
      const w = barWidth(a);
      const x0 = -w / 2;
      const { cap, height, slotTop, slotBottom, inset } = STRIP;
      top = -11.5;
      const edge = tint(a.team === this.side ? 0xffffff : FOE_EDGE, alpha);
      b.quad(x0, top, x0 + cap, top + height, atlas.left, edge);
      b.quad(x0 + cap, top, x0 + w - cap, top + height, atlas.middle, edge);
      b.quad(x0 + w - cap, top, x0 + w, top + height, atlas.right, edge);
      const s0 = x0 + inset + 0.8;
      const span = w - 2 * (inset + 0.8);
      const y0 = top + slotTop + 0.8;
      const y1 = top + slotBottom - 0.8;
      const full = Math.max(1, u.maxHp, u.hp + u.shield);
      const hp = Math.max(0, u.hp) / full;
      const trail = Math.min(1, a.trail / full);
      if (trail > hp + 0.004) b.quad(s0 + span * hp, y0, s0 + span * trail, y1, atlas.fill, tint(WHITE, alpha));
      if (hp > 0) b.quad(s0, y0, s0 + span * Math.max(hp, 0.03), y1, atlas.fill, tint(a.color, alpha));
      if (u.shield > 0) b.quad(s0 + span * hp, y0, s0 + span * Math.min(1, hp + u.shield / full), y1, atlas.shield, tint(0xffffff, alpha));
      // Repères de quart pour les costauds : on lit mieux ce qu'il leur reste.
      if (w > 80) for (let q = 1; q < 4; q++) b.quad(s0 + (span * q) / 4 - 0.5, y0, s0 + (span * q) / 4 + 0.5, y1, atlas.dot, tint(0x1a1126, alpha * 0.75));
      if (a.def.role === 'champion' || u.boss) b.quad(x0 - 13, top - 4.5, x0 + 5, top + 13.5, atlas.crown, tint(0xffffff, alpha));
    }
    const n = l.icons.length;
    const white = tint(0xffffff, alpha);
    for (let i = 0; i < n; i++) {
      const x = l.bar ? barWidth(a) / 2 - TUCK + i * ICON_STEP : i * ICON_STEP - ((n - 1) * ICON_STEP + ICON) / 2;
      const y = l.bar ? top - 4 : -ICON;
      b.quad(x, y, x + ICON, y + ICON, atlas.effects[l.icons[i]!]!, white);
    }
    if (l.stars) {
      const y = l.bar ? top - 5.5 : (n > 0 ? 2 - ICON : 0) - STAR;
      const x = -(l.stars * 8 + 3) / 2;
      for (let i = 0; i < l.stars; i++) b.quad(x + i * 8, y, x + i * 8 + STAR, y + STAR, atlas.star, white);
    }
  }

  destroy(): void {
    this.batch.destroy();
  }
}
