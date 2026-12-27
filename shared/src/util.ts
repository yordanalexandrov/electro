// Numbers and polygons, without the DOM.
export const fmt = (v: number, d = 2): string => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('.', ',');
export const cm = (v: number): number => Math.round(v * 100);
/** Text for HTML or SVG markup. */
export const esc = (s: unknown): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
/** Whether (x, y) is inside the polygon (even-odd rule). */
export function inPoly(pts: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
