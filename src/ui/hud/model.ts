import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useRef } from 'preact/hooks';
import { type ReadonlySignal, computed, effect, signal } from '@preact/signals';
import type { GameSession, SessionNotice } from '../../app/contracts';
import { session as currentSession, settings } from '../../app/store';
import type { AudioEngine, UiSound } from '../../audio/contracts';
import type { BattleRenderer } from '../../render/contracts';
import {
  PLAYER_COLORS, POWERS, check, getMission,
  type AgeId, type DenyReason, type LText, type PingKind, type PlayerCommand, type PlayerState, type SimEvent, type SimState,
} from '../../sim/index';
import { priceOf, whyNot } from './format';
import { type HintId, forget, learn, learned } from './advice';
import { Billboard } from './billboard';
import { react } from './react';

/** Tout ce que l'interface sait en plus de l'état du jeu : panneaux ouverts, annonces, visée. */

/** Rafraîchissement régulier, en ms. Entre deux, seuls les événements importants réveillent l'interface. */
const PULSE_MS = 100;
/** Crans d'usure : assez pour voir l'interface s'abîmer, assez peu pour ne la redessiner que rarement. */
const WEAR_STEPS = 8;

export type Panel = 'tech' | 'menu' | 'help' | 'options';

/** Une affiche : elle traverse la scène, puis se range sur le côté le temps d'être lue. */
export type Show =
  | { k: 'era'; player: number; age: AgeId }
  | { k: 'star'; def: string; player: number; boss: boolean; line: LText }
  | { k: 'wave'; n: number; title: LText; line: LText }
  | { k: 'fallen'; player: number }
  | { k: 'sudden' }
  | { k: 'versus' }
  | { k: 'mission'; title: LText };

export type NoteTone = 'info' | 'good' | 'bad' | 'tech';
export interface Note {
  id: number;
  /** Deux avis de même clé ne font qu'un. */
  key: string;
  tone: NoteTone;
  icon?: string;
  def?: string;
  player?: number;
  text: string;
  sub?: string;
  /** Abscisse à montrer quand on clique. */
  go?: number;
  /** Fin d'affichage, en temps d'interface (voir HudModel.now). */
  until: number;
}
export interface Feat { id: number; killer: number; victim: number; def: string; stars: number; until: number }
export interface Marker { id: number; player: number; kind: PingKind; x: number; until: number }
export interface Bubble { player: number; emote: number; until: number }
export interface ChatLine { id: number; player: number; name: string; text: string; team: boolean; until: number }
export interface Speech { id: number; portrait: string; name: LText; text: LText; until: number }
export type NoteInput = Omit<Note, 'id' | 'until'> & { ttl?: number };

/** Ce qui suspend la partie : joueur attendu, liaison perdue, hôte disparu. */
export type Hold = Extract<SessionNotice, { k: 'waiting' | 'pause' | 'hostLost' }>;

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length || Array.isArray(a) !== Array.isArray(b)) return false;
  for (const k of ka) if (!Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}

export class HudModel {
  /** Battement : change quand l'état mérite d'être relu. L'état lui-même est modifié sur place par la simulation. */
  readonly beat = signal(0);
  /** Taille à l'écran d'un pixel de maquette (1080p), et mode serré quand la largeur manque. */
  readonly unit = signal(1);
  readonly tight = signal(false);

  readonly panel = signal<Panel | null>(null);
  readonly scores = signal(false);
  readonly chatOpen = signal(false);
  /** Pouvoir en cours de visée. */
  readonly aim = signal<0 | 1 | 2 | null>(null);
  /** Socle dont le menu est ouvert. */
  readonly socket = signal<number | null>(null);
  /** Joueur suivi par un spectateur. */
  readonly follow = signal(0);
  /** Usure des étiquettes, 0..1. */
  readonly wear = signal(0);
  readonly refusal = signal<{ id: number; x: number; y: number; text: string } | null>(null);

  readonly notes = signal<readonly Note[]>([]);
  readonly feats = signal<readonly Feat[]>([]);
  readonly markers = signal<readonly Marker[]>([]);
  readonly bubbles = signal<readonly Bubble[]>([]);
  readonly chat = signal<readonly ChatLine[]>([]);
  readonly speech = signal<Speech | null>(null);
  readonly show = signal<Show | null>(null);
  /** Affiche rangée sur le côté après son passage. */
  readonly docked = signal<Show | null>(null);
  readonly hold = signal<Hold | null>(null);
  readonly latency = signal(-1);
  /** Roue des signaux ouverte à cet endroit de l'écran. */
  readonly wheel = signal<{ sx: number; sy: number; x: number } | null>(null);
  /** Compte les évolutions : les étiquettes se retournent, réparées. */
  readonly mended = signal(0);

  /** Temps d'interface en ms, arrêté pendant la pause : aucun avis n'expire sans avoir pu être lu. */
  now = 0;
  readonly billboard = new Billboard<Show>();
  /** Éléments secoués quand la base encaisse. */
  readonly shaken = new Set<HTMLElement>();
  /** Suivi des événements, rangé ici pour que react.ts reste sans mémoire. */
  readonly memo = { hurt: 0, shookAt: -1e9, alertAt: -1e9, evolveReady: false, seenStars: new Set<number>(), speechQueue: [] as Speech[] };

  private serial = 1;
  private lastTick = -1;
  private lastMs = 0;
  private dockUntil = 0;
  private refusalUntil = 0;

  constructor(
    readonly session: GameSession, readonly view: BattleRenderer, readonly audio: AudioEngine, readonly quit: () => void,
    private readonly onSession: ((next: GameSession) => void) | undefined,
  ) {
    this.follow.value = Math.max(0, session.me);
    this.readWear();
  }

  get state(): SimState {
    return this.session.state;
  }
  get me(): number {
    return this.session.me;
  }
  /** Le joueur local peut-il encore agir ? */
  get acting(): boolean {
    return this.me >= 0 && this.state.winner === null && !!this.state.players[this.me]?.alive;
  }
  /** Joueur dont on montre les affaires : soi-même, ou celui qu'on suit une fois éliminé ou spectateur. */
  get player(): PlayerState {
    const own = this.state.players[this.me];
    if (own?.alive) return own;
    return this.state.players[this.follow.value] ?? this.state.players[0]!;
  }
  /** Camp qu'on regarde comme le sien. */
  get side(): 0 | 1 {
    return (this.state.players[this.me] ?? this.player).team;
  }
  color(player: number): string {
    return PLAYER_COLORS[this.state.players[player]?.color ?? 0] ?? PLAYER_COLORS[0];
  }
  newId(): number {
    return this.serial++;
  }

  /* ───────────────────────── Vie de l'interface ───────────────────────── */

  mount(): () => void {
    const stops = [
      this.session.onTick((state, events) => this.onTick(state, events)),
      this.session.onNotice((n) => this.onNotice(n)),
    ];
    this.lastMs = performance.now();
    const timer = setInterval(() => this.pulse(), PULSE_MS);
    if (this.state.tick < 40 && this.state.winner === null) {
      const { campaign } = this.state;
      this.billboard.push({ item: campaign ? { k: 'mission', title: missionTitle(campaign.missionId) } : { k: 'versus' }, key: 'opening', prio: 100, patience: 6000 }, this.now);
    }
    return () => {
      for (const stop of stops) stop();
      clearInterval(timer);
    };
  }

  private onTick(state: SimState, events: readonly SimEvent[]): void {
    if (events.length > 0 && react(this, state, events)) this.refresh();
  }

  /** Relit l'état tout de suite. */
  refresh(): void {
    this.lastTick = this.state.tick;
    this.readWear();
    this.beat.value++;
  }

  private pulse(): void {
    const ms = performance.now();
    const dt = Math.min(500, ms - this.lastMs);
    this.lastMs = ms;
    if (this.state.tick !== this.lastTick) this.refresh();
    if (this.refusal.value && ms > this.refusalUntil) this.refusal.value = null;
    if (this.session.paused) return;
    this.now += dt;
    const { now } = this;
    this.expire(this.notes);
    this.expire(this.feats);
    this.expire(this.markers);
    this.expire(this.bubbles);
    if (this.speech.value && now > this.speech.value.until) this.nextSpeech();
    const before = this.show.value;
    this.show.value = this.billboard.tick(now);
    if (before && this.show.value !== before) {
      this.docked.value = worthReading(before) ? before : null;
      this.dockUntil = now + 6000;
    } else if (this.docked.value && now > this.dockUntil) this.docked.value = null;
  }

  private expire<T extends { until: number }>(list: { value: readonly T[] }): void {
    if (list.value.some((x) => x.until < this.now)) list.value = list.value.filter((x) => x.until >= this.now);
  }

  private readWear(): void {
    const p = this.state.players[this.me];
    const lost = p && p.alive ? 1 - p.base.hp / p.base.maxHp : 0;
    this.wear.value = Math.round(Math.min(1, Math.max(0, lost * 1.12 - 0.04)) * WEAR_STEPS) / WEAR_STEPS;
  }

  private onNotice(n: SessionNotice): void {
    switch (n.k) {
      case 'waiting':
      case 'pause':
      case 'hostLost':
        this.hold.value = n;
        break;
      case 'go':
      case 'resume':
      case 'resync':
      case 'backToLobby':
        this.hold.value = null;
        break;
      case 'latency':
        this.latency.value = n.ms;
        break;
      case 'chat':
        this.chat.value = [...this.chat.value.slice(-40), { id: this.newId(), player: n.player, name: n.name, text: n.text, team: n.team, until: this.now + 9000 }];
        this.audio.ui('chat');
        break;
    }
    this.refresh();
  }

  /* ───────────────────────── Lecture de l'état ───────────────────────── */

  /** Valeur relue à chaque battement ; ne prévient que si elle a changé. */
  live<T>(read: (h: HudModel) => T): ReadonlySignal<T> {
    let last: T;
    let known = false;
    return computed(() => {
      void this.beat.value;
      const next = read(this);
      if (known && same(last, next)) return last;
      known = true;
      last = next;
      return next;
    });
  }

  /* ───────────────────────── Agir ───────────────────────── */

  /** Envoie un ordre s'il est possible, sinon explique pourquoi près de l'élément cliqué. */
  order(cmd: PlayerCommand, sound: UiSound | null = 'click', at?: Element | null): boolean {
    if (!this.acting) return false;
    const p = this.state.players[this.me]!;
    const no = check(this.state, p, cmd);
    if (no) {
      this.deny(cmd, no, at);
      return false;
    }
    this.session.send(cmd);
    if (sound) this.audio.ui(sound);
    const lesson = LESSON[cmd.k];
    if (lesson) learn(lesson);
    return true;
  }

  deny(cmd: PlayerCommand, why: DenyReason, at?: Element | null): void {
    this.audio.ui('error');
    this.refuse(whyNot(this.state.players[this.me]!, cmd, why), at);
  }

  refuse(text: string, at?: Element | null): void {
    const r = at?.getBoundingClientRect();
    const u = this.unit.value;
    this.refusal.value = {
      id: this.newId(), text,
      x: r ? r.left + r.width / 2 : innerWidth / 2,
      y: r ? (r.top > innerHeight / 2 ? r.top - 14 * u : r.bottom + 44 * u) : innerHeight * 0.72,
    };
    this.refusalUntil = performance.now() + 1700;
  }

  canAfford(cmd: PlayerCommand): boolean {
    return this.player.gold >= priceOf(this.player, cmd);
  }

  note(n: NoteInput): void {
    const { ttl = 5500, ...rest } = n;
    const list = this.notes.value.filter((x) => x.key !== n.key);
    this.notes.value = [...list.slice(-3), { ...rest, id: this.newId(), until: this.now + ttl }];
  }
  dismiss(id: number): void {
    this.notes.value = this.notes.value.filter((n) => n.id !== id);
  }

  announce(item: Show, prio: number, key: string = item.k): void {
    this.billboard.push({ item, key, prio, patience: 5000 }, this.now);
  }

  /** Une réplique à la fois ; les suivantes attendent leur tour. */
  hear(line: Omit<Speech, 'id' | 'until'>): void {
    const s: Speech = { ...line, id: this.newId(), until: 0 };
    if (this.speech.value) this.memo.speechQueue.push(s);
    else this.speak(s);
  }
  private speak(s: Speech): void {
    const long = Math.max(s.text.fr.length, s.text.en.length);
    this.speech.value = { ...s, until: this.now + Math.min(8000, 2600 + 52 * long) };
  }
  nextSpeech(): void {
    const next = this.memo.speechQueue.shift();
    if (next) this.speak(next);
    else this.speech.value = null;
  }

  /* ───────────────────────── Caméra ───────────────────────── */

  /** Abscisse montrée quand on demande « ma base » : la porte, un peu tournée vers l'ennemi. */
  homeX(id = this.player.id): number {
    const p = this.state.players[id]!;
    return p.base.gate + (p.team === 0 ? 1 : -1) * 120;
  }
  goTo(x: number): void {
    this.view.camera.moveTo(x);
  }
  sees(x: number): boolean {
    const c = this.view.camera;
    return Math.abs(x - c.x) < c.span / 2;
  }

  /* ───────────────────────── Pouvoirs ───────────────────────── */

  startAim(slot: 0 | 1 | 2, at?: Element | null): void {
    if (this.aim.value === slot) return this.stopAim();
    if (!this.acting) return;
    const p = this.state.players[this.me]!;
    const cmd: PlayerCommand = { k: 'power', slot, x: this.view.camera.x };
    const no = check(this.state, p, cmd);
    if (no) return this.deny(cmd, no, at);
    this.socket.value = null;
    this.panel.value = null;
    this.aim.value = slot;
    this.audio.ui('open');
    this.aimAt(this.view.camera.x);
  }
  aimAt(x: number): void {
    const slot = this.aim.value;
    if (slot === null) return;
    this.view.setAim({ x, radius: POWERS[this.player.race][slot].radius, color: this.color(this.me) });
  }
  stopAim(): void {
    if (this.aim.value === null) return;
    this.aim.value = null;
    this.view.setAim(null);
  }
  cast(x: number): void {
    const slot = this.aim.value;
    if (slot === null) return;
    this.stopAim();
    this.order({ k: 'power', slot, x }, 'power');
  }

  /* ───────────────────────── Panneaux ───────────────────────── */

  open(panel: Panel): void {
    if (this.panel.value === panel) return this.close();
    this.stopAim();
    this.socket.value = null;
    this.audio.ui(panel === 'tech' ? 'page' : 'open');
    this.panel.value = panel;
    if (panel === 'tech') learn('tech');
    // Une partie locale attend son joueur ; en réseau, setPaused est sans effet et la partie continue.
    if (panel !== 'tech') this.session.setPaused(true);
  }
  close(): void {
    if (!this.panel.value) return;
    const wasMenu = this.panel.value !== 'tech';
    this.panel.value = null;
    this.audio.ui('close');
    if (wasMenu) this.session.setPaused(false);
    this.refresh();
  }

  /** L'hôte a disparu : même partie, poursuivie ici. */
  continueAlone(): void {
    const next = this.session.continueAlone?.();
    if (!next) return;
    this.hold.value = null;
    if (this.onSession) this.onSession(next);
    else currentSession.value = next;
  }

  /* ───────────────────────── Conseils ───────────────────────── */
  readonly learned = learned;
  resetHints(): void {
    forget();
  }

  /* ───────────────────────── Secousses ───────────────────────── */

  /** La base encaisse : la rangée d'étiquettes sursaute, et l'une d'elles prend le coup de plein fouet. */
  jolt(share: number): void {
    const force = settings.value.shake;
    if (force <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const { memo } = this;
    memo.hurt += share;
    const ms = performance.now();
    if (ms - memo.shookAt < 240) return;
    memo.shookAt = ms;
    const px = Math.min(13, Math.sqrt(memo.hurt) * 58) * force * this.unit.value;
    memo.hurt = 0;
    if (px < 0.8) return;
    const list = [...this.shaken].filter((e) => e.isConnected);
    const target = list[Math.floor(Math.random() * list.length)];
    for (const e of list) {
      const k = e === target ? 2.1 : 0.55 + Math.random() * 0.5;
      const a = px * k * (Math.random() < 0.5 ? -1 : 1);
      e.animate(
        [
          { transform: 'none' },
          { transform: `translate(${a}px, ${Math.abs(a) * 0.7}px) rotate(${a * 0.28}deg)`, offset: 0.18 },
          { transform: `translate(${-a * 0.55}px, ${-Math.abs(a) * 0.2}px) rotate(${-a * 0.16}deg)`, offset: 0.5 },
          { transform: 'none' },
        ],
        { duration: 260 + 90 * k, easing: 'ease-out' },
      );
    }
  }
}

/** Ce que chaque ordre prouve que le joueur a compris. */
const LESSON: Partial<Record<PlayerCommand['k'], HintId>> = {
  train: 'train', upgradeMine: 'mine', buildTurret: 'turret', power: 'power', evolve: 'evolve', research: 'tech', upgradeRole: 'role',
};

/** Une affiche qui se lit en un clin d'œil ne reste pas ensuite sur le côté. */
const worthReading = (s: Show): boolean => s.k === 'star' || s.k === 'wave';

const missionTitle = (id: string): LText => getMission(id).title;

/* ───────────────────────── Accès depuis les composants ───────────────────────── */

export const HudContext = createContext<HudModel | null>(null);
export function useHud(): HudModel {
  const h = useContext(HudContext);
  if (!h) throw new Error('Composant utilisé hors de <Hud>');
  return h;
}

/** Lit l'état ; le composant ne se redessine que si la valeur change. `deps` : ce que `read` capture du composant. */
export function useLive<T>(read: (h: HudModel) => T, ...deps: unknown[]): T {
  const hud = useHud();
  return useMemo(() => hud.live(read), [hud, ...deps]).value;
}

/** Applique une valeur 0..1 directement au style, sans repasser par le rendu : jauges et recharges. */
export function useFill<E extends HTMLElement | SVGElement>(read: (h: HudModel) => number, paint: (el: E, v: number) => void, ...deps: unknown[]): { current: E | null } {
  const hud = useHud();
  const ref = useRef<E>(null);
  useEffect(() => {
    let last = -1;
    return effect(() => {
      void hud.beat.value;
      const v = Math.min(1, Math.max(0, read(hud)));
      if (!ref.current || Math.abs(v - last) < 0.002) return;
      last = v;
      paint(ref.current, v);
    });
  }, [hud, ...deps]);
  return ref;
}

/** Inscrit l'élément parmi ceux qui sursautent quand la base est touchée. */
export function useShaken<E extends HTMLElement>(): { current: E | null } {
  const hud = useHud();
  const ref = useRef<E>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    hud.shaken.add(el);
    return () => void hud.shaken.delete(el);
  }, [hud]);
  return ref;
}
