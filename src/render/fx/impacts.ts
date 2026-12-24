import { getUnit, type SimEvent, type UnitDef } from '../../sim/index';
import { groundY } from '../contracts';
import type { Fx, Point, Track } from './context';
import { LOOKS, type Impact } from './looks';
import type { Tally } from './numbers';
import { between, clamp, lerp, maybe, pick, wide } from './random';
import { type Matter, TINT, clap, crackle, debris, decal, drops, dust, ring, rise, scraps, sparkle, sparks, spikes, star, volutes, zap } from './recipes';
import type { Shots } from './shots';

type Ev<K extends SimEvent['k']> = Extract<SimEvent, { k: K }>;

/** Dégâts sur la durée : ils piquent, sans étoile. */
const TICKING: Partial<Record<Ev<'hit'>['fx'], Tally>> = { poison: 'poison', flame: 'burn', claw: 'bleed' };

/** De quoi est faite une troupe, donc ce qui en tombe. */
export const matterOf = (d: UnitDef): Matter => (d.tags.includes('mech') ? 'metal' : d.tags.includes('undead') ? 'bone' : 'cloth');
const isBig = (d: UnitDef): boolean => d.role === 'giant' || d.role === 'champion';

export class Impacts {
  private readonly at: Point = { x: 0, y: 0 };
  private readonly tag: Point = { x: 0, y: 0 };

  constructor(private readonly c: Fx, private readonly shots: Shots) {}

  /* ───────── Coup reçu ───────── */

  hit(e: Ev<'hit'>): void {
    const { c, at } = this;
    const shot = this.shots.take(e.dst, e.fx);
    const t = e.dstKind === 1 ? c.tracks.get(e.dst) : undefined;
    if (!c.seen(e.x)) return;
    const h = t?.height ?? 120;
    const unit = e.dstKind === 1 && c.spot(e.dst, between(0.4, 0.62), at);
    if (unit) at.x -= e.dir * (t?.def.radius ?? 20) * 0.5;
    else {
      at.x = e.x + wide(8);
      at.y = groundY(e.y) - e.z;
    }
    const floor = groundY(e.y);
    const share = t ? e.dmg / t.unit.maxHp : 0.06;
    const ticking = e.src < 0 && !shot && !e.crit ? TICKING[e.fx] : undefined;
    // Le chiffre reste accroché au-dessus de la tête ; l'étoile, elle, éclate là où le coup porte.
    const tag = this.tag;
    if (!unit || !c.spot(e.dst, 1, tag)) {
      tag.x = e.x;
      tag.y = at.y - 40;
    }
    this.count(e, tag.x, tag.y, share, ticking);
    if (ticking) {
      this.tick(ticking, at, floor);
      return;
    }
    if (shot && !e.lethal && unit) this.shots.stick(shot, e.dst);

    // Violence visible, 0..1,2 : ce que la victime perd, l'efficacité du type de dégâts, le critique, la mort.
    c.stir();
    const force = clamp(0.24 + 1.25 * share + 0.14 * e.eff + (e.crit ? lerp(0.32, 0.12, c.busy) : 0) + (e.lethal ? 0.2 : 0), 0.14, 1.2);
    const width = lerp(46, 114, force) * clamp(Math.sqrt(h / 120), 0.85, 1.6) * lerp(1, 0.52 + 0.48 * Math.min(1, force), c.busy);
    this.mark(LOOKS[e.fx].impact, at, floor, width, force, e, t);
    if (e.crit) this.crit(at, floor, width, share, e.dir);
    else if (e.eff > 0) spikes(c, 2 + c.few(4), at.x, at.y, width * 0.4, width * 0.42, TINT.gold);
    this.shout(e, at.x, at.y - h * 0.5, share, t);
  }

  /** Étiquette de dégâts, regroupée par cible. */
  private count(e: Ev<'hit'>, x: number, y: number, share: number, ticking: Tally | undefined): void {
    const { c } = this;
    if (!c.settings.damageNumbers) return;
    const kind: Tally = ticking ?? (e.crit ? 'crit' : e.eff > 0 ? 'strong' : e.eff < 0 ? 'weak' : 'hit');
    const key = e.dstKind * 1e7 + e.dst + (ticking ? 0.5 : 0);
    // Le poison et le feu grignotent : de petites étiquettes, qui ne prennent pas la place des vrais coups.
    const big = (e.dstKind === 1 ? share : 0.12) * (ticking ? 0.35 : 1);
    c.numbers.add(key, kind, e.dmg, x, y - 15 * c.legible, big);
  }

  private tick(kind: Tally, at: Point, floor: number): void {
    const { c } = this;
    if (c.few(2) === 0) return;
    if (kind === 'burn') {
      const b = c.bits.add('pop', c.sheets.piece[maybe(0.5) ? 'tongueA' : 'tongueB'], at.x + wide(12), at.y + 10, 0.24);
      b.rot = -1.57 + wide(0.3);
      b.size = between(0.28, 0.42);
      b.vy = -70;
      b.pop = 0.08;
    } else if (kind === 'poison') this.bubble(at.x + wide(14), at.y + wide(16));
    else if (c.settings.gore > 0) scraps(c, 2, at.x, at.y, floor, { tints: [this.blood()], speed: 170, size: 0.55, rest: 4 });
  }

  bubble(x: number, y: number, tint: number = TINT.lime): void {
    const b = this.c.bits.add('pop', this.c.sheets.piece.bubble, x, y, between(0.4, 0.75));
    b.vy = -between(40, 90);
    b.vx = wide(20);
    b.size = between(0.5, 1.05);
    b.tint = tint;
    b.pop = 0.1;
    b.out = 0.07;
  }

  /** Couleur des confettis de blessure : rouges, ou d'encre selon le réglage. */
  private blood(): number {
    return this.c.settings.gore === 1 ? TINT.ink : pick([TINT.red, TINT.blood, 0xe8574a]);
  }

  /** Dessine la marque propre à l'arme. */
  private mark(impact: Impact, at: Point, floor: number, w: number, force: number, e: Ev<'hit'>, t: Track | undefined): void {
    const { c } = this;
    const { x, y } = at;
    const { dir } = e;
    const { piece, sheet } = c.sheets;
    // Un coup mal choisi fait une petite étoile de carton gris : on comprend sans lire le chiffre.
    const weak = e.eff < 0 && !e.crit;
    const hot = (k: number, life = 0.19): void => {
      const cell = weak ? piece.popWeak : star(c, e.eff > 0 || force > 0.7 ? 'loud' : 'plain');
      clap(c, cell, x, y, w * k * (weak ? 0.72 : 1), life);
    };
    const chips = (n: number): void => {
      const matter = t ? matterOf(t.def) : 'card';
      if (matter === 'cloth') {
        if (c.settings.gore > 0) scraps(c, c.few(n), x, y, floor, { tints: [this.blood()], dir, speed: 330, size: 0.6 });
      } else debris(c, c.few(n * 0.6), x, y, floor, matter, { power: 0.6, dir, size: 0.42, rest: 2 });
    };
    switch (impact) {
      case 'slash':
      case 'whip': {
        const b = c.bits.add('pop', sheet.fx_slash[impact === 'whip' ? 6 : pick([0, 1, 2, 3, 4, 5, 7])]!, x - dir * w * 0.2, y, 0.17).fit(w * (weak ? 1 : 1.45));
        b.dir = dir;
        b.rot = between(-0.8, 0.1);
        b.spin = 6.5;
        b.pop = 0.06;
        b.out = 0.07;
        hot(0.56, 0.15);
        if (!weak) chips(3);
        return;
      }
      case 'claw': {
        const b = clap(c, piece.scratch, x, y, w * 1.12, 0.2);
        b.dir = dir;
        b.rot = wide(0.35);
        b.jig = 0.03;
        if (!weak) chips(3);
        return;
      }
      case 'bite': {
        for (const s of [-1, 1]) {
          const b = c.bits.add('pop', piece.jaw, x, y + s * w * 0.52, 0.2).fit(w * 1.08);
          b.sy = -s;
          b.dir = dir;
          b.gy = -s * w * 0.5;
          b.glide = 0.06;
          b.out = 0.06;
        }
        clap(c, weak ? piece.popWeak : star(c, 'plain'), x, y, w * 0.66, 0.15).delay = 0.045;
        if (!weak) chips(2);
        return;
      }
      case 'smash':
        hot(1.14, 0.21);
        dust(c, c.few(3), x, floor, { spread: 110, size: 0.4 });
        if (!weak) {
          spikes(c, c.few(4), x, y, w * 0.45, w * 0.4, TINT.cream);
          chips(2);
        }
        return;
      case 'thrust': {
        const b = clap(c, weak ? piece.popWeak : sheet.fx_impact[5]!, x + dir * w * 0.12, y, w * 1.2, 0.16);
        b.rot = 0;
        b.sy = 0.55;
        spikes(c, 1 + c.few(2), x, y, w * 0.2, w * 0.75, TINT.cream, { dir, spread: 0.35 });
        if (!weak) chips(2);
        return;
      }
      case 'grind': {
        const b = clap(c, weak ? piece.popWeak : star(c, 'plain'), x, y, w * 0.74, 0.17);
        b.jig = 0.9;
        sparks(c, 1 + c.few(4), x, y, floor, -dir as 1 | -1, TINT.orange, 430);
        return;
      }
      case 'stomp':
        hot(0.8);
        dust(c, 1 + c.few(3), x, floor, { spread: 130, size: 0.46 });
        return;
      case 'prick': {
        const b = clap(c, weak ? piece.popWeak : sheet.fx_impact[5]!, x, y, w * 0.72, 0.15);
        b.rot = wide(0.4);
        if (!weak) chips(2);
        return;
      }
      case 'bullet':
        hot(0.72, 0.14);
        sparks(c, c.few(2), x, y, floor, -dir as 1 | -1, TINT.gold, 380);
        if (!weak) chips(2);
        return;
      case 'blast':
        // L'explosion a son propre événement : ici, seulement ce qu'elle arrache.
        hot(0.6, 0.15);
        chips(2);
        return;
      case 'fire': {
        hot(0.6, 0.16);
        for (let i = 0; i < 1 + c.few(2); i++) {
          const b = c.bits.add('pop', i % 2 ? piece.tongueA : piece.tongueB, x + wide(16), y + 14, 0.28);
          b.rot = -1.57 + wide(0.5);
          b.size = between(0.34, 0.55);
          b.vy = -90;
          b.pop = 0.08;
        }
        return;
      }
      case 'laser':
        clap(c, weak ? piece.popWeak : piece.popCyan2, x, y, w * 0.82, 0.16);
        sparkle(c, 1 + c.few(3), x, y, w * 0.3, TINT.cyan, { speed: 260 });
        return;
      case 'plasma':
        clap(c, weak ? piece.popWeak : piece.popCyan, x, y, w, 0.19);
        ring(c, x, y, w * 0.25, w * 0.62, 0.18, TINT.cyan, { layer: 'pop' });
        return;
      case 'zap':
        if (weak) clap(c, piece.popWeak, x, y, w * 0.7, 0.16);
        else zap(c, x, y, w * 0.46, 1 + c.few(2));
        return;
      case 'goo': {
        const b = clap(c, piece.splat, x, y, w * (weak ? 0.66 : 0.95), 0.26);
        b.jig = 0.05;
        drops(c, 1 + c.few(3), x, y, floor, 300);
        return;
      }
      case 'soul': {
        clap(c, weak ? piece.popWeak : piece.popSoul, x, y, w * 0.9, 0.2);
        if (c.few(2) > 0) this.ghost(x, y, 34);
        return;
      }
      case 'holy':
        clap(c, piece.rays, x, y, w * 1.5, 0.2, 'air').tint = TINT.gold;
        clap(c, weak ? piece.popWeak : piece.popGold, x, y, w * 0.95, 0.2);
        return;
      default:
        hot(1);
        if (!weak) chips(2);
    }
  }

  /** Petite âme qui s'envole en ondulant. */
  ghost(x: number, y: number, size: number, delay = 0): void {
    const b = this.c.bits.add('pop', this.c.sheets.sheet.fx_magic[6]!, x, y, between(0.6, 0.9)).fit(size);
    b.vy = -between(70, 120);
    b.vx = wide(26);
    b.rot = wide(0.25);
    b.jig = 0.12;
    b.pop = 0.12;
    b.out = b.life * 0.5;
    b.exit = 'fade';
    b.delay = delay;
  }

  /** Critique : une seconde étoile derrière la première, des traits de force, une secousse si le coup fait vraiment mal. */
  private crit(at: Point, floor: number, w: number, share: number, dir: 1 | -1): void {
    const { c } = this;
    const b = clap(c, star(c, 'loud'), at.x, at.y, w * lerp(1.45, 1.25, c.busy), 0.25, 'air');
    b.jig = 0.08;
    if (c.busy < 0.6) clap(c, c.sheets.piece.rays, at.x, at.y, w * 2.2, 0.15, 'air').tint = 0xffe9a8;
    spikes(c, 4 + c.few(6), at.x, at.y, w * 0.6, w * 0.62, TINT.gold, { life: 0.2 });
    scraps(c, c.few(4), at.x, at.y, floor, { tints: [TINT.gold, TINT.orange, TINT.cream], dir, speed: 520, size: 0.6, rest: 2 });
    if (share > 0.1) c.shake(clamp(0.1 + share * 0.5, 0.1, 0.32), at.x);
  }

  /** Un mot, si le souffleur juge que le coup le mérite. */
  private shout(e: Ev<'hit'>, x: number, y: number, share: number, t: Track | undefined): void {
    const { c } = this;
    const src = c.tracks.get(e.src);
    const boss = (src && isBig(src.def) ? 0.5 : 0) + (t && isBig(t.def) ? 0.2 : 0);
    // La pancarte passe au-dessus des étiquettes, qui peuvent occuper deux étages.
    if (e.crit) c.words.say('crit', x, y - 34 - 38 * c.legible, 1.9 + share + boss, e.dir);
    const weight = (e.lethal ? 1.5 : 0.25) + Math.min(1.1, share * 2.2) + (e.eff > 0 ? 0.35 : e.eff < 0 ? -0.5 : 0) + boss;
    // Une victime qui a mal le dit parfois elle-même.
    const noise = LOOKS[e.fx].noise;
    c.words.say(share > 0.2 && !e.lethal && maybe(0.16) && t && matterOf(t.def) === 'cloth' ? 'ouille' : noise, x, y - 34, weight, e.dir);
  }

  /* ───────── Coup évité ───────── */

  dodge(e: Ev<'dodge'>): void {
    const { c, at } = this;
    this.shots.overshoot(e.dst);
    if (!c.seen(e.x) || !c.spot(e.dst, 0.5, at)) return;
    const h = c.tracks.get(e.dst)?.height ?? 120;
    for (let i = 0; i < 2 + c.few(2); i++) {
      const b = c.bits.add('air', c.sheets.piece.strip, at.x + wide(22), at.y + (i - 1.5) * h * 0.17, 0.2);
      b.vx = wide(1) > 0 ? 210 : -210;
      b.drag = 6;
      b.sx = 1.5;
      b.tint = TINT.cream;
      b.out = 0.15;
    }
    dust(c, c.few(2), at.x, groundY(e.y), { size: 0.34 });
    c.words.say('dodge', at.x, at.y - h * 0.62 - 20, 0.95);
  }

  /** Deux lames se croisent dans une étoile. */
  parry(e: Ev<'parry'>): void {
    const { c, at } = this;
    if (!c.seen(e.x) || !c.spot(e.dst, 0.55, at)) return;
    const t = c.tracks.get(e.dst);
    const dir = t?.unit.face ?? 1;
    const x = at.x + dir * (t?.def.radius ?? 22) * 0.9;
    const { y } = at;
    clap(c, star(c, 'plain'), x, y, 74, 0.2).delay = 0.04;
    clap(c, c.sheets.piece.rays, x, y, 120, 0.14, 'air').delay = 0.04;
    for (const s of [1, -1] as const) {
      const b = c.bits.add('pop', c.sheets.piece.blade, x - s * 44, y + 30, 0.34);
      b.dir = s;
      b.rot = -0.78;
      b.size = 0.74;
      b.gx = s * 44;
      b.gy = -30;
      b.glide = 0.07;
      b.out = 0.09;
      b.exit = 'fade';
    }
    sparks(c, 1 + c.few(3), x, y, groundY(e.y), dir, TINT.gold, 420);
    c.words.say('parry', x, y - (t?.height ?? 120) * 0.62 - 22, 1.35, dir);
  }

  /* ───────── Mort ───────── */

  death(e: Ev<'death'>): void {
    const { c } = this;
    if (!c.seen(e.x, 300)) return;
    const def = c.tracks.get(e.unit)?.def ?? getUnit(e.def);
    const h = c.tracks.get(e.unit)?.height ?? 120 * def.look.scale;
    const floor = groundY(e.y);
    const y = floor - e.z - h * 0.45;
    // Invocation arrivée au bout de son temps : elle se dissipe, personne ne l'a tuée.
    if (e.killer < 0 && e.type === 'energy' && e.fx === 'soul' && e.power === 0) {
      volutes(c, 1 + c.few(1), e.x, y, h * 0.3, { from: 4, up: 40 });
      this.ghost(e.x, y, h * 0.34);
      return;
    }
    const size = clamp(h / 120, 0.7, 2.6);
    const matter = matterOf(def);
    const rage = clamp(e.power / 2.2, 0, 1);
    const { dir } = e;
    if (matter === 'cloth') this.confetti(e.x, y, floor, dir, size, rage + (e.crit ? 0.2 : 0));
    else if (matter === 'metal') {
      debris(c, 1 + c.few(2 + 3 * rage + 2 * size), e.x, y, floor, 'metal', { dir, power: 0.8 + 0.4 * rage, size: 0.5 * Math.sqrt(size) });
      sparks(c, c.few(4), e.x, y, floor, dir, TINT.orange);
      scraps(c, c.few(4), e.x, y, floor, { tints: [TINT.steel, TINT.ink, TINT.grey], dir, speed: 380 });
      if (size > 1) decal(c, 'oil', e.x + dir * 14, floor, 90 * size, 7);
    } else {
      debris(c, 1 + c.few(1 + 2 * rage + size), e.x, y, floor, 'bone', { dir, power: 0.8 + 0.4 * rage, size: 0.5 * Math.sqrt(size) });
      scraps(c, c.few(5), e.x, y, floor, { tints: [TINT.bone, TINT.ghost, 0xcfc4a8], dir, speed: 360 });
      this.ghost(e.x, y, 34 * Math.sqrt(size), 0.12);
    }
    // Le pantin perd aussi des bouts de carton. Pas de sa couleur quand le sang est coupé : du tissu rouge y ressemblerait trop.
    scraps(c, 1 + c.few(2 + 3 * rage), e.x, y, floor, { tints: [TINT.kraft, TINT.sand, c.settings.gore === 2 ? c.color(e.owner) : TINT.cream], dir, speed: 330 });
    dust(c, 1 + c.few(2), e.x, floor, { spread: 90 * size, size: 0.4 * Math.sqrt(size) });
    if (e.type === 'explosive') volutes(c, c.few(2), e.x, y, h * 0.34, { from: 3, up: 60 });
    else if (e.type === 'energy') {
      crackle(c, c.few(2), e.x, y, h * 0.3);
      sparkle(c, c.few(4), e.x, y, h * 0.34, e.fx === 'soul' ? TINT.ghost : TINT.cyan, { up: 70 });
    }
    // Une fois de temps en temps, une chaussure ou une dent s'envole.
    if (rage > 0.35 && maybe(0.28)) debris(c, 1, e.x, y - h * 0.3, floor, 'odd', { dir, power: 1.15, size: 0.62, rest: 7 });
    if (isBig(def)) this.fall(e, def, y, floor, h);
  }

  /** « Sang » : gerbe de confettis rouges, ou d'encre. Rien si le joueur n'en veut pas. */
  private confetti(x: number, y: number, floor: number, dir: 1 | -1, size: number, rage: number): void {
    const { c } = this;
    const { gore } = c.settings;
    if (gore === 0) return;
    const i = clamp(Math.round(1 + rage * 6 + (size - 1) * 3 + wide(1)), 0, 11);
    const b = c.bits.add('pop', c.sheets.sheet.fx_confetti[i]!, x, y, 0.3);
    b.dir = dir;
    b.rot = -0.22 + wide(0.28);
    b.size = Math.sqrt(size);
    b.pop = 0.07;
    b.vx = dir * 130;
    b.drag = 5;
    b.out = 0.13;
    if (gore === 1) b.tint = 0x3a2c4c;
    const tints = gore === 1 ? [TINT.ink, 0x3d2f52] : [TINT.red, TINT.blood, 0xe8574a];
    scraps(c, 3 + c.few(4 + 7 * rage + 2 * size), x, y, floor, { tints, dir, speed: 400 + 200 * rage, spread: 0.85, rest: 9 });
  }

  /** Chute d'un géant ou d'un champion : le combat retient son souffle. */
  private fall(e: Ev<'death'>, def: UnitDef, y: number, floor: number, h: number): void {
    const { c } = this;
    // Grande étoile, mais brève : la marionnette qui s'effondre doit se voir.
    clap(c, c.sheets.piece.rays, e.x, y, h * 2.6, 0.3, 'air').tint = 0xffe9a8;
    clap(c, star(c, 'loud'), e.x, y, h * 1.15, 0.26, 'air');
    ring(c, e.x, floor, h * 0.4, h * 1.7, 0.42, TINT.cream, { flat: true });
    dust(c, 4 + c.few(8), e.x, floor, { spread: h * 1.6, up: 130, size: 0.9 });
    volutes(c, 1 + c.few(3), e.x, y, h * 0.4, { delay: 0.12, from: 2 });
    debris(c, 2 + c.few(6), e.x, y, floor, matterOf(def), { power: 1.3, size: 0.8, rest: 9 });
    decal(c, 'cracks', e.x, floor, h * 1.5, 12);
    c.words.say('ko', e.x, y - h * 0.5, 3.4, e.dir);
    c.shake(def.role === 'giant' ? 0.5 : 0.36, e.x);
    c.slowmo(0.28, def.role === 'giant' ? 460 : 380, e.x);
  }

  /* ───────── Sauvetages et niveaux ───────── */

  level(e: Ev<'level'>): void {
    const { c, at } = this;
    if (!c.seen(e.x, 60) || !c.spot(e.unit, 0.5, at)) return;
    const h = c.tracks.get(e.unit)?.height ?? 120;
    const r = clap(c, c.sheets.piece.rays, at.x, at.y, h * 2, 0.5, 'air');
    r.tint = TINT.gold;
    r.spin = 0.8;
    r.jig = 0;
    r.follow = -1;
    ring(c, at.x, at.y + h * 0.5, 18, h * 0.62, 0.36, TINT.gold, { flat: true });
    for (let i = 0; i < Math.min(5, e.level); i++) {
      const s = rise(c, c.sheets.piece.star5, at.x + (i - (e.level - 1) / 2) * 22, at.y - h * 0.5, 26, { life: 0.85, up: 72, tint: TINT.gold, delay: i * 0.05, tilt: 0.3 });
      s.spin = wide(1.2);
    }
    sparkle(c, 2 + c.few(5), at.x, at.y, h * 0.4, TINT.gold, { up: 120 });
    c.words.say('level', at.x, at.y - h * 0.62 - 30, 1.5);
  }
}
