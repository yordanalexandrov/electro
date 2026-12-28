// Where to stand in a Стая to see the most of it, and which way to look (spec #161, „Отвътре“): away from the walls and
// the мебели, with the bigger part of the Стая before the eyes. Pure geometry of the outline and the boxes in it.
import { clamp, inPoly } from './util.ts';
import type { XY } from './geometry.ts';
import type { Block } from './visualization.ts';

/** The eyes of who stands on the floor, and how far from them the walls and the мебели are, m. */
export const EYES = 1.6, STEP = 0.25;
/** What is lower than this is stepped on, as a килим, m. */
const STEPPED_ON = 0.1;
/** The ways looked, and how many of them on each side of the middle are seen at once: about 60° together. */
const WAYS = 36, SIDE = 3;

/** How far the point is from a box in the plan; 0 in it. */
export function fromBlock(b: Block, p: XY): number {
  const dx = p.x - b.x, dy = p.y - b.y, c = Math.cos(b.a), n = Math.sin(b.a);
  return Math.hypot(Math.max(0, Math.abs(dx * c + dy * n) - b.w / 2), Math.max(0, Math.abs(dy * c - dx * n) - b.d / 2));
}
/** How far along the way `u` from `p` a segment is; Infinity when it is not met. */
function toEdge(p: XY, u: XY, a: XY, b: XY): number {
  const ex = b.x - a.x, ey = b.y - a.y, k = u.x * ey - u.y * ex;
  if (Math.abs(k) < 1e-9) return Infinity;
  const r = ((a.x - p.x) * ey - (a.y - p.y) * ex) / k, s = ((a.x - p.x) * u.y - (a.y - p.y) * u.x) / k;
  return r >= 0 && s >= 0 && s <= 1 ? r : Infinity;
}

/**
 * The place in the outline `pts` from which the most of it is seen at once, and what is right ahead there: the wall it faces. Where the
 * мебели leave no place a step from them, it is the place farthest from them.
 */
export function roomView(pts: readonly [number, number][], blocks: readonly Block[]): { at: XY; towards: XY } {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
  const mx = (minx + maxx) / 2, my = (miny + maxy) / 2, near = blocks.filter((b) => Math.max(Math.abs(b.x - mx) - (maxx - minx) / 2, Math.abs(b.y - my) - (maxy - miny) / 2) <= (b.w + b.d) / 2 + STEP);
  const inWay = near.filter((b) => b.of !== 'lamp' && b.of !== 'device' && b.of !== 'key' && b.z1 > STEPPED_ON && b.z0 < EYES + STEPPED_ON);
  const step = clamp(Math.sqrt((maxx - minx) * (maxy - miny)) / 20, 0.1, 0.4), places: { p: XY; free: number }[] = [];
  for (let x = minx + step / 2; x < maxx; x += step) for (let y = miny + step / 2; y < maxy; y += step) {
    if (inPoly(pts, x, y)) { const p = { x, y }; places.push({ p, free: Math.min(STEP, ...inWay.map((b) => fromBlock(b, p))) }); }
  }
  const most = Math.max(...places.map((q) => q.free)), edges: [XY, XY][] = pts.map((p, i) => { const q = pts[(i + 1) % pts.length]!; return [{ x: p[0], y: p[1] }, { x: q[0], y: q[1] }]; });
  for (const b of inWay) if (b.z0 < EYES && b.z1 > EYES) {
    const c = Math.cos(b.a), n = Math.sin(b.a), [p, q, r, s] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => ({ x: b.x + i * b.w / 2 * c - j * b.d / 2 * n, y: b.y + i * b.w / 2 * n + j * b.d / 2 * c })) as [XY, XY, XY, XY];
    edges.push([p, q], [q, r], [r, s], [s, p]);
  }
  const ways = Array.from({ length: WAYS }, (_, i) => ({ x: Math.cos(i * 2 * Math.PI / WAYS), y: Math.sin(i * 2 * Math.PI / WAYS) }));
  let best = { at: places[0]?.p ?? { x: xs[0]!, y: ys[0]! }, towards: { x: mx, y: my } }, seen = -1;
  for (const { p, free } of places) {
    if (free < most) continue;
    // what is seen one way is a slice as long as it is clear
    const far = ways.map((u) => Math.min(...edges.map(([a, b]) => toEdge(p, u, a, b))) ** 2);
    ways.forEach((u, i) => {
      let sum = 0; for (let k = -SIDE; k <= SIDE; k++) sum += far[(i + k + WAYS) % WAYS]!;
      if (sum > seen + 1e-6) { const r = Math.sqrt(far[i]!); seen = sum; best = { at: p, towards: { x: p.x + u.x * r, y: p.y + u.y * r } }; }
    });
  }
  return best;
}
