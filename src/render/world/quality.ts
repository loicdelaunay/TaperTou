import type { Settings } from '../../app/contracts';

/**
 * Nombre de pixels réellement calculés. Au-delà, un portable avec puce graphique intégrée ne tient plus 60 images
 * par seconde ; le plafond porte sur la surface, car un écran 4K à 100 % coûte autant qu'un écran 1080p à 200 %.
 */
const LIMITS: Record<Settings['quality'], { ratio: number; pixels: number }> = {
  low: { ratio: 1, pixels: 1280 * 720 },
  medium: { ratio: 1.5, pixels: 1920 * 1200 },
  high: { ratio: 2, pixels: 3840 * 2160 },
};

export function canvasResolution(quality: Settings['quality'], w: number, h: number, dpr = globalThis.devicePixelRatio || 1): number {
  const { ratio, pixels } = LIMITS[quality];
  const fit = Math.sqrt(pixels / Math.max(1, w * h));
  return Math.max(0.5, Math.min(dpr, ratio, fit));
}
