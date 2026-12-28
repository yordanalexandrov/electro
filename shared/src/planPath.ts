// The line of a Кабел in the План: where its points are drawn. Pure functions of the Project; the drawing, its
// print and the picking of a Кабел with the pointer all take it from here, so they agree.
import type { CablePoint, Project } from './index.ts';
import { onWall, type OnWall } from './belts.ts';
import { JOIN_GAP } from './faceBlocks.ts';
import { dot, ptRP, wallPt, type XY, type XYZ } from './geometry.ts';
import { awayFrom, faceCorner, faceOut } from './route.ts';

/**
 * How far from a corner of the walls the Кабел may be drawn turning, in distances of its line from the middle of the
 * wall: SHARP at a „T“ and up to a right angle, FLAT where one wall goes on as the other, with a slight turn. Further
 * than that the lines of the faces meet away from the corner, and the points stay where they are.
 */
const SHARP = 6, FLAT = 1.5;

const minus = (p: XY, q: XY): XY => ({ x: p.x - q.x, y: p.y - q.y });

/**
 * One wall at a corner: the face the Кабел is on, the place of the `corner` on the wall, the direction `dir` along the
 * wall out of it, how far that way the Кабел turns, and how thick the other wall is.
 */
interface Leg { face: OnWall; corner: XY; dir: XY; turn: number; otherTh: number }

/** How far a point on the wall of a leg is from the corner, along the leg. */
const along = (l: Leg, o: OnWall): number => dot(minus(wallPt(o.wall, o.t), l.corner), l.dir);
/** Whether it is not on the far side of the other wall. */
const thisSide = (l: Leg, o: OnWall): boolean => along(l, o) >= -l.otherTh - JOIN_GAP;
/** Whether it is at the corner: before the Кабел turns, give or take `gap`. */
const atCorner = (l: Leg, o: OnWall, gap: number): boolean => thisSide(l, o) && along(l, o) <= Math.max(l.turn, 0) + gap;

/**
 * Where the Кабел turns when it goes from `a` to `b` round a corner of two walls: where its lines along the two faces
 * meet. Null when neither point is at a corner whose faces touch, or when the lines do not meet by it, as of two walls
 * of different thickness that go on almost straight.
 */
function turnAt(P: Project, a: CablePoint, b: CablePoint): { at: XY; legs: [Leg, Leg] } | null {
  if (a.kind !== 'wall' || b.kind !== 'wall' || a.wallId === b.wallId) return null;
  const A = onWall(P, a), B = onWall(P, b), c = A && B && faceCorner(A, B);
  if (!A || !B || !c?.touch) return null;
  // along the bar of a „T“ the Кабел goes to the side the face of the stem looks at
  const barDir = (bar: OnWall, stem: OnWall): XY => { const d = awayFrom(bar.wall, 0); return dot(d, faceOut(stem)) < 0 ? { x: -d.x, y: -d.y } : d; };
  const da = c.stem === 'b' ? barDir(A, B) : awayFrom(A.wall, c.a), db = c.stem === 'a' ? barDir(B, A) : awayFrom(B.wall, c.b);
  const sin = da.x * db.y - da.y * db.x; if (Math.abs(sin) < 0.05) return null;
  const pa = ptRP(P, a), between = minus(ptRP(P, b), pa), k = (between.x * db.y - between.y * db.x) / sin;
  const at = { x: pa.x + da.x * k, y: pa.y + da.y * k };
  const leg = (face: OnWall, t: number, dir: XY, other: OnWall): Leg => {
    const corner = wallPt(face.wall, t); return { face, corner, dir, turn: dot(minus(at, corner), dir), otherTh: other.wall.th };
  };
  const la = leg(A, c.a, da, B), lb = leg(B, c.b, db, A);
  const off = Math.max(...[la, lb].map((l) => Math.abs(dot(minus(at, l.corner), { x: -l.dir.y, y: l.dir.x }))));
  if (Math.hypot(at.x - la.corner.x, at.y - la.corner.y) > off * (c.stem || dot(da, db) > -1e-6 ? SHARP : FLAT)) return null;
  const turns = thisSide(la, A) && thisSide(lb, B) && (atCorner(la, A, JOIN_GAP) || atCorner(lb, B, JOIN_GAP));
  return turns ? { at, legs: [la, lb] } : null;
}

/**
 * Where the points of a Трасе are drawn in the План. The Проект keeps a corner of two walls as a point on each, by the
 * middle of the walls; drawn each on its own face they come apart, so both are drawn where the Кабел turns, and with
 * them the points before and after that would be inside the other wall.
 */
export function planPath(P: Project, pts: readonly CablePoint[]): XYZ[] {
  const out = pts.map((p) => ptRP(P, p)), turned = new Set<number>();
  /** Draws the point `k` at the turn when it is at the corner, and says whether it is. */
  const put = (k: number, at: XY, leg: Leg, gap: number): boolean => {
    const p = pts[k], o = p?.kind === 'wall' ? onWall(P, p) : null;
    if (!o || turned.has(k) || o.wall.id !== leg.face.wall.id || o.side !== leg.face.side || !atCorner(leg, o, gap)) return false;
    out[k] = { ...at, z: out[k]!.z }; turned.add(k); return true;
  };
  const turns = pts.slice(1).flatMap((p, i) => { const t = turnAt(P, pts[i]!, p); return t ? [{ i, ...t }] : []; });
  // the corners first: a point of one may also be close to another
  for (const { i, at, legs } of turns) { put(i, at, legs[0], JOIN_GAP); put(i + 1, at, legs[1], JOIN_GAP); }
  for (const { i, at, legs } of turns) {
    for (let k = i - 1; put(k, at, legs[0], 0);) k--;
    for (let k = i + 2; put(k, at, legs[1], 0);) k++;
  }
  return out;
}
