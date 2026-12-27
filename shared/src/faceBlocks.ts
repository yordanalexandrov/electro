// What a run along the face of a wall may not go through (spec #140, „Трасе“): the opening of a врата or a прозорец,
// a Греда that stands against the wall, and a стоманобетонна стена that does. The Проверки do not look for the
// first two, so only the Трасета laid for Claude are held to them. Pure functions of the Project.
import type { Beam, Project, Wall } from './index.ts';
import { ceilH, projWall, wallLen, wallOff, wallPt, type XY } from './geometry.ts';
import { clipBox, INSIDE } from './obstacles.ts';
import { beamAxis } from './structure.ts';

/** How far the end of a Греда or a wall may be from the face it stands against, m. */
export const JOIN_GAP = 0.05;
/** How far off the face something has to stand to be in the way of a run on it, m. */
export const PROUD = 0.012;

export interface FaceBlock {
  kind: 'beam' | 'wall' | 'opening'; id: string;
  /** along the wall from its start, and from the floor, m */
  u0: number; u1: number; z0: number; z1: number;
  /** a Греда that hangs along the wall, not one that comes out of it */
  along: boolean;
}

const dir = (l: { x1: number; y1: number; x2: number; y2: number }): XY => { const L = Math.hypot(l.x2 - l.x1, l.y2 - l.y1) || 1; return { x: (l.x2 - l.x1) / L, y: (l.y2 - l.y1) / L }; };
/** The part of a→b (0..1) inside the band `w` wide along the line, in the plan. */
function clipBand(l: { x1: number; y1: number; x2: number; y2: number }, w: number, a: XY, b: XY): [number, number] | null {
  const d = dir(l), local = (p: XY): XY => ({ x: (p.x - l.x1) * d.x + (p.y - l.y1) * d.y, y: -(p.x - l.x1) * d.y + (p.y - l.y1) * d.x });
  return clipBox(local(a), local(b), 0, -w / 2, Math.hypot(l.x2 - l.x1, l.y2 - l.y1), w / 2);
}
/** Whether the Греда hangs along the wall rather than across it. */
export const alongWall = (b: Beam, w: Wall): boolean => { const p = dir(beamAxis(b)), q = dir(w); return Math.abs(p.x * q.y - p.y * q.x) < 0.1; };

const openingsOf = (P: Project, w: Wall): FaceBlock[] => P.layout.doors.filter((o) => o.wallId === w.id)
  .map((o) => { const u = o.t * wallLen(w); return { kind: 'opening', id: o.id, u0: u - o.w / 2, u1: u + o.w / 2, z0: o.z, z1: o.z + o.h, along: false }; });

/**
 * The part of the wall that can be seen, m from its start: at a corner its line goes on into the other wall, and what
 * is over that wall is not in the way of a run that ends there.
 */
function seen(P: Project, w: Wall): [number, number] {
  const L = wallLen(w), cut = [0, 1].map((t) => {
    const e = wallPt(w, t);
    return Math.max(0, ...P.layout.walls.filter((o) => o !== w && Math.abs(dir(o).x * dir(w).y - dir(o).y * dir(w).x) > 0.1 && projWall(o, e.x, e.y).d <= o.th / 2 + JOIN_GAP).map((o) => o.th / 2 + INSIDE));
  });
  return [cut[0]!, L - cut[1]!];
}

/** What is in the way on the face `side` of the wall. */
export function faceBlocks(P: Project, w: Wall, side: number): FaceBlock[] {
  const L = wallLen(w), H = ceilH(P), out = openingsOf(P, w), [from, to] = seen(P, w);
  /** the stretch of the face with this band standing against it */
  const covered = (l: { x1: number; y1: number; x2: number; y2: number }, width: number): [number, number] | null => {
    const parts = [PROUD, JOIN_GAP].flatMap((off) => { const c = clipBand(l, width, wallOff(w, 0, side, off), wallOff(w, 1, side, off)); return c ? [c] : []; });
    if (!parts.length) return null;
    const u0 = Math.max(from, Math.min(...parts.map((c) => c[0])) * L), u1 = Math.min(to, Math.max(...parts.map((c) => c[1])) * L);
    return u1 - u0 > INSIDE ? [u0, u1] : null;
  };
  for (const b of P.beams) {
    const c = covered(beamAxis(b), b.w);
    if (c) out.push({ kind: 'beam', id: b.id, u0: c[0], u1: c[1], z0: H - b.depth, z1: H + 0.01, along: alongWall(b, w) });
  }
  for (const o of P.layout.walls) {
    if (o === w || o.material !== 'concrete' || Math.abs(dir(o).x * dir(w).y - dir(o).y * dir(w).x) < 0.1) continue;
    const c = covered(o, o.th); if (!c) continue;
    // through a door that is right at the face there is no wall
    const q = wallPt(w, (c[0] + c[1]) / 2 / L), u = projWall(o, q.x, q.y).t * wallLen(o);
    const doors = openingsOf(P, o).filter((d) => u > d.u0 - w.th && u < d.u1 + w.th);
    const free = doors.map((d) => [d.z0, d.z1] as const).sort((p, r) => p[0] - r[0]);
    let z = 0;
    for (const [z0, z1] of [...free, [H, H] as const]) { if (z0 - z > INSIDE) out.push({ kind: 'wall', id: o.id, u0: c[0], u1: c[1], z0: z, z1: z0, along: false }); z = Math.max(z, z1); }
  }
  return out;
}

/** The part of the run from (u, z) to (u, z) inside the block, 0..1 along it; null when it only touches it. */
export function clipBlock(o: FaceBlock, a: { u: number; z: number }, b: { u: number; z: number }): [number, number] | null {
  const c = clipBox({ x: a.u, y: a.z }, { x: b.u, y: b.z }, o.u0 + 0.001, o.z0 + 0.001, o.u1 - 0.001, o.z1 - 0.001);
  return c && (c[1] - c[0]) * Math.hypot(b.u - a.u, b.z - a.z) > INSIDE ? c : null;
}
/** The Греди and the openings the way straight through the wall at (u, z), from one face to the other, goes through. */
export function throughBlocks(P: Project, w: Wall, u: number, z: number): FaceBlock[] {
  const L = wallLen(w), H = ceilH(P), out = openingsOf(P, w);
  for (const b of P.beams) {
    const c = clipBand(beamAxis(b), b.w - 0.002, wallOff(w, u / L, 1, 0), wallOff(w, u / L, -1, 0));
    if (c && (c[1] - c[0]) * w.th > INSIDE) out.push({ kind: 'beam', id: b.id, u0: 0, u1: L, z0: H - b.depth, z1: H + 0.01, along: alongWall(b, w) });
  }
  return out.filter((o) => u > o.u0 + 0.001 && u < o.u1 - 0.001 && z > o.z0 + 0.001 && z < o.z1 - 0.001);
}
