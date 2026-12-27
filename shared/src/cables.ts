// Adding, changing and deleting a Кабел, the same by hand and for Claude (spec #140). They change the Project they are given.
import { CABLE_KIND, type Cable, type CablePoint, type CableSegment, type LayingPlace, type Project } from './index.ts';
import { freshId, nextName, retireId } from './ids.ts';
import { sectionColour } from './constants.ts';
import { ptPos, type XYZ } from './geometry.ts';
import { samePoint } from './route.ts';
import { cableSegments, DEFAULT_SEGMENT, newSegments, setSegment } from './segments.ts';
import { resolveValue } from './unresolved.ts';

export interface NewCable {
  points: CablePoint[];
  circuitId: string | null;
  cores: number;
  /** mm² */
  section: number;
  /** the next „Каб7“ without one */
  name?: string;
  /** the Участъци by their place; a missing one is „в мазилка“, in a гофре */
  segments?: readonly CableSegment[];
}

/** Adds a new Кабел at the end. */
export function addCable(P: Project, c: NewCable): Cable {
  const id = freshId(P, 'cableId', 'c'), name = c.name ?? nextName(P, 'cable', 'Каб');
  const cable: Cable = {
    id, name, kind: CABLE_KIND, cores: c.cores, section: c.section,
    segments: newSegments(c.points).map((d, i) => c.segments?.[i] ?? d), color: sectionColour(c.section), circuitId: c.circuitId, points: c.points,
  };
  P.cables.push(cable);
  return cable;
}

export interface CableChange {
  /** the whole new Трасе; the Участъци follow it (`segmentsAlong`) */
  points?: CablePoint[];
  /** null leaves it without a Верига */
  circuitId?: string | null;
  cores?: number;
  /** mm²; the colour follows it, unless set by hand */
  section?: number;
  /** of every Участък */
  place?: LayingPlace;
  /** of every Участък */
  conduit?: boolean;
}

/** Changes the Кабел. What is not named stays; a сечение or a брой Жила that is given is no longer a Нерешена стойност. */
export function changeCable(P: Project, c: Cable, x: CableChange): void {
  if (x.points) { c.segments = segmentsAlong(P, c, x.points); c.points = x.points; }
  if (x.circuitId !== undefined) c.circuitId = x.circuitId;
  if (x.cores !== undefined) resolveValue(P, { owner: 'cable', id: c.id, field: 'cores' }, x.cores);
  if (x.section !== undefined) resolveValue(P, { owner: 'cable', id: c.id, field: 'section' }, x.section);
  const laid = { ...(x.place === undefined ? {} : { place: x.place }), ...(x.conduit === undefined ? {} : { conduit: x.conduit }) };
  if (Object.keys(laid).length) cableSegments(c).forEach((_, i) => setSegment(c, i, laid));
}

/**
 * The Участъци of the Кабел along a new Трасе. One between the same two points stays as it is. A new one is laid
 * as the nearest of the old ones, without its Пробив: that was through what the old one crossed.
 */
export function segmentsAlong(P: Project, c: Cable, points: readonly CablePoint[]): CableSegment[] {
  const old = cableSegments(c).map((s, i) => ({ s, a: c.points[i]!, b: c.points[i + 1]!, from: ptPos(P, c.points[i]!), to: ptPos(P, c.points[i + 1]!) }));
  return points.slice(1).map((b, i) => {
    const a = points[i]!, same = old.find((o) => (samePoint(P, o.a, a) && samePoint(P, o.b, b)) || (samePoint(P, o.a, b) && samePoint(P, o.b, a)));
    if (same) return { ...same.s };
    const p = ptPos(P, a), q = ptPos(P, b), mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 };
    const near = old.map((o) => ({ s: o.s, d: toSegment(mid, o.from, o.to) })).sort((m, n) => m.d - n.d)[0];
    const { drill: _, ...laid } = near?.s ?? DEFAULT_SEGMENT;
    return laid;
  });
}
/** How far `p` is from the segment between `a` and `b`, m. */
function toSegment(p: XYZ, a: XYZ, b: XYZ): number {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z }, L2 = d.x ** 2 + d.y ** 2 + d.z ** 2;
  const k = L2 ? Math.min(1, Math.max(0, ((p.x - a.x) * d.x + (p.y - a.y) * d.y + (p.z - a.z) * d.z) / L2)) : 0;
  return Math.hypot(p.x - a.x - k * d.x, p.y - a.y - k * d.y, p.z - a.z - k * d.z);
}

/** Deletes the Кабел. No later one gets its id, or a Прието отклонение of it would pass on to that one. */
export function removeCable(P: Project, id: string): void {
  P.cables = P.cables.filter((c) => c.id !== id);
  retireId(P, 'cableId', 'c', id);
}
