// Разгъвка: one face of a wall, unfolded flat, as SVG markup, with the snapping,
// placing, picking and dragging that make it editable. They take the Project as an argument
// and need no DOM, so they are tested on their own; only `dragOnFace` changes the Project.
//
// On the face, u is metres from the left edge as seen from the face and z is the
// height from the floor. On the screen, x = ox + u·s and y = oy + (H − z)·s, so the
// stage treats (u, H − z) as its world point, as the Plan treats (x, y).
import type { Beam, BeltProfile, CablePoint, Column, Device, DeviceType, Hole, Lining, Project, Room, Wall, WallForbiddenZone } from './index.ts';
import { dragLiningEnd, dragZoneEdge, type ZoneEdge } from './cavity.ts';
import { deviceLines, snapToBelts, wallZones } from './belts.ts';
import { CEIL_EPS, GRID, TYPES, WALL_T, ZSTEP } from './constants.ts';
import { ceilH, devById, devPos, distSeg, isCeil, projWall, ptPos, roomName, sideRaw, wallById, wallLen, wallOff, wallPt, wallPtLabel } from './geometry.ts';
import { cleanPt, type Draft, type PlaceSnap, type PlanView, type Snap } from './drawing.ts';
import { hasLan } from './frames.ts';
import { badge as badgeSvg, el, lanMark, num, text, unresolvedDot, type TextStyle } from './svg.ts';
import { boxAt, patched, Tags, textBox } from './tags.ts';
import { markColour, type Ink } from './ink.ts';
import { clamp, cm, fmt, inPoly } from './util.ts';
import { MARK_SIGN, type CheckMark, type Selection } from './validate.ts';
import { cableCircuitColour } from './circuits.ts';
import { focusIds } from './focus.ts';
import { BEAM_DEPTH, beamCorners, columnCorners, moveHole, holePos, selectableIn, type Mode, type HoleAt } from './structure.ts';

/** Which face of the wall: the side its normal points to (1) or the other one (−1), as `Device.side`. */
export type Face = 1 | -1;
export interface UZ { u: number; z: number }
/** A point on the wall, and whether it is on the other face (`back`): seen through the wall, not edited from here. */
export interface FacePt extends UZ { back: boolean; /** in an Отвор through the wall: on both faces */ through?: true }
/** The other face of the same wall. */
export const otherFace = (side: Face): Face => (side > 0 ? -1 : 1);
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
export const snapU = (f: Frame, u: number): number => clamp(Math.round(Math.round(u / GRID) * GRID * 1000) / 1000, 0, f.L);

/** Where a point of a Трасе lies on the wall, or null when it is not on this wall. */
export function onFace(S: Project, f: Frame, p: CablePoint): FacePt | null {
  if (p.kind === 'wall') return p.wallId === f.wall.id ? { u: uOf(f, p.t), z: Math.min(p.z, f.H), back: isBack(f, p.side) } : null;
  if (p.kind === 'device') { const d = devById(S, p.deviceId); return d && d.wallId === f.wall.id ? { u: uOf(f, d.t!), z: devPos(S, d).z, back: isBack(f, d.side) } : null; }
  // a point in an Отвор of this wall is in it, at the Отвор (§9 т. 5)
  if (p.kind === 'hole') { const o = S.holes.find((x) => x.id === p.holeId); return o?.host === 'wall' && o.hostId === f.wall.id ? { u: uOf(f, o.t), z: o.z, back: false, through: true } : null; }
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
 * stub is `back` when it lies wholly on the other face, also from the Отвор it came through.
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
      if (b) { if (j > i) out.runs.push({ pts: Math.abs(b.z - a.z) > CEIL_EPS ? [a, a.z < b.z ? { u: a.u, z: b.z } : { u: b.u, z: a.z }, b] : [a, b], back: (a.back || b.back) && (a.back || !!a.through) && (b.back || !!b.through) }); continue; }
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
  // an Обшивка or a Забранена зона on a wall: in the middle of it on its face
  const onWallOf = sel.kind === 'lining' ? S.linings.find((x) => x.id === sel.id) : sel.kind === 'zone' ? S.zones.find((x) => x.id === sel.id) : undefined;
  if (onWallOf) {
    if (!('wallId' in onWallOf) || !wallById(S, onWallOf.wallId)) return { go: 'plan' };
    const z = 'z1' in onWallOf ? (onWallOf.z1 + onWallOf.z2) / 2 : (f?.H ?? ceilH(S)) / 2;
    return f && f.wall.id === onWallOf.wallId && f.side === onWallOf.side ? { go: 'center', u: uOf(f, (onWallOf.t1 + onWallOf.t2) / 2), z } : elsewhere(onWallOf.wallId, onWallOf.side);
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

/** A wall of a Стая as its sheet unfolds it: the face that looks into the Стая and the stretch of it along the Стая, u0..u1 on that face, m. */
export interface RoomWall { f: Frame; u0: number; u1: number }

/** How far a side of a Стая may lie from the face of its wall, m: Sweet Home 3D draws a Стая on the faces, by hand it is often on the axes. */
const ROOM_WALL_TOL = 0.06;
/** The shortest stretch of a wall along a Стая that is unfolded, m. */
const ROOM_WALL_MIN = 0.1;

/**
 * The walls of Стая `r`, in the order of its sides: each wall a side of the Стая lies
 * along, on the face towards the Стая, and only the stretch of it along that side.
 */
export function roomWalls(S: Project, r: Room): RoomWall[] {
  const out: RoomWall[] = [];
  r.pts.forEach(([ax, ay], i) => {
    const [bx, by] = r.pts[(i + 1) % r.pts.length]!;
    for (const w of S.layout.walls) {
      const L = wallLen(w), near = (w.th || WALL_T) / 2 + ROOM_WALL_TOL;
      if (L < ROOM_WALL_MIN || Math.abs(sideRaw(w, ax, ay)) > near || Math.abs(sideRaw(w, bx, by)) > near) continue;
      const along = (x: number, y: number) => ((x - w.x1) * (w.x2 - w.x1) + (y - w.y1) * (w.y2 - w.y1)) / (L * L);
      const ta = along(ax, ay), tb = along(bx, by);
      const t0 = clamp(Math.min(ta, tb), 0, 1), t1 = clamp(Math.max(ta, tb), 0, 1);
      if ((t1 - t0) * L < ROOM_WALL_MIN) continue;
      const probe = wallOff(w, (t0 + t1) / 2, 1, ROOM_WALL_TOL);
      const f = frameOf(S, w.id, inPoly(r.pts, probe.x, probe.y) ? 1 : -1)!;
      const [u0, u1] = [uOf(f, t0), uOf(f, t1)].sort((a, b) => a - b) as [number, number];
      // a side split in two by a point on it is still one stretch of the wall; stretches apart (a U around a wall) stay two
      const same = out.find((o) => o.f.wall.id === w.id && o.f.side === f.side && u0 <= o.u1 + ROOM_WALL_TOL && u1 >= o.u0 - ROOM_WALL_TOL);
      if (same) { same.u0 = Math.min(same.u0, u0); same.u1 = Math.max(same.u1, u1); } else out.push({ f, u0, u1 });
    }
  });
  return out;
}

/** What the user calls the face: „откъм Хол“, by the Стаи before it; its number when there are none, or when both faces have the same. */
export function faceLabel(S: Project, f: Frame): string {
  const names = (side: Face) => S.layout.rooms.filter((r) => roomWalls(S, r).some((x) => x.f.wall.id === f.wall.id && x.f.side === side)).map((r) => roomName(S, r)).join(', ');
  const here = names(f.side), nr = f.side > 0 ? 'лице 1' : 'лице 2';
  return !here ? nr : `откъм ${here}` + (here === names(otherFace(f.side)) ? `, ${nr}` : '');
}
/** The view of a face of `L` m in `W` px after the wall is turned: as near as before, with the same place of the wall in the middle. */
export const turnedView = (v: PlanView, L: number, W: number): PlanView => ({ s: v.s, ox: W - v.ox - L * v.s, oy: v.oy });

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
  const t = tOf(f, u), b = snapToBelts(S, f.wall, t * f.L, z, o.profile, o.tol);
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
  const d = nearestDevice(S, f, u, z, o.tol, true);
  if (d) return { kind: 'device', deviceId: d.id, label: TYPES[d.type].label + ' ' + d.name };
  // a click on an Отвор on the face puts the point in it (§9 т. 5)
  const hole = allFaceHoles(S, f).map((p) => ({ o: p.o, d: Math.hypot(p.u - u, p.z - z) })).filter((h) => h.d <= Math.max(o.tol, h.o.dia / 2)).sort((p, q) => p.d - q.d)[0]?.o;
  if (hole) return { kind: 'hole', holeId: hole.id, label: 'в Отвор ' + hole.name };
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
/** The Отвори through this wall: they show on both of its faces. */
export function faceHoles(S: Project, f: Frame): (UZ & { o: Hole })[] {
  return S.holes.filter((o) => o.host === 'wall' && o.hostId === f.wall.id).map((o) => ({ o, u: uOf(f, o.t), z: o.z }));
}
/** How far in front of a face a Греда or a Колона may stand and still be on it, m. */
const FACE_REACH = 0.05;
/** A part of the Конструкция on the face: from u0 to u1 along it and from z0 to z1 in height. */
export interface FaceBox { u0: number; u1: number; z0: number; z1: number }
export interface FaceStructure {
  /** Колони close up to the face or in the wall, from the floor to the ceiling */
  columns: (FaceBox & { c: Column })[];
  /** Греди along the face or on it, under the ceiling */
  beams: (FaceBox & { b: Beam })[];
  /** the Отвори of those Греди and Колони; those of the wall itself are `faceHoles` */
  holes: (UZ & { o: Hole })[];
}
/**
 * The Греди and Колони that stand at this face of the wall (§8 т. 3): their outline in the plan
 * reaches the face, from inside the wall up to `FACE_REACH` in front of it. On the face they show
 * over the stretch they cover along it.
 */
export function faceStructure(S: Project, f: Frame): FaceStructure {
  const w = f.wall, L = f.L || 1, ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, nx = -uy * f.side, ny = ux * f.side, half = w.th / 2;
  const span = (pts: { x: number; y: number }[]): { u0: number; u1: number } | null => {
    const s = pts.map((p) => (p.x - w.x1) * nx + (p.y - w.y1) * ny), along = pts.map((p) => (p.x - w.x1) * ux + (p.y - w.y1) * uy);
    if (Math.max(...s) < half - 0.01 || Math.min(...s) > half + FACE_REACH) return null;
    const a = Math.max(0, Math.min(...along)), b = Math.min(f.L, Math.max(...along));
    if (b - a < 1e-6) return null;
    const ua = uOf(f, a / L), ub = uOf(f, b / L);
    return { u0: Math.min(ua, ub), u1: Math.max(ua, ub) };
  };
  const out: FaceStructure = { columns: [], beams: [], holes: [] };
  for (const c of S.columns) { const sp = span(columnCorners(c)); if (sp) out.columns.push({ c, ...sp, z0: 0, z1: f.H }); }
  for (const b of S.beams) { const sp = span(beamCorners(b)); if (sp) out.beams.push({ b, ...sp, z0: f.H - b.depth, z1: f.H }); }
  const hosts = new Set([...out.columns.map((x) => x.c.id), ...out.beams.map((x) => x.b.id)]);
  for (const o of S.holes) {
    if (o.host === 'wall' || !hosts.has(o.hostId)) continue;
    const p = holePos(S, o);
    out.holes.push({ o, u: uOf(f, clamp(((p.x - w.x1) * ux + (p.y - w.y1) * uy) / L, 0, 1)), z: o.z });
  }
  return out;
}
/** The Обшивки in front of this face, from the floor to the ceiling, and the Забранени зони on it (§8 т. 3). */
export interface FaceCavities { linings: (FaceBox & { l: Lining })[]; zones: (FaceBox & { z: WallForbiddenZone })[] }
export function faceCavities(S: Project, f: Frame): FaceCavities {
  const span = (t1: number, t2: number) => { const a = uOf(f, t1), b = uOf(f, t2); return { u0: Math.min(a, b), u1: Math.max(a, b) }; };
  return {
    linings: S.linings.filter((l) => l.wallId === f.wall.id && l.side === f.side).map((l) => ({ l, ...span(l.t1, l.t2), z0: 0, z1: f.H })),
    zones: S.zones.flatMap((z) => (z.on === 'wall' && z.wallId === f.wall.id && z.side === f.side ? [{ z, ...span(z.t1, z.t2), z0: z.z1, z1: Math.min(z.z2, f.H) }] : [])),
  };
}
/** Every Отвор on the face: through the wall, a Греда or a Колона of it. */
function allFaceHoles(S: Project, f: Frame): (UZ & { o: Hole })[] { return [...faceHoles(S, f), ...faceStructure(S, f).holes]; }
/** The plan point `ahead` m in front of the face at u: where a Колона or a Греда drawn on the Разгъвка stands. */
export function inFrontOfFace(f: Frame, u: number, ahead: number): { x: number; y: number } {
  const p = wallPt(f.wall, tOf(f, u)), L = f.L || 1, k = f.side * (f.wall.th / 2 + ahead);
  return { x: p.x - (f.wall.y2 - f.wall.y1) / L * k, y: p.y + (f.wall.x2 - f.wall.x1) / L * k };
}
/** The plan point of (u) on the face, just in front of it: in a Колона or a Греда that stands there. */
function facePlanPt(f: Frame, u: number): { x: number; y: number } {
  const p = wallPt(f.wall, tOf(f, u)), L = f.L || 1, k = f.side * (f.wall.th / 2 + 0.01);
  return { x: p.x - (f.wall.y2 - f.wall.y1) / L * k, y: p.y + (f.wall.x2 - f.wall.x1) / L * k };
}
const inBox = (b: FaceBox, u: number, z: number): boolean => u >= b.u0 && u <= b.u1 && z >= b.z0 && z <= b.z1;
/**
 * Where an Отвор clicked at (u, z) on the face goes (§8 т. 3): into the Колона or the Греда under
 * the pointer, else into the wall when it is стоманобетон; null otherwise. (x, y) is its plan point.
 */
export function holeOnFace(S: Project, f: Frame, u: number, z: number): { at: HoleAt; x: number; y: number; z: number } | null {
  const U = snapU(f, u), Z = snapHeight(z, f.H), fs = faceStructure(S, f);
  const c = fs.columns.find((x) => inBox(x, u, z)), b = c ? undefined : fs.beams.find((x) => inBox(x, u, z));
  const at: HoleAt | null = c ? { host: 'column', hostId: c.c.id } : b ? { host: 'beam', hostId: b.b.id } : f.wall.material === 'concrete' ? { host: 'wall', hostId: f.wall.id } : null;
  if (!at) return null;
  const p = at.host === 'wall' ? wallPt(f.wall, tOf(f, U)) : facePlanPt(f, U);
  return { at, x: p.x, y: p.y, z: at.host === 'beam' ? z : Z };
}

/**
 * What a click at (u, z) selects: an Отвор of the wall, else a device on the wall (either face), else a
 * Cable that runs on it. In „Конструкция“ the devices and the Cables are not selected (§8 т. 2).
 */
export function hitFace(S: Project, f: Frame, u: number, z: number, tol: number, mode: Mode = 'route'): Selection | null {
  return hitFaceAll(S, f, u, z, tol, mode)[0] ?? null;
}
/** What is on the other face is hidden (`hideBack`): there only the selected object is to be clicked, as only it is drawn. */
export interface HitOpts { hideBack?: boolean; sel?: Selection | null }
/**
 * Every object under (u, z), the one a click selects first: the Отвори, the devices and the Cables of
 * this face and then those of the other one, each nearest first, then the Колона and the Греда, the
 * Забранена зона and the Обшивка. What „Кое?“ offers (§16 т. 3).
 */
export function hitFaceAll(S: Project, f: Frame, u: number, z: number, tol: number, mode: Mode = 'route', o: HitOpts = {}): Selection[] {
  const out: Selection[] = [];
  const nearest = (kind: Selection['kind'], hits: Map<string, number>) => [...hits].sort((a, b) => a[1] - b[1]).forEach(([id]) => out.push({ kind, id }));
  const near = (hits: Map<string, number>, id: string, dist: number, max: number) => { if (dist <= max && dist < (hits.get(id) ?? Infinity)) hits.set(id, dist); };
  const holes = new Map<string, number>();
  for (const p of allFaceHoles(S, f)) near(holes, p.o.id, Math.hypot(p.u - u, p.z - z), Math.max(tol, p.o.dia / 2));
  nearest('hole', holes);
  if (selectableIn(mode, 'device')) for (const back of [false, true]) {
    const on = (part: { back: boolean }, kind: Selection['kind'], id: string) => part.back === back && (!back || !o.hideBack || (o.sel?.kind === kind && o.sel.id === id));
    const devices = new Map<string, number>();
    for (const d of faceDevices(S, f)) if (on(d, 'device', d.d.id)) near(devices, d.d.id, Math.hypot(d.u - u, d.z - z), tol);
    nearest('device', devices);
    const cables = new Map<string, number>();
    for (const c of S.cables) {
      if (out.some((x) => x.kind === 'cable' && x.id === c.id)) continue;
      const fc = faceCable(S, f, c.points);
      for (const line of [...fc.runs, ...fc.stubs]) if (on(line, 'cable', c.id)) for (let i = 1; i < line.pts.length; i++) { const a = line.pts[i - 1]!, b = line.pts[i]!; near(cables, c.id, distSeg(u, z, a.u, a.z, b.u, b.z), tol); }
      for (const m of fc.marks) if (on(m, 'cable', c.id)) near(cables, c.id, Math.hypot(m.u - u, m.z - z), tol);
    }
    nearest('cable', cables);
  }
  const fs = faceStructure(S, f);
  for (const c of fs.columns) if (inBox(c, u, z)) out.push({ kind: 'column', id: c.c.id });
  for (const b of fs.beams) if (inBox(b, u, z)) out.push({ kind: 'beam', id: b.b.id });
  // the Забранени зони on this face, then the Обшивки in front of it
  const fc = faceCavities(S, f);
  for (const x of fc.zones) if (inBox(x, u, z)) out.push({ kind: 'zone', id: x.z.id });
  for (const x of fc.linings) if (inBox(x, u, z)) out.push({ kind: 'lining', id: x.l.id });
  return out;
}
export type FaceDrag = { kind: 'device'; id: string } | { kind: 'cablePt'; id: string; idx: number } | { kind: 'hole'; id: string }
  /** an end of an Обшивка, an edge of a Забранена зона (§8 т. 4) */
  | { kind: 'liningEnd'; id: string; end: 1 | 2 } | { kind: 'zoneEdge'; id: string; edge: ZoneEdge };
/** Whether a drag changes the Конструкция, which moves only in „Конструкция“. */
export const isStructureDrag = (d: FaceDrag): boolean => d.kind === 'hole' || d.kind === 'liningEnd' || d.kind === 'zoneEdge';
/**
 * What a press at (u, z) drags: a point of the selected Cable on this face, or a device on it.
 * What is on the other face is not dragged from here: „Завърти“ shows it to edit.
 */
export function pickFaceDrag(S: Project, f: Frame, sel: Selection | null, u: number, z: number, tol: number): FaceDrag | null {
  const reach = tol;
  if (sel?.kind === 'lining') {
    const l = faceCavities(S, f).linings.find((x) => x.l.id === sel.id)?.l; if (!l) return null;
    const d1 = Math.abs(uOf(f, l.t1) - u), d2 = Math.abs(uOf(f, l.t2) - u);
    return Math.min(d1, d2) <= reach ? { kind: 'liningEnd', id: l.id, end: d1 <= d2 ? 1 : 2 } : null;
  }
  if (sel?.kind === 'zone') {
    const b = faceCavities(S, f).zones.find((x) => x.z.id === sel.id); if (!b) return null;
    const inU = u >= b.u0 - reach && u <= b.u1 + reach, inZ = z >= b.z0 - reach && z <= b.z1 + reach;
    const edges: [ZoneEdge, number][] = [];
    if (inZ) edges.push(['t1', Math.abs(uOf(f, b.z.t1) - u)], ['t2', Math.abs(uOf(f, b.z.t2) - u)]);
    if (inU) edges.push(['z1', Math.abs(b.z.z1 - z)], ['z2', Math.abs(b.z.z2 - z)]);
    const best = edges.filter(([, d]) => d <= reach).sort((p, q) => p[1] - q[1])[0];
    return best ? { kind: 'zoneEdge', id: b.z.id, edge: best[0] } : null;
  }
  if (sel?.kind === 'hole') {
    const p = allFaceHoles(S, f).find((x) => x.o.id === sel.id);
    return p && Math.hypot(p.u - u, p.z - z) <= Math.max(tol, p.o.dia / 2) ? { kind: 'hole', id: sel.id } : null;
  }
  if (sel?.kind === 'cable') {
    const c = S.cables.find((x) => x.id === sel.id);
    if (c) for (let i = 0; i < c.points.length; i++) {
      const p = c.points[i]!; const q = p.kind === 'wall' ? onFace(S, f, p) : null;
      if (q && !q.back && Math.hypot(q.u - u, q.z - z) <= tol) return { kind: 'cablePt', id: c.id, idx: i };
    }
  }
  const d = nearestDevice(S, f, u, z, tol, true);
  return d ? { kind: 'device', id: d.id } : null;
}
/**
 * Moves what is dragged to (u, z) on the face. It stays on its wall and on its face. A point of
 * a Cable snaps as a drawn one does (§9 т. 3), when `o` is given.
 */
export function dragOnFace(S: Project, f: Frame, d: FaceDrag, u: number, z: number, o?: SnapOpts): void {
  const snap = o?.snap !== false, along = () => tOf(f, snap ? snapU(f, u) : u), high = () => (snap ? snapHeight(z, f.H) : clamp(z, 0, f.H));
  if (d.kind === 'liningEnd') { const l = S.linings.find((x) => x.id === d.id); if (l) dragLiningEnd(S, l, d.end, along()); return; }
  if (d.kind === 'zoneEdge') {
    const zn = S.zones.find((x) => x.id === d.id); if (zn?.on !== 'wall') return;
    dragZoneEdge(S, zn, d.edge, d.edge === 't1' || d.edge === 't2' ? along() : high());
    return;
  }
  if (d.kind === 'hole') {
    const op = allFaceHoles(S, f).find((x) => x.o.id === d.id)?.o; if (!op) return;
    if (op.host === 'wall') { op.t = tOf(f, snapU(f, u)); op.z = snapHeight(z, f.H); return; }
    const p = facePlanPt(f, snapU(f, u)); moveHole(S, op, p.x, p.y, op.host === 'beam' ? z : snapHeight(z, f.H));
    return;
  }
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

/** How the other face shows through the wall: on paper it must still be read, on the screen it must not be taken for this one. */
const BACK_ON_PAPER = 0.4, BACK_ON_SCREEN = 0.25, BACK_DASH = '2 2';

export interface ElevScene {
  S: Project;
  wallId: string;
  side: Face;
  /** px per metre and the screen position of the face's top left corner (u = 0 at the ceiling) */
  view: PlanView;
  /** size of the drawing in px */
  W: number;
  H: number;
  colors: Ink;
  sel: Selection | null;
  draft: Draft | null;
  /** the pointer, snapped */
  snap: Snap | null;
  showGrid: boolean;
  showLabels: boolean;
  /** the last pointer was a finger, with no preview of a tap: the snap mark shows only while drafting */
  byFinger: boolean;
  /** colour of the Cable being drafted */
  draftColor: string;
  /** the draft is a way at an obstacle, pointed at on its card (§9 т. 4): drawn dashed */
  draftDashed?: boolean;
  /** the size of a handle as it is seen, px: by the last pointer (§16 т. 3); 8 unless said, 0 for none (a phone, §16 т. 9) */
  handle?: number;
  /** „Цвят на Кабелите“ is „по Верига“ (§6 т. 6); else each Cable is in its own colour */
  byCircuit?: boolean;
  /** the marks of the Проверки by object id (§10 т. 6) */
  marks?: Map<string, CheckMark>;
  /** the text in the badge of a mark by object id, instead of its sign: the number of the mark in the Пакет („Е1“, „Н1“, §13 т. 2) */
  markLabels?: Map<string, string>;
  /** the objects with a yellow dot: a Нерешена стойност (§11 т. 4) */
  dots?: Set<string>;
  /** the устройства and the Кабели on the other face: `faint` on the screen, or `hidden` but for the selected one; absent, as on paper */
  back?: 'faint' | 'hidden';
  /** the belts of the wall, by the Project's profile, and the verticals of its devices (§9 т. 3) */
  belts?: boolean;
  /** the length of the wall under it and the heights of the ceiling and floor beside it; on unless false */
  measures?: boolean;
  /** the drawing is only looked at, as a picture for Claude: the Кабели are named, clear of the rest (`tags.ts`) */
  tags?: boolean;
  /** what „Покажи“ leaves as it is (`focusIds`), null for all; absent, the lighting in „Осветление“ */
  focus?: Set<string> | null;
  /** „Скрий другите“: what is not in `focus` is not drawn, instead of faded */
  hideOthers?: boolean;
  /** in „Конструкция“ the Кабели and the устройства fade (§8 т. 2), in „Осветление“ what is not lighting (§7 т. 4) */
  mode?: Mode;
}

export function renderElevation(sc: ElevScene): string {
  const { S, view, colors: C, sel } = sc;
  const out: string[] = [el('rect', { width: sc.W, height: sc.H, fill: C.paper })];
  const f = frameOf(S, sc.wallId, sc.side); if (!f) return out.join('');
  const X = (u: number) => view.ox + u * view.s, Y = (z: number) => view.oy + (f.H - z) * view.s;
  const points = (pts: UZ[]) => pts.map((p) => num(X(p.u)) + ',' + num(Y(p.z))).join(' ');
  const tags = sc.tags ? new Tags() : null;
  const label = (x: number, y: number, str: string, t: TextStyle) => {
    tags?.taken.push(textBox(x, y, str, t));
    out.push(tags ? patched(x, y, str, t, C) : text(x, y, str, t));
  };
  const small = { fill: C.muted, size: 10, family: C.mono } as const;
  const backOpacity = sc.back ? BACK_ON_SCREEN : BACK_ON_PAPER;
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
  // the Колони and Греди that stand at this face (§8 т. 3)
  const fs = faceStructure(S, f);
  const box = (b: FaceBox, id: string, kind: 'beam' | 'column', name: string) => {
    const isSel = !!sel && sel.kind === kind && sel.id === id;
    out.push(el('rect', { x: X(b.u0), y: Y(b.z1), width: (b.u1 - b.u0) * view.s, height: (b.z1 - b.z0) * view.s, fill: C.wall, 'fill-opacity': kind === 'column' ? 0.45 : 0.2, stroke: isSel ? C.acc : C.fg, 'stroke-width': isSel ? 2.5 : 1.5, 'stroke-dasharray': kind === 'beam' ? '8 4' : undefined, 'data-k': id }));
    if (sc.showLabels) label(X((b.u0 + b.u1) / 2), Y(b.z1) + 4, name, { ...small, align: 'center', base: 'top' });
  };
  // the Обшивки in front of this face and its Забранени зони, with the handles of the selected one (§8 т. 4)
  const fcav = faceCavities(S, f);
  const edgeHandles = (b: FaceBox, ends: boolean) => {
    const hs = [[b.u0, (b.z0 + b.z1) / 2], [b.u1, (b.z0 + b.z1) / 2], ...(ends ? [] : [[(b.u0 + b.u1) / 2, b.z0], [(b.u0 + b.u1) / 2, b.z1]])] as [number, number][];
    const size = sc.handle ?? 8; if (size <= 0) return;
    for (const [hu, hz] of hs) out.push(el('rect', { x: X(hu) - size / 2, y: Y(hz) - size / 2, width: size, height: size, fill: C.dev, stroke: C.acc, 'stroke-width': 2, class: 'handle' }));
  };
  for (const b of fcav.linings) {
    const isSel = !!sel && sel.kind === 'lining' && sel.id === b.l.id;
    out.push(el('rect', { x: X(b.u0), y: Y(b.z1), width: (b.u1 - b.u0) * view.s, height: (b.z1 - b.z0) * view.s, fill: C.muted, 'fill-opacity': b.l.insulation ? 0.3 : 0.15, stroke: isSel ? C.acc : C.muted, 'stroke-width': isSel ? 2.5 : 1.5, 'stroke-dasharray': '10 3 2 3', 'data-k': b.l.id }));
    if (sc.showLabels) label(X(b.u0) + 4, Y(b.z0) - 4, b.l.name + (b.l.insulation ? ' · вата' : ''), { ...small, align: 'left', base: 'bottom' });
    if (isSel) edgeHandles(b, true);
  }
  for (const b of fcav.zones) {
    const isSel = !!sel && sel.kind === 'zone' && sel.id === b.z.id;
    out.push(el('rect', { x: X(b.u0), y: Y(b.z1), width: (b.u1 - b.u0) * view.s, height: (b.z1 - b.z0) * view.s, fill: C.bad, 'fill-opacity': 0.15, stroke: isSel ? C.acc : C.bad, 'stroke-width': isSel ? 2.5 : 1.5, 'data-k': b.z.id }));
    if (sc.showLabels) label(X((b.u0 + b.u1) / 2), Y((b.z0 + b.z1) / 2), b.z.name, { fill: C.bad, size: 10, family: C.mono, align: 'center', base: 'middle' });
    if (isSel) edgeHandles(b, false);
  }
  for (const c of fs.columns) box(c, c.c.id, 'column', c.c.name);
  for (const b of fs.beams) box(b, b.b.id, 'beam', b.b.name);
  for (const p of [...faceHoles(S, f), ...fs.holes]) {
    const isSel = !!sel && sel.kind === 'hole' && sel.id === p.o.id, r = Math.max(4, p.o.dia / 2 * view.s);
    tags?.taken.push(boxAt(X(p.u), Y(p.z), r + 2));
    if (isSel) out.push(el('circle', { cx: X(p.u), cy: Y(p.z), r: r + 5, fill: C.acc, 'fill-opacity': 0.3 }));
    out.push(el('circle', { cx: X(p.u), cy: Y(p.z), r, fill: C.paper, stroke: p.o.status === 'permitted' ? C.warn : C.fg, 'stroke-width': 2 }));
    if (sc.showLabels) label(X(p.u) + r + 3, Y(p.z), p.o.name, { ...small, align: 'left', base: 'middle' });
    const mark = sc.marks?.get(p.o.id);
    if (mark) badge(X(p.u) - r - 6, Y(p.z) - r - 6, mark, p.o.id);
  }
  const markOf = (id: string) => sc.marks?.get(id);
  const fade = sc.mode === 'construction';
  if (fade) out.push('<g opacity="0.3">');
  // in „Осветление“ what is not lighting fades (§7 т. 4), and what „Покажи“ is not on
  const focus = sc.focus !== undefined ? sc.focus : sc.mode === 'lighting' ? focusIds(S, 'lighting') : null;
  const faded = (id: string, draw: () => void) => { const on = !!focus && !focus.has(id); if (on && sc.hideOthers) return; if (on) out.push('<g opacity="0.3">'); draw(); if (on) out.push('</g>'); };
  // what is on the other face shows faintly, as seen through the wall, and under what is on this one
  const devices = faceDevices(S, f);
  for (const back of [true, false]) {
    for (const c of S.cables) faded(c.id, () => cable(c.id, sc.byCircuit ? cableCircuitColour(S, c, C.muted) : c.color, c.points, !!sel && sel.kind === 'cable' && sel.id === c.id, back, markOf(c.id)));
    for (const o of devices) if (o.back === back) faded(o.d.id, () => device(o.d, o, !!sel && sel.kind === 'device' && sel.id === o.d.id, markOf(o.d.id)));
  }
  if (fade) out.push('</g>');
  if (tags) out.push(tags.render(sc.W, sc.H, C));
  if (sc.draft?.type === 'beam' && sc.snap?.x != null) {
    // the Греда being drawn along the face, as deep as a new one hangs
    const along = (p: { x: number; y: number }) => uOf(f, clamp(((p.x - f.wall.x1) * (f.wall.x2 - f.wall.x1) + (p.y - f.wall.y1) * (f.wall.y2 - f.wall.y1)) / (f.L * f.L || 1), 0, 1));
    const a = along(sc.draft.pts[0]!), b = along({ x: sc.snap.x, y: sc.snap.y! });
    out.push(el('rect', { x: X(Math.min(a, b)), y: Y(f.H), width: Math.abs(b - a) * view.s, height: BEAM_DEPTH * view.s, fill: C.acc, 'fill-opacity': 0.3, stroke: C.acc, 'stroke-dasharray': '8 4' }));
  }
  // an Обшивка or a Забранена зона being drawn on this face, up to the pointer
  const dr = sc.draft, sn = sc.snap?.kind === 'wall' && sc.snap.wallId === f.wall.id ? { u: uOf(f, sc.snap.t!), z: sc.snap.z! } : null;
  if (dr?.type === 'lining' && dr.pts[0]!.wallId === f.wall.id && sn) {
    const a = uOf(f, dr.pts[0]!.t);
    out.push(el('rect', { x: X(Math.min(a, sn.u)), y: Y(f.H), width: Math.abs(sn.u - a) * view.s, height: f.H * view.s, fill: C.acc, 'fill-opacity': 0.15, stroke: C.acc, 'stroke-dasharray': '10 3 2 3' }));
  }
  if (dr?.type === 'zone' && sn) {
    const a = dr.pts[0]!;
    if (a.on === 'wall' && a.wallId === f.wall.id) { const au = uOf(f, a.t); out.push(el('rect', { x: X(Math.min(au, sn.u)), y: Y(Math.max(a.z, sn.z)), width: Math.abs(sn.u - au) * view.s, height: Math.abs(sn.z - a.z) * view.s, fill: C.bad, 'fill-opacity': 0.15, stroke: C.bad, 'stroke-dasharray': '6 4' })); }
  }
  if (sc.draft?.type === 'cable') for (const back of [true, false]) cable('', sc.draftColor, sc.snap?.kind ? [...sc.draft.pts, cleanPt(sc.snap)] : sc.draft.pts, true, back, undefined, sc.draftDashed);
  if (sc.snap?.kind && (!sc.byFinger || sc.draft)) snapMark(sc.snap);
  return `<g stroke-linecap="round" stroke-linejoin="round">${out.join('')}</g>`;

  /** The badge of a Проверка in the colour of its mark. */
  function badge(x: number, y: number, m: CheckMark, id: string): void { tags?.taken.push(boxAt(x, y, 8)); out.push(badgeSvg(x, y, id, markColour(m, C), sc.markLabels?.get(id) ?? MARK_SIGN[m], C)); }
  /** What of a Cable is on the other face (`back`), or on this one with its badge and its name, which are over both. */
  function cable(id: string, color: string, pts: CablePoint[], isSel: boolean, back: boolean, mark?: CheckMark, dashed = false): void {
    const all = faceCable(S, f!, pts), shown = (p: { back: boolean }) => !p.back || isSel || sc.back !== 'hidden', now = (p: { back: boolean }) => p.back === back && shown(p);
    const fc: FaceCable = { runs: all.runs.filter(shown), stubs: all.stubs.filter(shown), marks: all.marks.filter(shown) };
    if (tags && id && !back) {
      const lines = [...fc.runs, ...fc.stubs];
      tags.lines.push({ name: S.cables.find((c) => c.id === id)?.name || id, colour: color, faint: lines.every((r) => r.back), lines: lines.map((r) => r.pts.map((p) => ({ x: X(p.u), y: Y(p.z) }))) });
    }
    for (const r of fc.runs.filter(now)) {
      const faint = r.back ? backOpacity : undefined;
      if (mark) out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: markColour(mark, C), 'stroke-width': 10, 'stroke-opacity': r.back && sc.back ? 0.15 : 0.4 }));
      if (isSel) out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: C.acc, 'stroke-width': 7, 'stroke-opacity': 0.35 }));
      out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: color, 'stroke-width': isSel ? 3 : 2, 'stroke-opacity': faint, 'stroke-dasharray': dashed ? '5 4' : r.back ? BACK_DASH : undefined }));
    }
    for (const r of fc.stubs.filter(now)) out.push(el('polyline', { points: points(r.pts), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-dasharray': '4 3', 'stroke-opacity': r.back ? backOpacity : undefined }));
    for (const m of fc.marks.filter(now)) out.push(el('circle', { cx: X(m.u), cy: Y(m.z), r: isSel && !m.back ? Math.max(3, (sc.handle ?? 8) / 2) : 3, fill: C.dev, stroke: color, 'stroke-width': 2, opacity: m.back ? backOpacity : undefined }));
    if (back) return;
    // the badge on the middle of the first stretch of its first run on the face, or on its point here when it only touches it
    const run = fc.runs[0]?.pts, at = run ? { u: (run[0]!.u + run[1]!.u) / 2, z: (run[0]!.z + run[1]!.z) / 2 } : fc.marks[0];
    if (mark && at) badge(X(at.u), Y(at.z), mark, id);
    if (sc.dots?.has(id) && at) out.push(unresolvedDot(X(at.u) - 10, Y(at.z) - 8, C.fg));
  }
  function device(d: Device, at: FacePt, isSel: boolean, mark?: CheckMark): void {
    if (at.back && !isSel && sc.back === 'hidden') return;
    const x = X(at.u), y = Y(at.z), z = at.z;
    tags?.taken.push(boxAt(x, y, 13));
    if (at.back) out.push(`<g opacity="${backOpacity}" stroke-dasharray="${BACK_DASH}">`);
    const sym = { fill: C.dev, stroke: C.fg, 'stroke-width': 1.5 };
    if (isSel) out.push(el('circle', { cx: x, cy: y, r: 13, fill: C.acc, 'fill-opacity': 0.3 }));
    if (d.type === 'panel') out.push(el('rect', { x: x - 9, y: y - 12, width: 18, height: 24, fill: C.fg }));
    else if (d.type === 'box') out.push(el('rect', { x: x - 5, y: y - 5, width: 10, height: 10, transform: `rotate(45 ${num(x)} ${num(y)})`, ...sym }));
    else if (d.type === 'outlet') { out.push(el('rect', { x: x - 6, y: y - 6, width: 12, height: 12, ...sym })); out.push(el('path', { d: `M${num(x)} ${num(y - 3)}V${num(y + 3)}M${num(x - 3)} ${num(y)}H${num(x + 3)}`, fill: 'none', stroke: C.fg, 'stroke-width': 1.5 })); }
    else out.push(el('circle', { cx: x, cy: y, r: 6, ...sym }));
    // the triangle of a LAN розетка in the Plan, inside the circle of its Рамка
    if (d.type === 'frame' && hasLan(d)) out.push(el('path', { d: lanMark(x, y, 4), fill: C.fg, 'data-module': 'lan' }));
    const ring = d.type === 'panel' ? 16 : 10;
    if (mark) { out.push(el('circle', { cx: x, cy: y, r: ring, fill: 'none', stroke: markColour(mark, C), 'stroke-width': 2.5 })); badge(x + ring * 0.75, y - ring * 0.75, mark, d.id); }
    if (sc.dots?.has(d.id)) out.push(unresolvedDot(x - ring * 0.75, y - ring * 0.75, C.fg));
    if (sc.showLabels) {
      const below = mark ? ring + 3 : d.type === 'panel' ? 14 : 8;
      label(x, y + below, d.name, { fill: C.fg, size: 10, family: C.mono, align: 'center', base: 'top' });
      label(x, y + below + 12, cm(z) + ' см', { ...small, align: 'center', base: 'top' });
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
