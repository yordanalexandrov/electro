import { describe, expect, it } from 'vitest';
import { emptyProject, type Ceiling, type Project } from '@electro/shared';
import {
  ceilingsOverlap, dragCeilingCorner, hitCavityAll, dragLiningEnd, dragZoneEdge, liningAt, liningCorners, newCeiling, newLining, newZone, overlappingCeilings, zoneCorners,
} from './cavity.ts';
import { ceilingAt, ceilingHeightAt } from './geometry.ts';

// A 4 m wall along the x axis, ceiling at 2.6 m.
function flat(): Project {
  const p = emptyProject();
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.2, material: 'brick' });
  return p;
}
const sq = (id: string, x0: number, y0: number, x1: number, y1: number, h = 2.4): Ceiling =>
  ({ id, name: id, pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], h, insulation: false });
const r3 = (v: number) => Math.round(v * 1000) / 1000;

describe('Окачен таван', () => {
  it('gives the height of its gypsum board where it is, and the ceiling of the Project elsewhere', () => {
    const p = flat(); p.ceilings.push(sq('t1', 0, 0, 2, 2, 2.3));
    expect(ceilingAt(p, 1, 1)?.id).toBe('t1');
    expect(ceilingHeightAt(p, 1, 1)).toBe(2.3);
    expect(ceilingHeightAt(p, 3, 1)).toBe(2.6);
  });

  it('is made over the whole of a Стая 20 cm under the slab, or along the corners clicked', () => {
    const p = flat();
    expect(newCeiling(p, [[0, 0], [2, 0], [2, 2]])).toEqual({ pts: [[0, 0], [2, 0], [2, 2]], h: 2.4, insulation: false });
    expect(newCeiling(p, [[0, 0], [2, 0]])).toBeNull();
  });

  it('overlaps another when they cross, when one is inside the other, and when they are the same', () => {
    expect(ceilingsOverlap(sq('a', 0, 0, 2, 2), sq('b', 1, 1, 3, 3))).toBe(true);
    expect(ceilingsOverlap(sq('a', 0, 0, 4, 4), sq('b', 1, 1, 2, 2))).toBe(true);
    expect(ceilingsOverlap(sq('a', 1, 1, 2, 2), sq('b', 0, 0, 4, 4))).toBe(true);
    expect(ceilingsOverlap(sq('a', 0, 0, 2, 2), sq('b', 0, 0, 2, 2))).toBe(true);
  });

  it('does not overlap one it only touches: the step between them is no obstacle', () => {
    expect(ceilingsOverlap(sq('a', 0, 0, 2, 2), sq('b', 2, 0, 4, 2, 2.2))).toBe(false);
    expect(ceilingsOverlap(sq('a', 0, 0, 2, 2), sq('b', 2, 1, 4, 3))).toBe(false);
    expect(ceilingsOverlap(sq('a', 0, 0, 2, 2), sq('b', 3, 3, 4, 4))).toBe(false);
  });

  it('lists the ones that overlap another', () => {
    const p = flat(); p.ceilings.push(sq('a', 0, 0, 2, 2), sq('b', 1, 1, 3, 3), sq('c', 3, 0, 4, 1));
    expect([...overlappingCeilings(p)].sort()).toEqual(['a', 'b']);
  });

  it('moves the corner dragged, on the 10 cm grid', () => {
    const c = sq('a', 0, 0, 2, 2);
    dragCeilingCorner(c, 2, 2.53, 2.96, true);
    expect(c.pts[2]).toEqual([2.5, 3]);
  });
});

describe('Предстенна обшивка', () => {
  it('runs along one wall between two clicks, on the face of the first, on the 10 cm grid', () => {
    const p = flat();
    expect(newLining(p, { wallId: 'w1', t: 0.26, side: -1 }, { wallId: 'w1', t: 0.1 })).toEqual({ wallId: 'w1', side: -1, t1: 0.1, t2: 0.25, depth: 0.05, insulation: false });
  });

  it('is not made across two walls or of no length', () => {
    const p = flat(); p.layout.walls.push({ id: 'w2', name: 'С2', x1: 0, y1: 0, x2: 0, y2: 3, th: 0.2, material: 'brick' });
    expect(newLining(p, { wallId: 'w1', t: 0.2, side: 1 }, { wallId: 'w2', t: 0.5 })).toBeNull();
    expect(newLining(p, { wallId: 'w1', t: 0.2, side: 1 }, { wallId: 'w1', t: 0.21 })).toBeNull();
  });

  it('covers its face of the wall between its ends', () => {
    const p = flat(); p.linings.push({ id: 'p1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0.25, t2: 0.75, depth: 0.05, insulation: true });
    expect(liningAt(p, 'w1', 1, 0.5)?.id).toBe('p1');
    expect(liningAt(p, 'w1', -1, 0.5)).toBeUndefined();
    expect(liningAt(p, 'w1', 1, 0.8)).toBeUndefined();
  });

  it('is a strip in front of the face in the plan, as deep as its cavity and the board', () => {
    const p = flat(); const l = { id: 'p1', name: 'ПО1', wallId: 'w1', side: 1 as const, t1: 0.25, t2: 0.75, depth: 0.05, insulation: false };
    expect(liningCorners(p, l).map((q) => [r3(q.x), r3(q.y)])).toEqual([[1, 0.1], [3, 0.1], [3, 0.163], [1, 0.163]]);
  });

  it('has its ends dragged along the wall, never past each other', () => {
    const p = flat(); const l = { id: 'p1', name: 'ПО1', wallId: 'w1', side: 1 as const, t1: 0.25, t2: 0.75, depth: 0.05, insulation: false };
    dragLiningEnd(p, l, 2, 0.9); expect(l.t2).toBe(0.9);
    dragLiningEnd(p, l, 1, 0.95); expect(l.t1).toBeCloseTo(0.8875); // 5 cm short of the other end
  });
});

describe('Забранена зона', () => {
  it('is a rectangle on the face of a wall between two clicks on it', () => {
    const p = flat();
    expect(newZone(p, { on: 'wall', wallId: 'w1', side: -1, t: 0.5, z: 1.5 }, { on: 'wall', wallId: 'w1', side: -1, t: 0.25, z: 0.5 }))
      .toEqual({ on: 'wall', wallId: 'w1', side: -1, t1: 0.25, t2: 0.5, z1: 0.5, z2: 1.5 });
  });

  it('is a rectangle on the ceiling or the floor between two clicks there', () => {
    const p = flat();
    expect(newZone(p, { on: 'floor', x: 2, y: 3 }, { on: 'floor', x: 1, y: 1 })).toEqual({ on: 'floor', x1: 1, y1: 1, x2: 2, y2: 3 });
  });

  it('is not made across two surfaces or with no size', () => {
    const p = flat();
    expect(newZone(p, { on: 'floor', x: 2, y: 3 }, { on: 'ceiling', x: 1, y: 1 })).toBeNull();
    expect(newZone(p, { on: 'wall', wallId: 'w1', side: 1, t: 0.5, z: 1 }, { on: 'wall', wallId: 'w1', side: -1, t: 0.2, z: 0.5 })).toBeNull();
    expect(newZone(p, { on: 'floor', x: 2, y: 3 }, { on: 'floor', x: 2, y: 1 })).toBeNull();
  });

  it('is its rectangle in the plan, or a strip on the face of its wall', () => {
    const p = flat();
    expect(zoneCorners(p, { id: 'z', name: 'z', reason: '', on: 'floor', x1: 1, y1: 1, x2: 2, y2: 3 })).toEqual([{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 3 }, { x: 1, y: 3 }]);
    expect(zoneCorners(p, { id: 'z', name: 'z', reason: '', on: 'wall', wallId: 'w1', side: -1, t1: 0.25, t2: 0.5, z1: 0, z2: 1 }).map((q) => [r3(q.x), r3(q.y)]))
      .toEqual([[1, -0.1], [2, -0.1], [2, -0.13], [1, -0.13]]);
  });

  it('has the edges of a zone on a wall dragged, never past each other', () => {
    const p = flat(); const z = { id: 'z', name: 'z', reason: '', on: 'wall' as const, wallId: 'w1', side: 1 as const, t1: 0.25, t2: 0.5, z1: 0.5, z2: 1.5 };
    dragZoneEdge(p, z, 'z2', 2); expect(z.z2).toBe(2);
    dragZoneEdge(p, z, 'z1', 2.5); expect(z.z1).toBeCloseTo(1.95);
    dragZoneEdge(p, z, 't1', 0.1); expect(z.t1).toBe(0.1);
  });
});

describe('„Кое?“ в Плана', () => {
  it('lists the Забранена зона, the Обшивка and the Окачен таван at a place, the last by its outline or, in „Конструкция“, by its inside', () => {
    const p = flat();
    p.ceilings.push(sq('t1', 0, 0, 4, 3));
    p.linings.push({ id: 'p1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0.25, t2: 0.75, depth: 0.05, insulation: false });
    p.zones.push({ id: 'z1', name: 'ЗЗ1', reason: '', on: 'wall', wallId: 'w1', side: 1, t1: 0.4, t2: 0.6, z1: 0, z2: 1 });
    expect(hitCavityAll(p, 2, 0.12, 0.02)).toEqual([{ kind: 'zone', id: 'z1' }, { kind: 'lining', id: 'p1' }]);
    expect(hitCavityAll(p, 2, 1.5, 0.05)).toEqual([]);
    expect(hitCavityAll(p, 2, 1.5, 0.05, true)).toEqual([{ kind: 'ceiling', id: 't1' }]);
    expect(hitCavityAll(p, 3.98, 1.5, 0.05)).toEqual([{ kind: 'ceiling', id: 't1' }]);
  });
});
