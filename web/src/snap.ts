// Snapping shared by 2D and 3D, plus 2D dragging of walls, devices and cable points.
import type { CablePoint, Device, DeviceType } from '@electro/shared';
import { TOP_BAND, TYPES, ZSTEP } from './constants.ts';
import { frameTemplate } from './frames.ts';
import { cableById, devById, devRP, nearestWall, ptPos, sideOf, snapGrid, wallById, wallPtLabel, ceilH } from './geometry.ts';
import type { Placement } from './model.ts';
import { app, type Snap } from './state.ts';
import { clamp, cm } from './util.ts';

export function lastDraftPt(): CablePoint | null { const d = app.draft; return d && d.type === 'cable' && d.pts.length ? d.pts[d.pts.length - 1]! : null; }
export function orthoCeil(x: number, y: number) {
  let X = snapGrid(x), Y = snapGrid(y); const lp = lastDraftPt();
  if (app.ortho && lp) { const q = ptPos(app.S, lp); if (Math.abs(x - q.x) < Math.abs(y - q.y)) X = q.x; else Y = q.y; }
  return { x: X, y: Y };
}
export function snapZ(z: number): number {
  const S = app.S; z = Math.round(z / ZSTEP) * ZSTEP; const lp = lastDraftPt();
  if (lp) { const pz = ptPos(S, lp).z; if (Math.abs(z - pz) < 0.1) z = pz; }
  if (z > ceilH(S) - 0.1) z = ceilH(S); return clamp(z, 0, ceilH(S));
}
export function cleanPt(p: Snap): CablePoint {
  if (p.kind === 'device') return { kind: 'device', deviceId: p.deviceId! };
  if (p.kind === 'wall') return { kind: 'wall', wallId: p.wallId!, t: p.t!, z: p.z!, side: p.side || 1 };
  return { kind: 'ceiling', x: p.x!, y: p.y! };
}
export function samePt(a: CablePoint, b: CablePoint): boolean { const p = ptPos(app.S, a), q = ptPos(app.S, b); return Math.hypot(p.x - q.x, p.y - q.y) < 1e-6 && Math.abs(p.z - q.z) < 1e-6; }

// 2D snapping
export function thr(): number { return 12 / app.view.s; }
export function nearestDevice2(x: number, y: number, max: number) {
  let best: { dev: Device; d: number } | null = null;
  for (const d of app.S.devices) { const p = devRP(app.S, d); const dd = Math.hypot(p.x - x, p.y - y); if (dd <= max && (!best || dd < best.d)) best = { dev: d, d: dd }; }
  return best;
}
export function snapWallPoint(wx: number, wy: number): Snap {
  const S = app.S, draft = app.draft; const t = thr(); let best: Snap & { d: number } | null = null;
  for (const w of S.layout.walls) { for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]] as const) { const d = Math.hypot(x - wx, y - wy); if (d <= t * 1.3 && (!best || d < best.d)) best = { x, y, d, label: 'ъгъл' }; } }
  if (draft && draft.type === 'wall' && draft.pts.length > 2) { const f = draft.pts[0]!; const d = Math.hypot(f.x - wx, f.y - wy); if (d <= t * 1.5 && (!best || d < best.d)) best = { x: f.x, y: f.y, d, label: 'затваря контура', close: true }; }
  if (best) return best;
  const nw = nearestWall(S, wx, wy, t); if (nw) return { x: nw.x, y: nw.y, label: 'върху стена ' + nw.wall.name };
  let x = wx, y = wy;
  if (app.ortho && draft && draft.type === 'wall' && draft.pts.length) { const p = draft.pts[draft.pts.length - 1]!; if (Math.abs(wx - p.x) > Math.abs(wy - p.y)) y = p.y; else x = p.x; }
  return { x: snapGrid(x), y: snapGrid(y), label: '' };
}
export interface PlaceSnap extends Placement { ok: boolean; label: string }
/**
 * The height of a new device on a wall: the one set in the HUD, else the default
 * of §7 т. 2: a Рамка from its template, a кутия in the пояс under the ceiling.
 */
export function placeZ(kind: DeviceType): number {
  const S = app.S, T = TYPES[kind];
  const z = app.placeH[kind] ?? (kind === 'frame' ? frameTemplate(app.frameTpl).z : T.z ?? ceilH(S) - TOP_BAND);
  return clamp(z, 0, ceilH(S));
}
export function snapDevicePlace(kind: DeviceType, wx: number, wy: number): PlaceSnap {
  const T = TYPES[kind], t = thr() * 1.6;
  const wantWall = T.place === 'wall' || (T.place === 'any' && app.boxPlace === 'wall');
  if (wantWall) {
    const nw = nearestWall(app.S, wx, wy, t);
    if (!nw) return { ok: false, wallId: null, z: null, label: 'Поставете върху стена' };
    const z = placeZ(kind);
    return { ok: true, wallId: nw.wall.id, t: nw.t, side: sideOf(nw.wall, wx, wy), x: nw.x, y: nw.y, z, label: 'стена ' + nw.wall.name + ' · h ' + cm(z) + ' см' };
  }
  return { ok: true, wallId: null, x: snapGrid(wx), y: snapGrid(wy), z: null, label: 'таван' };
}
export function snapCable(wx: number, wy: number): Snap {
  const S = app.S; const t = thr();
  const nd = nearestDevice2(wx, wy, t * 1.6);
  if (nd) return { kind: 'device', deviceId: nd.dev.id, label: TYPES[nd.dev.type].label + ' ' + nd.dev.name };
  const nw = nearestWall(S, wx, wy, t * 1.3);
  // the Плана has no height of its own: a Cable along a wall runs in the пояс under the ceiling
  if (nw) { const z = app.cableMode === 'ceiling' ? ceilH(S) : Math.max(0, ceilH(S) - TOP_BAND); return { kind: 'wall', wallId: nw.wall.id, t: nw.t, z, side: sideOf(nw.wall, wx, wy), label: wallPtLabel(S, nw.wall, z) }; }
  const c = orthoCeil(wx, wy); return { kind: 'ceiling', x: c.x, y: c.y, label: 'таван' };
}

export function moveDevice2(d: Device, wx: number, wy: number): void {
  if (d.wallId || TYPES[d.type].place === 'wall') { // wall-mounted items slide along walls and keep their height
    const nw = nearestWall(app.S, wx, wy, thr() * 1.6); if (!nw) return;
    d.wallId = nw.wall.id; d.t = nw.t; d.side = sideOf(nw.wall, wx, wy); d.x = nw.x; d.y = nw.y;
  } else { d.x = snapGrid(wx); d.y = snapGrid(wy); }
}

export type Drag =
  | { kind: 'device'; id: string }
  | { kind: 'wallEnd'; id: string; end: 1 | 2 }
  | { kind: 'wallMove'; id: string; x1: number; y1: number; x2: number; y2: number; start?: { x: number; y: number } }
  | { kind: 'cablePt'; id: string; idx: number };

export function dragWall(d: Drag, wx: number, wy: number, start?: { x: number; y: number }): void {
  const S = app.S; const w = wallById(S, d.id); if (!w) return;
  if (d.kind === 'wallEnd') {
    let x = wx, y = wy; const other = d.end === 1 ? { x: w.x2, y: w.y2 } : { x: w.x1, y: w.y1 }; let sn: { x: number; y: number } | null = null;
    for (const o of S.layout.walls) { if (o.id === w.id) continue; for (const [px, py] of [[o.x1, o.y1], [o.x2, o.y2]] as const) { if (Math.hypot(px - wx, py - wy) <= 0.15) sn = { x: px, y: py }; } }
    if (sn) { x = sn.x; y = sn.y; } else { if (app.ortho) { if (Math.abs(wx - other.x) > Math.abs(wy - other.y)) y = other.y; else x = other.x; } x = snapGrid(x); y = snapGrid(y); }
    if (d.end === 1) { w.x1 = x; w.y1 = y; } else { w.x2 = x; w.y2 = y; }
  } else if (d.kind === 'wallMove') { const dx = snapGrid(wx - start!.x), dy = snapGrid(wy - start!.y); w.x1 = d.x1 + dx; w.y1 = d.y1 + dy; w.x2 = d.x2 + dx; w.y2 = d.y2 + dy; }
}
export function applyDrag2(d: Drag, wx: number, wy: number, start: { x: number; y: number }): void {
  const S = app.S;
  if (d.kind === 'device') { const dev = devById(S, d.id); if (dev) moveDevice2(dev, wx, wy); app.sel = { kind: 'device', id: d.id }; }
  else if (d.kind === 'wallEnd' || d.kind === 'wallMove') dragWall(d, wx, wy, start);
  else if (d.kind === 'cablePt') {
    const c = cableById(S, d.id); if (!c) return; const p = c.points[d.idx]; if (!p || p.kind === 'device') return;
    if (p.kind === 'wall') { const nw = nearestWall(S, wx, wy, thr() * 2); if (nw) { p.wallId = nw.wall.id; p.t = nw.t; p.side = sideOf(nw.wall, wx, wy); } }
    else { const nw = nearestWall(S, wx, wy, thr()); if (nw) c.points[d.idx] = { kind: 'wall', wallId: nw.wall.id, t: nw.t, z: ceilH(S), side: sideOf(nw.wall, wx, wy) }; else { p.x = snapGrid(wx); p.y = snapGrid(wy); } }
  }
}
