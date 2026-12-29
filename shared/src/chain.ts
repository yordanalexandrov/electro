// The order in which „Нощна схема“ goes through a група: one line, Клавиш – лампи – Клавиш, as short as it can be made.
type Point = { x: number; y: number; z: number };
const far = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The Клавиши and the лампи of a група in one line. It starts at a Клавиш; with more of them it ends at another, the two
 * farthest apart, and goes through the rest on its way. Empty when there is nothing to link.
 */
export function chain<T extends Point>(keys: readonly T[], lamps: readonly T[]): T[] {
  if (!keys.length || !lamps.length) return [];
  let start = keys[0]!, end: T | null = null, most = -1;
  keys.forEach((a, i) => { for (const b of keys.slice(i + 1)) if (far(a, b) > most) { most = far(a, b); start = a; end = b; } });
  const line = [start], left = [...keys, ...lamps].filter((p) => p !== start && p !== end);
  while (left.length) {
    const at = line.at(-1)!, next = left.reduce((a, b) => (far(at, b) < far(at, a) ? b : a));
    line.push(next); left.splice(left.indexOf(next), 1);
  }
  if (end) line.push(end);
  // the nearest one each time may go back over its own way: a stretch is turned round while that makes the line shorter
  const last = end ? line.length - 2 : line.length - 1;
  for (let better = true; better;) {
    better = false;
    for (let i = 1; i < last; i++) for (let j = i + 1; j <= last; j++) {
      const after = line[j + 1], a = line[i - 1]!, b = line[i]!, c = line[j]!;
      if (far(a, c) + (after ? far(b, after) : 0) < far(a, b) + (after ? far(c, after) : 0) - 1e-9) { line.splice(i, j - i + 1, ...line.slice(i, j + 1).reverse()); better = true; }
    }
  }
  return line;
}
