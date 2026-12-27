// Помощник за трасето (spec #27, §9 т. 3): the belts of a wall, the snapping of a
// Cable point to them, to the line 150 mm from the wall in the floor and to
// 0/45/90° on the ceiling, the corner points that are added by themselves, and
// the Проверки of the Трасе Т1–Т4. Pure functions of the Project.
//
// Along a wall, u is metres from its start (t · L), whichever face the point is
// on, and z is the height from the floor.
import type { BeltProfile, Cable, CablePoint, Device, Project, Wall } from './index.ts';
import { CEIL_EPS, GRID, TOP_BAND } from './constants.ts';
import { frameTemplate } from './frames.ts';
import { sameLining } from './cavity.ts';
import { ceilH, devById, devPos, projWall, ptPos, sideOf, snapGrid, wallById, wallLen, wallN, type XY } from './geometry.ts';

/** How near a run must be to a line or a zone to count as on it, m. */
export const TOL = 0.01;
/** The line in the floor, from the face of the wall (Н3 чл. 1717, ал. 4, т. 3), m. */
export const FLOOR_LINE = 0.15;
/** How near a vertical run must be to a Рамка or box to count as over or under it, m. */
const DEVICE_REACH = 0.05;

/**
 * A belt on a wall: a rectangle on it where a Трасе may run, with the line in it
 * that a point snaps to. A horizontal belt (`h`) snaps the height, a vertical one (`v`)
 * the place along the wall.
 */
export interface Zone { dir: 'h' | 'v'; u0: number; u1: number; z0: number; z1: number; at: number; label: string }

/** The doors of the wall as [from, to, height] along it. Windows give no belts yet. */
function openings(P: Project, w: Wall): [number, number, number][] {
  const L = wallLen(w), H = ceilH(P);
  return P.layout.doors.filter((o) => o.wallId === w.id && o.kind === 'door').map((o) => [o.t * L - o.w / 2, o.t * L + o.w / 2, Math.min(o.h, H)]);
}

/**
 * The belts of a wall by the profile (§9 т. 3):
 * - Наредба № 3, чл. 1717, ал. 4: 200 mm under the ceiling and over the floor, read as a belt with
 *   its axis at 200 mm that reaches to the ceiling or floor and 100 mm past the axis; up to 200 mm
 *   round a door, beside it and over it. The Наредба gives no width: the reading is
 *   docs/adr/0004-poyasite-po-naredba-3-sa-s-os-na-200-mm.md;
 * - DIN 18015-3: 15–45 cm under the ceiling and over the floor, 10–30 cm beside doors and from the corners.
 */
export function wallZones(P: Project, w: Wall, profile: BeltProfile): Zone[] {
  const L = wallLen(w), H = ceilH(P), out: Zone[] = [];
  const put = (z: Zone) => { const u0 = Math.max(0, z.u0), u1 = Math.min(L, z.u1); if (u1 > u0) out.push({ ...z, u0, u1 }); };
  if (profile === 'n3') {
    put({ dir: 'h', u0: 0, u1: L, z0: 0, z1: 0.3, at: 0.2, label: 'пояс над пода' });
    put({ dir: 'h', u0: 0, u1: L, z0: H - 0.3, z1: H, at: H - 0.2, label: 'пояс под тавана' });
    for (const [a, b, h] of openings(P, w)) {
      const top = Math.min(h + 0.2, H);
      put({ dir: 'v', u0: a - 0.2, u1: a, z0: 0, z1: top, at: a - 0.1, label: 'пояс до врата' });
      put({ dir: 'v', u0: b, u1: b + 0.2, z0: 0, z1: top, at: b + 0.1, label: 'пояс до врата' });
      if (h < H) put({ dir: 'h', u0: a - 0.2, u1: b + 0.2, z0: h, z1: top, at: (h + top) / 2, label: 'пояс над врата' });
    }
  } else {
    put({ dir: 'h', u0: 0, u1: L, z0: 0.15, z1: 0.45, at: 0.3, label: 'зона над пода (DIN)' });
    put({ dir: 'h', u0: 0, u1: L, z0: H - 0.45, z1: H - 0.15, at: H - 0.3, label: 'зона под тавана (DIN)' });
    for (const [a, b] of openings(P, w)) {
      put({ dir: 'v', u0: a - 0.3, u1: a - 0.1, z0: 0, z1: H, at: a - 0.2, label: 'зона до врата (DIN)' });
      put({ dir: 'v', u0: b + 0.1, u1: b + 0.3, z0: 0, z1: H, at: b + 0.2, label: 'зона до врата (DIN)' });
    }
    put({ dir: 'v', u0: 0.1, u1: 0.3, z0: 0, z1: H, at: 0.2, label: 'зона до ъгъл (DIN)' });
    put({ dir: 'v', u0: L - 0.3, u1: L - 0.1, z0: 0, z1: H, at: L - 0.2, label: 'зона до ъгъл (DIN)' });
  }
  return out;
}

/** The Рамки, кутии and Табла on the wall, at u: the vertical over or under each is allowed along the whole wall. */
export function deviceLines(P: Project, w: Wall): { u: number; d: Device }[] {
  const L = wallLen(w);
  return P.devices.filter((d) => d.wallId === w.id && d.t != null).map((d) => ({ u: d.t! * L, d }));
}

export interface WallUZ { u: number; z: number; label?: string }
/**
 * Pulls (u, z) on the wall onto the nearest belt line within `tol`: the height onto the
 * line of a horizontal belt, the place along the wall onto the line of a vertical belt or
 * onto the vertical over or under a device.
 */
export function snapToBelts(P: Project, w: Wall, u: number, z: number, profile: BeltProfile, tol: number): WallUZ {
  const zones = wallZones(P, w, profile), labels: string[] = [];
  let Z = z, U = u, bz = tol, bu = tol, lz = '', lu = '';
  for (const o of zones) {
    if (o.dir === 'h' && u >= o.u0 - tol && u <= o.u1 + tol && Math.abs(z - o.at) <= bz) { bz = Math.abs(z - o.at); Z = o.at; lz = o.label; }
    if (o.dir === 'v' && z >= o.z0 - tol && z <= o.z1 + tol && Math.abs(u - o.at) <= bu) { bu = Math.abs(u - o.at); U = o.at; lu = o.label; }
  }
  for (const l of deviceLines(P, w)) if (Math.abs(u - l.u) <= bu) { bu = Math.abs(u - l.u); U = l.u; lu = 'вертикала на ' + l.d.name; }
  if (lz) labels.push(lz);
  if (lu) labels.push(lu);
  return labels.length ? { u: U, z: Z, label: labels.join(' · ') } : { u: U, z: Z };
}

/** The distance from (x, y) to the face of the nearest wall, m; Infinity without walls. */
export function floorDist(P: Project, x: number, y: number): number {
  let best = Infinity;
  for (const w of P.layout.walls) best = Math.min(best, projWall(w, x, y).d - w.th / 2);
  return best;
}
/**
 * A point in the floor at (x, y): on the line 150 mm from the face of the nearest wall
 * when it is that near the wall or nearer (by `tol`), else on the grid.
 */
export function snapFloor(P: Project, x: number, y: number, tol: number): XY & { label: string } {
  let near: { w: Wall; d: number } | null = null;
  for (const w of P.layout.walls) { const d = projWall(w, x, y).d - w.th / 2; if (!near || d < near.d) near = { w, d }; }
  if (near && near.d <= FLOOR_LINE + tol) {
    const p = projWall(near.w, x, y), n = wallN(near.w), k = sideOf(near.w, x, y) * (near.w.th / 2 + FLOOR_LINE);
    return { x: p.x + n.x * k, y: p.y + n.y * k, label: 'под, 150 mm от стена ' + near.w.name };
  }
  return { x: snapGrid(x), y: snapGrid(y), label: 'под' };
}

/** The nearest wall to (x, y), at any distance. */
function nearestWallAny(P: Project, x: number, y: number): Wall | undefined {
  let best: { w: Wall; d: number } | undefined;
  for (const w of P.layout.walls) { const d = projWall(w, x, y).d; if (!best || d < best.d) best = { w, d }; }
  return best?.w;
}
/** A point on the ceiling after `from`: the run turned to 0, 45 or 90° to the wall nearest `from`, its length on the grid. */
export function snapCeilingAngle(P: Project, from: XY, x: number, y: number): XY {
  const w = nearestWallAny(P, from.x, from.y), a = w ? Math.atan2(w.y2 - w.y1, w.x2 - w.x1) : 0;
  const dx = x - from.x, dy = y - from.y, len = Math.round(Math.hypot(dx, dy) / GRID) * GRID;
  if (!len) return { x: from.x, y: from.y };
  const step = Math.PI / 4, th = a + Math.round((Math.atan2(dy, dx) - a) / step) * step;
  return { x: from.x + Math.cos(th) * len, y: from.y + Math.sin(th) * len };
}

/** „Под тавана | над пода | при Рамката“: the level of a Cable point in the Plan (§9 т. 3), changed with Tab. */
export type CableLevel = 'ceiling' | 'floor' | 'frame';
export const LEVELS: { id: CableLevel; label: string }[] = [
  { id: 'ceiling', label: 'Под тавана' }, { id: 'floor', label: 'Над пода' }, { id: 'frame', label: 'При Рамката' },
];
/**
 * The height of a point on a wall in the Plan: the line of the belt under the ceiling or over
 * the floor by the profile, or at the Рамка: the height of the last point (`lastZ`), that of a Рамка
 * with one гнездо without one. By Наредба № 3 „под тавана“ is the `TOP_BAND` under the ceiling.
 */
export function levelHeight(P: Project, level: CableLevel, lastZ: number | null): number {
  const H = ceilH(P), d = P.settings.beltProfile === 'din' ? 0.3 : TOP_BAND;
  if (level === 'ceiling') return H - d;
  if (level === 'floor') return d;
  return Math.min(lastZ ?? frameTemplate('socket1').z, H);
}
/** Whether a click in a Room (in the Plan, or on the floor in 3D) is on the ceiling or in the floor. */
export function levelSurface(P: Project, level: CableLevel, lastZ: number | null): 'ceiling' | 'floor' {
  if (level !== 'frame') return level;
  return (lastZ ?? 0) < ceilH(P) / 2 ? 'floor' : 'ceiling';
}

/** A point of a Трасе that is on a wall: a point on it, or a device mounted on it. */
export interface OnWall { wall: Wall; t: number; z: number; side: number }
export function onWall(P: Project, p: CablePoint): OnWall | null {
  if (p.kind === 'wall') { const wall = wallById(P, p.wallId); return wall ? { wall, t: p.t, z: Math.min(p.z, ceilH(P)), side: p.side || 1 } : null; }
  if (p.kind === 'device') {
    const d = devById(P, p.deviceId), wall = d?.wallId ? wallById(P, d.wallId) : undefined;
    return d && wall ? { wall, t: d.t!, z: devPos(P, d).z, side: d.side || 1 } : null;
  }
  return null;
}
export const wallPoint = (o: OnWall, t: number, z: number): CablePoint => ({ kind: 'wall', wallId: o.wall.id, t, z, side: o.side });
/** On the line of a belt of its wall, by the Project's profile. */
export function onBeltLine(P: Project, o: OnWall): boolean {
  const u = o.t * wallLen(o.wall);
  return wallZones(P, o.wall, P.settings.beltProfile).some((z) => z.dir === 'h' && Math.abs(o.z - z.at) <= TOL && u >= z.u0 - TOL && u <= z.u1 + TOL);
}
/** The ends of two walls that meet, as t on each; null when they do not meet. */
export function meeting(a: Wall, b: Wall): [number, number] | null {
  for (const [ta, pa] of [[0, { x: a.x1, y: a.y1 }], [1, { x: a.x2, y: a.y2 }]] as const)
    for (const [tb, pb] of [[0, { x: b.x1, y: b.y1 }], [1, { x: b.x2, y: b.y2 }]] as const)
      if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < 0.05) return [ta, tb];
  return null;
}

/**
 * The corner points that go between the last point `a` of a Трасе and the next one `b`
 * (§9 т. 3): up the wall to the ceiling or down it to the floor, round the corner where two
 * walls meet, and, with `sameWall`, the corner that keeps a run along one wall horizontal and
 * vertical. The run stays on the line of a belt when one end is on it.
 */
export function cornerPoints(P: Project, a: CablePoint, b: CablePoint, sameWall: boolean): CablePoint[] {
  const H = ceilH(P), A = onWall(P, a), B = onWall(P, b);
  const zOf = (p: CablePoint) => ptPos(P, p).z;
  const out: CablePoint[] = [];
  if (A && B && A.wall.id === B.wall.id) {
    const L = wallLen(A.wall);
    if (sameWall && Math.abs(A.t - B.t) * L > TOL && Math.abs(A.z - B.z) > TOL) {
      out.push(onBeltLine(P, A) ? wallPoint(A, B.t, A.z) : wallPoint(A, A.t, B.z));
    }
  } else if (A && B) {
    const m = meeting(A.wall, B.wall);
    if (m) {
      const cb = wallPoint(B, m[1], A.z);
      out.push(wallPoint(A, m[0], A.z), cb, ...cornerPoints(P, cb, b, sameWall));
    }
  } else if (A && b.kind !== 'floor' && zOf(b) >= H - CEIL_EPS) {
    if (A.z < H - CEIL_EPS) out.push(wallPoint(A, A.t, H));
  } else if (B && a.kind !== 'floor' && zOf(a) >= H - CEIL_EPS) {
    if (B.z < H - CEIL_EPS) out.push(wallPoint(B, B.t, H));
  } else if (A && b.kind === 'floor') {
    if (A.z > CEIL_EPS) out.push(wallPoint(A, A.t, 0));
  } else if (B && a.kind === 'floor') {
    if (B.z > CEIL_EPS) out.push(wallPoint(B, B.t, 0));
  }
  const same = (p: CablePoint, q: CablePoint) => { const s = ptPos(P, p), r = ptPos(P, q); return Math.hypot(s.x - r.x, s.y - r.y) < 1e-6 && Math.abs(s.z - r.z) < 1e-6; };
  return out.filter((p) => !same(p, a) && !same(p, b));
}

/** The intervals [lo, hi] cover [from, to], with TOL. */
function covers(intervals: [number, number][], from: number, to: number): boolean {
  let at = from;
  for (const [lo, hi] of intervals.sort((p, q) => p[0] - q[0])) { if (lo - TOL > at) break; at = Math.max(at, hi); if (at >= to - TOL) return true; }
  return at >= to - TOL;
}

/**
 * The Проверки of the Трасе of a Cable (§10, Т1–Т4 and К6), each once: Т1 for a run on a wall that is
 * neither horizontal nor vertical, Т2 (Т4 with the profile DIN) for a run on a wall outside the
 * belts, К6 instead when the run is behind an Обшивка, Т3 for a Трасе in the floor farther than 150 mm from the wall. A vertical run over or under
 * a device is allowed along the whole wall, and so is the last stretch to the ceiling or the floor.
 */
export function routeFindings(P: Project, c: Cable): string[] {
  const profile = P.settings.beltProfile, belt = profile === 'din' ? 'Т4' : 'Т2', H = ceilH(P);
  const found = new Set<string>();
  const pts = c.points;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!, b = pts[i]!, A = onWall(P, a), B = onWall(P, b);
    if (A && B && A.wall.id === B.wall.id) {
      const L = wallLen(A.wall), ua = A.t * L, ub = B.t * L, du = Math.abs(ua - ub), dz = Math.abs(A.z - B.z);
      if (du <= TOL && dz <= TOL) continue;
      if (du > TOL && dz > TOL) { found.add('Т1'); continue; }
      const zones = wallZones(P, A.wall, profile);
      let ok: boolean;
      if (dz <= TOL) ok = covers(zones.filter((o) => A.z >= o.z0 - TOL && A.z <= o.z1 + TOL).map((o) => [o.u0, o.u1]), Math.min(ua, ub), Math.max(ua, ub));
      else {
        const edge = 0.15; // the stretch to the ceiling or the floor
        ok = deviceLines(P, A.wall).some((l) => Math.abs(l.u - ua) <= DEVICE_REACH)
          || covers([...zones.filter((o) => ua >= o.u0 - TOL && ua <= o.u1 + TOL).map((o): [number, number] => [o.z0, o.z1]), [0, edge], [H - edge, H]], Math.min(A.z, B.z), Math.max(A.z, B.z));
      }
      // behind an Обшивка the Кабел is in its cavity, not in plaster: only a Предупреждение (§8, К6)
      if (!ok) found.add(sameLining(P, { wallId: A.wall.id, t: A.t, side: A.side }, { wallId: B.wall.id, t: B.t, side: B.side }) ? 'К6' : belt);
    }
    // in the floor: every point, and along a run between two of them
    const fa = a.kind === 'floor' ? a : null, fb = b.kind === 'floor' ? b : null;
    const far = (x: number, y: number) => floorDist(P, x, y) > FLOOR_LINE + TOL;
    if (fa && fb) {
      const n = Math.max(1, Math.ceil(Math.hypot(fb.x - fa.x, fb.y - fa.y) / 0.05));
      for (let k = 0; k <= n; k++) if (far(fa.x + (fb.x - fa.x) * k / n, fa.y + (fb.y - fa.y) * k / n)) { found.add('Т3'); break; }
    } else for (const f of [fa, fb]) if (f && far(f.x, f.y)) found.add('Т3');
  }
  return ['Т1', 'Т2', 'Т3', 'Т4', 'К6'].filter((id) => found.has(id));
}
