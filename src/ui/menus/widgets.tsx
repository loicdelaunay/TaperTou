import type { LanConnection } from '../../app/contracts';
import type { ComponentChildren, CSSProperties, JSX } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { COLORS, colorOpen } from '../../app/profile';
import { PLAYER_COLORS } from '../../sim/index';
import { hash, tipFor, uiSound } from '../kit/index';
import { goBack, useBack, useFocus } from './keys';
import { Btn, Craft, Cutout, Glyph, Paper } from './paper';
import { say, tr } from './text';

/* ───────────────────────── Structure d'un écran ───────────────────────── */

/** Écran plein cadre. `overlay` : fenêtre posée par-dessus ; tout le reste devient alors inerte, au clavier comme à la souris. */
export function Screen({ name, children, overlay, label }: { name: string; children: ComponentChildren; overlay?: ComponentChildren; label: string }): JSX.Element {
  return (
    <main class={`m-ecran m-${name}`} aria-label={label}>
      <div class="m-contenu" inert={!!overlay}>{children}</div>
      {overlay}
    </main>
  );
}

/** Bandeau du haut : retour, titre, et ce que l'écran veut y ajouter. */
export function Header({ title, note, children }: { title: string; note?: ComponentChildren; children?: ComponentChildren }): JSX.Element {
  return (
    <header class="m-entete">
      <Btn sound="back" onClick={goBack}>
        <svg class="m-fleche" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4 5 12l9 8v-5h6V9h-6Z" fill="currentColor" /></svg>
        {tr('common.back')}
      </Btn>
      <div class={`m-titre ${note ? 'double' : ''}`}><h1>{title}</h1>{note}</div>
      {children}
    </header>
  );
}

/** Fenêtre : une feuille scotchée par-dessus l'écran. Échap et le bouton de fermeture passent par onClose. */
export function Modal({ title, children, onClose, class: cls = '', sheet = 'bulle', seed = 12 }: {
  title: string; children: ComponentChildren; onClose: () => void; class?: string; sheet?: 'bulle' | 'kraft'; seed?: number;
}): JSX.Element {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // Relevé pendant le rendu : juste après, un bouton de la fenêtre aura pris la main.
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useBack(onClose);
  useEffect(() => {
    // Ouverte d'elle-même pendant que le joueur écrit : l'Entrée ou l'espace de sa phrase ne doit pas presser un bouton.
    if (before instanceof HTMLInputElement || !box.current?.contains(document.activeElement)) box.current?.focus();
    return () => {
      // Juste après le rendu : à cet instant, l'écran du dessous est peut-être encore inerte et refuserait la main.
      setTimeout(() => {
        if (before?.isConnected && document.activeElement === document.body) before.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <div class="m-voile" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} class={`m-fenetre ${cls}`}>
        <Paper sheet={sheet} seed={seed} skew={7}>
          <Craft bit="tape" class="g" /><Craft bit="tape" class="d" />
          <h2 id={id}>{title}</h2>
          {children}
        </Paper>
      </div>
    </div>
  );
}

/** Quitter une partie en réseau se confirme, du salon comme de l'écran de fin : chez l'hôte, elle ferme pour tout le monde. */
export function LeaveRoom({ conn, onLeave, onStay }: { conn: LanConnection; onLeave: () => void; onStay: () => void }): JSX.Element {
  // En ligne, la partie survit à son hôte : un autre joueur prend la suite.
  const heir = conn.isHost && conn.code !== null;
  const host = conn.isHost && !heir;
  return (
    <Modal title={tr(host ? 'lan.leave.host' : 'lan.leave')} class="m-petite" onClose={onStay}>
      <p>{tr(host ? 'lan.leave.host.text' : heir ? 'online.leave.host' : 'lan.leave.text')}</p>
      <div class="m-boutons">
        <Btn sheet="baffe" autoFocus onClick={onLeave}>{tr(host ? 'lan.leave.host.yes' : 'lan.leave.yes')}</Btn>
        <Btn sound="back" onClick={onStay}>{tr('leave.stay')}</Btn>
      </div>
    </Modal>
  );
}

/* ───────────────────────── Réglages ───────────────────────── */

export interface Option<T> {
  v: T;
  label: ComponentChildren;
  tip?: ComponentChildren;
  /** Nom lu par les lecteurs d'écran si l'étiquette n'est qu'un dessin. */
  name?: string;
  disabled?: boolean;
}

/** Choix unique, en étiquettes côte à côte. L'étiquette choisie est jaune et surélevée. */
export function Choice<T extends string | number | boolean>({ label, value, options, onPick, disabled = false, class: cls = '' }: {
  label: string; value: T; options: readonly Option<T>[]; onPick: (v: T) => void; disabled?: boolean; class?: string;
}): JSX.Element {
  return (
    <div class={`m-choix ${cls}`} role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={String(o.v)} type="button" role="radio" aria-checked={o.v === value} disabled={disabled || o.disabled === true}
          class="m-papier"
          {...(o.name ? { 'aria-label': o.name } : {})} {...(o.tip ? tipFor(o.tip) : {})}
          onMouseEnter={() => o.v !== value && uiSound.play('hover')}
          onClick={() => {
            if (o.v === value) return;
            uiSound.play('click');
            onPick(o.v);
          }}
        >
          <Cutout seed={hash(String(o.v)) + i} skew={3} />
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Valeur prise dans une liste ordonnée, avec une flèche de chaque côté. La largeur ne dépend pas du texte affiché. */
export function Stepper({ label, value, names, onStep, min = 0, disabled = false, wide = false }: {
  label: string; value: number; names: readonly string[]; onStep: (i: number) => void; min?: number; disabled?: boolean; wide?: boolean;
}): JSX.Element {
  const arrow = (by: -1 | 1): JSX.Element => (
    <button
      type="button" class="m-papier m-pas" disabled={disabled || value + by < min || value + by >= names.length} aria-label={tr(by < 0 ? 'step.less' : 'step.more', { label })}
      onClick={() => {
        uiSound.play('click');
        onStep(value + by);
      }}
    >
      <Cutout seed={hash(label) + by} skew={2} />
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={by < 0 ? 'M15 5 8 12l7 7' : 'm9 5 7 7-7 7'} fill="none" stroke="currentColor" stroke-width="4" /></svg>
    </button>
  );
  return (
    <div class={`m-pasapas ${wide ? 'large' : ''}`} role="group" aria-label={label}>
      {arrow(-1)}
      <output>
        {names.map((n, i) => <span key={n} class={i === value ? '' : 'autre'} aria-hidden={i !== value}>{n}</span>)}
      </output>
      {arrow(1)}
    </div>
  );
}

export function Switch({ label, on, onFlip, hint, disabled = false }: { label: string; on: boolean; onFlip: (on: boolean) => void; hint?: string; disabled?: boolean }): JSX.Element {
  return (
    <button
      type="button" role="switch" aria-checked={on} class="m-bascule" disabled={disabled}
      onClick={() => {
        uiSound.play('click');
        onFlip(!on);
      }}
    >
      <span class="m-levier" aria-hidden="true"><i /><b>{on ? tr('common.yes') : tr('common.no')}</b></span>
      <span class="m-nom">{label}{hint && <small>{hint}</small>}</span>
    </button>
  );
}

export function Slider({ label, value, onSlide, min = 0, max = 1, step = 0.05, show, disabled = false }: {
  label: string; value: number; onSlide: (v: number) => void; min?: number; max?: number; step?: number; show: string; disabled?: boolean;
}): JSX.Element {
  const id = useId();
  return (
    <div class="m-curseur">
      <label for={id}>{label}</label>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-valuetext={show}
        style={{ '--part': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        onInput={(e) => onSlide(Number(e.currentTarget.value))}
        onChange={() => uiSound.play('click')}
      />
      <output for={id}>{show}</output>
    </div>
  );
}

/** Champ de texte écrit à la main sur une bande de papier. */
export function Field({ label, value, onType, onEnter, placeholder = '', max = 40, autoFocus = false, hideLabel = false, secret = false, fill = 'off', class: cls = '' }: {
  label: string; value: string; onType: (v: string) => void; onEnter?: () => void; placeholder?: string; max?: number; autoFocus?: boolean;
  hideLabel?: boolean; class?: string;
  /** Caché à qui regarde par-dessus l'épaule. */
  secret?: boolean;
  /** Ce qu'un gestionnaire de mots de passe peut y écrire. */
  fill?: 'off' | 'username' | 'current-password' | 'new-password';
}): JSX.Element {
  const id = useId();
  const ref = useFocus<HTMLInputElement>(autoFocus);
  useEffect(() => {
    // Le texte proposé d'office s'efface dès qu'on écrit le sien.
    if (autoFocus) ref.current?.select();
  }, []);
  return (
    <div class={`m-champ ${cls}`}>
      <label for={id} class={hideLabel ? 'm-cache' : ''}>{label}</label>
      <input
        ref={ref} id={id} {...({ type: secret ? 'password' : 'text' } as { type: 'text' })} value={value} maxLength={max} placeholder={placeholder} spellcheck={false} autocomplete={fill} autocapitalize={fill === 'off' ? undefined : 'none'}
        onInput={(e) => onType(e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
      />
    </div>
  );
}

/** Nuancier : des échantillons de tissu. Le nom de la couleur est toujours accessible, au survol et au clavier. */
export function Swatches({ label, value, onPick, level, taken = [], class: cls = '' }: {
  label: string; value: number; onPick: (color: number) => void;
  /** Niveau du joueur : les couleurs qu'il n'a pas encore sont cadenassées. Absent = toutes disponibles. */
  level?: number; taken?: readonly number[]; class?: string;
}): JSX.Element {
  return (
    <div class={`m-nuancier ${cls}`} role="radiogroup" aria-label={label}>
      {PLAYER_COLORS.map((c, i) => {
        const locked = level !== undefined && !colorOpen(i, level) && i !== value;
        const busy = !locked && i !== value && taken.includes(i);
        const name = say(COLORS[i]!.name);
        const why = locked ? tr('color.level', { n: COLORS[i]!.level }) : busy ? tr('color.taken') : '';
        return (
          <button
            key={c} type="button" role="radio" aria-checked={i === value} aria-disabled={locked || busy} aria-label={why ? `${name}, ${why}` : name}
            class={`m-tissu ${locked ? 'verrou' : ''} ${busy ? 'pris' : ''}`} style={{ '--c': c } as CSSProperties}
            {...tipFor(<><b>{name}</b>{why && <p>{why}</p>}</>)}
            onClick={() => {
              if (locked || busy) return uiSound.play('error');
              uiSound.play('click');
              onPick(i);
            }}
          >
            <i />
            {locked && <Glyph name="lock" size={1.12} />}
            {i === value && <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 6L20 6" fill="none" stroke="var(--encre)" stroke-width="4.5" /></svg>}
          </button>
        );
      })}
    </div>
  );
}
