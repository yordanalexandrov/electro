// Конструкция (spec #27, §8) with a cavity: Окачени тавани and Предстенни обшивки, and the
// Забранени зони. Where they go when drawn, how they are dragged and picked, where they are in the
// plan, and which Обшивка is in front of a place. Pure functions of the Project, apart from the
// drag functions, which change the object they are given. The ceiling over a place is in geometry.ts.
import type { Ceiling, ForbiddenZone, Lining, Project, WallForbiddenZone, WallSide } from '@electro/shared';
import { snapGrid, wallById, wallLen, wallOff, type XY } from './geometry.ts';
import { clamp, inPoly } from './util.ts';
import type { Selection } from './validate.ts';

type Pt = [number, number];

/** A new Окачен таван is this far under the slab, m. The spec gives no default. */
export const CEILING_DROP = 0.2;
/** The depth of the cavity of a new Обшивка, m: a CW 50 profile, the schema's default. */
export const LINING_DEPTH = 0.05;
/** The gypsum board in front of the cavity of an Обшивка, m: one 12.5 mm board. */
export const BOARD = 0.0125;
/** The smallest Обшивка or Забранена зона, m. */
export const MIN = 0.05;

/** On the 10 cm grid, to the millimetre, so that 30 steps are 3 m and not 3.0000000000000004. */
const grid = (v: number): number => Math.round(snapGrid(v) * 1000) / 1000;

// Окачен таван

/** A new Окачен таван over `pts`, `CEILING_DROP` under the slab and without insulation; null with fewer than 3 corners. */
export function newCeiling(S: Project, pts: Pt[]): Omit<Ceiling, 'id' | 'name'> | null {
  if (pts.length < 3) return null;
  return { pts: pts.map(([x, y]) => [x, y]), h: Math.round((S.layout.H - CEILING_DROP) * 1000) / 1000, insulation: false };
}
/** The area of an Окачен таван in the plan, m². */
export function ceilingArea(c: Ceiling): number {
  let A = 0;
  for (let i = 0; i < c.pts.length; i++) { const [x1, y1] = c.pts[i]!, [x2, y2] = c.pts[(i + 1) % c.pts.length]!; A += x1 * y2 - x2 * y1; }
  return Math.abs(A) / 2;
}
/** Moves corner `i` of an Окачен таван to (x, y), on the grid with `snap`. */
export function dragCeilingCorner(c: Ceiling, i: number, x: number, y: number, snap: boolean): void {
  if (i < 0 || i >= c.pts.length) return;
  c.pts[i] = snap ? [grid(x), grid(y)] : [Math.round(x * 100) / 100, Math.round(y * 100) / 100];
}

const EPS = 1e-9;
const cross = (o: Pt, a: Pt, b: Pt): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
/** The two segments cross at a point inside both: touching or running along each other is not crossing. */
function properCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}
/** Points just inside the polygon: by the middle of each edge, 1 mm in. */
function innerSamples(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!, L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < EPS) continue;
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n: Pt = [-(b[1] - a[1]) / L * 1e-3, (b[0] - a[0]) / L * 1e-3];
    for (const s of [1, -1]) { const p: Pt = [m[0] + n[0] * s, m[1] + n[1] * s]; if (inPoly(pts, p[0], p[1])) out.push(p); }
  }
  return out;
}
/**
 * Two Окачени тавани overlap (К4): their insides share a place. Edges that cross do it, and so
 * does one inside the other; two that only touch along an edge or at a corner do not.
 */
export function ceilingsOverlap(a: Ceiling, b: Ceiling): boolean {
  const A = a.pts, B = b.pts;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
    if (properCross(A[i]!, A[(i + 1) % A.length]!, B[j]!, B[(j + 1) % B.length]!)) return true;
  }
  return innerSamples(A).some(([x, y]) => inPoly(B, x, y)) || innerSamples(B).some(([x, y]) => inPoly(A, x, y));
}
/** The ids of the Окачени тавани that overlap another one. */
export function overlappingCeilings(S: Project): Set<string> {
  const out = new Set<string>(), cs = S.ceilings;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    if (ceilingsOverlap(cs[i]!, cs[j]!)) { out.add(cs[i]!.id); out.add(cs[j]!.id); }
  }
  return out;
}

// Предстенна обшивка

/** A place on a wall a click of the tool „Обшивка“ gives: `t` along it, on face `side`. */
export interface LiningAt { wallId: string; t: number; side: WallSide }
/**
 * A new Обшивка between two clicks on one wall (§8 т. 3), on the face of the first, with its ends
 * on the 10 cm grid along the wall with `snap`. Null across two walls or with no length.
 */
export function newLining(S: Project, a: LiningAt, b: Pick<LiningAt, 'wallId' | 't'>, snap = true): Omit<Lining, 'id' | 'name'> | null {
  const w = wallById(S, a.wallId); if (!w || a.wallId !== b.wallId) return null;
  const L = wallLen(w) || 1, at = (t: number) => clamp(snap ? grid(t * L) / L : t, 0, 1);
  const t1 = Math.min(at(a.t), at(b.t)), t2 = Math.max(at(a.t), at(b.t));
  if ((t2 - t1) * L < MIN) return null;
  return { wallId: w.id, side: a.side, t1, t2, depth: LINING_DEPTH, insulation: false };
}
/** The Обшивка in front of face `side` of a wall at `t`. */
export function liningAt(S: Project, wallId: string, side: number, t: number): Lining | undefined {
  return S.linings.find((l) => l.wallId === wallId && l.side === (side < 0 ? -1 : 1) && t >= l.t1 - EPS && t <= l.t2 + EPS);
}
/** A place on the face of a wall: a point of a Трасе or a device on it. */
export interface OnFace { wallId: string; t: number; side: number }
/** The Обшивка both places are behind, when they are behind the same one: a run between them is in its cavity. */
export function sameLining(S: Project, a: OnFace, b: OnFace): Lining | undefined {
  if (a.wallId !== b.wallId || Math.sign(a.side) !== Math.sign(b.side)) return undefined;
  const l = liningAt(S, a.wallId, a.side, a.t);
  return l && l === liningAt(S, b.wallId, b.side, b.t) ? l : undefined;
}
/** An Обшивка in the plan: the strip in front of the face, as deep as the cavity and the board. */
export function liningCorners(S: Project, l: Lining): XY[] {
  const w = wallById(S, l.wallId); if (!w) return [];
  const d = l.depth + BOARD;
  return [wallOff(w, l.t1, l.side, 0), wallOff(w, l.t2, l.side, 0), wallOff(w, l.t2, l.side, d), wallOff(w, l.t1, l.side, d)];
}
/** Moves end `end` of an Обшивка to `t` along its wall, at least 5 cm from the other end. */
export function dragLiningEnd(S: Project, l: Lining, end: 1 | 2, t: number): void {
  const w = wallById(S, l.wallId), k = MIN / ((w && wallLen(w)) || 1);
  if (end === 1) l.t1 = clamp(t, 0, l.t2 - k); else l.t2 = clamp(t, l.t1 + k, 1);
}

// Забранена зона

/** A click of the tool „Забранена зона“: on face `side` of a wall at (t, z), or on the ceiling or the floor at (x, y). */
export type ZoneAt = { on: 'wall'; wallId: string; side: WallSide; t: number; z: number } | { on: 'ceiling' | 'floor'; x: number; y: number };
/** A Забранена зона without its id, name and reason. */
export type NewZone = ForbiddenZone extends infer T ? (T extends ForbiddenZone ? Omit<T, 'id' | 'name' | 'reason'> : never) : never;
/** A new Забранена зона between two clicks on one surface (§8 т. 3); null across two or with no size. */
export function newZone(S: Project, a: ZoneAt, b: ZoneAt): NewZone | null {
  if (a.on === 'wall' && b.on === 'wall') {
    const w = wallById(S, a.wallId); if (!w || a.wallId !== b.wallId || a.side !== b.side) return null;
    const t1 = Math.min(a.t, b.t), t2 = Math.max(a.t, b.t), z1 = Math.min(a.z, b.z), z2 = Math.max(a.z, b.z);
    if ((t2 - t1) * wallLen(w) < MIN || z2 - z1 < MIN) return null;
    return { on: 'wall', wallId: w.id, side: a.side, t1, t2, z1, z2 };
  }
  if (a.on === 'wall' || b.on === 'wall' || a.on !== b.on) return null;
  const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
  if (x2 - x1 < MIN || y2 - y1 < MIN) return null;
  return { on: a.on, x1, y1, x2, y2 };
}
/** A Забранена зона in the plan: its rectangle on the ceiling or the floor, a 3 cm strip on the face of its wall. */
export function zoneCorners(S: Project, z: ForbiddenZone): XY[] {
  if (z.on !== 'wall') return [{ x: z.x1, y: z.y1 }, { x: z.x2, y: z.y1 }, { x: z.x2, y: z.y2 }, { x: z.x1, y: z.y2 }];
  const w = wallById(S, z.wallId); if (!w) return [];
  return [wallOff(w, z.t1, z.side, 0), wallOff(w, z.t2, z.side, 0), wallOff(w, z.t2, z.side, 0.03), wallOff(w, z.t1, z.side, 0.03)];
}
/** The edges of a Забранена зона on a wall: its ends along it and its bottom and top. */
export type ZoneEdge = 't1' | 't2' | 'z1' | 'z2';
/** Moves edge `edge` of a Забранена зона on a wall to `v` (t along the wall, or z), at least 5 cm from the edge across. */
export function dragZoneEdge(S: Project, z: WallForbiddenZone, edge: ZoneEdge, v: number): void {
  const w = wallById(S, z.wallId), k = MIN / ((w && wallLen(w)) || 1), H = S.layout.H;
  if (edge === 't1') z.t1 = clamp(v, 0, z.t2 - k);
  else if (edge === 't2') z.t2 = clamp(v, z.t1 + k, 1);
  else if (edge === 'z1') z.z1 = clamp(v, 0, z.z2 - MIN);
  else z.z2 = clamp(v, z.z1 + MIN, H);
}

// избор

/** The distance from (x, y) to the outline of a polygon. */
function toOutline(pts: [number, number][], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i]!, [bx, by] = pts[(i + 1) % pts.length]!, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    const k = L2 ? clamp(((x - ax) * dx + (y - ay) * dy) / L2, 0, 1) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * k, y - ay - dy * k));
  }
  return best;
}
/**
 * Every object of the Конструкция with a cavity at (x, y) in the plan, the last drawn first: the
 * Забранени зони and the Обшивки under it or within `tol`, then the Окачени тавани by their outline
 * within `tol`, or, with `inside` (in „Конструкция“; elsewhere the inside is the Стая's), by their inside.
 * What „Кое?“ offers with the rest (§16 т. 3).
 */
export function hitCavityAll(S: Project, x: number, y: number, tol: number, inside = false): Selection[] {
  const out: Selection[] = [];
  const near = (pts: XY[]) => { const q: Pt[] = pts.map((p) => [p.x, p.y]); return q.length > 2 && (inPoly(q, x, y) || toOutline(q, x, y) <= tol); };
  for (let i = S.zones.length - 1; i >= 0; i--) { const z = S.zones[i]!; if (near(zoneCorners(S, z))) out.push({ kind: 'zone', id: z.id }); }
  for (let i = S.linings.length - 1; i >= 0; i--) { const l = S.linings[i]!; if (near(liningCorners(S, l))) out.push({ kind: 'lining', id: l.id }); }
  for (let i = S.ceilings.length - 1; i >= 0; i--) { const c = S.ceilings[i]!; if (toOutline(c.pts, x, y) <= tol || (inside && inPoly(c.pts, x, y))) out.push({ kind: 'ceiling', id: c.id }); }
  return out;
}
