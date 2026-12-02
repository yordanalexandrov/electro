export const fmt = (v: number, d = 2): string => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('.', ',');
export const cm = (v: number): number => Math.round(v * 100);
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
export const esc = (s: unknown): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
/** A small square in `colour`, before the name of a Верига or a Cable. */
export const swatch = (colour: string): string => `<span class="swatch" style="background:${esc(colour)}"></span>`;
export const numIn = (v: unknown): number => parseFloat(String(v).replace(',', '.'));
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/**
 * Saves `blob` as the file `name`: a Blob URL on a temporary `<a download>` that is clicked
 * and removed. Unlike a `data:` URL this works on a phone and for large files. The URL is
 * freed later, not at once: iOS Safari reads the blob only after its download sheet, so
 * an early revoke gives an empty file (FileSaver.js waits 40 s for the same reason).
 */
export function downloadFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 40_000);
}

/** A base64 `data:` URL (from `canvas.toDataURL`) as a Blob, for `downloadFile`. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head = '', b64 = ''] = dataUrl.split(',', 2);
  const type = /^data:([^;,]+)/.exec(head)?.[1] ?? '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** `fn`, run once `ms` after the last of a burst of calls. */
export function debounce(fn: () => void, ms: number): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  return () => { clearTimeout(t); t = setTimeout(fn, ms); };
}
