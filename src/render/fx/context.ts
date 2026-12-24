import type { Renderer } from 'pixi.js';
import type { Settings } from '../../app/contracts';
import { getUnit, type SimState, type Team, type Unit, type UnitDef } from '../../sim/index';
import { groundY, type FxHost } from '../contracts';
import { Bits, type Bit } from './bits';
import { Numbers } from './numbers';
import { clamp } from './random';
import { Sheets } from './sheets';
import { Words } from './words';

/** Ce qu'on affiche au plus selon la qualité. density : part des morceaux secondaires (chutes, poussière, fumée). */
const TIERS = {
  low: { bits: 240, litter: 24, numbers: 14, words: 3, density: 0.4, decals: 7, status: 14, stay: 0.4 },
  medium: { bits: 460, litter: 80, numbers: 24, words: 4, density: 0.7, decals: 15, status: 30, stay: 0.7 },
  high: { bits: 800, litter: 170, numbers: 36, words: 6, density: 1, decals: 26, status: 56, stay: 1 },
} as const;
export type Tier = (typeof TIERS)[keyof typeof TIERS];

/** Ce que les effets savent d'une troupe. Gardé jusqu'à la fin du tick de sa mort : l'état, lui, ne la contient déjà plus. */
export interface Track {
  readonly id: number;
  readonly def: UnitDef;
  readonly owner: number;
  readonly team: Team;
  unit: Unit;
  /** Hauteur affichée. */
  height: number;
  /** Bouclier au tick précédent, pour le voir se briser. */
  shield: number;
  tick: number;
}

export interface Point {
  x: number;
  y: number;
}

const HUMAN = 120;

/** Le plateau : tout ce que les effets partagent. */
export class Fx {
  sheets = new Sheets();
  readonly bits = new Bits();
  readonly words: Words;
  readonly numbers: Numbers;
  readonly tracks = new Map<number, Track>();
  host!: FxHost;
  state!: SimState;
  tier: Tier = TIERS.high;
  /** Mouvements réduits : ni secousse, ni ralenti, ni éclair, ni rebond. */
  calm = false;
  /** Horloge de la simulation, en ticks, avec la fraction en cours. */
  now = 0;
  /** Partie visible du monde, en px-monde affichés. */
  left = -Infinity;
  right = Infinity;
  top = -700;
  legible = 1;
  /**
   * Agitation, 0 = duel, 1 = mêlée générale. Plus ça chauffe, plus les coups ordinaires se font petits et les chiffres
   * rares : dans la cohue, seuls les grands moments gardent toute leur taille.
   */
  busy = 0;

  private heat = 0;
  private decals: { b: Bit; serial: number }[] = [];
  private shaken = 0;
  private slowAt = 0;
  private flashAt = 0;
  private clock = 0;
  private readonly motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;

  constructor(private readonly renderer: Renderer, public settings: Settings) {
    // Les chiffres passent devant les mots, et les mots s'écartent d'eux : un bruit peut cacher un décor, jamais une information.
    this.numbers = new Numbers(this.bits.signs, () => this.sheets);
    this.words = new Words(this.bits, () => this.sheets, () => this.settings, (x, y, half, tall) => this.numbers.clearance(x, y, half, tall));
    this.configure(settings);
  }

  configure(s: Settings): void {
    this.settings = s;
    this.tier = TIERS[s.quality];
    this.bits.cap = this.tier.bits;
    this.bits.litterCap = this.tier.litter;
    this.numbers.max = this.tier.numbers;
    this.words.gate.max = this.tier.words;
  }

  /* ───────── Suivi des troupes ───────── */

  sync(state: SimState, host: FxHost): void {
    this.state = state;
    this.host = host;
    // Personne ne s'est occupé des signes : ils passent au moins devant le reste.
    if (!this.bits.signs.parent) this.bits.front.addChild(this.bits.signs);
    // Lu ici et non à l'image : le tout premier choc d'une partie doit déjà respecter le réglage du système.
    this.calm = this.bits.calm = this.motion?.matches ?? false;
    for (const u of state.units) {
      let t = this.tracks.get(u.id);
      if (!t) {
        const def = getUnit(u.def);
        t = { id: u.id, def, owner: u.owner, team: u.team, unit: u, height: HUMAN * def.look.scale * (u.boss?.size ?? 1), shield: u.shield, tick: 0 };
        const view = host.unitView(u.id);
        if (view) t.height = view.height * Math.abs(view.root.scale.y);
        this.tracks.set(u.id, t);
      }
      t.unit = u;
      t.tick = state.tick;
    }
  }

  /** Après les événements du tick : on oublie les troupes disparues. */
  prune(): void {
    for (const [id, t] of this.tracks) if (t.tick !== this.state.tick) this.tracks.delete(id);
  }

  /** Point affiché sur une troupe, à la fraction `up` de sa hauteur. Renvoie false si on ne sait plus où elle est. */
  spot(id: number, up: number, out: Point): boolean {
    const t = this.tracks.get(id);
    const p = this.host.unitPos(id) ?? t?.unit;
    if (!p) return false;
    out.x = p.x;
    out.y = groundY(p.y) - p.z - (t?.height ?? HUMAN) * up;
    return true;
  }

  /** Le même point, pour les morceaux qui suivent une troupe : au sol, hauteur du bond comprise. */
  readonly locate = (id: number): Point | null => {
    const p = this.host.unitPos(id);
    return p ? { x: p.x, y: groundY(p.y) - p.z } : null;
  };

  color(player: number): number {
    return player >= 0 ? parseInt(this.host.playerColor(player).slice(1), 16) : 0xf3f1eb;
  }

  /* ───────── Cadre ───────── */

  update(dt: number): void {
    this.clock += dt;
    this.shaken = Math.max(0, this.shaken - dt * 1.3);
    const m = this.bits.front.worldTransform;
    if (m.a > 0 && this.bits.front.parent) {
      this.left = -m.tx / m.a;
      this.right = (this.renderer.screen.width - m.tx) / m.a;
      this.top = -m.ty / m.d;
      this.legible = this.words.legible = this.numbers.legible = clamp(1 / Math.sqrt(m.a), 0.85, 1.55);
    }
    this.heat *= Math.exp(-dt * 2);
    this.busy = this.numbers.busy = clamp((this.heat - 5) / 26, 0, 1);
    this.words.update(dt);
    this.numbers.update(dt, this.calm);
  }

  seen(x: number, margin = 240): boolean {
    return x > this.left - margin && x < this.right + margin;
  }

  /** Un coup de plus dans l'image. */
  stir(): void {
    this.heat += 1;
  }

  /** Nombre de morceaux secondaires à lancer : moins en qualité basse, dans la cohue, et quand la scène est déjà pleine. */
  few(n: number): number {
    return Math.round(n * this.tier.density * (this.calm ? 0.5 : 1) * (1 - 0.75 * this.bits.load) * (1 - 0.65 * this.busy));
  }

  /** Traces au sol : la plus ancienne s'efface quand il y en a trop. */
  keepDecal(b: Bit): void {
    this.decals = this.decals.filter((o) => o.b.serial === o.serial && o.b.age < o.b.life);
    this.decals.push({ b, serial: b.serial });
    if (this.decals.length > this.tier.decals) this.decals.shift()!.b.end(0.4);
  }

  /* ───────── Demandes au moteur ───────── */

  /** Secousse : chaque choc entame la réserve, pour qu'une salve ne fasse pas trembler l'image sans arrêt. */
  shake(power: number, x: number): void {
    const p = power * (1 - this.shaken);
    if (this.calm || this.settings.shake <= 0 || p < 0.04) return;
    this.shaken = Math.min(0.85, this.shaken + p * 0.7);
    this.host.shake(p, x);
  }

  /** Ralenti, réservé aux grands moments : jamais deux de suite. */
  slowmo(factor: number, ms: number, x: number, rest = 7): void {
    if (this.calm || this.clock < this.slowAt || !this.seen(x, 0)) return;
    this.slowAt = this.clock + rest;
    this.host.slowmo(factor, ms);
  }

  flash(color: string, alpha: number, ms: number, x: number): void {
    if (this.calm || this.clock < this.flashAt || !this.seen(x, 0)) return;
    this.flashAt = this.clock + 0.7;
    this.host.flash(color, Math.min(0.4, alpha), ms);
  }

  clear(): void {
    this.bits.clear();
    this.words.clear();
    this.numbers.clear();
    this.tracks.clear();
    this.decals = [];
    this.shaken = this.slowAt = this.flashAt = this.clock = this.now = this.heat = this.busy = 0;
  }
}
