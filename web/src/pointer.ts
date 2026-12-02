// The pointer as the editor sees it (spec #27, §16 т. 1, 6): the kind of the last event, and
// Режим писалка, kept for the device. The stages ask `role` what a press on the drawing does.
import { PALM_MS, penPrefAfter, pointerKind, roleOf, type PenPref, type Role } from './input.ts';
import { app, penMode } from './state.ts';

const LS_PEN = 'electro.penMode';
/** when the pen was last seen, hovering or down, ms */
let penAt = -Infinity;
/** the pens down now */
const pensDown = new Set<number>();
/** the touches taken for the palm, until they leave the screen */
const palms = new Set<number>();

/** The pen is on the screen or over it: a touch now is the palm. */
const penNear = (now: number): boolean => pensDown.size > 0 || now - penAt < PALM_MS;

/** What a press of `e` on the drawing does: draws (`tool`), only moves the view, or nothing (the palm). */
export const role = (e: PointerEvent): Role => roleOf(pointerKind(e.pointerType), penMode(), penNear(e.timeStamp || performance.now()));

/** Turns Режим писалка on or off from its button; the choice is kept for the device. */
export function setPenMode(on: boolean): void { app.penPref = on ? 'on' : 'off'; savePen(); }

function savePen(): void { try { if (app.penPref) localStorage.setItem(LS_PEN, app.penPref); } catch { /* ignore */ } }
function loadPen(): PenPref { try { const v = localStorage.getItem(LS_PEN); return v === 'on' || v === 'off' ? v : null; } catch { return null; } }

/**
 * Follows every pointer event on the page, before the drawing does: the kind of the last one,
 * the pen near, and Режим писалка on with the first touch of a pen. `changed` redraws what goes by them.
 * `penOn` is told when Режим писалка turned on by itself.
 */
export function initPointer(changed: () => void, penOn: () => void): void {
  app.penPref = loadPen();
  const note = (e: PointerEvent) => {
    const kind = pointerKind(e.pointerType), now = e.timeStamp || performance.now();
    if (kind === 'pen') {
      penAt = now;
      if (e.type === 'pointerdown') pensDown.add(e.pointerId);
      else if (e.type === 'pointerup' || e.type === 'pointercancel') pensDown.delete(e.pointerId);
    }
    let turnedOn = false;
    if (e.type === 'pointerdown') {
      const next = penPrefAfter(app.penPref, kind);
      if (next !== app.penPref) { app.penPref = next; savePen(); turnedOn = true; }
      // the palm in Режим писалка is not the last pointer: the pen is
      if (kind === 'touch' && penMode() && penNear(now)) palms.add(e.pointerId);
    }
    const palm = palms.has(e.pointerId);
    if (e.type === 'pointerup' || e.type === 'pointercancel') palms.delete(e.pointerId);
    if (!palm && kind !== app.pointer) { app.pointer = kind; changed(); }
    else if (turnedOn) changed();
    if (turnedOn) penOn();
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) window.addEventListener(type, note, { capture: true, passive: true });
}
