// Where the flat is in the plan (spec #140, „Трасе“): inside its outer walls, on them and in its Стаи. The outline is
// not drawn anywhere, so it is found from the walls: what can be reached from outside without going through one is
// outside. Pure functions of the Project.
import type { Project, Wall } from './index.ts';
import { JOIN_GAP } from './faceBlocks.ts';
import { bounds, projWall, wallLen, wallPt, type XY } from './geometry.ts';
import { inPoly } from './util.ts';

export interface Outline {
  has(p: XY): boolean;
  /** whether all of the run from `a` to `b` is in the flat */
  covers(a: XY, b: XY): boolean;
}

/** The side of a cell of the plan, m: less than what the walls are widened by, so that nothing goes through a thin one. */
const CELL = 0.05;
/** The most cells looked at: a plan of more than 200 × 200 m is not a flat. */
const MAX_CELLS = 16e6;

/** The outline as the walls and the Стаи are now; worked out when it is first asked. */
export function outlineOf(P: Project): Outline {
  let reached: ((p: XY) => boolean) | null | undefined;
  const has = (p: XY): boolean => {
    if (P.layout.rooms.some((r) => inPoly(r.pts, p.x, p.y))) return true;
    const b = bounds(P);
    if (p.x < b.minx || p.x > b.maxx || p.y < b.miny || p.y > b.maxy) return false;
    if (reached === undefined) reached = fromOutside(P);
    return !reached?.(p);
  };
  return {
    has,
    covers(a, b) {
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL / 2)));
      return Array.from({ length: n + 1 }, (_, k) => k / n).every((s) => has({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s }));
    },
  };
}

/**
 * Whether a point can be reached from outside the walls. Null when the walls do not close, that is when one of them
 * ends outside at no other wall: then nobody can say what is inside.
 */
function fromOutside(P: Project): ((p: XY) => boolean) | null {
  const walls = P.layout.walls.filter((w) => wallLen(w) > 0);
  if (!walls.length) return null;
  const xs = walls.flatMap((w) => [w.x1, w.x2]), ys = walls.flatMap((w) => [w.y1, w.y2]);
  const margin = Math.max(...walls.map((w) => w.th)) + 4 * JOIN_GAP, x0 = Math.min(...xs) - margin, y0 = Math.min(...ys) - margin;
  const nx = Math.ceil((Math.max(...xs) + margin - x0) / CELL), ny = Math.ceil((Math.max(...ys) + margin - y0) / CELL);
  if (nx * ny > MAX_CELLS) return null;

  const FREE = 0, WALL = 1, REACHED = 2, cells = new Uint8Array(nx * ny);
  for (const w of walls) markWall(w, (i, j) => { cells[j * nx + i] = WALL; });
  const next = [0];
  cells[0] = REACHED;
  while (next.length) {
    const k = next.pop()!, i = k % nx;
    for (const [q, there] of [[k - 1, i > 0], [k + 1, i < nx - 1], [k - nx, k >= nx], [k + nx, k + nx < cells.length]] as const) {
      if (there && cells[q] === FREE) { cells[q] = REACHED; next.push(q); }
    }
  }
  const reached = ({ x, y }: XY): boolean => {
    const i = Math.floor((x - x0) / CELL), j = Math.floor((y - y0) / CELL);
    return i < 0 || j < 0 || i >= nx || j >= ny || cells[j * nx + i] === REACHED;
  };
  return walls.some((w) => [0, 1].some((t) => isLoose(w, t) && reached(pastEnd(w, t)))) ? null : reached;

  /** the cells of the wall, a little wider and longer than it is: small gaps at its ends do not open the flat */
  function markWall(w: Wall, mark: (i: number, j: number) => void): void {
    const L = wallLen(w), dx = (w.x2 - w.x1) / L, dy = (w.y2 - w.y1) / L, half = w.th / 2 + JOIN_GAP;
    const range = (a: number, b: number, from: number, n: number) => [Math.max(0, Math.floor((Math.min(a, b) - half * 1.5 - from) / CELL)), Math.min(n - 1, Math.ceil((Math.max(a, b) + half * 1.5 - from) / CELL))] as const;
    const [i0, i1] = range(w.x1, w.x2, x0, nx), [j0, j1] = range(w.y1, w.y2, y0, ny);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + (i + 0.5) * CELL - w.x1, y = y0 + (j + 0.5) * CELL - w.y1, along = x * dx + y * dy;
      if (Math.abs(y * dx - x * dy) <= half && along >= -half && along <= L + half) mark(i, j);
    }
  }
  function isLoose(w: Wall, t: number): boolean {
    const e = wallPt(w, t);
    return !walls.some((o) => o !== w && projWall(o, e.x, e.y).d <= o.th / 2 + JOIN_GAP);
  }
  /** just past the widened end of the wall */
  function pastEnd(w: Wall, t: number): XY {
    const over = (w.th / 2 + JOIN_GAP + 2 * CELL) / wallLen(w);
    return wallPt(w, t ? 1 + over : -over);
  }
}
