// План: the 2D top view on a canvas, with hit testing and pointer input.
import type { Cable, CablePoint, Device } from '@electro/shared';
import { CABLE_TYPES, CEIL_EPS, GRID, isDeviceTool, WALL_T } from './constants.ts';
import {
  bounds, cableById, distSeg, isCeil, nearestWall, polyCentroid, ptPos, ptRP, devRP, wallById, wallLen, wallPt,
} from './geometry.ts';
import { addDevice, commit, pushHistory } from './model.ts';
import { applyDrag2, cleanPt, nearestDevice2, snapCable, snapDevicePlace, snapWallPoint, thr, type Drag } from './snap.ts';
import { app, type Snap } from './state.ts';
import { C, readColors } from './theme.ts';
import { cableTap, wallTap } from './tools.ts';
import { toast } from './ui.ts';
import { $, clamp, cm, fmt } from './util.ts';

export let cv: HTMLCanvasElement;
let ctx: CanvasRenderingContext2D;

function toScreen(x: number, y: number) { const v = app.view; return { x: v.ox + x * v.s, y: v.oy + y * v.s }; }
function toWorld(sx: number, sy: number) { const v = app.view; return { x: (sx - v.ox) / v.s, y: (sy - v.oy) / v.s }; }
function evPos(e: { clientX: number; clientY: number }) { const r = cv.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }
export function zoomAt(f: number, sx: number, sy: number): void { const view = app.view; const w = toWorld(sx, sy); view.s = clamp(view.s * f, 15, 600); view.ox = sx - w.x * view.s; view.oy = sy - w.y * view.s; draw2D(); }
export function fit2D(): void {
  const view = app.view; const b = bounds(app.S), W = cv.clientWidth, Hh = cv.clientHeight; if (!W || !Hh) return;
  const bw = Math.max(1, b.maxx - b.minx), bh = Math.max(1, b.maxy - b.miny);
  view.s = clamp(Math.min((W - 80) / bw, (Hh - 80) / bh), 15, 600);
  view.ox = (W - bw * view.s) / 2 - b.minx * view.s; view.oy = (Hh - bh * view.s) / 2 - b.miny * view.s; draw2D();
}
export function resize2D(): void { const r = cv.getBoundingClientRect(); if (!r.width) return; const dpr = window.devicePixelRatio || 1; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); draw2D(); }
export function draw2D(): void {
  if (app.viewMode !== '2d') return;
  readColors();
  const S = app.S, view = app.view, sel = app.sel;
  const W = cv.clientWidth, Hh = cv.clientHeight; ctx.clearRect(0, 0, W, Hh);
  ctx.fillStyle = C.paper; ctx.fillRect(0, 0, W, Hh);
  if (app.showGrid) drawGrid(W, Hh);
  for (const r of S.layout.rooms) {
    ctx.beginPath(); r.pts.forEach(([x, y], i) => { const p = toScreen(x, y); i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }); ctx.closePath(); ctx.globalAlpha = .75; ctx.fillStyle = C.floor; ctx.fill(); ctx.globalAlpha = 1;
    if (view.s >= 30 && r.area) { const c = polyCentroid(r.pts), p = toScreen(c.x, c.y); ctx.fillStyle = C.muted; ctx.font = '11px ' + C.mono; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(fmt(r.area) + ' м²', p.x, p.y); }
  }
  for (const f of S.layout.furniture) {
    const p = toScreen(f.x, f.y); ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(f.a || 0); ctx.strokeStyle = C.muted; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.strokeRect(-f.w / 2 * view.s, -f.d / 2 * view.s, f.w * view.s, f.d * view.s); ctx.setLineDash([]); ctx.restore();
    if (view.s >= 55 && app.showLabels) { ctx.fillStyle = C.muted; ctx.font = '10px ' + C.font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(f.name, p.x, p.y); }
  }
  for (const w of S.layout.walls) {
    const a = toScreen(w.x1, w.y1), b = toScreen(w.x2, w.y2); const isSel = sel && sel.kind === 'wall' && sel.id === w.id;
    ctx.lineCap = 'square'; ctx.lineWidth = Math.max(3, (w.th || WALL_T) * view.s); ctx.strokeStyle = isSel ? C.acc : C.wall; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    if (view.s >= 30 && wallLen(w) > Math.max(0.45, 70 / view.s)) {
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; const ang = Math.atan2(b.y - a.y, b.x - a.x); const nx = -Math.sin(ang), ny = Math.cos(ang); const off = Math.max(3, (w.th || WALL_T) * view.s) / 2 + 10;
      ctx.save(); ctx.translate(m.x + nx * off, m.y + ny * off); let ra = ang; if (ra > Math.PI / 2 || ra < -Math.PI / 2) ra += Math.PI; ctx.rotate(ra); ctx.fillStyle = C.muted; ctx.font = '11px ' + C.mono; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(w.name + ' · ' + fmt(wallLen(w)) + ' м', 0, 0); ctx.restore();
    }
    if (isSel) { for (const p of [a, b]) { ctx.fillStyle = C.dev; ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, 7); ctx.fill(); ctx.stroke(); } }
  }
  for (const o of S.layout.doors) {
    const w = wallById(S, o.wallId); if (!w) continue; const L = wallLen(w); const a = wallPt(w, clamp(o.t - o.w / 2 / L, 0, 1)), b = wallPt(w, clamp(o.t + o.w / 2 / L, 0, 1)); const sa = toScreen(a.x, a.y), sb = toScreen(b.x, b.y);
    ctx.lineCap = 'butt'; ctx.strokeStyle = C.paper; ctx.lineWidth = Math.max(3, (w.th || WALL_T) * view.s) + 2; ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y); ctx.stroke();
    ctx.strokeStyle = C.acc; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y); ctx.stroke();
  }
  for (const c of S.cables) drawCable2(c, !!sel && sel.kind === 'cable' && sel.id === c.id);
  for (const d of S.devices) drawDevice2(d, !!sel && sel.kind === 'device' && sel.id === d.id);
  if (app.draft) drawDraft2();
  const hover = app.hover;
  if (hover && hover.snap && (!app.isTouchOnly || app.draft)) drawSnap2(hover.snap);
  const o = toScreen(0, 0); ctx.strokeStyle = C.gM; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(o.x - 8, o.y); ctx.lineTo(o.x + 8, o.y); ctx.moveTo(o.x, o.y - 8); ctx.lineTo(o.x, o.y + 8); ctx.stroke();
}
function drawGrid(W: number, Hh: number): void {
  const step = app.view.s >= 40 ? GRID : 0.5; const w0 = toWorld(0, 0), w1 = toWorld(W, Hh); ctx.lineWidth = 1;
  for (let x = Math.floor(w0.x / step) * step; x <= w1.x; x += step) { const sx = Math.round(toScreen(x, 0).x) + .5; ctx.strokeStyle = Math.abs(x - Math.round(x)) < 1e-6 ? C.gM : C.gm; ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, Hh); ctx.stroke(); }
  for (let y = Math.floor(w0.y / step) * step; y <= w1.y; y += step) { const sy = Math.round(toScreen(0, y).y) + .5; ctx.strokeStyle = Math.abs(y - Math.round(y)) < 1e-6 ? C.gM : C.gm; ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke(); }
}
function drawCable2(c: Pick<Cable, 'color' | 'points'>, isSel: boolean, previewPts?: CablePoint[]): void {
  const S = app.S, view = app.view;
  const pts = previewPts || c.points; const P = pts.map((p) => ptRP(S, p)); const Z = pts.map((p) => ptPos(S, p).z);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1]!, b = P[i]!; const sa = toScreen(a.x, a.y), sb = toScreen(b.x, b.y);
    if (Math.hypot(sa.x - sb.x, sa.y - sb.y) < 0.5) continue;
    const ceil = isCeil(S, Z[i - 1]!) && isCeil(S, Z[i]!);
    if (isSel) { ctx.strokeStyle = C.acc; ctx.lineWidth = 7; ctx.globalAlpha = .35; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y); ctx.stroke(); ctx.globalAlpha = 1; }
    ctx.strokeStyle = c.color; ctx.lineWidth = isSel ? 3 : 2.2; ctx.setLineDash(ceil ? [7, 5] : []); ctx.beginPath(); ctx.moveTo(sa.x, sa.y); ctx.lineTo(sb.x, sb.y); ctx.stroke();
  }
  ctx.setLineDash([]);
  for (let i = 0; i < P.length; i++) {
    if (pts[i]!.kind === 'device') continue; const q = P[i]!; const s = toScreen(q.x, q.y);
    const riser = (i > 0 && Math.abs(Z[i - 1]! - Z[i]!) > CEIL_EPS) || (i < P.length - 1 && Math.abs(Z[i + 1]! - Z[i]!) > CEIL_EPS);
    ctx.fillStyle = C.dev; ctx.strokeStyle = c.color; ctx.lineWidth = riser ? 2 : 1.5; ctx.beginPath(); ctx.arc(s.x, s.y, riser ? 5 : 3, 0, 7); ctx.fill(); ctx.stroke();
    if (riser) { ctx.beginPath(); ctx.arc(s.x, s.y, 1.5, 0, 7); ctx.fillStyle = c.color; ctx.fill(); }
    if (isSel && view.s >= 45 && !isCeil(S, Z[i]!)) { ctx.fillStyle = C.muted; ctx.font = '10px ' + C.mono; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(cm(Z[i]!) + '', s.x + 6, s.y - 4); }
  }
}
function drawDevice2(d: Device, isSel: boolean): void {
  const S = app.S, view = app.view;
  const p = devRP(S, d), s = toScreen(p.x, p.y); const r = Math.max(6, Math.min(16, 0.12 * view.s));
  let ang = 0; if (d.wallId) { const w = wallById(S, d.wallId); if (w) ang = Math.atan2(w.y2 - w.y1, w.x2 - w.x1) + ((d.side || 1) < 0 ? Math.PI : 0); }
  ctx.save(); ctx.translate(s.x, s.y);
  if (isSel) { ctx.fillStyle = C.acc; ctx.globalAlpha = .3; ctx.beginPath(); ctx.arc(0, 0, r * 1.9, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
  ctx.lineWidth = 1.8; ctx.strokeStyle = C.fg; ctx.fillStyle = C.dev;
  if (d.type === 'panel') { ctx.rotate(ang); ctx.fillStyle = C.fg; ctx.fillRect(-r * 1.3, -r * .8, r * 2.6, r * 1.6); ctx.fillStyle = C.dev; ctx.font = `bold ${Math.round(r * 1.1)}px ${C.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Т', 0, 1); }
  else if (d.type === 'box') { ctx.rotate(Math.PI / 4); ctx.fillRect(-r * .75, -r * .75, r * 1.5, r * 1.5); ctx.strokeRect(-r * .75, -r * .75, r * 1.5, r * 1.5); ctx.rotate(-Math.PI / 4); ctx.beginPath(); ctx.arc(0, 0, r * .25, 0, 7); ctx.fillStyle = C.fg; ctx.fill(); }
  else if (d.type === 'socket') { ctx.rotate(ang); ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-r * .5, 0); ctx.lineTo(r * .5, 0); ctx.moveTo(0, -r); ctx.lineTo(0, -r * 1.7); ctx.stroke(); }
  else if (d.type === 'switch') { ctx.beginPath(); ctx.arc(0, 0, r * .8, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 1.1, -r * 1.4); ctx.lineTo(r * 1.5, -r * 1.2); ctx.stroke(); }
  else if (d.type === 'light') { ctx.beginPath(); ctx.arc(0, 0, r * .85, 0, 7); ctx.fill(); ctx.stroke(); const k = r * .6; ctx.beginPath(); ctx.moveTo(-k, -k); ctx.lineTo(k, k); ctx.moveTo(k, -k); ctx.lineTo(-k, k); ctx.stroke(); }
  ctx.restore();
  if (view.s >= 35 && app.showLabels) {
    ctx.fillStyle = C.fg; ctx.font = '11px ' + C.mono; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(d.name, s.x, s.y + r + 4);
    if (view.s >= 70 && d.wallId) { ctx.fillStyle = C.muted; ctx.font = '10px ' + C.mono; ctx.fillText(cm(p.z) + ' см', s.x, s.y + r + 17); }
  }
}
function drawDraft2(): void {
  const draft = app.draft!, hover = app.hover, view = app.view;
  if (draft.type === 'wall') {
    const pts = draft.pts.slice(); if (hover && hover.snap) pts.push(hover.snap as { x: number; y: number });
    ctx.lineCap = 'square'; ctx.lineWidth = Math.max(3, WALL_T * view.s); ctx.strokeStyle = C.acc; ctx.globalAlpha = .7; ctx.beginPath(); pts.forEach((p, i) => { const s = toScreen(p.x, p.y); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.stroke(); ctx.globalAlpha = 1;
    if (pts.length >= 2) { const a = pts[pts.length - 2]!, b = pts[pts.length - 1]!; const m = toScreen((a.x + b.x) / 2, (a.y + b.y) / 2); ctx.fillStyle = C.fg; ctx.font = '12px ' + C.mono; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(fmt(Math.hypot(a.x - b.x, a.y - b.y)) + ' м', m.x, m.y - 12); }
    for (const p of draft.pts) { const s = toScreen(p.x, p.y); ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(s.x, s.y, 4, 0, 7); ctx.fill(); }
  } else {
    const pts = draft.pts.slice(); if (hover && hover.snap) pts.push(hover.snap.kind ? cleanPt(hover.snap) : hover.snap as CablePoint);
    const ct = CABLE_TYPES.find((c) => c.id === app.cableType) || CABLE_TYPES[0]!; drawCable2({ color: ct.color, points: pts }, true, pts);
  }
}
function drawSnap2(sn: Snap): void {
  const p = sn.kind ? ptRP(app.S, cleanPt(sn)) : sn as { x: number; y: number }; const s = toScreen(p.x, p.y);
  ctx.strokeStyle = C.acc; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(s.x, s.y, 8, 0, 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s.x - 12, s.y); ctx.lineTo(s.x + 12, s.y); ctx.moveTo(s.x, s.y - 12); ctx.lineTo(s.x, s.y + 12); ctx.stroke();
  if (sn.label) { ctx.fillStyle = C.fg; ctx.font = '11px ' + C.font; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(sn.label, s.x + 12, s.y - 8); }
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

// 2D pointer input
interface Press { mode: 'pan' | 'tool'; sx: number; sy: number; ox0?: number; oy0?: number; wx?: number; wy?: number; moved?: boolean; pushed?: boolean; drag?: Drag | null; panning?: boolean }
const pointers = new Map<number, { x: number; y: number }>();
let gesture: { d0: number; mid0: { x: number; y: number }; s0: number; ox0: number; oy0: number } | null = null;
let press: Press | null = null;

function computeSnap2(wx: number, wy: number): Snap | null {
  const tool = app.tool;
  if (tool === 'wall') return snapWallPoint(wx, wy);
  if (tool === 'cable') return snapCable(wx, wy);
  if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, wx, wy); return { x: s.ok ? s.x : wx, y: s.ok ? s.y : wy, label: s.label }; }
  return null;
}
function tap2(wx: number, wy: number): void {
  const tool = app.tool;
  if (tool === 'select') { app.sel = hitTest2(wx, wy); commit(); return; }
  if (tool === 'wall') { wallTap(snapWallPoint(wx, wy)); return; }
  if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, wx, wy); if (!s.ok) { toast(s.label); return; } addDevice(tool, s); return; }
  if (tool === 'cable') { cableTap(snapCable(wx, wy)); }
}

export function init2D(): void {
  cv = $<HTMLCanvasElement>('cv'); ctx = cv.getContext('2d')!;
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => {
    const view = app.view;
    app.isTouchOnly = e.pointerType === 'touch';
    cv.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { press = null; const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]; gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: view.s, ox0: view.ox, oy0: view.oy }; return; }
    if (pointers.size > 2) return;
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    if (e.button === 1 || e.button === 2 || app.tool === 'pan' || app.spaceDown) { press = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox0: view.ox, oy0: view.oy }; return; }
    press = { mode: 'tool', sx: e.clientX, sy: e.clientY, wx: w.x, wy: w.y, moved: false, pushed: false, drag: null };
    // an Изтрит Проект is only read: a drag over it moves the view, not the element
    if (app.tool === 'select' && !app.readOnly) press.drag = pickDrag2(w.x, w.y);
    if (e.pointerType !== 'touch') app.hover = { wx: w.x, wy: w.y, snap: computeSnap2(w.x, w.y) };
  });
  cv.addEventListener('pointermove', (e) => {
    const view = app.view;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture && pointers.size >= 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]; const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ns = clamp(gesture.s0 * d / Math.max(1, gesture.d0), 15, 600); const r = cv.getBoundingClientRect();
      const wx = (gesture.mid0.x - r.left - gesture.ox0) / gesture.s0, wy = (gesture.mid0.y - r.top - gesture.oy0) / gesture.s0;
      view.s = ns; view.ox = (mid.x - r.left) - wx * ns; view.oy = (mid.y - r.top) - wy * ns; draw2D(); return;
    }
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    $('coords').textContent = `x ${fmt(w.x)}  y ${fmt(w.y)} м`;
    if (press && press.mode === 'pan') { view.ox = press.ox0! + (e.clientX - press.sx); view.oy = press.oy0! + (e.clientY - press.sy); draw2D(); return; }
    if (press && press.mode === 'tool') {
      if (Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > (e.pointerType === 'touch' ? 8 : 4)) press.moved = true;
      if (press.moved) {
        if (press.drag) { if (!press.pushed) { pushHistory(); press.pushed = true; } applyDrag2(press.drag, w.x, w.y, { x: press.wx!, y: press.wy! }); draw2D(); return; }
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
  cv.addEventListener('pointerup', endPointer2); cv.addEventListener('pointercancel', endPointer2);
  cv.addEventListener('wheel', (e) => { e.preventDefault(); const { sx, sy } = evPos(e); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), sx, sy); }, { passive: false });
  cv.addEventListener('pointerleave', () => { if (!press) { app.hover = null; draw2D(); } });
}
