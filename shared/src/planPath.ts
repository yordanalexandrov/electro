// The line of a Кабел in the План: where its points are drawn. Pure functions of the Project; the drawing, its
// print and the picking of a Кабел with the pointer all take it from here, so they agree.
import type { CablePoint, Project } from './index.ts';
import { onWall, type OnWall } from './belts.ts';
import { JOIN_GAP } from './faceBlocks.ts';
import { ptRP, wallPt, type XY, type XYZ } from './geometry.ts';
import { awayFrom, faceCorner, faceOut } from './route.ts';

/** How far from a corner its turn may be drawn, in distances of the line from the middle of the thicker wall. */
const SHARP = 4, FLAT = 1.5;

const dot = (p: XY, q: XY): number => p.x * q.x + p.y * q.y;
const minus = (p: XY, q: XY): XY => ({ x: p.x - q.x, y: p.y - q.y });

/** One wall at a corner: the direction `dir` along it out of the corner `at`, and how far that way the Кабел turns. */
interface Leg { on: OnWall; dir: XY; at: XY; turn: number; behind: number }

/**
 * Where the Кабел turns when it goes from `a` to `b` round a corner of two walls: where its lines along the two faces
 * meet. Null when the points are not at a corner whose faces touch, or when the lines do not meet by it, as of two
 * walls of different thickness that go on almost straight.
 */
function turnAt(P: Project, a: CablePoint, b: CablePoint): { at: XY; legs: [Leg, Leg] } | null {
  if (a.kind !== 'wall' || b.kind !== 'wall' || a.wallId === b.wallId) return null;
  const A = onWall(P, a), B = onWall(P, b), c = A && B && faceCorner(A, B);
  if (!A || !B || !c?.touch) return null;
  // along the bar of a „T“ the Кабел goes to the side the face of the stem looks at
  const barDir = (bar: OnWall, stem: OnWall): XY => { const d = awayFrom(bar.wall, 0); return dot(d, faceOut(stem)) < 0 ? { x: -d.x, y: -d.y } : d; };
  const da = c.stem === 'b' ? barDir(A, B) : awayFrom(A.wall, c.a), db = c.stem === 'a' ? barDir(B, A) : awayFrom(B.wall, c.b);
  const pa = ptRP(P, a), pb = ptRP(P, b), sin = da.x * db.y - da.y * db.x;
  if (Math.abs(sin) < 0.05) return null;
  const between = minus(pb, pa), k = (between.x * db.y - between.y * db.x) / sin, at = { x: pa.x + da.x * k, y: pa.y + da.y * k };
  const leg = (on: OnWall, t: number, dir: XY, other: OnWall): Leg => {
    const from = wallPt(on.wall, t); return { on, dir, at: from, turn: dot(minus(at, from), dir), behind: other.wall.th };
  };
  const legs: [Leg, Leg] = [leg(A, c.a, da, B), leg(B, c.b, db, A)];
  // the distance of each line from the middle of its wall
  const off = Math.max(...legs.map((l) => Math.abs(dot(minus(at, l.at), { x: -l.dir.y, y: l.dir.x }))));
  const far = Math.hypot(at.x - legs[0].at.x, at.y - legs[0].at.y);
  if (far > off * (c.stem || dot(da, db) > -1e-6 ? SHARP : FLAT)) return null;
  return near(legs[0], A, JOIN_GAP) && near(legs[1], B, JOIN_GAP) ? { at, legs } : null;
}
/** Whether a point on the wall of a leg is at the corner: between it and the turn, or in the thickness of the other wall. */
function near(l: Leg, o: OnWall, gap: number): boolean {
  const u = dot(minus(wallPt(o.wall, o.t), l.at), l.dir);
  return u >= -l.behind - gap && u <= Math.max(l.turn, 0) + gap;
}

/**
 * Where the points of a Трасе are drawn in the План. The Проект keeps a corner of two walls as a point on each, by the
 * middle of the walls; drawn each on its own face they come apart, so both are drawn where the Кабел turns, and with
 * them the points before and after that would be inside the other wall.
 */
export function planPath(P: Project, pts: readonly CablePoint[]): XYZ[] {
  const out = pts.map((p) => ptRP(P, p)), turned = new Set<number>();
  for (let i = 1; i < pts.length; i++) {
    const turn = turned.has(i - 1) ? null : turnAt(P, pts[i - 1]!, pts[i]!); if (!turn) continue;
    const put = (k: number) => { out[k] = { ...turn.at, z: out[k]!.z }; turned.add(k); };
    put(i - 1); put(i);
    for (const [leg, from, step] of [[turn.legs[0], i - 2, -1], [turn.legs[1], i + 1, 1]] as const) {
      for (let k = from; pts[k]?.kind === 'wall' && !turned.has(k); k += step) {
        const o = onWall(P, pts[k]!);
        if (!o || o.wall.id !== leg.on.wall.id || o.side !== leg.on.side || !near(leg, o, 0)) break;
        put(k);
      }
    }
  }
  return out;
}
