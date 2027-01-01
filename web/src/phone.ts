// Телефонна подредба (spec #27, §16 т. 8–11): on a phone the drawing is on the whole screen and is only
// looked at, and the panel is a bottom sheet in three heights. Pure: layout.ts applies it to the page.
import type { ToolId } from './constants.ts';
import { ZONES } from './input.ts';
import type { SelKind } from '@electro/shared/validate.ts';

/** Телефонна подредба as the user left it on the device: ticked, taken off, or never touched. */
export type PhonePref = 'on' | 'off' | null;

/** Under this shorter side of the screen, CSS px, it is a phone (§16 т. 10). */
export const PHONE_MAX = 600;

/**
 * The tick is offered only on a screen small enough to be a phone. In DeX the screen is the monitor, so
 * there it is never offered and the layout is off (§16 т. 10).
 */
export const phoneOffered = (short: number): boolean => short < PHONE_MAX;

/** Телефонна подредба: on by itself on a small screen, until the user takes it off (§16 т. 10). */
export const phoneLayout = (short: number, pref: PhonePref): boolean => phoneOffered(short) && pref !== 'off';

/** On a phone nothing is drawn (§16 т. 9): of the tools, only those that look. */
export const toolOnPhone = (tool: ToolId): boolean => tool === 'select' || tool === 'pan';

/** The heights of the bottom sheet: folded (only the name of what is selected), half (the main properties), full (everything). */
export type SheetHeight = 'min' | 'half' | 'full';
const HEIGHTS: SheetHeight[] = ['min', 'half', 'full'];

/** A tap that selects an object opens the folded sheet to half (§16 т. 8); an open one stays. */
export const sheetAfterSelect = (h: SheetHeight): SheetHeight => (h === 'min' ? 'half' : h);

/** A press of the grip that moves less than this, px, is a tap (the zone of a finger, §16 т. 3). */
const TAP_MOVE = ZONES.touch.move;
/**
 * The grip let go of `dy` px from where it was pressed (up is negative): a tap goes to the next height,
 * and from the full one back to folded; a drag goes one height up or down.
 */
export function sheetAfterGrip(h: SheetHeight, dy: number): SheetHeight {
  const i = HEIGHTS.indexOf(h);
  if (Math.abs(dy) < TAP_MOVE) return HEIGHTS[(i + 1) % HEIGHTS.length]!;
  return HEIGHTS[Math.max(0, Math.min(HEIGHTS.length - 1, i + (dy < 0 ? 1 : -1)))]!;
}

/**
 * The fields of „Свойства“, by the name of what they set, that say where something is or how big: on a
 * phone they are only shown. The rest (the name, the Материал, the notes, …) is changed there too (§16 т. 9).
 */
const PLACE_FIELDS: Partial<Record<SelKind, readonly string[]>> = {
  beam: ['x1', 'y1', 'x2', 'y2', 'w', 'depth', 'off'],
  column: ['x', 'y', 'w', 'd', 'a'],
  hole: ['dia', 'z', 't'],
  ceiling: ['h'],
  lining: ['t1', 't2', 'depth', 'side'],
  zone: ['t1', 't2', 'z1', 'z2', 'x1', 'y1', 'x2', 'y2'],
  cable: ['pointZ'],
  device: ['z', 't', 'side', 'fed', 'gap'],
  wall: ['th'],
};
/** The field `field` of a `kind` is changed in Телефонна подредба: it does not move or size anything. */
export const fieldOnPhone = (kind: SelKind, field: string): boolean => !PLACE_FIELDS[kind]?.includes(field);

/** What is on the drawing, as against the tree of a Табло and the групи, which a phone changes too (§16 т. 9). */
export const onDrawing = (kind: SelKind): boolean => kind !== 'breaker' && kind !== 'circuit' && kind !== 'group';
