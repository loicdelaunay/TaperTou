import type { SimEvent } from '../sim/index';

/**
 * Sursaut d'une base très abîmée (événement `rally`) : les instants que se partagent le bâtiment qui bondit (bases), l'onde de
 * carton (fx) et les troupes qu'elle emporte (world). En secondes d'image depuis l'événement.
 */

/** Temps que met l'onde pour aller de la porte au bout de sa portée : vite d'abord, comme les troupes projetées, qui freinent. */
export const WAVE = 0.36;
/** Le bâtiment retombe sur ses fondations. Le bruitage y place son second choc (RALLY_FALL, dans audio/sfx/world.ts). */
export const TOUCHDOWN = 0.5;

/** Instant où l'onde passe à cette part de sa portée, 0..1. */
export const waveAt = (share: number): number => WAVE * (1 - Math.sqrt(1 - Math.max(0, Math.min(1, share))));

/** Ce coup vient-il de l'onde de choc du sursaut `wave`, survenu au même tick ? */
export const ofWave = (e: Extract<SimEvent, { k: 'hit' }>, wave: Extract<SimEvent, { k: 'rally' }>): boolean =>
  e.by === 'power' && e.fx === 'stomp' && e.dstKind === 1 && Math.abs(e.x - wave.x) < wave.r + 120;
