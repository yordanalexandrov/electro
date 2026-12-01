// Участъци от Кабел (spec #27, §5.2): `segments[i]` of a Cable is between its points i and i + 1.
// These keep the Участъци in step with the points when the points change.
import type { Cable, CablePoint, CableSegment } from '@electro/shared';

/** A Участък nobody has set: „в мазилка“, in a тръба (§5.2). */
export const DEFAULT_SEGMENT: CableSegment = { place: 'plaster', conduit: true };

/** The Участъци of the Cable, one between every two points: a missing one is the default, those past the last point are left out. */
export function cableSegments(c: Cable): CableSegment[] {
  return Array.from({ length: Math.max(0, c.points.length - 1) }, (_, i) => c.segments[i] ?? { ...DEFAULT_SEGMENT });
}

/** Changes the Участък `i` of the Cable, filling the ones before it. */
export function setSegment(c: Cable, i: number, patch: Partial<CableSegment>): void {
  const segs = cableSegments(c);
  if (!segs[i]) return;
  segs[i] = { ...segs[i], ...patch };
  c.segments = segs;
}

/** Turns the Cable over: its points and its Участъци. */
export function reversePoints(c: Cable): void {
  c.segments = cableSegments(c).reverse();
  c.points.reverse();
}

/**
 * Keeps only the points of the Cable that `keep` says. When an inner point goes, the Участък before it
 * runs on to the next point; when an end goes, so does its Участък.
 */
export function dropPoints(c: Cable, keep: (p: CablePoint) => boolean): void {
  const segs = cableSegments(c), points: CablePoint[] = [], out: CableSegment[] = [];
  // the Участък that started at the last kept point
  let from: CableSegment | undefined;
  c.points.forEach((p, i) => {
    if (!keep(p)) return;
    if (points.length) out.push(from ?? { ...DEFAULT_SEGMENT });
    points.push(p);
    from = segs[i];
  });
  c.points = points; c.segments = out;
}

/** The Участъци of a new Cable along `points`: every one the default. */
export const newSegments = (points: readonly CablePoint[]): CableSegment[] => points.slice(1).map(() => ({ ...DEFAULT_SEGMENT }));
