// A Трасе laid from the places it goes through (spec #140, „Трасе“): the corners are added, and every участък
// has to lie on a wall, on the ceiling or in the floor. Stricter than drawing by hand, which refuses nothing.
// Pure functions of the Project.
import type { CablePoint, Project, Wall } from './index.ts';
import { cornerPoints, meeting, onBeltLine, onWall, TOL, wallPoint, type OnWall } from './belts.ts';
import { CEIL_EPS } from './constants.ts';
import { roomWalls, tOf } from './elevation.ts';
import { bounds, ceilH, devById, devPos, projWall, ptPos, wallLen, wallOff, wallPt, type XY } from './geometry.ts';

/** How far the end of a wall may be from the face of the one it stands against, m. */
const JOIN_GAP = 0.05;

/**
 * Where two walls meet, as t on each. At a corner the end of one is at the end of the other. In a „T“ the end of
 * the `stem` stands against the other one, anywhere along it.
 */
export interface WallJoin { a: number; b: number; stem: 'a' | 'b' | null }
export function wallJoin(a: Wall, b: Wall): WallJoin | null {
  const m = meeting(a, b);
  if (m) return { a: m[0], b: m[1], stem: null };
  /** the end of `stem` nearer `other`, when it reaches it, and where on `other` that is */
  const against = (stem: Wall, other: Wall) => [0, 1].map((t) => { const e = wallPt(stem, t); return { t, at: projWall(other, e.x, e.y) }; })
    .filter((x) => x.at.d <= other.th / 2 + JOIN_GAP).sort((p, q) => p.at.d - q.at.d)[0];
  const ab = against(a, b);
  if (ab) return { a: ab.t, b: ab.at.t, stem: 'a' };
  const ba = against(b, a);
  return ba ? { a: ba.at.t, b: ba.t, stem: 'b' } : null;
}

/** The faces of a wall that look into a Стая, each with the stretch along that Стая, m from the start of the wall. */
export interface WallFace { side: 1 | -1; roomId: string; from: number; to: number }
export function wallFaces(P: Project, w: Wall): WallFace[] {
  const L = wallLen(w);
  return P.layout.rooms.flatMap((r) => roomWalls(P, r).filter((x) => x.f.wall.id === w.id).map(({ f, u0, u1 }): WallFace => {
    const [from, to] = [tOf(f, u0) * L, tOf(f, u1) * L].sort((p, q) => p - q) as [number, number];
    return { side: f.side, roomId: r.id, from, to };
  }));
}

/** The corner between two faces: t on each, in a „T“ on the line of the face of the stem, and whether the faces touch there. */
function corner(A: OnWall, B: OnWall): { a: number; b: number; touch: boolean } | null {
  const j = wallJoin(A.wall, B.wall); if (!j) return null;
  const dot = (p: XY, q: XY) => p.x * q.x + p.y * q.y;
  // the direction from the corner along the wall, and out of the face
  const along = (w: Wall, t: number): XY => { const k = (t < 0.5 ? 1 : -1) / (wallLen(w) || 1); return { x: k * (w.x2 - w.x1), y: k * (w.y2 - w.y1) }; };
  const out = (o: OnWall): XY => { const p = wallOff(o.wall, 0, o.side, 0), L = Math.hypot(p.x - o.wall.x1, p.y - o.wall.y1) || 1; return { x: (p.x - o.wall.x1) / L, y: (p.y - o.wall.y1) / L }; };
  if (j.stem) {
    const [stem, bar, end] = j.stem === 'a' ? [A, B, j.a] : [B, A, j.b];
    const face = wallOff(stem.wall, end, stem.side, 0), t = projWall(bar.wall, face.x, face.y).t;
    const touch = dot(out(bar), along(stem.wall, end)) > 0;
    return j.stem === 'a' ? { a: end, b: t, touch } : { a: t, b: end, touch };
  }
  const da = along(A.wall, j.a), db = along(B.wall, j.b), na = out(A), nb = out(B);
  // one wall goes on as the other: the same side of both; else both faces look into the corner, or both out of it
  const touch = Math.abs(da.x * db.y - da.y * db.x) < 0.05 ? dot(na, nb) > 0 : (dot(na, db) > 0) === (dot(nb, da) > 0);
  return { a: j.a, b: j.b, touch };
}

/** A device off the walls as the point of the ceiling or of the floor it is at; under an Окачен таван too, where the Кабел is over it. */
function flat(P: Project, p: CablePoint): CablePoint {
  const d = p.kind === 'device' ? devById(P, p.deviceId) : undefined;
  if (!d || d.wallId) return p;
  const { x, y } = devPos(P, d);
  return { kind: d.z !== null && d.z <= CEIL_EPS ? 'floor' : 'ceiling', x, y };
}
/** Whether both points are on the ceiling, or both in the floor; the top and the bottom of a wall are too. */
function sameFlat(P: Project, a: CablePoint, b: CablePoint): boolean {
  const p = flat(P, a), q = flat(P, b);
  const top = (x: CablePoint) => x.kind === 'ceiling' || (!!onWall(P, x) && ptPos(P, x).z >= ceilH(P) - CEIL_EPS);
  const bottom = (x: CablePoint) => x.kind === 'floor' || (!!onWall(P, x) && ptPos(P, x).z <= CEIL_EPS);
  return (top(p) && top(q)) || (bottom(p) && bottom(q));
}

/** The points that go between `a` and `b`; round a corner of two walls the run is on the line of a belt when either is. */
function corners(P: Project, a: CablePoint, b: CablePoint): CablePoint[] {
  const A = onWall(P, a), B = onWall(P, b);
  if (!A || !B || A.wall.id === B.wall.id) return cornerPoints(P, flat(P, a), flat(P, b), true);
  const c = sameFlat(P, a, b) ? null : corner(A, B); if (!c) return [];
  const z = onBeltLine(P, B) && !onBeltLine(P, A) ? B.z : A.z, ca = wallPoint(A, c.a, z), cb = wallPoint(B, c.b, z);
  return [...cornerPoints(P, a, ca, true), ca, cb, ...cornerPoints(P, cb, b, true)];
}

/**
 * Why a Кабел cannot go straight from one point to the next:
 * - `air`: they are not on one wall, on two that meet there, on the ceiling or in the floor;
 * - `faces`: they are on the two faces of one wall, not opposite each other;
 * - `corner`: they are at a corner of two walls, on faces that do not touch;
 * - `outside`: the point (`a` and `b` are the same) is outside the walls of the apartment.
 */
export interface RouteProblem { a: CablePoint; b: CablePoint; why: 'air' | 'faces' | 'corner' | 'outside' }

/** Why the участък from `a` to `b` does not lie on a surface; null when it does. */
export function surfaceProblem(P: Project, a: CablePoint, b: CablePoint): RouteProblem | null {
  if (sameFlat(P, a, b)) return null;
  const A = onWall(P, a), B = onWall(P, b);
  if (!A || !B) return { a, b, why: 'air' };
  const level = Math.abs(A.z - B.z) <= TOL, near = (o: OnWall, t: number, reach: number) => Math.abs(o.t - t) * wallLen(o.wall) <= reach;
  // through the wall, from one face straight to the other
  if (A.wall.id === B.wall.id) return A.side === B.side || (level && near(A, B.t, TOL)) ? null : { a, b, why: 'faces' };
  const c = corner(A, B), reach = (A.wall.th + B.wall.th) / 2 + JOIN_GAP;
  if (!c || !level || !near(A, c.a, reach) || !near(B, c.b, reach)) return { a, b, why: 'air' };
  return c.touch ? null : { a, b, why: 'corner' };
}

/** A point of the ceiling or the floor outside the walls of the apartment. */
export function outside(P: Project, p: CablePoint): boolean {
  if (p.kind !== 'ceiling' && p.kind !== 'floor') return false;
  const b = bounds(P);
  return p.x < b.minx || p.x > b.maxx || p.y < b.miny || p.y > b.maxy;
}
/** Whether both are one point of the Кабел: of one kind, on the same face, at the same place. */
export function samePoint(P: Project, a: CablePoint, b: CablePoint): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'device' && b.kind === 'device') return a.deviceId === b.deviceId;
  if (a.kind === 'wall' && b.kind === 'wall' && (a.wallId !== b.wallId || (a.side ?? 1) !== (b.side ?? 1))) return false;
  const p = ptPos(P, a), q = ptPos(P, b);
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-6;
}

/** The Трасе through `places`, the first and the last of them its ends, with the corners between them; or the first участък that cannot be. */
export function layRoute(P: Project, places: readonly CablePoint[]): { ok: true; points: CablePoint[] } | ({ ok: false } & RouteProblem) {
  const out = places.find((p) => outside(P, p));
  if (out) return { ok: false, a: out, b: out, why: 'outside' };
  const points: CablePoint[] = [];
  for (const p of places) {
    const last = points.at(-1);
    for (const q of [...(last ? corners(P, last, p) : []), p]) if (!points.length || !samePoint(P, points.at(-1)!, q)) points.push(q);
  }
  for (let i = 1; i < points.length; i++) {
    const problem = surfaceProblem(P, points[i - 1]!, points[i]!);
    if (problem) return { ok: false, ...problem };
  }
  return { ok: true, points };
}
