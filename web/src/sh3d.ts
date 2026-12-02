// Внос от Sweet Home 3D (spec #27, §14 т. 1–5; docs/research in #11 and #18).
// A .sh3d is a ZIP: only `Home.xml` is read, with fflate and DOMParser. The
// parser is our own and reads the format; no code of Sweet Home 3D (GPL) is in it.
//
// The file is in cm with y down, as the plan here, and angles in radians: the
// lengths are divided by 100 and the origin moves to the corner of the walls.
// A door has no reference to its wall in the file, so it is attached by
// geometry (§14 т. 5); one that no wall takes goes to the Доклад от вноса.
import { emptyProject, type Door, type Furniture, type ImportCounts, type OpeningKind, type Project, type ReportRow, type Room, type Wall } from '@electro/shared';
import { unzipSync } from 'fflate';
import { suggestions } from './suggest.ts';

/** A level of the file, for the choice when it has several. */
export interface Sh3dLevel { id: string; name: string; elevation: number; elevationIndex: number }

export interface Sh3dImport {
  /** the new Project, with the layout, where it came from and the Доклад от вноса */
  project: Project;
  counts: ImportCounts;
  /** every level of the file; empty for a file without levels */
  levels: Sh3dLevel[];
  /** the level taken: its id, or null for a file without levels */
  level: string | null;
}

export interface ImportOptions {
  /** the name of the file, for the Project and the next import */
  file: string;
  /** DOMParser of the browser; tests pass one of their own */
  parser?: DOMParser;
  /** the level to take; by default the one selected in the file, else the lowest */
  level?: string | null;
  /** ISO time of the import, for the Доклад */
  now?: string;
  /**
   * the point of the file, cm, that becomes (0, 0): the one the first import took, for a Повторен внос
   * (§14 т. 7, ADR 0002); by default the corner of the walls
   */
  origin?: [number, number];
}

/** Why a file could not be read, said to the user. */
export class Sh3dError extends Error {}

// the tolerances of §14 т. 5
const PARALLEL = (5 * Math.PI) / 180;
/** a piece of a curved wall turns by up to ARC_STEP/2 under an opening: 10°, as Sweet Home 3D allows for curved walls */
const PARALLEL_ARC = (10 * Math.PI) / 180;
const MIN_GAP = 2; // cm
const MIN_OVERLAP = 0.5;
/** a curved wall becomes straight walls of at most this angle each */
const ARC_STEP = Math.PI / 12;
/** an opening whose bottom is this high (cm) is a window when its catalog does not say */
const WINDOW_SILL = 20;

/** Reads a .sh3d and turns its layout into a new Project (§14 т. 1–5). Throws Sh3dError. */
export function importSh3d(bytes: Uint8Array, opts: ImportOptions): Sh3dImport {
  const doc = parseXml(homeXml(bytes), opts.parser ?? new DOMParser());
  const home = doc.documentElement;
  const levels = children(home, 'level').map((l) => ({
    id: attr(l, 'id') ?? '', name: attr(l, 'name') ?? '', elevation: num(l, 'elevation') ?? 0,
    elevationIndex: num(l, 'elevationIndex') ?? -1, height: num(l, 'height'),
  }));
  const level = pickLevel(home, levels, opts.level);
  const onLevel = (lv: string | null) => (levels.length ? lv === level : true);
  const wallHeight = num(home, 'wallHeight');

  // walls: straight, or a curved one as several straight pieces
  const raw = children(home, 'wall').filter((w) => onLevel(attr(w, 'level')));
  if (!raw.length) throw new Sh3dError(levels.length ? 'На избраното ниво няма стени.' : 'Във файла няма стени.');
  let arcWalls = 0;
  const pieces: Segment[] = [];
  for (const w of raw) {
    const a = { x: num(w, 'xStart') ?? 0, y: num(w, 'yStart') ?? 0 }, b = { x: num(w, 'xEnd') ?? 0, y: num(w, 'yEnd') ?? 0 };
    const th = num(w, 'thickness') ?? 10, arc = num(w, 'arcExtent') ?? 0, sh3dId = attr(w, 'id');
    if (arc && Math.hypot(b.x - a.x, b.y - a.y) > 1e-5) {
      arcWalls++;
      const pts = arcPoints(a, b, arc);
      for (let i = 1; i < pts.length; i++) pieces.push({ sh3dId, a: pts[i - 1]!, b: pts[i]!, th, arc: true });
    } else pieces.push({ sh3dId, a, b, th, arc: false });
  }
  const [ox, oy] = opts.origin ?? [Math.min(...pieces.flatMap((p) => [p.a.x, p.b.x])), Math.min(...pieces.flatMap((p) => [p.a.y, p.b.y]))];
  const m = (v: number) => round(v / 100);
  const P = emptyProject();
  P.name = opts.file.replace(/\.sh3d$/i, '') || P.name;
  const walls: Wall[] = pieces.map((p, i) => ({
    id: `w${i + 1}`, name: `С${i + 1}`, x1: m(p.a.x - ox), y1: m(p.a.y - oy), x2: m(p.b.x - ox), y2: m(p.b.y - oy), th: m(p.th), material: 'brick',
    ...(p.sh3dId ? { sh3dId: p.sh3dId } : {}),
  }));
  P.seq.wall = walls.length;

  // the ceiling: the height of the level, else of the walls of the home (§14 т. 4)
  const lv = levels.find((l) => l.id === level);
  const H = lv?.height ?? wallHeight ?? commonest(raw.map((w) => num(w, 'height')));
  if (H) P.layout.H = m(H);

  // doors and windows, also in groups (§14 т. 5), and the furniture
  const doors: Door[] = [], rows: ReportRow[] = [], furniture: Furniture[] = [];
  let doorN = 0, windowN = 0;
  for (const { el, level: pl } of furnitureOf(home)) {
    if (!onLevel(pl) || attr(el, 'visible') === 'false') continue;
    if (isOpening(el)) {
      const o = opening(el);
      const hit = attach(o, pieces);
      if (o.kind === 'door') doorN++; else windowN++;
      if (hit) {
        const p = pieces[hit.i]!, L = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);
        doors.push({ id: `o${doors.length + 1}`, wallId: walls[hit.i]!.id, t: round(Math.min(1, Math.max(0, hit.s / L)), 4), w: m(o.w), h: m(o.top - o.bottom), kind: o.kind, z: m(o.bottom), ...(o.sh3dId ? { sh3dId: o.sh3dId } : {}) });
      } else rows.push({ kind: 'unattached', what: o.kind, name: o.name, x: m(o.c.x - ox), y: m(o.c.y - oy), w: m(o.w), ...(o.sh3dId ? { sh3dId: o.sh3dId } : {}), reviewed: false });
    } else {
      const id = attr(el, 'id');
      furniture.push({ name: attr(el, 'name') ?? '', x: m((num(el, 'x') ?? 0) - ox), y: m((num(el, 'y') ?? 0) - oy), w: m(num(el, 'width') ?? 0), d: m(num(el, 'depth') ?? 0), h: m(num(el, 'height') ?? 0), a: round(num(el, 'angle') ?? 0, 4), ...(id ? { sh3dId: id } : {}) });
    }
  }

  const rooms: Room[] = children(home, 'room').filter((r) => onLevel(attr(r, 'level'))).map((r, i) => {
    const id = attr(r, 'id');
    return { id: `r${i + 1}`, name: attr(r, 'name') ?? '', kind: null, bonding: false, pts: children(r, 'point').map((pt): [number, number] => [m((num(pt, 'x') ?? 0) - ox), m((num(pt, 'y') ?? 0) - oy)]), ...(id ? { sh3dId: id } : {}) };
  });

  P.layout.walls = walls; P.layout.doors = doors; P.layout.rooms = rooms; P.layout.furniture = furniture;
  // a new Project: every Стая is new, nothing is refused yet (§14 т. 16–17)
  rows.push(...suggestions(P, rooms));
  const version = num(home, 'version');
  P.sh3d = { file: opts.file, version: version ?? null, level, origin: [ox, oy] };
  const counts: ImportCounts = { walls: walls.length, arcWalls, doors: doorN, windows: windowN, rooms: rooms.length, furniture: furniture.length, unattached: rows.filter((r) => r.kind === 'unattached').length };
  P.report = { at: opts.now ?? new Date().toISOString(), file: opts.file, counts: { ...counts }, rows };
  return { project: P, counts, levels: levels.map(({ height: _, ...l }) => l), level };
}

// --- the file

/** The text of `Home.xml` in the ZIP; nothing else is unpacked (§14 т. 1). */
function homeXml(bytes: Uint8Array): string {
  let files;
  try { files = unzipSync(bytes, { filter: (f) => f.name === 'Home.xml' }); } catch {
    throw new Sh3dError('Файлът не е от Sweet Home 3D: не е ZIP.');
  }
  const xml = files['Home.xml'];
  if (!xml) throw new Sh3dError('Във файла няма Home.xml. Отворете го и го запишете отново с нова версия на Sweet Home 3D.');
  return new TextDecoder().decode(xml);
}

function parseXml(text: string, parser: DOMParser): Document {
  let doc: Document | null = null;
  try { doc = parser.parseFromString(text, 'application/xml'); } catch { /* below */ }
  if (!doc?.documentElement || doc.documentElement.nodeName !== 'home' || doc.getElementsByTagName('parsererror').length) {
    throw new Sh3dError('Home.xml във файла не се чете.');
  }
  return doc;
}

/** The level to take: the one asked for, else the one selected in the file, else the lowest (§14 т. 4). */
function pickLevel(home: Element, levels: { id: string; elevation: number; elevationIndex: number }[], asked: string | null | undefined): string | null {
  if (!levels.length) return null;
  const has = (id: string | null | undefined) => !!id && levels.some((l) => l.id === id);
  if (has(asked)) return asked!;
  const selected = attr(home, 'selectedLevel');
  if (has(selected)) return selected;
  return [...levels].sort((a, b) => a.elevation - b.elevation || a.elevationIndex - b.elevationIndex)[0]!.id;
}

/** Every piece of furniture, door and light, also inside groups at any depth, with the level it is on. */
function furnitureOf(home: Element): { el: Element; level: string | null }[] {
  const out: { el: Element; level: string | null }[] = [];
  const walk = (parent: Element, level: string | null) => {
    for (const el of children(parent)) {
      const lv = attr(el, 'level') ?? level;
      if (el.nodeName === 'furnitureGroup') walk(el, lv);
      else if (el.nodeName === 'pieceOfFurniture' || el.nodeName === 'doorOrWindow' || el.nodeName === 'light') out.push({ el, level: lv });
    }
  };
  walk(home, null);
  return out;
}

/** A door or a window: `doorOrWindow`, or the older `pieceOfFurniture doorOrWindow="true"`. */
function isOpening(el: Element): boolean {
  return el.nodeName === 'doorOrWindow' || attr(el, 'doorOrWindow') === 'true';
}

// --- doors and windows (§14 т. 5)

interface Opening {
  kind: OpeningKind;
  name: string;
  sh3dId: string | null;
  /** the centre of the part in the wall, cm */
  c: Pt;
  angle: number;
  /** width of the opening and the half depth of the piece, cm */
  w: number;
  halfDepth: number;
  /** bottom and top of the opening from the floor, cm */
  bottom: number;
  top: number;
}

/**
 * The opening of a door or a window. The centre (x, y) of the piece is not on
 * the axis of the wall: the part that sits in the wall is moved back by
 * `wallDistance` and is `wallThickness` deep, both parts of the depth; across,
 * the opening is `wallWidth` wide from `wallLeft`, both parts of the width.
 * Upwards `wallHeight` from `wallTop` under the top, both parts of the height.
 */
function opening(el: Element): Opening {
  const x = num(el, 'x') ?? 0, y = num(el, 'y') ?? 0, angle = num(el, 'angle') ?? 0;
  const width = num(el, 'width') ?? 0, depth = num(el, 'depth') ?? 0, height = num(el, 'height') ?? 0, elevation = num(el, 'elevation') ?? 0;
  const wT = num(el, 'wallThickness') ?? 1, wD = num(el, 'wallDistance') ?? 0;
  const wW = num(el, 'wallWidth') ?? 1, wL = num(el, 'wallLeft') ?? 0;
  const wH = num(el, 'wallHeight') ?? 1, wTop = num(el, 'wallTop') ?? 0;
  const back = (wD + wT / 2 - 0.5) * depth, across = (wL + wW / 2 - 0.5) * width;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const top = elevation + height * (1 - wTop), bottom = top - height * wH;
  const catalog = (attr(el, 'catalogId') ?? '').toLowerCase();
  const kind: OpeningKind = catalog.includes('window') ? 'window' : catalog.includes('door') ? 'door' : bottom >= WINDOW_SILL ? 'window' : 'door';
  return {
    kind, name: attr(el, 'name') ?? '', sh3dId: attr(el, 'id'),
    c: { x: x + cos * across - sin * back, y: y + sin * across + cos * back }, angle,
    w: width * wW, halfDepth: depth / 2, bottom, top,
  };
}

/**
 * The wall the opening is in: parallel to it within 5° (modulo π), its centre no
 * further from the axis than th/2 + max(2 cm, depth/2), and at least half of its
 * width on the wall. The largest overlap wins, then the nearest. Null when none.
 */
function attach(o: Opening, walls: Segment[]): { i: number; s: number } | null {
  let best: { i: number; s: number; overlap: number; d: number } | null = null;
  walls.forEach((w, i) => {
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, L = Math.hypot(dx, dy);
    if (L < 1e-6) return;
    let da = Math.abs(Math.atan2(dy, dx) - o.angle) % Math.PI;
    da = Math.min(da, Math.PI - da);
    if (da > (w.arc ? PARALLEL_ARC : PARALLEL)) return;
    const ux = dx / L, uy = dy / L, rx = o.c.x - w.a.x, ry = o.c.y - w.a.y;
    const s = rx * ux + ry * uy, d = Math.abs(rx * uy - ry * ux);
    if (d > w.th / 2 + Math.max(MIN_GAP, o.halfDepth)) return;
    const overlap = o.w > 0 ? Math.max(0, Math.min(L, s + o.w / 2) - Math.max(0, s - o.w / 2)) / o.w : (s >= 0 && s <= L ? 1 : 0);
    if (overlap < MIN_OVERLAP) return;
    if (!best || overlap > best.overlap + 1e-9 || (Math.abs(overlap - best.overlap) <= 1e-9 && d < best.d)) best = { i, s, overlap, d };
  });
  return best;
}

// --- geometry

interface Pt { x: number; y: number }

/** A straight wall of the file, or a piece of a curved one, in cm. */
interface Segment { sh3dId: string | null; a: Pt; b: Pt; th: number; arc: boolean }

/** The value most of them have, null when none has one. */
function commonest(values: (number | null)[]): number | null {
  const n = new Map<number, number>();
  for (const v of values) if (v !== null) n.set(v, (n.get(v) ?? 0) + 1);
  let best: number | null = null;
  for (const [v, k] of n) if (best === null || k > n.get(best)!) best = v;
  return best;
}

/**
 * The points of a curved wall from `a` to `b`. Its circle has the centre on the
 * normal of the chord, at cot(arc/2)·chord/2 from the middle, on the side of
 * +y for a positive arc along +x; the arc goes from `a` by `arc` round it.
 */
function arcPoints(a: Pt, b: Pt, arc: number): Pt[] {
  const dx = b.x - a.x, dy = b.y - a.y, k = 1 / Math.tan(arc / 2) / 2;
  const c = { x: (a.x + b.x) / 2 - k * dy, y: (a.y + b.y) / 2 + k * dx };
  const r = Math.hypot(a.x - c.x, a.y - c.y), start = Math.atan2(a.y - c.y, a.x - c.x);
  const n = Math.max(2, Math.ceil(Math.abs(arc) / ARC_STEP));
  const pts: Pt[] = [a];
  for (let i = 1; i < n; i++) { const t = start + (arc * i) / n; pts.push({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) }); }
  pts.push(b);
  return pts;
}

const round = (v: number, places = 4) => { const f = 10 ** places; return Math.round(v * f) / f || 0; };

// --- the DOM, as both the browser and the tests' parser have it

function children(el: Element, name?: string): Element[] {
  const out: Element[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1 && (!name || n.nodeName === name)) out.push(n as Element);
  return out;
}

function attr(el: Element, name: string): string | null {
  return el.hasAttribute(name) ? el.getAttribute(name) : null;
}

function num(el: Element, name: string): number | null {
  const v = attr(el, name);
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
