// The width of the side panel on a computer: its left edge is dragged, and how wide it was left is kept for the device,
// not in the Project. Dragged well under the narrowest it folds, and only the edge stays.
import { $ } from './util.ts';

/** Its widths, CSS px: the ordinary one, the narrowest, and what is left of the window for the drawing with the tools. */
export const SIDE = { usual: 320, min: 220, stage: 420 };
const LS_SIDE = 'electro.sideWidth';
/** How far an arrow key moves the edge, px. */
const STEP = 20;

const widest = (window: number): number => Math.max(SIDE.min, window - SIDE.stage);
/** The width the panel gets when its edge is dragged to `width`, in a window this wide; 0 folds it. */
export const sideAfterDrag = (width: number, window: number): number => (width < SIDE.min / 2 ? 0 : Math.round(Math.min(widest(window), Math.max(SIDE.min, width))));
/** The width shown for the one that is kept: a smaller window may not have the room for it now. */
export const sideShown = (kept: number | null, window: number): number => (kept === null || !(kept >= 0) ? SIDE.usual : sideAfterDrag(kept, window));

function load(): number | null { try { const v = localStorage.getItem(LS_SIDE); return v === null ? null : Number(v); } catch { return null; } }

let unfold = (): void => {};
/** Opens the panel to the width it had when it is folded to its edge; else nothing. */
export const unfoldSide = (): void => unfold();

/** Binds the edge of the panel: a drag, the arrows, and a double click or Enter to fold it or open it. `changed` redraws what goes by its width. */
export function initSideWidth(changed: () => void): void {
  const edge = $('sideEdge'), root = $('app');
  let kept = load(), open = kept || SIDE.usual;
  const shown = (): number => sideShown(kept, window.innerWidth);
  function apply(): void {
    const w = shown();
    root.style.setProperty('--side', w + 'px'); root.classList.toggle('folded', !w);
    edge.setAttribute('aria-valuenow', String(w)); edge.setAttribute('aria-valuemax', String(widest(window.innerWidth)));
  }
  function set(width: number): void { kept = width; apply(); }
  function done(): void {
    // the width it was let go at, not one it went through on the way to folding
    if (kept) open = kept;
    try { localStorage.setItem(LS_SIDE, String(kept ?? SIDE.usual)); } catch { /* ignore */ }
    changed();
  }
  const toggle = (): void => { set(shown() ? 0 : open); done(); };

  unfold = () => { if (!shown()) toggle(); };

  /** the pointer that drags, and how far from the edge it took hold of it */
  let drag: { id: number; x: number; off: number; from: number | null; moved: boolean } | null = null;
  edge.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    drag = { id: e.pointerId, x: e.clientX, off: window.innerWidth - shown() - e.clientX, from: kept, moved: false };
    edge.setPointerCapture(e.pointerId);
  });
  edge.addEventListener('pointermove', (e) => {
    if (drag?.id !== e.pointerId) return;
    // a click that trembles is not a drag
    if (!drag.moved && Math.abs(e.clientX - drag.x) < 4) return;
    drag.moved = true; set(sideAfterDrag(window.innerWidth - e.clientX - drag.off, window.innerWidth));
  });
  edge.addEventListener('pointerup', (e) => { if (drag?.id !== e.pointerId) return; const { moved } = drag; drag = null; if (moved) done(); });
  edge.addEventListener('pointercancel', (e) => { if (drag?.id !== e.pointerId) return; kept = drag.from; drag = null; apply(); });
  edge.addEventListener('dblclick', toggle);
  edge.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowLeft' ? STEP : e.key === 'ArrowRight' ? -STEP : 0;
    if (by) { const w = shown(); set(w ? (w + by < SIDE.min ? 0 : sideAfterDrag(w + by, window.innerWidth)) : by > 0 ? SIDE.min : 0); done(); } else if (e.key === 'Enter') toggle(); else return;
    // the arrows turn the view otherwise
    e.preventDefault(); e.stopPropagation();
  });
  window.addEventListener('resize', apply);
  apply();
}
