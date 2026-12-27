// Конструкция (spec #27, §8): Греди, Колони, Отвори и Материал на стена. Where they go when drawn,
// how they are picked and dragged, the Отвори they carry, which of the modes edits them, and the
// detour of a ceiling Трасе under a Греда. Pure functions of the Project; it does not import
// geometry.ts, which takes the detours from here.
import type { Beam, Column, Hole, HoleHost, Project, Wall, WallMaterial } from '@electro/shared';
import { GRID, WALL_T } from './constants.ts';
import { clamp, inPoly as inPolygon } from './util.ts';
import type { SelKind, Selection } from './validate.ts';

interface XY { x: number; y: number }

/** „Конструкция | Трасе | Осветление“ (§8 т. 2). The mode changes only when the user changes it. */
export const MODES = ['construction', 'route', 'lighting'] as const;
export type Mode = typeof MODES[number];
/** The kinds of object that belong to the Конструкция. */
export type StructureKind = 'beam' | 'column' | 'hole' | 'ceiling' | 'lining' | 'zone';
export const STRUCTURE_KINDS: readonly SelKind[] = ['beam', 'column', 'hole', 'ceiling', 'lining', 'zone'];
export const isStructureKind = (k: SelKind): k is StructureKind => STRUCTURE_KINDS.includes(k);
/**
 * What a click selects in a mode: in „Конструкция“ the Кабели and the устройства fade and are
 * not selected; elsewhere everything is, the Конструкция only to be read.
 */
export function selectableIn(mode: Mode, kind: SelKind): boolean {
  return mode !== 'construction' || (kind !== 'cable' && kind !== 'device' && kind !== 'group');
}
/** The Конструкция (and the Материал of a wall) is changed only in „Конструкция“. */
export const structureEditableIn = (mode: Mode): boolean => mode === 'construction';

/** The default size of a new Колона, m. */
export const COLUMN_SIZE = 0.3;
/** Beam defaults as the schema has them (§5): 250 mm wide, 350 mm under the ceiling. */
export const BEAM_W = 0.25, BEAM_DEPTH = 0.35;
/** The diameter of a new Отвор, m. */
export const HOLE_DIA = 0.05;

const roundCm = (v: number): number => Math.round(v * 100) / 100;
const snapGrid = (v: number): number => Math.round(v / GRID) * GRID;
const len = (w: { x1: number; y1: number; x2: number; y2: number }): number => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
/** The unit normal of a line, to its left as seen from (x1, y1): the same as `wallN`. */
function normal(w: { x1: number; y1: number; x2: number; y2: number }): XY { const L = len(w) || 1; return { x: -(w.y2 - w.y1) / L, y: (w.x2 - w.x1) / L }; }
/** (x, y) on the line through w: `t` along it (0..1, clamped), `s` the signed distance to the side of its normal. */
function onLine(w: { x1: number; y1: number; x2: number; y2: number }, x: number, y: number): { t: number; s: number; d: number } {
  const L2 = (w.x2 - w.x1) ** 2 + (w.y2 - w.y1) ** 2;
  const t = L2 ? clamp(((x - w.x1) * (w.x2 - w.x1) + (y - w.y1) * (w.y2 - w.y1)) / L2, 0, 1) : 0;
  const px = w.x1 + (w.x2 - w.x1) * t, py = w.y1 + (w.y2 - w.y1) * t, n = normal(w);
  return { t, s: (x - px) * n.x + (y - py) * n.y, d: Math.hypot(x - px, y - py) };
}
function nearestWall(S: Project, x: number, y: number): { wall: Wall; t: number; s: number; d: number } | null {
  let best: { wall: Wall; t: number; s: number; d: number } | null = null;
  for (const wall of S.layout.walls) { const o = onLine(wall, x, y); if (!best || o.d < best.d) best = { wall, ...o }; }
  return best;
}

// Греда

/** The axis of a Греда as it hangs: moved by `off` to the side of its normal. */
export function beamAxis(b: Beam): { x1: number; y1: number; x2: number; y2: number } {
  const n = normal(b);
  return { x1: b.x1 + n.x * b.off, y1: b.y1 + n.y * b.off, x2: b.x2 + n.x * b.off, y2: b.y2 + n.y * b.off };
}
/** The four corners of a Греда in the plan. */
export function beamCorners(b: Beam): XY[] {
  const a = beamAxis(b), n = normal(b), h = b.w / 2;
  return [{ x: a.x1 + n.x * h, y: a.y1 + n.y * h }, { x: a.x2 + n.x * h, y: a.y2 + n.y * h }, { x: a.x2 - n.x * h, y: a.y2 - n.y * h }, { x: a.x1 - n.x * h, y: a.y1 - n.y * h }];
}
/**
 * The second point of a Греда from `from` (§8 т. 3): at 0 or 90° to the nearest wall, as far as the
 * pointer goes along that direction on the 10 cm grid; to the centimetre where the pointer is without snapping.
 */
export function beamEnd(S: Project, from: XY, x: number, y: number, snap: boolean): XY {
  if (!snap) return { x: roundCm(x), y: roundCm(y) };
  const w = nearestWall(S, from.x, from.y)?.wall, a = w ? Math.atan2(w.y2 - w.y1, w.x2 - w.x1) : 0;
  const th = a + Math.round((Math.atan2(y - from.y, x - from.x) - a) / (Math.PI / 2)) * (Math.PI / 2);
  const ux = Math.cos(th), uy = Math.sin(th), along = snapGrid((x - from.x) * ux + (y - from.y) * uy);
  return { x: from.x + ux * along, y: from.y + uy * along };
}
/** „Отбележи греда“ on a wall: a Греда along its axis, as long and as wide as it is. */
export function markBeam(w: Wall): Omit<Beam, 'id' | 'name'> {
  return { x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, w: w.th, off: 0, depth: BEAM_DEPTH };
}
/** Moves end `end` of a Греда to (x, y), at 0 or 90° to its other end as when drawn. */
export function dragBeamEnd(S: Project, b: Beam, end: 1 | 2, x: number, y: number, snap: boolean): void {
  const from = end === 1 ? { x: b.x2, y: b.y2 } : { x: b.x1, y: b.y1 }, p = beamEnd(S, from, x, y, snap);
  if (end === 1) { b.x1 = p.x; b.y1 = p.y; } else { b.x2 = p.x; b.y2 = p.y; }
}

// Колона

/**
 * Where a new Колона stands (§8 т. 3): close up to a wall when clicked within `tol` of where it would
 * touch it, on the side of the click and turned with the wall; else on the grid, square to the plan.
 */
export function columnPlace(S: Project, x: number, y: number, tol: number, d = COLUMN_SIZE): { x: number; y: number; a: number } {
  const nw = nearestWall(S, x, y);
  if (nw && nw.d <= nw.wall.th / 2 + d + tol) {
    const w = nw.wall, L = len(w), n = normal(w), side = nw.s < 0 ? -1 : 1, k = side * (w.th / 2 + d / 2);
    const t = L ? clamp(snapGrid(nw.t * L), 0, L) / L : 0;
    const roundMm = (v: number) => Math.round(v * 1000) / 1000;
    return { x: roundMm(w.x1 + (w.x2 - w.x1) * t + n.x * k), y: roundMm(w.y1 + (w.y2 - w.y1) * t + n.y * k), a: Math.atan2(w.y2 - w.y1, w.x2 - w.x1) };
  }
  return { x: snapGrid(x), y: snapGrid(y), a: 0 };
}
/** „Отбележи колона“ on a wall: a Колона over its whole footprint. */
export function markColumn(w: Wall): Omit<Column, 'id' | 'name'> {
  return { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2, w: len(w), d: w.th, a: Math.atan2(w.y2 - w.y1, w.x2 - w.x1) };
}
/** A point of the Колона's own frame (u along `w`, v across) in the plan. */
function columnPt(c: Column, u: number, v: number): XY {
  const ca = Math.cos(c.a), sa = Math.sin(c.a);
  return { x: c.x + u * ca - v * sa, y: c.y + u * sa + v * ca };
}
/** (x, y) in the Колона's own frame. */
function columnLocal(c: Column, x: number, y: number): { u: number; v: number } {
  const ca = Math.cos(c.a), sa = Math.sin(c.a), dx = x - c.x, dy = y - c.y;
  return { u: dx * ca + dy * sa, v: -dx * sa + dy * ca };
}
/** The four corners of a Колона, clockwise on the screen from the one at (−w/2, −d/2). */
export function columnCorners(c: Column): XY[] {
  const u = c.w / 2, v = c.d / 2;
  return [columnPt(c, -u, -v), columnPt(c, u, -v), columnPt(c, u, v), columnPt(c, -u, v)];
}
/** Drags corner `i` of a Колона to (x, y): the opposite corner stays, the Колона keeps its turn. */
export function dragColumnCorner(c: Column, i: number, x: number, y: number): void {
  const fixed = columnCorners(c)[(i + 2) % 4]!, f = columnLocal(c, fixed.x, fixed.y), p = columnLocal(c, x, y);
  const MIN = 0.05, du = p.u - f.u, dv = p.v - f.v;
  const u1 = f.u + Math.sign(du || 1) * Math.max(MIN, roundCm(Math.abs(du))), v1 = f.v + Math.sign(dv || 1) * Math.max(MIN, roundCm(Math.abs(dv)));
  const mid = columnPt(c, (f.u + u1) / 2, (f.v + v1) / 2);
  c.w = Math.abs(u1 - f.u); c.d = Math.abs(v1 - f.v); c.x = mid.x; c.y = mid.y;
}

// контури в 3D

interface XYZ extends XY { z: number }
/** A Греда or a Колона as a box in space: `w` along its turn `a`, `d` across, from z0 to z1. */
export interface Solid { x: number; y: number; a: number; w: number; d: number; z0: number; z1: number }
export function beamSolid(b: Beam, H: number): Solid {
  const ax = beamAxis(b);
  return { x: (ax.x1 + ax.x2) / 2, y: (ax.y1 + ax.y2) / 2, a: Math.atan2(ax.y2 - ax.y1, ax.x2 - ax.x1), w: len(ax), d: b.w, z0: H - b.depth, z1: H };
}
export const columnSolid = (c: Column, H: number): Solid => ({ x: c.x, y: c.y, a: c.a, w: c.w, d: c.d, z0: 0, z1: H });

/**
 * What of the line from p to q is left outside the solids: the edge of a wall does not show through a
 * Греда or a Колона standing in it. What runs on the surface of a solid is taken away too.
 */
export function outsideSolids(p: XYZ, q: XYZ, solids: readonly Solid[]): [XYZ, XYZ][] {
  const EPS = 0.001;
  let left: [number, number][] = [[0, 1]];
  for (const o of solids) {
    const ca = Math.cos(o.a), sa = Math.sin(o.a);
    const local = (v: XYZ) => [(v.x - o.x) * ca + (v.y - o.y) * sa, -(v.x - o.x) * sa + (v.y - o.y) * ca, v.z - (o.z0 + o.z1) / 2] as const;
    const from = local(p), to = local(q), half = [o.w / 2 + EPS, o.d / 2 + EPS, (o.z1 - o.z0) / 2 + EPS];
    let t0 = 0, t1 = 1;
    for (let i = 0; i < 3; i++) {
      const f = from[i]!, d = to[i]! - f, h = half[i]!;
      if (Math.abs(d) < 1e-9) { if (Math.abs(f) > h) t1 = -1; continue; }
      const u = (-h - f) / d, v = (h - f) / d;
      t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 <= t0) continue;
    left = left.flatMap(([a, b]) => (t1 <= a || t0 >= b ? [[a, b]] : [[a, t0], [t1, b]]) as [number, number][]).filter(([a, b]) => b - a > 1e-6);
  }
  const at = (t: number): XYZ => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t });
  return left.map(([a, b]) => [at(a), at(b)]);
}

// Отвор

/** What an Отвор is put into. */
export interface HoleAt { host: HoleHost; hostId: string }
/**
 * A new Отвор in `at`, clicked at (x, y) in the plan and at height `z` (null in the plan): through a
 * Греда at `z` within its height (in the middle of it from the plan), through a Колона or into a wall at `z`. Null when the wall is
 * not стоманобетон, or the host is gone (§8 т. 3).
 */
export function newHole(S: Project, at: HoleAt, x: number, y: number, z: number | null): Omit<Hole, 'id' | 'name'> | null {
  const H = S.layout.H, base = { ...at, status: 'existing' as const, dia: HOLE_DIA, reason: '' };
  if (at.host === 'beam') {
    const b = S.beams.find((o) => o.id === at.hostId); if (!b) return null;
    // through the web of the Греда: at `z` within its height, else in the middle of it
    return { ...base, t: onLine(beamAxis(b), x, y).t, z: z == null ? H - b.depth / 2 : clamp(z, H - b.depth, H) };
  }
  if (at.host === 'column') {
    const c = S.columns.find((o) => o.id === at.hostId); if (!c) return null;
    return { ...base, t: clamp((columnLocal(c, x, y).u + c.w / 2) / c.w, 0, 1), z: clamp(z ?? H / 2, 0, H) };
  }
  const w = S.layout.walls.find((o) => o.id === at.hostId);
  if (!w || w.material !== 'concrete') return null;
  return { ...base, t: onLine(w, x, y).t, z: clamp(z ?? H / 2, 0, H) };
}
/** Where an Отвор is in the plan, at its height. */
export function holePos(S: Project, o: Hole): XY & { z: number } {
  if (o.host === 'beam') {
    const b = S.beams.find((x) => x.id === o.hostId);
    if (b) { const a = beamAxis(b); return { x: a.x1 + (a.x2 - a.x1) * o.t, y: a.y1 + (a.y2 - a.y1) * o.t, z: o.z }; }
  } else if (o.host === 'column') {
    const c = S.columns.find((x) => x.id === o.hostId);
    if (c) return { ...columnPt(c, (o.t - 0.5) * c.w, 0), z: o.z };
  } else {
    // also on a wall a Повторен внос took away: the Отвор is Откачен there (§14 т. 14)
    const w = S.layout.walls.find((x) => x.id === o.hostId) ?? S.goneWalls.find((x) => x.id === o.hostId);
    if (w) return { x: w.x1 + (w.x2 - w.x1) * o.t, y: w.y1 + (w.y2 - w.y1) * o.t, z: o.z };
  }
  return { x: 0, y: 0, z: o.z };
}
/** The direction an Отвор goes through its host in the plan: across a Греда or a wall, along the depth of a Колона. */
export function holeDir(S: Project, o: Hole): XY {
  if (o.host === 'column') { const c = S.columns.find((x) => x.id === o.hostId); return c ? { x: -Math.sin(c.a), y: Math.cos(c.a) } : { x: 0, y: 1 }; }
  const line = o.host === 'beam' ? S.beams.find((x) => x.id === o.hostId) : S.layout.walls.find((x) => x.id === o.hostId) ?? S.goneWalls.find((x) => x.id === o.hostId);
  return line ? normal(line) : { x: 0, y: 1 };
}
/** How long an Отвор is through its host, m: the width of the Греда, the depth of the Колона, the thickness of the wall. */
export function holeThrough(S: Project, o: Hole): number {
  if (o.host === 'beam') return S.beams.find((x) => x.id === o.hostId)?.w ?? BEAM_W;
  if (o.host === 'column') return S.columns.find((x) => x.id === o.hostId)?.d ?? COLUMN_SIZE;
  return (S.layout.walls.find((x) => x.id === o.hostId) ?? S.goneWalls.find((x) => x.id === o.hostId))?.th ?? WALL_T;
}
/** Moves an Отвор to (x, y) in the plan and height z, on its own host, as a new one there would go. */
export function moveHole(S: Project, o: Hole, x: number, y: number, z: number): void {
  const n = newHole(S, { host: o.host, hostId: o.hostId }, x, y, z);
  if (n) { o.t = n.t; o.z = n.z; }
}
/** Takes away the Отвори of a host that is gone. */
export function dropHoles(S: Project, hostId: string): void { S.holes = S.holes.filter((o) => o.hostId !== hostId); }

/** Changes the Материал of a wall; a стоманобетонна стена with Отвори stays one, and the reason is returned. */
export function setWallMaterial(S: Project, w: Wall, m: WallMaterial): string | null {
  if (w.material === 'concrete' && m !== 'concrete' && S.holes.some((o) => o.host === 'wall' && o.hostId === w.id)) {
    return 'Стената има Отвори, а Отвор има само в стоманобетонна стена. Първо изтрийте Отворите ѝ.';
  }
  w.material = m; return null;
}

// избор

const inPoly = (pts: XY[], x: number, y: number): boolean => inPolygon(pts.map((p) => [p.x, p.y] as const), x, y);
/**
 * What of the Греди, Колони and Отвори a click at (x, y) in the plan selects: an Отвор within `tol`, else
 * a Колона or a Греда under it. `holes` false looks only for what an Отвор can go into. The Конструкция
 * with a cavity is picked by `hitCavity` (cavity.ts).
 */
export function hitStructure(S: Project, x: number, y: number, tol: number, holes = true): Selection | null {
  return hitStructureAll(S, x, y, tol, holes)[0] ?? null;
}
/** Every Отвор (nearest first), Колона and Греда (the last drawn first) at (x, y): what „Кое?“ offers (§16 т. 3). */
export function hitStructureAll(S: Project, x: number, y: number, tol: number, holes = true): Selection[] {
  const out: Selection[] = [];
  if (holes) {
    S.holes.map((o) => { const p = holePos(S, o); return { id: o.id, d: Math.hypot(p.x - x, p.y - y), r: Math.max(tol, o.dia / 2) }; })
      .filter((h) => h.d <= h.r).sort((a, b) => a.d - b.d).forEach((h) => out.push({ kind: 'hole', id: h.id }));
  }
  for (let i = S.columns.length - 1; i >= 0; i--) { const c = S.columns[i]!; if (inPoly(columnCorners(c), x, y)) out.push({ kind: 'column', id: c.id }); }
  for (let i = S.beams.length - 1; i >= 0; i--) { const b = S.beams[i]!; if (inPoly(beamCorners(b), x, y)) out.push({ kind: 'beam', id: b.id }); }
  return out;
}
/** Deletes an object of the Конструкция; a Греда or a Колона takes its Отвори with it. */
export function removeStructure(S: Project, sel: Selection): void {
  if (sel.kind === 'beam') { S.beams = S.beams.filter((b) => b.id !== sel.id); dropHoles(S, sel.id); }
  else if (sel.kind === 'column') { S.columns = S.columns.filter((c) => c.id !== sel.id); dropHoles(S, sel.id); }
  else if (sel.kind === 'hole') S.holes = S.holes.filter((o) => o.id !== sel.id);
  else if (sel.kind === 'ceiling') S.ceilings = S.ceilings.filter((o) => o.id !== sel.id);
  else if (sel.kind === 'lining') S.linings = S.linings.filter((o) => o.id !== sel.id);
  else if (sel.kind === 'zone') S.zones = S.zones.filter((o) => o.id !== sel.id);
}
/** Takes away what of the Конструкция stands on a wall that is gone: its Отвори, Обшивки and Забранени зони. */
export function dropOnWall(S: Project, wallId: string): void {
  dropHoles(S, wallId);
  S.linings = S.linings.filter((l) => l.wallId !== wallId);
  S.zones = S.zones.filter((z) => z.on !== 'wall' || z.wallId !== wallId);
}

// трасе

/** A Греда a ceiling run crosses: at `s` along it (0..1), adding its two sides (`extra`, m). */
export interface BeamDetour { beam: Beam; s: number; extra: number }
/**
 * The Греди a run on the ceiling from a to b crosses, in order (§8 т. 6): the Кабел follows the
 * surface of each (side, bottom, side) and is plastered over, so each adds twice its height.
 */
export function beamDetours(S: Project, a: XY, b: XY): BeamDetour[] {
  const out: BeamDetour[] = [];
  const rx = b.x - a.x, ry = b.y - a.y;
  for (const beam of S.beams) {
    const ax = beamAxis(beam), qx = ax.x2 - ax.x1, qy = ax.y2 - ax.y1, den = rx * qy - ry * qx;
    if (Math.abs(den) < 1e-12) continue; // along the Греда, not across it
    const s = ((ax.x1 - a.x) * qy - (ax.y1 - a.y) * qx) / den, u = ((ax.x1 - a.x) * ry - (ax.y1 - a.y) * rx) / den;
    if (s > 1e-9 && s < 1 - 1e-9 && u >= 0 && u <= 1) out.push({ beam, s, extra: Math.round(2 * beam.depth * 1e6) / 1e6 });
  }
  return out.sort((p, q) => p.s - q.s);
}
