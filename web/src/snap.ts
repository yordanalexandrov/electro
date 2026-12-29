// Snapping shared by 2D and 3D, plus 2D dragging of walls, devices and cable points.
import type { CablePoint, Device, DeviceType, Hole, Strip, Wall } from '@electro/shared';
import { holeNear } from '@electro/shared/obstacles.ts';
import { levelHeight, levelSurface, snapCeilingAngle, snapFloor, snapToBelts } from '@electro/shared/belts.ts';
import { TYPES, ZSTEP } from '@electro/shared/constants.ts';
import { defaultHeight, moveDevice, nicheStrips, type NewDevice } from '@electro/shared/devices.ts';
import { cableById, devById, devRP, isNiche, isStrip, nearestWall, ptPos, sideOf, snapGrid, wallById, wallLen, wallPtLabel, ceilH } from '@electro/shared/geometry.ts';
import { followDevices, grabDevice, type Grab } from '@electro/shared/follow.ts';
import type { PlaceSnap } from '@electro/shared/drawing.ts';
import { alongEdge, dragNicheEnd, edgeName, edgePart, edgeWalls, nearestEdge, nicheProblem, slideNiche, type NicheAt } from '@electro/shared/niche.ts';
import { app, snapOn, zone, type Snap, onStage } from './state.ts';
import { dragBeamEnd, dragColumnCorner } from '@electro/shared/structure.ts';
import { dragCeilingCorner } from '@electro/shared/cavity.ts';
import { dragStripPoint, tidyLine } from '@electro/shared/strips.ts';
import { clamp, cm } from '@electro/shared/util.ts';

export function lastDraftPt(): CablePoint | null { const d = app.draft; return d && d.type === 'cable' && d.pts.length ? d.pts[d.pts.length - 1]! : null; }
/** The height of the last point of the Cable being drawn, or null before its first point. */
export function lastDraftZ(): number | null { const lp = lastDraftPt(); return lp ? ptPos(app.S, lp).z : null; }
/** Metres to the nearest centimetre: where a point goes with snapping off. */
const toCm = (v: number): number => Math.round(v * 100) / 100;
/**
 * A point on the ceiling at (x, y): with snapping, at 0/45/90° to the walls from the last
 * point (with „Орто“) and on the grid; without it, where the pointer is.
 */
export function ceilingPoint(x: number, y: number): { x: number; y: number } {
  if (!snapOn()) return { x: toCm(x), y: toCm(y) };
  const lp = lastDraftPt();
  if (app.ortho && lp) { const q = ptPos(app.S, lp); return snapCeilingAngle(app.S, q, x, y); }
  return { x: snapGrid(x), y: snapGrid(y) };
}
/** A point in the floor at (x, y): with snapping, on the line 150 mm from the wall when near it. */
export function floorPoint(x: number, y: number, tol: number): { x: number; y: number; label: string } {
  return snapOn() ? snapFloor(app.S, x, y, tol) : { x: toCm(x), y: toCm(y), label: 'под' };
}
/** (t, z) on a wall pulled onto its belts when snapping is on; `fixZ` keeps the height as it is. */
export function beltPoint(w: Wall, t: number, z: number, tol: number, fixZ = false): { t: number; z: number; label?: string } {
  if (!snapOn()) return { t, z };
  const L = wallLen(w) || 1, s = snapToBelts(app.S, w, t * L, z, app.S.settings.beltProfile, tol);
  return { t: clamp(s.u / L, 0, 1), z: fixZ ? z : s.z, label: s.label };
}
export function snapZ(z: number): number {
  const S = app.S; z = Math.round(z / ZSTEP) * ZSTEP; const lp = lastDraftPt();
  if (lp) { const pz = ptPos(S, lp).z; if (Math.abs(z - pz) < 0.1) z = pz; }
  if (z > ceilH(S) - 0.1) z = ceilH(S); return clamp(z, 0, ceilH(S));
}
export function samePt(a: CablePoint, b: CablePoint): boolean { const p = ptPos(app.S, a), q = ptPos(app.S, b); return Math.hypot(p.x - q.x, p.y - q.y) < 1e-6 && Math.abs(p.z - q.z) < 1e-6; }

// 2D snapping
/** The reach to grab an object or a handle in the Plan, m: by the last pointer (§16 т. 3). */
export function thr(): number { return zone().grab / app.view.s; }
/** The reach to snap to in the Plan, m: by the last pointer (§16 т. 3). */
export function snapThr(): number { return zone().snap / app.view.s; }
export function nearestDevice2(x: number, y: number, max: number) {
  let best: { dev: Device; d: number } | null = null; const seen = onStage();
  for (const d of app.S.devices) { if (!seen(d.id)) continue; const p = devRP(app.S, d); const dd = Math.hypot(p.x - x, p.y - y); if (dd <= max && (!best || dd < best.d)) best = { dev: d, d: dd }; }
  return best;
}
export function snapWallPoint(wx: number, wy: number): Snap {
  const S = app.S, draft = app.draft; const t = snapThr(); let best: Snap & { d: number } | null = null;
  for (const w of S.layout.walls) { for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]] as const) { const d = Math.hypot(x - wx, y - wy); if (d <= t && (!best || d < best.d)) best = { x, y, d, label: 'ъгъл' }; } }
  if (draft && draft.type === 'wall' && draft.pts.length > 2) { const f = draft.pts[0]!; const d = Math.hypot(f.x - wx, f.y - wy); if (d <= t && (!best || d < best.d)) best = { x: f.x, y: f.y, d, label: 'затваря контура', close: true }; }
  if (best) return best;
  const nw = nearestWall(S, wx, wy, t); if (nw) return { x: nw.x, y: nw.y, label: 'върху стена ' + nw.wall.name };
  let x = wx, y = wy;
  if (app.ortho && draft && draft.type === 'wall' && draft.pts.length) { const p = draft.pts[draft.pts.length - 1]!; if (Math.abs(wx - p.x) > Math.abs(wy - p.y)) y = p.y; else x = p.x; }
  return { x: snapGrid(x), y: snapGrid(y), label: '' };
}
/** What the tool of `kind` places: a Рамка and a Извод за кабел from the template, and a Лампа of the вид chosen in the HUD. */
export function toolDevice(kind: DeviceType): NewDevice {
  if (kind === 'frame') return { type: kind, template: app.frameTpl };
  if (kind === 'outlet') return { type: kind, template: app.outletTpl === 'none' ? null : app.outletTpl };
  if (kind === 'light') return { type: kind, kind: app.lampKind === 'downlight' ? 'downlight' : 'pendant' };
  return { type: kind };
}
/** Whether „Лампа“ draws a ЛЕД лента, point by point, and does not place a Лампа. */
export const drawsStrip = (): boolean => app.tool === 'light' && (app.lampKind === 'profile' || app.lampKind === 'niche');
/** Whether that лента is in a Ниша: two places on one край of an Окачен таван. */
export const drawsNiche = (): boolean => app.tool === 'light' && app.lampKind === 'niche';
/** What a view in which no ЛЕД лента is drawn says. */
export const STRIP_IN_PLAN = 'ЛЕД лентата се чертае в Плана.';
/** The next point of a ЛЕД лента at (x, y): on the grid, and at 0/45/90° to the walls from the last one (with „Орто“); without snapping, where the pointer is. */
export function stripPoint(x: number, y: number): { x: number; y: number } {
  const d = app.draft, last = d?.type === 'strip' ? d.pts[d.pts.length - 1] : undefined;
  if (!snapOn()) return { x: toCm(x), y: toCm(y) };
  return app.ortho && last ? snapCeilingAngle(app.S, last, x, y) : { x: snapGrid(x), y: snapGrid(y) };
}
/** How near an end of a край a лента in a Ниша goes to it, m; null without snapping. */
const nicheSnap = (): number | null => (snapOn() ? snapThr() : null);
/**
 * Where a лента in a Ниша begins or ends at (x, y): on the край of an Окачен таван nearest to it, then on that same край. With `why`
 * when no Ниша can be there.
 */
export function nichePoint(x: number, y: number): { at: NicheAt; x: number; y: number; label: string } | { why: string } {
  const S = app.S, d = app.draft, first = d?.type === 'niche' ? d.pts[0] : undefined;
  const e = first ?? nearestEdge(S, x, y, snapThr()), c = e && S.ceilings.find((o) => o.id === e.ceilingId);
  if (!e || !c) return { why: S.ceilings.length ? 'Кликнете върху край на Окачен таван до стена' : 'Няма Окачен таван: първо го начертайте в режим „Конструкция“' };
  const along = alongEdge(c, e.edge, x, y, nicheSnap()), at = { ceilingId: c.id, edge: e.edge, along }, p = edgePart(c, e.edge, along, along)![0];
  if (!first && !edgeWalls(S, c, e.edge).some((w) => along >= w.from - 0.05 && along <= w.to + 0.05)) return { why: nicheProblem(S, c, e.edge) ?? 'Тук до края няма стена' };
  if (first) { const why = nicheProblem(S, c, e.edge, Math.min(first.along, along), Math.max(first.along, along)); if (why) return { why }; }
  return { at, x: p.x, y: p.y, label: first ? 'край на лентата' : `Ниша по ${edgeName(c, e.edge)}` };
}
/** The height of a new device on a wall: the one set in the HUD, else its default (§7 т. 2). */
export function placeZ(kind: DeviceType): number {
  const S = app.S;
  return clamp(app.placeH[kind] ?? defaultHeight(S, toolDevice(kind)), 0, ceilH(S));
}
/** Whether a new device of `kind` goes on a wall: always, never, or as the HUD of a кутия or a Извод за кабел says. */
export function placesOnWall(kind: DeviceType): boolean {
  const T = TYPES[kind];
  return T.place === 'wall' || (T.place === 'any' && (kind === 'outlet' ? app.outletPlace : app.boxPlace) === 'wall');
}
export function snapDevicePlace(kind: DeviceType, wx: number, wy: number): PlaceSnap {
  const t = snapThr();
  const wantWall = placesOnWall(kind);
  if (wantWall) {
    const nw = nearestWall(app.S, wx, wy, t);
    if (!nw) return { ok: false, wallId: null, z: null, label: 'Поставете върху стена' };
    const z = placeZ(kind);
    return { ok: true, wallId: nw.wall.id, t: nw.t, side: sideOf(nw.wall, wx, wy), x: nw.x, y: nw.y, z, label: 'стена ' + nw.wall.name + ' · h ' + cm(z) + ' см' };
  }
  return { ok: true, wallId: null, x: snapGrid(wx), y: snapGrid(wy), z: null, label: 'таван' };
}
/**
 * The next point of a Cable at (wx, wy) in the Plan: a device, a point on a wall at the height of
 * the level (§9 т. 3), or by the level a point on the ceiling or in the floor.
 */
export function snapCable(wx: number, wy: number): Snap {
  const S = app.S; const t = snapThr();
  const nd = nearestDevice2(wx, wy, t);
  if (nd) return { kind: 'device', deviceId: nd.dev.id, label: TYPES[nd.dev.type].label + ' ' + nd.dev.name };
  // a click on an Отвор puts the point in it (§9 т. 5)
  const hole = holeNear(S, wx, wy, t);
  if (hole) return holeSnap(hole);
  const nw = nearestWall(S, wx, wy, t), lastZ = lastDraftZ();
  if (nw) {
    const z = levelHeight(S, app.cableLevel, lastZ), b = beltPoint(nw.wall, nw.t, z, t, true);
    return { kind: 'wall', wallId: nw.wall.id, t: b.t, z, side: sideOf(nw.wall, wx, wy), label: wallPtLabel(S, nw.wall, z) + (b.label ? ' · ' + b.label : '') };
  }
  if (levelSurface(S, app.cableLevel, lastZ) === 'floor') { const f = floorPoint(wx, wy, t); return { kind: 'floor', x: f.x, y: f.y, label: f.label }; }
  const c = ceilingPoint(wx, wy); return { kind: 'ceiling', x: c.x, y: c.y, label: 'таван' };
}

/** The point of a Кабел in an Отвор, as the pointer snaps to it. */
export const holeSnap = (o: Hole): Snap => ({ kind: 'hole', holeId: o.id, label: 'в Отвор ' + o.name });

export function moveDevice2(d: Device, wx: number, wy: number): void {
  if (d.wallId || TYPES[d.type].place === 'wall') { // wall-mounted items slide along walls and keep their height
    const nw = nearestWall(app.S, wx, wy, snapThr()); if (!nw) return;
    moveDevice(app.S, d, { wallId: nw.wall.id, t: nw.t, side: sideOf(nw.wall, wx, wy), x: nw.x, y: nw.y, z: d.z });
  } else moveDevice(app.S, d, { wallId: null, x: snapGrid(wx), y: snapGrid(wy), z: d.z });
}

export type Drag =
  | { kind: 'device'; id: string }
  | { kind: 'wallEnd'; id: string; end: 1 | 2 }
  | { kind: 'wallMove'; id: string; x1: number; y1: number; x2: number; y2: number; start?: { x: number; y: number } }
  | { kind: 'cablePt'; id: string; idx: number }
  /** an end of a Греда, a corner of a Колона, or the whole Колона (§8 т. 4) */
  | { kind: 'beamEnd'; id: string; end: 1 | 2 }
  | { kind: 'columnCorner'; id: string; i: number }
  | { kind: 'columnMove'; id: string; x: number; y: number }
  /** a corner of an Окачен таван (§8 т. 4) */
  | { kind: 'ceilingCorner'; id: string; i: number }
  /** a point of a ЛЕД лента, or the whole of it, from the line it had */
  | { kind: 'stripPt'; id: string; i: number }
  | { kind: 'stripMove'; id: string; line: [number, number][] }
  /** the whole of a ЛЕД лента in a Ниша along its край, from the part of it it had */
  | { kind: 'nicheMove'; id: string; from: number; to: number };
/** What pulls the whole of a ЛЕД лента by its line. */
export const stripDrag = (s: Strip): Drag => (isNiche(s) ? { kind: 'nicheMove', id: s.id, from: s.from, to: s.to } : { kind: 'stripMove', id: s.id, line: s.line.map(([x, y]) => [x, y]) });

/** What each drag of a device took hold of: the drag is one object from the press to the release. */
const grabs = new WeakMap<object, Grab[]>();
/** Moves the device of the drag `d` with `move`; its Кабели follow it, or with `keep` stay as they were when the drag began. */
export const dragDevice = (d: { id: string }, keep: boolean, move: () => void): void => dragDevices(d, () => [d.id], keep, move);
/** The same for all the devices that go with what the drag `d` moves. */
function dragDevices(d: object, ids: () => string[], keep: boolean, move: () => void): void {
  let g = grabs.get(d); if (!g) { g = ids().map((id) => grabDevice(app.S, id)); grabs.set(d, g); }
  move(); followDevices(app.S, g, keep);
}
/** Whether the Кабели stay while a device is dragged: Ctrl, or ⌘ / Meta. */
export const keepsCables = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => e.ctrlKey || e.metaKey;
/** Calls `then` when the key of `keepsCables` is pressed or let go of. */
export function onKeepKey(then: (keep: boolean) => void): void {
  for (const type of ['keydown', 'keyup'] as const) window.addEventListener(type, (e) => { if (!e.repeat && (e.key === 'Control' || e.key === 'Meta')) then(keepsCables(e)); });
}

export function dragWall(d: Drag, wx: number, wy: number, start?: { x: number; y: number }): void {
  const S = app.S; const w = wallById(S, d.id); if (!w) return;
  if (d.kind === 'wallEnd') {
    let x = wx, y = wy; const other = d.end === 1 ? { x: w.x2, y: w.y2 } : { x: w.x1, y: w.y1 }; let sn: { x: number; y: number } | null = null;
    for (const o of S.layout.walls) { if (o.id === w.id) continue; for (const [px, py] of [[o.x1, o.y1], [o.x2, o.y2]] as const) { if (Math.hypot(px - wx, py - wy) <= 0.15) sn = { x: px, y: py }; } }
    if (sn) { x = sn.x; y = sn.y; } else { if (app.ortho) { if (Math.abs(wx - other.x) > Math.abs(wy - other.y)) y = other.y; else x = other.x; } x = snapGrid(x); y = snapGrid(y); }
    if (d.end === 1) { w.x1 = x; w.y1 = y; } else { w.x2 = x; w.y2 = y; }
  } else if (d.kind === 'wallMove') { const dx = snapGrid(wx - start!.x), dy = snapGrid(wy - start!.y); w.x1 = d.x1 + dx; w.y1 = d.y1 + dy; w.x2 = d.x2 + dx; w.y2 = d.y2 + dy; }
}
export function applyDrag2(d: Drag, wx: number, wy: number, start: { x: number; y: number }, keep = false): void {
  const S = app.S;
  if (d.kind === 'device') { const dev = devById(S, d.id); if (dev) dragDevice(d, keep, () => moveDevice2(dev, wx, wy)); app.sel = { kind: 'device', id: d.id }; }
  else if (d.kind === 'stripPt' || d.kind === 'stripMove' || d.kind === 'nicheMove') {
    const s = devById(S, d.id); if (!s || !isStrip(s)) return;
    dragDevice(d, keep, () => {
      if (isNiche(s)) {
        if (d.kind === 'stripPt') dragNicheEnd(S, s, d.i ? 'to' : 'from', wx, wy, nicheSnap());
        else if (d.kind === 'nicheMove') slideNiche(S, s, d, wx - start.x, wy - start.y, snapOn());
      } else if (d.kind === 'stripPt') dragStripPoint(S, s, d.i, snapOn() ? { x: snapGrid(wx), y: snapGrid(wy) } : { x: toCm(wx), y: toCm(wy) }, snapOn() && app.ortho ? (from) => snapCeilingAngle(S, from, wx, wy) : null);
      else if (d.kind === 'stripMove') { const dx = snapGrid(wx - start.x), dy = snapGrid(wy - start.y); s.line = tidyLine(d.line.map(([x, y]) => [x + dx, y + dy])); }
    });
    app.sel = { kind: 'device', id: d.id };
  }
  else if (d.kind === 'wallEnd' || d.kind === 'wallMove') dragWall(d, wx, wy, start);
  else if (d.kind === 'beamEnd') { const b = S.beams.find((o) => o.id === d.id); if (b) dragBeamEnd(S, b, d.end, wx, wy, snapOn()); }
  else if (d.kind === 'columnCorner') { const c = S.columns.find((o) => o.id === d.id); if (c) dragColumnCorner(c, d.i, wx, wy); }
  else if (d.kind === 'ceilingCorner') { const c = S.ceilings.find((o) => o.id === d.id); if (c) dragDevices(d, () => nicheStrips(S, c.id).map((s) => s.id), keep, () => dragCeilingCorner(c, d.i, wx, wy, snapOn())); }
  else if (d.kind === 'columnMove') { const c = S.columns.find((o) => o.id === d.id); if (c) { c.x = d.x + snapGrid(wx - start.x); c.y = d.y + snapGrid(wy - start.y); } }
  else if (d.kind === 'cablePt') {
    const c = cableById(S, d.id); if (!c) return; const p = c.points[d.idx]; if (!p || p.kind === 'device' || p.kind === 'hole') return;
    // a dragged point snaps as a drawn one does (§9 т. 3)
    if (p.kind === 'wall') { const nw = nearestWall(S, wx, wy, snapThr()); if (nw) { p.wallId = nw.wall.id; p.t = beltPoint(nw.wall, nw.t, p.z, snapThr(), true).t; p.side = sideOf(nw.wall, wx, wy); } }
    else if (p.kind === 'floor') { const f = floorPoint(wx, wy, snapThr()); p.x = f.x; p.y = f.y; }
    else { const nw = nearestWall(S, wx, wy, snapThr()); if (nw) c.points[d.idx] = { kind: 'wall', wallId: nw.wall.id, t: nw.t, z: ceilH(S), side: sideOf(nw.wall, wx, wy) }; else { p.x = snapGrid(wx); p.y = snapGrid(wy); } }
  }
}
