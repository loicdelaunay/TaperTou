import { POSE } from '../../app/assets';
import type { DamageType, SkillId, Unit, UnitDef } from '../../sim/types';
import { type Antic, anticsFor, playAntic } from './antics';
import { clamp, dice, mix, overshoot, ramp } from './random';
import { type Gesture, gestureOf, skillGesture, type Style, type Traits, traitsOf } from './traits';

/**
 * Le marionnettiste : transforme l'état d'une unité (20 fois par seconde) en une posture de feuille de papier, à chaque image.
 * Aucun dessin ici, et aucun effet de bord : on peut le tester image par image.
 *
 * Les couches s'additionnent (marche, repos, armé, coup, réactions) et chacune revient d'elle-même à zéro : passer d'une action
 * à l'autre ne fait donc jamais de saut. Seul le changement de dessin est franc, comme quand on échange deux figurines.
 */

/** Posture. Longueurs en px-monde, angles en radians, « avant » = là où regarde la figure, y vers le haut. */
export interface Stance {
  /** Dessin affiché (voir POSE). */
  frame: number;
  x: number;
  y: number;
  /** Bascule de la feuille entière vers l'avant, autour d'un pivot (fractions de demi-largeur et de hauteur). */
  rot: number;
  px: number;
  py: number;
  /** Inclinaison dès les pieds, puis courbure vers le sommet. */
  lean: number;
  bend: number;
  /** Cambrure : le haut de la feuille vient vers le spectateur (+) ou part vers le fond (-). */
  bow: number;
  /** Angle autour de la baguette : 0 regarde à droite, π à gauche. curl : un bord de la feuille traîne derrière l'autre. */
  turn: number;
  curl: number;
  sx: number;
  sy: number;
  /** Charnière au sol : 0 debout, -π/2 couchée vers le fond. */
  fold: number;
  /** Plis en accordéon, 0..1. */
  pleat: number;
  wave: number;
  waveAt: number;
}

export const stance = (): Stance => ({
  frame: 0, x: 0, y: 0, rot: 0, px: 0, py: 0, lean: 0, bend: 0, bow: 0, turn: 0, curl: 0, sx: 1, sy: 1, fold: 0, pleat: 0, wave: 0, waveAt: 0,
});

export function rest(s: Stance): void {
  s.frame = s.x = s.y = s.rot = s.px = s.py = s.lean = s.bend = s.bow = s.turn = s.curl = s.fold = s.pleat = s.wave = s.waveAt = 0;
  s.sx = s.sy = 1;
}

const TAU = Math.PI * 2;
const LEAP = 2.8;
/** Demi-épaisseur d'un corps couché, en fraction de sa hauteur : de quoi le poser sur le plancher et non dedans. */
export const LYING = 0.16;
const TICK = 0.05;

/** Ressort amorti : la feuille tremble puis se calme. */
export class Spring {
  x = 0;
  v = 0;
  constructor(private readonly k: number, private readonly c: number) {}
  step(dt: number): void {
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.v += (-this.k * this.x - this.c * this.v) * h;
      this.x += this.v * h;
    }
  }
}

/** Écarts à la position de repos : x et y en fraction de la hauteur du corps. */
interface Key {
  x: number;
  y: number;
  lean: number;
  bend: number;
  bow: number;
  sx: number;
  sy: number;
}

/** Pour chaque geste : la prise d'élan, tenue jusqu'au bout, et l'extension à l'instant de l'impact. */
const KEYS: Record<Style, { ready: Key; blow: Key }> = {
  swing: {
    ready: { x: -0.07, y: 0, lean: -0.17, bend: -0.2, bow: -0.16, sx: 0.02, sy: -0.045 },
    blow: { x: 0.17, y: 0, lean: 0.17, bend: 0.2, bow: 0.16, sx: 0.13, sy: -0.06 },
  },
  slam: {
    ready: { x: -0.05, y: 0.035, lean: -0.13, bend: -0.2, bow: -0.3, sx: -0.05, sy: 0.09 },
    blow: { x: 0.12, y: 0, lean: 0.17, bend: 0.24, bow: 0.18, sx: 0.13, sy: -0.11 },
  },
  throw: {
    ready: { x: -0.07, y: 0, lean: -0.18, bend: -0.16, bow: -0.18, sx: 0, sy: -0.03 },
    blow: { x: 0.08, y: 0.01, lean: 0.15, bend: 0.17, bow: 0.12, sx: 0.07, sy: -0.02 },
  },
  shoot: {
    ready: { x: -0.012, y: 0, lean: -0.02, bend: 0, bow: 0.05, sx: 0.01, sy: -0.03 },
    blow: { x: -0.07, y: 0.008, lean: -0.11, bend: -0.11, bow: -0.18, sx: -0.05, sy: 0.01 },
  },
  spray: {
    ready: { x: -0.03, y: 0, lean: -0.08, bend: -0.05, bow: -0.1, sx: 0, sy: -0.04 },
    blow: { x: 0.02, y: 0, lean: -0.03, bend: 0.03, bow: 0.05, sx: 0.05, sy: -0.03 },
  },
  cheer: {
    ready: { x: 0, y: 0.03, lean: -0.05, bend: -0.05, bow: -0.22, sx: -0.05, sy: 0.07 },
    blow: { x: 0.02, y: 0.03, lean: 0.03, bend: 0, bow: 0.14, sx: 0.1, sy: 0.09 },
  },
};

/** Coup en cours : t secondes depuis l'instant où il est parti. */
interface Blow {
  style: Style;
  gain: number;
  frame: number;
  t: number;
  /** L'extension est tenue jusqu'à `held`, puis la figure revient en garde en `len`. */
  held: number;
  len: number;
}

/** États visibles sur le papier lui-même. Les autres sont habillés par la couche d'effets. */
export interface Mood {
  slow: number;
  poison: boolean;
  burn: boolean;
  invuln: boolean;
  evade: boolean;
  fear: boolean;
  /** Machine empoisonnée : elle ne perd pas de vie, elle rouille. */
  rust: boolean;
}

export class Puppeteer {
  readonly tr: Traits;
  readonly out: Stance = stance();
  readonly mood: Mood = { slow: 0, poison: false, burn: false, invuln: false, evade: false, fear: false, rust: false };
  /** Éclat blanc du papier frappé, 0..1. */
  flash = 0;
  /** Étourdissement affiché, 0..1. */
  dizzy = 0;
  /** Fil de la relève : 0 = aucun, 1 = tendu ; puis il file vers les cintres (thread < 0). */
  thread = 0;
  /** Choc au sol à transmettre au voisinage, et poussière demandée. La vue les lit et les remet à zéro. */
  thud = 0;
  puff = 0;
  /** true quand il faut redessiner même si le temps est arrêté. */
  dirty = true;

  private readonly rnd: () => number;
  private readonly tempo: number;
  private readonly amp: number;
  private readonly main: Gesture;
  private readonly antics: readonly Antic[];
  private readonly pace: number;

  private time: number;
  private act: Unit['act'] = 'idle';
  private actT = 0;
  private actDur = 0;
  private weapon: 0 | 1 = 0;
  private skill: SkillId | null = null;
  private started = false;

  /** Horloge des ticks : durée mesurée d'un tick, pour rester lisse quelle que soit la vitesse de partie. */
  private tick = TICK;
  private since = 0;
  private spent = 0;
  private ticks = 0;

  private face: 1 | -1 = 1;
  private turnFrom = 0;
  private turnTo = 0;
  private turnT = 1;
  private freeze = 0;

  private cyc: number;
  private going = 0;
  /** Vitesse à reculons (tireur qui garde ses distances, coup encaissé en marchant), en px par seconde de partie. */
  private ux = 0;
  private backing = 0;
  private lastSpeed = 0;
  private second = false;
  private planned: Gesture & { frame: number };
  private blow: Blow | null = null;
  private burst = 0;
  private hurt = 0;
  private lastHurt = 9;
  private tense = 0;
  private busy = false;

  private z = 0;
  private z0 = 0;
  private z1 = 0;
  private vz = 0;
  private vx = 0;
  private hopY = 0;
  private hopV = 0;

  private intro: 'none' | 'pop' | 'string' = 'none';
  private introT = 0;
  private introLen = 0;
  private blink = 1;

  /** Rassemblée devant la porte, en attendant que la bande soit au complet ; puis secondes avant son petit bond de départ. */
  private waiting = false;
  private cheer = 0;
  /** Secondes pendant lesquelles elle garde les bras en l'air. */
  private hurrah = 0;
  private antic: Antic | null = null;
  private anticT = 0;
  private restT = 0;
  private nextAntic: number;

  private readonly wob: Spring;
  private readonly bow: Spring;
  private readonly squash: Spring;

  constructor(private readonly def: UnitDef, seed: number, gentle = false) {
    this.tr = traitsOf(def);
    const rnd = (this.rnd = dice(seed * 7919 + 13));
    const slack = mix(1, 0.62, this.tr.heft);
    this.tempo = 0.88 + rnd() * 0.26;
    this.amp = (0.8 + rnd() * 0.45) * (gentle ? 0.4 : 1);
    this.time = rnd() * 60;
    this.cyc = rnd() * 2;
    this.nextAntic = 2.5 + rnd() * 9;
    this.main = gestureOf(def, def.weapon);
    this.planned = { ...this.main, frame: POSE.strike };
    this.antics = anticsFor(this.tr);
    this.pace = def.speed;
    this.wob = new Spring(330 * slack * slack, 9 * slack);
    this.bow = new Spring(420 * slack * slack, 11 * slack);
    this.squash = new Spring(520 * slack * slack, 15 * slack);
  }

  /** Sens affiché : 1 à droite, -1 à gauche, et tout ce qu'il y a entre les deux pendant le demi-tour. */
  get facing(): number {
    return Math.cos(this.out.turn);
  }
  /** Côté vers lequel elle se tourne : 1 à droite, -1 à gauche. */
  get way(): 1 | -1 {
    return this.face;
  }
  get height(): number {
    return this.tr.lift;
  }

  /* ───────────────────────── Lecture de l'état ───────────────────────── */

  sync(u: Unit): void {
    if (!this.started) this.enter(u);
    else if (u.act !== this.act || u.actT < this.actT) this.change(u);
    this.act = u.act;
    this.actT = u.actT;
    this.actDur = u.actDur;
    this.weapon = u.weapon;
    this.skill = this.skillOf(u.skill);
    this.busy = u.tk !== 0 || u.calm < 90;
    // La bande s'ébranle : tout le monde saute en l'air, presque ensemble.
    if (this.waiting && !u.muster && !this.busy) this.cheer = 0.02 + this.rnd() * 0.2;
    this.waiting = u.muster === true;
    const away = u.act === 'walk' ? ((this.ux - u.x) * u.face) / TICK : 0;
    this.backing += (clamp(away, 0, 400) - this.backing) * 0.5;
    this.ux = u.x;
    this.z0 = this.z1;
    this.z1 = u.z;
    this.vz = u.vz;
    this.vx = u.vx;
    if (u.face !== this.face) {
      this.face = u.face;
      this.turnFrom = this.turnAngle();
      this.turnTo = u.face > 0 ? 0 : Math.PI;
      this.turnT = 0;
    }
    this.since = 0;
    this.ticks++;
    this.read(u);
  }

  private skillOf(i: number): SkillId | null {
    return i < 0 ? null : ((this.def.skills[i] ?? this.def.technique)?.id ?? null);
  }

  private read(u: Unit): void {
    const m = this.mood;
    m.slow = 0;
    m.poison = m.burn = m.invuln = m.evade = m.fear = m.rust = false;
    for (const { k, p } of u.fx) {
      if (k === 'slow') m.slow = Math.max(m.slow, p);
      else if (k === 'sunder') m.rust = this.tr.mech;
      else if (k === 'poison' || k === 'burn' || k === 'invuln' || k === 'evade' || k === 'fear') m[k] = true;
    }
  }

  private enter(u: Unit): void {
    this.started = true;
    this.ux = u.x;
    this.face = u.face;
    this.turnFrom = this.turnTo = u.face > 0 ? 0 : Math.PI;
    this.z = this.z0 = this.z1 = u.z;
    if (u.actT > 2) return; // déjà en scène : reconnexion, retour de caméra
    if (u.act === 'spawn' || (u.act === 'rise' && !this.tr.undead)) this.open('pop', Math.max(0.62, u.actDur * TICK) * mix(1, 1.8, this.tr.heft));
    else if (u.act === 'rise') this.open('string', Math.max(0.5, u.actDur * TICK));
  }

  private open(intro: 'pop' | 'string', len: number): void {
    this.intro = intro;
    this.introT = 0;
    this.introLen = len;
  }

  private change(u: Unit): void {
    const cut = u.act === 'stun';
    const late = this.actT + 2 >= this.actDur;
    this.dirty = true;
    if (this.act === 'windup' && !cut && late) this.strike(this.planned.style, this.planned.gain, this.planned.frame);
    else if (this.act === 'cast' && !cut && this.skill) this.land(this.skill);
    else if (this.act === 'dash' && !cut) this.arrive();
    if (u.act === 'windup') this.plan(u.weapon);
    if (u.act === 'rise') this.open('string', Math.max(0.5, u.actDur * TICK));
  }

  /** Choisit le coup suivant : les deux dessins de frappe alternent, comme un enchaînement. */
  private plan(weapon: 0 | 1): void {
    this.second = !this.second;
    this.burst = 0;
    if (weapon === 1) this.planned = { style: 'swing', gain: 0.9, frame: POSE.strike2 };
    else {
      const melee = this.def.weapon.kind === 'melee' || this.def.weapon.kind === 'cone';
      this.planned = { ...this.main, frame: melee && this.second ? POSE.strike2 : POSE.strike };
    }
  }

  private strike(style: Style, gain: number, frame: number): void {
    const { heft, flex } = this.tr;
    const len = (style === 'shoot' ? 0.34 : 0.42) * mix(1, 1.6, heft);
    this.blow = { style, gain, frame, t: 0, held: len * 0.36, len };
    this.antic = null;
    // Le papier claque : il continuera de trembler une fois le bras revenu.
    const push = KEYS[style].blow;
    this.wob.v += Math.sign(push.lean) * 2.6 * gain * flex * this.face;
    this.bow.v += push.bow * 26 * gain * flex;
    this.squash.v += style === 'slam' ? -1.7 : -0.9 * gain;
    if (style === 'slam') {
      this.thud = Math.max(this.thud, (0.16 + 0.84 * heft) * gain);
      this.puff = Math.max(this.puff, 0.5 + 0.5 * heft);
    }
    this.burst = this.weapon === 0 && this.act === 'windup' ? (this.def.weapon.burst ?? 1) - 1 : 0;
    if (this.burst > 0) this.rattleOff(this.blow);
  }

  /** Une balle de rafale : coup d'épaule bref, avec juste le temps de revenir avant la suivante. */
  private rattleOff(b: Blow): void {
    b.t = 0;
    b.held = 0.012;
    b.len = this.burstGap * 1.35;
    this.wob.v += (this.rnd() - 0.65) * 3.2 * this.face * this.tr.flex;
  }
  private get burstGap(): number {
    return Math.max(0.05, this.def.weapon.burstDelay ?? 0.1) * (this.tick / TICK);
  }

  private land(skill: SkillId): void {
    if (skill === 'blink') {
      this.blink = 0;
      this.strike('swing', 1.3, POSE.strike);
      return;
    }
    const g = skillGesture(skill, this.def);
    this.strike(g.style, g.gain, g.strike ? (g.style === 'swing' && this.second ? POSE.strike2 : POSE.strike) : POSE.cast);
  }

  private arrive(): void {
    const leap = this.skill === 'leap';
    this.strike(leap ? 'slam' : 'swing', 1.4, POSE.strike);
    if (leap) this.thud = Math.max(this.thud, 0.55);
  }

  /* ───────────────────────── Coups reçus ───────────────────────── */

  flinch(dir: 1 | -1, force: number, type: DamageType): void {
    const f = clamp(force);
    const soft = this.tr.flex * mix(1, 0.55, this.tr.heft);
    const front = dir === this.face ? 1 : -1;
    const cap = 15;
    this.wob.v = clamp(this.wob.v + dir * (1.2 + 9.5 * f) * soft, -cap, cap);
    this.bow.v = clamp(this.bow.v + front * (1.5 + 12 * f) * soft, -cap, cap);
    this.squash.v = clamp(this.squash.v - (type === 'blunt' ? 4.5 : 2) * f, -6, 6);
    this.flash = Math.max(this.flash, f < 0.1 ? 0.22 : 0.5 + 0.5 * f);
    // Un gros coup change le dessin, sauf si la figure est en train de frapper : on doit voir partir son coup.
    const striking = (this.blow !== null && this.blow.t < 0.12) || (this.act === 'windup' && this.actT > this.actDur * 0.55);
    if (f > 0.4 && (!striking || f > 0.85) && this.lastHurt > 0.32) {
      this.hurt = (0.13 + 0.17 * f) * mix(1, 1.3, this.tr.heft);
      this.lastHurt = 0;
      this.antic = null;
    }
    this.dirty = true;
  }

  hitstop(ms: number): void {
    this.freeze = Math.max(this.freeze, Math.min(0.2, ms / 1000));
  }

  /** Temps qui reste une fois l'arrêt sur impact écoulé. */
  thaw(dt: number): number {
    const held = Math.min(this.freeze, dt);
    this.freeze -= held;
    return dt - held;
  }

  /** Petit bond causé par le sol qui tremble. */
  jolt(power: number): void {
    if (this.z > 1 || this.hopY > 0 || this.tr.heft > 0.6 || this.tr.lift > 0) return;
    this.hopV = Math.max(this.hopV, 46 + 92 * power);
    this.wob.v += (this.rnd() - 0.5) * 4 * power;
    this.dirty = true;
  }

  /** Montée en grade : la feuille se redresse d'un coup sec. */
  proud(): void {
    this.squash.v += 4.6;
    this.bow.v -= 6;
    this.dirty = true;
  }

  /* ───────────────────────── Une image ───────────────────────── */

  /** Renvoie false quand rien n'a bougé : inutile de redessiner. */
  animate(dt: number, speed: number): boolean {
    const real = clamp(dt, 0, 0.2);
    this.clockwork(real);
    if (this.flash > 0) {
      // L'éclat s'éteint même pendant l'arrêt sur impact, sinon la figure resterait blanche.
      this.flash = Math.max(0, this.flash - real * 8.5);
      this.dirty = true;
    }
    const step = this.thaw(real);
    if (step <= 0 && !this.dirty) return false;
    this.dirty = false;
    this.pose(step, Math.min(900, Math.abs(speed)));
    return true;
  }

  private clockwork(dt: number): void {
    this.since += dt;
    this.spent += dt;
    if (this.ticks >= 4) {
      this.tick = clamp(this.spent / this.ticks, 0.004, 0.25);
      this.spent = 0;
      this.ticks = 0;
    } else if (this.spent > 1.4) this.spent = this.ticks = 0; // pause : on garde la dernière mesure
  }

  /** Avancement dans l'action, en ticks, lissé entre deux lectures de l'état. */
  private progress(): number {
    return Math.min(this.actT + Math.min(1, this.since / this.tick), Math.max(1, this.actDur));
  }

  private turnAngle(): number {
    const t = clamp(this.turnT);
    return mix(this.turnFrom, this.turnTo, t * t * (3 - 2 * t));
  }

  private pose(dt: number, speed: number): void {
    const { out: o, tr } = this;
    rest(o);
    this.time += dt;
    this.lastHurt += dt;
    this.hurt = Math.max(0, this.hurt - dt);
    const ease = (rate: number): number => 1 - Math.exp(-rate * dt);
    this.dizzy += ((this.act === 'stun' ? 1 : 0) - this.dizzy) * ease(12);
    this.tense += ((this.busy ? 1 : 0) - this.tense) * ease(5);

    // Hauteur : bonds, projections, puis petits sauts dus aux secousses du sol.
    // Le bond de la simulation rase le sol ; sur scène, on tire franchement sur le fil.
    const leap = this.act === 'dash' && this.skill === 'leap' ? LEAP : 1;
    const target = mix(this.z0, this.z1, Math.min(1, this.since / this.tick)) * leap;
    const was = this.z;
    this.z += (target - this.z) * ease(45);
    if (was > 4 && this.z <= 4 && this.z1 <= 0 && this.act !== 'dash') this.squash.v -= 3.2;
    if (this.cheer > 0 && (this.cheer -= dt) <= 0 && this.z <= 1 && tr.heft < 0.6 && tr.lift === 0) {
      this.hopV = Math.max(this.hopV, 210 * this.amp);
      this.squash.v += 2.6;
      this.antic = null;
      this.hurrah = 0.34;
    }
    if (this.hopV !== 0 || this.hopY > 0) {
      this.hopY += this.hopV * dt;
      this.hopV -= 900 * dt;
      if (this.hopY <= 0) {
        this.hopY = this.hopV = 0;
        this.squash.v -= 1.1;
      }
    }

    // La feuille a du poids : elle traîne au démarrage et pique du nez à l'arrêt.
    const jerk = clamp(speed - this.lastSpeed, -120, 120);
    this.lastSpeed = speed;
    if (this.act !== 'dash') this.wob.v -= jerk * this.face * 0.0065 * tr.flex;
    this.wob.step(dt);
    this.bow.step(dt);
    this.squash.step(dt);

    this.walk(dt, speed);
    if (this.hurrah > 0) {
      this.hurrah -= dt;
      o.frame = POSE.cast;
    }
    this.breathe();
    this.idle(dt);
    this.windup();
    this.follow(dt);
    if (this.act === 'dash') this.rush();
    if (this.dizzy > 0.02) this.stagger();
    if (this.mood.fear) {
      o.x += Math.sin(this.time * 61) * 1.6;
      o.lean += 0.12;
    }
    if (this.z > 3 && this.act !== 'dash') {
      // Projetée en l'air : les bras ballants, elle bascule avec la trajectoire.
      o.frame = POSE.hurt;
      o.rot -= clamp(this.vz * 0.05, -0.35, 0.45);
      o.py = 0.5;
    }
    if (this.hurt > 0 && this.intro === 'none') o.frame = POSE.hurt;

    if (tr.wide) {
      // Quatre pattes ou quatre roues : elle se cabre ou pique du nez sans décoller du sol.
      o.rot += o.lean * mix(0.55, 0.3, tr.heft);
      o.px = o.rot > 0 ? 0.55 : -0.55;
      o.lean *= 0.25;
      o.bend *= 0.35;
    }
    o.lean *= tr.flex;
    o.bend = o.bend * tr.flex + this.wob.x * Math.sign(Math.cos(this.turnTo)) * 0.8;
    o.lean += this.wob.x * Math.sign(Math.cos(this.turnTo)) * (tr.wide ? 0.15 : 0.3);
    o.bow = clamp(o.bow * tr.flex + this.bow.x, -1.1, 1.1);
    const q = clamp(this.squash.x, -0.3, 0.3);
    o.sy += q;
    o.sx -= q * 0.6;
    o.y += this.z + this.hopY;

    this.turnaround(dt);
    if (this.intro !== 'none') this.entrance(dt);
  }

  /* ── Marche ── */

  private walk(dt: number, speed: number): void {
    const { out: o, tr } = this;
    const walking = this.act === 'walk' || this.act === 'dash';
    const back = walking && this.backing > this.pace * 0.22;
    if (back) speed = (this.backing * TICK) / this.tick;
    // Bloquée par la foule, une troupe en marche piétine au lieu de se figer ; bousculée au repos, elle fait un petit pas.
    const pace = walking ? Math.max(speed, this.pace * 0.3) : this.act === 'spawn' || speed > 26 ? speed : 0;
    this.going += ((pace > 5 ? 1 : 0) - this.going) * (1 - Math.exp(-dt * 12));
    const g = this.going;
    const before = Math.floor(this.cyc);
    // À reculons, les mêmes pas se jouent à l'envers.
    this.cyc += ((back ? -pace : pace) * dt) / (tr.step * (0.9 + 0.2 * this.amp));
    const n = Math.floor(this.cyc);
    const f = this.cyc - n;
    if (n !== before && g > 0.5) this.contact();
    if (tr.gait === 'float') return this.glide(g);
    if (g < 0.03) return;
    if (tr.gait === 'roll') return this.rattle(g, n, f);

    const odd = n % 2 !== 0;
    const near = f < 0.5 ? f : 1 - f;
    // Pas : appui (1 ou 3), passage plus haut (2), appui de l'autre côté.
    if (g > 0.35) o.frame = near > 0.24 ? POSE.walkB : odd === f < 0.5 ? POSE.walkC : POSE.walkA;
    const d = tr.dwell;
    const u = clamp((f - d) / (1 - 2 * d));
    const grip = Math.min(1, speed / Math.max(1, pace));
    // Le pied reste planté pendant l'appui, puis la figure rattrape son retard en l'air : rien ne glisse.
    o.x += tr.step * (u * u * (3 - 2 * u) - f) * g * grip;
    const arc = Math.sin(Math.PI * Math.pow(u, 1 + 0.5 * tr.heft)) * this.amp;
    o.y += tr.hop * arc * g;
    const land = 1 - ramp(near, 0, d + 0.1);
    o.sy += (0.03 * arc - 0.045 * land) * g;
    o.sx += (0.03 * land - 0.015 * arc) * g;
    const side = Math.cos(Math.PI * this.cyc);
    if (tr.gait === 'gallop') {
      // Le cheval se cabre au départ du bond et pique à la réception.
      const pitch = Math.cos(TAU * (f - 0.2));
      o.rot -= tr.sway * pitch * g * this.amp;
      o.py = 0.4;
      o.sx += 0.035 * Math.cos(TAU * f) * g;
      o.bow += 0.1 * pitch * g;
      o.lean += 0.07 * g;
    } else if (tr.gait === 'slither') {
      const reach = Math.cos(TAU * f);
      o.sx += 0.07 * reach * g;
      o.sy -= 0.07 * reach * g;
      o.wave = 0.03 * tr.h * g;
      o.waveAt = this.cyc * Math.PI;
      o.lean += 0.05 * g;
    } else {
      o.lean += (tr.sway * side * this.amp + 0.035) * g;
      o.bend -= tr.sway * 0.55 * Math.sin(Math.PI * this.cyc) * (odd ? -1 : 1) * g;
      o.bow += 0.13 * Math.sin(TAU * f) * g;
      o.curl += 0.16 * side * g;
    }
  }

  private contact(): void {
    const { heft, gait } = this.tr;
    this.squash.v -= gait === 'stomp' ? 0.75 : gait === 'roll' ? 0.2 : 0.55;
    if (gait === 'stomp') {
      this.thud = Math.max(this.thud, 0.12 + 0.3 * heft);
      this.puff = Math.max(this.puff, 0.55);
    } else if (gait === 'gallop') this.puff = Math.max(this.puff, 0.3);
  }

  /** Roues et chenilles : ça vibre, ça passe sur des bosses, ça se cabre un peu. */
  private rattle(g: number, n: number, f: number): void {
    const { out: o, tr } = this;
    const beat = ((n % 4) + 4) % 4;
    if (g > 0.35) o.frame = beat === 0 ? POSE.walkA : beat === 2 ? POSE.walkC : POSE.walkB;
    const bump = beat % 2 ? Math.sin(Math.PI * f) : 0;
    const t = this.time * this.tempo;
    o.y += (Math.abs(Math.sin(t * 27)) * 0.9 + bump * 2.6) * g * mix(1, 1.6, tr.heft);
    o.rot += (Math.sin(t * 19) * 0.006 + Math.sin(this.cyc * 1.7) * 0.016 * this.amp) * g;
    o.lean += Math.sin(t * 23) * 0.012 * g;
    if (f < 0.04 && beat === 2) this.puff = Math.max(this.puff, 0.25);
  }

  /** Suspendue à un fil invisible : elle flotte, s'incline dans le sens du vol, et ne touche jamais le sol. */
  private glide(g: number): void {
    const { out: o, tr } = this;
    const t = this.time * this.tempo;
    if (g > 0.35) o.frame = [POSE.walkA, POSE.walkB, POSE.walkC, POSE.walkB][Math.floor(t * 2.6) & 3]!;
    o.y += tr.lift + Math.sin(t * 2.3) * tr.lift * 0.28 * this.amp;
    o.rot += Math.sin(t * 1.55 + 1) * 0.035 + 0.07 * g;
    o.py = 0.5;
    o.bow += Math.sin(t * 2.3 + 0.8) * 0.1;
    o.curl += Math.sin(t * 1.1) * 0.12;
  }

  /* ── Repos ── */

  private breathe(): void {
    const { out: o, tr } = this;
    const calm = 1 - this.going;
    if (calm < 0.05) return;
    const t = this.time * this.tempo;
    if (tr.engine) {
      o.y += Math.abs(Math.sin(t * 24)) * 0.7 * calm;
      o.rot += Math.sin(t * 17) * 0.003 * calm;
      return;
    }
    const breath = Math.sin(t * mix(2.5, 1.5, tr.heft));
    o.sy += 0.013 * breath * calm * (tr.mech ? 0.4 : 1);
    o.bow += 0.07 * breath * calm;
    o.curl += 0.07 * Math.sin(t * 0.9 + 2) * calm;
    if (tr.gait === 'slither') {
      o.wave += 0.022 * tr.h * calm;
      o.waveAt += t * 2.2 * calm;
    }
    // Au contact de l'ennemi, on sautille en garde comme un boxeur.
    if (this.tense > 0.05 && !tr.wide && tr.heft < 0.6) {
      const guard = Math.abs(Math.sin(t * 5.4));
      o.y += guard * 0.018 * tr.h * this.tense * calm;
      o.lean += (0.03 + 0.03 * Math.sin(t * 2.7)) * this.tense * calm;
    }
  }

  private idle(dt: number): void {
    const free = this.act === 'idle' && !this.busy && !this.blow && this.hurt <= 0 && this.intro === 'none' && this.going < 0.1;
    if (!free) {
      this.antic = null;
      this.restT = 0;
      return;
    }
    // Attendre les autres, c'est long : on s'occupe.
    this.restT += this.waiting ? dt * 2 : dt;
    if (!this.antic && this.restT > this.nextAntic && this.antics.length > 0) {
      this.antic = this.antics[Math.floor(this.rnd() * this.antics.length)]!;
      this.anticT = 0;
    }
    if (!this.antic) return;
    const before = this.anticT;
    this.anticT += dt;
    if (playAntic(this.antic, before, this.anticT, this.out, this.tr.h, this)) {
      this.antic = null;
      this.restT = 0;
      this.nextAntic = 4 + this.rnd() * 10;
    }
  }

  /** Secousse demandée par une facétie (éternuement, sursaut). */
  jerk(wob: number, squash: number): void {
    this.wob.v += wob * this.face;
    this.squash.v += squash;
  }

  /* ── Attaque ── */

  private add(k: Key, a: number, gain: number): void {
    const { out: o, tr } = this;
    const e = a * gain;
    o.x += k.x * tr.h * mix(1, 0.6, tr.heft) * e;
    o.y += k.y * tr.h * e;
    o.lean += k.lean * e;
    o.bend += k.bend * e;
    o.bow += k.bow * e;
    // La déformation ne s'emballe pas : un coup spécial va plus loin, il n'écrase pas deux fois plus.
    const s = a * Math.min(1.15, gain);
    o.sx += k.sx * s;
    o.sy += k.sy * s;
  }

  /** Prise d'élan, tenue ; dans les derniers instants le bras part, pour être en bout de course au tick où le coup porte. */
  private windup(): void {
    const { out: o, tr } = this;
    if (this.act !== 'windup' && this.act !== 'cast') return;
    const casting = this.act === 'cast';
    const whole = Math.max(1, this.actDur) * this.tick;
    const at = this.progress() * this.tick;
    const left = whole - at;
    if (casting && this.skill === 'blink') {
      this.blink = 1 - ramp(at / whole, 0.25, 1);
      o.frame = POSE.cast;
      return;
    }
    const g = casting && this.skill ? skillGesture(this.skill, this.def) : null;
    const style = g ? g.style : this.planned.style;
    const gain = g ? Math.min(1.2, g.gain) : style === 'shoot' ? 1 : this.planned.gain;
    const { ready, blow } = KEYS[style];
    const swing = style === 'shoot' || style === 'spray' || style === 'cheer' ? 0 : Math.min(0.085 * mix(1, 1.5, tr.heft), whole * 0.36);
    const p = clamp(at / Math.max(0.01, whole - swing));
    const a = overshoot(Math.min(1, p / 0.62), 1.1);
    const s = swing > 0 ? clamp(1 - left / swing) : 0;
    o.frame = casting ? POSE.cast : this.weapon === 1 ? POSE.idle : POSE.windup;
    if (s > 0) {
      const e = s * s;
      this.add(ready, a * (1 - e), gain);
      this.add(blow, e, gain);
      if (s > 0.45) o.frame = g ? (g.strike ? POSE.strike : POSE.cast) : this.planned.frame;
      return;
    }
    this.add(ready, a, gain);
    // La tension monte : la feuille vibre de plus en plus.
    const strain = p * p * (casting ? 1.3 : mix(0.7, 1.4, tr.heft));
    o.x += Math.sin(this.time * 74) * 0.0065 * tr.h * strain * (style === 'shoot' ? 0.25 : 1);
    if (casting && this.skill === 'stomp') o.y += tr.h * 0.16 * Math.sin(Math.PI * clamp((at / whole - 0.25) / 0.75));
  }

  /** Après l'impact : l'extension est tenue un instant, dépasse un peu, puis la figure revient en garde. */
  private follow(dt: number): void {
    const b = this.blow;
    if (!b) return;
    const { out: o } = this;
    const over = 1 + 0.16 * Math.sin(Math.PI * clamp(b.t / 0.07)) * (b.style === 'shoot' ? 0.5 : 1);
    this.add(KEYS[b.style].blow, b.t < b.held ? over : 1 - ramp(b.t, b.held, b.len), b.gain);
    if (b.style === 'spray' && b.t < b.len * 0.7) o.x += Math.sin(this.time * 88) * 0.012 * this.tr.h;
    const busy = this.act === 'windup' || this.act === 'cast' || this.act === 'dash';
    if (!busy && (this.burst > 0 || b.t < b.len * 0.68)) o.frame = b.frame;
    b.t += dt;
    if (this.burst > 0 && b.t >= this.burstGap) {
      this.burst--;
      this.rattleOff(b);
      if (this.burst === 0) b.len = 0.3;
    }
    if (b.t >= b.len && this.burst === 0) this.blow = null;
  }

  /** Charge et bond : la feuille s'étire dans le sens de la trajectoire. */
  private rush(): void {
    const { out: o } = this;
    if (this.skill !== 'leap') {
      o.lean += 0.24;
      o.bend += 0.12;
      o.bow += 0.12;
      o.sx += 0.13;
      o.sy -= 0.07;
      if (this.actDur - this.progress() < 1.4) o.frame = POSE.strike;
      return;
    }
    const slope = Math.atan2(this.vz * LEAP * 0.6, Math.max(2, Math.abs(this.vx)));
    const p = clamp(this.progress() / Math.max(1, this.actDur));
    o.frame = p < 0.62 ? POSE.windup : POSE.strike;
    o.rot -= slope * 0.55;
    o.py = 0.45;
    o.sx += 0.1;
    o.sy += 0.05;
    o.bend += mix(-0.24, 0.22, ramp(p, 0.35, 0.9));
    o.x = 0;
  }

  /** Étourdie : elle tourne sur sa baguette comme une pièce qui finit de tomber. */
  private stagger(): void {
    const { out: o, tr } = this;
    const d = this.dizzy;
    const t = this.time * 5.4 * mix(1, 0.6, tr.heft);
    o.lean += Math.sin(t) * 0.15 * d;
    o.bend += Math.sin(t - 0.9) * 0.16 * d;
    o.bow += Math.cos(t) * 0.3 * d;
    o.curl += Math.cos(t * 0.5) * 0.3 * d;
    o.x += Math.sin(t) * 0.02 * tr.h * d;
    if (d > 0.4) o.frame = POSE.hurt;
  }

  /* ── Demi-tour et entrées en scène ── */

  private turnaround(dt: number): void {
    const { out: o, tr } = this;
    if (this.turnT < 1) {
      this.turnT = Math.min(1, this.turnT + dt / mix(0.2, 0.5, tr.heft));
      const swirl = Math.sin(Math.PI * this.turnT);
      const way = Math.sign(this.turnTo - this.turnFrom) || 1;
      o.curl -= way * 0.7 * swirl * tr.flex;
      o.y += swirl * 0.035 * tr.h * (1 - tr.heft);
    }
    o.turn += this.turnAngle();
    // Disparition : la feuille se présente par la tranche, puis se rouvre dans le dos de sa cible.
    if (this.blink < 1) {
      o.turn += (1 - ramp(this.blink, 0, 1)) * Math.PI * 0.5 * (this.turnTo > 1 ? -1 : 1);
      if (this.act !== 'cast') this.blink = Math.min(1, this.blink + dt / 0.16);
    }
    if (this.dizzy > 0.02) o.turn += Math.sin(this.time * 2.9) * 0.55 * this.dizzy;
  }

  private entrance(dt: number): void {
    const { out: o, tr } = this;
    this.introT += dt;
    const p = this.introT / this.introLen;
    if (this.intro === 'pop') {
      // Livre animé : couchée dans la page, elle se dresse, dépasse la verticale, revient. Le haut de la feuille traîne.
      const up = ramp(p, 0.1, 0.52);
      const over = 0.24 * Math.sin(Math.PI * clamp((p - 0.42) / 0.3)) - 0.08 * Math.sin(Math.PI * clamp((p - 0.72) / 0.28));
      o.fold = -(Math.PI / 2) * (1 - up) + over;
      o.bow -= 0.95 * Math.sin(Math.PI * clamp((p - 0.06) / 0.5));
      if (p < 0.45) o.frame = POSE.idle;
      if (p >= 1) this.intro = 'none';
      return;
    }
    // Relève : un fil la hisse par la tête, toute molle, puis la lâche. Elle retombe sur ses pieds et se redresse net.
    const up = ramp(p, 0.08, 0.6);
    if (p < 0.76) {
      const swing = Math.sin(this.introT * 8.5) * 0.16 * up;
      rest(o);
      o.turn = this.turnAngle();
      o.frame = POSE.hurt;
      o.rot = -1.42 * (1 - up) - 0.24 * up + swing;
      o.bend = -0.5 * up * (1 - 0.3 * p) - swing * 1.6;
      o.bow = 0.35 * up;
      o.y = tr.h * (0.2 * ramp(p, 0.3, 0.62) + LYING * (1 - up));
      this.thread = ramp(p, 0, 0.06);
      return;
    }
    const q = clamp((p - 0.76) / 0.24);
    o.y += tr.h * 0.2 * (1 - clamp(q / 0.3)) ** 2;
    o.rot += -0.24 * (1 - overshoot(q, 3.2));
    if (q < 0.3) o.frame = POSE.hurt;
    this.thread = -Math.max(0.01, q);
    if (p >= 1) {
      this.intro = 'none';
      this.thread = 0;
      this.squash.v -= 2.2;
    }
  }
}
