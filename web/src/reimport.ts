// Повторен внос от Sweet Home 3D (spec #27, §14 т. 6–18; ADR 0002).
// The layout of the file replaces the one of the Project; everything the app owns
// stays and is attached to the new walls. The walls and Стаи are matched by the id
// of Sweet Home 3D when both files have stable ones (6.4 up), else by geometry, one
// to one; a split wall gives its objects to the part they fall in, merged walls give
// theirs to the one wall. An object on a matched wall keeps its place in the plan,
// projected on the new axis, and its height. An object whose wall is gone becomes an Откачен
// обект (Л11): its wall is kept, out of the layout, in `goneWalls`, so it stays
// where it was until it is dragged onto a wall or deleted.
import type { ImportCounts, Project, ReportObject, ReportRow, Room, Wall } from '@electro/shared';
import { importSh3d, type ImportOptions, type Sh3dLevel } from './sh3d.ts';
import { openingAt, polyCentroid, wallLen, wallPt } from './geometry.ts';
import { applianceEndpoint } from './appliances.ts';
import { findFurniture, furnitureRef, suggestions } from './suggest.ts';
import { inPoly } from './util.ts';

export interface Reimport {
  /** the Project with the new layout and the Доклад от вноса */
  project: Project;
  counts: ImportCounts & { changes: NonNullable<ImportCounts['changes']> };
  levels: Sh3dLevel[];
  level: string | null;
  /** the level the Project was imported from is not in the file: the user picks one (§14 т. 9) */
  levelMissing: boolean;
  /** the file has another name than the one the Project came from (§14 т. 9); false for a Project drawn by hand */
  otherFile: boolean;
}

/** §14 т. 11: parallel within 5° modulo π, axes no further apart than max(th/2, 5 cm), overlapping by at least half. */
const PARALLEL = (5 * Math.PI) / 180;
const MIN_AXIS_GAP = 0.05;
const MIN_OVERLAP = 0.5;
/** §14 т. 13: an object moved more than this in the plan is a row of the Доклад, for information */
export const MOVED_ROW = 0.05;
/** a wall whose ends and thickness changed by less than this did not move, m */
const SAME = 1e-4;

/**
 * Reads a .sh3d into the Project `P` (§14 т. 6–9): with the origin and the level of the first
 * import, or, for a Project drawn by hand, as a first import whose walls are matched by geometry.
 * `opts.level` is the level the user picked. Throws Sh3dError, as `importSh3d`.
 */
export function reimportSh3d(P: Project, bytes: Uint8Array, opts: ImportOptions): Reimport {
  const src = P.sh3d;
  const fresh = importSh3d(bytes, { ...opts, level: opts.level ?? src?.level, ...(src ? { origin: src.origin } : {}) });
  const levelMissing = !!src && src.level !== null && !fresh.levels.some((l) => l.id === src.level);
  const { project, changes } = relink(P, fresh.project);
  return {
    project, counts: { ...fresh.counts, changes }, levels: fresh.levels, level: fresh.level, levelMissing,
    otherFile: !!src && src.file !== opts.file,
  };
}

/** A wall of the Project matched with one of the file, with what moving onto it does to a point on the old one. */
interface Match { old: Wall; now: Wall }

/**
 * `P` with the layout of `fresh` (a Project just read from the file, in the same coordinates) and
 * its own objects attached to it; the Доклад from `fresh` gets the rows of the objects moved and Откачени,
 * of the walls merged, of the height and the Окачени тавани, and the предложения (§14 т. 10–18).
 */
function relink(P: Project, fresh: Project): { project: Project; changes: NonNullable<ImportCounts['changes']> } {
  const N: Project = structuredClone(P);
  const taken = new Set(allIds(P));
  // by id when both files have stable ones (§14 т. 10); a Project drawn by hand has none
  const byId = !!P.sh3d && stableIds(P.sh3d.version) && stableIds(fresh.sh3d!.version);
  const oldFile = !stableIds(fresh.sh3d!.version) || (!!P.sh3d && !stableIds(P.sh3d.version));

  // the walls: matched ones keep their id and name; the others are new (§14 т. 11)
  const olds = [...P.layout.walls, ...P.goneWalls];
  const news = fresh.layout.walls;
  const pairs = matchWalls(olds, news, byId);
  const byFresh = new Map(pairs.map(([o, n]) => [n, o]));
  const matchedOld = new Set(pairs.map(([o]) => o));
  // a new wall no old one took, on an old one, is a part of it split; an old wall no new one took, under a new one, merged into it
  const partOf = new Map<Wall, Wall>(), mergedInto = new Map<Wall, Wall>();
  for (const n of news) if (!byFresh.has(n)) { const o = closest(n, olds); if (o) partOf.set(n, o); }
  for (const o of olds) if (!matchedOld.has(o)) { const n = closest(o, news); if (n) mergedInto.set(o, n); }

  const finalOf = new Map<Wall, Wall>();
  let wallSeq = Math.max(N.seq.wall ?? 0, P.layout.walls.length);
  const names = new Set(olds.map((w) => w.name));
  const newName = () => { let n: string; do n = `С${++wallSeq}`; while (names.has(n)); names.add(n); return n; };
  const rows: ReportRow[] = [];
  const walls: Wall[] = news.map((w) => {
    const o = byFresh.get(w);
    const { id: _, name: __, material: ___, ...geo } = w;
    let out: Wall;
    if (o) {
      // merged walls: the Материал of the longest, and a row when the others had another (§14 т. 11)
      const from = [o, ...olds.filter((x) => mergedInto.get(x) === w)].sort((a, b) => wallLen(b) - wallLen(a));
      out = { ...geo, id: o.id, name: o.name, material: from[0]!.material };
      const other = [...new Set(from.map((x) => x.material))].filter((m) => m !== out.material);
      if (other.length) rows.push({ kind: 'material', object: { kind: 'wall', id: out.id }, name: out.name, kept: out.material, other, reviewed: false });
    } else {
      const whole = partOf.get(w);
      out = { ...geo, id: freshId('w', taken), name: newName(), material: whole ? whole.material : w.material };
    }
    finalOf.set(w, out);
    return out;
  });
  N.seq.wall = wallSeq;
  // where the objects of each old wall go: its wall now and the parts split from it, or the wall it was merged into
  const targets = new Map<string, Wall[]>();
  for (const [o, n] of pairs) targets.set(o.id, [finalOf.get(n)!, ...news.filter((x) => partOf.get(x) === o).map((x) => finalOf.get(x)!)]);
  for (const [o, n] of mergedInto) targets.set(o.id, [finalOf.get(n)!]);

  // the doors come with the layout, on the walls they are on now
  const doors = fresh.layout.doors.map((d) => ({ ...d, id: freshId('o', taken), wallId: finalOf.get(news.find((w) => w.id === d.wallId)!)!.id }));
  const { rooms, added: newRooms } = keepRooms(P.layout.rooms, fresh.layout.rooms, byId, taken);
  N.layout = { H: fresh.layout.H, walls, doors, rooms, furniture: fresh.layout.furniture };

  // the objects on the walls (§14 т. 13–14)
  const moved = new Set(olds.filter((o) => { const t = targets.get(o.id); return t && !(t.length === 1 && sameWall(o, t[0]!)); }).map((o) => o.id));
  const removed = new Set(olds.filter((w) => !targets.has(w.id)).map((w) => w.id));
  const oldById = new Map(olds.map((w) => [w.id, w]));
  const onto = (wallId: string, t: number): Moved | null => {
    const to = moved.has(wallId) ? targets.get(wallId) : undefined;
    return to ? move(oldById.get(wallId)!, to, t) : null;
  };
  const movedRow = (object: ReportObject, name: string, at: Moved | null) => {
    if (at && (at.end || at.by > MOVED_ROW)) rows.push({ kind: 'moved', object, name, by: round(at.by), end: at.end, reviewed: false });
  };
  const worst = (a: Moved | null, b: Moved | null) => (!a ? b : !b ? a : (b.end && !a.end) || (b.end === a.end && b.by > a.by) ? b : a);
  const devices = new Set<string>();
  for (const d of N.devices) {
    if (!d.wallId || !(moved.has(d.wallId) || removed.has(d.wallId))) continue;
    devices.add(d.id);
    const at = onto(d.wallId, d.t ?? 0);
    if (!at) continue;
    d.wallId = at.wall.id; d.t = at.t; if (at.flip && d.side !== undefined) d.side = -d.side;
    if (d.x !== undefined || d.y !== undefined) { const q = wallPt(at.wall, at.t); d.x = q.x; d.y = q.y; }
    movedRow({ kind: 'device', id: d.id }, d.name, at);
  }
  let cables = 0;
  for (const c of N.cables) {
    let hit = c.points.some((p) => p.kind === 'device' && devices.has(p.deviceId)), at: Moved | null = null;
    for (const p of c.points) {
      if (p.kind !== 'wall' || !(moved.has(p.wallId) || removed.has(p.wallId))) continue;
      hit = true;
      const a = onto(p.wallId, p.t);
      if (!a) continue;
      p.wallId = a.wall.id; p.t = a.t; if (a.flip && p.side !== undefined) p.side = -p.side;
      at = worst(at, a);
    }
    if (hit) cables++;
    movedRow({ kind: 'cable', id: c.id }, c.name, at);
  }
  for (const o of N.holes) {
    const at = o.host === 'wall' ? onto(o.hostId, o.t) : null;
    if (!at || o.host !== 'wall') continue;
    o.hostId = at.wall.id; o.t = at.t;
    movedRow({ kind: 'hole', id: o.id }, o.name, at);
  }
  for (const o of [...N.linings, ...N.zones]) {
    if (!('wallId' in o)) continue;
    // the part the middle of it falls in takes it whole
    const mid = onto(o.wallId, (o.t1 + o.t2) / 2);
    if (!mid) continue;
    const old = oldById.get(o.wallId)!, a = move(old, [mid.wall], o.t1), b = move(old, [mid.wall], o.t2);
    o.wallId = mid.wall.id;
    [o.t1, o.t2] = a.flip ? [b.t, a.t] : [a.t, b.t];
    if (a.flip) o.side = o.side === 1 ? -1 : 1;
    movedRow({ kind: 'on' in o ? 'zone' : 'lining', id: o.id }, o.name, worst(a, b));
  }

  // the walls that went: kept out of the layout while an Откачен обект is on one
  N.goneWalls = olds.filter((w) => removed.has(w.id));
  pruneGoneWalls(N);
  const detached = detachedObjects(N);
  for (const o of detached) rows.push({ kind: 'detached', object: { kind: o.kind, id: o.id }, name: o.name, reviewed: false });
  rows.push(...afterImportRows(P, N), ...suggestions(N, newRooms));

  N.sh3d = { ...fresh.sh3d!, origin: P.sh3d?.origin ?? fresh.sh3d!.origin };
  const inLayout = (id: string) => P.layout.walls.some((w) => w.id === id);
  const changes = {
    added: walls.length - pairs.length, moved: [...moved].filter(inLayout).length, removed: [...removed].filter(inLayout).length,
    kept: P.layout.walls.filter((w) => targets.has(w.id)).length,
    devices: devices.size, cables, detached: detached.length, ...(oldFile ? { oldFile } : {}),
  };
  const unattached = fresh.report!.rows.filter((r) => r.kind === 'unattached');
  N.report = { ...fresh.report!, counts: { ...fresh.report!.counts, changes }, rows: [...unattached, ...rows] };
  return { project: N, changes };
}

/**
 * The rows of what the new layout does to what stays (§14 т. 15–16, 18): the new height of the ceiling (the
 * devices on it follow, as their height is the ceiling's; those on walls keep theirs), an Окачен таван in no
 * Стая, a Рамка or a кутия in an opening (Л12), and a мебел of a Уред moved or gone. `P` is the Project before
 * the import; the мебел a Уред remembers follows it in `N`.
 */
function afterImportRows(P: Project, N: Project): ReportRow[] {
  const rows: ReportRow[] = [];
  if (Math.abs(P.layout.H - N.layout.H) > 1e-6) rows.push({ kind: 'height', from: P.layout.H, to: N.layout.H, reviewed: false });
  // a layout without Стаи says nothing of where the Окачени тавани are
  if (N.layout.rooms.length) {
    for (const c of N.ceilings) {
      const m = polyCentroid(c.pts);
      if (!N.layout.rooms.some((r) => inPoly(r.pts, m.x, m.y))) rows.push({ kind: 'ceilingOut', object: { kind: 'ceiling', id: c.id }, name: c.name, reviewed: false });
    }
  }
  for (const d of N.devices) if (openingAt(N, d)) rows.push({ kind: 'inOpening', object: { kind: 'device', id: d.id }, name: d.name, reviewed: false });
  for (const a of N.appliances) {
    if (!a.furniture) continue;
    const f = findFurniture(N, a.furniture);
    const ep = applianceEndpoint(N, a.id);
    const object = ep ? { object: { kind: 'device' as const, id: ep.deviceId } } : {};
    if (!f) { rows.push({ kind: 'furniture', ...object, name: a.name, by: null, reviewed: false }); continue; }
    const by = Math.hypot(f.x - a.furniture.x, f.y - a.furniture.y);
    if (by > MOVED_ROW) rows.push({ kind: 'furniture', ...object, name: a.name, by: round(by), reviewed: false });
    a.furniture = furnitureRef(f);
  }
  return rows;
}

/** Below this share of the old walls taken by a wall of the file, the Доклад warns that the origin may differ. */
export const MIN_KEPT = 0.5;

/**
 * Less than half of the walls the Project had found a wall in the file: most likely the file and the Project
 * have different origins (a Project drawn by hand, §14 т. 6), and everything on them is Откачено. Only a warning.
 */
export function mostWallsUnmatched(c: NonNullable<ImportCounts['changes']>): boolean {
  const old = c.kept + c.removed;
  return old > 0 && c.kept / old < MIN_KEPT;
}

/**
 * Where a point at `t` on the old wall goes: its plan point projected on the axis of one of the walls it went
 * to (§14 т. 11, 13), the one it falls on, else the nearest, at its end.
 */
interface Moved { wall: Wall; t: number; by: number; end: boolean; flip: boolean }
function move(old: Wall, to: Wall[], t: number): Moved {
  const p = wallPt(old, t);
  let best: Moved | null = null;
  for (const w of to) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L2 = dx * dx + dy * dy;
    const raw = L2 ? ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / L2 : 0;
    const nt = Math.min(1, Math.max(0, raw)), q = wallPt(w, nt);
    const flip = (old.x2 - old.x1) * dx + (old.y2 - old.y1) * dy < 0;
    const m = { wall: w, t: round(nt, 6), by: Math.hypot(q.x - p.x, q.y - p.y), end: raw < -1e-6 || raw > 1 + 1e-6, flip };
    if (!best || (best.end && !m.end) || (best.end === m.end && m.by < best.by - 1e-9)) best = m;
  }
  return best!;
}

/** From this `home@version` on, Sweet Home 3D writes stable ids (6.4, research #18). */
export const STABLE_IDS = 6400;
const stableIds = (v: number | null | undefined) => v !== null && v !== undefined && v >= STABLE_IDS;

/**
 * Two walls the same by geometry (§14 т. 11): parallel within 5° modulo π, the axis of one no further than
 * max(th/2, 5 cm) from the other's, and overlapping by at least half of the shorter; null when not.
 */
function related(o: Wall, n: Wall): { overlap: number; length: number; d: number } | null {
  const Lo = wallLen(o), Ln = wallLen(n);
  if (Lo < 1e-6 || Ln < 1e-6) return null;
  const ux = (o.x2 - o.x1) / Lo, uy = (o.y2 - o.y1) / Lo;
  let da = Math.abs(Math.atan2(o.y2 - o.y1, o.x2 - o.x1) - Math.atan2(n.y2 - n.y1, n.x2 - n.x1)) % Math.PI;
  da = Math.min(da, Math.PI - da);
  if (da > PARALLEL + 1e-9) return null;
  const mx = (n.x1 + n.x2) / 2 - o.x1, my = (n.y1 + n.y2) / 2 - o.y1;
  const d = Math.abs(mx * uy - my * ux);
  if (d > Math.max(Math.max(o.th, n.th) / 2, MIN_AXIS_GAP) + 1e-9) return null;
  const s1 = (n.x1 - o.x1) * ux + (n.y1 - o.y1) * uy, s2 = (n.x2 - o.x1) * ux + (n.y2 - o.y1) * uy;
  const length = Math.max(0, Math.min(Lo, Math.max(s1, s2)) - Math.max(0, Math.min(s1, s2)));
  const overlap = length / Math.min(Lo, Ln);
  return overlap < MIN_OVERLAP - 1e-9 ? null : { overlap, length, d };
}
const better = (a: { overlap: number; length: number; d: number }, b: { overlap: number; length: number; d: number }) =>
  b.overlap - a.overlap || b.length - a.length || a.d - b.d;

/** The wall of `among` the same as `w` by geometry, the most so; null for none. */
function closest(w: Wall, among: Wall[]): Wall | null {
  let best: { n: Wall; overlap: number; length: number; d: number } | null = null;
  for (const n of among) { const r = related(w, n); if (r && (!best || better(best, r) > 0)) best = { n, ...r }; }
  return best?.n ?? null;
}

/**
 * The walls of the file each old wall is, one to one (§14 т. 10–11). With `byId`, first those with the same
 * `id` of Sweet Home 3D (one of each: the pieces of a curved wall share theirs); the rest by geometry, the
 * largest overlap first, then the longest, then the nearest.
 */
export function matchWalls(olds: Wall[], news: Wall[], byId = false): [Wall, Wall][] {
  const out: [Wall, Wall][] = [];
  const usedO = new Set<Wall>(), usedN = new Set<Wall>();
  if (byId) {
    const once = (ws: Wall[]) => { const n = new Map<string, Wall[]>(); for (const w of ws) if (w.sh3dId) n.set(w.sh3dId, [...(n.get(w.sh3dId) ?? []), w]); return n; };
    const on = once(news);
    for (const [id, os] of once(olds)) {
      const ns = on.get(id);
      if (os.length !== 1 || ns?.length !== 1) continue;
      usedO.add(os[0]!); usedN.add(ns[0]!); out.push([os[0]!, ns[0]!]);
    }
  }
  const cands: { o: Wall; n: Wall; overlap: number; length: number; d: number }[] = [];
  for (const o of olds) if (!usedO.has(o)) for (const n of news) if (!usedN.has(n)) { const r = related(o, n); if (r) cands.push({ o, n, ...r }); }
  cands.sort(better);
  for (const c of cands) {
    if (usedO.has(c.o) || usedN.has(c.n)) continue;
    usedO.add(c.o); usedN.add(c.n); out.push([c.o, c.n]);
  }
  return out;
}

/**
 * The Стаи of the file, each keeping the id, name, Вид and флаг of the old Стая it is (§14 т. 12): the one with
 * the same `id` of Sweet Home 3D (`byId`), else the one it overlaps by at least half of the smaller of the two,
 * one to one, the largest overlap first, so of a Стая split in two the larger part keeps them. `added` are
 * the Стаи no old one is.
 */
function keepRooms(olds: Room[], news: Room[], byId: boolean, taken: Set<string>): { rooms: Room[]; added: Room[] } {
  const heir = new Map<Room, Room>(), used = new Set<Room>();
  if (byId) {
    for (const n of news) {
      const same = n.sh3dId ? olds.filter((o) => o.sh3dId === n.sh3dId) : [];
      if (same.length === 1 && news.filter((x) => x.sh3dId === n.sh3dId).length === 1) { heir.set(n, same[0]!); used.add(same[0]!); }
    }
  }
  const cands: { o: Room; n: Room; area: number }[] = [];
  for (const n of news) {
    if (heir.has(n)) continue;
    for (const o of olds) {
      if (used.has(o)) continue;
      const area = overlapArea(o.pts, n.pts);
      if (area >= MIN_OVERLAP * Math.min(polyArea(o.pts), polyArea(n.pts)) - 1e-9 && area > 0) cands.push({ o, n, area });
    }
  }
  cands.sort((a, b) => b.area - a.area);
  for (const c of cands) if (!heir.has(c.n) && !used.has(c.o)) { heir.set(c.n, c.o); used.add(c.o); }
  const added: Room[] = [];
  const rooms = news.map((n) => {
    const o = heir.get(n);
    if (o) return { ...n, id: o.id, name: o.name, kind: o.kind, bonding: o.bonding };
    const r = { ...n, id: freshId('r', taken) };
    added.push(r);
    return r;
  });
  return { rooms, added };
}

type Poly = readonly (readonly [number, number])[];
function polyArea(pts: Poly): number {
  let A = 0;
  for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i]!, [x2, y2] = pts[(i + 1) % pts.length]!; A += x1 * y2 - x2 * y1; }
  return Math.abs(A) / 2;
}
/** Samples per side of the box both polygons share, for `overlapArea`: within about 1 % of that box. */
const AREA_GRID = 100;
/** The area two polygons share, m², counted on a grid over the box both are in: Стаи may be concave. */
function overlapArea(a: Poly, b: Poly): number {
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

/** An Откачен обект (§14 т. 14, Л11): one on a wall a Повторен внос took away. */
export interface Detached { kind: ReportObject['kind']; id: string; name: string }

/** Every Откачен обект of `P`, in the order of the document. */
export function detachedObjects(P: Project): Detached[] {
  const gone = new Set(P.goneWalls.map((w) => w.id));
  if (!gone.size) return [];
  const out: Detached[] = [];
  for (const d of P.devices) if (d.wallId && gone.has(d.wallId)) out.push({ kind: 'device', id: d.id, name: d.name });
  for (const c of P.cables) if (c.points.some((p) => p.kind === 'wall' && gone.has(p.wallId))) out.push({ kind: 'cable', id: c.id, name: c.name });
  for (const o of P.holes) if (o.host === 'wall' && gone.has(o.hostId)) out.push({ kind: 'hole', id: o.id, name: o.name });
  for (const o of P.linings) if (gone.has(o.wallId)) out.push({ kind: 'lining', id: o.id, name: o.name });
  for (const o of P.zones) if (o.on === 'wall' && gone.has(o.wallId)) out.push({ kind: 'zone', id: o.id, name: o.name });
  return out;
}

/** Drops the gone walls nothing is on any more: an Откачен обект dragged onto a wall or deleted lets its wall go. */
export function pruneGoneWalls(P: Project): void {
  if (!P.goneWalls.length) return;
  const used = new Set<string>();
  for (const d of P.devices) if (d.wallId) used.add(d.wallId);
  for (const c of P.cables) for (const p of c.points) if (p.kind === 'wall') used.add(p.wallId);
  for (const o of P.holes) if (o.host === 'wall') used.add(o.hostId);
  for (const o of P.linings) used.add(o.wallId);
  for (const o of P.zones) if (o.on === 'wall') used.add(o.wallId);
  P.goneWalls = P.goneWalls.filter((w) => used.has(w.id));
}

const sameWall = (a: Wall, b: Wall) =>
  Math.abs(a.x1 - b.x1) < SAME && Math.abs(a.y1 - b.y1) < SAME && Math.abs(a.x2 - b.x2) < SAME && Math.abs(a.y2 - b.y2) < SAME && Math.abs(a.th - b.th) < SAME;

/** Every id of the document: a new one must not be one of them. */
function allIds(P: Project): string[] {
  return [P.layout.walls, P.layout.doors, P.layout.rooms, P.devices, P.cables, P.breakers, P.circuits, P.groups, P.beams, P.columns, P.holes, P.appliances, P.ceilings, P.linings, P.zones, P.goneWalls]
    .flatMap((list: readonly { id: string }[]) => list.map((o) => o.id));
}

/** `prefix` with the smallest number no object has, taken from then on. */
function freshId(prefix: string, taken: Set<string>): string {
  let n = 1;
  while (taken.has(prefix + n)) n++;
  taken.add(prefix + n);
  return prefix + n;
}

const round = (v: number, places = 4) => { const f = 10 ** places; return Math.round(v * f) / f || 0; };
