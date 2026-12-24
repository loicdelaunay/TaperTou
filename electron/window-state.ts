/** Taille, position et mode de la fenêtre, retrouvés au lancement suivant. */
import { readFileSync, writeFileSync } from 'node:fs';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface WindowState {
  /** null : centrée, à la taille par défaut. */
  bounds: Rect | null;
  maximized: boolean;
  fullscreen: boolean;
}

export const MIN_WIDTH = 1024;
export const MIN_HEIGHT = 640;
/** Part de la fenêtre qui doit rester visible pour qu'on puisse l'attraper. */
const VISIBLE = 120;

/** `screens` : zones de travail des écrans branchés aujourd'hui ; celui d'hier a pu disparaître. */
export function restoreState(json: string, screens: readonly Rect[]): WindowState {
  let raw: Partial<WindowState> | null = null;
  try {
    raw = JSON.parse(json) as Partial<WindowState> | null;
  } catch {
    // Fichier absent ou abîmé : valeurs par défaut.
  }
  const b = raw?.bounds;
  const sound = b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width >= MIN_WIDTH && b.height >= MIN_HEIGHT;
  const overlap = (from: number, size: number, start: number, length: number): number => Math.min(from + size, start + length) - Math.max(from, start);
  const visible = sound && screens.some((s) => overlap(b.x, b.width, s.x, s.width) >= VISIBLE && overlap(b.y, b.height, s.y, s.height) >= VISIBLE);
  return { bounds: visible ? b : null, maximized: raw?.maximized === true, fullscreen: raw?.fullscreen !== false };
}

export function readState(file: string, screens: readonly Rect[]): WindowState {
  let json = '';
  try {
    json = readFileSync(file, 'utf8');
  } catch {
    // Premier lancement.
  }
  return restoreState(json, screens);
}

export function writeState(file: string, state: WindowState): void {
  try {
    writeFileSync(file, JSON.stringify(state));
  } catch {
    // Dossier protégé ou disque plein : la fenêtre s'ouvrira simplement à sa taille par défaut.
  }
}
