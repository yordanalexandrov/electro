// How the Кабели of a device follow it while it is dragged by hand: their runs stretch and slide, and keep
// their directions. A run that cannot slide stays where it was, and a corner at the device joins it.
// A ЛЕД лента is where its захранен край is (`devPos`). Pure geometry; only `followDevice` and `followDevices` change the Project.
import type { CablePoint, CableSegment, Device, Project } from './index.ts';
import { faceOfPoint } from './elevation.ts';
import { ceilH, dot, holeById, isCeil, ptPos, wallById, wallLen, type XY, type XYZ } from './geometry.ts';
import { samePoint } from './route.ts';
import { cableSegments, dropPoints } from './segments.ts';

const EPS = 1e-6;
/** sine of the angle under which two runs are one straight line */
const STRAIGHT = 0.02;
/** sine of the smallest angle between two runs at which their corner slides; a sharper one would fly far away */
const SLIDES = 0.6;

/** A device and its Кабели as they were when the drag began. */
export interface Grab {
  deviceId: string;
  at: XYZ;
  face: OnWall | null;
  cables: { id: string; points: CablePoint[]; segments: CableSegment[] }[];
}
type OnWall = NonNullable<ReturnType<typeof faceOfPoint>>;

export function grabDevice(P: Project, deviceId: string): Grab {
  const me: CablePoint = { kind: 'device', deviceId };
  return {
    deviceId, at: ptPos(P, me), face: faceOfPoint(P, me),
    cables: P.cables.filter((c) => c.points.some((p) => p.kind === 'device' && p.deviceId === deviceId))
      .map((c) => ({ id: c.id, points: structuredClone(c.points), segments: structuredClone(cableSegments(c)) })),
  };
}

/**
 * Lays the Кабели of the device for where it is now, always from how they were at the grab, so a drag there and
 * back changes nothing. With `keep` their other points stay as they were, and so they do on another wall or face.
 */
export function followDevice(P: Project, g: Grab, keep = false): void { followDevices(P, [g], keep); }
/** The same for devices that move together, as the ЛЕД ленти in the Ниши of one Окачен таван do; all grabbed before the move. */
export function followDevices(P: Project, grabs: readonly Grab[], keep = false): void {
  for (const was of grabs.flatMap((g) => g.cables)) {
    const c = P.cables.find((x) => x.id === was.id); if (!c) continue;
    c.points = structuredClone(was.points); c.segments = structuredClone(was.segments);
  }
  if (keep) return;
  // one after another: a Кабел between two of them is laid for the first while the second is still where it was
  grabs.forEach((g, i) => {
    const later = new Map(grabs.slice(i + 1).filter((o) => !o.face).map((o) => [o.deviceId, o.at]));
    const devices = P.devices.map((d): Device => { const at = later.get(d.id); return at ? { id: d.id, type: 'box', name: d.name, wallId: null, ...at } : d; });
    layCables(later.size ? { ...P, devices } : P, g);
  });
}
function layCables(P: Project, g: Grab): void {
  const me: CablePoint = { kind: 'device', deviceId: g.deviceId };
  const now = ptPos(P, me), face = faceOfPoint(P, me);
  if (!sameFace(g.face, face) || Math.hypot(now.x - g.at.x, now.y - g.at.y, now.z - g.at.z) < EPS) return;
  for (const { id } of g.cables) {
    const c = P.cables.find((x) => x.id === id); if (!c) continue;
    const i = c.points.findIndex((p) => p.kind === 'device' && p.deviceId === g.deviceId);
    const start: Spot = { was: g.at, now, face: g.face, ceil: !g.face || isCeil(P, g.at.z) };
    const before = follow(P, steps(c.points.slice(0, i + 1).reverse(), c.segments.slice(0, i).reverse()), start, false)!.reverse();
    const after = follow(P, steps(c.points.slice(i), c.segments.slice(i)), start, false)!;
    c.points = [...before.map((s) => s.to), me, ...after.map((s) => s.to)];
    c.segments = [...before.map((s) => s.seg), ...after.map((s) => s.seg)];
    // a corner that came onto the point beside it is no longer one
    const pts = c.points;
    dropPoints(c, (p) => !isRedundant(P, pts, pts.indexOf(p)));
  }
}

/** A point of the Трасе and the Участък that leads to it from the device. */
interface Step { to: CablePoint; seg: CableSegment }
/** Where the point before is and was. */
interface Spot { was: XYZ; now: XYZ; face: OnWall | null; ceil: boolean; /** the wall of an Отвор, which is on both its faces */ through?: string }

const steps = (points: CablePoint[], segs: CableSegment[]): Step[] => points.slice(1).map((to, i) => ({ to, seg: segs[i]! }));
const isFree = (p: CablePoint): boolean => p.kind === 'wall' || p.kind === 'ceiling' || p.kind === 'floor';
const sameFace = (a: OnWall | null, b: OnWall | null): boolean => a?.wallId === b?.wallId && a?.side === b?.side;
/** Where a point is before it moves. A device on an Окачен таван counts as on the ceiling. */
function spotOf(P: Project, p: CablePoint): Spot {
  const at = ptPos(P, p), face = faceOfPoint(P, p), hole = p.kind === 'hole' ? holeById(P, p.holeId) : undefined;
  return { through: hole?.host === 'wall' ? hole.hostId : undefined, was: at, now: at, face, ceil: p.kind === 'ceiling' || (p.kind === 'device' && !face) || isCeil(P, at.z) };
}
/** Whether `p` lies on `q`, on the same surface. */
function onto(P: Project, p: CablePoint, q: CablePoint): boolean {
  if (samePoint(P, p, q)) return true;
  if (q.kind !== 'device' || p.kind === 'floor') return false;
  const a = spotOf(P, p), b = spotOf(P, q);
  return sameFace(a.face, b.face) && Math.hypot(a.now.x - b.now.x, a.now.y - b.now.y, a.face ? a.now.z - b.now.z : 0) < EPS;
}

/** Whether the inner point `i` lies on the one before it, or on the device or the Отвор after it. */
function isRedundant(P: Project, pts: readonly CablePoint[], i: number): boolean {
  const p = pts[i]!, before = pts[i - 1], after = pts[i + 1];
  if (!isFree(p) || !before || !after) return false;
  return onto(P, p, before) || (!isFree(after) && onto(P, p, after));
}

/** The surface a Участък runs on, in its own two coordinates: along a wall and up, or x and y of the ceiling or the floor. */
interface Plane { wall: boolean; flat: (p: XYZ) => XY }
function planeOf(P: Project, a: Spot, b: Spot): Plane | null {
  if (a.face && (sameFace(a.face, b.face) || b.through === a.face.wallId)) {
    const d = wallDir(P, a.face.wallId);
    return { wall: true, flat: (p) => ({ x: dot(p, d), y: p.z }) };
  }
  // a Участък between the ceiling and a point lower down runs along the ceiling (`cablePath`)
  if (a.ceil || b.ceil || (a.was.z < EPS && b.was.z < EPS)) return { wall: false, flat: (p) => ({ x: p.x, y: p.y }) };
  return null;
}
function wallDir(P: Project, id: string): XY {
  const w = wallById(P, id), L = w ? wallLen(w) || 1 : 1;
  return w ? { x: (w.x2 - w.x1) / L, y: (w.y2 - w.y1) / L } : { x: 1, y: 0 };
}

const sub = (p: XY, q: XY): XY => ({ x: p.x - q.x, y: p.y - q.y });
const cross = (p: XY, q: XY): number => p.x * q.y - p.y * q.x;
const len = (p: XY): number => Math.hypot(p.x, p.y);
/** The sine of the angle between two runs, without a sign. */
const sine = (p: XY, q: XY): number => Math.abs(cross(p, q)) / (len(p) * len(q));

/**
 * The points after `from`, once it has moved. The next one slides so that the run to it keeps its direction, and
 * takes the ones after it along when it must. `strict`: null when that is not possible, instead of a corner.
 */
function follow(P: Project, rest: Step[], from: Spot, strict: boolean): Step[] | null {
  const [next, ...others] = rest; if (!next) return [];
  const to = spotOf(P, next.to), plane = planeOf(P, from, to);
  if (!plane) return strict ? null : rest;
  const run = sub(plane.flat(to.was), plane.flat(from.was)), moved = sub(plane.flat(from.now), plane.flat(from.was));
  // what the move does across the run; along it the run only gets longer or shorter
  const k = len(run) < EPS ? 0 : dot(moved, run) / dot(run, run), across = { x: moved.x - k * run.x, y: moved.y - k * run.y };
  // the device went past a point in the middle of a straight run: the Кабел does not go back to it
  if (k > 1 - EPS && others[0] && isFree(next.to) && goesOn(P, to, others[0].to, plane, run)) return follow(P, others, from, strict);
  if (len(across) < EPS) return rest;
  const by = slide(P, next.to, to, others[0], plane, run, across), slid = by && movePoint(P, next.to, plane, by);
  if (slid) {
    const tail = follow(P, others, { ...to, now: ptPos(P, slid) }, true);
    if (tail) return [{ to: slid, seg: next.seg }, ...tail];
  }
  if (strict) return null;
  if (len(run) < EPS || !isSquare(P, plane, run)) return rest;
  // the run stays on its line, and the device joins it with a corner
  const { drill: _, ...laid } = next.seg;
  const corner = cornerAt(P, from, to, plane, run, across);
  return corner ? [{ to: corner, seg: laid }, ...rest] : rest;
}

/** Whether the Кабел goes straight on from `at` to `after`, on the same surface as the `run` before it. */
function goesOn(P: Project, at: Spot, after: CablePoint, plane: Plane, run: XY): boolean {
  const b = spotOf(P, after), next = planeOf(P, at, b); if (!next || next.wall !== plane.wall) return false;
  const way = sub(plane.flat(b.was), plane.flat(at.was));
  return len(way) > EPS && sine(run, way) < STRAIGHT && dot(run, way) > 0;
}

/** How far the point `p` goes when the run to it moves by `across`; null when it is held where it is. */
function slide(P: Project, p: CablePoint, at: Spot, after: Step | undefined, plane: Plane, run: XY, across: XY): XY | null {
  if (!isFree(p)) return null;
  // a point where a wall meets the ceiling or the floor only goes along the wall
  const edge = !!at.face && (at.ceil || at.was.z < EPS);
  const along: XY = plane.wall || !at.face ? { x: 1, y: 0 } : wallDir(P, at.face.wallId);
  let way: XY;
  if (at.face && !plane.wall && !edge) return null;
  if (!after) { if (!edge) return across; way = along; }
  else {
    const b = spotOf(P, after.to), next = planeOf(P, at, b); if (!next) return null;
    if (at.face) {
      const f = next.wall ? sub(next.flat(b.was), next.flat(at.was)) : { x: 1, y: 0 };
      if (edge && Math.abs(f.y) > EPS) return null;
      if (!plane.wall && !next.wall) return null;
      way = plane.wall ? f : along;
    } else way = sub(plane.flat(b.was), plane.flat(at.was));
  }
  if (len(way) < EPS || len(run) < EPS) return edge ? null : across;
  const s = sine(run, way);
  if (s < STRAIGHT) return edge ? null : across;
  if (s < SLIDES) return null;
  const k = cross(across, run) / cross(way, run);
  return { x: way.x * k, y: way.y * k };
}

/** The point moved by `by` on its surface; null when that is past the end of its wall. */
function movePoint(P: Project, p: CablePoint, plane: Plane, by: XY): CablePoint | null {
  if (p.kind === 'ceiling' || p.kind === 'floor') return { ...p, x: p.x + by.x, y: p.y + by.y };
  if (p.kind !== 'wall') return null;
  const w = wallById(P, p.wallId); if (!w) return null;
  const t = p.t + (plane.wall ? by.x : dot(by, wallDir(P, p.wallId))) / (wallLen(w) || 1), z = p.z + (plane.wall ? by.y : 0);
  return t < -EPS || t > 1 + EPS || z < -EPS || z > ceilH(P) + EPS ? null : { ...p, t, z };
}

/** Whether the run is level or upright on a wall, or along or across some wall on the ceiling and the floor. One at a slant just turns. */
function isSquare(P: Project, plane: Plane, run: XY): boolean {
  const dirs = plane.wall ? [{ x: 1, y: 0 }] : P.layout.walls.map((w) => wallDir(P, w.id));
  return dirs.some((d) => sine(run, d) < STRAIGHT || Math.abs(dot(run, d)) / len(run) < STRAIGHT);
}

/** The corner between the moved `from` and the line its run stays on. */
function cornerAt(P: Project, from: Spot, to: Spot, plane: Plane, run: XY, across: XY): CablePoint | null {
  const end = plane.flat(to.was);
  let at = sub(plane.flat(from.now), across);
  if (from.face && !plane.wall) {
    // from a wall the corner is where the run meets it, also when the run is not square to this wall
    const d = wallDir(P, from.face.wallId), now = plane.flat(from.now); if (sine(run, d) < STRAIGHT) return null;
    const s = cross(sub(end, now), run) / cross(d, run);
    at = { x: now.x + d.x * s, y: now.y + d.y * s };
  }
  if (len(sub(at, end)) < EPS) return null;
  const top = from.ceil || to.ceil;
  if (!from.face) return { kind: top ? 'ceiling' : 'floor', x: at.x, y: at.y };
  const w = wallById(P, from.face.wallId); if (!w) return null;
  const d = wallDir(P, w.id), u = plane.wall ? at.x : dot(at, d);
  const t = (u - dot({ x: w.x1, y: w.y1 }, d)) / (wallLen(w) || 1);
  return { kind: 'wall', wallId: w.id, t, z: plane.wall ? at.y : top ? ceilH(P) : 0, side: from.face.side };
}
