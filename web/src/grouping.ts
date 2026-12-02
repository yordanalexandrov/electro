// Групиране в общо трасе (spec #27, §10, В10а): how many Вериги run side by side somewhere along a
// Верига. Two Вериги are in one трасе where, over one continuous stretch of at least GROUPED_MIN_M,
// the clear gap between their Cables is under GROUPED_GAP_D × D (D the outer diameter of the thicker
// one); the коефициент за групиране of IEC 60364-5-52 (табл. B.52.17) then lowers their I_Z.
import { GROUPED_GAP_D, GROUPED_MIN_M, outerDia, type Cable, type Project } from '@electro/shared';
import { ptPos } from './geometry.ts';

/** How far apart the points along a Трасе are taken, m. */
const STEP = 0.05;

type XYZ = { x: number; y: number; z: number };
/** A point of a Трасе: `cable` is the index of its Cable, and the points of one Cable come in order. */
interface Sample extends XYZ { cable: number; circuit: string; len: number; d: number }
/** A straight piece of a Трасе between two of its points. */
interface Piece { circuit: string; a: XYZ; b: XYZ; d: number }

/** The outer diameter of the Cable, m: the one set by hand, else the one of the table by Жила and сечение. */
export const cableDia = (c: Cable): number => (c.outerDia ?? outerDia(c.cores, c.section)) / 1000;

function distToPiece(p: XYZ, s: Piece): number {
  const ux = s.b.x - s.a.x, uy = s.b.y - s.a.y, uz = s.b.z - s.a.z, L2 = ux * ux + uy * uy + uz * uz;
  const t = L2 ? Math.max(0, Math.min(1, ((p.x - s.a.x) * ux + (p.y - s.a.y) * uy + (p.z - s.a.z) * uz) / L2)) : 0;
  return Math.hypot(p.x - s.a.x - ux * t, p.y - s.a.y - uy * t, p.z - s.a.z - uz * t);
}

/**
 * The most Вериги side by side anywhere along each Верига, itself included: another Верига counts at a
 * point when one of its Cables is nearer than the gap there, all along one continuous stretch of at least
 * GROUPED_MIN_M through that point. Several short crossings do not add up. A Верига alone is 1; one
 * without Cables is not in the map.
 */
export function groupedCircuits(P: Project): Map<string, number> {
  const all: Sample[] = [], pieces: Piece[] = [];
  for (const [ci, c] of P.cables.entries()) {
    if (c.circuitId === null) continue;
    const pts = c.points.map((p) => ptPos(P, p)), d = cableDia(c) || 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!, L = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), n = Math.max(1, Math.ceil(L / STEP));
      pieces.push({ circuit: c.circuitId, a, b, d });
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        all.push({ cable: ci, circuit: c.circuitId, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, len: L / n, d });
      }
    }
  }
  // the pieces by the cells they pass, for a cell as big as the widest gap
  const maxD = Math.max(0, ...pieces.map((s) => s.d)), CELL = Math.max(STEP, (1 + GROUPED_GAP_D) * maxD);
  const cell = (v: number) => Math.floor(v / CELL), key = (i: number, j: number, k: number) => `${i},${j},${k}`;
  const grid = new Map<string, Set<number>>();
  pieces.forEach((s, n) => {
    const L = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y, s.b.z - s.a.z), m = Math.max(1, Math.ceil(L / (CELL / 2)));
    for (let j = 0; j <= m; j++) {
      const t = j / m, k = key(cell(s.a.x + (s.b.x - s.a.x) * t), cell(s.a.y + (s.b.y - s.a.y) * t), cell(s.a.z + (s.b.z - s.a.z) * t));
      let set = grid.get(k); if (!set) grid.set(k, set = new Set()); set.add(n);
    }
  });
  // the other Вериги near each point: centre to centre under (D₁ + D₂) / 2 + GROUPED_GAP_D × the thicker D
  const near = all.map((s) => {
    const out = new Set<string>(), i = cell(s.x), j = cell(s.y), k = cell(s.z);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      for (const n of grid.get(key(i + a, j + b, k + c)) ?? []) {
        const o = pieces[n]!;
        if (o.circuit === s.circuit || out.has(o.circuit)) continue;
        if (distToPiece(s, o) < (s.d + o.d) / 2 + GROUPED_GAP_D * Math.max(s.d, o.d)) out.add(o.circuit);
      }
    }
    return out;
  });
  // the stretches along a Cable where another Верига stays near: one runs on while the next point has it near too
  const run: Map<string, number>[] = all.map(() => new Map()), length: number[] = [];
  all.forEach((s, i) => {
    const prev = i > 0 && all[i - 1]!.cable === s.cable ? run[i - 1]! : null;
    for (const o of near[i]!) {
      const r = prev?.get(o) ?? length.push(0) - 1;
      run[i]!.set(o, r); length[r]! += s.len;
    }
  });
  // at each point, the Вериги near it in one stretch of at least GROUPED_MIN_M
  const out = new Map<string, number>();
  all.forEach((s, i) => {
    let n = 1;
    for (const r of run[i]!.values()) if (length[r]! >= GROUPED_MIN_M - 1e-9) n++;
    out.set(s.circuit, Math.max(out.get(s.circuit) ?? 1, n));
  });
  return out;
}
