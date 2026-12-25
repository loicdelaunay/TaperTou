import { LANE_DEPTH, dirOf, getUnit, socketPos, type SimEvent, type Team } from '../../sim/index';
import { groundY } from '../contracts';
import { TOUCHDOWN, WAVE, waveAt } from '../rally';
import type { Bit } from './bits';
import type { Fx, Point } from './context';
import { between, clamp, lerp, pick, rnd, wide } from './random';
import { TINT, clap, debris, decal, dust, explosion, flatness, ring, rise, scraps, sparkle, spikes, star, thud, volutes } from './recipes';
import { type SignId, Signs } from './signs';

type Ev<K extends SimEvent['k']> = Extract<SimEvent, { k: K }>;

/** Pancarte descendue des cintres au bout de deux fils. */
interface Hanging {
  board: Bit;
  lines: [Bit, Bit];
  age: number;
  stay: number;
  z: number;
}

/** Pièce d'or : elle saute, plane un instant, puis file chez son propriétaire. */
interface Coin {
  b: Bit;
  age: number;
  home: 1 | -1;
}

const MID = LANE_DEPTH / 2;
const COINS_MAX = 44;
/**
 * Dernière et plus grosse explosion d'une base qui tombe, en secondes d'image. Avec le ralenti du début, elle arrive une
 * seconde et demie après le coup fatal, pile sur celle du bruitage (base.down).
 */
export const LAST_BLAST = 1.05;
/** Ralenti qui l'accompagne : vitesse, et durée en ms. */
export const LAST_SLOW = [0.3, 800] as const;
/** Secondes que met une vedette à se dresser sur ses pieds : c'est là que le sol tremble, pas quand la page s'ouvre. */
export const LANDING = { giant: 0.56, champion: 0.42 } as const;

/** Dents de l'onde d'un sursaut, en éventail vers l'ennemi : de part et d'autre de l'axe, en radians. */
const CRESTS = 13;
const FAN = 2.05;

/** Grands et petits moments de la partie : or, renforts, constructions, avant-poste, vagues, bases qui tombent, fin. */
export class Moments {
  private readonly signs: Signs;
  private hanging: Hanging[] = [];
  private coins: Coin[] = [];
  /** Suites prévues, en secondes d'image. */
  private later: { t: number; act: () => void }[] = [];
  private rain: { left: number; next: number; tints: number[] } | null = null;
  /** Dernière base tombée, et secondes avant sa plus grosse explosion. */
  private fall = { tick: -1, wait: 0 };
  private readonly at: Point = { x: 0, y: 0 };

  constructor(private readonly c: Fx) {
    this.signs = new Signs(() => c.settings);
  }

  get count(): number {
    return this.hanging.length + this.coins.length + this.later.length;
  }

  private after(t: number, act: () => void): void {
    this.later.push({ t, act });
  }
  private teamTint(team: Team): number {
    const p = this.c.state.players.find((o) => o.team === team);
    return p ? this.c.color(p.id) : TINT.cream;
  }

  /* ───────── Troupes ───────── */

  spawn(e: Ev<'spawn'>): void {
    const { c } = this;
    if (!c.seen(e.x, 60)) return;
    const def = getUnit(e.def);
    const floor = groundY(e.y);
    const tint = c.color(e.owner);
    const star5 = def.role === 'giant' || def.role === 'champion';
    dust(c, star5 ? 5 + c.few(6) : c.few(2), e.x, floor, { spread: star5 ? 300 : 90, up: star5 ? 110 : 50, size: star5 ? 0.85 : 0.36 });
    scraps(c, star5 ? 4 + c.few(10) : c.few(2), e.x, floor - 20, floor, { tints: [tint, TINT.cream], speed: star5 ? 520 : 230, size: star5 ? 1 : 0.6, rest: 3 });
    if (!star5) return;
    const h = c.tracks.get(e.unit)?.height ?? 200;
    const r = clap(c, c.sheets.piece.rays, e.x, floor - h * 0.5, h * 2.6, 0.7, 'behind');
    r.tint = tint;
    r.jig = 0;
    r.spin = 0.6;
    ring(c, e.x, floor, 40, h * 1.1, 0.45, tint, { flat: true });
    const giant = def.role === 'giant';
    c.shake(giant ? 0.14 : 0.08, e.x);
    this.after(LANDING[giant ? 'giant' : 'champion'], () => {
      ring(c, e.x, floor, h * 0.3, h * (giant ? 1.5 : 1.1), 0.36, TINT.cream, { flat: true });
      dust(c, 4 + c.few(giant ? 10 : 4), e.x, floor, { spread: h * 1.5, up: 120, size: giant ? 1 : 0.7 });
      if (giant) {
        decal(c, 'cracks', e.x, floor, h * 1.3, 8);
        debris(c, c.few(5), e.x, floor - 14, floor, 'stone', { power: 0.9, size: 0.6 });
      }
      c.shake(giant ? 0.36 : 0.18, e.x);
    });
  }

  save(e: Ev<'save'>): void {
    const { c, at } = this;
    if (!c.spot(e.unit, 0.5, at) || !c.seen(at.x, 0)) return;
    const t = c.tracks.get(e.unit);
    const h = t?.height ?? 120;
    const floor = groundY(t?.unit.y ?? MID);
    clap(c, c.sheets.piece.rays, at.x, at.y, h * 2.2, 0.36, 'air').tint = TINT.gold;
    clap(c, c.sheets.piece.popGold, at.x, at.y, h * 1.05, 0.26, 'air');
    ring(c, at.x, at.y, h * 0.3, h * 0.8, 0.3, TINT.gold, { layer: 'pop' });
    if (e.why === 'tailDrop') {
      const tail = c.bits.add('pop', c.sheets.piece.tail, at.x - (t?.unit.face ?? 1) * 26, at.y + 10, 3);
      tail.vx = -(t?.unit.face ?? 1) * 170;
      tail.vy = -330;
      tail.g = 1300;
      tail.spin = 9;
      tail.floor = floor;
      tail.bounce = 0.5;
      tail.rest = 3;
      tail.size = clamp(h / 120, 0.7, 1.4);
    }
    if (!c.settings.onomatopoeia || !c.words.gate.allow('bing', at.x, 2)) return;
    rise(c, this.signs.get(e.why, 'noise'), at.x, at.y - h * 0.62 - 24, e.why === 'laststand' ? 82 : 170, { tint: TINT.gold, life: 0.9, up: 44 });
  }

  /* ───────── Or ───────── */

  gold(e: Ev<'gold'>): void {
    const { c } = this;
    const { me } = c.host;
    const mine = me === undefined || me < 0 || me === e.player;
    if (e.amount <= 0 || !c.seen(e.x, 0)) return;
    const floor = groundY(e.y);
    const income = e.why === 'outpost';
    const y = floor - (income ? 150 : 46);
    const p = c.state.players[e.player];
    const home = p ? (-dirOf(p.team) as 1 | -1) : 1;
    // Quelques pièces suffisent : leur nombre suit la prime sans jamais la compter.
    const n = income ? 1 : clamp(1 + Math.floor(Math.log2(1 + e.amount / 14)), 1, e.why === 'kill' ? 4 : 7);
    for (let i = 0; i < (mine ? n : c.few(1)) && this.coins.length < COINS_MAX * c.tier.density; i++) {
      const b = c.bits.add('pop', c.sheets.icon('gold') ?? c.sheets.piece.coin, e.x + wide(8), y, 5).fit(mine ? 28 : 19);
      b.owner = this;
      b.vx = wide(130);
      b.vy = -between(300, 460);
      b.pop = 0.08;
      b.spin = wide(5);
      this.coins.push({ b, age: -i * 0.035, home });
    }
    // Spectateur : les pièces suffisent à dire qui gagne, les chiffres de tout le monde couvriraient la bagarre.
    if (!mine || !c.settings.damageNumbers || (me === -1 && c.busy > 0.3)) return;
    // Un temps après le coup, à hauteur du corps qui vient de tomber : le chiffre des dégâts a eu sa place.
    const { amount, player, x } = e;
    this.after(income ? 0 : 0.2, () => c.numbers.add(3e8 + player + (income ? 0.5 : 0), 'gold', amount, x, y - (income ? 60 : 4), income ? 0.12 : 0.2));
  }

  private fly(k: Coin, dt: number): boolean {
    const { b } = k;
    k.age += dt;
    if (k.age < 0) return true;
    if (k.age < 0.36) b.vy += 1250 * dt;
    else {
      // Aimantée : elle accélère vers la base de celui qui a gagné la prime.
      b.vx += k.home * 5200 * dt;
      b.vy += (-150 - b.vy) * Math.min(1, dt * 9);
      b.trail = TINT.gold;
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += b.spin * dt;
    // Tourne sur la tranche, comme une vraie pièce.
    b.sx = 0.35 + 0.65 * Math.abs(Math.cos(k.age * 11));
    if (k.age < 0.95) return true;
    b.end(0.08);
    return false;
  }

  /* ───────── Bases ───────── */

  build(e: Ev<'build'>): void {
    const { c } = this;
    const p = c.state.players[e.player];
    if (!p) return;
    const dir = dirOf(p.team);
    let x = p.base.x;
    let y = groundY(MID) - 40;
    if (e.what === 'turret' || e.what === 'sell') {
      const s = socketPos(p, e.socket);
      x = s.x;
      y = groundY(60) - s.z;
    } else if (e.what === 'wall') x = p.base.gate + dir * 78;
    else if (e.what === 'trap') x = p.base.gate + dir * 210;
    else if (e.what === 'role') y -= 200;
    if (!c.seen(x, 60)) return;
    volutes(c, 1 + c.few(2), x, y, 46, { from: 3, up: 40 });
    dust(c, c.few(3), x, y + 20, { spread: 130 });
    clap(c, star(c, 'plain'), x, y, 72, 0.2);
    sparkle(c, 2 + c.few(4), x, y, 34, TINT.gold, { up: 90 });
    c.words.say(e.what === 'sell' ? 'pouf' : 'tchak', x, y - 40, 1, dir);
  }

  evolve(e: Ev<'evolve'>): void {
    const { c } = this;
    const p = c.state.players[e.player];
    if (!p || !c.seen(p.base.x, 300)) return;
    const { x } = p.base;
    const floor = groundY(MID);
    const tint = c.color(e.player);
    const r = clap(c, c.sheets.piece.rays, x, floor - 190, 980, 1.1, 'behind');
    r.tint = tint;
    r.alpha = 0.7;
    r.spin = 0.4;
    r.jig = 0;
    for (const d of [0, 0.14, 0.28]) ring(c, x, floor, 80, 470, 0.6, d ? tint : TINT.cream, { flat: true, delay: d });
    for (let i = 0; i < 3; i++) this.after(i * 0.12, () => scraps(c, 5 + c.few(12), x + wide(170), floor - between(150, 330), floor, { tints: [tint, TINT.gold, TINT.cream], speed: 620, size: 1.05, rest: 6 }));
    sparkle(c, 4 + c.few(10), x, floor - 200, 230, TINT.gold, { up: 90, size: 0.9, life: 0.8 });
    c.shake(0.22, x);
  }

  trap(e: Ev<'trap'>): void {
    const { c } = this;
    if (!c.seen(e.x)) return;
    const floor = groundY(e.y);
    const age = c.state.players[e.player]?.age ?? 0;
    if (age >= 3) {
      for (let i = 0; i < 3; i++) this.after(i * 0.06, () => explosion(c, e.x + (i - 1) * 74, floor - 24, floor, 62));
    } else {
      thud(c, e.x, floor, 92, 'wood');
      for (let i = 0; i < 5; i++) {
        const b = c.bits.add('behind', c.sheets.piece.spike, e.x + (i - 2) * 42, floor + 6, 0.5).fit(between(74, 104));
        b.rot = -1.57 + wide(0.2);
        b.tint = 0xb98a55;
        b.pop = 0.08;
      }
    }
    c.words.say(age >= 3 ? 'boum' : 'tchak', e.x, floor - 110, 2.2);
    c.shake(0.22, e.x);
  }

  wallDown(e: Ev<'wallDown'>): void {
    const { c } = this;
    if (!c.seen(e.x)) return;
    const floor = groundY(MID);
    const race = c.state.players[e.player]?.race;
    for (let i = 0; i < 3; i++) {
      this.after(i * 0.07, () => {
        dust(c, 2 + c.few(4), e.x, floor + (i - 1) * 40, { spread: 260, up: 130, size: 0.85 });
        debris(c, 2 + c.few(4), e.x, floor - 110 + i * 40, floor + (i - 1) * 40, race === 'machines' ? 'metal' : pick(['wood', 'stone', 'card'] as const), { power: 1.1, size: 0.9, rest: 9 });
      });
    }
    volutes(c, 1 + c.few(3), e.x, floor - 80, 90, { up: 70 });
    c.words.say('crac', e.x, floor - 190, 3);
    c.shake(0.4, e.x);
  }

  /**
   * Sursaut d'une base : une onde de carton à ses couleurs part de la porte et emporte les assaillants. Ni étoile ni feu, et
   * tout vient du bâtiment, qui crie : on ne la prend pas pour un pouvoir ennemi.
   */
  rally(e: Ev<'rally'>): void {
    const { c } = this;
    const p = c.state.players[e.player];
    if (!p || !c.seen(e.x, e.r)) return;
    const dir = dirOf(p.team);
    const floor = groundY(MID);
    const tint = c.color(e.player);
    ring(c, e.x, floor, 46, e.r, WAVE + 0.16, TINT.cream, { flat: true, alpha: 1 });
    ring(c, e.x, floor, 34, e.r * 0.86, WAVE + 0.2, tint, { flat: true, alpha: 1, delay: 0.04 });
    for (let i = 0; i < CRESTS; i++) {
      const a = ((i / (CRESTS - 1)) * 2 - 1) * FAN;
      const near = Math.sin(a);
      const size = between(0.86, 1.2) * (1 + 0.22 * near);
      const jig = between(0.03, 0.07);
      // Les troupes sont prises entre les dents du fond et celles du premier plan.
      for (const [cell, color] of [[c.sheets.piece.crestEdge, 0xffffff], [c.sheets.piece.crest, tint]] as const) {
        const b = c.bits.add(near > 0.12 ? 'air' : 'behind', cell, e.x, floor, WAVE + 0.24);
        b.tint = color;
        b.dir = Math.cos(a) * dir >= 0 ? 1 : -1;
        b.gx = dir * Math.cos(a) * e.r;
        b.gy = near * e.r * flatness(e.r);
        b.glide = WAVE;
        b.size = size;
        b.rot = 0.16;
        b.jig = jig;
        b.pop = 0.07;
        b.out = 0.24;
      }
    }
    for (const [at, share] of [[0, 0.08], [0.07, 0.4], [0.16, 0.7]] as const) {
      this.after(at, () => dust(c, 3 + c.few(6), e.x + dir * e.r * share, floor + wide(24), { spread: 460, up: 120, size: 0.95, dir }));
    }
    scraps(c, 8 + c.few(20), e.x + dir * 20, floor - 74, floor, { tints: [tint, tint, TINT.cream, TINT.kraft], dir, lift: 0.4, spread: 0.55, speed: 1250, size: 1.2, rest: 8 });
    c.shake(0.62, e.x);
    this.after(TOUCHDOWN, () => {
      dust(c, 6 + c.few(8), e.x - dir * 60, floor - 30, { spread: 420, up: 90, size: 0.9 });
      c.shake(0.3, e.x);
    });
    // Le bâtiment a la parole : les autres bruits se taisent autour de lui.
    if (!c.settings.onomatopoeia) return;
    c.words.gate.allow('boum', e.x, 4);
    const shout = c.bits.add('talk', this.signs.get((p.base.rallies ?? 1) > 1 ? 'rallyAgain' : 'rally', 'noise'), e.x + dir * 40, floor - 390, 1.35);
    shout.size = 1.7 * c.legible;
    // Des chiffres traînent peut-être encore au-dessus de la porte : il jaillit plus haut qu'eux.
    shout.y -= c.numbers.clearance(shout.x, shout.y, shout.cell.w * shout.size * 0.5, shout.cell.h * shout.size * 0.8);
    shout.tint = tint;
    shout.pop = 0.16;
    shout.out = 0.16;
    shout.exit = 'flip';
    shout.rot = dir * -0.06;
    shout.jig = 0.03;
    shout.vy = -110;
    shout.drag = 4;
  }

  /** Un assaillant emporté par l'onde : elle le cueille au passage. Ni étoile ni chiffre, ils sont dix à recevoir la même gifle. */
  swept(e: Ev<'hit'>, wave: Ev<'rally'>): void {
    const { c, at } = this;
    if (!c.seen(e.x)) return;
    this.after(waveAt(Math.abs(e.x - wave.x) / wave.r), () => {
      if (!c.spot(e.dst, 0.12, at)) return;
      const floor = groundY(e.y);
      dust(c, 1 + c.few(1), at.x, floor, { spread: 150, up: 60, size: 0.5, dir: e.dir });
      scraps(c, 1 + c.few(3), at.x, at.y - 30, floor, { tints: [TINT.kraft, TINT.cream, c.color(wave.player)], dir: e.dir, lift: 0.8, speed: 520, size: 0.7, rest: 4 });
    });
  }

  /** La base s'effondre : une série d'explosions, le souffle, puis la grande. */
  baseDown(e: Ev<'baseDown'>): void {
    const { c } = this;
    const floor = groundY(MID);
    const tint = c.color(e.player);
    const n = 6 + c.few(6);
    for (let i = 0; i < n; i++) {
      this.after((i / n) * (LAST_BLAST - 0.1), () => {
        if (!c.seen(e.x, 500)) return;
        // De bas en haut : le bâtiment lâche par la base.
        explosion(c, e.x + wide(240), floor - lerp(50, 400, i / n) - wide(40), floor, between(84, 140), { scorch: false });
        c.shake(0.24, e.x);
      });
    }
    this.fall = { tick: c.state.tick, wait: LAST_BLAST };
    this.after(this.fall.wait, () => {
      if (!c.seen(e.x, 500)) return;
      explosion(c, e.x, floor - 170, floor, 270);
      clap(c, c.sheets.piece.rays, e.x, floor - 130, 1300, 0.4, 'air').tint = 0xffe9a8;
      ring(c, e.x, floor, 100, 640, 0.7, TINT.cream, { flat: true });
      volutes(c, 3 + c.few(7), e.x, floor - 110, 190, { delay: 0.14, from: 0, up: 110 });
      debris(c, 4 + c.few(12), e.x, floor - 150, floor, 'card', { power: 1.5, size: 1.1, rest: 12 });
      scraps(c, 6 + c.few(20), e.x, floor - 170, floor, { tints: [tint, TINT.kraft, TINT.ink], speed: 980, size: 1.3, rest: 12 });
      decal(c, 'crater', e.x, floor, 420, 30);
      c.words.say('boum', e.x, floor - 330, 3.4);
      c.shake(1, e.x);
      c.flash('#fff3c4', 0.35, 140, e.x);
    });
    c.slowmo(...LAST_SLOW, e.x, 4);
  }

  /* ───────── Le camp ───────── */

  outpost(e: Ev<'outpost'>): void {
    const { c } = this;
    if (!c.seen(e.x)) return;
    const floor = groundY(MID);
    if (e.team < 0) {
      dust(c, 1 + c.few(3), e.x, floor, { size: 0.5 });
      scraps(c, c.few(5), e.x, floor - 220, floor, { tints: [TINT.grey, TINT.cream], speed: 220 });
      return;
    }
    const tint = this.teamTint(e.team as Team);
    ring(c, e.x, floor, 40, 190, 0.5, tint, { flat: true });
    ring(c, e.x, floor, 40, 150, 0.5, TINT.cream, { flat: true, delay: 0.1 });
    const r = clap(c, c.sheets.piece.rays, e.x, floor - 200, 420, 0.7, 'behind');
    r.tint = tint;
    r.spin = 0.7;
    r.jig = 0;
    scraps(c, 5 + c.few(14), e.x, floor - 230, floor, { tints: [tint, TINT.gold, TINT.cream], speed: 520, size: 1, rest: 5 });
    rise(c, this.signs.get('taken', 'noise'), e.x, floor - 330, 130, { tint, life: 1.3, up: 40 });
  }

  wave(e: Ev<'wave'>): void {
    const { c } = this;
    const gate = c.state.players.find((p) => p.base.portal)?.base.gate;
    if (gate === undefined) return;
    // Un peu en avant du portail, pour ne pas le cacher.
    this.hang(e.boss ? 'boss' : 'wave', gate - 210, e.boss, e.n);
    const floor = groundY(MID);
    volutes(c, 3 + c.few(5), gate, floor - 80, 110, { from: 0, up: 70, tint: 0x9a86b8 });
    ring(c, gate, floor, 40, 260, 0.6, TINT.violet, { flat: true });
    c.shake(e.boss ? 0.35 : 0.12, gate);
  }

  waveClear(): void {
    const { c } = this;
    const o = c.state.outposts[0];
    this.hang('clear', o?.x ?? c.state.width / 2, false);
    this.celebrate(1.1, 0);
  }

  suddenDeath(): void {
    const { c } = this;
    const x = c.state.outposts[0]?.x ?? c.state.width / 2;
    this.hang('sudden', x, true, 0, 3.4);
    spikes(c, 10, x, groundY(MID) - 200, 60, 120, TINT.red, { life: 0.4 });
    c.flash('#d9342b', 0.25, 260, x);
    c.shake(0.4, x);
  }

  end(e: Ev<'end'>): void {
    if (e.winner < 0) return;
    const tints = this.celebrate(4.5, e.winner as Team);
    // Les canons répondent à la dernière explosion de la base ; sans base à terre, ils tirent tout de suite.
    const wait = this.fall.tick === this.c.state.tick ? this.fall.wait : 0;
    for (const t of [0.05, 0.6]) this.after(wait + t, () => this.volley(tints));
  }

  /** Pluie de confettis aux couleurs du camp gagnant, sur toute la largeur de l'image. */
  private celebrate(seconds: number, team: Team): number[] {
    const { c } = this;
    const own = c.state.players.filter((p) => p.team === team).map((p) => c.color(p.id));
    const tints = [...own, ...own, TINT.gold, TINT.cream];
    this.rain = { left: seconds, next: 0, tints };
    return tints;
  }

  /** Deux canons à confettis tirent depuis les coulisses. */
  private volley(tints: readonly number[]): void {
    const { c } = this;
    if (!Number.isFinite(c.left)) return;
    const floor = groundY(LANE_DEPTH);
    for (const dir of [1, -1] as const) {
      const x = dir > 0 ? c.left : c.right;
      scraps(c, 6 + c.few(38), x, floor - 60, floor - 30, { tints, dir, lift: 0.95, spread: 0.34, speed: 2700, size: 1.5, rest: 4 });
      clap(c, star(c, 'loud'), x + dir * 20, floor - 70, 190, 0.2);
    }
  }

  ping(e: Ev<'ping'>): void {
    const { c } = this;
    if (!c.seen(e.x)) return;
    const floor = groundY(MID);
    const tint = c.color(e.player);
    const b = c.bits.add('talk', c.sheets.piece.pin, e.x, floor - 260, 2.4).fit(64 * c.legible);
    b.tint = tint;
    b.gy = 260;
    b.glide = 0.22;
    b.out = 0.2;
    b.jig = 0.05;
    for (const d of [0.2, 0.8, 1.4]) ring(c, e.x, floor, 12, 74, 0.5, tint, { flat: true, delay: d });
    const icon = c.sheets.icon({ attack: 'attack', defend: 'defend', gold: 'gold', look: 'spectate' }[e.kind]);
    if (!icon) return;
    const i = c.bits.add('talk', icon, e.x, floor - 260 - 49 * c.legible, 2.4).fit(33 * c.legible);
    i.gy = 260;
    i.glide = 0.22;
    i.out = 0.2;
  }

  /* ───────── Pancartes ───────── */

  private hang(id: SignId, x: number, alarm: boolean, n = 0, stay = 2.6): void {
    const { c } = this;
    const cell = this.signs.get(id, alarm ? 'alarm' : 'board', n);
    const line = (): Bit => {
      const b = c.bits.add('talk', c.sheets.piece.thread, x, -9999, 1);
      b.owner = this;
      return b;
    };
    const lines: [Bit, Bit] = [line(), line()];
    const board = c.bits.add('talk', cell, x, -9999, 1);
    board.owner = this;
    this.hanging.push({ board, lines, age: 0, stay, z: 300 });
  }

  private swing(h: Hanging, dt: number): boolean {
    const { c } = this;
    h.age += dt;
    const { board } = h;
    const floor = groundY(MID);
    const low = Math.min(h.z, (floor - c.top) * 0.6);
    // Descend, dépasse un peu, se balance ; puis on le remonte.
    const t = h.age / 0.4;
    const drop = t < 1 ? 1 - t * t : 0.07 * Math.sin((t - 1) * 5) * Math.exp(-(t - 1) * 1.6);
    const up = clamp((h.age - h.stay) / 0.35, 0, 1);
    const travel = floor - low - c.top + 130;
    board.size = 0.85 * c.legible;
    board.y = floor - low - (drop + up * up) * travel;
    board.rot = c.calm ? 0 : 0.07 * Math.sin(h.age * 6) * Math.exp(-h.age * 0.9);
    const half = board.cell.w * board.size * 0.36;
    h.lines.forEach((l, i) => {
      const s = i ? 1 : -1;
      l.x = board.x + s * half * Math.cos(board.rot);
      l.y = board.y + s * half * Math.sin(board.rot) - 34 * board.size;
      l.sy = Math.max(0.1, (l.y - c.top + 60) / 64);
    });
    if (up < 1) return true;
    for (const b of [board, ...h.lines]) b.end(0.01, 'cut');
    return false;
  }

  /* ───────── À chaque image ───────── */

  update(dt: number): void {
    const { c } = this;
    if (this.later.length > 0) {
      for (const l of this.later) l.t -= dt;
      const due = this.later.filter((l) => l.t <= 0);
      this.later = this.later.filter((l) => l.t > 0);
      for (const l of due) l.act();
    }
    if (this.coins.length > 0) this.coins = this.coins.filter((k) => this.fly(k, dt));
    if (this.hanging.length > 0) {
      this.hanging = this.hanging.filter((h) => this.swing(h, dt));
      if (this.hanging.length === 0) this.signs.trim();
    }
    const { rain } = this;
    if (!rain) return;
    rain.left -= dt;
    rain.next -= dt;
    if (rain.left <= 0) this.rain = null;
    if (rain.next > 0 || !Number.isFinite(c.left)) return;
    rain.next = 0.03 / Math.max(0.35, c.tier.density);
    const b = c.bits.add('talk', c.sheets.piece[pick(['scrapA', 'scrapB', 'scrapD', 'curl', 'dot', 'curl'] as const)], lerp(c.left, c.right, rnd()), c.top - 20, 6);
    b.tint = pick(rain.tints);
    b.g = 700;
    b.drag = 3;
    b.vx = wide(120);
    b.flutter = between(4, 12);
    b.spin = wide(5);
    b.size = between(0.8, 1.6);
    b.floor = groundY(between(-10, LANE_DEPTH + 40));
    b.rest = 3 * c.tier.stay;
    b.out = 0.4;
  }

  clear(): void {
    this.hanging = [];
    this.coins = [];
    this.later = [];
    this.rain = null;
    this.fall = { tick: -1, wait: 0 };
    this.signs.clear();
  }
}
