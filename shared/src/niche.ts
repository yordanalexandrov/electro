// Ниша (#194, ADR 0006): the slot between a край of an Окачен таван and the wall beside it, with a ЛЕД лента hidden over the edge of
// the board. It is kept only in its лента: the таван, which край of it, from where to where along it and how wide. Its place comes from
// the таван every time, so it follows a moved ъгъл and another height, and the outline of the таван never changes. Pure functions of the
// Project, but for the ones that place or drag a лента.
import { NICHE_GAP, num, type Ceiling, type NicheStrip, type Project, type Wall } from './index.ts';
import { inPoly, isNiche, wallLen, type XY } from './geometry.ts';
import { clamp, cm } from './util.ts';

type Pt = [number, number];
type Poly = readonly (readonly [number, number])[];

/** How far from the face of a wall a край may be for a Ниша, m. */
export const NICHE_NEAR = 0.05;
/** The least and the most a процеп may be, m. */
export const NICHE_GAP_MIN = 0.02, NICHE_GAP_MAX = 0.5;
/** The shortest лента in a Ниша, m. */
export const NICHE_MIN = 0.1;
/** The sine of the angle up to which a край is along a wall: the ъгли are dragged to the centimetre, which turns a short край a little. */
const ALONG = Math.sin(2 * Math.PI / 180);
/** A part of a край with no wall by it shorter than this is only where two walls meet, m. */
const HOLE = 0.05;
const EPS = 1e-6;

/** What a край must be for a Ниша, as every refusal says it. */
const RULE = `Ниша става по край, който е до ${cm(NICHE_NEAR)} см от лице на стена и е успореден на него.`;

/** A край of an Окачен таван: from corner `i` to the next one, its length, the way along it and the way in under the таван. */
interface Edge { a: XY; L: number; u: XY; n: XY }
function edgeOf(c: Ceiling, i: number): Edge | null {
  const p = c.pts[i], q = c.pts[(i + 1) % c.pts.length];
  if (!p || !q) return null;
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < EPS) return null;
  const u = { x: (q[0] - p[0]) / L, y: (q[1] - p[1]) / L }, k = turn(c.pts) < 0 ? -1 : 1;
  return { a: { x: p[0], y: p[1] }, L, u, n: { x: -u.y * k, y: u.x * k } };
}
/** Twice the area of a polygon, under 0 when it goes round the other way. */
function turn(pts: Poly): number {
  let A = 0;
  for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i]!, [x2, y2] = pts[(i + 1) % pts.length]!; A += x1 * y2 - x2 * y1; }
  return A;
}
/** The point `s` m along the край and `d` m in from it. */
const on = (e: Edge, s: number, d: number): XY => ({ x: e.a.x + e.u.x * s + e.n.x * d, y: e.a.y + e.u.y * s + e.n.y * d });
/** The length of a край, m. */
export const edgeLength = (c: Ceiling, edge: number): number => edgeOf(c, edge)?.L ?? 0;
/** The ends of a part of a край, on the outline of the таван. */
export function edgePart(c: Ceiling, edge: number, from: number, to: number): [XY, XY] | null {
  const e = edgeOf(c, edge);
  return e && [on(e, from, 0), on(e, to, 0)];
}

/** The part of a край, from `from` to `to` m along it, a wall is by: its face is `face0` m in under the таван at `from` and `face1` at `to`, under 0 when it is out of it. */
interface Beside { wall: Wall; from: number; to: number; face0: number; face1: number }
/** The walls along a край, however far, with their faces to the таван. */
function parallel(P: Project, e: Edge): Beside[] {
  return P.layout.walls.flatMap((w): Beside[] => {
    const L = wallLen(w); if (L < 0.02 || Math.abs((w.x2 - w.x1) * e.u.y - (w.y2 - w.y1) * e.u.x) / L > ALONG) return [];
    const at = (x: number, y: number) => ({ s: (x - e.a.x) * e.u.x + (y - e.a.y) * e.u.y, d: (x - e.a.x) * e.n.x + (y - e.a.y) * e.n.y });
    const ends = [at(w.x1, w.y1), at(w.x2, w.y2)].sort((p, q) => p.s - q.s) as [{ s: number; d: number }, { s: number; d: number }], [p, q] = ends;
    // a wall goes on by half its thickness past its ends, to close the corner
    const from = Math.max(0, p.s - w.th / 2), to = Math.min(e.L, q.s + w.th / 2);
    const face = (s: number) => p.d + (q.d - p.d) * (s - p.s) / (q.s - p.s) + w.th / 2;
    return to - from > EPS ? [{ wall: w, from, to, face0: face(from), face1: face(to) }] : [];
  });
}
const near = (b: Beside): boolean => Math.max(Math.abs(b.face0), Math.abs(b.face1)) <= NICHE_NEAR + EPS;
/** The parts of a край a Ниша may be along, each with its wall, m along it. */
export function edgeWalls(P: Project, c: Ceiling, edge: number): { wall: Wall; from: number; to: number }[] {
  const e = edgeOf(c, edge);
  return e ? parallel(P, e).filter(near).map(({ wall, from, to }) => ({ wall, from, to })) : [];
}
/** Whether a wall a Ниша may be along is by the край `at` m along it, or no farther than the corner of two walls. */
export const wallAlong = (P: Project, c: Ceiling, edge: number, at: number): boolean => edgeWalls(P, c, edge).some((w) => at >= w.from - HOLE && at <= w.to + HOLE);

/** How a край is called: by its number from 1, the one from the first corner to the second being 1. */
export const edgeName = (c: Ceiling, edge: number): string => `край ${edge + 1} на ${c.name || 'Окачения таван'}`;
/** Why a part of a край is not by a wall; null when all of it is. */
function apart(P: Project, c: Ceiling, edge: number, from: number, to: number): string | null {
  const e = edgeOf(c, edge); if (!e) return 'краят няма дължина';
  const all = parallel(P, e), beside = all.filter(near).sort((p, q) => p.from - q.from).filter((b) => b.to > from + EPS && b.from < to - EPS);
  if (!beside.length) {
    const next = all.filter((b) => b.to > from && b.from < to).map((b) => ({ b, d: Math.max(Math.abs(b.face0), Math.abs(b.face1)) })).sort((p, q) => p.d - q.d)[0];
    return next && next.d < 1 ? `лицето на стена ${next.b.wall.name} е на ${num(next.d * 100, 0)} см от него` : 'до него няма успоредна стена';
  }
  let at = from;
  for (const b of [...beside, { from: to, to }]) { if (b.from - at > HOLE) return `от ${num(at)} до ${num(b.from)} м по него няма стена`; at = Math.max(at, b.to); }
  return null;
}

/** A Ниша on its край: the part of it the лента is along, m, and how far in from the край the face of the wall and the edge of the board are.
 * The процеп is as long as `slot` by the wall: it goes on into an acute ъгъл, where the лента does not. `fits` is false when it leaves no place for the лента. */
interface Place { e: Edge; from: number; to: number; slot: [number, number]; wall: number; board: number; fits: boolean }
/**
 * Where a Ниша with a процеп of `gap` m along a край from `from` to `to` m of it is. It is all inside the outline of the таван: where
 * another край comes into the процеп, as at an acute ъгъл, the лента ends before it.
 */
function placeOn(P: Project, c: Ceiling, edge: number, from: number, to: number, gap: number): Place | null {
  const e = edgeOf(c, edge); if (!e) return null;
  // the wall most of it is along; with none left it is measured from the край
  let wall = 0, most = 0;
  for (const b of parallel(P, e).filter(near)) {
    const p = Math.max(from, b.from), q = Math.min(to, b.to); if (q - p <= most) continue;
    most = q - p; wall = b.face0 + (b.face1 - b.face0) * ((p + q) / 2 - b.from) / (b.to - b.from);
  }
  // of what is told it is shorter only by the few mm of an ъгъл that is not quite square
  const wanted = Math.max(0.01, wall + gap), least = Math.min(NICHE_MIN, to - from) - 0.005;
  // a процеп wider than the таван is drawn as much narrower as it takes, for the лента to stay under it
  for (let board = wanted; board >= 0.01; board /= 2) {
    const [a, b] = clear(c, e, from, to, board), face = Math.min(wall, board);
    if (b - a >= least) return { e, from: a, to: b, slot: slotEnds(c, e, [from, to], [a, b], Math.max(0, face), board), wall: face, board, fits: board === wanted };
  }
  return { e, from, to, slot: [from, to], wall: Math.min(wall, 0.01), board: 0.01, fits: false };
}
/** The ъгли of a таван by a край of it: `s` m along it and `d` m in. */
const cornersBy = (c: Ceiling, e: Edge): { s: number; d: number }[] => c.pts.map(([x, y]) => ({ s: (x - e.a.x) * e.u.x + (y - e.a.y) * e.u.y, d: (x - e.a.x) * e.n.x + (y - e.a.y) * e.n.y }));
/** From where to where a процеп is by the wall, `face` m in from the край, when it is wanted along `all` and its лента is along `line` at the edge of the `board`. */
function slotEnds(c: Ceiling, e: Edge, all: [number, number], line: [number, number], face: number, board: number): [number, number] {
  const wide = face < EPS ? all : clear(c, e, ...all, face), pts = cornersBy(c, e);
  return [0, 1].map((i) => {
    const near = wide[i]!, far = line[i]!;
    if ((i ? near - far : far - near) < EPS) return far;
    // straight from the лента to there, unless the outline of the таван is in the way
    const side = (p: { s: number; d: number }) => ((far - near) * (p.d - face) - (board - face) * (p.s - near)) / Math.hypot(far - near, board - face);
    const cut = pts.some((p, j) => {
      const between = (d: number) => d > face + EPS && d < board - EPS, q = pts[(j + 1) % pts.length]!, a = side(p), b = side(q);
      if (between(p.d) && (i ? a > EPS && p.s < near : a < -EPS && p.s > near)) return (i ? p.s > far : p.s < far);
      return Math.min(a, b) < -EPS && Math.max(a, b) > EPS && between(p.d + (q.d - p.d) * a / (a - b));
    });
    return cut ? far : near;
  }) as [number, number];
}
/** The longest part of a край, between `from` and `to` m along it, with nothing but the таван `depth` m in from it; one of no length when there is none. */
function clear(c: Ceiling, e: Edge, from: number, to: number, depth: number): [number, number] {
  const pts = cornersBy(c, e);
  // where the other краища go through that strip
  const taken = pts.flatMap((p, i): [number, number][] => {
    const q = pts[(i + 1) % pts.length]!, [low, high] = p.d < q.d ? [p, q] : [q, p];
    if (high.d < EPS || low.d > depth - EPS) return [];
    const at = (d: number) => (high.d - low.d < EPS ? low.s : low.s + (high.s - low.s) * clamp((d - low.d) / (high.d - low.d), 0, 1));
    const a = at(0), b = high.d - low.d < EPS ? high.s : at(depth);
    return [[Math.min(a, b), Math.max(a, b)]];
  }).sort((p, q) => p[0] - q[0]);
  let best: [number, number] = [from, from], at = from;
  for (const [a, b] of [...taken, [to, to] as const]) {
    const end = Math.min(a, to), mid = on(e, (at + end) / 2, depth / 2);
    if (end - at > best[1] - best[0] + EPS && inPoly(c.pts, mid.x, mid.y)) best = [at, end];
    at = Math.max(at, b);
  }
  return best;
}
/** What is said when the процеп leaves no place for the лента. */
const tight = (gap: number): string => `при процеп ${cm(gap)} см в очертанието на тавана остават под ${cm(NICHE_MIN)} см за лентата`;
/** The length of a new лента in a Ниша along a край, from `from` to `to` m of it: less than that where it meets another край at an acute ъгъл. */
export function nicheLength(P: Project, c: Ceiling, edge: number, from: number, to: number): number {
  const o = placeOn(P, c, edge, from, to, NICHE_GAP);
  return o ? o.to - o.from : 0;
}

/** Why no Ниша can be along the край, from `from` to `to` m of it, as the user and Claude are told; null when it can. */
export function nicheProblem(P: Project, c: Ceiling, edge: number, from = 0, to = edgeLength(c, edge), gap = NICHE_GAP): string | null {
  const why = apart(P, c, edge, from, to), name = edgeName(c, edge), no = `${name[0]!.toUpperCase()}${name.slice(1)} не става за Ниша: `;
  if (why) return `${no}${why}. ${RULE}`;
  if (to - from < NICHE_MIN - EPS) return `ЛЕД лентата в Ниша е поне ${cm(NICHE_MIN)} см дълга.`;
  return placeOn(P, c, edge, from, to, gap)?.fits ? null : `${no}${tight(gap)}.`;
}

/** What of a лента says where its Ниша is. */
export type NicheSpot = Pick<NicheStrip, 'ceilingId' | 'edge' | 'corners' | 'from' | 'to' | 'gap'>;
/** The таван of a Ниша. */
export const nicheCeiling = (P: Project, s: NicheSpot): Ceiling | undefined => P.ceilings.find((c) => c.id === s.ceilingId);
/** Whether the таван still has the ъгли it had: with one more or one fewer its край may be another. */
const sameEdges = (c: Ceiling, s: NicheStrip): boolean => c.pts.length === s.corners;
/** Why a лента is no longer in its Ниша (Л23); null when it is. */
export function nicheLost(P: Project, s: NicheStrip): string | null {
  const c = nicheCeiling(P, s); if (!c) return 'няма го Окачения ѝ таван';
  if (!sameEdges(c, s)) return `ъглите на ${c.name} са станали ${c.pts.length}, а бяха ${s.corners}: не е ясно кой е нейният край`;
  const L = edgeLength(c, s.edge), why = apart(P, c, s.edge, s.from * L, s.to * L) ?? (placeOfNiche(P, s)?.fits ? null : tight(s.gap));
  return why && `${edgeName(c, s.edge)}: ${why}`;
}

/** A Ниша where it is now. */
function placeOfNiche(P: Project, s: NicheSpot): Place | null {
  const c = nicheCeiling(P, s); if (!c) return null;
  const edge = s.edge % c.pts.length, L = edgeLength(c, edge);
  return placeOn(P, c, edge, s.from * L, s.to * L, s.gap);
}
/** The line of a лента in a Ниша: along the edge of the board. */
export function nicheLine(P: Project, s: NicheSpot): Pt[] {
  const o = placeOfNiche(P, s); if (!o) return [[0, 0], [0, 0]];
  return [on(o.e, o.from, o.board), on(o.e, o.to, o.board)].map((p): Pt => [p.x, p.y]);
}
/** The процеп of a Ниша in the plan: two corners along the face of the wall, then two along the edge of the board. */
export function nicheSlot(P: Project, s: NicheStrip): XY[] {
  const o = placeOfNiche(P, s); if (!o) return [];
  return [on(o.e, o.slot[0], o.wall), on(o.e, o.slot[1], o.wall), on(o.e, o.to, o.board), on(o.e, o.from, o.board)];
}
/** The way in the plan from the лента to the wall it lights. */
export function nicheOut(P: Project, s: NicheStrip): XY { const o = placeOfNiche(P, s); return o ? { x: -o.e.n.x, y: -o.e.n.y } : { x: 0, y: -1 }; }

// the board of an Окачен таван round its Ниши

/** The part of a convex polygon on one side of the line from `a` to `b`: on its left with `side` 1, on its right with −1. */
function half(pts: Pt[], a: Pt, b: Pt, side: 1 | -1): Pt[] {
  const at = (p: Pt) => side * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])), out: Pt[] = [];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!, d = at(p), e = at(q);
    if (d >= 0) out.push(p);
    if ((d > 0 && e < 0) || (d < 0 && e > 0)) { const k = d / (d - e); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
  });
  return out;
}
/** Less than this is no piece of a board, twice the m². */
const DUST = 1e-7;
const some = (pts: Pt[]): boolean => pts.length > 2 && Math.abs(turn(pts)) > DUST;
/** A convex polygon without another, in convex pieces. */
function without(piece: Pt[], hole: Pt[]): Pt[][] {
  const out: Pt[][] = [], round = turn(hole) < 0 ? [...hole].reverse() : hole;
  let rest = piece;
  for (let i = 0; i < round.length; i++) {
    const a = round[i]!, b = round[(i + 1) % round.length]!, off = half(rest, a, b, -1);
    if (some(off)) out.push(off);
    rest = half(rest, a, b, 1);
    if (!some(rest)) return [piece];
  }
  return out;
}
/** A polygon in triangles; null when it crosses itself. */
function triangles(pts: Pt[]): Pt[][] | null {
  const left = turn(pts) < 0 ? [...pts].reverse() : [...pts], out: Pt[][] = [];
  while (left.length > 3) {
    const i = left.findIndex((q, i) => {
      const p = left[(i + left.length - 1) % left.length]!, r = left[(i + 1) % left.length]!, t: Pt[] = [p, q, r];
      return turn(t) > DUST && !left.some((o) => !t.includes(o) && !t.some((c) => c[0] === o[0] && c[1] === o[1]) && inPoly(t, o[0], o[1]));
    });
    if (i < 0) {
      // a corner on a straight run is no corner
      const flat = left.findIndex((q, i) => Math.abs(turn([left[(i + left.length - 1) % left.length]!, q, left[(i + 1) % left.length]!])) <= DUST);
      if (flat < 0) return null;
      left.splice(flat, 1); continue;
    }
    out.push([left[(i + left.length - 1) % left.length]!, left[i]!, left[(i + 1) % left.length]!]); left.splice(i, 1);
  }
  return some(left) ? [...out, left] : out;
}
/** The gypsum board of an Окачен таван as it is seen: its outline, or, with Ниши in it, the pieces left round their процепи. */
export function boardPieces(P: Project, c: Ceiling): Pt[][] {
  const slots = P.devices.flatMap((d): Pt[][] => {
    const o = isNiche(d) && d.ceilingId === c.id ? placeOfNiche(P, d) : null;
    if (!o) return [];
    // out past the край, for nothing of the board to be left by the wall
    const [a, b] = o.slot, out = -NICHE_NEAR - 0.01, face = Math.max(0, o.wall);
    return [[on(o.e, a, out), on(o.e, b, out), on(o.e, b, face), on(o.e, o.to, o.board), on(o.e, o.from, o.board), on(o.e, a, face)].map((p): Pt => [p.x, p.y])];
  });
  if (!slots.length) return [c.pts];
  return slots.reduce<Pt[][]>((pieces, slot) => pieces.flatMap((p) => without(p, slot)), triangles(c.pts) ?? [c.pts]);
}

// placing and dragging

/** A place on a край a click gives: which таван, which край of it, and how far along, m. */
export interface NicheAt { ceilingId: string; edge: number; along: number }
/** The край of an Окачен таван nearest to (x, y) within `tol`, one a Ниша can be along before any other; null when there is none. */
export function nearestEdge(P: Project, x: number, y: number, tol: number): NicheAt | null {
  let best: (NicheAt & { d: number; fits: boolean }) | null = null;
  for (const c of P.ceilings) for (let edge = 0; edge < c.pts.length; edge++) {
    const e = edgeOf(c, edge); if (!e) continue;
    const s = clamp((x - e.a.x) * e.u.x + (y - e.a.y) * e.u.y, 0, e.L), p = on(e, s, 0), d = Math.hypot(p.x - x, p.y - y); if (d > tol) continue;
    const fits = wallAlong(P, c, edge, s);
    if (!best || (fits === best.fits ? d < best.d : fits)) best = { ceilingId: c.id, edge, along: s, d, fits };
  }
  return best && { ceilingId: best.ceilingId, edge: best.edge, along: best.along };
}
/**
 * How far along a край (x, y) is, m. With `snap` it goes to an end of the край within that much, for the лента to take all of it, else
 * on the 10 cm from its first corner; without it (null) to the centimetre.
 */
export function alongEdge(c: Ceiling, edge: number, x: number, y: number, snap: number | null): number {
  const e = edgeOf(c, edge); if (!e) return 0;
  const s = clamp((x - e.a.x) * e.u.x + (y - e.a.y) * e.u.y, 0, e.L);
  if (snap !== null) for (const end of [0, e.L]) if (Math.abs(s - end) <= snap) return end;
  return clamp(Math.round(s * (snap === null ? 100 : 10)) / (snap === null ? 100 : 10), 0, e.L);
}
/** Where a лента from `from` to `to` m along a край is, but for its процеп. */
export function nicheOn(c: Ceiling, edge: number, from: number, to: number): Omit<NicheSpot, 'gap'> {
  const L = edgeLength(c, edge) || 1;
  return { ceilingId: c.id, edge, corners: c.pts.length, from: clamp(from / L, 0, 1), to: clamp(to / L, 0, 1) };
}
/** Changes where a лента is along its край, but not to where there is no wall: there it stays as it was. */
function along(P: Project, s: NicheStrip, change: () => void): void {
  const { from, to } = s, lost = nicheLost(P, s); change();
  if (!lost && nicheLost(P, s)) { s.from = from; s.to = to; }
}
/** Moves an end of a лента along its край to (x, y), at least `NICHE_MIN` from the other one. */
export function dragNicheEnd(P: Project, s: NicheStrip, end: 'from' | 'to', x: number, y: number, snap: number | null): void {
  const c = nicheCeiling(P, s), L = c ? edgeLength(c, s.edge) : 0; if (!c || L < NICHE_MIN) return;
  const v = alongEdge(c, s.edge, x, y, snap) / L, k = NICHE_MIN / L;
  along(P, s, () => { if (end === 'from') s.from = clamp(v, 0, Math.max(0, s.to - k)); else s.to = clamp(v, Math.min(1, s.from + k), 1); });
}
/** Slides a лента along its край by the move (dx, dy) in the plan from where it was, `from`–`to`; its length stays. */
export function slideNiche(P: Project, s: NicheStrip, was: { from: number; to: number }, dx: number, dy: number, snap: boolean): void {
  const c = nicheCeiling(P, s), e = c && edgeOf(c, s.edge); if (!e) return;
  const by = dx * e.u.x + dy * e.u.y, k = clamp((snap ? Math.round(by * 10) / 10 : Math.round(by * 100) / 100) / e.L, -was.from, 1 - was.to);
  along(P, s, () => { s.from = clamp(was.from + k, 0, 1); s.to = clamp(was.to + k, 0, 1); });
}
/** A процеп as it may be, m. */
export const clampGap = (v: number): number => clamp(Math.round(v * 1000) / 1000, NICHE_GAP_MIN, NICHE_GAP_MAX);
