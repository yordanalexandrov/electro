// Избор при препятствие (spec #27, §9 т. 4–6): where a участък of a Трасе crosses a Греда, a Колона,
// a стоманобетонна стена or a Забранена зона, the ways it may go there (with what each adds to the
// Кабел), and the Проверки of these crossings: К1, К2, К3 and К7. Pure functions of the Project, but for
// `releaseHole` and `releaseGoneHoles`, which change the Кабели through an Отвор that is gone.
//
// A участък crosses an obstacle when it goes through it, not when it runs on its surface:
// - a Греда: a run on the ceiling that crosses the Греда itself (as `beamDetours` has it). By default the
//   Кабел follows its surface (§8 т. 6); with a Пробив it goes straight through (К1).
// - a Колона: a run whose line in the plan goes through the Колона, from face to face (К1).
// - a стоманобетонна стена: a run from one face of the wall to the other, outside a door (К2).
// - a Забранена зона: a run through it on its own surface, the face of a wall, the ceiling or the
//   floor, out of a cavity (К3). In a cavity the Кабел passes in front of it.
// A участък that ends in an Отвор goes through the host of that Отвор, so it does not cross it.
import { HOLE_FILL, num, OUTER_DIA_SOURCE, outerDia, type Cable, type CablePoint, type CableSegment, type Derived, type Device, type Hole, type Project, type Wall } from './index.ts';
import { CEIL_EPS, TYPES } from './constants.ts';
import { liningAt } from './cavity.ts';
import { cableLength, ceilingAt, ceilH, cutPath, devById, holeById, isCeil, isNiche, isStrip, ptPos, sideRaw, stripLine, wallById, wallLen, wallOff, type XY, type XYZ } from './geometry.ts';
import { cableSegments, DEFAULT_SEGMENT } from './segments.ts';
import { beamDetours, columnCorners, holePos } from './structure.ts';
import type { Finding } from './validate.ts';

/** A Трасе: a Кабел, or one being drawn, with its Участъци (`segments[i]` between points i and i + 1). */
export interface Route { name: string; points: CablePoint[]; segments: CableSegment[] }

export type ObstacleKind = 'beam' | 'column' | 'wall' | 'zone';
/** An obstacle a участък crosses: where (`at`, and `s` along the участък, 0..1). */
export interface Crossing {
  kind: ObstacleKind; id: string; s: number; at: XYZ;
  /** the part of the участък inside a Забранена зона, along it (0..1) */
  span?: [number, number];
}

/** The diameter of a new Пробив, mm. */
export const DRILL_DIA = 25;
/** How far a detour keeps from a Колона or a Забранена зона, m. */
export const MARGIN = 0.05;
/** How much of a участък has to be inside a Колона or a зона to cross it, m. */
export const INSIDE = 0.01;

const lerp = (a: XYZ, b: XYZ, s: number): XYZ => ({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, z: a.z + (b.z - a.z) * s });

/** A point of a Трасе on the face of a wall: its own, or its device's. */
export interface OnFace { wall: Wall; t: number; side: 1 | -1 }
export function onFace(P: Project, p: CablePoint): OnFace | null {
  const at = p.kind === 'wall' ? { wallId: p.wallId, t: p.t, side: p.side } : p.kind === 'device' ? devById(P, p.deviceId) : undefined;
  const wall = at?.wallId ? wallById(P, at.wallId) : undefined;
  return wall && at!.t != null ? { wall, t: at!.t, side: (at!.side ?? 1) < 0 ? -1 : 1 } : null;
}
/** Where a point of a Трасе is: in the plan on the face of its wall (on the axis of an Отвор), and its height. */
export function facePos(P: Project, p: CablePoint): XYZ {
  const q = ptPos(P, p), f = onFace(P, p);
  return f ? { ...wallOff(f.wall, f.t, f.side, 0), z: q.z } : q;
}
/** The host of an Отвор a point is in. */
const holeHost = (P: Project, p: CablePoint): string | undefined => (p.kind === 'hole' ? holeById(P, p.holeId)?.hostId : undefined);

/** Which surface a участък runs on: the ceiling, the floor, one face of one wall, or none of them. */
type Level = { on: 'ceiling' } | { on: 'floor' } | { on: 'face'; wall: Wall; side: 1 | -1 } | { on: 'other' };
function levelOf(P: Project, a: CablePoint, b: CablePoint): Level {
  const za = ptPos(P, a).z, zb = ptPos(P, b).z;
  if (a.kind !== 'hole' && b.kind !== 'hole' && isCeil(P, za) && isCeil(P, zb)) return { on: 'ceiling' };
  const fa = onFace(P, a), fb = onFace(P, b);
  if (fa && fb && fa.wall.id === fb.wall.id && fa.side === fb.side) return { on: 'face', wall: fa.wall, side: fa.side };
  if (a.kind !== 'hole' && b.kind !== 'hole' && za <= CEIL_EPS && zb <= CEIL_EPS) return { on: 'floor' };
  return { on: 'other' };
}

/** The part of a→b inside the box [x0, x1] × [y0, y1] (Liang–Barsky), as [s0, s1] along it; null when none. */
export function clipBox(a: XY, b: XY, x0: number, y0: number, x1: number, y1: number): [number, number] | null {
  let s0 = 0, s1 = 1; const dx = b.x - a.x, dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (Math.abs(p) < 1e-12) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) { if (r > s1) return null; s0 = Math.max(s0, r); } else { if (r < s0) return null; s1 = Math.min(s1, r); }
  }
  return s1 > s0 ? [s0, s1] : null;
}
/** The part of a→b inside a Колона, or the box of a Греда, in its own frame, grown by `grow` on every side (a little less than nothing, so that its faces do not count). */
export function clipColumn(c: { x: number; y: number; a: number; w: number; d: number }, a: XY, b: XY, grow: number): [number, number] | null {
  const ca = Math.cos(c.a), sa = Math.sin(c.a);
  const local = (p: XY): XY => ({ x: (p.x - c.x) * ca + (p.y - c.y) * sa, y: -(p.x - c.x) * sa + (p.y - c.y) * ca });
  const u = c.w / 2 + grow, v = c.d / 2 + grow;
  return clipBox(local(a), local(b), -u, -v, u, v);
}
/** (u, z) on the face of a wall: u along the wall from its start, m. */
interface UZ { u: number; z: number }

/** The Забранени зони a участък runs through, as the part of it inside each, on its own surface. */
function zoneClips(P: Project, a: CablePoint, b: CablePoint, lv: Level): { id: string; clip: [number, number] }[] {
  const out: { id: string; clip: [number, number] }[] = [];
  const A = facePos(P, a), B = facePos(P, b), g = -0.001;
  for (const z of P.zones) {
    let clip: [number, number] | null = null;
    if (z.on === 'wall') {
      if (lv.on !== 'face' || lv.wall.id !== z.wallId || lv.side !== z.side) continue;
      const L = wallLen(lv.wall), fa = onFace(P, a)!, fb = onFace(P, b)!;
      clip = clipBox({ x: fa.t * L, y: A.z }, { x: fb.t * L, y: B.z }, Math.min(z.t1, z.t2) * L - g, z.z1 - g, Math.max(z.t1, z.t2) * L + g, z.z2 + g);
    } else {
      if (lv.on !== z.on) continue;
      clip = clipBox(A, B, Math.min(z.x1, z.x2) - g, Math.min(z.y1, z.y2) - g, Math.max(z.x1, z.x2) + g, Math.max(z.y1, z.y2) + g);
    }
    if (clip && (clip[1] - clip[0]) * segLen(P, a, b, lv) > INSIDE) out.push({ id: z.id, clip });
  }
  return out;
}
/** The length of a участък on its surface: in (u, z) on a wall, else in the plan. */
function segLen(P: Project, a: CablePoint, b: CablePoint, lv: Level): number {
  const A = facePos(P, a), B = facePos(P, b);
  return lv.on === 'face' ? Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z) : Math.hypot(B.x - A.x, B.y - A.y);
}

/**
 * Where a run from a to b goes through a wall, from one face to the other: `s` along it and `t` along
 * the wall. Null when it does not, or when it goes through a door there (at the height of the opening).
 */
function throughWall(P: Project, w: Wall, A: XYZ, B: XYZ): { s: number; t: number } | null {
  const half = w.th / 2 - 1e-3, sa = sideRaw(w, A.x, A.y), sb = sideRaw(w, B.x, B.y);
  if (!((sa >= half && sb <= -half) || (sa <= -half && sb >= half))) return null;
  const s = sa / (sa - sb), x = A.x + (B.x - A.x) * s, y = A.y + (B.y - A.y) * s, z = A.z + (B.z - A.z) * s;
  const L = wallLen(w); if (!L) return null;
  const t = ((x - w.x1) * (w.x2 - w.x1) + (y - w.y1) * (w.y2 - w.y1)) / (L * L);
  if (t < 0 || t > 1) return null;
  const inDoor = P.layout.doors.some((d) => d.wallId === w.id && Math.abs((t - d.t) * L) < d.w / 2 && z >= d.z - CEIL_EPS && z <= d.z + d.h + CEIL_EPS);
  return inDoor ? null : { s, t };
}

/** The obstacles участък `i` of the Трасе crosses, in order along it (§9 т. 4). */
export function segmentCrossings(P: Project, r: Pick<Route, 'points'>, i: number): Crossing[] {
  const a = r.points[i], b = r.points[i + 1]; if (!a || !b) return [];
  const out: Crossing[] = [], lv = levelOf(P, a, b), skip = new Set([holeHost(P, a), holeHost(P, b)].filter((x): x is string => !!x));
  const A = facePos(P, a), B = facePos(P, b);
  if (lv.on === 'ceiling') {
    const pa = ptPos(P, a), pb = ptPos(P, b);
    for (const d of beamDetours(P, pa, pb)) if (!skip.has(d.beam.id)) out.push({ kind: 'beam', id: d.beam.id, s: d.s, at: lerp(pa, pb, d.s) });
  }
  // a run along one face of a wall goes over the surface of a Колона there, in the plaster (§8 т. 6)
  const fa = onFace(P, a), fb = onFace(P, b), alongFace = !!fa && !!fb && fa.wall.id === fb.wall.id && fa.side === fb.side;
  for (const c of P.columns) {
    if (skip.has(c.id) || alongFace) continue;
    const clip = clipColumn(c, A, B, -0.001);
    if (clip && (clip[1] - clip[0]) * Math.hypot(B.x - A.x, B.y - A.y) > INSIDE) out.push({ kind: 'column', id: c.id, s: (clip[0] + clip[1]) / 2, at: lerp(A, B, (clip[0] + clip[1]) / 2) });
  }
  for (const w of P.layout.walls) {
    if (w.material !== 'concrete' || skip.has(w.id)) continue;
    const x = throughWall(P, w, A, B); if (x) out.push({ kind: 'wall', id: w.id, s: x.s, at: lerp(A, B, x.s) });
  }
  for (const z of zoneClips(P, a, b, lv)) { const s = (z.clip[0] + z.clip[1]) / 2; out.push({ kind: 'zone', id: z.id, s, at: lerp(A, B, s), span: z.clip }); }
  return out.sort((p, q) => p.s - q.s);
}

/**
 * Where a участък goes through a стена from тухла or гипсокартон (§9 т. 4): there is nothing to choose,
 * the Кабел passes, and the point is marked in the Plan.
 */
export function partitionCrossings(P: Project, a: CablePoint, b: CablePoint): XY[] {
  const A = facePos(P, a), B = facePos(P, b), skip = holeHost(P, a) ?? holeHost(P, b);
  return P.layout.walls.filter((w) => w.material !== 'concrete' && w.id !== skip).flatMap((w) => {
    const x = throughWall(P, w, A, B); return x ? [{ x: A.x + (B.x - A.x) * x.s, y: A.y + (B.y - A.y) * x.s }] : [];
  });
}

/** Whether a участък is in the cavity of an Окачен таван or an Обшивка: there it passes in front of a Забранена зона. */
/**
 * Whether there is a cavity in front of a Забранена зона where the участък crosses it, all along that
 * part: an Обшивка on that face of the wall, or an Окачен таван under a зона on the ceiling. A Кабел
 * there runs in the cavity, in front of the зона (§5, К3 does not apply).
 */
function cavityInFront(P: Project, r: Pick<Route, 'points'>, i: number, c: Crossing): boolean {
  const z = P.zones.find((o) => o.id === c.id), a = r.points[i]!, b = r.points[i + 1]!, [s0, s1] = c.span ?? [c.s, c.s];
  if (!z || z.on === 'floor') return false;
  const at = Array.from({ length: 5 }, (_, k) => s0 + (s1 - s0) * k / 4);
  if (z.on === 'wall') {
    const fa = onFace(P, a), fb = onFace(P, b);
    return !!fa && !!fb && at.every((s) => !!liningAt(P, z.wallId, z.side, fa.t + (fb.t - fa.t) * s));
  }
  const A = facePos(P, a), B = facePos(P, b);
  return at.every((s) => { const q = lerp(A, B, s), ceiling = ceilingAt(P, q.x, q.y); return !!ceiling && q.z >= ceiling.h - CEIL_EPS; });
}

/**
 * The Проверка a crossing breaks, or null (§10): К1 through a Колона, or through a Греда with a Пробив;
 * К2 through a стоманобетонна стена; К3 through a Забранена зона out of a cavity.
 */
export function crossingCheck(P: Project, r: Pick<Route, 'points' | 'segments'>, i: number, c: Crossing): 'К1' | 'К2' | 'К3' | null {
  if (c.kind === 'beam') return r.segments[i]?.drill?.[c.id] ? 'К1' : null;
  if (c.kind === 'column') return 'К1';
  if (c.kind === 'wall') return 'К2';
  return cavityInFront(P, r, i, c) ? null : 'К3';
}
/** Every crossing of a Трасе that breaks a Проверка, in order: what „Поправи“ goes through (§9 т. 5). */
export function routeProblems(P: Project, r: Pick<Route, 'points' | 'segments'>): { i: number; crossing: Crossing; check: string }[] {
  return r.points.slice(1).flatMap((_, i) => segmentCrossings(P, r, i).flatMap((crossing) => {
    const check = crossingCheck(P, r, i, crossing); return check ? [{ i, crossing, check }] : [];
  }));
}

/** The name of an obstacle: „Греда Г1“. */
export function obstacleName(P: Project, c: Pick<Crossing, 'kind' | 'id'>): string {
  if (c.kind === 'beam') return 'Греда ' + (P.beams.find((o) => o.id === c.id)?.name ?? '?');
  if (c.kind === 'column') return 'Колона ' + (P.columns.find((o) => o.id === c.id)?.name ?? '?');
  if (c.kind === 'wall') return 'стоманобетонна стена ' + (wallById(P, c.id)?.name ?? '?');
  return 'Забранена зона ' + (P.zones.find((o) => o.id === c.id)?.name ?? '?');
}
/** What the card at a crossing says: „Кабелът пресича Греда Г1“. */
export function crossingTitle(P: Project, c: Crossing): string {
  const z = c.kind === 'zone' ? P.zones.find((o) => o.id === c.id) : undefined;
  return 'Кабелът пресича ' + obstacleName(P, c) + (z?.reason.trim() ? ` (${z.reason.trim()})` : '');
}

// варианти

/** A way a участък may go at a crossing: the points it goes through, and a Пробив, with the metres it adds. */
export interface Variant {
  label: string;
  /** the Проверка it breaks: the card shows it in red with its code */
  check?: 'К1' | 'К2' | 'К3';
  /** points put between the ends of the участък */
  insert: CablePoint[];
  /** the Пробив it marks through the obstacle, mm; undefined takes the one through it off */
  drill?: number;
  /** what it adds to the Кабел, against going straight through, m */
  extra: number;
  /** the length of the whole Кабел with it, m */
  total: number;
}

/**
 * The Трасе with участък `i` going as `v` says at the obstacle `id`: its points put in, each new участък
 * laid as it was, and a Пробив through that obstacle set or taken off. The Пробиви through other
 * obstacles stay as they were.
 */
export function applyVariant(r: Route, i: number, id: string, v: Pick<Variant, 'insert' | 'drill'>): Route {
  const segs = cableSegments({ points: r.points, segments: r.segments } as Cable);
  const { drill: was, ...laid } = segs[i] ?? DEFAULT_SEGMENT;
  const { [id]: _, ...others } = was ?? {};
  const drill = v.drill ? { ...others, [id]: v.drill } : others;
  const pieces = Array.from({ length: v.insert.length + 1 }, () => (Object.keys(drill).length ? { ...laid, drill: { ...drill } } : { ...laid }));
  return {
    name: r.name,
    points: [...r.points.slice(0, i + 1), ...v.insert, ...r.points.slice(i + 1)],
    segments: [...segs.slice(0, i), ...pieces, ...segs.slice(i + 1)],
  };
}

/** A point of the surface a участък runs on, from a point of its plan (the ceiling, the floor) or of a face (u, z). */
type Surface = { on: 'ceiling' | 'floor' } | { on: 'face'; wall: Wall; side: 1 | -1 };
function surfacePoint(s: Surface, p: XY): CablePoint {
  if (s.on === 'face') return { kind: 'wall', wallId: s.wall.id, t: p.x / wallLen(s.wall), z: p.y, side: s.side };
  return { kind: s.on, x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 };
}

/**
 * The two ways round a convex polygon from a to b, each as the points it goes through: where the line
 * goes in, the corners on one side, and where it comes out. Null when a or b is inside the polygon.
 */
export function around(poly: XY[], a: XY, b: XY): [XY[], XY[]] | null {
  const n = poly.length, d = { x: b.x - a.x, y: b.y - a.y };
  // Cyrus–Beck: the polygon is convex, its corners in either order
  const area = poly.reduce((s, p, k) => { const q = poly[(k + 1) % n]!; return s + p.x * q.y - q.x * p.y; }, 0), turn = area > 0 ? 1 : -1;
  let sIn = 0, sOut = 1, eIn = -1, eOut = -1;
  for (let k = 0; k < n; k++) {
    const p = poly[k]!, q = poly[(k + 1) % n]!;
    const nx = (q.y - p.y) * turn, ny = -(q.x - p.x) * turn; // outward normal
    const num0 = nx * (a.x - p.x) + ny * (a.y - p.y), den = nx * d.x + ny * d.y;
    if (Math.abs(den) < 1e-12) { if (num0 > 0) return null; continue; }
    const s = -num0 / den;
    if (den < 0) { if (s > sIn) { sIn = s; eIn = k; } } else if (s < sOut) { sOut = s; eOut = k; }
  }
  if (sIn >= sOut || eIn < 0 || eOut < 0 || sIn <= 0 || sOut >= 1) return null;
  const at = (s: number): XY => ({ x: a.x + d.x * s, y: a.y + d.y * s }), E = at(sIn), X = at(sOut);
  const fwd: XY[] = [], back: XY[] = [];
  for (let k = (eIn + 1) % n; ; k = (k + 1) % n) { fwd.push(poly[k]!); if (k === eOut) break; }
  for (let k = eIn; ; k = (k - 1 + n) % n) { back.push(poly[k]!); if (k === (eOut + 1) % n) break; }
  return [[E, ...fwd, X], [E, ...back, X]];
}
/** Which side of the way from a to b a point is, in the plan (y down): −1 left, 1 right. */
const sideOfWay = (a: XY, b: XY, p: XY): -1 | 1 => ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0 ? -1 : 1);

/** The number of walls a polyline goes through, of any material: a detour may not go through a new one. */
function wallsCrossed(P: Project, pts: XYZ[]): number {
  let n = 0;
  for (let k = 1; k < pts.length; k++) for (const w of P.layout.walls) if (throughWall(P, w, pts[k - 1]!, pts[k]!)) n++;
  return n;
}

/**
 * The ways участък `i` of the Трасе may go at crossing `c` (§9 т. 4), each with what it adds to the
 * Кабел and the length of the whole Кабел with it:
 * - Греда: обход по повърхността ѝ · през най-близкия Отвор · Пробив (К1);
 * - Колона: обход отляво или отдясно (по тавана или пода) · през Отвор · Пробив (К1);
 * - стоманобетонна стена: през Отвор · обход през врата · Пробив (К2);
 * - Забранена зона: обход по контура с прави участъци · в кухина „мини пред нея“ · направо през зоната (К3).
 */
export function crossingVariants(P: Project, r: Route, i: number, c: Crossing): Variant[] {
  const a = r.points[i]!, b = r.points[i + 1]!, lv = levelOf(P, a, b);
  const straight = cableLength(P, applyVariant(r, i, c.id, { insert: [], drill: DRILL_DIA })).value;
  const out: Variant[] = [];
  const A = facePos(P, a), B = facePos(P, b), walls = wallsCrossed(P, [A, B]);
  const add = (label: string, insert: CablePoint[], drill?: number, check?: Variant['check']) => {
    // a way round may not go through a wall the участък did not: not by an Отвор, a door or a detour
    if (insert.length && wallsCrossed(P, [A, ...insert.map((p) => facePos(P, p)), B]) > walls) return;
    const total = cableLength(P, applyVariant(r, i, c.id, { insert, drill })).value;
    out.push({ label, insert, ...(drill ? { drill } : {}), ...(check ? { check } : {}), extra: Math.max(0, total - straight), total });
  };
  const nearestHole = (): Hole | undefined => P.holes.filter((o) => o.hostId === c.id)
    .map((o) => ({ o, d: Math.hypot(holePos(P, o).x - c.at.x, holePos(P, o).y - c.at.y, holePos(P, o).z - c.at.z) })).sort((p, q) => p.d - q.d)[0]?.o;
  const viaHole = () => { const o = nearestHole(); if (o) add(`през ${o.status === 'permitted' ? 'разрешения ' : ''}Отвор ${o.name} (Ø ${num(o.dia * 1000, 0)} мм)`, [{ kind: 'hole', holeId: o.id }]); };
  /** The detours round a polygon of the surface; on a wall face only those that stay on it. */
  const detours = (s: Surface, poly: XY[], from: XY, to: XY, name: (p: XY) => string) => {
    const ways = around(poly, from, to); if (!ways) return;
    // left before right, over before under
    const order = (w: XY[]) => ['обход отляво', 'обход отгоре'].includes(name(w[1]!)) ? 0 : 1;
    for (const way of [...ways].sort((p, q) => order(p) - order(q))) {
      const insert = way.map((p) => surfacePoint(s, p));
      if (s.on === 'face') { const L = wallLen(s.wall), H = ceilH(P); if (way.some((p) => p.x < -1e-6 || p.x > L + 1e-6 || p.y < -1e-6 || p.y > H + 1e-6)) continue; }
      add(name(way[1]!), insert);
    }
  };
  if (c.kind === 'beam') {
    add('обход по повърхността ѝ (страна, дъно, страна)', []);
    viaHole();
    add('Пробив', [], DRILL_DIA, 'К1');
  } else if (c.kind === 'column') {
    const col = P.columns.find((o) => o.id === c.id)!;
    if (lv.on === 'ceiling' || lv.on === 'floor') {
      const ca = Math.cos(col.a), sa = Math.sin(col.a), u = col.w / 2 + MARGIN, v = col.d / 2 + MARGIN;
      const poly = [[-u, -v], [u, -v], [u, v], [-u, v]].map(([x, y]) => ({ x: col.x + x! * ca - y! * sa, y: col.y + x! * sa + y! * ca }));
      detours({ on: lv.on }, poly, A, B, (p) => (sideOfWay(A, B, p) < 0 ? 'обход отляво' : 'обход отдясно'));
    }
    viaHole();
    add('Пробив', [], DRILL_DIA, 'К1');
  } else if (c.kind === 'wall') {
    viaHole();
    const w = wallById(P, c.id)!, door = doorDetour(P, w, c, A, B);
    if (door) add(`обход през врата (до страницата ѝ)`, door);
    add('Пробив', [], DRILL_DIA, 'К2');
  } else {
    const z = P.zones.find((o) => o.id === c.id)!;
    if (z.on === 'wall' && lv.on === 'face') {
      const L = wallLen(lv.wall), fa = onFace(P, a)!, fb = onFace(P, b)!, ua = fa.t * L, ub = fb.t * L;
      const u0 = Math.min(z.t1, z.t2) * L - MARGIN, u1 = Math.max(z.t1, z.t2) * L + MARGIN, z0 = z.z1 - MARGIN, z1 = z.z2 + MARGIN;
      const flip = lv.side < 0, level = Math.abs(B.z - A.z) <= Math.abs(ub - ua);
      detours(lv, [{ x: u0, y: z0 }, { x: u1, y: z0 }, { x: u1, y: z1 }, { x: u0, y: z1 }], { x: ua, y: A.z }, { x: ub, y: B.z },
        (p) => (level ? (p.y > Math.max(A.z, B.z) ? 'обход отгоре' : 'обход отдолу') : ((p.x < Math.min(ua, ub)) !== flip ? 'обход отляво' : 'обход отдясно')));
    } else if (z.on !== 'wall' && (lv.on === 'ceiling' || lv.on === 'floor')) {
      const x0 = Math.min(z.x1, z.x2) - MARGIN, x1 = Math.max(z.x1, z.x2) + MARGIN, y0 = Math.min(z.y1, z.y2) - MARGIN, y1 = Math.max(z.y1, z.y2) + MARGIN;
      detours({ on: lv.on }, [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], A, B, (p) => (sideOfWay(A, B, p) < 0 ? 'обход отляво' : 'обход отдясно'));
    }
    for (const v of out) v.label += ' (по контура)';
    if (cavityInFront(P, r, i, c)) add('мини пред нея, в кухината', []);
    else add('направо през зоната', [], undefined, 'К3');
  }
  return out;
}

/** The most questions one walk asks: a guard against a way that keeps making new crossings. */
const MAX_ASKED = 100;
/**
 * Goes along the участъци of `r` from `from` on and settles every crossing, one after another, the new
 * участъци of a way taken too (§9 т. 4): a crossing with one way only takes it at once (`auto`), one
 * with more is asked (`ask`), a Пробив among them. With `problemsOnly` only the crossings that break a Проверка
 * („Поправи“, §9 т. 5). Each obstacle is settled once on each участък; the участъци a way makes of one
 * keep that. The Трасе as chosen, or null when the user gave up.
 */
export async function walkCrossings(P: Project, r: Route, from: number, how: {
  problemsOnly: boolean;
  auto: (c: Crossing, v: Variant) => void;
  ask: (r: Route, i: number, c: Crossing, ways: Variant[]) => Promise<Variant | null>;
}): Promise<Route | null> {
  // the obstacles settled on each участък, by its index in `r`
  let settled: Set<string>[] = r.points.slice(1).map(() => new Set());
  for (let i = from, asked = 0; i < r.points.length - 1 && asked < MAX_ASKED;) {
    const c = segmentCrossings(P, r, i).find((x) => !settled[i]!.has(x.kind + x.id) && (!how.problemsOnly || crossingCheck(P, r, i, x)));
    if (!c) { i++; continue; }
    settled[i]!.add(c.kind + c.id);
    const ways = crossingVariants(P, r, i, c);
    let v: Variant | null;
    // one way only is taken at once; of two or more the user chooses, a Пробив too (§9 т. 4)
    if (ways.length === 1) { v = ways[0]!; how.auto(c, v); } else { asked++; v = await how.ask(r, i, c, ways); }
    if (!v) return null;
    r = applyVariant(r, i, c.id, v);
    settled = [...settled.slice(0, i), ...Array.from({ length: v.insert.length + 1 }, () => new Set(settled[i])), ...settled.slice(i + 1)];
  }
  return r;
}

/**
 * „Обход през врата“: from the face of the wall the участък comes from, along it to the jamb of the
 * nearest door, down to under its head, through the opening and up again on the other face.
 */
function doorDetour(P: Project, w: Wall, c: Crossing, A: XYZ, B: XYZ): CablePoint[] | null {
  const L = wallLen(w), t = Math.max(0, Math.min(1, ((c.at.x - w.x1) * (w.x2 - w.x1) + (c.at.y - w.y1) * (w.y2 - w.y1)) / (L * L)));
  const door = P.layout.doors.filter((d) => d.wallId === w.id && d.kind === 'door').sort((p, q) => Math.abs(p.t - t) - Math.abs(q.t - t))[0];
  if (!door) return null;
  // the jamb nearer the crossing, 3 cm into the opening, and under its head
  const inset = Math.min(0.03, door.w / 4), tj = (t < door.t ? door.t * L - door.w / 2 + inset : door.t * L + door.w / 2 - inset) / L;
  const zd = Math.max(door.z, Math.min(A.z, B.z, door.z + door.h - MARGIN));
  const from: 1 | -1 = sideRaw(w, A.x, A.y) < 0 ? -1 : 1;
  const pts: CablePoint[] = [];
  for (const [z, side] of [[A.z, from], [zd, from], [zd, -from], [B.z, -from]] as const) {
    const last = pts[pts.length - 1];
    if (last?.kind === 'wall' && Math.abs(last.z - z) < 1e-6 && last.side === side) continue;
    pts.push({ kind: 'wall', wallId: w.id, t: Math.round(tj * 1e6) / 1e6, z: Math.round(z * 1000) / 1000, side });
  }
  return pts;
}

// Проверки

/** The Проверки of the crossings (§10): К1, К2 and К3 for each Кабел, К3 for a device in a Забранена зона, К7 for a too full Отвор. */
export function obstacleFindings(P: Project): Finding[] {
  const out: Finding[] = [];
  for (const c of P.cables) {
    const by = new Map<string, string[]>();
    for (const p of routeProblems(P, c)) { const names = by.get(p.check) ?? []; const n = obstacleName(P, p.crossing); if (!names.includes(n)) names.push(n); by.set(p.check, names); }
    for (const check of ['К1', 'К2', 'К3']) { const names = by.get(check); if (names) out.push({ check, sel: { kind: 'cable', id: c.id }, name: c.name, detail: (check === 'К3' ? 'през ' : 'Пробив през ') + names.join(', ') }); }
  }
  for (const d of P.devices) {
    const z = deviceZone(P, d);
    if (z) out.push({ check: 'К3', sel: { kind: 'device', id: d.id }, name: `${TYPES[d.type].label} ${d.name}`, detail: 'в Забранена зона ' + z });
  }
  for (const o of P.holes) {
    const f = holeFill(P, o), limit = P.settings.holeFill;
    if (f.value > limit + 1e-9) out.push({ check: 'К7', sel: { kind: 'hole', id: o.id }, name: 'Отвор ' + o.name, detail: `${pct(f.value)} > ${pct(limit)}` });
  }
  return out;
}
/** A share as whole percent: „45 %“. */
export const pct = (v: number): string => num(v * 100, 0) + ' %';

/**
 * The Забранена зона a device is mounted in, by name (К3: nothing is mounted there): on the face of a
 * wall, or on the ceiling. One in front of an Обшивка or on an Окачен таван is in front of the зона.
 */
function deviceZone(P: Project, d: Device): string | null {
  if (d.wallId) {
    const w = wallById(P, d.wallId), side = (d.side ?? 1) < 0 ? -1 : 1, z = ptPos(P, { kind: 'device', deviceId: d.id }).z;
    if (!w || d.t == null || liningAt(P, w.id, side, d.t)) return null;
    return P.zones.find((o) => o.on === 'wall' && o.wallId === w.id && o.side === side && d.t! > Math.min(o.t1, o.t2) && d.t! < Math.max(o.t1, o.t2) && z > o.z1 && z < o.z2)?.name ?? null;
  }
  // one in a Ниша is over the board of its Окачен таван
  if (isNiche(d)) return null;
  // a ЛЕД лента is in a зона when any part of its line is
  if (isStrip(d)) {
    const inside = P.zones.find((o) => {
      if (o.on !== 'ceiling') return false;
      const x0 = Math.min(o.x1, o.x2), x1 = Math.max(o.x1, o.x2), y0 = Math.min(o.y1, o.y2), y1 = Math.max(o.y1, o.y2);
      return cutPath(stripLine(P, d), [[[x0, y0], [x1, y0], [x1, y1], [x0, y1]], ...P.ceilings.map((c) => c.pts)]).some(([a, b]) => {
        const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        return Math.hypot(b.x - a.x, b.y - a.y) > INSIDE && x > x0 && x < x1 && y > y0 && y < y1 && !ceilingAt(P, x, y);
      });
    });
    return inside?.name ?? null;
  }
  const x = d.x ?? 0, y = d.y ?? 0;
  if (ceilingAt(P, x, y)) return null;
  return P.zones.find((o) => o.on === 'ceiling' && x > Math.min(o.x1, o.x2) && x < Math.max(o.x1, o.x2) && y > Math.min(o.y1, o.y2) && y < Math.max(o.y1, o.y2))?.name ?? null;
}

/** The Кабели through an Отвор: those with a point in it. */
export const holeCables = (P: Project, o: Hole): Cable[] => P.cables.filter((c) => c.points.some((p) => p.kind === 'hole' && p.holeId === o.id));

/**
 * Запълване на Отвор (К7, §9 т. 6): the outer sections of the Кабели through it over its area,
 * Σ D² / Ø², with its derivation.
 */
export function holeFill(P: Project, o: Hole): Derived<number> {
  const cables = holeCables(P, o), dia = o.dia * 1000;
  // D set by hand on the Кабел, else from the table (the schema keeps Жила and сечение to its rows)
  const D = cables.map((c) => c.outerDia ?? outerDia(c.cores, c.section));
  const value = dia > 0 ? D.reduce((s, d) => s + d * d, 0) / (dia * dia) : 0;
  return {
    value,
    derivation: {
      what: 'Запълване на Отвор ' + o.name,
      formula: 'запълване = Σ (π·D²/4) / (π·Ø²/4) = Σ D² / Ø²',
      calc: 'запълване = (' + (D.length ? D.map((d) => num(d, 1) + '²').join(' + ') : '0') + ') / ' + num(dia, 0) + '² = ' + pct(value),
      inputs: [
        { name: 'Ø', value: num(dia, 0) + ' мм', source: { kind: 'field', label: 'Диаметърът на Отвор ' + o.name } },
        ...cables.map((c, k) => ({
          name: 'D ' + c.name, value: num(D[k]!, 1) + ' мм',
          source: c.outerDia !== undefined
            ? { kind: 'field' as const, label: 'Външният диаметър, зададен на Кабел ' + c.name }
            : { kind: 'standard' as const, label: `Външен диаметър на ${c.kind} ${c.cores}×${num(c.section, 1).replace(/,0$/, '')} mm²: обичайна стойност от каталозите (${OUTER_DIA_SOURCE})` },
        })),
        { name: 'праг', value: pct(P.settings.holeFill), source: { kind: 'setting', label: 'Запълване на Отвор (К7)' + (P.settings.holeFill === HOLE_FILL ? ', подразбиране' : '') } },
      ],
      guide: 'chertane#отвор',
    },
  };
}

/**
 * An Отвор is going (§9 т. 5): the Кабели through it go straight through its host instead, with a
 * Пробив of its diameter. A point inside the Трасе in it goes, and the участъци on both sides of it
 * become one, a Пробив through the host. A point at an end of the Трасе stays where the Отвор was, on
 * the wall of a стоманобетонна стена or on the ceiling, and its участък gets the Пробив: no Кабел is lost.
 */
export function releaseHole(P: Project, o: Hole): void {
  const dia = Math.round(o.dia * 1000), at = holePos(P, o), w = o.host === 'wall' ? wallById(P, o.hostId) : undefined;
  const isIt = (p: CablePoint) => p.kind === 'hole' && p.holeId === o.id;
  const drilled = (s: CableSegment): CableSegment => ({ ...s, drill: { ...s.drill, [o.hostId]: dia } });
  for (const c of P.cables) {
    if (!c.points.some(isIt)) continue;
    const segs = cableSegments(c), last = c.points.length - 1, points: CablePoint[] = [], out: CableSegment[] = [];
    let merged = false; // the участък before this point is already in, as one with the one after the Отвор
    c.points.forEach((p, k) => {
      if (isIt(p) && k > 0 && k < last) { out.push(drilled(segs[k - 1]!)); merged = true; return; }
      const kept: CablePoint = !isIt(p) ? p : w ? { kind: 'wall', wallId: w.id, t: o.t, z: Math.min(at.z, ceilH(P)), side: 1 } : { kind: 'ceiling', x: at.x, y: at.y };
      if (points.length && !merged) out.push(isIt(c.points[k - 1]!) || isIt(p) ? drilled(segs[k - 1]!) : segs[k - 1]!);
      merged = false;
      points.push(kept);
    });
    c.points = points; c.segments = out;
  }
}
/** Releases the Отвори of `before` that are no longer in the Project: deleted, or gone with their host. */
export function releaseGoneHoles(P: Project, before: readonly Hole[]): void {
  const now = new Set(P.holes.map((o) => o.id));
  for (const o of before) if (!now.has(o.id)) releaseHole(P, o);
}

/**
 * The Отвор a Кабел being drawn snaps into at (x, y) in the plan (§9 т. 3, т. 5): the nearest one
 * within `tol`, or within its own radius when that is more. Its point goes into it, so the участъци
 * on both sides of it go through its host by the Отвор: no card, no К1 or К2.
 */
export function holeNear(P: Project, x: number, y: number, tol: number): Hole | undefined {
  return P.holes.map((o) => ({ o, d: Math.hypot(holePos(P, o).x - x, holePos(P, o).y - y) }))
    .filter((h) => h.d <= Math.max(tol, h.o.dia / 2)).sort((p, q) => p.d - q.d)[0]?.o;
}
