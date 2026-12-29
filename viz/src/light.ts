// The light of „Визуализация“ and the colours it falls on, one for the live view and for „Рендер“.
import { ShaderChunk, Vector3, type PointLight } from 'three';
import type { Lamp, VizLight } from '@electro/shared/visualization.ts';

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
/**
 * Which way a лампа lights. The light of each is a `PointLight`, for all лампи to share one set of lights: with another
 * number of one kind of them every material is compiled anew. A decay under 0 tells the shaders, of the live view and of
 * „Рендер“, that it is not all round. A Луна lights in a cone down, which goes out between the angles with these cosines. A
 * ЛЕД лента in a Профил is flat: it lights down and to the sides, the less the farther from straight down, and not the ceiling
 * it is on. Each is `power` times stronger straight down than one all round, as its light is gathered.
 */
const CONE = { decay: -2, edge: 0.42, full: 0.87, power: 3 }, FLAT = { decay: -1, power: 2 };
/** How much of the light of a лампа goes where the cosine of the angle to straight down is `cos`, in GLSL. */
export const shapeOf = (decay: string, cos: string): string => `( ${decay} >= 0.0 ? 1.0 : ${decay} > -1.5 ? max( ${cos}, 0.0 ) : smoothstep( ${CONE.edge}, ${CONE.full}, ${cos} ) )`;
/** By what power of the distance it gets weaker, in GLSL. */
export const decayOf = (decay: string): string => `( ${decay} < 0.0 ? 2.0 : ${decay} )`;
/** Makes `p` the light of the лампа `l` from one of its `points`, `strength` times that of `LAMP`. */
export function shineAs(p: PointLight, l: Lamp, strength: number): void {
  const shape = l.kind === 'downlight' ? CONE : l.kind === 'profile' ? FLAT : { decay: 2, power: 1 };
  p.decay = shape.decay; p.intensity = l.watts / l.points.length * LAMP.power * strength * shape.power;
}
/** Puts the ways a лампа lights in the shader of three.js, before any material is compiled. */
export function lightShaped(): void {
  const was = 'getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay )', chunk = ShaderChunk.lights_pars_begin;
  if (chunk.includes('pointLight.decay < 0.0')) return;
  if (!chunk.includes(was)) throw new Error('the shader of three.js has no light of a point');
  const up = 'dot( light.direction, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) )';
  ShaderChunk.lights_pars_begin = chunk.replace(was, `getDistanceAttenuation( lightDistance, pointLight.distance, ${decayOf('pointLight.decay')} ) * ${shapeOf('pointLight.decay', up)}`);
}
/** The ground around the flat is this much under its floors, m, so that they do not flicker into each other. */
export const GROUND = 0.01;
/** Where the sun comes from: an ordinary direction, not that of the flat. */
export const SUN = new Vector3(-0.75, 1.25, 0.5).normalize();
export const SUN_COLOUR = '#fff4e6';
