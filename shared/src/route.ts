// A Трасе laid from the places it goes through (spec #140, „Трасе“): the corners are added, and every участък
// has to lie on a wall, on the ceiling or in the floor. Stricter than drawing by hand, which refuses nothing.
// Pure functions of the Project.
import type { CablePoint, Column, Hole, Project, Wall } from './index.ts';
import { cornerPoints, meeting, onBeltLine, onWall, TOL, wallPoint, type OnWall } from './belts.ts';
import { CEIL_EPS } from './constants.ts';
import { roomWalls, tOf } from './elevation.ts';
import { alongWall, faceBlocks, JOIN_GAP, PROUD } from './faceBlocks.ts';
import { ceilH, devById, devPos, holeById, projWall, ptPos, sideRaw, wallById, wallLen, wallOff, wallPt, type XY } from './geometry.ts';
import { facePos } from './obstacles.ts';
import { outlineOf, type Outline } from './outline.ts';
import { columnCorners, holeDir, holePos, holeThrough } from './structure.ts';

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

/** The direction along a wall away from its end `t`. */
export function awayFrom(w: Wall, t: number): XY { const k = (t < 0.5 ? 1 : -1) / (wallLen(w) || 1); return { x: k * (w.x2 - w.x1), y: k * (w.y2 - w.y1) }; }
/** The direction out of the face a point is on. */
export function faceOut(o: OnWall): XY {
  const p = wallOff(o.wall, 0, o.side, 0), L = Math.hypot(p.x - o.wall.x1, p.y - o.wall.y1) || 1;
  return { x: (p.x - o.wall.x1) / L, y: (p.y - o.wall.y1) / L };
}
/** The corner between two faces: t on each, in a „T“ on the line of the face of the stem, and whether the faces touch there. */
export function faceCorner(A: OnWall, B: OnWall): WallJoin & { touch: boolean } | null {
  const j = wallJoin(A.wall, B.wall); if (!j) return null;
  const dot = (p: XY, q: XY) => p.x * q.x + p.y * q.y;
  if (j.stem) {
    const [stem, bar, end] = j.stem === 'a' ? [A, B, j.a] : [B, A, j.b];
    const face = wallOff(stem.wall, end, stem.side, 0), t = projWall(bar.wall, face.x, face.y).t;
    const touch = dot(faceOut(bar), awayFrom(stem.wall, end)) > 0;
    return j.stem === 'a' ? { a: end, b: t, stem: 'a', touch } : { a: t, b: end, stem: 'b', touch };
  }
  const da = awayFrom(A.wall, j.a), db = awayFrom(B.wall, j.b), na = faceOut(A), nb = faceOut(B);
  // one wall goes on as the other: the same side of both; else both faces look into the corner, or both out of it
  const touch = Math.abs(da.x * db.y - da.y * db.x) < 0.05 ? dot(na, nb) > 0 : (dot(na, db) > 0) === (dot(nb, da) > 0);
  return { ...j, touch };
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
  if (a.kind === 'hole' || b.kind === 'hole') return [];
  const A = onWall(P, a), B = onWall(P, b);
  if (!A || !B || A.wall.id === B.wall.id) return cornerPoints(P, flat(P, a), flat(P, b), true);
  const c = sameFlat(P, a, b) ? null : faceCorner(A, B); if (!c) return [];
  const z = onBeltLine(P, B) && !onBeltLine(P, A) ? B.z : A.z, ca = wallPoint(A, c.a, z), cb = wallPoint(B, c.b, z);
  return [...cornerPoints(P, a, ca, true), ca, cb, ...cornerPoints(P, cb, b, true)];
}

/**
 * Why a Кабел cannot go straight from one point to the next:
 * - `air`: they are not on one wall, on two that meet there, on the ceiling or in the floor;
 * - `faces`: they are on the two faces of one wall, not opposite each other;
 * - `corner`: they are at a corner of two walls, on faces that do not touch;
 * - `outside`: it leaves the walls of the apartment over the ceiling or in the floor, or, when `a` and `b` are the
 *   same, that point is outside them;
 * - `hole`: `a` and `b` are next to the Отвор `holeId` and not one on each side of its host.
 */
export interface RouteProblem { a: CablePoint; b: CablePoint; why: 'air' | 'faces' | 'corner' | 'outside' | 'hole'; holeId?: string }

/** Why the участък from `a` to `b` does not lie on a surface; null when it does. */
function surfaceProblem(P: Project, a: CablePoint, b: CablePoint, outline: Outline): RouteProblem | null {
  // `holeSide` has put the point next to an Отвор at the face of its host
  if (a.kind === 'hole' || b.kind === 'hole') return null;
  if (sameFlat(P, a, b)) return leaves(P, a, b, outline) ? { a, b, why: 'outside' } : null;
  const A = onWall(P, a), B = onWall(P, b);
  if (!A || !B) return { a, b, why: 'air' };
  const level = Math.abs(A.z - B.z) <= TOL, near = (o: OnWall, t: number, reach: number) => Math.abs(o.t - t) * wallLen(o.wall) <= reach;
  // through the wall, from one face straight to the other
  if (A.wall.id === B.wall.id) return A.side === B.side || (level && near(A, B.t, TOL)) ? null : { a, b, why: 'faces' };
  const c = faceCorner(A, B), reach = (A.wall.th + B.wall.th) / 2 + JOIN_GAP;
  if (!c || !level || !near(A, c.a, reach) || !near(B, c.b, reach)) return { a, b, why: 'air' };
  return c.touch ? null : { a, b, why: 'corner' };
}

/** Whether a run over the ceiling or in the floor leaves the flat; not one to a device the user has put outside it. */
function leaves(P: Project, a: CablePoint, b: CablePoint, outline: Outline): boolean {
  const p = ptPos(P, a), q = ptPos(P, b);
  return !outline.covers(p, q) && !([[a, p], [b, q]] as const).some(([x, at]) => x.kind === 'device' && !outline.has(at));
}
/** A point of the ceiling or the floor outside the walls of the apartment. */
const outside = (p: CablePoint, outline: Outline): boolean => (p.kind === 'ceiling' || p.kind === 'floor') && !outline.has(p);
/** Whether both are one point of the Кабел: of one kind, on the same face, at the same place. */
export function samePoint(P: Project, a: CablePoint, b: CablePoint): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'device' && b.kind === 'device') return a.deviceId === b.deviceId;
  if (a.kind === 'wall' && b.kind === 'wall' && (a.wallId !== b.wallId || (a.side ?? 1) !== (b.side ?? 1))) return false;
  const p = ptPos(P, a), q = ptPos(P, b);
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 1e-6;
}

/** How far from the face of its host the Кабел turns to an Отвор, m. */
export const BESIDE = 0.012;
/** Where along the wall a Колона stands against its face `side`, m from the start; null when it does not. */
function columnOnFace(c: Column, w: Wall, side: number): [number, number] | null {
  const L = wallLen(w) || 1, pts = columnCorners(c), out = pts.map((p) => sideRaw(w, p.x, p.y) * (side < 0 ? -1 : 1) - w.th / 2);
  if (Math.min(...out) > JOIN_GAP || Math.max(...out) < PROUD) return null;
  const us = pts.map((p) => ((p.x - w.x1) * (w.x2 - w.x1) + (p.y - w.y1) * (w.y2 - w.y1)) / L);
  return [Math.min(...us), Math.max(...us)];
}
/**
 * How the Кабел comes to an Отвор from the place `p`: the points at the face of its host, the last of them right
 * at the Отвор, and on which side of the host that is, across it (`deep`) or along the width of a Колона (`wide`).
 * On a wall the Кабел goes on at its height up to the host and only there down to the Отвор.
 */
function holeSide(P: Project, o: Hole, p: CablePoint): { deep: number; wide: number; points: CablePoint[]; widePoints?: CablePoint[] } {
  const at = holePos(P, o), n = holeDir(P, o), q = facePos(P, p), F = onWall(P, p);
  const sign = (v: number) => (Math.abs(v) < 1e-6 ? 0 : Math.sign(v)), deep = sign((q.x - at.x) * n.x + (q.y - at.y) * n.y);
  const onFace = (w: Wall, side: number, u: number, z: number): CablePoint => ({ kind: 'wall', wallId: w.id, t: u / wallLen(w), z, side: side < 0 ? -1 : 1 });
  /** along the wall at the height of `p`, then to the Отвор */
  const turn = (w: Wall, side: number, u: number): CablePoint[] => [
    ...(p.kind === 'wall' && p.wallId === w.id && (p.side ?? 1) * side > 0 ? [onFace(w, side, u, Math.min(p.z, ceilH(P)))] : []), onFace(w, side, u, o.z),
  ];
  if (o.host === 'wall') {
    const w = wallById(P, o.hostId)!, side = sideRaw(w, q.x, q.y);
    return { deep, wide: 0, points: turn(w, side, o.t * wallLen(w)) };
  }
  const beam = o.host === 'beam' ? P.beams.find((b) => b.id === o.hostId) : undefined;
  if (beam && F && F.z < ceilH(P) - CEIL_EPS) {
    const side = F.side < 0 ? -1 : 1, L = wallLen(F.wall), foot = projWall(F.wall, at.x, at.y);
    if (alongWall(beam, F.wall)) {
      // over the wall itself: the Отвор comes out on both of its faces
      if (foot.d <= F.wall.th / 2) return { deep, wide: 0, points: turn(F.wall, side, foot.t * L) };
    } else {
      const b = faceBlocks(P, F.wall, side).find((x) => x.id === beam.id), u = b && (F.t * L < (b.u0 + b.u1) / 2 ? b.u0 - BESIDE : b.u1 + BESIDE);
      if (u !== undefined && u >= 0 && u <= L) return { deep, wide: 0, points: turn(F.wall, side, u) };
    }
  }
  const c = o.host === 'column' ? P.columns.find((x) => x.id === o.hostId) : undefined;
  const across = { x: n.y, y: -n.x }, mid = c ? (0.5 - o.t) * c.w : 0, wide = c ? sign((q.x - at.x) * across.x + (q.y - at.y) * across.y - mid) : 0;
  if (c && F && F.z < ceilH(P) - CEIL_EPS) {
    const span = columnOnFace(c, F.wall, F.side), L = wallLen(F.wall), u = span && (F.t * L < (span[0] + span[1]) / 2 ? span[0] - BESIDE : span[1] + BESIDE);
    if (u !== null && u >= 0 && u <= L) { const points = turn(F.wall, F.side < 0 ? -1 : 1, u); return { deep, wide, points, widePoints: points }; }
  }
  const kind = ptPos(P, p).z <= CEIL_EPS ? 'floor' as const : 'ceiling' as const;
  const face = (d: XY, k: number): CablePoint => ({ kind, x: Math.round((at.x + d.x * k) * 1000) / 1000, y: Math.round((at.y + d.y * k) * 1000) / 1000 });
  const points = [face(n, deep * (holeThrough(P, o) / 2 + BESIDE))];
  return { deep, wide, points, ...(c ? { widePoints: [face(across, mid + wide * (c.w / 2 + BESIDE))] } : {}) };
}
/**
 * The Трасе through an Отвор between the places `from` and `to`, one of them undefined at an end of the Кабел: the
 * points on both sides of its host and the Отвор between them. Null when the places are not on opposite sides.
 */
export function passHole(P: Project, hole: CablePoint & { kind: 'hole' }, from: CablePoint | undefined, to: CablePoint | undefined): CablePoint[] | null {
  const o = holeById(P, hole.holeId); if (!o) return null;
  const a = from && holeSide(P, o, from), b = to && holeSide(P, o, to);
  const canDeep = !a || !b || a.deep * b.deep < 0, canWide = !!a?.widePoints && !!b?.widePoints && a.wide * b.wide < 0;
  if (!canDeep && !canWide) return null;
  // a Колона is gone through the way that is shorter from the one place to the other
  const far = (p: CablePoint, q: CablePoint) => { const x = facePos(P, p), y = facePos(P, q); return Math.hypot(x.x - y.x, x.y - y.y); };
  const by = (x: CablePoint[], y: CablePoint[]) => far(from!, x[0]!) + far(y[0]!, to!) + 2 * far(x.at(-1)!, hole);
  const wide = canWide && (!canDeep || by(a.widePoints!, b.widePoints!) < by(a.points, b.points));
  if ((a ?? b) && (a ?? b)!.deep === 0 && !wide) return null;
  const of = (s: typeof a) => (!s ? [] : wide ? [...s.widePoints!] : [...s.points]);
  return [...of(a), hole, ...of(b).reverse()];
}

/**
 * Why участък `i` of a Трасе that was not laid by `layRoute` does not lie on a surface, or does not come to its Отвор
 * as one laid would; null when it is in order.
 */
export function runProblem(P: Project, points: readonly CablePoint[], i: number, outline: Outline): RouteProblem | null {
  const a = points[i]!, b = points[i + 1]!, hole = a.kind === 'hole' ? a : b.kind === 'hole' ? b : null, place = hole === a ? b : a;
  if (!hole) return surfaceProblem(P, a, b, outline);
  if (place.kind === 'hole') return null;
  const other = hole === a ? points[i - 1] : points[i + 2], past = other?.kind === 'hole' ? undefined : other;
  const pass = passHole(P, hole, place, past);
  return pass ? surfaceProblem(P, place, pass[0]!, outline) : { a: place, b: past ?? hole, why: 'hole', holeId: hole.holeId };
}

/** `passHole` on one wall when only one of the places is on it: the other side is then the corner the Кабел goes round after it. */
function passOnWall(P: Project, hole: CablePoint & { kind: 'hole' }, from: CablePoint | undefined, to: CablePoint | undefined): CablePoint[] | null {
  const A = from && onWall(P, from), B = to && onWall(P, to);
  if (!A || !B || A.wall.id === B.wall.id) return null;
  const round = corners(P, from, to), on = (o: OnWall) => (p: CablePoint) => p.kind === 'wall' && p.wallId === o.wall.id;
  for (const [a, b] of [[from, round.filter(on(A)).at(-1)], [round.find(on(B)), to]] as const) {
    const pass = a && b && passHole(P, hole, a, b);
    if (pass && pass[0]!.kind === 'wall' && pass.at(-1)!.kind === 'wall') return pass;
  }
  return null;
}

/**
 * The Трасе through `places`, the first and the last of them its ends, with the corners between them and the points on
 * both sides of an Отвор; or the first участък that cannot be. `outline` is that of the Project: give it when there are
 * many to lay.
 */
export function layRoute(P: Project, places: readonly CablePoint[], outline = outlineOf(P)): { ok: true; points: CablePoint[] } | ({ ok: false } & RouteProblem) {
  const out = places.find((p) => outside(p, outline));
  if (out) return { ok: false, a: out, b: out, why: 'outside' };
  const stops: CablePoint[] = [];
  for (const [i, p] of places.entries()) {
    if (p.kind !== 'hole') { stops.push(p); continue; }
    // of two Отвори one after the other each is between the places before and after both
    const from = places.slice(0, i).filter((x) => x.kind !== 'hole').at(-1), to = places.slice(i + 1).find((x) => x.kind !== 'hole');
    const pass = passOnWall(P, p, from, to) ?? passHole(P, p, from, to);
    if (!pass) return { ok: false, a: from ?? p, b: to ?? p, why: 'hole', holeId: p.holeId };
    stops.push(...pass);
  }
  const points: CablePoint[] = [];
  for (const p of stops) {
    const last = points.at(-1);
    for (const q of [...(last ? corners(P, last, p) : []), p]) if (!points.length || !samePoint(P, points.at(-1)!, q)) points.push(q);
  }
  for (let i = 1; i < points.length; i++) {
    const problem = surfaceProblem(P, points[i - 1]!, points[i]!, outline);
    if (problem) return { ok: false, ...problem };
  }
  return { ok: true, points };
}
