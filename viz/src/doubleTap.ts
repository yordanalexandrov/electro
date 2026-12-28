/** Two presses are a double when they are this close, ms. */
const WITHIN = 400;

/**
 * Calls `tapped` with the place of a double click or a double tap. The browser's own `dblclick` does not come for a
 * finger everywhere. `zone` is how near the second has to be, and how far a press goes before it is a drag, px.
 */
export function onDoubleTap(el: HTMLElement, zone: () => { grab: number; move: number }, tapped: (x: number, y: number) => void): void {
  let press: { id: number; x: number; y: number } | null = null, last: { t: number; x: number; y: number } | null = null;
  el.addEventListener('pointerdown', (e) => {
    // a second finger is for coming nearer
    if (!e.isPrimary || e.button !== 0) { press = last = null; return; }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointercancel', () => { press = last = null; });
  el.addEventListener('pointerup', (e) => {
    const p = press; press = null;
    if (!p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > zone().move) { last = null; return; }
    if (last && e.timeStamp - last.t < WITHIN && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= zone().grab) { last = null; tapped(e.clientX, e.clientY); return; }
    last = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  });
}
