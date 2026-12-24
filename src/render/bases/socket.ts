import { Container, Sprite } from 'pixi.js';
import type { AgeId, TurretState, TurretType } from '../../sim/types';
import { barrelOf, isMeasured, type Barrel } from './data';
import { clamp, clamp01, phase, pop, smooth, Spring, toward } from './motion';
import { acquireTurret, releasePrints, turretName, type Print } from './prints';
import { Puppet, type Bent } from './puppet';
import type { Stock } from './stock';

/** Taille des tourelles à l'écran : un peu moins qu'une troupe, pour ne pas cacher la façade. */
const SIZE = 0.92;
const LOB: ReadonlySet<TurretType> = new Set(['mortar', 'control']);

/** Une tourelle montée : le socle ne bouge pas, l'arme pivote autour de son axe et recule quand elle tire. */
class Gun {
  readonly puppet: Puppet;
  private readonly barrel: Barrel;
  private angle = 0;
  private time = Math.random() * 9;
  private readonly recoil = new Spring(520, 17, 26);
  private readonly tip: Bent = { x: 0, z: 0 };
  private still = false;

  constructor(readonly type: TurretType, readonly age: AgeId, print: Print, color: number) {
    // Sans relevé : la bouche est au bord droit, aux deux tiers de la hauteur.
    this.barrel = isMeasured(type, age, print.pixels) ? barrelOf(type, age) : [print.w * 0.44, print.w * 0.42, print.h * 0.45, print.w * 0.96, print.h * 0.66];
    this.puppet = new Puppet(print, color, this.barrel[0], 5, 8, { x: 5, y: 6, alpha: 0.26 });
  }

  fire(): void {
    this.recoil.kick(this.type === 'gunner' ? 190 : 420);
  }

  update(dt: number, t: TurretState | null): void {
    this.time += dt;
    const armed = t !== null && t.tid >= 0;
    const slope = Math.atan(t?.aim ?? 0);
    // Un mortier vise le ciel ; un canon, les pieds de sa cible.
    const goal = armed ? (LOB.has(this.type) ? -0.17 + slope * 0.16 : clamp(slope * 0.62, -0.1, 0.34)) : Math.sin(this.time * 0.6) * 0.035;
    this.angle = toward(this.angle, goal, dt * (0.5 + Math.abs(goal - this.angle) * 7));
    this.recoil.step(dt);
    // Au repos complet, rien n'est recalculé.
    const still = !armed && this.recoil.still && Math.abs(goal - this.angle) < 0.002;
    if (still && this.still && Math.floor(this.time * 12) === Math.floor((this.time - dt) * 12)) return;
    this.still = still;
    this.puppet.bend(this.pose);
  }

  private readonly pose = (x: number, z: number, out: Bent): void => {
    const [foot, ax, az] = this.barrel;
    const px = ax - foot;
    const f = smooth(clamp01((z - az + 20) / 24));
    const a = (this.angle - this.recoil.x * 0.011) * f;
    const dx = x - px;
    const dz = z - az;
    const c = Math.cos(a);
    const s = Math.sin(a);
    out.x = px + dx * c + dz * s - this.recoil.x * f;
    out.z = (az - dx * s + dz * c) * (1 - Math.abs(this.recoil.x) * 0.0016);
  };

  /** Bouche, depuis le pied de la tourelle. */
  muzzle(): Bent {
    this.pose(this.barrel[3] - this.barrel[0], this.barrel[4], this.tip);
    return this.tip;
  }
}

/** Un socle de la base : sa console, puis une souche en attente ou une tourelle. */
export class SocketView {
  /** Placé sur le bâtiment ; origine au-dessus de la planche. */
  readonly node = new Container();
  private readonly stand = new Container();
  private readonly mount = new Container();
  private readonly stump: Sprite;
  private readonly tag: Sprite;
  private readonly bracket: Sprite;
  private readonly stilt: Sprite;
  private gun: Gun | null = null;
  /** Tourelle demandée ; la planche peut arriver un peu plus tard. */
  private wanted = '';
  private clock = 9;
  private act: 'none' | 'build' | 'swap' | 'sell' = 'none';
  private next: Gun | null = null;
  private time = Math.random() * 5;
  private dead = false;
  /** 0 : replié contre le bâtiment ; 1 : sorti. */
  out = 1;
  onPop: (what: 'build' | 'swap' | 'sell') => void = () => {};

  constructor(stock: Stock, private readonly color: number, private readonly own: boolean) {
    this.bracket = new Sprite(stock.prop('bracket'));
    this.stilt = new Sprite(stock.prop('stilt'));
    this.stump = new Sprite(stock.prop('stump'));
    this.tag = new Sprite(stock.prop('tag'));
    this.tag.y = -44;
    this.stand.addChild(this.stilt, this.bracket);
    this.mount.addChild(this.stump, this.tag);
    this.node.addChild(this.stand, this.mount);
    this.node.visible = false;
  }

  /** drop : vide sous la planche, en px-monde ; 0 = clouée à la façade. */
  setSupport(drop: number): void {
    this.bracket.visible = drop <= 0;
    this.stilt.visible = drop > 0;
    if (drop <= 0) return;
    this.stilt.y = drop;
    this.stilt.scale.set(Math.min(1, 0.7 + drop / 330), drop / 100);
  }

  /** État du socle. instant : reprise de partie, sans animation. */
  set(t: TurretState | null, instant: boolean): void {
    this.node.visible = true;
    const key = t ? turretName(t.type, t.age) : '';
    if (key === this.wanted) return;
    const had = this.wanted;
    this.wanted = key;
    if (!t) {
      this.begin('sell', instant);
      return;
    }
    void acquireTurret(t.type, t.age).then((print) => {
      if (this.dead || this.wanted !== key) return releasePrints(key);
      const gun = new Gun(t.type, t.age, print, this.color);
      if (had && this.gun) {
        this.dropNext();
        this.next = gun;
        this.begin('swap', instant);
      } else {
        this.mountGun(gun);
        this.begin('build', instant);
      }
    });
  }

  private begin(act: 'build' | 'swap' | 'sell', instant: boolean): void {
    this.act = act;
    this.clock = instant ? 9 : 0;
    if (!instant) this.onPop(act);
  }

  private mountGun(gun: Gun | null): void {
    if (this.gun) {
      this.gun.puppet.destroy();
      releasePrints(turretName(this.gun.type, this.gun.age));
    }
    this.gun = gun;
    if (gun) this.mount.addChild(gun.puppet.node);
  }

  fire(): void {
    this.gun?.fire();
  }

  update(dt: number, t: TurretState | null): void {
    this.time += dt;
    this.clock += dt;
    let sx = 1;
    let sy = 1;
    if (this.act === 'build') {
      const p = pop(phase(this.clock, 0.04, 0.42), 2.4);
      sx = 0.4 + 0.6 * p;
      sy = p;
    } else if (this.act === 'swap') {
      // Elle pivote comme une feuille : l'ancienne d'un côté, la nouvelle de l'autre.
      const a = phase(this.clock, 0, 0.16);
      if (a >= 1 && this.next) {
        this.mountGun(this.next);
        this.next = null;
      }
      sx = this.next ? 1 - a : pop(phase(this.clock, 0.16, 0.4), 2.2);
      sy = 1 + 0.12 * Math.sin(Math.PI * phase(this.clock, 0, 0.5));
    } else if (this.act === 'sell') {
      const a = phase(this.clock, 0, 0.2);
      if (a >= 1 && this.gun) this.mountGun(null);
      sx = 1 + 0.25 * a;
      sy = 1 - a;
    }
    if (this.act !== 'none' && this.clock > 0.7) this.act = 'none';
    const { gun } = this;
    const empty = !gun;
    this.stump.visible = empty;
    this.tag.visible = empty && this.own;
    if (empty) {
      const p = this.act === 'sell' ? pop(phase(this.clock, 0.2, 0.3)) : 1;
      this.stump.scale.set(p);
      this.tag.scale.set(p);
      this.tag.y = -46 + Math.sin(this.time * 2.4) * 3;
      this.tag.rotation = Math.sin(this.time * 1.7) * 0.07;
    } else {
      gun.puppet.node.scale.set(sx * SIZE, sy * SIZE);
      gun.update(dt, t);
    }
    const o = clamp01(this.out);
    this.mount.scale.set(0.5 + 0.5 * this.out, this.out);
    this.mount.visible = o > 0.02;
    this.stand.scale.set(1, o);
    this.stand.visible = o > 0.02;
  }

  /** Bouche depuis l'origine du socle, z vers le haut. Sans tourelle, le dessus de la souche. */
  muzzle(): Bent {
    if (!this.gun) return { x: 0, z: 20 };
    const m = this.gun.muzzle();
    return { x: m.x * SIZE, z: m.z * SIZE };
  }

  get armed(): boolean {
    return this.gun !== null;
  }

  private dropNext(): void {
    if (!this.next) return;
    this.next.puppet.destroy();
    releasePrints(turretName(this.next.type, this.next.age));
    this.next = null;
  }

  destroy(): void {
    this.dead = true;
    this.mountGun(null);
    this.dropNext();
    this.node.destroy({ children: true });
  }
}
