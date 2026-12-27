import { describe, expect, it } from 'vitest';
import { LIGHT_INK } from './ink.ts';
import { renderPlan } from './planSvg.ts';
import { sampleProject } from './sample.ts';

const S = sampleProject();
const plan = (tags: boolean) => renderPlan({
  S, view: { s: 170, ox: 85, oy: 85 }, W: 1530, H: 1190, colors: LIGHT_INK,
  sel: null, draft: null, snap: null, showGrid: false, showLabels: true, byFinger: true, draftColor: '', tags,
});
const texts = (svg: string) => [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);

describe('the names on a drawing that is only looked at', () => {
  it('names every Кабел and wall once', () => {
    const all = texts(plan(true));
    for (const c of S.cables) expect(all.filter((t) => t === c.name), c.name).toHaveLength(1);
    for (const w of S.layout.walls) expect(all.filter((t) => t.startsWith(w.name + ' · ')), w.name).toHaveLength(1);
  });

  it('keeps the names apart', () => {
    const boxes = [...plan(true).matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="15"/g)].map((m) => m.slice(1).map(Number) as [number, number, number]);
    expect(boxes).toHaveLength(S.cables.length + S.layout.walls.length);
    boxes.forEach(([x, y, w], i) => boxes.slice(i + 1).forEach(([x2, y2, w2]) => {
      expect(x + w <= x2 || x2 + w2 <= x || Math.abs(y - y2) >= 15, `(${x}, ${y}) and (${x2}, ${y2})`).toBe(true);
    }));
  });

  it('writes no names of Кабели in the app', () => {
    expect(texts(plan(false)).filter((t) => S.cables.some((c) => c.name === t))).toEqual([]);
  });
});
