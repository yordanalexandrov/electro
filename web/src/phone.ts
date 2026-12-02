// Телефонна подредба (spec #27, §16 т. 8–11): on a phone the drawing is on the whole screen and is only
// looked at, and the panel is a bottom sheet in three heights. Pure: layout.ts applies it to the page.
import type { ToolId } from './constants.ts';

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

/** A tap of the grip: the next height, and from the full one back to folded. */
export const sheetNext = (h: SheetHeight): SheetHeight => HEIGHTS[(HEIGHTS.indexOf(h) + 1) % HEIGHTS.length]!;

/** How far the grip is dragged before the sheet takes another height, px. */
const DRAG_STEP = 40;
/** A drag of the grip by `dy` px (up is negative): one height up or down, none for a short one. */
export function sheetAfterDrag(h: SheetHeight, dy: number): SheetHeight {
  const i = HEIGHTS.indexOf(h), step = dy <= -DRAG_STEP ? 1 : dy >= DRAG_STEP ? -1 : 0;
  return HEIGHTS[Math.max(0, Math.min(HEIGHTS.length - 1, i + step))]!;
}
