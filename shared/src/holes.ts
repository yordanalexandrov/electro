// A new Отвор in the Project, made by hand or by Claude (#149): one way to add it, разрешен only with a reason,
// and where it does not fit. Pure functions of the Project. Where it goes in its host is `newHole` (structure.ts).
import type { Beam, Column, Hole, HoleHost, Project, Wall } from './index.ts';
import { freshId, nextName } from './ids.ts';
import { wallById, wallLen } from './geometry.ts';
import { beamAxis, holePos, newHole, type HoleAt } from './structure.ts';

/** Makes an Отвор разрешен; not without a reason, which goes into the documentation (§9 т. 6). */
export function permitHole(o: Hole, reason: string): boolean {
  if (!reason.trim()) return false;
  o.status = 'permitted'; o.reason = reason.trim();
  return true;
}

/** Adds an Отвор in `at` at (x, y) of the plan and height `z` (null: the middle); null when there can be none (`newHole`). */
export function addHole(P: Project, at: HoleAt, x: number, y: number, z: number | null): Hole | null {
  const o = newHole(P, at, x, y, z); if (!o) return null;
  const hole: Hole = { id: freshId(P, 'holeId', 'h'), name: nextName(P, 'hole', 'О'), ...o };
  P.holes.push(hole);
  return hole;
}

/** The Греда, Колона or wall (a gone one too) an Отвор is in; undefined when it is not there. */
export function holeHost(P: Project, { host, hostId }: HoleAt): Beam | Column | Wall | undefined {
  if (host === 'beam') return P.beams.find((x) => x.id === hostId);
  return host === 'column' ? P.columns.find((x) => x.id === hostId) : wallById(P, hostId);
}
/** Which of the three has the id; null for none. */
export const hostKind = (P: Project, hostId: string): HoleHost | null => (['beam', 'column', 'wall'] as const).find((host) => holeHost(P, { host, hostId })) ?? null;

/** What an Отвор can be in: how long it is, m, and between which heights. */
export function holeHostSpan(P: Project, { host, hostId }: HoleAt): { length: number; z0: number; z1: number } | null {
  const H = P.layout.H;
  if (host === 'beam') {
    const b = P.beams.find((x) => x.id === hostId), a = b && beamAxis(b);
    return b && a ? { length: Math.hypot(a.x2 - a.x1, a.y2 - a.y1), z0: H - b.depth, z1: H } : null;
  }
  if (host === 'column') { const c = P.columns.find((x) => x.id === hostId); return c ? { length: c.w, z0: 0, z1: H } : null; }
  const w = wallById(P, hostId);
  return w ? { length: wallLen(w), z0: 0, z1: H } : null;
}

/** Why an Отвор is not whole in its host: past its ends or its height, in a врата or прозорец of the wall, or into another Отвор. */
export type HoleMisfit = { why: 'length' | 'height' } | { why: 'opening' | 'hole'; id: string };
export function holeMisfit(P: Project, o: Hole): HoleMisfit | null {
  const s = holeHostSpan(P, o); if (!s) return null;
  const r = o.dia / 2 - 1e-6, u = o.t * s.length;
  if (u - r < 0 || u + r > s.length) return { why: 'length' };
  if (o.z - r < s.z0 || o.z + r > s.z1) return { why: 'height' };
  const door = o.host !== 'wall' ? undefined : P.layout.doors.find((d) => {
    const du = Math.max(0, Math.abs(d.t * s.length - u) - d.w / 2), dz = Math.max(0, d.z - o.z, o.z - d.z - d.h);
    return d.wallId === o.hostId && Math.hypot(du, dz) < r;
  });
  if (door) return { why: 'opening', id: door.id };
  const p = holePos(P, o), other = P.holes.find((x) => {
    if (x.id === o.id || x.hostId !== o.hostId) return false;
    const q = holePos(P, x);
    return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < r + x.dia / 2;
  });
  return other ? { why: 'hole', id: other.id } : null;
}
