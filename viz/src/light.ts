// The light of „Визуализация“ and the colours it falls on, one for the live view and for „Рендер“.
import { Vector3 } from 'three';
import type { VizLight } from '@electro/shared/visualization.ts';

/** The colours of what the лампи light most, as it is made; in „Нощна схема“ they are greys, for the light to keep the colour of its група. */
export const OWN = { white: '#f6f4f0', furniture: '#d6d0c6', floor: '#cdae86' };
const GREYS: typeof OWN = { white: '#b9bcc4', furniture: '#aeb1b9', floor: '#9a9da5' };
/**
 * The light of the day, of the evening and of „Нощна схема“, which is only from outside: what is around the flat, the sky over and under it, the sun,
 * the лампи, the glass, and the colours of what they light. Inside,
 * where the ceilings stop the sun, the sky and the sun are stronger by day: the eye gets used to less light.
 */
export const TIMES: Record<VizLight['time'], { background: string; sky: string; under: string; skyPower: number; skyInside: number; side: number; sun: number; sunInside: number; lamps: number; glass: string; glassOpacity: number; colours: typeof OWN }> = {
  day: { background: '#eef0f3', sky: '#f5f8ff', under: '#e9e3da', skyPower: 2.3, skyInside: 3.1, side: 0.55, sun: 2.3, sunInside: 5, lamps: 0.15, glass: '#a9cbe0', glassOpacity: 0.22, colours: OWN },
  evening: { background: '#3b3f49', sky: '#ccd2e2', under: '#b8aa9c', skyPower: 0.62, skyInside: 0.62, side: 0.12, sun: 0, sunInside: 0, lamps: 1, glass: '#5b7391', glassOpacity: 0.3, colours: OWN },
  night: { background: '#2a2f3c', sky: '#8796c4', under: '#30374a', skyPower: 0.9, skyInside: 0.9, side: 0.18, sun: 0, sunInside: 0, lamps: 1.7, glass: '#5b7391', glassOpacity: 0.3, colours: GREYS },
};
/** A лампа: its colour, how strong its light is for 1 W, and how far it goes, m. */
export const LAMP = { color: '#ffe0bd', power: 0.75, reach: 14 };
/** The ground around the flat is this much under its floors, m, so that they do not flicker into each other. */
export const GROUND = 0.01;
/** Where the sun comes from: an ordinary direction, not that of the flat. */
export const SUN = new Vector3(-0.75, 1.25, 0.5).normalize();
export const SUN_COLOUR = '#fff4e6';
