// The 2D sheets on the stage: the План (top view, drawn by planSvg.ts) and the Разгъвка
// (a face of a wall, drawn by elevation.ts), with hit testing and pointer input.
// Both are SVG with a px-per-metre view; on the Разгъвка the world point is (u, H − z).
import type { DeviceType } from '@electro/shared';
import { CABLE_TYPES, isDeviceTool, TYPES } from './constants.ts';
import { dragOnFace, fitFace, frameOf, hitFace, pickFaceDrag, placeOnFace, renderElevation, snapFaceCable, type FaceDrag, type Frame } from './elevation.ts';
import { bounds, cableById, distSeg, nearestWall, ptRP, wallById } from './geometry.ts';
import { addDevice, commit, pushHistory } from './model.ts';
import { renderPlan } from './planSvg.ts';
import { applyDrag2, lastDraftPt, nearestDevice2, snapCable, snapDevicePlace, snapWallPoint, thr, type Drag } from './snap.ts';
import { app, type Snap } from './state.ts';
import { C, readColors } from './theme.ts';
import { cableTap, wallTap } from './tools.ts';
import { toast } from './ui.ts';
import { $, clamp, cm, fmt } from './util.ts';
import { checkMarks } from './validate.ts';

/** The Plan's box on the stage: it takes the pointer, and its size is the drawing's. */
export let planEl: HTMLElement;
let svg: SVGSVGElement;

const isElev = () => app.viewMode === 'elev';
/** The view of the sheet on the stage. */
export const sheetView = () => (isElev() ? app.elev.view : app.view);
function toWorld(sx: number, sy: number) { const v = sheetView(); return { x: (sx - v.ox) / v.s, y: (sy - v.oy) / v.s }; }
function evPos(e: { clientX: number; clientY: number }) { const r = planEl.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }
export function zoomAt(f: number, sx: number, sy: number): void { const view = sheetView(); const w = toWorld(sx, sy); view.s = clamp(view.s * f, 15, 600); view.ox = sx - w.x * view.s; view.oy = sy - w.y * view.s; draw2D(); }
export function fit2D(): void {
  if (isElev()) { const f = elevFrame(); if (f && planEl.clientWidth && planEl.clientHeight) Object.assign(app.elev.view, fitFace(f, planEl.clientWidth, planEl.clientHeight, 48)); draw2D(); return; }
  const view = app.view; const b = bounds(app.S), W = planEl.clientWidth, Hh = planEl.clientHeight; if (!W || !Hh) return;
  const bw = Math.max(1, b.maxx - b.minx), bh = Math.max(1, b.maxy - b.miny);
  view.s = clamp(Math.min((W - 80) / bw, (Hh - 80) / bh), 15, 600);
  view.ox = (W - bw * view.s) / 2 - b.minx * view.s; view.oy = (Hh - bh * view.s) / 2 - b.miny * view.s; draw2D();
}
/** Moves the sheet so that its world point (x, y) is in the middle of it: (u, H − z) on the Разгъвка. */
export function center2D(x: number, y: number): void {
  const view = sheetView(); view.ox = planEl.clientWidth / 2 - x * view.s; view.oy = planEl.clientHeight / 2 - y * view.s; draw2D();
}
export function draw2D(): void {
  if (app.viewMode === '3d') return;
  readColors();
  const ct = CABLE_TYPES.find((c) => c.id === app.cableType) || CABLE_TYPES[0]!;
  if (isElev()) {
    const f = elevFrame();
    svg.innerHTML = f ? renderElevation({
      S: app.S, wallId: f.wall.id, side: f.side, view: app.elev.view, W: planEl.clientWidth, H: planEl.clientHeight, colors: C,
      sel: app.sel, draft: app.draft, snap: app.hover?.snap ?? null, showGrid: app.showGrid, showLabels: app.showLabels, isTouchOnly: app.isTouchOnly, draftColor: ct.color,
      marks: checkMarks(app.checks, app.sel, app.showAllWarnings),
    }) : '';
    return;
  }
  svg.innerHTML = renderPlan({
    S: app.S, view: app.view, W: planEl.clientWidth, H: planEl.clientHeight, colors: C,
    sel: app.sel, draft: app.draft, snap: app.hover?.snap ?? null, showGrid: app.showGrid, showLabels: app.showLabels, isTouchOnly: app.isTouchOnly, draftColor: ct.color,
    marks: checkMarks(app.checks, app.sel, app.showAllWarnings),
  });
}
/** PNG of the Plan as it is on screen, at the screen's pixel density. */
export async function planPng(): Promise<string> {
  const { width: W, height: H } = planEl.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const copy = svg.cloneNode(true) as SVGSVGElement; copy.setAttribute('width', String(W)); copy.setAttribute('height', String(H));
  const style = document.createElementNS(svg.namespaceURI, 'style'); style.textContent = await planFonts(); copy.prepend(style);
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await img.decode();
  const out = document.createElement('canvas'); out.width = Math.round(W * dpr); out.height = Math.round(H * dpr);
  out.getContext('2d')!.drawImage(img, 0, 0, W * dpr, H * dpr); // at exactly dpr, as the canvas was drawn
  return out.toDataURL('image/png');
}

let fontCss: Promise<string> | undefined;
/**
 * The page's @font-face rules for the weights the Plan uses, with the font files inlined:
 * an SVG drawn as an image loads nothing, so without them the PNG falls back to other fonts.
 */
function planFonts(): Promise<string> {
  const inline = async (url: string) => { const b = await (await fetch(url)).blob(); return new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(b); }); };
  return fontCss ??= (async () => {
    const rules: string[] = [];
    for (const sheet of document.styleSheets) {
      let list: CSSRuleList; try { list = sheet.cssRules; } catch { continue; } // another origin's sheet
      for (const rule of list) {
        if (!(rule instanceof CSSFontFaceRule) || !['400', '600', 'normal'].includes(rule.style.getPropertyValue('font-weight'))) continue;
        let css = rule.cssText;
        for (const m of css.matchAll(/url\("?([^")]+)"?\)/g)) css = css.replace(m[0], `url("${await inline(new URL(m[1]!, sheet.href ?? location.href).href)}")`);
        rules.push(css);
      }
    }
    return rules.join('\n');
  })().catch(() => { fontCss = undefined; return ''; });
}

// 2D hit testing and dragging
function hitTest2(wx: number, wy: number) {
  const S = app.S; const t = thr();
  const nd = nearestDevice2(wx, wy, t * 1.6); if (nd) return { kind: 'device' as const, id: nd.dev.id };
  let best: { kind: 'cable'; id: string; d: number } | null = null;
  for (const c of S.cables) { const P = c.points.map((p) => ptRP(S, p)); for (let i = 1; i < P.length; i++) { const d = distSeg(wx, wy, P[i - 1]!.x, P[i - 1]!.y, P[i]!.x, P[i]!.y); if (d <= t && (!best || d < best.d)) best = { kind: 'cable', id: c.id, d }; } }
  if (best) return { kind: best.kind, id: best.id };
  const nw = nearestWall(S, wx, wy, t * 1.2); if (nw) return { kind: 'wall' as const, id: nw.wall.id };
  return null;
}
function pickDrag2(wx: number, wy: number): Drag | null {
  const S = app.S, sel = app.sel; const t = thr() * 1.4;
  if (sel && sel.kind === 'wall') { const w = wallById(S, sel.id); if (w) { if (Math.hypot(w.x1 - wx, w.y1 - wy) <= t) return { kind: 'wallEnd', id: w.id, end: 1 }; if (Math.hypot(w.x2 - wx, w.y2 - wy) <= t) return { kind: 'wallEnd', id: w.id, end: 2 }; } }
  if (sel && sel.kind === 'cable') { const c = cableById(S, sel.id); if (c) { for (let i = 0; i < c.points.length; i++) { const p = c.points[i]!; if (p.kind === 'device') continue; const q = ptRP(S, p); if (Math.hypot(q.x - wx, q.y - wy) <= t) return { kind: 'cablePt', id: c.id, idx: i }; } } }
  const h = hitTest2(wx, wy);
  if (h && h.kind === 'device') return { kind: 'device', id: h.id };
  if (h && h.kind === 'wall' && sel && sel.kind === 'wall' && sel.id === h.id) { const w = wallById(S, h.id)!; return { kind: 'wallMove', id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }; }
  return null;
}

// Разгъвка
/**
 * The wall on the Разгъвка: the chosen one while it exists, else the selected wall, else the first.
 * Null when there are no walls.
 */
export function elevFrame(): Frame | null {
  const S = app.S, e = app.elev;
  if (!frameOf(S, e.wallId, e.side)) e.wallId = (app.sel?.kind === 'wall' && frameOf(S, app.sel.id, 1) ? app.sel.id : S.layout.walls[0]?.id) ?? null;
  return frameOf(S, e.wallId, e.side);
}
/** The pointer's reach on the sheet, m: 12 px. */
const reach = () => 12 / sheetView().s;
/** A device of `tool` at (u, z) on the face: at the height set in the HUD, or „по клика“. */
const placeElev = (f: Frame, tool: DeviceType, u: number, z: number) => placeOnFace(app.S, f, tool, u, z, app.fixDevH ? app.placeH[tool] ?? TYPES[tool].z : null);
function snapElev(f: Frame, wx: number, wy: number): Snap | null {
  const tool = app.tool, u = wx, z = f.H - wy;
  if (tool === 'cable') return snapFaceCable(app.S, f, u, z, { tol: reach(), ortho: app.ortho, last: lastDraftPt(), ceiling: app.cableMode === 'ceiling', fixH: app.fixCabH ? app.cableH : null });
  if (isDeviceTool(tool)) {
    const s = placeElev(f, tool, u, z);
    return s.ok ? { kind: 'wall', wallId: s.wallId!, t: s.t!, z: s.z!, side: s.side!, label: s.label } : null;
  }
  return null;
}
function tapElev(f: Frame, wx: number, wy: number): void {
  const tool = app.tool, u = wx, z = f.H - wy;
  if (tool === 'select') { app.sel = hitFace(app.S, f, u, z, reach()) ?? { kind: 'wall', id: f.wall.id }; commit(); return; }
  if (tool === 'wall') { toast('Стените се чертаят в Плана или в 3D'); return; }
  if (isDeviceTool(tool)) { const s = placeElev(f, tool, u, z); if (!s.ok) { toast(s.label); return; } addDevice(tool, s); return; }
  if (tool === 'cable') { const s = snapElev(f, wx, wy); if (s) cableTap(s); }
}

// 2D pointer input
type SheetDrag = { plan: Drag } | { face: FaceDrag };
interface Press { mode: 'pan' | 'tool'; sx: number; sy: number; ox0?: number; oy0?: number; wx?: number; wy?: number; moved?: boolean; pushed?: boolean; drag?: SheetDrag | null; panning?: boolean }
const pointers = new Map<number, { x: number; y: number }>();
let gesture: { d0: number; mid0: { x: number; y: number }; s0: number; ox0: number; oy0: number } | null = null;
let press: Press | null = null;

function computeSnap2(wx: number, wy: number): Snap | null {
  if (isElev()) { const f = elevFrame(); return f ? snapElev(f, wx, wy) : null; }
  const tool = app.tool;
  if (tool === 'wall') return snapWallPoint(wx, wy);
  if (tool === 'cable') return snapCable(wx, wy);
  if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, wx, wy); return { x: s.ok ? s.x : wx, y: s.ok ? s.y : wy, label: s.label }; }
  return null;
}
function tap2(wx: number, wy: number): void {
  if (isElev()) { const f = elevFrame(); if (f) tapElev(f, wx, wy); return; }
  const tool = app.tool;
  if (tool === 'select') { app.sel = hitTest2(wx, wy); commit(); return; }
  if (tool === 'wall') { wallTap(snapWallPoint(wx, wy)); return; }
  if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, wx, wy); if (!s.ok) { toast(s.label); return; } addDevice(tool, s); return; }
  if (tool === 'cable') { cableTap(snapCable(wx, wy)); }
}

function pickSheetDrag(wx: number, wy: number): SheetDrag | null {
  if (!isElev()) { const d = pickDrag2(wx, wy); return d && { plan: d }; }
  const f = elevFrame(); const d = f && pickFaceDrag(app.S, f, app.sel, wx, f.H - wy, reach());
  return d && { face: d };
}
function applySheetDrag(d: SheetDrag, wx: number, wy: number, start: { x: number; y: number }): void {
  if ('plan' in d) { applyDrag2(d.plan, wx, wy, start); return; }
  const f = elevFrame(); if (!f) return;
  dragOnFace(app.S, f, d.face, wx, f.H - wy);
  if (d.face.kind === 'device') app.sel = { kind: 'device', id: d.face.id };
}

export function init2D(): void {
  planEl = $('plan'); svg = planEl.querySelector('svg')!;
  planEl.addEventListener('contextmenu', (e) => e.preventDefault());
  planEl.addEventListener('pointerdown', (e) => {
    const view = sheetView();
    app.isTouchOnly = e.pointerType === 'touch';
    planEl.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { press = null; const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]; gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: view.s, ox0: view.ox, oy0: view.oy }; return; }
    if (pointers.size > 2) return;
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    if (e.button === 1 || e.button === 2 || app.tool === 'pan' || app.spaceDown) { press = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox0: view.ox, oy0: view.oy }; return; }
    press = { mode: 'tool', sx: e.clientX, sy: e.clientY, wx: w.x, wy: w.y, moved: false, pushed: false, drag: null };
    // an Изтрит Проект is only read: a drag over it moves the view, not the element
    if (app.tool === 'select' && !app.readOnly) press.drag = pickSheetDrag(w.x, w.y);
    if (e.pointerType !== 'touch') app.hover = { wx: w.x, wy: w.y, snap: computeSnap2(w.x, w.y) };
  });
  planEl.addEventListener('pointermove', (e) => {
    const view = sheetView();
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture && pointers.size >= 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]; const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ns = clamp(gesture.s0 * d / Math.max(1, gesture.d0), 15, 600); const r = planEl.getBoundingClientRect();
      const wx = (gesture.mid0.x - r.left - gesture.ox0) / gesture.s0, wy = (gesture.mid0.y - r.top - gesture.oy0) / gesture.s0;
      view.s = ns; view.ox = (mid.x - r.left) - wx * ns; view.oy = (mid.y - r.top) - wy * ns; draw2D(); return;
    }
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    const f = isElev() ? elevFrame() : null;
    $('coords').textContent = f ? `по стената ${fmt(w.x)} м  h ${cm(f.H - w.y)} см` : `x ${fmt(w.x)}  y ${fmt(w.y)} м`;
    if (press && press.mode === 'pan') { view.ox = press.ox0! + (e.clientX - press.sx); view.oy = press.oy0! + (e.clientY - press.sy); draw2D(); return; }
    if (press && press.mode === 'tool') {
      if (Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > (e.pointerType === 'touch' ? 8 : 4)) press.moved = true;
      if (press.moved) {
        if (press.drag) { if (!press.pushed) { pushHistory(); press.pushed = true; } applySheetDrag(press.drag, w.x, w.y, { x: press.wx!, y: press.wy! }); draw2D(); return; }
        if (!press.panning) { press.panning = true; press.ox0 = view.ox - (e.clientX - press.sx); press.oy0 = view.oy - (e.clientY - press.sy); }
        view.ox = press.ox0! + (e.clientX - press.sx); view.oy = press.oy0! + (e.clientY - press.sy); draw2D(); return;
      }
    }
    if (e.pointerType === 'touch' && !press) return;
    app.hover = { wx: w.x, wy: w.y, snap: computeSnap2(w.x, w.y) }; draw2D();
  });
  const endPointer2 = (e: PointerEvent) => {
    const had = pointers.has(e.pointerId); pointers.delete(e.pointerId);
    if (gesture) { if (pointers.size < 2) gesture = null; press = null; return; }
    if (!had || !press) return;
    if (press.mode === 'tool') { if (!press.moved) tap2(press.wx!, press.wy!); else if (press.drag) commit(); }
    press = null; draw2D();
  };
  planEl.addEventListener('pointerup', endPointer2); planEl.addEventListener('pointercancel', endPointer2);
  planEl.addEventListener('wheel', (e) => { e.preventDefault(); const { sx, sy } = evPos(e); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), sx, sy); }, { passive: false });
  planEl.addEventListener('pointerleave', () => { if (!press) { app.hover = null; draw2D(); } });
}
