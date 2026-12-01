// Разгъвка: one face of a wall, unfolded flat, as SVG markup, with the snapping,
// placing, picking and dragging that make it editable. They take the Project as an argument
// and need no DOM, so they are tested on their own; only `dragOnFace` changes the Project.
//
// On the face, u is metres from the left edge as seen from the face and z is the
// height from the floor. On the screen, x = ox + u·s and y = oy + (H − z)·s, so the
// stage treats (u, H − z) as its world point, as the Plan treats (x, y).
import type { CablePoint, Device, DeviceType, Project, Wall } from '@electro/shared';
import { CEIL_EPS, GRID, TYPES, ZSTEP } from './constants.ts';
import { ceilH, devById, devPos, distSeg, isCeil, projWall, ptPos, wallById, wallLen, wallPt, wallPtLabel } from './geometry.ts';
import type { PlanView } from './planSvg.ts';
import { cleanPt, type PlaceSnap } from './snap.ts';
import type { Draft, Selection, Snap } from './state.ts';
import { el, num, text } from './svg.ts';
import type { C } from './theme.ts';
import { clamp, cm, fmt } from './util.ts';

/** Which face of the wall: the side its normal points to (1) or the other one (−1), as `Device.side`. */
export type Face = 1 | -1;
export interface UZ { u: number; z: number }
/** A face of a wall as the Разгъвка lays it out. */
export interface Frame { wall: Wall; side: Face; /** length, m */ L: number; /** ceiling height, m */ H: number }

export function frameOf(S: Project, wallId: string | null | undefined, side: Face): Frame | null {
  const wall = wallById(S, wallId); return wall ? { wall, side, L: wallLen(wall), H: ceilH(S) } : null;
}
/** Seen from its other face, a wall runs from right to left. */
export const uOf = (f: Frame, t: number): number => (f.side > 0 ? t : 1 - t) * f.L;
export const tOf = (f: Frame, u: number): number => { const k = f.L ? clamp(u / f.L, 0, 1) : 0; return f.side > 0 ? k : 1 - k; };
/** A height on the 5 cm step, the ceiling when within 10 cm of it. */
export function snapHeight(z: number, H: number): number { z = Math.round(Math.round(z / ZSTEP) * ZSTEP * 1000) / 1000; return z > H - 0.1 ? H : clamp(z, 0, H); }
const snapU = (f: Frame, u: number): number => clamp(Math.round(Math.round(u / GRID) * GRID * 1000) / 1000, 0, f.L);

/** Where a point of a Трасе lies on the face, or null when it is not on this wall. */
export function onFace(S: Project, f: Frame, p: CablePoint): UZ | null {
  if (p.kind === 'wall') return p.wallId === f.wall.id ? { u: uOf(f, p.t), z: Math.min(p.z, f.H) } : null;
  if (p.kind === 'device') { const d = devById(S, p.deviceId); return d && d.wallId === f.wall.id ? { u: uOf(f, d.t!), z: devPos(S, d).z } : null; }
  return null;
}
/** The devices mounted on this wall, on either face. */
export function faceDevices(S: Project, f: Frame): { d: Device; u: number; z: number }[] {
  return S.devices.filter((d) => d.wallId === f.wall.id).map((d) => ({ d, u: uOf(f, d.t!), z: devPos(S, d).z }));
}
/**
 * A Трасе as it shows on the face: `runs` between neighbouring points on the face (with
 * the corner where the height changes), dashed `stubs` where it leaves the face (up to the
 * ceiling, or along the wall towards another wall), and a `mark` on each point.
 */
export interface FaceCable { runs: UZ[][]; stubs: UZ[][]; marks: (UZ & { i: number })[] }
export function faceCable(S: Project, f: Frame, pts: CablePoint[]): FaceCable {
  const at = pts.map((p) => onFace(S, f, p)); const out: FaceCable = { runs: [], stubs: [], marks: [] };
  for (let i = 0; i < pts.length; i++) {
    const a = at[i]; if (!a) continue;
    out.marks.push({ ...a, i });
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= pts.length) continue;
      const b = at[j];
      if (b) { if (j > i) out.runs.push(Math.abs(b.z - a.z) > CEIL_EPS ? [a, a.z < b.z ? { u: a.u, z: b.z } : { u: b.u, z: a.z }, b] : [a, b]); continue; }
      const q = ptPos(S, pts[j]!);
      if (q.z > a.z + CEIL_EPS || isCeil(S, q.z)) out.stubs.push([a, { u: a.u, z: f.H }]);
      else out.stubs.push([a, { u: uOf(f, projWall(f.wall, q.x, q.y).t), z: a.z }]);
    }
  }
  return out;
}

/** The view that fits the face into W × H px with `pad` px around it. */
export function fitFace(f: Frame, W: number, H: number, pad: number): PlanView {
  const s = Math.max(1, Math.min((W - pad * 2) / Math.max(f.L, 0.1), (H - pad * 2) / f.H));
  return { s, ox: (W - f.L * s) / 2, oy: (H - f.H * s) / 2 };
}

// editing on the face

export interface CableOpts {
  /** the pointer's reach, m */
  tol: number;
  ortho: boolean;
  /** the last point of the Cable being drawn, wherever it was set */
  last: CablePoint | null;
  /** „По тавана“: the point goes up to the ceiling */
  ceiling: boolean;
  /** a fixed height for the point, or null for the height of the pointer */
  fixH: number | null;
}
function nearestDevice(S: Project, f: Frame, u: number, z: number, max: number): Device | null {
  let best: { d: Device; dist: number } | null = null;
  for (const o of faceDevices(S, f)) { const dist = Math.hypot(o.u - u, o.z - z); if (dist <= max && (!best || dist < best.dist)) best = { d: o.d, dist }; }
  return best?.d ?? null;
}
/** The next point of a Cable at (u, z) on the face: a device on it, or a point on the wall. */
export function snapFaceCable(S: Project, f: Frame, u: number, z: number, o: CableOpts): Snap {
  const d = nearestDevice(S, f, u, z, o.tol * 1.6);
  if (d) return { kind: 'device', deviceId: d.id, label: TYPES[d.type].label + ' ' + d.name };
  let U = snapU(f, u), Z = o.ceiling ? f.H : o.fixH != null ? Math.min(o.fixH, f.H) : snapHeight(z, f.H);
  const last = o.last && onFace(S, f, o.last);
  // along a wall a Трасе runs only across or up and down (§9 т. 3)
  // (a fixed height leaves only the run across)
  if (o.ortho && last && !o.ceiling && o.fixH == null) { if (Math.abs(U - last.u) < Math.abs(Z - last.z)) U = last.u; else Z = last.z; }
  return { kind: 'wall', wallId: f.wall.id, t: tOf(f, U), z: Z, side: f.side, label: wallPtLabel(S, f.wall, Z) };
}
/** Where a new device of `kind` goes when placed at (u, z): on this face, at `fixH` or the pointer's height. */
export function placeOnFace(S: Project, f: Frame, kind: DeviceType, u: number, z: number, fixH: number | null): PlaceSnap {
  if (TYPES[kind].place === 'ceiling') return { ok: false, wallId: null, z: null, label: TYPES[kind].label + ' е на тавана: поставете я в Плана или в 3D' };
  const t = tOf(f, snapU(f, u)), p = wallPt(f.wall, t), Z = fixH != null ? Math.min(fixH, f.H) : snapHeight(z, f.H);
  return { ok: true, wallId: f.wall.id, t, side: f.side, x: p.x, y: p.y, z: Z, label: 'стена ' + f.wall.name + ' · h ' + cm(Z) + ' см' };
}
/** What a click at (u, z) selects: a device on the wall, else a Cable that runs on the face. */
export function hitFace(S: Project, f: Frame, u: number, z: number, tol: number): Selection | null {
  const d = nearestDevice(S, f, u, z, tol * 1.6); if (d) return { kind: 'device', id: d.id };
  let best: { id: string; dist: number } | null = null;
  const near = (id: string, dist: number) => { if (dist <= tol && (!best || dist < best.dist)) best = { id, dist }; };
  for (const c of S.cables) {
    const fc = faceCable(S, f, c.points);
    for (const run of [...fc.runs, ...fc.stubs]) for (let i = 1; i < run.length; i++) { const a = run[i - 1]!, b = run[i]!; near(c.id, distSeg(u, z, a.u, a.z, b.u, b.z)); }
    for (const m of fc.marks) near(c.id, Math.hypot(m.u - u, m.z - z));
  }
  const hit = best as { id: string } | null;
  return hit ? { kind: 'cable', id: hit.id } : null;
}
export type FaceDrag = { kind: 'device'; id: string } | { kind: 'cablePt'; id: string; idx: number };
/** What a press at (u, z) drags: a point of the selected Cable on this wall, or a device on it. */
export function pickFaceDrag(S: Project, f: Frame, sel: Selection | null, u: number, z: number, tol: number): FaceDrag | null {
  if (sel?.kind === 'cable') {
    const c = S.cables.find((x) => x.id === sel.id);
    if (c) for (let i = 0; i < c.points.length; i++) {
      const p = c.points[i]!; const q = p.kind === 'wall' ? onFace(S, f, p) : null;
      if (q && Math.hypot(q.u - u, q.z - z) <= tol * 1.4) return { kind: 'cablePt', id: c.id, idx: i };
    }
  }
  const d = nearestDevice(S, f, u, z, tol * 1.6);
  return d ? { kind: 'device', id: d.id } : null;
}
/** Moves what is dragged to (u, z) on the face; it stays on its wall and goes to the face it is seen on. */
export function dragOnFace(S: Project, f: Frame, d: FaceDrag, u: number, z: number): void {
  const t = tOf(f, snapU(f, u)), Z = snapHeight(z, f.H);
  if (d.kind === 'device') { const dev = devById(S, d.id); if (dev && dev.wallId === f.wall.id) { const p = wallPt(f.wall, t); dev.t = t; dev.z = Z; dev.side = f.side; dev.x = p.x; dev.y = p.y; } return; }
  const p = S.cables.find((c) => c.id === d.id)?.points[d.idx];
  if (p && p.kind === 'wall' && p.wallId === f.wall.id) { p.t = t; p.z = Z; p.side = f.side; }
}

// drawing

export interface ElevScene {
  S: Project;
  wallId: string;
  side: Face;
  /** px per metre and the screen position of the face's top left corner (u = 0 at the ceiling) */
  view: PlanView;
  /** size of the drawing in px */
  W: number;
  H: number;
  colors: typeof C;
  sel: Selection | null;
  draft: Draft | null;
  /** the pointer, snapped */
  snap: Snap | null;
  showGrid: boolean;
  showLabels: boolean;
  /** the last pointer was a finger: the snap mark shows only while drafting */
  isTouchOnly: boolean;
  /** colour of the Cable being drafted */
  draftColor: string;
}

export function renderElevation(sc: ElevScene): string {
  const { S, view, colors: C, sel } = sc;
  const out: string[] = [el('rect', { width: sc.W, height: sc.H, fill: C.paper })];
  const f = frameOf(S, sc.wallId, sc.side); if (!f) return out.join('');
  const X = (u: number) => view.ox + u * view.s, Y = (z: number) => view.oy + (f.H - z) * view.s;
  const points = (pts: UZ[]) => pts.map((p) => num(X(p.u)) + ',' + num(Y(p.z))).join(' ');
  const small = { fill: C.muted, size: 10, family: C.mono } as const;
  if (sc.showGrid) {
    for (let z = 0.5; z < f.H - 1e-6; z += 0.5) out.push(el('line', { x1: X(0), y1: Y(z), x2: X(f.L), y2: Y(z), stroke: C.gm, 'stroke-width': 1 }));
    for (let u = 0.5; u < f.L - 1e-6; u += 0.5) out.push(el('line', { x1: X(u), y1: Y(0), x2: X(u), y2: Y(f.H), stroke: C.gm, 'stroke-width': 1 }));
  }
  for (const o of S.layout.doors) {
    if (o.wallId !== f.wall.id) continue; const a = uOf(f, clamp(o.t - o.w / 2 / f.L, 0, 1)), b = uOf(f, clamp(o.t + o.w / 2 / f.L, 0, 1)); const h = Math.min(o.h, f.H);
    out.push(el('rect', { x: X(Math.min(a, b)), y: Y(h), width: Math.abs(b - a) * view.s, height: h * view.s, fill: C.dev, stroke: C.acc, 'stroke-width': 1.5 }));
  }
  out.push(el('rect', { x: X(0), y: Y(f.H), width: f.L * view.s, height: f.H * view.s, fill: 'none', stroke: C.wall, 'stroke-width': 2 }));
  out.push(text(X(f.L / 2), Y(0) + 6, fmt(f.L) + ' м', { ...small, align: 'center', base: 'top' }));
  out.push(text(X(0) - 4, Y(f.H), String(cm(f.H)), { ...small, align: 'right', base: 'middle' }));
  out.push(text(X(0) - 4, Y(0), '0', { ...small, align: 'right', base: 'middle' }));
  for (const c of S.cables) cable(c.color, c.points, !!sel && sel.kind === 'cable' && sel.id === c.id);
  for (const o of faceDevices(S, f)) device(o.d, o.u, o.z, !!sel && sel.kind === 'device' && sel.id === o.d.id);
  if (sc.draft?.type === 'cable') cable(sc.draftColor, sc.snap?.kind ? [...sc.draft.pts, cleanPt(sc.snap)] : sc.draft.pts, true);
  if (sc.snap?.kind && (!sc.isTouchOnly || sc.draft)) snapMark(sc.snap);
  return `<g stroke-linecap="round" stroke-linejoin="round">${out.join('')}</g>`;

  function cable(color: string, pts: CablePoint[], isSel: boolean): void {
    const fc = faceCable(S, f!, pts);
    for (const r of fc.runs) {
      if (isSel) out.push(el('polyline', { points: points(r), fill: 'none', stroke: C.acc, 'stroke-width': 7, 'stroke-opacity': 0.35 }));
      out.push(el('polyline', { points: points(r), fill: 'none', stroke: color, 'stroke-width': isSel ? 3 : 2 }));
    }
    for (const r of fc.stubs) out.push(el('polyline', { points: points(r), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-dasharray': '4 3' }));
    for (const m of fc.marks) out.push(el('circle', { cx: X(m.u), cy: Y(m.z), r: 3, fill: C.dev, stroke: color, 'stroke-width': 2 }));
  }
  function device(d: Device, u: number, z: number, isSel: boolean): void {
    const x = X(u), y = Y(z); const sym = { fill: C.dev, stroke: C.fg, 'stroke-width': 1.5 };
    if (isSel) out.push(el('circle', { cx: x, cy: y, r: 13, fill: C.acc, 'fill-opacity': 0.3 }));
    if (d.type === 'panel') out.push(el('rect', { x: x - 9, y: y - 12, width: 18, height: 24, fill: C.fg }));
    else if (d.type === 'box') out.push(el('rect', { x: x - 5, y: y - 5, width: 10, height: 10, transform: `rotate(45 ${num(x)} ${num(y)})`, ...sym }));
    else out.push(el('circle', { cx: x, cy: y, r: 6, ...sym }));
    if (!sc.showLabels) return;
    const below = d.type === 'panel' ? 14 : 8;
    out.push(text(x, y + below, d.name, { fill: C.fg, size: 10, family: C.mono, align: 'center', base: 'top' }));
    out.push(text(x, y + below + 12, cm(z) + ' см', { ...small, align: 'center', base: 'top' }));
  }
  /** A crosshair on the snapped point, with what it snapped to. */
  function snapMark(sn: Snap): void {
    const p = onFace(S, f!, cleanPt(sn)); if (!p) return; const x = X(p.u), y = Y(p.z);
    out.push(el('circle', { cx: x, cy: y, r: 8, fill: 'none', stroke: C.acc, 'stroke-width': 1.5 }));
    out.push(el('path', { d: `M${num(x - 12)} ${num(y)}H${num(x + 12)}M${num(x)} ${num(y - 12)}V${num(y + 12)}`, stroke: C.acc, 'stroke-width': 1.5 }));
    if (sn.label) out.push(text(x + 12, y - 8, sn.label, { fill: C.fg, size: 11, family: C.font, align: 'left', base: 'bottom' }));
  }
}
