export const fmt = (v: number, d = 2): string => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('.', ',');
export const cm = (v: number): number => Math.round(v * 100);
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const esc = (s: unknown): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const numIn = (v: unknown): number => parseFloat(String(v).replace(',', '.'));
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** What `downloadFile` needs from the browser; the default is the real one. */
type DownloadEnv = {
  document: { createElement(tag: 'a'): { href: string; download: string; click(): void; remove(): void }; body: { append(el: never): void } };
  URL: { createObjectURL(b: Blob): string; revokeObjectURL(u: string): void };
  setTimeout(f: () => void, ms: number): unknown;
};

/**
 * Saves `blob` as the file `name`: a Blob URL on a temporary `<a download>` that is clicked
 * and removed. Unlike a `data:` URL this works on a phone and for large files. The URL is
 * freed a moment later, once the browser has taken the download.
 */
export function downloadFile(blob: Blob, name: string, env: DownloadEnv = globalThis as unknown as DownloadEnv): void {
  const url = env.URL.createObjectURL(blob);
  const a = env.document.createElement('a');
  a.href = url; a.download = name;
  env.document.body.append(a as never);
  a.click();
  a.remove();
  env.setTimeout(() => env.URL.revokeObjectURL(url), 1000);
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
