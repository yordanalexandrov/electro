// Разгъвка: one face of a wall, unfolded flat, as SVG markup, with the snapping,
// placing, picking and dragging that make it editable. They take the Project as an argument
// and need no DOM, so they are tested on their own; only `dragOnFace` changes the Project.
//
// On the face, u is metres from the left edge as seen from the face and z is the
// height from the floor. On the screen, x = ox + u·s and y = oy + (H − z)·s, so the
// stage treats (u, H − z) as its world point, as the Plan treats (x, y).
import type { BeltProfile, CablePoint, Device, DeviceType, Project, Wall } from '@electro/shared';
import { deviceLines, snapToBelts, wallZones } from './belts.ts';
import { CEIL_EPS, GRID, TYPES, ZSTEP } from './constants.ts';
import { ceilH, devById, devPos, distSeg, isCeil, projWall, ptPos, wallById, wallLen, wallPt, wallPtLabel } from './geometry.ts';
import type { PlanView } from './planSvg.ts';
import { cleanPt, type PlaceSnap } from './snap.ts';
import type { Draft, Selection, Snap } from './state.ts';
import { badge as badgeSvg, el, num, text } from './svg.ts';
import { markColour, type C } from './theme.ts';
import { clamp, cm, fmt } from './util.ts';
import { MARK_SIGN, type CheckMark } from './validate.ts';

/** Which face of the wall: the side its normal points to (1) or the other one (−1), as `Device.side`. */
export type Face = 1 | -1;
export interface UZ { u: number; z: number }
/** A point on the wall, and whether it is on the other face (`back`): seen through the wall, not edited from here. */
export interface FacePt extends UZ { back: boolean }
const isBack = (f: Frame, side: number | undefined): boolean => (side || 1) !== f.side;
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

/** Where a point of a Трасе lies on the wall, or null when it is not on this wall. */
export function onFace(S: Project, f: Frame, p: CablePoint): FacePt | null {
  if (p.kind === 'wall') return p.wallId === f.wall.id ? { u: uOf(f, p.t), z: Math.min(p.z, f.H), back: isBack(f, p.side) } : null;
  if (p.kind === 'device') { const d = devById(S, p.deviceId); return d && d.wallId === f.wall.id ? { u: uOf(f, d.t!), z: devPos(S, d).z, back: isBack(f, d.side) } : null; }
  return null;
}
/** The devices mounted on this wall, on either face. */
export function faceDevices(S: Project, f: Frame): (FacePt & { d: Device })[] {
  return S.devices.filter((d) => d.wallId === f.wall.id).map((d) => ({ d, u: uOf(f, d.t!), z: devPos(S, d).z, back: isBack(f, d.side) }));
}
/**
 * A Трасе as it shows on the wall: `runs` between neighbouring points on the wall (with
 * the corner where the height changes), dashed `stubs` where it leaves the wall (up to the
 * ceiling, or along the wall towards another wall), and a `mark` on each point. A run or
 * stub is `back` when it lies wholly on the other face.
 */
export interface FaceLine { pts: UZ[]; back: boolean }
export interface FaceCable { runs: FaceLine[]; stubs: FaceLine[]; marks: (FacePt & { i: number })[] }
export function faceCable(S: Project, f: Frame, pts: CablePoint[]): FaceCable {
  const at = pts.map((p) => onFace(S, f, p)); const out: FaceCable = { runs: [], stubs: [], marks: [] };
  for (let i = 0; i < pts.length; i++) {
    const a = at[i]; if (!a) continue;
    out.marks.push({ ...a, i });
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= pts.length) continue;
      const b = at[j];
      if (b) { if (j > i) out.runs.push({ pts: Math.abs(b.z - a.z) > CEIL_EPS ? [a, a.z < b.z ? { u: a.u, z: b.z } : { u: b.u, z: a.z }, b] : [a, b], back: a.back && b.back }); continue; }
      const q = ptPos(S, pts[j]!);
      if (pts[j]!.kind === 'floor') out.stubs.push({ pts: [a, { u: a.u, z: 0 }], back: a.back });
      else if (q.z > a.z + CEIL_EPS || isCeil(S, q.z)) out.stubs.push({ pts: [a, { u: a.u, z: f.H }], back: a.back });
      else out.stubs.push({ pts: [a, { u: uOf(f, projWall(f.wall, q.x, q.y).t), z: a.z }], back: a.back });
    }
  }
  return out;
}

/** The face of `Device.side` or `CablePoint.side`: 1 unless it is negative. */
const toFace = (side: number | undefined): Face => (side && side < 0 ? -1 : 1);
/** The wall and face a point of a Трасе is on: its own, or its device's; null on the ceiling. */
export function faceOfPoint(S: Project, p: CablePoint | null): { wallId: string; side: Face } | null {
  if (p?.kind === 'wall') return { wallId: p.wallId, side: toFace(p.side) };
  const d = p?.kind === 'device' ? devById(S, p.deviceId) : null;
  return d?.wallId ? { wallId: d.wallId, side: toFace(d.side) } : null;
}
/** Where the Разгъвка goes to show an object: (u, z) on the face shown, another face, or the Plan. */
export type FaceGoal = { go: 'center'; u: number; z: number } | { go: 'face'; wallId: string; side: Face } | { go: 'plan' };
/**
 * Where the Разгъвка goes to show an object (a row of „Проверки“, §10 т. 5): to it on the face
 * shown when it is there, else to the face of its wall, else to the Plan when it is on no wall.
 */
export function goToOnFace(S: Project, f: Frame | null, sel: Selection): FaceGoal {
  const elsewhere = (wallId: string, side: Face): FaceGoal => ({ go: 'face', wallId, side });
  if (sel.kind === 'wall') {
    if (f?.wall.id === sel.id) return { go: 'center', u: f.L / 2, z: f.H / 2 };
    return wallById(S, sel.id) ? elsewhere(sel.id, 1) : { go: 'plan' };
  }
  if (sel.kind === 'device') {
    const d = devById(S, sel.id), on = d && faceOfPoint(S, { kind: 'device', deviceId: d.id });
    if (!d || !on) return { go: 'plan' };
    return f && f.wall.id === on.wallId && f.side === on.side ? { go: 'center', u: uOf(f, d.t!), z: devPos(S, d).z } : elsewhere(on.wallId, on.side);
  }
  const c = S.cables.find((x) => x.id === sel.id); if (!c) return { go: 'plan' };
  const here = f ? c.points.map((p) => onFace(S, f, p)).filter((q): q is FacePt => !!q && !q.back) : [];
  // the middle of the box around its points on this face
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2;
  if (here.length) return { go: 'center', u: mid(here.map((q) => q.u)), z: mid(here.map((q) => q.z)) };
  for (const p of c.points) { const on = faceOfPoint(S, p); if (on) return elsewhere(on.wallId, on.side); }
  return { go: 'plan' };
}

/** The view that fits the face into W × H px with `pad` px around it. */
export function fitFace(f: Frame, W: number, H: number, pad: number): PlanView {
  const s = Math.max(1, Math.min((W - pad * 2) / Math.max(f.L, 0.1), (H - pad * 2) / f.H));
  return { s, ox: (W - f.L * s) / 2, oy: (H - f.H * s) / 2 };
}

// editing on the face

/** How a point on the face snaps: to the belts of `profile` and the grid, or (`snap` false) to nothing. */
export interface SnapOpts {
  /** the pointer's reach, m */
  tol: number;
  profile: BeltProfile;
  /** off while Shift is held or „Прилепване“ is off (§9 т. 3) */
  snap: boolean;
}
export interface CableOpts extends SnapOpts {
  ortho: boolean;
  /** the last point of the Cable being drawn, wherever it was set */
  last: CablePoint | null;
}
/**
 * (u, z) on the face as a point of a Трасе: on the line of a belt or the vertical of a device
 * within reach, else on the grid of 10 cm along the wall and 5 cm in height; to the centimetre without snapping.
 */
function snapOnFace(S: Project, f: Frame, u: number, z: number, o: SnapOpts): UZ & { label?: string } {
  const cmOf = (v: number) => Math.round(v * 100) / 100;
  if (!o.snap) return { u: clamp(cmOf(u), 0, f.L), z: clamp(cmOf(z), 0, f.H) };
  const t = tOf(f, u), b = snapToBelts(S, f.wall, t * f.L, z, o.profile, o.tol * 1.5);
  const U = b.u !== t * f.L ? uOf(f, b.u / f.L) : snapU(f, u), Z = b.z !== z ? b.z : snapHeight(z, f.H);
  return b.label ? { u: U, z: Z, label: b.label } : { u: U, z: Z };
}
/** The device on the wall nearest to (u, z) within `max`; with `front`, only one on this face. */
function nearestDevice(S: Project, f: Frame, u: number, z: number, max: number, front: boolean): Device | null {
  let best: { d: Device; dist: number } | null = null;
  for (const o of faceDevices(S, f)) { if (front && o.back) continue; const dist = Math.hypot(o.u - u, o.z - z); if (dist <= max && (!best || dist < best.dist)) best = { d: o.d, dist }; }
  return best?.d ?? null;
}
/** The next point of a Cable at (u, z) on the face: a device on this face, or a point on it. */
export function snapFaceCable(S: Project, f: Frame, u: number, z: number, o: CableOpts): Snap {
  // the Cable runs on this face: a device on the other one is seen, not reached
  const d = nearestDevice(S, f, u, z, o.tol * 1.6, true);
  if (d) return { kind: 'device', deviceId: d.id, label: TYPES[d.type].label + ' ' + d.name };
  const s = snapOnFace(S, f, u, z, o); let U = s.u, Z = s.z;
  const last = o.last && onFace(S, f, o.last);
  // along a wall a Трасе runs only across or up and down (§9 т. 3)
  if (o.snap && o.ortho && last) { if (Math.abs(U - last.u) < Math.abs(Z - last.z)) U = last.u; else Z = last.z; }
  return { kind: 'wall', wallId: f.wall.id, t: tOf(f, U), z: Z, side: f.side, label: wallPtLabel(S, f.wall, Z) + (s.label ? ' · ' + s.label : '') };
}
/** Where a new device of `kind` goes when placed at (u, z): on this face, at `fixH` or the pointer's height. */
export function placeOnFace(S: Project, f: Frame, kind: DeviceType, u: number, z: number, fixH: number | null): PlaceSnap {
  if (TYPES[kind].place === 'ceiling') return { ok: false, wallId: null, z: null, label: TYPES[kind].label + ' е на тавана: поставете я в Плана или в 3D' };
  const t = tOf(f, snapU(f, u)), p = wallPt(f.wall, t), Z = fixH != null ? Math.min(fixH, f.H) : snapHeight(z, f.H);
  return { ok: true, wallId: f.wall.id, t, side: f.side, x: p.x, y: p.y, z: Z, label: 'стена ' + f.wall.name + ' · h ' + cm(Z) + ' см' };
}
/** What a click at (u, z) selects: a device on the wall (either face), else a Cable that runs on it. */
export function hitFace(S: Project, f: Frame, u: number, z: number, tol: number): Selection | null {
  const d = nearestDevice(S, f, u, z, tol * 1.6, false); if (d) return { kind: 'device', id: d.id };
  let best: { id: string; dist: number } | null = null;
  const near = (id: string, dist: number) => { if (dist <= tol && (!best || dist < best.dist)) best = { id, dist }; };
  for (const c of S.cables) {
    const fc = faceCable(S, f, c.points);
    for (const { pts: run } of [...fc.runs, ...fc.stubs]) for (let i = 1; i < run.length; i++) { const a = run[i - 1]!, b = run[i]!; near(c.id, distSeg(u, z, a.u, a.z, b.u, b.z)); }
    for (const m of fc.marks) near(c.id, Math.hypot(m.u - u, m.z - z));
  }
  const hit = best as { id: string } | null;
  return hit ? { kind: 'cable', id: hit.id } : null;
}
export type FaceDrag = { kind: 'device'; id: string } | { kind: 'cablePt'; id: string; idx: number };
/**
 * What a press at (u, z) drags: a point of the selected Cable on this face, or a device on it.
 * What is on the other face is not dragged from here: „Другото лице“ shows it to edit.
 */
export function pickFaceDrag(S: Project, f: Frame, sel: Selection | null, u: number, z: number, tol: number): FaceDrag | null {
  if (sel?.kind === 'cable') {
    const c = S.cables.find((x) => x.id === sel.id);
    if (c) for (let i = 0; i < c.points.length; i++) {
      const p = c.points[i]!; const q = p.kind === 'wall' ? onFace(S, f, p) : null;
      if (q && !q.back && Math.hypot(q.u - u, q.z - z) <= tol * 1.4) return { kind: 'cablePt', id: c.id, idx: i };
    }
  }
  const d = nearestDevice(S, f, u, z, tol * 1.6, true);
  return d ? { kind: 'device', id: d.id } : null;
}
/**
 * Moves what is dragged to (u, z) on the face. It stays on its wall and on its face. A point of
 * a Cable snaps as a drawn one does (§9 т. 3), when `o` is given.
 */
export function dragOnFace(S: Project, f: Frame, d: FaceDrag, u: number, z: number, o?: SnapOpts): void {
  if (d.kind === 'device') {
    const t = tOf(f, snapU(f, u)), Z = snapHeight(z, f.H);
    const dev = devById(S, d.id); if (dev && dev.wallId === f.wall.id && !isBack(f, dev.side)) { const p = wallPt(f.wall, t); dev.t = t; dev.z = Z; dev.x = p.x; dev.y = p.y; }
    return;
  }
  const s = o ? snapOnFace(S, f, u, z, o) : { u: snapU(f, u), z: snapHeight(z, f.H) };
  const p = S.cables.find((c) => c.id === d.id)?.points[d.idx];
  if (p && p.kind === 'wall' && p.wallId === f.wall.id && !isBack(f, p.side)) { p.t = tOf(f, s.u); p.z = s.z; }
}

// drawing

/** How the other face shows through the wall. */
const BACK_OPACITY = 0.4, BACK_DASH = '2 2';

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
  /** the marks of the Проверки by object id (§10 т. 6) */
  marks?: Map<string, CheckMark>;
  /** the belts of the wall, by the Project's profile, and the verticals of its devices (§9 т. 3) */
  belts?: boolean;
  /** the length of the wall under it and the heights of the ceiling and floor beside it; on unless false */
  measures?: boolean;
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
    if (o.wallId !== f.wall.id) continue; const a = uOf(f, clamp(o.t - o.w / 2 / f.L, 0, 1)), b = uOf(f, clamp(o.t + o.w / 2 / f.L, 0, 1)); const z = Math.min(o.z, f.H), h = Math.min(o.z + o.h, f.H);
    out.push(el('rect', { x: X(Math.min(a, b)), y: Y(h), width: Math.abs(b - a) * view.s, height: (h - z) * view.s, fill: C.dev, stroke: C.acc, 'stroke-width': 1.5 }));
  }
  if (sc.belts) belts();
  out.push(el('rect', { x: X(0), y: Y(f.H), width: f.L * view.s, height: f.H * view.s, fill: 'none', stroke: C.wall, 'stroke-width': 2 }));
  if (sc.measures !== false) {
    out.push(text(X(f.L / 2), Y(0) + 6, fmt(f.L) + ' м', { ...small, align: 'center', base: 'top' }));
    out.push(text(X(0) - 4, Y(f.H), String(cm(f.H)), { ...small, align: 'right', base: 'middle' }));
    out.push(text(X(0) - 4, Y(0), '0', { ...small, align: 'right', base: 'middle' }));
  }
  const markOf = (id: string) => sc.marks?.get(id);
  for (const c of S.cables) cable(c.color, c.points, !!sel && sel.kind === 'cable' && sel.id === c.id, markOf(c.id));
  // what is on the other face shows faintly, as seen through the wall
  for (const o of faceDevices(S, f)) device(o.d, o, !!sel && sel.kind === 'device' && sel.id === o.d.id, markOf(o.d.id));
  if (sc.draft?.type === 'cable') cable(sc.draftColor, sc.snap?.kind ? [...sc.draft.pts, cleanPt(sc.snap)] : sc.draft.pts, true);
  if (sc.snap?.kind && (!sc.isTouchOnly || sc.draft)) snapMark(sc.snap);
  return `<g stroke-linecap="round" stroke-linejoin="round">${out.join('')}</g>`;

  /** The badge of a Проверка in the colour of its mark. */
  function badge(x: number, y: number, m: CheckMark): void { out.push(badgeSvg(x, y, markColour(m, C), MARK_SIGN[m], C)); }
  function cable(color: string, pts: CablePoint[], isSel: boolean, mark?: CheckMark): void {
    const fc = faceCable(S, f!, pts);
    for (const r of fc.runs) {
      const faint = r.back ? BACK_OPACITY : undefined;
      if (mark) out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: markColour(mark, C), 'stroke-width': 10, 'stroke-opacity': 0.4 }));
      if (isSel) out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: C.acc, 'stroke-width': 7, 'stroke-opacity': 0.35 }));
      out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: color, 'stroke-width': isSel ? 3 : 2, 'stroke-opacity': faint, 'stroke-dasharray': r.back ? BACK_DASH : undefined }));
    }
    for (const r of fc.stubs) out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-dasharray': '4 3', 'stroke-opacity': r.back ? BACK_OPACITY : undefined }));
    for (const m of fc.marks) out.push(el('circle', { cx: X(m.u), cy: Y(m.z), r: 3, fill: C.dev, stroke: color, 'stroke-width': 2, opacity: m.back ? BACK_OPACITY : undefined }));
    // the badge on the middle of the first stretch of its first run on the face, or on its point here when it only touches it
    const run = fc.runs[0]?.pts, at = run ? { u: (run[0]!.u + run[1]!.u) / 2, z: (run[0]!.z + run[1]!.z) / 2 } : fc.marks[0];
    if (mark && at) badge(X(at.u), Y(at.z), mark);
  }
  function device(d: Device, at: FacePt, isSel: boolean, mark?: CheckMark): void {
    const x = X(at.u), y = Y(at.z), z = at.z;
    if (at.back) out.push(`<g opacity="${BACK_OPACITY}" stroke-dasharray="${BACK_DASH}">`);
    const sym = { fill: C.dev, stroke: C.fg, 'stroke-width': 1.5 };
    if (isSel) out.push(el('circle', { cx: x, cy: y, r: 13, fill: C.acc, 'fill-opacity': 0.3 }));
    if (d.type === 'panel') out.push(el('rect', { x: x - 9, y: y - 12, width: 18, height: 24, fill: C.fg }));
    else if (d.type === 'box') out.push(el('rect', { x: x - 5, y: y - 5, width: 10, height: 10, transform: `rotate(45 ${num(x)} ${num(y)})`, ...sym }));
    else out.push(el('circle', { cx: x, cy: y, r: 6, ...sym }));
    const ring = d.type === 'panel' ? 16 : 10;
    if (mark) { out.push(el('circle', { cx: x, cy: y, r: ring, fill: 'none', stroke: markColour(mark, C), 'stroke-width': 2.5 })); badge(x + ring * 0.75, y - ring * 0.75, mark); }
    if (sc.showLabels) {
      const below = mark ? ring + 3 : d.type === 'panel' ? 14 : 8;
      out.push(text(x, y + below, d.name, { fill: C.fg, size: 10, family: C.mono, align: 'center', base: 'top' }));
      out.push(text(x, y + below + 12, cm(z) + ' см', { ...small, align: 'center', base: 'top' }));
    }
    if (at.back) out.push('</g>');
  }
  /** The belts as see-through bands with their line, the verticals of the devices dashed. */
  function belts(): void {
    for (const z of wallZones(S, f!.wall, S.settings.beltProfile)) {
      const a = uOf(f!, z.u0 / f!.L), b = uOf(f!, z.u1 / f!.L);
      out.push(el('rect', { x: X(Math.min(a, b)), y: Y(z.z1), width: Math.abs(b - a) * view.s, height: (z.z1 - z.z0) * view.s, fill: C.acc, 'fill-opacity': 0.1, class: 'belt' }));
      const at = z.dir === 'h' ? { x1: X(Math.min(a, b)), y1: Y(z.at), x2: X(Math.max(a, b)), y2: Y(z.at) } : { x1: X(uOf(f!, z.at / f!.L)), y1: Y(z.z0), x2: X(uOf(f!, z.at / f!.L)), y2: Y(z.z1) };
      out.push(el('line', { ...at, stroke: C.acc, 'stroke-width': 1, 'stroke-opacity': 0.5, 'stroke-dasharray': '6 4' }));
    }
    for (const l of deviceLines(S, f!.wall)) { const x = X(uOf(f!, l.u / f!.L)); out.push(el('line', { x1: x, y1: Y(0), x2: x, y2: Y(f!.H), stroke: C.acc, 'stroke-width': 1, 'stroke-opacity': 0.35, 'stroke-dasharray': '2 4' })); }
  }
  /** A crosshair on the snapped point, with what it snapped to. */
  function snapMark(sn: Snap): void {
    const p = onFace(S, f!, cleanPt(sn)); if (!p) return; const x = X(p.u), y = Y(p.z);
    out.push(el('circle', { cx: x, cy: y, r: 8, fill: 'none', stroke: C.acc, 'stroke-width': 1.5 }));
    out.push(el('path', { d: `M${num(x - 12)} ${num(y)}H${num(x + 12)}M${num(x)} ${num(y - 12)}V${num(y + 12)}`, stroke: C.acc, 'stroke-width': 1.5 }));
    if (sn.label) out.push(text(x + 12, y - 8, sn.label, { fill: C.fg, size: 11, family: C.font, align: 'left', base: 'bottom' }));
  }
}
