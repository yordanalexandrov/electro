// The участъци of a Кабел in a cavity (spec #27, §5.2): in an Окачен таван or behind an Обшивка,
// worked out from the Конструкция, and the Проверки of the cavities К4 and К5 (К6 is with the
// belts, in belts.ts). Pure functions of the Project.
//
// Whether a участък is in a cavity is worked out from the Конструкция and is not kept. What is kept
// is the choice in a cavity with insulation: `place` „insulation“ (в изолацията) or „cavity“ (над нея).
import type { Cable, CablePoint, CableSegment, Ceiling, Device, LayingPlace, Lining, Project } from '@electro/shared';
import { cableSegments } from './segments.ts';
import { CEIL_EPS, TYPES } from './constants.ts';
import { liningAt, overlappingCeilings, type OnFace } from './cavity.ts';
import { ceilingAt, devById, devPos, ptPos, wallById, wallOff, type XY } from './geometry.ts';
import type { Finding } from './validate.ts';

/** The cavity a участък runs in: of an Окачен таван or of an Обшивка. */
export type Cavity = { kind: 'ceiling'; ceiling: Ceiling } | { kind: 'lining'; lining: Lining };

/** Where a point of a Трасе is on the face of a wall: a point there, or a device mounted on it. */
function onWall(P: Project, p: CablePoint): OnFace | null {
  if (p.kind === 'wall') return wallById(P, p.wallId) ? { wallId: p.wallId, t: p.t, side: p.side || 1 } : null;
  if (p.kind === 'device') { const d = devById(P, p.deviceId); return d?.wallId && d.t != null ? { wallId: d.wallId, t: d.t, side: d.side || 1 } : null; }
  return null;
}
/** The plan point just in front of a place on the face of a wall: where the ceiling over it is looked up. */
function inFront(P: Project, o: OnFace): XY | null {
  const w = wallById(P, o.wallId); return w ? wallOff(w, o.t, o.side, 0.05) : null;
}
/** Where a point of a Трасе is: its plan point (in front of the face for a point on a wall), its height and its place on a wall. */
function located(P: Project, p: CablePoint): { at: XY; z: number; wall: OnFace | null } {
  const q = ptPos(P, p), wall = onWall(P, p);
  return { at: (wall && inFront(P, wall)) ?? q, z: q.z, wall };
}
/** How far apart the points along a участък are looked at, m. */
const STEP = 0.05;
/**
 * The cavity of участък `i` of a Кабел, from point i to point i + 1, or null when it is in no cavity.
 * A участък is in a cavity when any part of it is (§5.2: I_Z goes by the worse place): up in an
 * Окачен таван (over its gypsum board, on the ceiling or on a wall), or on the face of a wall behind an
 * Обшивка. Of several cavities, one with вата comes before one without.
 */
export function segmentCavity(P: Project, c: Cable, i: number): Cavity | null {
  const a = c.points[i], b = c.points[i + 1]; if (!a || !b) return null;
  const A = located(P, a), B = located(P, b), found: Cavity[] = [];
  const seen = (cv: Cavity) => { const o = cv.kind === 'ceiling' ? cv.ceiling : cv.lining; if (!found.some((f) => (f.kind === 'ceiling' ? f.ceiling : f.lining) === o)) found.push(cv); };
  const sameFace = A.wall && B.wall && A.wall.wallId === B.wall.wallId && Math.sign(A.wall.side) === Math.sign(B.wall.side);
  const n = Math.max(1, Math.ceil(Math.hypot(B.at.x - A.at.x, B.at.y - A.at.y, B.z - A.z) / STEP));
  for (let k = 0; k <= n; k++) {
    const f = k / n, x = A.at.x + (B.at.x - A.at.x) * f, y = A.at.y + (B.at.y - A.at.y) * f, z = A.z + (B.z - A.z) * f;
    const ceiling = a.kind === 'floor' || b.kind === 'floor' ? undefined : ceilingAt(P, x, y);
    if (ceiling && z >= ceiling.h - CEIL_EPS) seen({ kind: 'ceiling', ceiling });
    if (sameFace) { const lining = liningAt(P, A.wall!.wallId, A.wall!.side, A.wall!.t + (B.wall!.t - A.wall!.t) * f); if (lining) seen({ kind: 'lining', lining }); }
  }
  return found.find(insulated) ?? found[0] ?? null;
}
/** Whether a cavity has insulation (вата). */
export const insulated = (cv: Cavity): boolean => (cv.kind === 'ceiling' ? cv.ceiling.insulation : cv.lining.insulation);
/**
 * Where a участък is laid, as the Начин на полагане reads it (§5.2), from where it is (`cv`) and what is
 * kept (`place`). In a cavity without insulation it is „cavity“; with insulation it is „insulation“ (the
 * default, the worse case) unless „над изолацията“ (`place` „cavity“) was chosen. Out of a cavity it is
 * what is kept, „в мазилка“ or „открито“; a „cavity“ or „insulation“ kept there is „в мазилка“.
 */
export function effectivePlace(cv: Cavity | null, place: LayingPlace): LayingPlace {
  if (cv) return insulated(cv) && place !== 'cavity' ? 'insulation' : 'cavity';
  return place === 'surface' ? 'surface' : 'plaster';
}
/** The участъци of a Кабел with their place as the Начин на полагане reads it (`effectivePlace`). */
export function effectiveSegments(P: Project, c: Cable): CableSegment[] {
  return cableSegments(c).map((s, i) => ({ ...s, place: effectivePlace(segmentCavity(P, c, i), s.place) }));
}

/**
 * The cavity a кутия is in: on the ceiling over an Окачен таван, on a wall above the Окачен таван in
 * front of it, or on the face of a wall behind an Обшивка.
 */
export function boxInCavity(P: Project, d: Device): Cavity | null {
  if (d.type !== 'box') return null;
  if (d.wallId) {
    if (d.t == null) return null;
    const o = { wallId: d.wallId, t: d.t, side: d.side || 1 }, lining = liningAt(P, o.wallId, o.side, o.t);
    if (lining) return { kind: 'lining', lining };
    const f = inFront(P, o), ceiling = f && ceilingAt(P, f.x, f.y);
    return ceiling && devPos(P, d).z > ceiling.h + CEIL_EPS ? { kind: 'ceiling', ceiling } : null;
  }
  if (d.x == null || d.y == null) return null;
  const ceiling = ceilingAt(P, d.x, d.y);
  return ceiling ? { kind: 'ceiling', ceiling } : null;
}

/** К4 for each of the Окачени тавани that overlap, and К5 for each кутия in a cavity without „с ревизионен отвор“. */
export function cavityFindings(P: Project): Finding[] {
  const out: Finding[] = [];
  const overlap = overlappingCeilings(P);
  for (const c of P.ceilings) if (overlap.has(c.id)) out.push({ check: 'К4', sel: { kind: 'ceiling', id: c.id }, name: 'Окачен таван ' + c.name });
  for (const d of P.devices) {
    if (d.type === 'box' && !d.access && boxInCavity(P, d)) out.push({ check: 'К5', sel: { kind: 'device', id: d.id }, name: `${TYPES[d.type].label} ${d.name}` });
  }
  return out;
}
