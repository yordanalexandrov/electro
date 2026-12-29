// Small helpers that write SVG markup, shared by the Plan and the Разгъвка.
import { esc } from './util.ts';
import { UNRESOLVED_YELLOW } from './ink.ts';

/** A number for an attribute: at most two decimals, no trailing zeros. */
export const num = (v: number): string => String(Math.round(v * 100) / 100);
export type Attrs = Record<string, string | number | undefined>;
export function attrs(a: Attrs): string {
  let s = '';
  for (const [k, v] of Object.entries(a)) if (v !== undefined) s += ` ${k}="${typeof v === 'number' ? num(v) : esc(v)}"`;
  return s;
}
export const el = (tag: string, a: Attrs): string => `<${tag}${attrs(a)}/>`;
/** The path of a LAN розетка in the Plan and the Разгъвка: a triangle around (x, y). */
export const lanMark = (x: number, y: number, r: number): string => `M${num(x)} ${num(y - r)}L${num(x + r)} ${num(y + r * 0.8)}H${num(x - r)}Z`;
/** Where a text sits on its point, as canvas `textAlign` and `textBaseline` named it. */
const ANCHOR = { center: 'middle', left: 'start', right: 'end' } as const;
// the SVG baselines that put the text where the canvas ones did, measured in Chrome to within ~0.5 px
const BASELINE = { middle: 'middle', top: 'hanging', bottom: 'text-after-edge' } as const;
export interface TextStyle { fill: string; size: number; family: string; align: keyof typeof ANCHOR; base: keyof typeof BASELINE; bold?: boolean; transform?: string }
export function text(x: number, y: number, str: string, t: TextStyle): string {
  return `<text${attrs({ x, y, fill: t.fill, 'font-size': t.size, 'font-family': t.family, 'font-weight': t.bold ? 'bold' : undefined, 'text-anchor': ANCHOR[t.align], 'dominant-baseline': BASELINE[t.base], transform: t.transform })}>${esc(str)}</text>`;
}

/**
 * The badge of a Проверка (§10 т. 6): a dot in its `colour` on the `paper`, with its `sign` („!“ or „✓“); a longer
 * sign, the number of a mark in the Пакет („Е1“, „Н1, Н2“, §13 т. 2), on a rounded box as wide as it. It carries
 * the `id` of its object, for a click on it.
 */
export function badge(x: number, y: number, id: string, colour: string, sign: string, c: { paper: string; font: string }): string {
  const w = 6.5 * [...sign].length + 6;
  const back = [...sign].length > 1
    ? el('rect', { x: x - w / 2, y: y - 7, width: w, height: 14, rx: 7, fill: colour, stroke: c.paper, 'stroke-width': 1.5 })
    : el('circle', { cx: x, cy: y, r: 7, fill: colour, stroke: c.paper, 'stroke-width': 1.5 });
  return `<g${attrs({ 'data-badge': id })}>${back}${text(x, y + 0.5, sign, { fill: c.paper, size: 10, family: c.font, align: 'center', base: 'middle', bold: true })}</g>`;
}

/** The yellow dot of an object with a Нерешена стойност (§11 т. 4), at (x, y): small, as the outline is for the Проверки. */
export function unresolvedDot(x: number, y: number, fg: string): string {
  return el('circle', { cx: x, cy: y, r: 4.5, fill: UNRESOLVED_YELLOW, stroke: fg, 'stroke-width': 1, 'data-unresolved': '' });
}
