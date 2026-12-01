// Drawing actions shared by 2D and 3D: walls and cables are drafted point by point.
import { cornerPoints } from './belts.ts';
import { addCable, addWalls, editable } from './model.ts';
import { cleanPt, samePt } from './snap.ts';
import { app, snapOn, type Snap } from './state.ts';
import { render, toast, updateUI } from './ui.ts';

export function wallTap(p: Snap): void {
  if (!editable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'wall') { app.draft = { type: 'wall', pts: [{ x: p.x!, y: p.y! }] }; }
  else {
    const last = draft.pts[draft.pts.length - 1]!; if (Math.hypot(last.x - p.x!, last.y - p.y!) < 1e-6) { finishDraft(); return; }
    draft.pts.push({ x: p.x!, y: p.y! }); if (p.close) { finishDraft(); return; }
  }
  updateUI(); render();
}
export function cableTap(p: Snap): void {
  if (!editable()) return;
  const pt = cleanPt(p); const draft = app.draft;
  if (!draft || draft.type !== 'cable') { app.draft = { type: 'cable', pts: [pt] }; if (p.kind !== 'device') toast('Кабелът не започва от елемент. Може да го свържете после.'); }
  else {
    const last = draft.pts[draft.pts.length - 1]!; if (samePt(last, pt)) { finishDraft(); return; }
    // the corner points go in by themselves (§9 т. 3)
    draft.pts.push(...cornerPoints(app.S, last, pt, snapOn()), pt); if (p.kind === 'device') { finishDraft(); return; }
  }
  updateUI(); render();
}
export function finishDraft(): void {
  const draft = app.draft; if (!draft) return;
  if (draft.pts.length >= 2) { if (draft.type === 'wall') addWalls(draft.pts); else addCable(draft.pts); }
  else toast('Нужни са поне две точки');
  app.draft = null; updateUI(); render();
}
export function cancelDraft(): void { app.draft = null; updateUI(); render(); }
export function undoPoint(): void { const draft = app.draft; if (!draft) return; draft.pts.pop(); if (!draft.pts.length) app.draft = null; updateUI(); render(); }
