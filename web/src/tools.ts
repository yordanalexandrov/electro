// Drawing actions shared by 2D and 3D: walls and cables are drafted point by point.
import type { CablePoint } from '@electro/shared';
import type { LiningAt, ZoneAt } from './cavity.ts';
import type { XY } from './geometry.ts';
import { cornerPoints } from './belts.ts';
import { askCableCircuit } from './boardsPanel.ts';
import { newCableCircuit } from './circuits.ts';
import { addBeam, addCable, addCeiling, addLining, addWalls, addZone, editable } from './model.ts';
import { cleanPt, samePt } from './snap.ts';
import { app, snapOn, type Snap } from './state.ts';
import { clearPointer, render, toast, updateUI } from './ui.ts';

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
/** „Греда“: the first click starts it, the second ends it (§8 т. 3); `p` is snapped already. */
export function beamTap(p: { x: number; y: number }): void {
  if (!editable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'beam') { app.draft = { type: 'beam', pts: [{ x: p.x, y: p.y }] }; updateUI(); render(); return; }
  const a = draft.pts[0]!; app.draft = null; addBeam(a, p); updateUI(); render();
}
/**
 * „Окачен таван“: each click is a corner (§8 т. 3); a click on the first corner (`close`) or on the
 * last one, or Enter, closes the polygon. `p` is snapped already.
 */
export function ceilingTap(p: XY & { close?: boolean }): void {
  if (!editable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'ceiling') { app.draft = { type: 'ceiling', pts: [{ x: p.x, y: p.y }] }; updateUI(); render(); return; }
  const last = draft.pts[draft.pts.length - 1]!;
  if (p.close || Math.hypot(last.x - p.x, last.y - p.y) < 1e-6) { finishDraft(); return; }
  draft.pts.push({ x: p.x, y: p.y }); updateUI(); render();
}
/** „Обшивка“: the first click on a wall starts it, the second on the same wall ends it (§8 т. 3). */
export function liningTap(at: LiningAt): void {
  if (!editable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'lining') { app.draft = { type: 'lining', pts: [at] }; updateUI(); render(); return; }
  const a = draft.pts[0]!; app.draft = null; addLining(a, at, snapOn()); updateUI(); render();
}
/** „Забранена зона“: two clicks on one surface are two opposite corners of it (§8 т. 3). */
export function zoneTap(at: ZoneAt): void {
  if (!editable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'zone') { app.draft = { type: 'zone', pts: [at] }; updateUI(); render(); return; }
  const a = draft.pts[0]!; app.draft = null; addZone(a, at); updateUI(); render();
}
export function finishDraft(): void {
  const draft = app.draft; if (!draft) return;
  if (draft.type === 'beam' || draft.type === 'lining' || draft.type === 'zone') { cancelDraft(); return; }
  if (draft.type === 'ceiling') { app.draft = null; addCeiling(draft.pts.map((p) => [p.x, p.y])); updateUI(); render(); return; }
  if (draft.pts.length >= 2) { if (draft.type === 'wall') addWalls(draft.pts); else addCableFrom(draft.pts); }
  else toast('Нужни са поне две точки');
  app.draft = null; updateUI(); render();
}
/** A new Cable takes the Верига of the device it starts from; from one with several, the user is asked (§6 т. 3). */
function addCableFrom(pts: CablePoint[]): void {
  const first = pts[0]!, pick = newCableCircuit(app.S, first.kind === 'device' ? first.deviceId : null);
  const c = addCable(pts, 'circuitId' in pick ? pick.circuitId : null);
  if (c && 'ask' in pick) askCableCircuit(c.id, pick.ask);
}
export function cancelDraft(): void { app.draft = null; clearPointer(); updateUI(); render(); }
export function undoPoint(): void { const draft = app.draft; if (!draft) return; clearPointer(); draft.pts.pop(); if (!draft.pts.length) app.draft = null; updateUI(); render(); }
