// The line of a Кабел in 3D: where its points are and how it goes from one to the next. Pure functions
// of the Project; view3d.ts draws what comes out.
import type { CablePoint, CableSegment, Project } from '@electro/shared';
import { CEIL_EPS } from './constants.ts';
import { ceilH, devById, holeById, isCeil, ptPos, wallById, wallOff, type XY, type XYZ } from './geometry.ts';
import { beamDetours, holeDir, holeThrough } from './structure.ts';
import { clamp } from './util.ts';

/** How far the line of a Кабел is drawn from the surface it is on, m. */
const OFF = 0.012;

/** Where a point of a Трасе is drawn in 3D: just off the surface it is on, or in the middle of its Отвор. */
export function cablePt(S: Project, p: CablePoint): XYZ {
  const top = ceilH(S) - OFF;
  if (p.kind === 'device') {
    const d = devById(S, p.deviceId); if (!d) return { x: 0, y: 0, z: 0 };
    const q = ptPos(S, p), w = wallById(S, d.wallId);
    return w ? { ...wallOff(w, d.t!, d.side, OFF), z: q.z } : { x: q.x, y: q.y, z: top };
  }
  if (p.kind === 'wall') { const w = wallById(S, p.wallId); return w ? { ...wallOff(w, p.t, p.side, OFF), z: clamp(p.z, OFF, top) } : { x: 0, y: 0, z: 0 }; }
  if (p.kind === 'hole') return ptPos(S, p);
  return { x: p.x, y: p.y, z: p.kind === 'floor' ? OFF : top };
}
/**
 * The point `index` of the Трасе, and for an Отвор also its mouths: it is entered on the face of its host
 * towards the point before it and left on the face towards the next one, never through the host. A Колона
 * is gone through along its depth, or along its width when that is what lies between the two points.
 */
function stops(S: Project, pts: readonly CablePoint[], index: number): XYZ[] {
  const p = pts[index]!, c = cablePt(S, p), o = p.kind === 'hole' ? holeById(S, p.holeId) : undefined;
  if (!o) return [c];
  const before = pts[index - 1], after = pts[index + 1];
  /** the mouths along `n`, on a host `size` long that way with its middle `mid` from the Отвор */
  const along = (n: XY, size: number, mid: number) => {
    const side = (q: CablePoint | undefined): number => {
      if (!q) return 0;
      const r = cablePt(S, q), s = (r.x - c.x) * n.x + (r.y - c.y) * n.y - mid;
      return Math.abs(s) < 1e-6 ? 0 : Math.sign(s);
    };
    const mouth = (s: number): XYZ[] => { const k = mid + s * (size / 2 + OFF); return s ? [{ x: c.x + n.x * k, y: c.y + n.y * k, z: c.z }] : []; };
    const from = side(before), to = side(after);
    return { across: from * to < 0, line: [...mouth(from), c, ...mouth(to)] };
  };
  const n = holeDir(S, o), deep = along(n, holeThrough(S, o), 0);
  const column = o.host === 'column' ? S.columns.find((x) => x.id === o.hostId) : undefined;
  if (deep.across || !column) return deep.line;
  const wide = along({ x: n.y, y: -n.x }, column.w, (0.5 - o.t) * column.w);
  return wide.across ? wide.line : deep.line;
}
/**
 * The line of a Трасе. It goes vertically first when climbing, horizontally first when descending (the
 * length model is horizontal + vertical). On the ceiling it follows every Греда it crosses: down its side,
 * along its bottom, up the other side (§8 т. 6), except one its Участък has a Пробив through (`drill`).
 */
export function cablePath(S: Project, pts: readonly CablePoint[], segs: readonly Pick<CableSegment, 'drill'>[] = []): XYZ[] {
  const out: XYZ[] = []; let prev: XYZ | null = null, prevZ = 0;
  for (const [i, p] of pts.entries()) {
    const z = ptPos(S, p).z, [q, ...rest] = stops(S, pts, i) as [XYZ, ...XYZ[]];
    if (prev && isCeil(S, z) && isCeil(S, prevZ)) {
      const a = prev, L = Math.hypot(q.x - a.x, q.y - a.y) || 1;
      for (const d of beamDetours(S, a, q).filter((x) => !segs[i - 1]?.drill?.[x.beam.id])) {
        const h = d.beam.w / 2 / L, low = ceilH(S) - d.beam.depth - OFF;
        const at = (s: number, zz: number): XYZ => ({ x: a.x + (q.x - a.x) * s, y: a.y + (q.y - a.y) * s, z: zz });
        out.push(at(d.s - h, a.z), at(d.s - h, low), at(d.s + h, low), at(d.s + h, a.z));
      }
    }
    if (prev && Math.abs(z - prevZ) > CEIL_EPS) out.push(prevZ < z ? { x: prev.x, y: prev.y, z: q.z } : { x: q.x, y: q.y, z: prev.z });
    out.push(q, ...rest); prev = rest.at(-1) ?? q; prevZ = z;
  }
  return out;
}
