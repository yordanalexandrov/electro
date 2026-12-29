// Plan geometry: x right, y down, z = height from the floor. Pure functions of the Project.
import { num, type Cable, type CablePoint, type DerivationInput, type Derived, type Device, type Door, type Furniture, type Ceiling, type CableSegment, type Hole, type NicheStrip, type Project, type Room, type Strip, type Wall } from './index.ts';
import { cableTypeLabel, CEIL_EPS, GRID, WALL_T } from './constants.ts';
import { nicheCeiling, nicheLine } from './niche.ts';
import { beamDetours, holePos } from './structure.ts';
import { clamp, cm, inPoly } from './util.ts';

export { inPoly };

export interface XY { x: number; y: number }
export interface XYZ { x: number; y: number; z: number }
export const dot = (p: XY, q: XY): number => p.x * q.x + p.y * q.y;

/** Ceiling height, m: part of the layout. */
export const ceilH = (P: Project): number => P.layout.H;
/** A wall of the layout, or a gone one an Откачен обект is still on (§14 т. 14). */
export const wallById = (P: Project, id: string | null | undefined): Wall | undefined => P.layout.walls.find((w) => w.id === id) ?? P.goneWalls.find((w) => w.id === id);
export const devById = (P: Project, id: string | null | undefined): Device | undefined => P.devices.find((d) => d.id === id);
export const cableById = (P: Project, id: string | null | undefined): Cable | undefined => P.cables.find((c) => c.id === id);
export const holeById = (P: Project, id: string | null | undefined): Hole | undefined => P.holes.find((o) => o.id === id);
export const roomById = (P: Project, id: string | null | undefined): Room | undefined => P.layout.rooms.find((r) => r.id === id);
/** A Стая by its name, or „Стая 2“ by its place in the layout while it has none. */
export const roomName = (P: Project, r: Room): string => r.name.trim() || `Стая ${P.layout.rooms.indexOf(r) + 1}`;

export function wallLen(w: Wall): number { return Math.hypot(w.x2 - w.x1, w.y2 - w.y1); }
export function wallPt(w: Wall, t: number): XY { return { x: w.x1 + (w.x2 - w.x1) * t, y: w.y1 + (w.y2 - w.y1) * t }; }
export function wallN(w: Wall): XY { const L = wallLen(w) || 1; return { x: -(w.y2 - w.y1) / L, y: (w.x2 - w.x1) / L }; }
export function sideRaw(w: Wall, x: number, y: number): number { const L = wallLen(w) || 1; return ((w.x2 - w.x1) * (y - w.y1) - (w.y2 - w.y1) * (x - w.x1)) / L; }
export function sideOf(w: Wall, x: number, y: number): 1 | -1 { return sideRaw(w, x, y) < 0 ? -1 : 1; }
export function wallOff(w: Wall, t: number, side: number | undefined, extra: number): XY {
  const p = wallPt(w, t), n = wallN(w), k = (side || 1) * ((w.th || WALL_T) / 2 + extra);
  return { x: p.x + n.x * k, y: p.y + n.y * k };
}
/** A solid piece of a wall: from `a` to `b` along it and from `z0` to `z1` in height, m. */
export interface WallPiece { a: number; b: number; z0: number; z1: number }
/**
 * The wall as solid pieces around its openings: a lintel stays over each, and the wall under a window. It goes on by
 * half its thickness past its ends, so that two walls close the corner.
 */
export function wallPieces(P: Project, w: Wall): WallPiece[] {
  const L = wallLen(w), H = ceilH(P), th = w.th || WALL_T; if (L < 0.02) return [];
  const ops = P.layout.doors.filter((o) => o.wallId === w.id).map((o) => ({ a: o.t * L - o.w / 2, b: o.t * L + o.w / 2, z: Math.min(o.z, H), top: Math.min(o.z + o.h, H) })).sort((p, q) => p.a - q.a);
  const out: WallPiece[] = []; let cur = -th / 2;
  for (const o of ops) {
    const a = Math.max(cur, o.a);
    out.push({ a: cur, b: o.a, z0: 0, z1: H }, { a, b: o.b, z0: o.top, z1: H }, { a, b: o.b, z0: 0, z1: o.z });
    cur = Math.max(cur, o.b);
  }
  out.push({ a: cur, b: L + th / 2, z0: 0, z1: H });
  return out.filter((p) => p.b - p.a >= 0.005 && p.z1 - p.z0 >= 0.005);
}
export interface WallProjection { t: number; x: number; y: number; d: number }
export function projWall(w: Wall, x: number, y: number): WallProjection {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L2 = dx * dx + dy * dy;
  let t = L2 ? ((x - w.x1) * dx + (y - w.y1) * dy) / L2 : 0; t = clamp(t, 0, 1);
  const p = wallPt(w, t); return { t, x: p.x, y: p.y, d: Math.hypot(x - p.x, y - p.y) };
}
export interface NearWall extends WallProjection { wall: Wall }
export function nearestWall(P: Project, x: number, y: number, max: number): NearWall | null {
  let best: NearWall | null = null;
  for (const w of P.layout.walls) { const p = projWall(w, x, y); if (p.d <= max && (!best || p.d < best.d)) best = { wall: w, ...p }; }
  return best;
}
export function snapGrid(v: number): number { return Math.round(v / GRID) * GRID; }

/** Whether a device is a ЛЕД лента in a Ниша, whose line comes from its Окачен таван. */
export const isNiche = (d: object): d is NicheStrip => 'type' in d && d.type === 'light' && 'kind' in d && d.kind === 'niche';
/** Whether a device is a ЛЕД лента: a Лампа that is a line, in a Профил or in a Ниша. */
export const isStrip = (d: object): d is Strip => isNiche(d) || ('type' in d && d.type === 'light' && 'kind' in d && d.kind === 'profile');
/** The line of a ЛЕД лента in the plan, from its first point to its last. The one place it is read from. */
export const stripLine = (P: Project, s: Strip): [number, number][] => (isNiche(s) ? nicheLine(P, s) : s.line);
/** The захранен край of a ЛЕД лента: where its Кабел ends, and so its place among the devices. */
export function fedPoint(P: Project, s: Strip): XY {
  const line = stripLine(P, s), [x, y] = (s.fed === 'end' ? line[line.length - 1] : line[0])!;
  return { x, y };
}
/**
 * Where a device is. A ЛЕД лента is at its захранен край. One on the ceiling is on it, on the gypsum board of an Окачен таван over it (§8 т. 5).
 * One on a wall keeps its height up to the slab: over an Окачен таван it is in the cavity.
 */
export function devPos(P: Project, d: Device): XYZ {
  if (d.wallId) { const w = wallById(P, d.wallId); if (w) { const p = wallPt(w, d.t!); return { x: p.x, y: p.y, z: Math.min(d.z!, ceilH(P)) }; } }
  // a Ниша is at its own таван, as its край may be under another one too
  const { x, y } = placeFace(P, d), own = isNiche(d) ? nicheCeiling(P, d) : undefined, top = own ? Math.min(own.h, ceilH(P)) : ceilingHeightAt(P, x, y);
  return { x, y, z: d.z == null ? top : Math.min(d.z, top) };
}
/** Where a device is fixed in 3D: on the face of its wall or on the ceiling over it (`devPos`), and the way out of that surface. */
export function devMount(P: Project, d: Device): { pos: XYZ; out: XYZ; wall: boolean } {
  const p = devPos(P, d), w = wallById(P, d.wallId);
  if (!w) return { pos: p, out: { x: 0, y: 0, z: -1 }, wall: false };
  const n = wallN(w), s = d.side || 1;
  return { pos: { ...wallOff(w, d.t!, d.side, 0), z: p.z }, out: { x: n.x * s, y: n.y * s, z: 0 }, wall: true };
}
export function ptPos(P: Project, p: CablePoint): XYZ {
  if (p.kind === 'device') { const d = devById(P, p.deviceId); return d ? devPos(P, d) : { x: 0, y: 0, z: 0 }; }
  if (p.kind === 'wall') { const w = wallById(P, p.wallId); if (w) { const q = wallPt(w, p.t); return { x: q.x, y: q.y, z: Math.min(p.z, ceilH(P)) }; } return { x: 0, y: 0, z: 0 }; }
  // a point in an Отвор is where the Отвор is, and follows it (§9 т. 5)
  if (p.kind === 'hole') { const o = holeById(P, p.holeId); return o ? holePos(P, o) : { x: 0, y: 0, z: 0 }; }
  return { x: p.x, y: p.y, z: p.kind === 'floor' ? 0 : ceilH(P) };
}
// 2D drawing positions: wall items sit on the face of the wall they are mounted on
export function devRP(P: Project, d: Device): XYZ {
  const p = devPos(P, d);
  if (d.wallId) { const w = wallById(P, d.wallId); if (w) { const o = wallOff(w, d.t!, d.side, 0.11); return { x: o.x, y: o.y, z: p.z }; } }
  return p;
}
export function ptRP(P: Project, p: CablePoint): XYZ {
  if (p.kind === 'device') { const d = devById(P, p.deviceId); return d ? devRP(P, d) : { x: 0, y: 0, z: 0 }; }
  if (p.kind === 'wall') { const w = wallById(P, p.wallId); if (w) { const o = wallOff(w, p.t, p.side, 0.03); return { x: o.x, y: o.y, z: Math.min(p.z, ceilH(P)) }; } }
  return ptPos(P, p);
}
export function isCeil(P: Project, z: number): boolean { return z >= ceilH(P) - CEIL_EPS; }

/** How a point of a Трасе reads in an Обяснение. */
function ptLabel(P: Project, p: CablePoint): string {
  if (p.kind === 'device') return devById(P, p.deviceId)?.name ?? '?';
  if (p.kind === 'wall') { const w = wallById(P, p.wallId); return w ? wallPtLabel(P, w, Math.min(p.z, ceilH(P))) : 'стена ?'; }
  if (p.kind === 'hole') return 'Отвор ' + (holeById(P, p.holeId)?.name ?? '?');
  return p.kind === 'floor' ? 'под' : 'таван';
}
type Traced = Pick<Cable, 'name' | 'points'> & { segments?: readonly Pick<CableSegment, 'drill'>[] };
/** The run of the Участък `i` of a Трасе, from point i to point i + 1: horizontal, vertical and round the Греди. */
function segmentRun(P: Project, c: Traced, i: number) {
  const a = ptPos(P, c.points[i]!), b = ptPos(P, c.points[i + 1]!);
  const h = Math.hypot(b.x - a.x, b.y - a.y), v = Math.abs(b.z - a.z);
  // on the ceiling the Кабел follows each Греда it crosses: side, bottom, side (§8 т. 6); through one with a Пробив it goes straight
  const drill = c.segments?.[i]?.drill;
  const detours = isCeil(P, a.z) && isCeil(P, b.z) ? beamDetours(P, a, b).filter((d) => !drill?.[d.beam.id]) : [];
  const extra = detours.reduce((n, d) => n + d.extra, 0);
  return { h, v, detours, run: h + v + extra };
}
/** The length of each Участък of a Трасе, as `cableLength` adds them up: `runs[i]` from point i to point i + 1. */
export const segmentRuns = (P: Project, c: Traced): number[] => c.points.slice(1).map((_, i) => segmentRun(P, c, i).run);
/**
 * Length of a Cable: horizontal run plus every vertical drop between its points, with its derivation.
 * It takes a Трасе being drawn as well: its name, points and the Участъци it has.
 */
export function cableLength<C extends Traced>(P: Project, c: C): Derived<number> {
  let L = 0; const runs: number[] = []; const inputs: DerivationInput[] = [];
  for (let i = 1; i < c.points.length; i++) {
    const pa = c.points[i - 1]!, pb = c.points[i]!;
    const { h, v, detours, run } = segmentRun(P, c, i - 1);
    L += run; runs.push(run);
    const devs = [pa, pb].flatMap((p) => (p.kind === 'device' ? [ptLabel(P, p)] : []));
    inputs.push({
      name: ptLabel(P, pa) + ' → ' + ptLabel(P, pb),
      value: num(h) + ' + ' + num(v) + ' м',
      source: { kind: 'field', label: 'Трасето на Кабел ' + c.name + (devs.length ? ' и мястото на ' + devs.join(' и ') : '') },
    });
    for (const d of detours) {
      inputs.push({ name: 'обход на Греда ' + d.beam.name, value: '+ ' + num(d.extra) + ' м', source: { kind: 'field', label: 'Височината под тавана на Греда ' + d.beam.name + ' (2 × ' + num(d.beam.depth) + ' м)' } });
    }
  }
  return {
    value: L,
    derivation: {
      what: 'Дължина на Кабел',
      formula: 'L = Σ (хоризонтално + вертикално + обход на Греди) по отсечките на Трасето',
      calc: 'L = ' + (runs.length ? runs.map((r) => num(r)).join(' + ') : '0') + ' = ' + num(L) + ' м',
      inputs,
      guide: 'chertane#дължина-на-кабел',
    },
  };
}
/** A length with the reserve for cable and conduit on top (spec #27, §5.1 „Запас за кабел и гофре“, a setting of the Project). */
export function withReserve(P: Project, L: Derived<number>): Derived<number> {
  const margin = P.settings.margin, k = 1 + margin, value = L.value * k;
  return {
    value,
    derivation: {
      what: L.derivation.what + ' със запас',
      formula: 'Lз = L × (1 + запас)',
      calc: 'Lз = ' + num(L.value) + ' м × ' + num(k) + ' = ' + num(value) + ' м',
      inputs: [
        { name: 'L', value: num(L.value) + ' м', source: { kind: 'calc', label: L.derivation.what } },
        { name: 'запас', value: num(margin * 100, 0) + ' %', source: { kind: 'setting', label: 'Запас за кабел и гофре' } },
      ],
      guide: 'chertane#запас',
    },
  };
}
/** The sum of the lengths of `cables`, with each Cable as an input. */
function sumOfCables(P: Project, cables: Cable[], what: string): Derived<number> {
  const Ls = cables.map((c) => cableLength(P, c).value), value = Ls.reduce((a, b) => a + b, 0);
  return {
    value,
    derivation: {
      what,
      formula: 'Σ L = сборът от дължините на Кабелите',
      calc: 'Σ L = ' + (Ls.length ? Ls.map((L) => num(L)).join(' + ') : '0') + ' = ' + num(value) + ' м',
      inputs: cables.map((c, i) => ({ name: c.name, value: num(Ls[i]!) + ' м', source: { kind: 'calc', label: 'Дължина на Кабел' } })),
      guide: 'chertane#общо-кабел',
    },
  };
}
export interface Totals { all: Derived<number>; by: Record<string, Derived<number>> }
/** The cable of the Project in all and by cable type, keyed by how the type reads: „СВТ 3×2,5 mm²“. */
export function totalsByType(P: Project): Totals {
  const types = [...new Set(P.cables.map(cableTypeLabel))];
  return {
    all: sumOfCables(P, P.cables, 'Общо кабел'),
    by: Object.fromEntries(types.map((t) => [t, sumOfCables(P, P.cables.filter((c) => cableTypeLabel(c) === t), 'Кабел ' + t)])),
  };
}

export function polyCentroid(pts: [number, number][]): XY {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i]!, [x2, y2] = pts[(i + 1) % pts.length]!; const k = x1 * y2 - x2 * y1; A += k; cx += (x1 + x2) * k; cy += (y1 + y2) * k; }
  if (Math.abs(A) < 1e-9) return { x: pts[0]![0], y: pts[0]![1] };
  return { x: cx / (3 * A), y: cy / (3 * A) };
}
/** The Окачен таван over (x, y): the last drawn, should they overlap (К4). */
export function ceilingAt(P: Project, x: number, y: number): Ceiling | undefined {
  for (let i = P.ceilings.length - 1; i >= 0; i--) if (inPoly(P.ceilings[i]!.pts, x, y)) return P.ceilings[i];
  return undefined;
}
/** The ceiling over (x, y) (§8 т. 5): the gypsum board of an Окачен таван there, else the slab of the Project. */
export function ceilingHeightAt(P: Project, x: number, y: number): number {
  return ceilingAt(P, x, y)?.h ?? ceilH(P);
}
/**
 * Where a ray meets the ceiling a device would be on (`devPos`): the nearest of the Окачени тавани and the slab
 * where there is none, or the height `z` of the device when it has its own. Through the step between two
 * ceilings it meets neither, and is taken as on the slab. Null when it does not get that high or low.
 */
export function ceilingOnRay(P: Project, from: XYZ, dir: XYZ, z: number | null = null): XY | null {
  const at = (h: number) => {
    const k = ((z == null ? h : Math.min(z, h)) - from.z) / dir.z;
    return k > 0 && Number.isFinite(k) ? { k, x: from.x + dir.x * k, y: from.y + dir.y * k } : null;
  };
  const slab = at(ceilH(P));
  let best = slab && !ceilingAt(P, slab.x, slab.y) ? slab : null;
  for (const c of P.ceilings) { const q = at(c.h); if (q && ceilingAt(P, q.x, q.y) === c && (!best || q.k < best.k)) best = q; }
  const hit = best ?? slab;
  return hit && { x: hit.x, y: hit.y };
}
/** The Стая a plan point is in (Стаята на устройството, §5); the last one drawn when they overlap. */
export function roomAt(P: Project, x: number, y: number): Room | undefined {
  const rooms = P.layout.rooms;
  for (let i = rooms.length - 1; i >= 0; i--) if (inPoly(rooms[i]!.pts, x, y)) return rooms[i];
  return undefined;
}
/** Where a device or a new one is: on a wall at `t` on the face `side`, or at (x, y). */
export type Place = Pick<Device, 'wallId' | 't' | 'side' | 'x' | 'y'>;
/** The plan point of `p` in front of the wall, `out` m from its face; (x, y) off a wall, the захранен край of a ЛЕД лента. */
export function placeFace(P: Project, p: Place, out = 0): XY {
  if (isStrip(p)) return fedPoint(P, p);
  const w = wallById(P, p.wallId);
  return w ? wallOff(w, p.t ?? 0, p.side, out) : { x: p.x ?? 0, y: p.y ?? 0 };
}
/** The Стая of a device or of a new one (§5): on a wall, the one in front of the face it is on; on the ceiling, the one under it. A ЛЕД лента is in the one of its захранен край, or, when that is in a wall, in the one most of its line is in. */
export function deviceRoom(P: Project, d: Place): Room | undefined {
  if (isNiche(d)) {
    // its край often ends in a corner of the Стая: a little along the лента is inside for sure
    const line = stripLine(P, d), [a, b] = d.fed === 'end' ? [line[1]!, line[0]!] : [line[0]!, line[1]!], k = Math.min(0.5, 0.05 / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1));
    return roomAt(P, a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k) ?? lineRooms(P, line)[0];
  }
  if (isStrip(d)) { const p = fedPoint(P, d); return roomAt(P, p.x, p.y) ?? lineRooms(P, stripLine(P, d))[0]; }
  const p = placeFace(P, d, 0.05);
  return roomAt(P, p.x, p.y);
}
/**
 * The door or window a Рамка or a кутия on a wall is in (Л12, §14 т. 15): its centre within the width of the
 * opening along the wall and between its bottom and top. A Повторен внос may move a door onto a device.
 */
export function openingAt(P: Project, d: Device): Door | undefined {
  if ((d.type !== 'frame' && d.type !== 'box') || !d.wallId || d.z === null) return undefined;
  const w = P.layout.walls.find((x) => x.id === d.wallId);
  if (!w) return undefined;
  const L = wallLen(w), t = d.t ?? 0, z = d.z;
  return P.layout.doors.find((o) => o.wallId === w.id && Math.abs(t - o.t) * L < o.w / 2 - 1e-6 && z > o.z + 1e-6 && z < o.z + o.h - 1e-6);
}
/** The plan distance from `p` to the footprint of a мебел (a `w` × `d` rectangle about (x, y), turned by `a`); 0 inside it. */
export function distToFurniture(p: XY, f: Furniture): number {
  const a = f.a ?? 0, dx = p.x - f.x, dy = p.y - f.y;
  const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
  return Math.hypot(Math.max(Math.abs(u) - f.w / 2, 0), Math.max(Math.abs(v) - f.d / 2, 0));
}
/** The area of a Стая, m²: from the layout when it has one, else of its polygon. */
export function roomArea(r: Room): number {
  return r.area ?? polyArea(r.pts);
}
type Poly = readonly (readonly [number, number])[];
/** The area of a polygon, m². */
export function polyArea(pts: Poly): number {
  let A = 0;
  for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i]!, [x2, y2] = pts[(i + 1) % pts.length]!; A += x1 * y2 - x2 * y1; }
  return Math.abs(A) / 2;
}
/** Samples per side of the box both polygons share, for `overlapArea`: within about 1 % of that box. */
const AREA_GRID = 100;
/** The area two polygons share, m², counted on a grid over the box both are in: Стаи may be concave. */
export function overlapArea(a: Poly, b: Poly): number {
  const box = (p: Poly) => [Math.min(...p.map((q) => q[0])), Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[0])), Math.max(...p.map((q) => q[1]))];
  const [ax1, ay1, ax2, ay2] = box(a), [bx1, by1, bx2, by2] = box(b);
  const x1 = Math.max(ax1!, bx1!), y1 = Math.max(ay1!, by1!), x2 = Math.min(ax2!, bx2!), y2 = Math.min(ay2!, by2!);
  if (x2 <= x1 || y2 <= y1) return 0;
  const sx = (x2 - x1) / AREA_GRID, sy = (y2 - y1) / AREA_GRID;
  let n = 0;
  for (let i = 0; i < AREA_GRID; i++) for (let j = 0; j < AREA_GRID; j++) {
    const x = x1 + (i + 0.5) * sx, y = y1 + (j + 0.5) * sy;
    if (inPoly(a, x, y) && inPoly(b, x, y)) n++;
  }
  return n * sx * sy;
}
/** The line from a to b cut where it meets the edges of `polys`, so that each piece is wholly in or out of every one; none shorter than 1 µm. */
export function cutLine(a: XY, b: XY, polys: readonly Poly[]): [XY, XY][] {
  const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), at = [0, 1];
  for (const pts of polys) pts.forEach(([x1, y1], i) => {
    const [x2, y2] = pts[(i + 1) % pts.length]!, ex = x2 - x1, ey = y2 - y1, det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-12) return;
    const s = ((x1 - a.x) * ey - (y1 - a.y) * ex) / det, u = ((x1 - a.x) * dy - (y1 - a.y) * dx) / det;
    if (s > 0 && s < 1 && u >= -1e-9 && u <= 1 + 1e-9) at.push(s);
  });
  at.sort((p, q) => p - q);
  const pt = (s: number): XY => ({ x: a.x + dx * s, y: a.y + dy * s });
  return at.slice(1).flatMap((s, i): [XY, XY][] => ((s - at[i]!) * L > 1e-6 ? [[pt(at[i]!), pt(s)]] : []));
}
/** The pieces of a line of more points, as `cutLine` cuts each part of it. */
export const cutPath = (line: Poly, polys: readonly Poly[]): [XY, XY][] =>
  line.slice(1).flatMap(([x, y], i) => cutLine({ x: line[i]![0], y: line[i]![1] }, { x, y }, polys));
/** The Стаи a line goes through, the one with the most of it first. */
export function lineRooms(P: Project, line: Poly): Room[] {
  const by = new Map<Room, number>();
  for (const [a, b] of cutPath(line, P.layout.rooms.map((r) => r.pts))) {
    const r = roomAt(P, (a.x + b.x) / 2, (a.y + b.y) / 2);
    if (r) by.set(r, (by.get(r) ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return [...by].sort((p, q) => q[1] - p[1]).map(([r]) => r);
}
/** The Стаи a device is in: the one of `deviceRoom`, and every one a ЛЕД лента goes through. */
export function deviceRooms(P: Project, d: Device): Room[] {
  if (isStrip(d)) return lineRooms(P, stripLine(P, d));
  const r = deviceRoom(P, d);
  return r ? [r] : [];
}
/** How far a point of the plan is from a device as it is drawn: from the point it is at, or from the line of a ЛЕД лента. */
export function distToDevice(P: Project, d: Device, x: number, y: number): number {
  if (isStrip(d)) return Math.min(...stripLine(P, d).slice(1).map(([bx, by], i) => { const [ax, ay] = stripLine(P, d)[i]!; return distSeg(x, y, ax, ay, bx, by); }));
  const p = devRP(P, d);
  return Math.hypot(p.x - x, p.y - y);
}
export function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  let t = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
/** Nothing drawn yet: no walls, no devices and no cables. It shows the card „Първи стъпки“ (spec #27, §15 т. 7). */
export const isEmptyProject = (P: Project): boolean => !P.layout.walls.length && !P.devices.length && !P.cables.length;
export interface Bounds { minx: number; miny: number; maxx: number; maxy: number; empty?: boolean }
export function bounds(P: Project): Bounds {
  const pts: [number, number][] = [];
  P.layout.walls.forEach((w) => { pts.push([w.x1, w.y1], [w.x2, w.y2]); });
  P.devices.forEach((d) => { if (isStrip(d)) { pts.push(...stripLine(P, d)); return; } const p = devPos(P, d); pts.push([p.x, p.y]); });
  if (!pts.length) return { minx: 0, miny: 0, maxx: 6, maxy: 4, empty: true };
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  pts.forEach(([x, y]) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); });
  return { minx, miny, maxx, maxy };
}
export function wallPtLabel(P: Project, w: Wall, z: number): string { return isCeil(P, z) ? 'таван до стена ' + w.name : 'стена ' + w.name + ' · h ' + cm(z) + ' см'; }

export const cableDevices = (P: Project, c: Cable): Device[] =>
  c.points.flatMap((p) => (p.kind === 'device' ? [devById(P, p.deviceId)] : [])).filter((d): d is Device => !!d);
export const deviceCables = (P: Project, d: Device): Cable[] =>
  P.cables.filter((c) => c.points.some((p) => p.kind === 'device' && p.deviceId === d.id));
