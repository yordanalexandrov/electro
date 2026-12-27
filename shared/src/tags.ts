// The names on a drawing that is only looked at (`tags` of the scenes): each Кабел and wall once, on its line
// or beside it with a leader, and each Стая, Окачен таван, Греда and Забранена зона inside it, where they
// cover the least. The app does not write them, as there an object is clicked; the pictures for Claude do.
import { inPoly, type XY } from './geometry.ts';
import type { Ink } from './ink.ts';
import { el, text, type TextStyle } from './svg.ts';

export interface Box { x0: number; y0: number; x1: number; y1: number }
/** A Кабел or a wall as it is drawn: its name, its colour and its lines, px. */
export interface NamedLine { name: string; colour: string; lines: XY[][]; /** it is seen through the wall */ faint?: boolean }
/** Something with an outline, px, and the badge that goes with its name. */
export interface NamedArea { name: string; colour: string; pts: XY[]; badge?: (x: number, y: number) => string }

/** What the names are put on and around; the drawing fills it as it goes. */
export class Tags {
  readonly lines: NamedLine[] = [];
  readonly areas: NamedArea[] = [];
  /** the symbols, texts and badges the names keep clear of */
  readonly taken: Box[] = [];

  /** Every name as markup, inside W × H, over the rest of the drawing. */
  render(W: number, H: number, ink: Ink): string {
    const boxes = [...this.taken];
    return lineNames(this.lines, boxes, W, H, ink) + areaNames(this.areas, this.lines, boxes, W, H, ink);
  }
}
/** `text` on a patch of the paper, to be read over lines. */
export function patched(x: number, y: number, str: string, t: TextStyle, ink: Ink): string {
  return patch(textBox(x, y, str, t), ink) + text(x, y, str, t);
}
const patch = (b: Box, ink: Ink): string => el('rect', { x: b.x0 - 1, y: b.y0, width: b.x1 - b.x0 + 2, height: b.y1 - b.y0, rx: 2, fill: ink.paper, 'fill-opacity': 0.75 });

const SIZE = 11, PAD = 3, HIGH = SIZE + 4;
/** A letter of the mono font is this wide of its size. */
const LETTER = 0.6;
/** How far apart the places tried along a line are, and how far from the line, px. */
const STEP = 14, OFFSETS = [0, 16, 30, 46, 64];

const overlap = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
export const boxAt = (x: number, y: number, half: number): Box => ({ x0: x - half, y0: y - half, x1: x + half, y1: y + half });

/** The space a text takes, as `text` of svg.ts puts it. */
export function textBox(x: number, y: number, str: string, t: Pick<TextStyle, 'size' | 'align' | 'base'>): Box {
  const w = [...str].length * t.size * LETTER, h = t.size * 1.2;
  const x0 = t.align === 'center' ? x - w / 2 : t.align === 'left' ? x : x - w;
  const y0 = t.base === 'middle' ? y - h / 2 : t.base === 'top' ? y : y - h;
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}
/** The length of a–b inside the box, px. */
function inside(b: Box, p: XY, q: XY): number {
  let t0 = 0, t1 = 1;
  for (const [from, d, lo, hi] of [[p.x, q.x - p.x, b.x0, b.x1], [p.y, q.y - p.y, b.y0, b.y1]] as const) {
    if (Math.abs(d) < 1e-9) { if (from < lo || from > hi) return 0; continue; }
    const a = (lo - from) / d, c = (hi - from) / d;
    t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(q.x - p.x, q.y - p.y) : 0;
}

/** The names of `cables`, clear of `boxes` where there is room, and added to them. One with nothing in the drawing is not named. */
function lineNames(cables: readonly NamedLine[], boxes: Box[], W: number, H: number, ink: Ink): string {
  const leaders: { from: XY; to: XY }[] = [];
  const spots = cables.flatMap((cable) => {
    const at = cable.lines.flatMap((pts) => pts.slice(1).flatMap((b, i) => along(pts[i]!, b))).filter((s) => s.x >= 0 && s.y >= 0 && s.x <= W && s.y <= H);
    return at.length ? [{ cable, at }] : [];
  });
  // a Кабел with few places to choose from goes first
  spots.sort((a, b) => a.at.length - b.at.length);
  const out: string[] = [], tags: string[] = [];
  for (const { cable, at } of spots) {
    const w = [...cable.name].length * SIZE * LETTER + PAD * 2;
    let best: { cost: number; box: Box; from: XY; to: XY } | undefined;
    for (const [k, off] of OFFSETS.entries()) {
      for (const s of at) for (const dir of off ? [1, -1] : [1]) {
        // beside a level line the name is above or below it, beside an upright one left or right of it
        const reach = off + (off && Math.abs(s.nx) > 0.5 ? w / 2 - HIGH / 2 : 0);
        const c = { x: s.x + s.nx * reach * dir, y: s.y + s.ny * reach * dir };
        const box = { x0: c.x - w / 2, y0: c.y - HIGH / 2, x1: c.x + w / 2, y1: c.y + HIGH / 2 };
        if (box.x0 < 1 || box.y0 < 1 || box.x1 > W - 1 || box.y1 > H - 1) continue;
        let cost = k * 12;
        for (const b of boxes) cost += overlap(box, b) * 2;
        for (const l of leaders) cost += inside(box, l.from, l.to) * 3;
        if (cost >= (best?.cost ?? Infinity)) continue;
        // a name over another Кабел reads as the name of that one
        for (const other of cables) if (other !== cable) for (const pts of other.lines) for (let i = 1; i < pts.length; i++) cost += inside(box, pts[i - 1]!, pts[i]!);
        if (off) for (const b of boxes) cost += inside(b, s, c) * 2;
        if (cost < (best?.cost ?? Infinity)) best = { cost, box, from: s, to: c };
      }
      if (best && best.cost <= (k + 1) * 12) break; // farther away costs more
    }
    if (!best) continue;
    const { box, from, to } = best;
    boxes.push(box);
    if (from.x !== to.x || from.y !== to.y) {
      leaders.push({ from, to });
      out.push(el('line', { x1: from.x, y1: from.y, x2: to.x, y2: to.y, stroke: cable.colour, 'stroke-width': 1 }), el('circle', { cx: from.x, cy: from.y, r: 2, fill: cable.colour }));
    }
    tags.push(`<g${cable.faint ? ' opacity="0.6"' : ''}>`, el('rect', { x: box.x0, y: box.y0, width: w, height: HIGH, rx: 2, fill: ink.dev, 'fill-opacity': 0.92, stroke: cable.colour, 'stroke-width': 1 }),
      text((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2 + 0.5, cable.name, { fill: ink.fg, size: SIZE, family: ink.mono, align: 'center', base: 'middle' }), '</g>');
  }
  return [...out, ...tags].join('');
}

/** The names of `areas`, each inside its outline as near to its middle as there is room. */
function areaNames(areas: readonly NamedArea[], lines: readonly NamedLine[], boxes: Box[], W: number, H: number, ink: Ink): string {
  const out: string[] = [];
  for (const a of areas) {
    const xs = a.pts.map((p) => p.x), ys = a.pts.map((p) => p.y), outline = a.pts.map((p) => [p.x, p.y] as const);
    const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(W, Math.max(...xs)), y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(H, Math.max(...ys));
    if (x1 <= x0 || y1 <= y0) continue;
    const w = [...a.name].length * SIZE * LETTER, side = a.badge ? 20 : 0, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    let best: { cost: number; box: Box } | undefined;
    // outwards from the middle of what is seen of it, on a grid that has the middle on it
    const nx = Math.min(40, Math.floor((x1 - x0) / 2 / STEP)), ny = Math.min(40, Math.floor((y1 - y0) / 2 / STEP));
    for (let i = -nx; i <= nx; i++) for (let j = -ny; j <= ny; j++) {
      const x = mx + i * STEP, y = my + j * STEP;
      const box = { x0: x - w / 2, y0: y - HIGH / 2, x1: x + w / 2 + side, y1: y + HIGH / 2 };
      if (box.x0 < 1 || box.y0 < 1 || box.x1 > W - 1 || box.y1 > H - 1) continue;
      let cost = Math.hypot(x - mx, y - my) * 0.05;
      for (const [cx, cy] of [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]] as const) if (!inPoly(outline, cx, cy)) cost += 40;
      for (const b of boxes) cost += overlap(box, b) * 2;
      if (cost >= (best?.cost ?? Infinity)) continue;
      for (const l of lines) for (const pts of l.lines) for (let k = 1; k < pts.length; k++) cost += inside(box, pts[k - 1]!, pts[k]!);
      if (cost < (best?.cost ?? Infinity)) best = { cost, box };
    }
    if (!best) continue;
    const b = best.box, x = b.x0 + w / 2, y = (b.y0 + b.y1) / 2;
    boxes.push(b);
    out.push(patched(x, y, a.name, { fill: a.colour, size: SIZE, family: ink.mono, align: 'center', base: 'middle' }, ink), a.badge?.(b.x1 - 9, y) ?? '');
  }
  return out.join('');
}

/** Points along a–b, from its middle outwards, with the normal of the line there. */
function along(a: XY, b: XY): (XY & { nx: number; ny: number })[] {
  const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 1) return [];
  const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, n = Math.floor(L / 2 / STEP), out = [];
  for (let i = 0; i <= n; i++) for (const s of i ? [1, -1] : [1]) { const t = 0.5 + s * i * STEP / L; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx, ny }); }
  return out;
}
