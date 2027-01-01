// Drawing actions shared by 2D and 3D: walls and cables are drafted point by point.
import type { CablePoint, CableSegment } from '@electro/shared';
import type { LiningAt, ZoneAt } from '@electro/shared/cavity.ts';
import type { NicheAt } from '@electro/shared/niche.ts';
import type { XY } from '@electro/shared/geometry.ts';
import { cornerPoints } from '@electro/shared/belts.ts';
import { askCableCircuit } from './boardsPanel.ts';
import { newCableCircuit } from '@electro/shared/circuits.ts';
import { addBeam, addCable, addCeiling, addLining, addNiche, addStrip, addWalls, addZone, commit, editable, layoutEditable, pushHistory, undo } from './model.ts';
import { cancelChoice, chooseCrossings, choiceOpen, type ChoiceHost } from './choice.ts';
import { cableById } from '@electro/shared/geometry.ts';
import { routeProblems, segmentCrossings, type Route } from '@electro/shared/obstacles.ts';
import { cableSegments, DEFAULT_SEGMENT } from '@electro/shared/segments.ts';
import { cleanPt } from '@electro/shared/drawing.ts';
import { samePt } from './snap.ts';
import { app, snapOn, type Snap } from './state.ts';
import { clearPointer, render, toast, updateUI } from './ui.ts';

export function wallTap(p: Snap): void {
  if (!layoutEditable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'wall') { app.draft = { type: 'wall', pts: [{ x: p.x!, y: p.y! }] }; }
  else {
    const last = draft.pts[draft.pts.length - 1]!; if (Math.hypot(last.x - p.x!, last.y - p.y!) < 1e-6) { finishDraft(); return; }
    draft.pts.push({ x: p.x!, y: p.y! }); if (p.close) { finishDraft(); return; }
  }
  updateUI(); render();
}
export function cableTap(p: Snap): void {
  if (!editable() || choiceOpen()) return;
  const pt = cleanPt(p); const draft = app.draft;
  if (!draft || draft.type !== 'cable') { app.draft = { type: 'cable', pts: [pt], segs: [] }; if (p.kind !== 'device') toast('Кабелът не започва от елемент. Може да го свържете после.'); }
  else {
    const last = draft.pts[draft.pts.length - 1]!; if (samePt(last, pt)) { finishDraft(); return; }
    // the corner points go in by themselves (§9 т. 3)
    const added = [...cornerPoints(app.S, last, pt, snapOn()), pt], from = draft.pts.length - 1;
    const r: Route = { name: 'Кабел', points: [...draft.pts, ...added], segments: [...draft.segs, ...added.map((): CableSegment => ({ ...DEFAULT_SEGMENT }))] };
    // „Отмени“ after a way taken at once (§9 т. 4) gives up the участък of this click, as Esc would, and
    // only while nothing changed since: `after` is the state it leaves, the draft or the Project
    let after: (() => boolean) | null = null;
    const take = (to: Route) => {
      draft.pts = to.points; draft.segs = to.segments;
      if (p.kind === 'device') { finishDraft(); const saved = JSON.stringify(app.S); after = () => !app.draft && JSON.stringify(app.S) === saved; }
      else { const pts = draft.pts, n = pts.length; after = () => app.draft === draft && draft.pts === pts && pts.length === n; updateUI(); render(); }
    };
    // at an obstacle the user chooses how the участък goes (§9 т. 4); Esc gives up only the участък
    if (!r.points.slice(from + 1).some((_, k) => segmentCrossings(app.S, r, from + k).length)) { take(r); return; }
    const before = { pts: draft.pts, segs: draft.segs };
    const host: ChoiceHost = {
      preview: (x) => { if (app.draft !== draft) return; draft.pts = x?.points ?? before.pts; draft.segs = x?.segments ?? before.segs; render(); },
      undo: () => {
        if (!after) { cancelChoice(); return; } // still choosing: give up the участък
        if (!after()) { toast(STALE); return; }
        if (app.draft === draft) { draft.pts = before.pts; draft.segs = before.segs; updateUI(); render(); } else undo();
      },
    };
    void chooseCrossings(r, from, host).then((to) => {
      if (app.draft !== draft) return;
      if (!to) { updateUI(); render(); return; }
      take(to);
    });
    return;
  }
  updateUI(); render();
}
/**
 * „Поправи“ (§9 т. 5): the choice of §9 т. 4 at every crossing of the Кабел that breaks a Проверка,
 * one after another; the Кабел changes once, at the end, as one step of undo.
 */
export async function fixCable(id: string): Promise<void> {
  if (!editable() || choiceOpen()) return;
  const c = cableById(app.S, id); if (!c) return;
  if (!routeProblems(app.S, c).length) { toast('Кабелът не пресича нищо, което да се поправи'); return; }
  const was = app.draft; let saved: string | null = null;
  const to = await chooseCrossings({ name: c.name, points: [...c.points], segments: cableSegments(c) }, 0, {
    problemsOnly: true,
    preview: (x) => { app.draft = x ? { type: 'cable', pts: x.points, segs: x.segments } : was; render(); },
    // „Отмени“ on a way taken at once: the whole „Поправи“, while it runs or until something else changes
    undo: () => { if (saved === null) cancelChoice(); else if (JSON.stringify(app.S) === saved) undo(); else toast(STALE); },
  });
  app.draft = was;
  const now = cableById(app.S, id);
  if (!to || !now || !editable()) { render(); return; }
  pushHistory(); now.points = to.points; now.segments = to.segments; app.sel = { kind: 'cable', id }; commit();
  saved = JSON.stringify(app.S);
}
/** What a late „Отмени“ is told: something changed after the way it would take back. */
const STALE = '„Отмени“ вече не важи: след това има промени. Ползвайте „Отмени“ горе (Ctrl+Z).';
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
/** „ЛЕД в профил“: each click is a point of the лента; a click on the last one, or Enter, ends it. `p` is snapped already. */
export function stripTap(p: XY): void {
  if (!editable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'strip') { app.draft = { type: 'strip', pts: [{ x: p.x, y: p.y }] }; updateUI(); render(); return; }
  const last = draft.pts[draft.pts.length - 1]!;
  if (Math.hypot(last.x - p.x, last.y - p.y) < 1e-6) { finishDraft(); return; }
  draft.pts.push({ x: p.x, y: p.y }); updateUI(); render();
}
/** „ЛЕД в ниша“: the first click on a край of an Окачен таван is the захранен край, the second on the same one the other end. */
export function nicheTap(at: NicheAt): void {
  if (!editable()) return;
  const draft = app.draft;
  if (!draft || draft.type !== 'niche') { app.draft = { type: 'niche', pts: [at] }; updateUI(); render(); return; }
  const a = draft.pts[0]!; app.draft = null; addNiche(a, at.along); updateUI(); render();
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
  if (draft.type === 'beam' || draft.type === 'lining' || draft.type === 'zone' || draft.type === 'niche') { cancelDraft(); return; }
  if (draft.type === 'ceiling') { app.draft = null; addCeiling(draft.pts.map((p) => [p.x, p.y])); updateUI(); render(); return; }
  if (draft.type === 'strip') {
    if (draft.pts.length < 2) { toast('Лентата има поне две точки: кликнете и другия ѝ край'); return; }
    app.draft = null; addStrip(draft.pts.map((p) => [p.x, p.y])); updateUI(); render(); return;
  }
  if (draft.pts.length >= 2) { if (draft.type === 'wall') addWalls(draft.pts); else addCableFrom(draft.pts, draft.segs); }
  else toast('Нужни са поне две точки');
  app.draft = null; updateUI(); render();
}
/** A new Cable takes the Верига of the device it starts from; from one with several, the user is asked (§6 т. 3). */
function addCableFrom(pts: CablePoint[], segs: CableSegment[]): void {
  const first = pts[0]!, pick = newCableCircuit(app.S, first.kind === 'device' ? first.deviceId : null);
  const c = addCable(pts, 'circuitId' in pick ? pick.circuitId : null, segs);
  if (c && 'ask' in pick) askCableCircuit(c.id, pick.ask);
}
export function cancelDraft(): void { app.draft = null; clearPointer(); updateUI(); render(); }
export function undoPoint(): void {
  const draft = app.draft; if (!draft) return; clearPointer(); draft.pts.pop();
  if (draft.type === 'cable') draft.segs = draft.segs.slice(0, Math.max(0, draft.pts.length - 1));
  if (!draft.pts.length) app.draft = null; updateUI(); render();
}
