export const fmt = (v: number, d = 2): string => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('.', ',');
export const cm = (v: number): number => Math.round(v * 100);
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const esc = (s: unknown): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const numIn = (v: unknown): number => parseFloat(String(v).replace(',', '.'));
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
