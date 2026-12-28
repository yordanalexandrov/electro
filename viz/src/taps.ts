/** Two taps are a double one when they are this close, ms. */
const WITHIN = 400;

/**
 * Calls `tapped` with the place of every click or tap: a press with no drag, by one finger or the main button. It comes at
 * once; `second` tells that it makes a double one with the tap before. The browser's own `dblclick` does not come for a
 * finger everywhere. `zone` is how near the second has to be, and how far a press goes before it is a drag, px.
 */
export function onTap(el: HTMLElement, zone: () => { grab: number; move: number }, tapped: (x: number, y: number, second: boolean) => void): void {
  /** the press that may still be a tap: null once it is a drag or there is another finger */
  let press: { id: number; x: number; y: number } | null = null, last: { t: number; x: number; y: number } | null = null;
  const held = new Set<number>(), far = (e: PointerEvent, from: { x: number; y: number }): number => Math.hypot(e.clientX - from.x, e.clientY - from.y);
  el.addEventListener('pointerdown', (e) => {
    held.add(e.pointerId);
    if (held.size === 1 && e.button === 0) press = { id: e.pointerId, x: e.clientX, y: e.clientY }; else press = last = null;
  });
  el.addEventListener('pointermove', (e) => { if (press && far(e, press) > zone().move) press = last = null; });
  el.addEventListener('pointercancel', (e) => { held.delete(e.pointerId); press = last = null; });
  el.addEventListener('pointerup', (e) => {
    const p = press; held.delete(e.pointerId); press = null;
    if (!p || p.id !== e.pointerId || far(e, p) > zone().move) { last = null; return; }
    const second = !!last && e.timeStamp - last.t < WITHIN && far(e, last) <= zone().grab;
    // a third one begins anew
    last = second ? null : { t: e.timeStamp, x: e.clientX, y: e.clientY };
    tapped(e.clientX, e.clientY, second);
  });
}
