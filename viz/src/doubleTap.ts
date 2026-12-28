/** Two presses count as one double when they are this close, ms and px, and a press that moved farther is a drag. */
const WITHIN = 400, CLOSE = { mouse: 8, finger: 28 }, STILL = { mouse: 5, finger: 12 };

/**
 * Calls `tapped` with the place of a double click or a double tap. The browser's own `dblclick` does not come for a
 * finger everywhere.
 */
export function onDoubleTap(el: HTMLElement, tapped: (x: number, y: number) => void): void {
  let press: { id: number; x: number; y: number } | null = null, last: { t: number; x: number; y: number } | null = null;
  const kind = (e: PointerEvent): 'mouse' | 'finger' => (e.pointerType === 'touch' ? 'finger' : 'mouse');
  el.addEventListener('pointerdown', (e) => {
    // a second finger is for coming nearer
    if (!e.isPrimary || e.button !== 0) { press = last = null; return; }
    press = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointercancel', () => { press = last = null; });
  el.addEventListener('pointerup', (e) => {
    const p = press; press = null;
    if (!p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > STILL[kind(e)]) { last = null; return; }
    if (last && e.timeStamp - last.t < WITHIN && Math.hypot(e.clientX - last.x, e.clientY - last.y) < CLOSE[kind(e)]) { last = null; tapped(e.clientX, e.clientY); return; }
    last = { t: e.timeStamp, x: e.clientX, y: e.clientY };
  });
}
