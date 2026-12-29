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
 *
 * One in a Ниша is centimetres from the wall it washes, where a few points would be seen as spots: each lights as its whole share of
 * the line does. Its decay, under `WASH.decay`, holds half the length of the share, in cm by `WASH.decay`, and the angle in the plan to the wall. What is
 * behind it, over the board, it does not light: that is too near for the shadows. In „Рендер“ it is a point that moves along the line.
 */
const CONE = { decay: -2, edge: 0.42, full: 0.87, power: 3 }, FLAT = { decay: -1, power: 2 }, WASH = { decay: -10, power: 1 };
/** Whether a decay is of a ЛЕД лента in a Ниша, and whether of any that is not all round, in GLSL: between the numbers above, for rounding not to matter. */
export const isWash = (decay: string): string => `( ${decay} < -9.0 )`;
const isFlat = (decay: string): string => `( ${decay} < 0.0 && ${decay} > -1.5 )`, isCone = (decay: string): string => `( ${decay} <= -1.5 && ${decay} >= -9.0 )`;
/** Between these sines of the angle from straight down to the wall its light goes out: a little of it comes past the edge of the board. */
const EDGE = { from: '-0.25', to: '0.05' };
/** The decay of one in a Ниша from half the length of its share, m, and the way to the wall; and the two back from it, in GLSL. */
const washDecay = (half: number, { x, y }: { x: number; y: number }): number => WASH.decay * (1 + Math.round(half * 100)) - (Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI);
const washTurn = (decay: string): string => `mod( - ${decay}, 10.0 )`, washHalf = (decay: string): string => `max( ( floor( - ${decay} / 10.0 ) - 1.0 ) / 100.0, 0.01 )`;
/** How much of the light of a лампа goes where the cosine of the angle to straight down is `cos`, in GLSL. */
export const shapeOf = (decay: string, cos: string): string => `( ${isFlat(decay)} ? max( ${cos}, 0.0 ) : ${isCone(decay)} ? smoothstep( ${CONE.edge}, ${CONE.full}, ${cos} ) : 1.0 )`;
/** How much of the light of a лампа in a Ниша, by its decay, goes to a point it is in the direction `d` from, in „Рендер“; of any other лампа all of it. Without it many rays would look for it where the board stops it. */
export const WASHED = `float washed( float decay, vec3 d ) {
  if ( ! ${isWash('decay')} ) return 1.0;
  float turn = ${washTurn('decay')}, to = dot( d.xz, vec2( cos( turn ), sin( turn ) ) );
  return smoothstep( ${EDGE.from}, ${EDGE.to}, - to / max( length( vec2( to, d.y ) ), 1e-4 ) );
}`;
/** By what power of the distance it gets weaker, in GLSL. */
export const decayOf = (decay: string): string => `( ${decay} < 0.0 ? 2.0 : ${decay} )`;
/** Makes `p` the light of the лампа `l` from one of its `points`, `strength` times that of `LAMP`. */
export function shineAs(p: PointLight, l: Lamp, strength: number): void {
  const half = (l.line ?? []).reduce((L, { a, b }) => L + Math.hypot(b.x - a.x, b.y - a.y), 0) / l.points.length / 2;
  const shape = l.wall ? { decay: washDecay(half, l.wall), power: WASH.power } : l.kind === 'downlight' ? CONE : l.kind === 'profile' ? FLAT : { decay: 2, power: 1 };
  p.decay = shape.decay; p.intensity = l.watts / l.points.length * LAMP.power * strength * shape.power;
}
/** Puts the ways a лампа lights in the shader of three.js, before any material is compiled. */
export function lightShaped(): void {
  const was = 'light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );', chunk = ShaderChunk.lights_pars_begin;
  if (chunk.includes('pointLight.decay < 0.0')) return;
  if (!chunk.includes(was)) throw new Error('the shader of three.js has no light of a point');
  const up = 'dot( light.direction, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) )';
  // of a share of a line: what comes from all along it is added up, in closed form
  const wash = `
    float turn = ${washTurn('pointLight.decay')}, halfLength = ${washHalf('pointLight.decay')};
    vec3 toWall = ( viewMatrix * vec4( cos( turn ), 0.0, sin( turn ), 0.0 ) ).xyz, axis = ( viewMatrix * vec4( - sin( turn ), 0.0, cos( turn ), 0.0 ) ).xyz;
    float s = dot( lVector, axis ); vec3 across = lVector - axis * s; float far2 = max( dot( across, across ), 0.0025 );
    float s0 = s - halfLength, s1 = s + halfLength, r0 = sqrt( far2 + s0 * s0 ), r1 = sqrt( far2 + s1 * s1 );
    vec3 sum = across / far2 * ( s1 / r1 - s0 / r0 ) + axis * ( 1.0 / r0 - 1.0 / r1 );
    float all = length( sum );
    light.direction = sum / max( all, 1e-5 );
    light.color *= all / ( 2.0 * halfLength ) * smoothstep( ${EDGE.from}, ${EDGE.to}, dot( - across, toWall ) / sqrt( far2 ) ) * pow2( saturate( 1.0 - pow4( lightDistance / pointLight.distance ) ) );`;
  ShaderChunk.lights_pars_begin = chunk.replace(was, `if ${isWash('pointLight.decay')} {${wash}
  } else light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, ${decayOf('pointLight.decay')} ) * ${shapeOf('pointLight.decay', up)};`);
}
/** The ground around the flat is this much under its floors, m, so that they do not flicker into each other. */
export const GROUND = 0.01;
/** Where the sun comes from: an ordinary direction, not that of the flat. */
export const SUN = new Vector3(-0.75, 1.25, 0.5).normalize();
export const SUN_COLOUR = '#fff4e6';
