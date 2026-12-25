import { effect, signal } from '@preact/signals';
import { upright } from '../../app/browser';
import { settings, touch } from '../../app/store';
import type { Pick } from '../../render/contracts';
import { SHOP_ROLES, type BaseRole } from '../../sim/index';
import { learn } from './advice';
import { pickKey } from './inspect';
import type { HudModel } from './model';

/**
 * Souris, doigts, clavier et caméra pendant la bataille.
 *
 * Les touches rangées par position (chiffres, trio des pouvoirs) sont lues par leur place sur le clavier : le trio
 * est A Z E en AZERTY et Q W E en QWERTY, au même endroit sous les doigts. Les touches qui sont des initiales
 * (T, V, M, F) sont lues par leur lettre, sinon « M » tomberait sur la virgule d'un clavier français.
 */

/* ───────────────────────── Touches ───────────────────────── */

export type Action =
  | { k: 'train'; index: number }
  | { k: 'upgrade'; index: number }
  | { k: 'power'; slot: 0 | 1 | 2 }
  | { k: Word | 'home' | 'chat' | 'scores' | 'menu' | 'help' }
  | { k: 'move'; dir: -1 | 1 };

/** Actions rangées sous leur initiale. */
type Word = 'tech' | 'evolve' | 'mine' | 'fight';

export interface KeyPress {
  code: string;
  key: string;
  shiftKey?: boolean;
}

export const POWER_CODES = ['KeyQ', 'KeyW', 'KeyE'] as const;
const LETTERS: Record<string, Word> = { t: 'tech', v: 'evolve', m: 'mine', f: 'fight' };
const LETTER_CODES: Record<string, Word> = { KeyT: 'tech', KeyV: 'evolve', KeyM: 'mine', KeyF: 'fight' };
const NAMED: Record<string, Action> = {
  Space: { k: 'home' }, Home: { k: 'home' }, End: { k: 'fight' }, Enter: { k: 'chat' }, NumpadEnter: { k: 'chat' }, Tab: { k: 'scores' }, Escape: { k: 'menu' }, F1: { k: 'help' },
  ArrowLeft: { k: 'move', dir: -1 }, ArrowRight: { k: 'move', dir: 1 },
};

/** Ce que veut dire une touche, ou null. */
export function actionOf(e: KeyPress): Action | null {
  const named = NAMED[e.code];
  if (named) return named;
  const digit = /^(?:Digit|Numpad)([1-7])$/.exec(e.code);
  if (digit) {
    const index = Number(digit[1]) - 1;
    if (!e.shiftKey) return { k: 'train', index };
    return index < 5 ? { k: 'upgrade', index } : null;
  }
  const slot = (POWER_CODES as readonly string[]).indexOf(e.code);
  if (slot >= 0) return { k: 'power', slot: slot as 0 | 1 | 2 };
  const letter = e.key.toLowerCase();
  // Alphabet non latin : la lettre ne dit rien, on revient à la position.
  const word = /^[a-z]$/.test(letter) ? LETTERS[letter] : letter.length === 1 && !/^[\x20-\x7e]$/.test(letter) ? LETTER_CODES[e.code] : undefined;
  return word ? { k: word } : null;
}

type Trio = readonly [string, string, string];
/** Lettres réelles du trio des pouvoirs sur le clavier du joueur. */
export const powerKeys = signal<Trio>(['Q', 'W', 'E']);

type LayoutMap = { get(code: string): string | undefined };

/** Nom des touches du trio d'après la disposition du clavier ; sans elle, on devine d'après la langue. */
export function trioFor(map: LayoutMap | null, lang: 'fr' | 'en'): [string, string, string] {
  const guess = lang === 'fr' ? ['A', 'Z', 'E'] : ['Q', 'W', 'E'];
  return POWER_CODES.map((c, i) => map?.get(c)?.toUpperCase() || guess[i]!) as [string, string, string];
}

async function readLayout(): Promise<void> {
  powerKeys.value = trioFor(null, settings.value.lang);
  try {
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<LayoutMap> } }).keyboard;
    if (kb) powerKeys.value = trioFor(await kb.getLayoutMap(), settings.value.lang);
  } catch {
    // Non disponible ici : on garde la supposition, corrigée dès la première frappe.
  }
}

const BOARDS: readonly Trio[] = [['A', 'Z', 'E'], ['Q', 'W', 'E']];

/** Trio corrigé d'après une frappe : sur un clavier répandu, une seule lettre trahit les deux autres. */
export function relabel(trio: Trio, i: number, letter: string): Trio {
  if (trio[i] === letter) return trio;
  return BOARDS.find((b) => b[i] === letter) ?? (trio.map((k, j) => (j === i ? letter : k)) as unknown as Trio);
}

/** Une frappe dit la vérité sur le clavier, même quand le navigateur ne veut rien révéler. */
function correctLayout(e: KeyboardEvent): void {
  const i = (POWER_CODES as readonly string[]).indexOf(e.code);
  if (i >= 0 && /^[a-zàâéèêëîïôùûüç]$/i.test(e.key)) powerKeys.value = relabel(powerKeys.value, i, e.key.toUpperCase());
}

/* ───────────────────────── Écoute ───────────────────────── */

/** Bande sensible au bord de l'écran, en px. Au-dessus d'un panneau, seul le tout dernier pixel compte. */
const EDGE = 14;
const EDGE_ON_PANEL = 2;
/** Largeurs d'écran parcourues par seconde, et temps de mise en vitesse. */
const PAN_SPEED = 1.15;
const RAMP_S = 0.22;
const DRAG_START = 4;
/** Un doigt tremble plus qu'une souris avant de vraiment glisser. */
const FINGER_START = 10;
/** Durée d'affichage de ce qu'un doigt a touché, en ms : levé, il ne survole plus rien. */
const TOUCHED_MS = 6000;

const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

interface Point {
  x: number;
  y: number;
}
/** Ce que tiennent les doigts : le milieu des deux premiers, et leur écart, 1 s'il n'y en a qu'un. */
export function grip(fingers: Iterable<Point>): { x: number; gap: number } {
  const [a, b = a] = [...fingers] as [Point, Point?];
  return { x: (a.x + b.x) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
}

/** Branche souris, doigts et clavier. `root` est l'élément de l'interface : ce qui est dessus n'est pas le champ de bataille. */
export function listen(hud: HudModel, root: HTMLElement): () => void {
  void readLayout();
  const { view, session } = hud;
  const cam = view.camera;
  const held = new Set<-1 | 1>();
  let mouse = { x: -1, y: -1, inside: false, field: false };
  let drag: { x: number; moved: boolean; button: number } | null = null;
  let looked = 0;
  let ramp = 0;
  let last = 0;
  let frame = 0;

  /** Le pointeur est-il sur la scène, et non sur un panneau ou un autre écran ? */
  const onField = (t: EventTarget | null): boolean => t instanceof Element && !root.contains(t) && !t.closest('.tip, .btn, input, dialog');
  /** Un panneau plein écran est ouvert : le clavier lui appartient. */
  const modal = (): boolean => (hud.panel.value !== null && hud.panel.value !== 'tech') || hud.hold.value?.k === 'hostLost';

  /* ── Défilement ── */
  const edgeDir = (): number => {
    if (!settings.value.edgeScroll || !mouse.inside || drag || modal() || !document.hasFocus()) return 0;
    const band = mouse.field ? EDGE : EDGE_ON_PANEL;
    return mouse.x < band ? -1 : mouse.x >= innerWidth - band ? 1 : 0;
  };
  const tick = (now: number): void => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const keys = (held.has(1) ? 1 : 0) - (held.has(-1) ? 1 : 0);
    const dir = keys || edgeDir();
    ramp = dir ? Math.min(1, ramp + dt / RAMP_S) : 0;
    if (dir) {
      cam.pan(dir * cam.span * PAN_SPEED * ramp * dt);
      learn('camera');
    }
    frame = dir ? requestAnimationFrame(tick) : 0;
  };
  const wake = (): void => {
    if (frame || (!held.size && !edgeDir())) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  /* ── Souris ── */
  const down = (e: PointerEvent): void => {
    if (!onField(e.target) || modal()) return;
    if (e.pointerType === 'touch') return land(e);
    if (e.button === 0 && e.altKey && hud.me >= 0) {
      e.preventDefault();
      hud.wheel.value = { sx: e.clientX, sy: e.clientY, x: view.screenToWorld(e.clientX, e.clientY).x };
      return;
    }
    if (e.button === 0) return poke(e.clientX, e.clientY);
    // Le bouton du milieu lance sinon le défilement automatique du navigateur.
    e.preventDefault();
    drag = { x: e.clientX, moved: false, button: e.button };
  };
  /** Clic gauche ou toucher : lance le pouvoir en visée, sinon choisit ce qui est là. */
  const poke = (sx: number, sy: number): void => {
    if (hud.aim.value !== null) hud.cast(view.screenToWorld(sx, sy).x);
    else pickAt(sx, sy);
  };
  /** Désigne ce qui est sous la souris, ou ce qu'un doigt vient de toucher : anneau sur la scène, fiche dans la colonne de gauche. */
  const look = (): void => {
    const p = hud.aim.value !== null || modal() ? null : mouse.inside && mouse.field && !drag ? view.pick(mouse.x, mouse.y) : inHand();
    if (pickKey(p) === pickKey(hud.pointed.value)) return;
    hud.pointed.value = p;
    view.setHighlight(p);
  };
  hud.probe = look;
  const pickAt = (sx: number, sy: number): void => {
    const p = view.pick(sx, sy);
    if (p?.k === 'turret' && p.player === hud.me && hud.acting) {
      hud.audio.ui('open');
      hud.socket.value = p.socket;
    } else if (hud.wheel.value) hud.wheel.value = null;
  };
  const move = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return slide(e);
    mouse = { x: e.clientX, y: e.clientY, inside: true, field: onField(e.target) };
    if (drag) {
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < DRAG_START) return;
      drag.moved = true;
      drag.x = e.clientX;
      cam.pan((-dx * cam.span) / innerWidth);
      learn('camera');
      return;
    }
    if (hud.aim.value !== null && mouse.field) hud.aimAt(view.screenToWorld(e.clientX, e.clientY).x);
    // Chercher sous la souris coûte un parcours des troupes : pas plus de seize fois par seconde.
    if (e.timeStamp - looked > 60) {
      looked = e.timeStamp;
      look();
    }
    wake();
  };
  const up = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return lift(e);
    if (!drag || e.button !== drag.button) return;
    // Clic droit sans glisser : on renonce à ce qui était en cours.
    if (!drag.moved && e.button === 2) {
      hud.stopAim();
      hud.socket.value = null;
      hud.wheel.value = null;
    }
    drag = null;
  };
  const leave = (): void => {
    mouse = { ...mouse, inside: false };
  };
  const wheel = (e: WheelEvent): void => {
    if (!onField(e.target) || modal()) return;
    e.preventDefault();
    // Une molette crantée envoie de grands pas, un pavé tactile de petits : même formule pour les deux.
    cam.zoomBy(Math.exp(-Math.max(-160, Math.min(160, e.deltaY)) * 0.0014), e.clientX);
    learn('camera');
  };
  const noMenu = (e: MouseEvent): void => {
    if (typing(e.target)) return;
    e.preventDefault();
    // Un doigt qui s'attarde lit une fiche. Ce n'est pas un clic droit : il n'annule rien.
    if (touch.peek()) e.stopPropagation();
  };

  /* ── Doigts : un seul attrape le décor, deux le rapprochent, et un toucher bref vaut un clic gauche ── */
  const fingers = new Map<number, Point>();
  /** Doigt seul qui n'a pas encore glissé. */
  let still: number | null = null;
  let touched: Pick = null;
  let forget = 0;
  /** Ce qu'un doigt a touché, tant que c'est encore en scène. */
  const inHand = (): Pick => {
    const p = touched;
    return p?.k === 'unit' && !hud.state.units.some((u) => u.id === p.id) ? null : p;
  };
  const land = (e: PointerEvent): void => {
    leave();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    still = fingers.size === 1 ? e.pointerId : null;
    // La cible se pose sous le doigt, et suit le décor s'il glisse : on voit où tombera le pouvoir avant de le lancer.
    if (still !== null) hud.aimAt(view.screenToWorld(e.clientX, e.clientY).x);
  };
  const slide = (e: PointerEvent): void => {
    const from = fingers.get(e.pointerId);
    if (!from || (still !== null && Math.hypot(e.clientX - from.x, e.clientY - from.y) < FINGER_START)) return;
    still = null;
    const before = grip(fingers.values());
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = grip(fingers.values());
    cam.pan(((before.x - after.x) * cam.span) / innerWidth);
    if (fingers.size > 1) cam.zoomBy(after.gap / before.gap, after.x);
    learn('camera');
  };
  const lift = (e: PointerEvent): void => {
    const tap = still === e.pointerId && e.type === 'pointerup' && !modal();
    fingers.delete(e.pointerId);
    still = null;
    if (!tap) return;
    touched = hud.aim.value === null ? view.pick(e.clientX, e.clientY) : null;
    clearTimeout(forget);
    forget = window.setTimeout(() => (touched = null), TOUCHED_MS);
    look();
    poke(e.clientX, e.clientY);
  };

  /* ── Clavier ── */
  const press = (e: KeyboardEvent): void => {
    if (e.key === 'Alt') return e.preventDefault(); // sinon Windows donne le clavier à la barre de menus
    correctLayout(e);
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (typing(e.target)) return; // la saisie gère elle-même Entrée et Échap
    const a = actionOf(e);
    if (!a || (modal() && a.k !== 'menu')) return;
    if (a.k !== 'menu' || hud.panel.value || hud.aim.value !== null) e.preventDefault();
    if (a.k === 'move') {
      held.add(a.dir);
      return wake();
    }
    if (e.repeat) return;
    run(a);
  };
  const release = (e: KeyboardEvent): void => {
    const a = actionOf(e);
    if (a?.k === 'move') held.delete(a.dir);
    else if (a?.k === 'scores') hud.scores.value = false;
  };
  const run = (a: Exclude<Action, { k: 'move' }>): void => {
    switch (a.k) {
      case 'train':
        if (hud.acting) hud.order({ k: 'train', role: SHOP_ROLES[a.index]! }, 'train', root.querySelectorAll('.card')[a.index]);
        else hud.watch(a.index);
        return;
      case 'upgrade':
        hud.order({ k: 'upgradeRole', role: SHOP_ROLES[a.index] as BaseRole }, 'build', root.querySelectorAll('.card')[a.index]);
        return;
      case 'power': return hud.startAim(a.slot, root.querySelectorAll('.power')[a.slot]);
      case 'tech': return hud.open('tech');
      case 'evolve':
        hud.order({ k: 'evolve' }, 'evolve', root.querySelector('.evolution'));
        return;
      case 'mine':
        hud.order({ k: 'upgradeMine' }, 'build', root.querySelector('.mine'));
        return;
      case 'home': return hud.goTo(hud.homeX());
      case 'fight': return hud.goToFight();
      case 'chat':
        hud.chatOpen.value = true;
        return;
      case 'scores':
        hud.scores.value = true;
        return;
      case 'help': return hud.open('help');
      case 'menu':
        // Échap défait la dernière chose ouverte ; s'il n'y a rien, c'est la pause.
        if (hud.aim.value !== null) hud.stopAim();
        else if (hud.wheel.value) hud.wheel.value = null;
        else if (hud.socket.value !== null) hud.socket.value = null;
        else if (hud.panel.value) hud.back();
        else hud.open('menu');
        return;
    }
  };
  const blur = (): void => {
    held.clear();
    fingers.clear();
    hud.scores.value = false;
    drag = null;
    mouse = { ...mouse, inside: false };
  };

  addEventListener('pointerdown', down);
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('wheel', wheel, { passive: false });
  // En capture : avant les étiquettes, qui ont chacune leur clic droit.
  addEventListener('contextmenu', noMenu, true);
  addEventListener('keydown', press);
  addEventListener('keyup', release);
  addEventListener('blur', blur);
  document.documentElement.addEventListener('pointerleave', leave);
  const stopFocus = session.kind === 'local' ? pauseWhenAway(hud) : undefined;
  // La scène est la voisine de l'interface : leur parent leur donne à toutes deux le curseur de visée.
  const stage = root.parentElement;
  const stopCursor = effect(() => {
    const aiming = hud.aim.value !== null;
    if (stage) stage.style.cursor = aiming ? 'crosshair' : '';
  });
  return () => {
    stopCursor();
    if (stage) stage.style.cursor = '';
    cancelAnimationFrame(frame);
    removeEventListener('pointerdown', down);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    removeEventListener('wheel', wheel);
    removeEventListener('contextmenu', noMenu, true);
    removeEventListener('keydown', press);
    removeEventListener('keyup', release);
    removeEventListener('blur', blur);
    document.documentElement.removeEventListener('pointerleave', leave);
    clearTimeout(forget);
    hud.probe = () => {};
    stopFocus?.();
  };
}

/** Partie locale : fenêtre masquée ou téléphone redressé, partie en pause. Personne n'attend de l'autre côté. */
function pauseWhenAway(hud: HudModel): () => void {
  const hide = (): void => {
    if ((document.hidden || upright.value) && hud.acting && !hud.panel.value) hud.open('menu');
  };
  const stop = upright.subscribe(hide);
  document.addEventListener('visibilitychange', hide);
  return () => {
    stop();
    document.removeEventListener('visibilitychange', hide);
  };
}
