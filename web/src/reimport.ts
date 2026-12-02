// Повторен внос от Sweet Home 3D по геометрия (spec #27, §14 т. 6–9, 11, 13–15; ADR 0002).
// The layout of the file replaces the one of the Project; everything the app owns
// stays and is attached to the new walls. The walls are matched by geometry, one
// to one; an object on a matched wall keeps its place in the plan, projected on
// the new axis, and its height. An object whose wall is gone becomes an Откачен
// обект (Л11): its wall is kept, out of the layout, in `goneWalls`, so it stays
// where it was until it is dragged onto a wall or deleted.
import type { ImportCounts, Project, ReportObject, ReportRow, Room, Wall } from '@electro/shared';
import { importSh3d, type ImportOptions, type Sh3dLevel } from './sh3d.ts';
import { polyCentroid, roomArea, wallLen, wallPt } from './geometry.ts';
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
 * its own objects attached to it; the Доклад from `fresh` gets the rows of the objects moved and Откачени.
 */
function relink(P: Project, fresh: Project): { project: Project; changes: NonNullable<ImportCounts['changes']> } {
  const N: Project = structuredClone(P);
  const taken = new Set(allIds(P));
  // the walls: matched ones keep their id, name and Материал; the others are new
  const olds = [...P.layout.walls, ...P.goneWalls];
  const pairs = matchWalls(olds, fresh.layout.walls);
  const byFresh = new Map(pairs.map(([o, n]) => [n, o]));
  const finalId = new Map<string, string>();
  let wallSeq = Math.max(N.seq.wall ?? 0, P.layout.walls.length);
  const names = new Set(olds.map((w) => w.name));
  const newName = () => { let n: string; do n = `С${++wallSeq}`; while (names.has(n)); names.add(n); return n; };
  const walls: Wall[] = fresh.layout.walls.map((w) => {
    const o = byFresh.get(w);
    const { id: _, name: __, material: ___, ...geo } = w;
    const out: Wall = o ? { ...geo, id: o.id, name: o.name, material: o.material } : { ...geo, id: freshId('w', taken), name: newName(), material: w.material };
    finalId.set(w.id, out.id);
    return out;
  });
  N.seq.wall = wallSeq;
  const matches = new Map<string, Match>(pairs.map(([o, n]) => [o.id, { old: o, now: walls[fresh.layout.walls.indexOf(n)]! }]));
  // the doors come with the layout, on the walls they are on now
  const doors = fresh.layout.doors.map((d) => ({ ...d, id: freshId('o', taken), wallId: finalId.get(d.wallId)! }));
  N.layout = { H: fresh.layout.H, walls, doors, rooms: keepRooms(P.layout.rooms, fresh.layout.rooms, taken), furniture: fresh.layout.furniture };

  // the objects on the walls (§14 т. 13–14)
  const moved = new Set([...matches.values()].filter((m) => !sameWall(m.old, m.now)).map((m) => m.old.id));
  const removed = new Set(olds.filter((w) => !matches.has(w.id)).map((w) => w.id));
  const rows: ReportRow[] = [];
  const movedRow = (object: ReportObject, name: string, at: Moved | null) => {
    if (at && (at.end || at.by > MOVED_ROW)) rows.push({ kind: 'moved', object, name, by: round(at.by), end: at.end, reviewed: false });
  };
  const worst = (a: Moved | null, b: Moved | null) => (!a ? b : !b ? a : (b.end && !a.end) || (b.end === a.end && b.by > a.by) ? b : a);
  const devices = new Set<string>();
  for (const d of N.devices) {
    if (!d.wallId || !(moved.has(d.wallId) || removed.has(d.wallId))) continue;
    devices.add(d.id);
    const m = matches.get(d.wallId);
    if (!m) continue;
    const at = move(m, d.t ?? 0);
    d.t = at.t; if (at.flip && d.side !== undefined) d.side = -d.side;
    if (d.x !== undefined || d.y !== undefined) { const q = wallPt(m.now, at.t); d.x = q.x; d.y = q.y; }
    movedRow({ kind: 'device', id: d.id }, d.name, at);
  }
  let cables = 0;
  for (const c of N.cables) {
    let hit = c.points.some((p) => p.kind === 'device' && devices.has(p.deviceId)), at: Moved | null = null;
    for (const p of c.points) {
      if (p.kind !== 'wall' || !(moved.has(p.wallId) || removed.has(p.wallId))) continue;
      hit = true;
      const m = matches.get(p.wallId);
      if (!m) continue;
      const a = move(m, p.t);
      p.t = a.t; if (a.flip && p.side !== undefined) p.side = -p.side;
      at = worst(at, a);
    }
    if (hit) cables++;
    movedRow({ kind: 'cable', id: c.id }, c.name, at);
  }
  for (const o of N.holes) {
    const m = o.host === 'wall' && moved.has(o.hostId) ? matches.get(o.hostId) : undefined;
    if (!m) continue;
    const at = move(m, o.t);
    o.t = at.t;
    movedRow({ kind: 'hole', id: o.id }, o.name, at);
  }
  for (const o of [...N.linings, ...N.zones]) {
    if (!('wallId' in o)) continue;
    const m = moved.has(o.wallId) ? matches.get(o.wallId) : undefined;
    if (!m) continue;
    const a = move(m, o.t1), b = move(m, o.t2);
    [o.t1, o.t2] = a.flip ? [b.t, a.t] : [a.t, b.t];
    if (a.flip) o.side = o.side === 1 ? -1 : 1;
    movedRow({ kind: 'on' in o ? 'zone' : 'lining', id: o.id }, o.name, worst(a, b));
  }

  // the walls that went: kept out of the layout while an Откачен обект is on one
  N.goneWalls = olds.filter((w) => removed.has(w.id));
  pruneGoneWalls(N);
  const detached = detachedObjects(N);
  for (const o of detached) rows.push({ kind: 'detached', object: { kind: o.kind, id: o.id }, name: o.name, reviewed: false });

  N.sh3d = { ...fresh.sh3d!, origin: P.sh3d?.origin ?? fresh.sh3d!.origin };
  const changes = {
    added: walls.length - matches.size, moved: [...moved].filter((id) => P.layout.walls.some((w) => w.id === id)).length, removed: [...removed].filter((id) => P.layout.walls.some((w) => w.id === id)).length,
    kept: [...matches.keys()].filter((id) => P.layout.walls.some((w) => w.id === id)).length,
    devices: devices.size, cables, detached: detached.length,
  };
  N.report = { ...fresh.report!, counts: { ...fresh.report!.counts, changes }, rows: [...fresh.report!.rows, ...rows] };
  return { project: N, changes };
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

/** Where a point at `t` on a matched wall goes: its plan point projected on the new axis, at its end if it falls off. */
interface Moved { t: number; by: number; end: boolean; flip: boolean }
function move(m: Match, t: number): Moved {
  const p = wallPt(m.old, t), w = m.now;
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1, L2 = dx * dx + dy * dy;
  const raw = L2 ? ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / L2 : 0;
  const nt = Math.min(1, Math.max(0, raw)), q = wallPt(w, nt);
  const flip = (m.old.x2 - m.old.x1) * dx + (m.old.y2 - m.old.y1) * dy < 0;
  return { t: round(nt, 6), by: Math.hypot(q.x - p.x, q.y - p.y), end: raw < -1e-6 || raw > 1 + 1e-6, flip };
}

/**
 * The walls of the file each old wall is (§14 т. 11): parallel within 5° modulo π, the axis of the new one
 * no further than max(th/2, 5 cm) from the old one, and overlapping by at least half of the shorter. One to
 * one: the largest overlap first, then the nearest.
 */
export function matchWalls(olds: Wall[], news: Wall[]): [Wall, Wall][] {
  const cands: { o: Wall; n: Wall; overlap: number; d: number }[] = [];
  for (const o of olds) {
    const Lo = wallLen(o); if (Lo < 1e-6) continue;
    const ux = (o.x2 - o.x1) / Lo, uy = (o.y2 - o.y1) / Lo;
    for (const n of news) {
      const Ln = wallLen(n); if (Ln < 1e-6) continue;
      let da = Math.abs(Math.atan2(o.y2 - o.y1, o.x2 - o.x1) - Math.atan2(n.y2 - n.y1, n.x2 - n.x1)) % Math.PI;
      da = Math.min(da, Math.PI - da);
      if (da > PARALLEL + 1e-9) continue;
      const mx = (n.x1 + n.x2) / 2 - o.x1, my = (n.y1 + n.y2) / 2 - o.y1;
      const d = Math.abs(mx * uy - my * ux);
      if (d > Math.max(Math.max(o.th, n.th) / 2, MIN_AXIS_GAP) + 1e-9) continue;
      const s1 = (n.x1 - o.x1) * ux + (n.y1 - o.y1) * uy, s2 = (n.x2 - o.x1) * ux + (n.y2 - o.y1) * uy;
      const overlap = Math.max(0, Math.min(Lo, Math.max(s1, s2)) - Math.max(0, Math.min(s1, s2))) / Math.min(Lo, Ln);
      if (overlap < MIN_OVERLAP - 1e-9) continue;
      cands.push({ o, n, overlap, d });
    }
  }
  cands.sort((a, b) => b.overlap - a.overlap || a.d - b.d);
  const usedO = new Set<Wall>(), usedN = new Set<Wall>(), out: [Wall, Wall][] = [];
  for (const c of cands) {
    if (usedO.has(c.o) || usedN.has(c.n)) continue;
    usedO.add(c.o); usedN.add(c.n); out.push([c.o, c.n]);
  }
  return out;
}

/**
 * The Стаи of the file, each keeping the id, name, Вид and флаг of the old Стая its centre is in; when
 * several are in one, the largest keeps them. The finer matching (by `id`, by area) is §14 т. 12.
 */
function keepRooms(olds: Room[], news: Room[], taken: Set<string>): Room[] {
  const heir = new Map<Room, Room>();
  for (const n of [...news].sort((a, b) => roomArea(b) - roomArea(a))) {
    const c = polyCentroid(n.pts);
    const o = olds.find((r) => inPoly(r.pts, c.x, c.y) && ![...heir.values()].includes(r));
    if (o) heir.set(n, o);
  }
  return news.map((n) => {
    const o = heir.get(n);
    return o ? { ...n, id: o.id, name: o.name, kind: o.kind, bonding: o.bonding } : { ...n, id: freshId('r', taken) };
  });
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
