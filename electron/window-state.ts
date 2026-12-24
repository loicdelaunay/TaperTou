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
const WIDTH = 1600;
const HEIGHT = 900;
/** Part de la barre de titre qui doit rester visible pour qu'on puisse attraper la fenêtre, et hauteur de cette barre. */
const VISIBLE = 120;
const TITLE_BAR = 32;

/** Sur un petit écran, ou un portable à l'affichage agrandi, la taille habituelle ferait sortir la barre de titre par le haut. */
export function defaultSize(area: { width: number; height: number }): { width: number; height: number } {
  return { width: Math.min(WIDTH, area.width), height: Math.min(HEIGHT, area.height) };
}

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
  const visible = sound && screens.some((s) => overlap(b.x, b.width, s.x, s.width) >= VISIBLE && overlap(b.y, TITLE_BAR, s.y, s.height) >= TITLE_BAR / 2);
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
