import type { AgeId, PlayerState, PowerKind, RaceId, SimEvent, SimState, Unit, UnitDef, WeaponFx } from '../sim/types';
import { POWERS, TICK_RATE, UNITS } from '../sim/index';
import type { UiSound } from './contracts';
import type { Bank } from './bank';
import { clamp } from './dsp/core';
import type { Mixer, PlayOptions } from './mixer';
import type { SkillSound, SoundId } from './sfx/catalog';
import type { Cry } from './sfx/cries';
import type { Material } from './sfx/materials';
import { SKILLS } from './sfx/skills';

/**
 * Chef d'orchestre des bruitages : traduit les événements de la simulation en sons placés dans
 * l'espace. Il ne modifie jamais l'état. Appelé 20 fois par seconde, il doit rester très léger.
 */

type Hit = Extract<SimEvent, { k: 'hit' }>;
type Kind = 'flesh' | 'bone' | 'machine';

const TICK = 1 / TICK_RATE;
/** Impacts détaillés par tick : les plus forts et les plus proches ; au-delà, l'oreille ne suit plus. */
const HITS_PER_TICK = 5;
/** Coups par seconde à partir desquels la mêlée est considérée comme pleine. */
const FULL = 70;
/** Instant où le nouveau bâtiment jaillit du sol : la fanfare éclate avec lui, on prend sa montée en route. */
const EVOLVE_BURST = 0.65;
/** Une vedette arrive : le sol encaisse quand elle se dresse, pas quand la porte s'ouvre (LANDING, dans render/fx/moments.ts). */
export const LANDING = { giant: 0.56, champion: 0.42 } as const;
/** Mort subite : part des PV perdue en une seconde à partir de laquelle une base est au bout du rouleau. */
const WRECKING = 0.007;
/** Mur en travaux : ticks entre deux coups de maillet (BEAT, dans render/bases/wall.ts), et secondes que met la pièce à descendre avant le coup (DROP, dans works.ts). */
export const HAMMER_BEAT = 15;
export const HAMMER_LAG = 0.4;
/** Troupes qui doivent partir ensemble pour qu'on entende la bande. */
const BAND = 3;
/** Durée des annonces de frappe (secondes) ; l'orage du défi laisse un peu plus de temps. */
const STRIKE_LEAD = 1.1;
const RACES: readonly RaceId[] = ['humans', 'reptiles', 'machines', 'undead'];
/** Son de zone selon la famille d'arme, pour ce qui n'est pas une explosion de poudre. */
const BURSTS: Partial<Record<WeaponFx, SoundId>> = {
  lightning: 'burst.shock', plasma: 'burst.plasma', laser: 'burst.plasma', rail: 'burst.plasma', acid: 'burst.acid', poison: 'burst.acid',
  flame: 'burst.fire', soul: 'burst.spirit', holy: 'burst.spirit',
};
const SLAMS: ReadonlySet<WeaponFx> = new Set<WeaponFx>(['stomp', 'boulder', 'stone', 'hammer', 'club', 'bone', 'fist']);
/** Dégâts répétés (poison, feu, saignement) : un murmure, pas un coup. */
const LINGERING: ReadonlySet<WeaponFx> = new Set<WeaponFx>(['poison', 'flame', 'claw', 'spear']);

export class Director {
  voices = true;
  gore = 2;
  /** Agitation près de la caméra, 0..1 : sert à la musique quand personne ne lui dit l'intensité. */
  heat = 0;
  /** Coups par seconde entendus, lissés, et la densité 0..1 qu'on en tire. */
  private pace = 0;
  private dense = 0;
  private camX = 0;
  private half = 900;
  private zoom = 1;
  private known = '';
  private match: SimState | null = null;
  private readonly units = new Map<number, Unit>();
  private readonly fallen = new Map<number, string>();
  private readonly shielded = new Set<number>();
  /** Bases sous un champ de force : il cède sans événement, quand l'histoire le veut. */
  private readonly fields = new Set<number>();
  /** Ticks de travaux restants sur chaque mur, au tick précédent. */
  private readonly works = new Map<number, number>();
  /** Troupes rassemblées devant leur porte, au tick précédent. */
  private readonly gathered = new Set<number>();
  /** Sursaut d'une base pendant ce tick : son bruitage comprend le choc. */
  private wave: Extract<SimEvent, { k: 'rally' }> | null = null;
  private readonly hits: { e: Hit; score: number; gain: number; splash: boolean }[] = [];
  private lastCry = -9;

  constructor(private readonly bank: Bank, private readonly mixer: Mixer) {}

  onTick(state: SimState, events: readonly SimEvent[], me: number, camX: number, span: number): void {
    if (state !== this.match) {
      // Nouvelle partie : les numéros d'unités repartent de zéro
      this.match = state;
      this.shielded.clear();
      this.fields.clear();
      this.works.clear();
      this.gathered.clear();
      this.heat = 0;
      this.pace = 0;
    }
    // Tant que l'affichage n'est pas prêt, la caméra peut ne rien valoir, et WebAudio refuse les NaN
    this.camX = Number.isFinite(camX) ? camX : state.width / 2;
    const seen = Number.isFinite(span) ? Math.max(600, span) : 1800;
    this.half = seen / 2;
    // Caméra reculée : tout s'éloigne un peu
    this.zoom = clamp(1800 / seen, 0.55, 1.2) ** 0.35;
    this.stock(state, me);
    this.heat *= 0.985;
    this.pace *= 0.93;
    this.dense = clamp(this.pace / FULL, 0, 1);
    this.mixer.density(this.dense);
    this.watchFields(state);
    this.watchWorks(state);
    this.watchBands(state, me);
    if (events.length === 0) return;

    this.units.clear();
    this.fallen.clear();
    this.hits.length = 0;
    for (const u of state.units) this.units.set(u.id, u);
    this.wave = null;
    let blast: WeaponFx | null = null;
    let trap = false;
    for (const e of events) {
      if (e.k === 'death') this.fallen.set(e.unit, e.def);
      else if (e.k === 'trap') trap = true;
    }
    for (const e of events) {
      if (e.k === 'blast') blast = e.fx;
      if (e.k === 'hit') this.weigh(state, e, blast, trap);
      else this.cue(state, e, me);
    }
    this.playHits(state);
  }

  /** Un champ de force qui cède s'entend de partout, et une seule fois même s'il protégeait trois bases. */
  private watchFields(state: SimState): void {
    let down = false;
    for (const p of state.players) {
      if (p.base.portal?.field) this.fields.add(p.id);
      else if (this.fields.delete(p.id)) down = true;
    }
    if (!down) return;
    this.say('shield.break', { cat: 'event', prio: 55, gain: 1.1, rate: 0.6, echo: 0.35 });
    this.mixer.duck(0.5, 1);
  }

  /** Un mur qui monte : un coup de maillet à chaque pièce posée, rien tant que les maçons attendent, une petite fanfare à la fin. */
  private watchWorks(state: SimState): void {
    for (const p of state.players) {
      const { wall } = p.base;
      const x = p.base.gate;
      const before = this.works.get(p.id);
      if (wall.work) {
        this.works.set(p.id, wall.work);
        if (before === undefined || wall.work >= before || wall.work % HAMMER_BEAT !== 0) continue;
        this.say('hammer', { cat: 'misc', prio: 9, gain: 0.55, rate: 0.95 + 0.1 * Math.random(), delay: HAMMER_LAG, onApex: true, echo: 0.08 }, x);
      } else if (before !== undefined) {
        this.works.delete(p.id);
        if (wall.hp > 0) this.say('wall.up', { cat: 'misc', prio: 14, gain: 0.7, echo: 0.1 }, x);
      }
    }
  }

  /** Une bande rassemblée devant sa porte s'en va d'un coup : elle pousse un cri tous ensemble. */
  private watchBands(state: SimState, me: number): void {
    const leaving: [Unit[], Unit[]] = [[], []];
    for (const u of state.units) {
      if (u.muster) this.gathered.add(u.id);
      else if (this.gathered.delete(u.id) && u.tk === 0 && u.calm > 90) leaving[u.team].push(u);
    }
    if (!this.voices) return;
    for (const band of leaving) {
      if (band.length < BAND) continue;
      const lead = band[Math.floor(band.length / 2)]!;
      const race = UNITS[lead.def]?.race;
      const foe = state.players[me] !== undefined && state.players[me].team !== lead.team;
      if (race) this.say(`cry.${race}.cheer`, { cat: 'voice', prio: 14, gain: foe ? 0.4 : 0.65, rate: 0.95 + 0.1 * Math.random(), echo: 0.14 }, lead.x);
    }
  }

  /** Bruit d'interface. */
  ui(id: UiSound): void {
    this.say(`ui.${id}`, { cat: 'ui', prio: 50 });
  }

  /* ───────────────────────── Préparation ───────────────────────── */

  /** Fait préparer ce dont cette partie aura besoin : peuples présents, âges atteints et suivant. */
  private stock(state: SimState, me: number): void {
    let key = '';
    for (const p of state.players) key += p.race[0]! + p.age;
    if (key === this.known) return;
    this.known = key;
    const ids: SoundId[] = [];
    for (const race of new Set(state.players.map((p) => p.race))) {
      for (const cry of ['spawn', 'die', 'crit', 'level', 'big', 'cheer'] as const) ids.push(`cry.${race}.${cry}`);
      ids.push(`spawn.${race}`);
      if (race === 'undead') ids.push('rise');
      for (const p of POWERS[race]) if (p.kind !== 'strike') ids.push(`call.${p.kind}`, `hit.${p.kind}`);
    }
    ids.push('level', 'heal', 'coin', 'build', 'turret', 'save', 'fx.stun', 'fx.burn', 'fx.poison', 'fx.rust', 'fx.stuck', 'fx.boost', 'fx.fear');
    for (const s of Object.keys(SKILLS) as SkillSound[]) ids.push(`skill.${s}`);
    const mine = state.players[me];
    for (const p of state.players) {
      for (const age of [p.age, Math.min(state.config.maxAge, p.age + 1) as AgeId]) {
        ids.push(`call.strike.${age}`, `hit.strike.${age}`, age >= 3 ? 'trap.mine' : 'trap.jaw');
        if (age === 5) ids.push('beam.strike.5');
        if (age > 0 && (!mine || p.team === mine.team)) ids.push(`evolve.${age as 1 | 2 | 3 | 4 | 5}`);
      }
    }
    ids.push('evolve.start', 'evolve.foe', 'outpost.win', 'outpost.lose', 'outpost.none', 'wall.down', 'base.down', 'last.blow', 'sudden');
    ids.push('rally', 'rally.foe', 'hammer', 'wall.up', 'creak');
    if (state.survival) ids.push('wave', 'boss', 'wave.clear');
    if (state.campaign) ids.push('objective.new', 'objective.done', 'objective.fail');
    if (state.survival || state.campaign) for (const race of RACES) ids.push(`cry.${race}.talk`);
    this.bank.prepare(ids);
  }

  /* ───────────────────────── Placement ───────────────────────── */

  /** Joue un son, placé en x s'il est donné. Le gain final dépend de la distance à la caméra. */
  private say(id: SoundId, o: PlayOptions, x?: number): boolean {
    if (x !== undefined) {
      const d = (x - this.camX) / this.half;
      const a = Math.abs(d);
      const g = (a <= 0.9 ? 1 : 1 / (1 + ((a - 0.9) * 1.6) ** 2)) * this.zoom;
      o.gain = (o.gain ?? 1) * g;
      o.pan = d * 0.72;
      o.far = clamp((a - 0.8) / 1.7, 0, 1);
      if (o.gain < 0.012) return false;
    }
    const take = this.bank.pick(id);
    return take ? this.mixer.play(id, take, o) : false;
  }

  private near(x: number): number {
    const a = Math.abs(x - this.camX) / this.half;
    return a <= 0.9 ? 1 : 1 / (1 + ((a - 0.9) * 1.6) ** 2);
  }

  /** Un géant sonne grave, un gringalet sonne aigu. */
  private static weight(def: UnitDef | undefined): number {
    return def ? clamp((22 / def.radius) ** 0.32, 0.7, 1.12) : 1;
  }

  private defOf(id: number): UnitDef | undefined {
    const name = this.units.get(id)?.def ?? this.fallen.get(id);
    return name === undefined ? undefined : UNITS[name];
  }

  /* ───────────────────────── Impacts ───────────────────────── */

  /** Première passe : note l'importance de chaque coup sans rien jouer. */
  private weigh(state: SimState, e: Hit, blast: WeaponFx | null, trap: boolean): void {
    if (e.by === 'crumble') return this.creak(state, e);
    const near = this.near(e.x);
    if (near < 0.03) return;
    if (e.src === -1 && e.dstKind === 1 && !e.lethal && LINGERING.has(e.fx) && e.fx !== blast && !trap) {
      if (e.fx === 'poison' || e.fx === 'flame') this.say(`hit.${e.fx}`, { cat: 'misc', prio: 1, gain: 0.2, rate: 0.9 + 0.3 * Math.random() }, e.x);
      return;
    }
    let part = 0.12;
    if (e.dstKind === 1) {
      const u = this.units.get(e.dst);
      part = e.lethal ? 0.5 : u ? e.dmg / Math.max(1, u.maxHp) : 0.12;
    } else {
      const p = state.players[e.dst];
      if (p) part = clamp((e.dmg / Math.max(1, p.base.maxHp)) * 30, 0.05, 0.6);
    }
    // Éclaboussures d'une explosion : elle a déjà fait le bruit, on ne garde que la matière
    const splash = e.fx === blast;
    const gain = clamp(0.5 + 1.1 * Math.sqrt(part), 0.5, 1.15) * (splash ? 0.55 : 1);
    this.heat = Math.min(1, this.heat + near * (0.006 + part * 0.03));
    this.pace += near * 0.07 * 20;
    this.hits.push({ e, gain, splash, score: near * (gain + (e.crit ? 1.5 : 0) + (e.lethal ? 0.6 : 0)) - (splash ? 0.6 : 0) });
  }

  /** Mort subite : une base s'effrite toute seule. Elle grince de plus en plus souvent, de plus en plus grave. */
  private creak(state: SimState, e: Hit): void {
    const worse = clamp(e.dmg / Math.max(1, state.players[e.dst]?.base.maxHp ?? 1) / WRECKING, 0, 1);
    if (Math.random() > 0.35 + 0.65 * worse) return;
    this.say('creak', {
      cat: 'misc', prio: 8 + 8 * worse, gain: 0.35 + 0.5 * worse, rate: (1.15 - 0.42 * worse) * (0.94 + 0.12 * Math.random()), delay: Math.random() * 0.6, gap: 0.5, echo: 0.15,
    }, e.x);
  }

  private playHits(state: SimState): void {
    if (this.hits.length === 0) return;
    const dense = this.dense;
    // Plus la mêlée est dense, moins on détaille de coups et plus chacun se fait discret
    const n = Math.min(Math.round(HITS_PER_TICK - 3 * dense), this.hits.length);
    if (this.hits.length > n) this.hits.sort((a, b) => b.score - a.score);
    const crowd = 1 - 0.45 * dense;
    for (let i = 0; i < n; i++) {
      const { e, gain, score, splash } = this.hits[i]!;
      const attacker = this.defOf(e.src);
      const target = e.dstKind === 1 ? this.defOf(e.dst) : undefined;
      // Tous les événements d'un tick arrivent ensemble : sans ce léger désordre, la mêlée bat à 20 Hz
      const delay = i === 0 || e.crit ? 0 : Math.random() * TICK * 0.85;
      const rate = (0.93 + Math.random() * 0.15) * Director.weight(attacker) * (e.eff === 1 ? 0.95 : e.eff === -1 ? 1.07 : 1);
      const level = gain * (e.crit ? 1 : crowd);
      const prio = 10 + score * 10;
      // Un critique fait reculer la foule. Le coup lui-même passe devant avec lui, sinon il s'efface sous son propre éclat.
      const front = e.crit;
      if (!splash) this.say(`hit.${e.fx}`, { cat: 'hit', prio, gain: level * (e.eff === -1 ? 0.6 : 0.85), rate, delay, echo: 0.05, front }, e.x);
      const matRate = (0.94 + Math.random() * 0.13) * Director.weight(target);
      this.say(`mat.${this.material(state, e, target)}`, { cat: 'hit', prio, gain: level * (e.eff === 1 ? 0.85 : 0.72), rate: matRate, delay, echo: 0.05, front }, e.x);
      if (e.crit) {
        this.say('crit', { cat: 'star', prio: 34, gain: 0.95, rate: rate * 0.98, echo: 0.12, gap: 0.06 + 0.12 * dense }, e.x);
        const race = attacker?.race;
        if (race && Math.random() < 0.3) this.cry(race, 'crit', e.x, 0.6, Director.weight(attacker));
      }
    }
  }

  private material(state: SimState, e: Hit, def: UnitDef | undefined): Material {
    if (e.dstKind !== 1) {
      const p = state.players[e.dst];
      if (!p) return 'stone';
      if (e.dstKind === 3 && p.base.shield > 0) return 'shield';
      if (p.age === 0) return p.race === 'machines' ? 'stone' : p.race === 'undead' ? 'bone' : 'wood';
      return p.race === 'machines' || (p.age === 5 && p.race !== 'undead') ? 'plate' : 'stone';
    }
    const u = this.units.get(e.dst);
    if (u) {
      if (u.shield > 0) {
        this.shielded.add(u.id);
        return 'shield';
      }
      if (this.shielded.delete(u.id)) this.say('shield.break', { cat: 'star', prio: 24, gain: 0.7 }, e.x);
    }
    if (!def) return 'flesh';
    switch (def.armorType) {
      case 'plate': case 'mail': return def.armorType;
      case 'shield': return 'shield';
      case 'structure': return 'stone';
      default:
        if (def.race === 'machines') return 'tin';
        return Director.kind(def) === 'bone' && def.armorType === 'flesh' ? 'bone' : def.armorType;
    }
  }

  /** Les morts-vivants d'avant les armes modernes sont surtout des squelettes ; après, des zombies. */
  private static kind(def: UnitDef): Kind {
    if (def.tags.includes('mech')) return 'machine';
    return def.tags.includes('undead') && def.age < 4 ? 'bone' : 'flesh';
  }

  /* ───────────────────────── Tout le reste ───────────────────────── */

  private cue(state: SimState, e: Exclude<SimEvent, Hit>, me: number): void {
    // Un spectateur (-1) n'a pas de camp : tout lui est présenté comme une bonne nouvelle
    const team = (state.players[me] as PlayerState | undefined)?.team ?? -1;
    const r = 0.95 + Math.random() * 0.1;
    switch (e.k) {
      case 'attack': {
        const def = this.defOf(e.unit);
        const u = this.units.get(e.unit);
        const w = e.weapon === 1 ? def?.melee : def?.weapon;
        if (!def || !u || w?.kind !== 'melee') return;
        const k = Director.weight(def);
        const big = def.role === 'giant' || def.role === 'champion';
        this.say(`atk.${w.fx}`, { cat: 'swing', prio: big ? 14 : 5, gain: big ? 0.65 : 0.4, rate: r * k, delay: e.dur * TICK - 0.012, onApex: true }, u.x);
        return;
      }
      case 'shot': {
        const def = this.defOf(e.src);
        const tower = e.src === -1;
        this.say(`atk.${e.fx}`, { cat: 'shot', prio: tower ? 13 : 9, gain: tower ? 0.6 : 0.52, rate: r * (tower ? 0.9 : Director.weight(def)), echo: 0.08 }, e.x);
        if (tower) this.say('turret', { cat: 'misc', prio: 3, gain: 0.4, rate: r }, e.x);
        return;
      }
      case 'beam':
        this.say(`atk.${e.fx}`, { cat: 'shot', prio: 10, gain: e.src === -1 ? 0.32 : 0.55, rate: r, echo: 0.08 }, e.x);
        return;
      case 'blast':
        if (this.wave?.x !== e.x || this.wave.r !== e.r) this.blast(e.x, e.r, e.fx, r);
        return;
      case 'rally': {
        this.wave = e;
        const ally = team === -1 || state.players[e.player]?.team === team;
        this.say(ally ? 'rally' : 'rally.foe', { cat: 'event', prio: 62, gain: 1.05, echo: 0.12 }, e.x);
        this.mixer.duck(0.22, 0.8, 1.2);
        return;
      }
      case 'ricochet': {
        const pan = ((e.x - this.camX) / this.half) * 0.72;
        // La balle repart vers le tireur ou file derrière la cible : elle traverse le champ sonore
        const away = Math.random() < 0.7 ? -e.dir : e.dir;
        this.say('ricochet', { cat: 'star', prio: 36, gain: 0.85, gap: 0.07 + 0.2 * this.dense, rate: 0.92 + Math.random() * 0.18, panTo: pan + away * 0.85, echo: 0.22 }, e.x);
        return;
      }
      case 'parry':
        this.say('parry', { cat: 'star', prio: 30, gain: 0.78, gap: 0.12, rate: 0.94 + Math.random() * 0.14, echo: 0.12 }, e.x);
        return;
      case 'dodge':
        this.say('dodge', { cat: 'misc', prio: 12, gain: 0.6, rate: r }, e.x);
        return;
      case 'death':
        this.death(e, r);
        return;
      case 'spawn': {
        const def = UNITS[e.def];
        if (!def) return;
        this.say(`spawn.${def.race}`, { cat: 'misc', prio: 4, gain: 0.45, rate: r * Director.weight(def) }, e.x);
        if (def.role === 'giant' || def.role === 'champion') {
          const giant = def.role === 'giant';
          this.cry(def.race, 'big', e.x, 0.95, giant ? 0.86 : 1, true);
          this.say(giant ? 'slam.large' : 'slam.small', { cat: 'blast', prio: 36, gain: giant ? 1 : 0.75, delay: LANDING[def.role], onApex: true, echo: 0.25, front: true }, e.x);
          if (this.near(e.x) > 0.5) this.mixer.duck(0.55, LANDING[def.role] + 0.2, 0.8);
        } else if (Math.random() < 0.4) this.cry(def.race, 'spawn', e.x, 0.42, Director.weight(def));
        return;
      }
      case 'rise':
        this.say('rise', { cat: 'skill', prio: 10, gain: 0.6, rate: r }, e.x);
        return;
      case 'save': {
        const u = this.units.get(e.unit);
        if (u) this.say('save', { cat: 'skill', prio: 16, gain: 0.55 }, u.x);
        return;
      }
      case 'level': {
        const u = this.units.get(e.unit);
        const mine = u ? u.team === team || team === -1 : false;
        // Chaque étoile sonne deux demi-tons plus haut
        this.say('level', { cat: 'skill', prio: mine ? 18 : 6, gain: mine ? 0.6 : 0.22, rate: 2 ** ((e.level - 2) / 6) }, e.x);
        const def = u && UNITS[u.def];
        if (def && mine && e.level >= 3) this.cry(def.race, 'level', e.x, 0.45, Director.weight(def));
        return;
      }
      case 'skill':
        this.skill(e.skill, e.x, r, this.defOf(e.unit));
        return;
      case 'heal':
        this.say('heal', { cat: 'misc', prio: 7, gain: 0.5, rate: r }, e.x);
        return;
      case 'effect': {
        const u = this.units.get(e.unit);
        // Empoisonnée, une machine perd son blindage : elle grince.
        const id = e.effect === 'sunder' && this.defOf(e.unit)?.tags.includes('mech') ? 'fx.rust' : EFFECTS[e.effect];
        if (u && id) this.say(id, { cat: 'misc', prio: e.effect === 'stun' ? 9 : 4, gain: 0.5, rate: r }, u.x);
        return;
      }
      case 'gold':
        if (e.player !== me) return;
        this.say('coin', { cat: 'misc', prio: e.why === 'kill' ? 6 : 12, gain: e.why === 'kill' ? 0.3 : 0.5, rate: r });
        return;
      case 'build': {
        const p = state.players[e.player];
        if (p && e.what !== 'role') this.say('build', { cat: 'misc', prio: 8, gain: 0.55, rate: r }, p.base.x);
        return;
      }
      case 'research':
        if (e.done && e.player === me) this.ui('techDone');
        return;
      case 'evolveStart':
        if (state.players[e.player]?.team === team) this.say('evolve.start', { cat: 'event', prio: 30, gain: e.player === me ? 0.8 : 0.35 });
        return;
      case 'evolve': {
        if (e.age === 0) return;
        const ally = team === -1 || state.players[e.player]?.team === team;
        if (ally) {
          const mine = e.player === me || team === -1;
          this.say(`evolve.${e.age}`, { cat: 'event', prio: 60, gain: mine ? 1 : 0.5, delay: EVOLVE_BURST, onApex: true });
          this.mixer.duck(mine ? 0.16 : 0.5, mine ? 3.4 : 1.6, 1.6);
        } else this.say('evolve.foe', { cat: 'event', prio: 40, gain: 0.7 });
        return;
      }
      case 'trap': {
        const mined = (state.players[e.player]?.age ?? 0) >= 3;
        this.say(mined ? 'trap.mine' : 'trap.jaw', { cat: 'blast', prio: 34, gain: 0.95, echo: 0.15, front: true }, e.x);
        return;
      }
      case 'wallDown':
        this.say('wall.down', { cat: 'event', prio: 50, gain: 1, echo: 0.2 }, e.x);
        this.mixer.duck(0.45, 1.2);
        return;
      case 'baseDown':
        // La chute d'une base s'entend de partout. Sa plus grosse explosion est calée sur celle de l'image (fx/moments.ts)
        this.say('base.down', { cat: 'event', prio: 90, gain: 1.1, steady: true, pan: clamp(((e.x - this.camX) / this.half) * 0.4, -0.5, 0.5) });
        this.mixer.duck(0.1, 3.6, 2);
        return;
      case 'power':
        this.powerCall(state, e);
        return;
      case 'powerHit':
        this.powerHit(e, r);
        return;
      case 'outpost':
        this.say(e.team === -1 ? 'outpost.none' : team === -1 || e.team === team ? 'outpost.win' : 'outpost.lose', { cat: 'event', prio: 30, gain: e.team === -1 ? 0.45 : 0.7 });
        if (e.team !== -1) this.mixer.duck(0.55, 0.9);
        return;
      case 'wave':
        this.say(e.boss ? 'boss' : 'wave', { cat: 'event', prio: 60, gain: 0.95 });
        this.mixer.duck(e.boss ? 0.15 : 0.45, e.boss ? 3 : 1.6, 1.4);
        return;
      case 'waveClear':
        this.say('wave.clear', { cat: 'event', prio: 45, gain: 0.85 });
        this.mixer.duck(0.5, 1.2);
        return;
      case 'objective':
        this.say(e.status === 'done' ? 'objective.done' : e.status === 'failed' ? 'objective.fail' : 'objective.new', { cat: 'event', prio: 40, gain: 0.75 });
        return;
      case 'dialog': {
        // Le portrait est l'identifiant d'une unité : c'est elle qui baragouine
        const def = UNITS[e.portrait] as UnitDef | undefined;
        if (def && this.voices) this.cry(def.race, 'talk', null, 0.55, Director.weight(def), true);
        else this.ui('chat');
        return;
      }
      case 'ping':
        this.ui('ping');
        return;
      case 'emote':
        this.ui('chat');
        return;
      case 'suddenDeath':
        this.say('sudden', { cat: 'event', prio: 80, gain: 1 });
        this.mixer.duck(0.12, 3, 1.8);
        return;
      case 'end':
        this.say('last.blow', { cat: 'event', prio: 95, gain: 0.8 });
        this.mixer.duck(0.08, 2.4, 1.6);
        // Tout s'assourdit, puis l'oreille se rouvre juste avant la dernière explosion
        this.mixer.slowmo(0.45, 1.3);
        return;
      case 'deny':
        if (e.player === me) this.ui('error');
        return;
      case 'controller':
        return;
    }
  }

  private blast(x: number, radius: number, fx: WeaponFx, r: number): void {
    const special = BURSTS[fx];
    const size = radius < 72 ? 0 : radius < 112 ? 1 : 2;
    const id: SoundId = special ?? (SLAMS.has(fx) ? (size < 2 ? 'slam.small' : 'slam.large') : size === 0 ? 'boom.small' : size === 1 ? 'boom.medium' : 'boom.large');
    const pitch = special || SLAMS.has(fx) ? clamp((85 / radius) ** 0.25, 0.75, 1.2) : 1;
    this.say(id, { cat: 'blast', prio: 18 + size * 6, gain: 0.72 + size * 0.14, rate: r * pitch, echo: 0.1 + size * 0.08, front: size === 2, gap: 0.05 + 0.12 * this.dense }, x);
    this.heat = Math.min(1, this.heat + this.near(x) * 0.03 * (1 + size));
    if (size === 2 && this.near(x) > 0.8) this.mixer.duck(0.6, 0.25, 0.7);
  }

  private death(e: Extract<SimEvent, { k: 'death' }>, r: number): void {
    const def = UNITS[e.def];
    if (!def) return;
    this.shielded.delete(e.unit);
    if (e.killer === -1 && e.power === 0 && e.fx === 'soul') {
      this.say('death.fade', { cat: 'misc', prio: 3, gain: 0.5, rate: r }, e.x);
      return;
    }
    const kind = Director.kind(def);
    const k = Director.weight(def);
    const big = def.role === 'giant' || def.role === 'champion';
    this.heat = Math.min(1, this.heat + this.near(e.x) * (big ? 0.2 : 0.05));
    if (big) {
      this.say(`death.big.${kind}`, { cat: 'death', prio: 45, gain: 1, rate: r, echo: 0.25, front: true }, e.x);
      this.cry(def.race, 'big', e.x, 0.8, 0.8, true);
      if (this.near(e.x) > 0.5) this.mixer.duck(0.4, 0.9);
      return;
    }
    this.say(`death.${kind}`, { cat: 'death', prio: 15 + e.power * 3, gain: 0.74 + 0.09 * Math.min(3, e.power), rate: r * k, echo: 0.06 }, e.x);
    if (kind === 'flesh' && this.gore > 0 && e.power > 0.8) this.say('splat', { cat: 'death', prio: 14, gain: 0.45 + 0.1 * e.power, rate: r * k }, e.x);
    if (Math.random() < 0.55) this.cry(def.race, 'die', e.x, 0.62, k);
  }

  private skill(id: string, x: number, r: number, def: UnitDef | undefined): void {
    const o: PlayOptions = { cat: 'skill', prio: 16, gain: 0.48, rate: r * Director.weight(def), echo: 0.08 };
    if (id === 'heal') this.say('heal', o, x);
    else if (id === 'flame') this.say('atk.flame', o, x);
    else if (id in SKILLS) this.say(`skill.${id as SkillSound}`, id === 'warcry' || id === 'execute' ? { ...o, gain: 0.7, prio: 26 } : o, x);
  }

  private powerCall(state: SimState, e: Extract<SimEvent, { k: 'power' }>): void {
    const race = state.players[e.player]?.race;
    const kind = e.power === 'storm' || !race ? 'strike' : POWERS[race][e.slot].kind;
    const o: PlayOptions = { cat: 'power', prio: 48, gain: 0.8, echo: 0.15 };
    // Les annonces durent exactement le délai du pouvoir : elles s'arrêtent net au premier impact
    if (kind === 'strike') {
      this.say(`call.strike.${e.age}`, { ...o, delay: Math.max(0, e.delay - STRIKE_LEAD) }, e.x);
      if (e.age === 5) this.say('beam.strike.5', { ...o, gain: 0.85, delay: e.delay }, e.x);
    } else this.say(`call.${kind}`, { ...o, gain: kind === 'stampede' ? 1 : 0.8 }, e.x);
  }

  private powerHit(e: Extract<SimEvent, { k: 'powerHit' }>, r: number): void {
    const kind = powerKind(e.power, e.r);
    this.heat = Math.min(1, this.heat + this.near(e.x) * 0.06);
    this.say(kind === 'strike' ? `hit.strike.${e.age}` : `hit.${kind}`, { cat: 'power', prio: 40, gain: 0.9, rate: r, echo: 0.15 }, e.x);
  }

  /** Petite voix, rare par nature : jamais deux à la fois, sauf pour les géants. */
  private cry(race: RaceId, mood: Cry, x: number | null, gain: number, rate: number, always = false): void {
    if (!this.voices) return;
    const now = this.mixer.now;
    if (!always && now - this.lastCry < 0.45) return;
    const o: PlayOptions = { cat: 'voice', prio: always ? 40 : 12, gain: gain * 1.4, rate: rate * (0.93 + Math.random() * 0.14), echo: 0.14 };
    if (this.say(`cry.${race}.${mood}`, o, x ?? undefined)) this.lastCry = now;
  }
}

/** Un largage porte l'identifiant de l'unité déposée, une zone celui de la zone, et l'orage du défi le sien. */
function powerKind(power: string, radius: number): PowerKind {
  if (power === 'supply' || power === 'swamp') return power;
  for (const race of RACES) for (const p of POWERS[race]) if (p.id === power) return p.kind;
  if (power in UNITS) return radius >= 100 ? 'colossus' : 'drop';
  return 'strike';
}

const EFFECTS: Partial<Record<Extract<SimEvent, { k: 'effect' }>['effect'], SoundId>> = {
  stun: 'fx.stun', burn: 'fx.burn', poison: 'fx.poison', root: 'fx.stuck', slow: 'fx.stuck', haste: 'fx.boost', might: 'fx.boost', fear: 'fx.fear',
};
