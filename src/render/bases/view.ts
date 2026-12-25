import { Container, Sprite, type Renderer } from 'pixi.js';
import { PATIENT } from '../../app/assets';
import { session, settings } from '../../app/store';
import { foeName } from '../../i18n/hud';
import {
  baseCenter, dirOf, gateOf, PLAYER_COLORS, SOCKET_OFFSETS, TURRET_TYPES, type AgeId, type MatchConfig, type PlayerState, type SimEvent, type SimState,
} from '../../sim/index';
import type { BaseView } from '../contracts';
import { TOUCHDOWN } from '../rally';
import { Bits, oneOf, rand } from './bits';
import { Dome, domeLevel, HALF as DOME_REACH } from './dome';
import { Hearth } from './hearth';
import { toScreen } from './frame';
import { House, type Placed } from './house';
import { Mine } from './mine';
import { clamp, clamp01, easeOut, foldAway, phase, pop, ring, smooth, springUp, toward } from './motion';
import { mixHex } from './paper';
import { acquirePlate, rgbOf, type Plate } from './plate';
import { Portal } from './portal';
import { acquireTraps, acquireTurret, acquireWall, releasePrints, turretName, wallName, type Print } from './prints';
import { FALL_END, Rubble } from './rubble';
import { Scaffold } from './scaffold';
import { Sign } from './sign';
import { SocketView } from './socket';
import { acquireStock, releaseStock, type Stock } from './stock';
import { Trap } from './trap';
import { Wall } from './wall';

/** Le pied du bâtiment est un peu derrière le fond du couloir : les troupes marchent toujours devant. */
const BASE_Y = -4;
/** Durée du pliage, puis instant où le nouveau bâtiment jaillit. */
const FOLD = 0.4;
const RISE = 0.46;
/** Les ruines se déplient sous la poussière quand presque tout est tombé. */
const RUIN_AT = 1.95;
/** Sursaut : hauteur du bond, en px-monde, et durée de toute la scène. */
const LEAP = 58;
const ROAR = 1.3;
/** Mort subite : part des PV perdue en une seconde à partir de laquelle le bâtiment part vraiment en morceaux. */
const WRECKING = 0.007;
/** Cartes sombres : les fenêtres restent allumées. */
const NIGHT: ReadonlySet<string> = new Set(['necropolis', 'tundra', 'scrapyard']);
/** Emplacement des socles, avancé pour le quatrième, qui se tient sur pilotis à côté de la porte. */
const PERCHES = SOCKET_OFFSETS.map(([x, z], i): readonly [number, number] => (i === 3 ? [x + 18, z - 8] : [x, z]));

interface Perch {
  view: SocketView;
  x: number;
  z: number;
  /** Chute quand la base s'effondre. */
  vx: number;
  vz: number;
  spin: number;
  fallAt: number;
}

type Act =
  | { k: 'stand' }
  /** Le vieux se plie, le nouveau se déplie. */
  | { k: 'evolve'; t: number; plate: Plate | null | undefined; rose: number }
  /** old : la texture du bâtiment tombé, gardée tant que ses morceaux sont là. */
  | { k: 'fall'; t: number; rubble: Rubble; ruin: Plate | null | undefined; old: Plate | null; dust: number }
  | { k: 'ruin' };

/** Accessoires d'une base en jeu, créés quand les images sont prêtes. */
interface Kit {
  stock: Stock;
  bits: Bits;
  haze: Bits;
  scaffold: Scaffold;
  sign: Sign;
  mine: Mine;
  dome: Dome;
  trap: Trap;
  shadow: Sprite;
  rays: Sprite;
  sockets: Container;
}

export class Base implements BaseView {
  readonly back = new Container({ label: 'base-fond' });
  readonly front = new Container({ label: 'base-devant' });
  readonly pieces: BaseView['pieces'];
  readonly ready: Promise<void>;
  /** Repère de la base : x vers l'ennemi. Retourné pour le camp droit, drapeaux compris. */
  private readonly stage = new Container();
  private readonly apron = new Container();
  private readonly x: number;
  private readonly dir: 1 | -1;
  private readonly color: string;
  private readonly seed: number;
  private readonly wall: Wall;
  private readonly portal: boolean;
  private kit: Kit | null = null;
  private gate: Portal | null = null;
  private house: House | null = null;
  private hearth: Hearth | null = null;
  private plate: Plate | null = null;
  private perches: Perch[] = [];
  private act: Act = { k: 'stand' };
  private state: PlayerState | null = null;
  private age: AgeId;
  private stocked: string[] = [];
  /** Bâtiment de l'âge suivant, préparé pendant l'échafaudage : le changement n'attend rien. */
  private early: { age: AgeId; plate: Promise<Plate | null> } | null = null;
  private first = true;
  private dead = false;
  private hp = 1;
  private shield = 0;
  private loss = 0;
  private lights = 0;
  private work = 0;
  private clock: number;
  /** Temps pendant lequel la porte reste ouverte, battement du bâtiment, temps en retard hors champ. */
  private hold = 0;
  private pulse = 0;
  private slack = 0;
  /** Secondes depuis le sursaut, -1 hors sursaut. */
  private roar = -1;
  /** Tremblement de la mort subite, en px-monde : il s'éteint en une demi-seconde. */
  private tremor = 0;
  /** Tas de morceaux qui tient lieu de ruines quand leur image manque. */
  private rubble: Rubble | null = null;
  private readonly calm: boolean;
  private readonly at: Placed = { x: 0, y: 0, turn: 0 };

  constructor(private readonly renderer: Renderer, private readonly config: MatchConfig, private readonly player: number) {
    const setup = config.players[player]!;
    this.x = baseCenter(config, setup);
    this.dir = dirOf(setup.team);
    this.color = PLAYER_COLORS[setup.color] ?? PLAYER_COLORS[0];
    this.seed = config.seed % 997 + player * 31 + 1;
    this.clock = this.seed % 7;
    this.portal = setup.portal === true;
    this.age = setup.age ?? config.startAge;
    this.calm = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    for (const [side, root] of [[this.back, this.stage], [this.front, this.apron]] as const) {
      root.position.x = this.x;
      root.scale.x = this.dir;
      side.addChild(root);
    }
    this.wall = new Wall(rgbOf(this.color), setup.team, gateOf(config, setup), this.seed);
    this.pieces = this.wall.pieces;
    // Si le moteur ne les range pas parmi les troupes : tout derrière, sauf le pan du premier plan.
    this.pieces.forEach((p, i, all) => (i === all.length - 1 ? this.front : this.back).addChild(p.node));
    this.ready = this.load();
  }

  /* ───────────────────────── Chargement ───────────────────────── */

  private async load(): Promise<void> {
    const { name, controller } = this.config.players[this.player]!;
    const [stock, plate, traps] = await Promise.all([
      acquireStock(),
      this.portal ? null : this.fetch(this.age),
      acquireTraps(),
      globalThis.document?.fonts?.load('25px "Protest Strike"').catch(() => {}),
    ]);
    if (this.dead) {
      plate?.release();
      releasePrints('traps');
      releaseStock();
      return;
    }
    const frugal = settings.peek().quality === 'low';
    const bits = new Bits(frugal ? 60 : 190);
    const haze = new Bits(frugal ? 20 : 60);
    this.wall.equip(stock, haze);
    if (this.portal) {
      this.gate = new Portal(stock, bits);
      this.stage.addChild(this.gate.back, bits.node);
      this.apron.addChild(this.gate.front, haze.node);
    }
    this.kit = this.furnish(stock, bits, haze, traps, controller.kind === 'human' ? name : foeName(name, settings.peek().lang));
    if (this.portal) return;
    if (plate) this.settle(plate);
    await this.stockUp();
  }

  private furnish(stock: Stock, bits: Bits, haze: Bits, traps: readonly Print[], name: string): Kit {
    const prop = (n: Parameters<Stock['prop']>[0], x: number, y: number): Sprite => {
      const s = new Sprite(stock.prop(n));
      s.position.set(x, y);
      return s;
    };
    const shadow = prop('shadow', -26, BASE_Y + 2);
    shadow.scale.set(3.3, 1.1);
    shadow.alpha = 0.34;
    const rays = prop('rays', -30, -300);
    rays.visible = false;
    const kit: Kit = {
      stock, bits, haze, shadow, rays, scaffold: new Scaffold(stock, bits, this.seed), sign: new Sign(name, this.color, this.dir, this.seed),
      mine: new Mine(stock, bits, -352, 6), dome: new Dome(stock, bits, parseInt(mixHex(this.color, '#ffffff', 0.45).slice(1), 16)), trap: new Trap(stock, traps, haze),
      sockets: new Container(),
    };
    if (this.portal) {
      this.stage.addChildAt(kit.trap.node, 0);
      return kit;
    }
    kit.scaffold.node.y = BASE_Y;
    kit.dome.node.y = BASE_Y;
    kit.sign.node.position.set(-186, 12);
    this.stage.addChild(kit.trap.node, shadow, rays, kit.sockets, kit.scaffold.node, kit.mine.node, kit.sign.node, kit.dome.node, bits.node);
    this.apron.addChild(haze.node);
    return kit;
  }

  /** Tourelles et murs de l'âge courant sont prêts d'avance : construire ne doit pas attendre une image. */
  private async stockUp(): Promise<void> {
    const { age } = this;
    const old = this.stocked;
    this.stocked = [...TURRET_TYPES.map((t) => turretName(t, age)), wallName(age)];
    const wait = Promise.all([acquireWall(age), ...TURRET_TYPES.map((t) => acquireTurret(t, age))]);
    for (const n of old) releasePrints(n);
    await wait;
  }

  /** Rend l'image d'un bâtiment qu'on a montré : des bouts en volent peut-être encore. */
  private giveBack(plate: Plate | null | undefined): void {
    if (!plate) return;
    if (this.kit) this.kit.bits.swap(plate.chips, oneOf(this.kit.stock.scraps), 0.7);
    plate.release();
  }

  /** Installe un bâtiment, debout. */
  private settle(plate: Plate): House {
    this.house?.destroy();
    this.hearth?.node.destroy({ children: true });
    this.giveBack(this.plate);
    const kit = this.kit!;
    this.plate = plate;
    this.house = new House(plate, this.seed + this.age, this.dir);
    this.house.mesh.y = BASE_Y;
    this.hearth = new Hearth(kit.stock, kit.bits, plate.site, settings.peek().quality === 'low' ? 0.5 : 1);
    this.hearth.node.y = BASE_Y;
    this.stage.addChildAt(this.house.mesh, this.stage.getChildIndex(kit.sockets));
    this.stage.addChildAt(this.hearth.node, this.stage.getChildIndex(kit.sockets));
    this.house.setHealth(this.hp, true);
    if (!plate.ruin) this.support();
    return this.house;
  }

  /** Choisit de quoi tenir chaque socle : une console sur la façade, ou des pilotis s'il n'y a que du vide derrière. */
  private support(): void {
    const { plate } = this;
    this.perches.forEach((p, i) => {
      const [x, z] = PERCHES[i]!;
      p.x = x;
      p.z = z;
      if (i === 3 || !plate) return p.view.setSupport(z);
      const held = [[0, -22], [-26, -16], [26, -16]].filter(([dx, dz]) => plate.solid(x + dx!, z + dz!)).length;
      if (held >= 2) return p.view.setSupport(0);
      let drop = 30;
      while (drop < z && !plate.solid(x, z - drop)) drop += 8;
      p.view.setSupport(Math.min(z, drop + 10));
    });
  }

  /* ───────────────────────── Un tick ───────────────────────── */

  sync(s: SimState, events: readonly SimEvent[]): void {
    const p = s.players[this.player];
    if (!p || !this.kit) return;
    const { kit } = this;
    const { base } = p;
    this.state = p;
    const { first } = this;
    this.first = false;
    let sprung = false;
    let walled = false;
    let breached = false;
    let poked = false;
    let hurt = 0;
    for (const e of events) {
      switch (e.k) {
        case 'rally':
          // Le coup qui l'a déclenché arrive juste après : il est noyé dans le sursaut.
          if (e.player === this.player && !this.portal) hurt = this.bristle();
          break;
        case 'hit':
          if (e.dst !== this.player || e.dstKind < 2) break;
          if (e.by === 'crumble') this.crumble(e.dmg / Math.max(1, base.maxHp));
          else if (e.dstKind === 2) this.wall.hit(e.y, clamp01((e.dmg / Math.max(1, base.wall.maxHp)) * 22));
          else hurt = this.struck(e, hurt, base.maxHp);
          break;
        case 'wallDown':
          breached ||= e.player === this.player;
          break;
        case 'trap':
          sprung ||= e.player === this.player;
          break;
        case 'build':
          if (e.player === this.player) walled = this.built(e.what) || walled;
          break;
        case 'shot':
          if (e.src === -1 && e.player === this.player) this.perches[e.socket]?.view.fire();
          break;
        case 'spawn':
          if (e.owner === this.player) this.release(Math.abs(e.x - base.gate));
          break;
        case 'evolveStart':
          if (e.player === this.player) kit.scaffold.show(false);
          break;
        case 'evolve':
          if (e.player === this.player && !this.portal) this.evolve(e.age);
          break;
        case 'baseDown':
          if (e.player !== this.player || this.portal) break;
          // Un mur encore debout s'écroule avec sa base.
          breached = true;
          this.collapse();
          break;
        case 'powerHit':
          poked ||= e.team !== p.team && Math.abs(e.x - base.x) < DOME_REACH + e.r;
          break;
        case 'wave':
          this.gate?.stir(e.boss ? 1 : 0.7);
          break;
        default:
          break;
      }
    }
    this.wall.sync(s, p, walled, breached, first);
    kit.trap.sync(p, sprung, first);
    if (this.portal) return;

    // Reprise d'une partie ou resynchronisation : on rejoint l'état sans rejouer la scène.
    if (!p.alive && (this.act.k === 'stand' || this.act.k === 'evolve')) this.collapse(true);
    if (!p.alive) return;
    if (this.act.k === 'fall' || this.act.k === 'ruin') this.revive(p.age);
    else if (p.age !== this.age) this.evolve(p.age, true);
    if (p.evolving && !kit.scaffold.standing && this.act.k === 'stand') kit.scaffold.show(first);
    if (p.evolving && p.age < 5) this.foresee((p.age + 1) as AgeId);

    const hp = clamp01(base.hp / Math.max(1, base.maxHp));
    if (first || Math.abs(hp - this.hp) > 0.002) {
      this.hp = hp;
      this.house?.setHealth(hp, first);
      this.hearth?.setBlaze(hp < 0.3 ? this.house!.burning(Math.ceil((0.34 - hp) * 14)) : []);
    }
    const shield = domeLevel(base);
    // Un pouvoir qui s'écrase sur un champ de force ne l'entame pas : au moins, on le voit encaisser.
    kit.dome.sync(shield, Math.max(poked && base.portal ? 0.12 : 0, this.shield - shield), first, base.portal?.field);
    this.shield = shield;
    kit.mine.set(p.mine, first);
    while (this.perches.length < base.sockets.length) this.addPerch(this.perches.length, first);
    base.sockets.forEach((t, i) => this.perches[i]!.view.set(t, first));
  }

  private addPerch(i: number, first: boolean): void {
    const kit = this.kit!;
    const view = new SocketView(kit.stock, parseInt(this.color.slice(1), 16), (session.peek()?.me ?? this.player) === this.player);
    const [x, z] = PERCHES[i] ?? [0, 200];
    view.out = first ? 1 : 0;
    view.onPop = (what) => this.fuss(x, z, what);
    kit.sockets.addChild(view.node);
    this.perches.push({ view, x, z, vx: 0, vz: 0, spin: 0, fallAt: 0 });
    this.support();
  }

  /** Coup sur le bâtiment. Le recul grandit avec les dégâts ; les plus forts arrachent des morceaux. */
  private struck(e: Extract<SimEvent, { k: 'hit' }>, before: number, maxHp: number): number {
    const share = e.dmg / Math.max(1, maxHp);
    const force = clamp01(share * 42 + (e.crit ? 0.12 : 0));
    const { house, kit } = this;
    if (!house || !kit || this.act.k !== 'stand') return before;
    // Plusieurs petits coups dans le même tick n'en font pas un énorme.
    const gain = Math.max(0, force - before * 0.6);
    const gentle = this.calm ? 0.35 : 1;
    house.hit(gain * gentle, e.z);
    kit.sign.shake(gain * gentle);
    this.loss += share;
    if (this.loss > 0.012) {
      this.shed(clamp(Math.round(this.loss * 260), 2, 9), e.z);
      this.loss = 0;
    }
    return Math.max(before, force);
  }

  /** Sursaut : le bâtiment bombe le torse d'un coup et bondit vers l'ennemi. Renvoie la force du choc, à la place de celle du coup reçu. */
  private bristle(): number {
    const { house, kit } = this;
    if (!house || !kit || this.act.k !== 'stand') return 1;
    this.roar = 0;
    this.lights = 1.4;
    house.kick.kick(this.calm ? 3 : 8);
    house.flash = Math.max(house.flash, 0.4);
    if (!this.calm) house.lean.kick(560);
    kit.sign.shake(this.calm ? 0.4 : 1);
    this.wall.brace();
    return 1;
  }

  private playRoar(house: House, dt: number): void {
    const before = this.roar;
    this.roar += dt;
    const t = this.roar;
    if (t >= ROAR || this.act.k !== 'stand') {
      house.puff = house.hop = 0;
      this.roar = -1;
      return;
    }
    // Il se gonfle en deux images, plane un instant, retombe, puis finit de frémir.
    const full = pop(phase(t, 0, 0.1), 2.4) * (1 - smooth(phase(t, 0.24, 0.24))) - 0.5 * ring(t - TOUCHDOWN, 19, 6);
    house.puff = full * (this.calm ? 0.45 : 1);
    const u = phase(t, 0.04, TOUCHDOWN - 0.04);
    house.hop = this.calm ? 0 : LEAP * 4 * u * (1 - u);
    if (before >= TOUCHDOWN || t < TOUCHDOWN) return;
    house.squash.kick(this.calm ? 1.2 : 4);
    this.blast(1.1);
    this.shed(5, 250);
    // Quelques pièces tombent des coffres : le sursaut rapporte un peu d'or.
    const kit = this.kit!;
    const { rows } = house.plate.site.door;
    for (let i = 0; i < 6; i++) {
      kit.haze.add(kit.stock.prop('coin'), {
        x: (rows[0]![1] + rows[0]![2]) / 2 + rand(-30, 30), z: rand(40, 110), vx: rand(20, 230), vz: rand(240, 480), gravity: 1200, drag: 0.4, spin: rand(-6, 6), flip: rand(8, 15),
        life: rand(0.9, 1.4), size: rand(0.9, 1.3), floor: rand(-90, -20), delay: rand(0, 0.12),
      });
    }
  }

  /**
   * Mort subite : la base s'effrite toute seule, une fois par seconde. Les morceaux se détachent un par un pendant toute la
   * seconde, d'où ils tiennent mal, et il en tombe de plus en plus.
   */
  private crumble(share: number): void {
    const { plate, kit, house } = this;
    if (!plate || !kit || !house || this.act.k !== 'stand') return;
    const worse = clamp01(share / WRECKING);
    this.tremor = this.calm ? 0 : 1 + 4.5 * worse;
    if (!this.calm) kit.sign.shake(0.15 + 0.4 * worse);
    for (let i = 0; i < 2 + Math.round(9 * worse); i++) {
      const [x, z] = this.loose();
      const own = plate.chips.length > 0 && i % 3 !== 2;
      const delay = rand(0, 0.95);
      const floor = rand(-52, -4);
      kit.bits.add(own ? oneOf(plate.chips) : oneOf(kit.stock.scraps), {
        x, z, vx: rand(-34, 34), vz: rand(-10, 50), gravity: 820, drag: 0.5, spin: rand(-5, 5), flip: rand(2, 9), life: rand(1.3, 2),
        size: (own ? rand(0.9, 1.5) / plate.k : rand(0.7, 1.1)) * (1 + 0.6 * worse), floor, delay,
      });
      // Une bouffée là où ça lâche, une autre là où ça tombe, et le papier qui s'émiette derrière.
      kit.bits.add(oneOf(kit.stock.puffs), { x, z, vz: -14, life: 0.7, size: 0.24 + 0.2 * worse, grow: 1.9, alpha: 0.85, spin: rand(-1, 1), delay });
      if (i % 2) {
        kit.haze.add(oneOf(kit.stock.puffs), {
          x: x + rand(-10, 10), z: floor + 6, vx: rand(-60, 60), vz: rand(8, 26), drag: 2, life: rand(0.5, 0.8), size: 0.26 + 0.28 * worse, grow: 1.9, alpha: 0.85, spin: rand(-1, 1),
          delay: delay + Math.sqrt((2 * Math.max(20, z)) / 820),
        });
      }
      for (let k = 0; k < 2; k++) {
        kit.bits.add(kit.stock.confetti[k * 2]!, {
          x: x + rand(-16, 16), z: z + rand(-12, 12), vx: rand(-26, 26), vz: rand(-60, 10), gravity: 330, drag: 1.7, spin: rand(-6, 6), flip: rand(5, 13), life: rand(1.4, 2.4), size: rand(0.9, 1.5),
          tint: oneOf([0xf1e8d5, 0xf1e8d5, 0xd9b27c]), floor, delay: delay + k * 0.09,
        });
      }
    }
  }

  /** Un point du bâtiment où il y a du carton, plutôt en hauteur. */
  private loose(): readonly [number, number] {
    const { left, right, top } = this.plate!;
    for (let i = 0; i < 12; i++) {
      const x = rand(left + 20, right - 20);
      const z = top * Math.sqrt(rand(0.06, 1));
      if (this.plate!.solid(x, z)) return [x, z];
    }
    return [rand(-120, 120), top * 0.5];
  }

  /** Des bouts du bâtiment lui-même se détachent. */
  private shed(n: number, z: number): void {
    const { plate, kit } = this;
    if (!plate || !kit) return;
    for (let i = 0; i < n; i++) {
      const own = plate.chips.length > 0 && i % 3 !== 2;
      kit.bits.add(own ? oneOf(plate.chips) : oneOf(kit.stock.scraps), {
        x: rand(60, plate.right - 10), z: z + rand(0, 190), vx: rand(-40, 210), vz: rand(90, 380), gravity: 980, drag: 0.5, spin: rand(-8, 8), flip: rand(4, 13), life: rand(1, 1.9),
        size: own ? rand(0.6, 1.15) / plate.k : rand(0.5, 0.95), floor: rand(-60, -4),
      });
    }
  }

  private built(what: Extract<SimEvent, { k: 'build' }>['what']): boolean {
    if (what === 'role') this.cheer(0.5);
    return what === 'wall';
  }

  /** Petite fête : les fenêtres s'allument, le bâtiment sursaute. */
  private cheer(power: number): void {
    this.lights = Math.min(1.4, this.lights + power);
    this.house?.squash.kick(-1.2 * power);
  }

  /** Une troupe sort : la porte claque, le bâtiment la recrache. */
  private release(distance: number): void {
    if (this.gate) {
      this.gate.stir(0.12);
      return;
    }
    const { house } = this;
    if (!house || distance > 90 || this.act.k !== 'stand') return;
    this.hold = 0.34;
    house.kick.kick(4.6);
    house.squash.kick(-1.5);
    this.lights = Math.min(1.4, this.lights + 0.45);
    const rows = house.plate.site.door.rows;
    for (let i = 0; i < 4; i++) {
      this.kit!.bits.add(oneOf(this.kit!.stock.puffs), {
        x: rand(rows[0]![1], rows[0]![2]), z: rand(4, 26), vx: rand(40, 150), vz: rand(10, 60), drag: 2.4, life: rand(0.5, 0.8), size: rand(0.24, 0.4), grow: 1.9, alpha: 0.9, spin: rand(-1, 1),
      });
    }
  }

  /** Poussière et éclats autour d'un socle. */
  private fuss(x: number, z: number, what: 'build' | 'swap' | 'sell'): void {
    const { kit } = this;
    if (!kit) return;
    for (let i = 0; i < 7; i++) {
      kit.bits.add(oneOf(kit.stock.puffs), {
        x: x + rand(-34, 34), z: z + rand(0, 16), vx: rand(-110, 110), vz: rand(8, 70), drag: 2.6, life: rand(0.5, 0.85), size: rand(0.26, 0.46), grow: 1.9, spin: rand(-1, 1),
      });
    }
    for (let i = 0; i < 8; i++) {
      const sold = what === 'sell';
      kit.bits.add(sold ? kit.stock.prop('coin') : what === 'swap' ? kit.stock.prop('glint') : oneOf(kit.stock.scraps), {
        x: x + rand(-26, 26), z: z + rand(16, 70), vx: rand(-160, 160), vz: rand(120, 330), gravity: what === 'swap' ? 260 : 900, drag: 0.7, spin: rand(-6, 6), flip: sold ? rand(8, 15) : 0,
        life: rand(0.6, 1.1), size: rand(0.5, 0.95), delay: rand(0, 0.12),
      });
    }
  }

  /* ───────────────────────── Changement d'âge ───────────────────────── */

  private evolve(age: AgeId, quiet = false): void {
    if (this.age === age && this.act.k === 'evolve') return;
    this.age = age;
    const { kit } = this;
    if (!kit) return;
    void this.stockUp();
    kit.scaffold.hide(!quiet);
    if (this.act.k === 'evolve') this.dropNext(this.act);
    const act: Act = { k: 'evolve', t: quiet ? FOLD : 0, plate: undefined, rose: -1 };
    this.act = act;
    const ready = this.early?.age === age ? this.early.plate : null;
    if (ready) this.early = null;
    else this.forget();
    void (ready ?? this.fetch(age, PATIENT)).then((plate) => {
      if (this.act === act) act.plate = plate;
      else plate?.release();
    });
  }

  private fetch(age: AgeId, waits?: readonly number[]): Promise<Plate | null> {
    const { race } = this.config.players[this.player]!;
    return acquirePlate(`base_${race}_${age}`, race, age, this.color, waits);
  }
  private foresee(age: AgeId): void {
    if (this.early?.age === age) return;
    this.forget();
    this.early = { age, plate: this.fetch(age, PATIENT) };
  }
  private forget(): void {
    void this.early?.plate.then((p) => p?.release());
    this.early = null;
  }

  /** Une évolution interrompue rend le bâtiment qu'elle n'a pas encore montré. */
  private dropNext(act: Extract<Act, { k: 'evolve' }>): void {
    if (act.plate && act.rose < 0) act.plate.release();
  }

  private playEvolve(act: Extract<Act, { k: 'evolve' }>, dt: number): void {
    // Connexion lente ou coupée : l'ancienne base reste debout tant que la nouvelle n'est pas arrivée.
    if (act.plate === undefined) return;
    const kit = this.kit!;
    const before = act.t;
    act.t += dt;
    if (act.rose < 0) {
      if (this.house) {
        foldAway(this.house.strips, phase(act.t, 0, FOLD));
        this.house.flagsOut = 1 - phase(act.t, 0, 0.14);
        this.house.squash.x = 0;
      }
      if (before < FOLD * 0.8 && act.t >= FOLD * 0.8) this.blast(1);
      if (act.t < RISE) return;
      act.rose = 0;
      if (act.plate) {
        const house = this.settle(act.plate);
        for (const a of house.strips) a.set(0);
        house.flagsOut = 0;
        house.flash = 1;
      }
      this.lights = 1.4;
      this.confetti(46, 0);
      this.confetti(34, 0.28);
      this.blast(1.4);
    }
    act.rose += dt;
    const t = act.rose;
    const { house } = this;
    if (house) {
      springUp(house.strips, t);
      house.flagsOut = pop(phase(t, 0.62, 0.42), 2.6);
      house.wind = 1;
    }
    kit.rays.visible = !this.calm;
    kit.rays.scale.set(2 * (0.6 + 1.05 * easeOut(phase(t, 0, 0.34))));
    kit.rays.rotation = t * 0.5;
    kit.rays.alpha = Math.min(1, t * 7) * (1 - phase(t, 0.75, 0.55)) * 0.85;
    if (t < 1.3) return;
    kit.rays.visible = false;
    this.act = { k: 'stand' };
  }

  /** Souffle de poussière au ras du sol, de chaque côté. */
  private blast(power: number): void {
    const { bits, haze, stock } = this.kit!;
    for (let i = 0; i < 16 * power; i++) {
      const side = i % 2 ? 1 : -1;
      (i % 5 === 0 ? haze : bits).add(oneOf(stock.puffs), {
        x: -30 + side * rand(20, 290), z: rand(-10, 18), vx: side * rand(60, 340) * power, vz: rand(8, 90), drag: 2.6, life: rand(0.6, 1.15), size: rand(0.45, 0.85) * power, grow: 1.8,
        spin: rand(-1, 1), alpha: 0.92,
      });
    }
  }

  private confetti(n: number, delay: number): void {
    const { bits, haze, stock } = this.kit!;
    const own = parseInt(this.color.slice(1), 16);
    for (let i = 0; i < n; i++) {
      const a = rand(-1.1, 1.1);
      const v = rand(520, 1350);
      (i % 4 === 0 ? haze : bits).add(oneOf(stock.confetti), {
        x: -30 + rand(-120, 120), z: rand(30, 150), vx: Math.sin(a) * v, vz: Math.cos(a) * v, gravity: 560, drag: 1.35, spin: rand(-8, 8), flip: rand(6, 16), life: rand(1.5, 2.8),
        size: rand(1.2, 2.3), tint: oneOf([own, own, 0xffcf33, 0xfbfaf4, 0xf2471f]), floor: rand(-110, -2), delay: delay + rand(0, 0.1),
      });
    }
  }

  /* ───────────────────────── Destruction ───────────────────────── */

  private collapse(quiet = false): void {
    const { kit, house, plate } = this;
    if (!kit || !house || !plate || this.act.k === 'fall' || this.act.k === 'ruin') return;
    if (this.act.k === 'evolve') this.dropNext(this.act);
    kit.scaffold.hide(!quiet);
    this.forget();
    kit.dome.sync(0, quiet ? 0 : 1, true);
    kit.trap.node.visible = kit.rays.visible = false;
    for (const a of house.strips) a.set(1);
    const rubble = new Rubble(plate, this.seed, house.tilt);
    rubble.mesh.y = BASE_Y;
    this.stage.addChildAt(rubble.mesh, this.stage.getChildIndex(house.mesh));
    house.mesh.visible = false;
    this.hearth?.setBlaze([]);
    const act: Act = { k: 'fall', t: quiet ? FALL_END : 0, rubble, ruin: undefined, old: null, dust: 0 };
    this.act = act;
    if (quiet) {
      rubble.finish();
      kit.sign.fall();
      kit.mine.set(0, true);
    } else {
      this.blast(0.8);
      this.shed(12, 220);
    }
    for (const p of this.perches) {
      p.fallAt = quiet ? 0 : p.z > 280 ? 0.45 : p.z > 200 ? 0.85 : 1.2;
      p.vx = rand(-120, 120);
      p.vz = rand(60, 260);
      p.spin = rand(-4, 4);
    }
    const { race } = this.config.players[this.player]!;
    void acquirePlate(`ruin_${race}_${this.age}`, race, this.age, this.color).then((ruin) => {
      if (this.act === act) act.ruin = ruin;
      else ruin?.release();
    });
  }

  /** L'état de l'hôte dit que cette base tient toujours : on la redresse là où on la croyait tombée. */
  private revive(age: AgeId): void {
    const kit = this.kit!;
    this.sweepFall();
    kit.trap.node.visible = true;
    kit.sign.stand();
    for (const { view } of this.perches) {
      view.node.alpha = 1;
      view.node.visible = true;
      view.out = 0;
    }
    this.evolve(age, true);
  }

  /** Rend les morceaux et les images d'un effondrement, fini ou non. */
  private sweepFall(): void {
    const { act } = this;
    if (act.k === 'fall') {
      if (act.ruin !== this.plate) this.giveBack(act.ruin);
      act.rubble.destroy();
      this.giveBack(act.old);
    }
    this.rubble?.destroy();
    this.rubble = null;
    this.act = { k: 'stand' };
  }

  private playFall(act: Extract<Act, { k: 'fall' }>, dt: number): void {
    const kit = this.kit!;
    const before = act.t;
    act.t += dt;
    act.rubble.update(dt);
    // Un souffle à chaque étape (les explosions viennent de la couche d'effets), puis un nuage qui couvre le pied du tas.
    for (const at of [0.02, 0.4, 0.78, 1.16, 1.5]) {
      if (before >= at || act.t < at) continue;
      this.blast(0.7 + at * 0.4);
      if (at < 1) continue;
      kit.sign.fall();
      kit.mine.set(0, true);
    }
    act.dust -= dt;
    if (act.t < FALL_END && act.dust <= 0) {
      act.dust = 0.05;
      const heavy = phase(act.t, 0.5, 1.1);
      kit.bits.add(oneOf(kit.stock.puffs), {
        x: rand(-320, 270), z: rand(0, 40 + 90 * heavy), vx: rand(-60, 60), vz: rand(20, 80), drag: 1.3, life: rand(0.8, 1.5), size: 0.5 + 0.9 * heavy, grow: 1.7, spin: rand(-0.8, 0.8), alpha: 0.95,
      });
    }
    for (const p of this.perches) this.tumble(p, act.t, dt);
    if (act.t < RUIN_AT || act.ruin === undefined) return;
    if (act.ruin && !act.rubble.gone) {
      if (this.plate !== act.ruin) {
        act.old = this.plate;
        this.plate = null;
        const house = this.settle(act.ruin);
        for (const a of house.strips) a.set(0);
        // L'image montre déjà des ruines : deux ou trois brûlures de plus suffisent.
        house.setHealth(0.78, true);
        act.rubble.vanish();
      }
      springUp(this.house!.strips, (act.t - RUIN_AT) * 1.2);
    }
    if (act.t < FALL_END + 0.7) return;
    this.remains(act);
  }

  /** Ce qui reste : l'image des ruines, ou à défaut le tas de morceaux. De la fumée, longtemps. */
  private remains(act: Extract<Act, { k: 'fall' }>): void {
    const kit = this.kit!;
    for (const a of this.house!.strips) a.set(1);
    if (act.ruin) {
      act.rubble.destroy();
      this.giveBack(act.old);
    } else this.rubble = act.rubble;
    this.act = { k: 'ruin' };
    this.hearth?.node.destroy({ children: true });
    const high = (x: number): number => {
      let z = act.ruin ? act.ruin.top : 110;
      while (act.ruin && z > 40 && !act.ruin.solid(x, z)) z -= 10;
      return z - 10;
    };
    this.hearth = new Hearth(kit.stock, kit.bits, { smoke: [-190, -40, 130].map((x) => [x, high(x), 1.3] as const) }, settings.peek().quality === 'low' ? 0.4 : 0.8);
    this.hearth.node.y = BASE_Y;
    this.stage.addChildAt(this.hearth.node, this.stage.getChildIndex(kit.sockets));
    this.hearth.setBlaze([[-140, 40], [70, 34], [190, 20]].map(([x, z]) => ({ x: x!, z: z! })));
    this.clock = 0;
  }

  private tumble(p: Perch, t: number, dt: number): void {
    if (t < p.fallAt) return;
    p.vz -= 1500 * dt;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    const { node } = p.view;
    node.rotation += p.spin * dt;
    node.position.set(p.x, BASE_Y - p.z);
    if (p.z < 26) {
      p.z = 26;
      p.vx *= 0.4;
      p.spin *= 0.3;
      p.vz = Math.abs(p.vz) * 0.2;
    }
    node.alpha = 1 - phase(t, 1.9, 0.35);
    node.visible = node.alpha > 0;
  }

  /* ───────────────────────── Une image ───────────────────────── */

  animate(dt: number): void {
    const { kit } = this;
    if (!kit || dt <= 0) return;
    if (!this.onScreen()) {
      // Hors champ : la scène avance, mais par grands pas.
      this.slack += dt;
      if (this.slack < 0.2 && this.act.k !== 'evolve' && this.act.k !== 'fall') return;
      dt = Math.min(0.25, this.slack);
    }
    this.slack = 0;
    this.clock += dt;
    this.wall.animate(dt);
    kit.trap.animate(dt);
    kit.bits.update(dt);
    kit.haze.update(dt);
    if (this.gate) {
      this.gate.animate(dt);
      return;
    }
    const { act } = this;
    if (act.k === 'evolve') this.playEvolve(act, dt);
    else if (act.k === 'fall') this.playFall(act, dt);
    if (act.k === 'ruin' && this.clock > 14) this.hearth?.setBlaze([]);
    this.live(kit, dt);
  }

  private live(kit: Kit, dt: number): void {
    const { house, state } = this;
    const alive = this.act.k === 'stand' || this.act.k === 'evolve';
    const head = alive ? state?.queue[0] : undefined;
    this.work = toward(this.work, head ? 1 : 0, dt * 2.5);
    const evolving = alive && this.act.k === 'stand' ? state?.evolving : null;
    const hurry = evolving ? 1 - evolving.t / Math.max(1, evolving.total) : 0;
    if (house) {
      // Allumage : la nuit, au travail, et pleins feux pendant une fête.
      const idle = NIGHT.has(this.config.map) ? 0.62 : 0.3;
      this.lights = toward(this.lights, Math.min(1, idle + 0.42 * this.work + 0.4 * hurry), dt * 0.9);
      const flicker = this.hp < 0.35 && Math.sin(this.clock * 23) + Math.sin(this.clock * 37.7) > 1.1 ? 0.25 : 1;
      house.lights = alive ? this.lights * flicker : 0;
      // Il respire : un effort par battement, de plus en plus pressé quand la troupe va sortir.
      const rush = head ? 1 - head.t / Math.max(1, head.total) : 0;
      this.pulse += dt * (5.2 + 6 * rush * rush);
      house.breath = this.calm ? 0 : Math.sin(this.pulse) * 0.011 * this.work * (0.7 + 0.6 * rush);
      const jolt = this.calm ? 0.3 : 1;
      this.tremor = Math.max(0, this.tremor - dt * 9);
      house.shakeX = (hurry > 0 ? Math.sin(this.clock * 47) * (0.8 + 4.2 * hurry * hurry) * jolt : 0) + Math.sin(this.clock * 71) * this.tremor;
      house.shakeZ = hurry > 0 ? Math.sin(this.clock * 59) * (0.4 + 2.4 * hurry * hurry) * jolt : 0;
      if (this.roar >= 0) this.playRoar(house, dt);
      house.spin = 0.35 + 1.7 * this.work + 2.4 * hurry;
      this.hold = Math.max(0, this.hold - dt);
      house.door = toward(house.door, this.hold > 0 && this.act.k === 'stand' ? 1 : 0, dt * (this.hold > 0 ? 11 : 3.6));
      const gust = 0.55 + 0.25 * Math.sin(this.clock * 0.37 + this.seed) + 0.12 * Math.sin(this.clock * 1.3);
      house.wind = toward(house.wind, clamp01(gust + Math.abs(house.lean.v) * 0.0008 + hurry * 0.3), dt * 1.2);
      house.update(dt);
      this.hearth?.animate(dt, house, this.work);
    }
    this.placeSockets(dt);
    kit.scaffold.node.y = BASE_Y - (house?.hop ?? 0);
    kit.scaffold.animate(dt, hurry);
    kit.sign.animate(dt);
    if (alive) kit.mine.animate(dt);
    kit.dome.animate(dt);
    this.rubble?.update(dt);
    // En l'air, le bâtiment quitte son ombre.
    kit.shadow.scale.x = 3.3 * (0.75 + 0.25 * (house?.upright(-30) ?? 1)) * (1 - 0.0024 * (house?.hop ?? 0));
  }

  private placeSockets(dt: number): void {
    const { house, act, state } = this;
    if (!house || act.k === 'fall' || act.k === 'ruin') return;
    this.perches.forEach((p, i) => {
      // Les tourelles se rangent pendant le pliage et ressortent une à une.
      const goal = act.k !== 'evolve' ? 1 : act.rose > 0.72 + i * 0.13 ? 1 : 0;
      const { view } = p;
      view.out = goal ? Math.min(1, view.out + dt * 3.6) : Math.max(0, view.out - dt * 8);
      house.place(p.x, p.z, this.at);
      view.node.position.set(this.at.x, this.at.y + BASE_Y);
      view.node.rotation = this.at.turn * 0.8;
      view.update(dt, state?.base.sockets[i] ?? null);
    });
  }

  /** Le bâtiment, son mur et son piège sont-ils dans l'image ? */
  private onScreen(): boolean {
    const { x, k } = toScreen(this.back, this.x);
    const seen = x + 640 * k > 0 && x - 640 * k < this.renderer.screen.width;
    this.back.visible = this.front.visible = seen;
    return seen;
  }

  /* ───────────────────────── Demandes du moteur ───────────────────────── */

  muzzle(socket: number): { x: number; z: number } {
    const p = this.perches[socket];
    const [ox, oz] = SOCKET_OFFSETS[socket] ?? [0, 0];
    if (!p || !this.house) return { x: this.x + this.dir * ox, z: oz };
    const m = p.view.muzzle();
    const { node } = p.view;
    const c = Math.cos(node.rotation);
    const s = Math.sin(node.rotation);
    return { x: this.x + this.dir * (node.x + m.x * c + m.z * s), z: -(node.y + m.x * s - m.z * c) };
  }

  hit(x: number, z: number): { k: 'turret'; socket: number } | { k: 'base' } | null {
    const { plate, state } = this;
    if (!plate || !state?.alive) return null;
    const lx = (x - this.x) * this.dir;
    const lz = z + BASE_Y;
    let socket = -1;
    let near = 1;
    this.perches.forEach((p, i) => {
      const d = Math.hypot((lx - p.x) / 66, (lz - p.z - 46) / 68);
      if (d < near) {
        near = d;
        socket = i;
      }
    });
    if (socket >= 0) return { k: 'turret', socket };
    return plate.solid(lx, lz) ? { k: 'base' } : null;
  }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.forget();
    if (this.act.k === 'evolve') this.dropNext(this.act);
    this.sweepFall();
    for (const p of this.perches) p.view.destroy();
    this.wall.destroy();
    this.gate?.destroy();
    this.house?.destroy();
    this.plate?.release();
    if (this.kit) {
      this.kit.sign.destroy();
      this.kit.dome.destroy();
      this.kit.trap.destroy();
      for (const n of this.stocked) releasePrints(n);
      releasePrints('traps');
      releaseStock();
    }
    this.back.destroy({ children: true });
    this.front.destroy({ children: true });
  }
}
