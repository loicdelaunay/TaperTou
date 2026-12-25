import { Container } from 'pixi.js';
import { getUnit } from '../../sim/index';
import type { SimEvent, SimState, Team, Unit, UnitDef, WeaponFx } from '../../sim/types';
import { groundY, type UnitView, type UnitViewFactory } from '../contracts';
import { ofWave, waveAt } from '../rally';
import type { Camera } from './camera';
import { type Label, newLabel } from './overhead';
import { rgb } from './quads';

/** Une troupe à l'écran : sa vue, et sa position lissée entre deux ticks. */
export interface Actor {
  readonly id: number;
  readonly def: UnitDef;
  readonly view: UnitView;
  readonly owner: number;
  readonly team: Team;
  /** Couleur du joueur, 0xRRGGBB. */
  readonly color: number;
  /** Dernier état connu ; reste celui de la mort une fois l'unité tombée. */
  unit: Unit;
  size: number;
  /** Position au tick précédent, puis au tick courant. */
  px: number; py: number; pz: number;
  x: number; y: number; z: number;
  /** Position affichée. */
  sx: number; sy: number; sz: number;
  /** Position visée à l'image précédente, et retard pris pendant un arrêt sur impact ou un ralenti. */
  gx: number; gy: number;
  lagX: number; lagY: number;
  /** Arrêt sur impact restant, et temps passé depuis le dernier, en secondes. */
  hold: number;
  loose: number;
  /** Poussée visuelle d'un coup, en plus du recul de la simulation. */
  push: number; pushV: number;
  speed: number;
  /** Profondeur utilisée pour l'ordre d'affichage : ne change que si l'écart se voit. */
  depth: number;
  /** Temps d'animation dû à une troupe hors champ. */
  owed: number;
  onScreen: boolean;
  dying: boolean;
  gone: boolean;
  /** Secondes depuis le dernier coup reçu, PV affichés en traînée, secondes depuis la mort. */
  hurt: number;
  trail: number;
  fell: number;
  readonly label: Label;
}

const MELEE: ReadonlySet<WeaponFx> = new Set(['fist', 'claw', 'bite', 'club', 'spear', 'sword', 'axe', 'hammer', 'whip', 'saw', 'drill', 'stomp']);
/** Au-delà, ce n'est plus une marche ni un bond : téléportation, on n'interpole pas. */
const JUMP = 150;
/** Marge autour de l'image : la moitié du plus gros géant, ombre comprise. */
const MARGIN = 420;
const OFFSCREEN_STEP = 0.15;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Violence visible d'un coup, 0..1 : ce qu'il enlève à la victime, plus un bonus pour un critique. */
export function hitForce(dmg: number, maxHp: number, crit: boolean, lethal: boolean): number {
  const share = maxHp > 0 ? dmg / maxHp : 0;
  return clamp01(0.12 + 1.5 * share + (crit ? 0.28 : 0) + (lethal ? 0.2 : 0));
}

export class Actors {
  /** Toutes les troupes, triées par profondeur. Les pans de mur s'y glissent aussi. */
  readonly layer = new Container({ label: 'troupes', isRenderGroup: true, sortableChildren: true });
  /** Ombres, sous toutes les troupes. */
  readonly shadows = new Container({ label: 'ombres' });
  readonly byId = new Map<number, Actor>();
  readonly list: Actor[] = [];

  constructor(private readonly factory: UnitViewFactory, private readonly colorOf: (player: number) => string, private readonly camera: Camera) {}

  /** Aligne les vues sur l'état après un tick. */
  sync(s: SimState): void {
    for (const u of s.units) {
      let a = this.byId.get(u.id);
      // Le défi « Taille XXL » promet des troupes énormes.
      if (!a || a.dying) a = this.add(u, s.config.mutators.includes('giants') ? 1.35 : 1);
      else {
        a.px = a.x;
        a.py = a.y;
        a.pz = a.z;
        a.x = u.x;
        a.y = u.y;
        a.z = u.z;
        if (Math.abs(a.x - a.px) > JUMP) this.settle(a);
      }
      a.unit = u;
      a.gone = false;
      if (Math.abs(u.y - a.depth) > 2.5) {
        a.depth = u.y;
        a.view.root.zIndex = u.y;
      }
      a.view.sync(u);
    }
  }

  /**
   * Après les événements : une unité absente de l'état et sans mort annoncée (resynchronisation) disparaît.
   * `sweep` : personne ne regarde ; les morts disparaissent aussi, et tout est rangé sans attendre l'image suivante.
   */
  prune(s: SimState, sweep = false): void {
    const alive = new Set<number>();
    for (const u of s.units) alive.add(u.id);
    let kept = 0;
    for (const a of this.list) {
      if (!alive.has(a.id) && (sweep || !a.dying)) a.gone = true;
      if (sweep && a.gone) this.remove(a);
      else this.list[kept++] = a;
    }
    this.list.length = kept;
  }

  private add(u: Unit, scale: number): Actor {
    const old = this.byId.get(u.id);
    if (old) old.gone = true;
    const def = getUnit(u.def);
    const color = this.colorOf(u.owner);
    const view = this.factory.create(def, color, u.team);
    const size = (u.boss?.size ?? 1) * scale;
    const a: Actor = {
      id: u.id, def, view, owner: u.owner, team: u.team, color: rgb(color), unit: u, size,
      px: u.x, py: u.y, pz: u.z, x: u.x, y: u.y, z: u.z, sx: u.x, sy: u.y, sz: u.z, gx: u.x, gy: u.y, lagX: 0, lagY: 0,
      hold: 0, loose: 9, push: 0, pushV: 0, speed: 0, depth: u.y, owed: 0, onScreen: true, dying: false, gone: false, hurt: 99, trail: u.hp, fell: 0, label: newLabel(),
    };
    view.root.zIndex = u.y;
    if (size !== 1) view.root.scale.set(size);
    if (view.shadow) {
      if (size !== 1) view.shadow.scale.set(size);
      this.shadows.addChild(view.shadow);
    }
    this.layer.addChild(view.root);
    this.byId.set(u.id, a);
    this.list.push(a);
    return a;
  }

  private settle(a: Actor): void {
    a.px = a.gx = a.sx = a.x;
    a.py = a.gy = a.sy = a.y;
    a.pz = a.sz = a.z;
    a.lagX = a.lagY = 0;
  }

  /**
   * Réactions des marionnettes : le coup arrête, plie et pousse. Renvoie ce que la caméra doit en sentir, 0..1.
   * wave : sursaut d'une base survenu au même tick.
   */
  hit(e: Extract<SimEvent, { k: 'hit' }>, wave: Extract<SimEvent, { k: 'rally' }> | null = null): number {
    const a = e.dstKind === 1 ? this.byId.get(e.dst) : undefined;
    if (a && wave && ofWave(e, wave)) {
      // L'onde les cueille l'un après l'autre : chacun reste cloué sur place jusqu'à son passage, puis s'envole.
      a.hurt = 0;
      a.view.flinch(e.dir, 1, e.type);
      this.stop(a, Math.max(40, 1000 * waveAt(Math.abs(e.x - wave.x) / wave.r)), 1);
      return 0;
    }
    const src = e.src >= 0 ? this.byId.get(e.src) : undefined;
    const by = MELEE.has(e.fx) ? src : undefined;
    // Un géant qui frappe se sent dans toute la salle, un fantassin à peine.
    const heft = src ? Math.min(1.5, 0.45 + src.def.radius / 60) : 0.7;
    if (!a) {
      // Sur une structure, c'est l'arme qui s'arrête.
      if (by && e.dstKind !== 1) this.stop(by, 40, 0.3);
      return e.dstKind === 1 ? 0 : Math.max(0, heft - 0.9);
    }
    // Poison, feu, épines : ça pique, ça n'arrête personne.
    const chip = e.src < 0 && e.dmg < a.unit.maxHp * 0.06;
    const force = chip ? 0.08 : hitForce(e.dmg, a.unit.maxHp, e.crit, e.lethal);
    a.hurt = 0;
    a.view.flinch(e.dir, force, e.type);
    if (chip) return 0;
    // Un petit prend toute la poussée, un géant la sent à peine.
    const weight = Math.min(1.3, 22 / Math.max(14, a.def.radius));
    const ms = (24 + 100 * force) * (0.55 + 0.45 * weight);
    this.stop(a, ms, force);
    if (by) this.stop(by, ms * 0.85, force);
    a.pushV = Math.max(-340, Math.min(340, a.pushV + e.dir * (70 + 260 * force) * weight));
    return Math.max(0, force - 0.45) * heft;
  }

  /** Une troupe assaillie de tous côtés ne reste pas figée : après un arrêt, seul un gros coup l'arrête à nouveau. */
  private stop(a: Actor, ms: number, force: number): void {
    if (a.hold <= 0 && a.loose < 0.24 && force < 0.7) return;
    a.hold = Math.max(a.hold, Math.min(0.15, ms / 1000));
    a.view.hitstop(Math.min(150, ms));
  }

  death(e: Extract<SimEvent, { k: 'death' }>): void {
    const a = this.byId.get(e.unit);
    if (!a || a.dying) return;
    a.dying = true;
    a.unit = { ...a.unit, hp: 0 };
    a.px = a.x;
    a.py = a.y;
    a.view.die({ dir: e.dir, power: e.power, type: e.type, fx: e.fx }, () => {
      a.gone = true;
    });
  }

  /** dt : temps de l'image ; slow : ralenti général, 0..1. */
  frame(dt: number, slow: number, alpha: number): void {
    const cam = this.camera;
    const half = cam.span / 2 + MARGIN;
    const vdt = dt * slow;
    let kept = 0;
    for (const a of this.list) {
      if (a.gone) {
        this.remove(a);
        continue;
      }
      this.list[kept++] = a;
      this.move(a, dt, slow, alpha);
      const seen = Math.abs(a.sx - cam.x) < half;
      if (seen !== a.onScreen) {
        a.onScreen = seen;
        a.view.root.visible = seen;
        if (a.view.shadow) a.view.shadow.visible = seen;
      }
      a.hurt += dt;
      a.owed += vdt;
      if (seen || a.owed > OFFSCREEN_STEP) {
        a.view.animate(a.owed, a.speed);
        a.owed = 0;
      }
      const gy = groundY(a.sy);
      const x = a.sx + a.push;
      a.view.root.position.set(x, gy);
      a.view.shadow?.position.set(x, gy);
    }
    this.list.length = kept;
  }

  private move(a: Actor, dt: number, slow: number, alpha: number): void {
    const gx = a.px + (a.x - a.px) * alpha;
    const gy = a.py + (a.y - a.py) * alpha;
    const held = a.hold > 0;
    a.hold = Math.max(0, a.hold - dt);
    a.loose = held ? 0 : a.loose + dt;
    const pace = held ? 0 : slow;
    if (pace < 1) {
      a.lagX += (gx - a.gx) * (1 - pace);
      a.lagY += (gy - a.gy) * (1 - pace);
    } else if (a.lagX !== 0 || a.lagY !== 0) {
      // Un petit retard se rattrape d'un coup sec, un grand en douceur.
      const k = Math.exp(-Math.max(7, 15 - 0.25 * Math.abs(a.lagX)) * dt);
      a.lagX = Math.abs(a.lagX) < 0.05 ? 0 : a.lagX * k;
      a.lagY = Math.abs(a.lagY) < 0.05 ? 0 : a.lagY * k;
    }
    a.gx = gx;
    a.gy = gy;
    const x = gx - a.lagX;
    const y = gy - a.lagY;
    if (dt > 0) {
      // Vitesse vers l'avant : poussée en arrière, la marionnette ne fait pas semblant de marcher.
      const forward = ((x - a.sx) * a.unit.face) / dt;
      const side = Math.abs(y - a.sy) / dt;
      const v = Math.max(0, forward) + side * 0.6;
      a.speed += (v - a.speed) * Math.min(1, dt * 18);
    }
    a.sx = x;
    a.sy = y;
    a.sz = a.pz + (a.z - a.pz) * alpha;
    if (!held && (a.push !== 0 || a.pushV !== 0)) {
      const h = Math.min(dt, 0.05) * Math.max(0.15, slow);
      a.pushV += (-260 * a.push - 24 * a.pushV) * h;
      a.push += a.pushV * h;
      if (Math.abs(a.push) < 0.05 && Math.abs(a.pushV) < 2) a.push = a.pushV = 0;
    }
  }

  /** Troupe la plus en avant sous un point, donné en px-monde affichés (y vers le bas). `slack` = tolérance. */
  at(x: number, y: number, slack: number): Actor | null {
    let best: Actor | null = null;
    for (const a of this.list) {
      if (!a.onScreen || a.dying) continue;
      const feet = groundY(a.sy) - a.sz;
      const half = Math.max(a.def.radius * a.size * 1.15, slack);
      if (Math.abs(x - a.sx - a.push) > half || y > feet + slack * 0.5 || y < feet - a.view.height * a.size * 1.04) continue;
      if (!best || a.sy > best.sy) best = a;
    }
    return best;
  }

  private remove(a: Actor): void {
    if (this.byId.get(a.id) === a) this.byId.delete(a.id);
    a.view.root.removeFromParent();
    a.view.shadow?.removeFromParent();
    a.view.destroy();
  }

  clear(): void {
    for (const a of this.list) this.remove(a);
    this.list.length = 0;
    this.byId.clear();
  }
}
