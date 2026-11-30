import { describe, expect, it } from 'vitest';
import { emptyProject, type Project } from '@electro/shared';
import { cableLength, devPos, nearestWall, projWall, sideOf, wallN, wallOff, polyCentroid, bounds, totalsByType } from './geometry.ts';

// One 4 m wall along the x axis, ceiling at 2.6 m.
function room(): Project {
  const p = emptyProject();
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12 });
  return p;
}

describe('cable length', () => {
  it('adds the horizontal run and every vertical drop', () => {
    const p = room();
    p.devices.push(
      { id: 'd1', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.25, side: 1, z: 1.5 },
      { id: 'd2', type: 'light', name: 'Л1', wallId: null, x: 3, y: 2, z: null },
    );
    const c = { id: 'c1', name: 'Каб1', type: '3x1.5', color: '#000', points: [
      { kind: 'device', deviceId: 'd1' },          // (1, 0) at 1.5
      { kind: 'wall', wallId: 'w1', t: 0.25, z: 2.6 }, // straight up 1.1
      { kind: 'ceiling', x: 1, y: 2 },              // 2 across the ceiling
      { kind: 'device', deviceId: 'd2' },          // 2 more to the light
    ] } as const;
    expect(cableLength(p, { ...c, points: [...c.points] })).toBeCloseTo(5.1, 9);
  });

  it('caps heights at the ceiling', () => {
    const p = room();
    p.devices.push({ id: 'd1', type: 'box', name: 'РК1', wallId: 'w1', t: 0, side: 1, z: 3.5 });
    expect(devPos(p, p.devices[0]!)).toEqual({ x: 0, y: 0, z: 2.6 });
  });

  it('totals cable length by cable type', () => {
    const p = room();
    p.cables.push(
      { id: 'a', name: 'a', type: '3x1.5', color: '', points: [{ kind: 'ceiling', x: 0, y: 1 }, { kind: 'ceiling', x: 2, y: 1 }] },
      { id: 'b', name: 'b', type: '3x2.5', color: '', points: [{ kind: 'ceiling', x: 0, y: 1 }, { kind: 'ceiling', x: 0, y: 4 }] },
      { id: 'c', name: 'c', type: '3x1.5', color: '', points: [{ kind: 'ceiling', x: 0, y: 1 }, { kind: 'ceiling', x: 0, y: 2 }] },
    );
    expect(totalsByType(p)).toEqual({ all: 6, by: { '3x1.5': 3, '3x2.5': 3 } });
  });
});

describe('walls', () => {
  const w = { id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12 };

  it('has its normal pointing to the +y side for a wall drawn along +x', () => {
    expect(wallN(w)).toEqual({ x: -0, y: 1 });
    expect(sideOf(w, 2, 1)).toBe(1);
    expect(sideOf(w, 2, -1)).toBe(-1);
  });

  it('projects a point onto the wall and clamps it to the ends', () => {
    expect(projWall(w, 1, 3)).toEqual({ t: 0.25, x: 1, y: 0, d: 3 });
    expect(projWall(w, -2, 0)).toEqual({ t: 0, x: 0, y: 0, d: 2 });
  });

  it('offsets a point to the face of the wall', () => {
    const o = wallOff(w, 0.5, -1, 0.04);
    expect(o.x).toBeCloseTo(2, 9);
    expect(o.y).toBeCloseTo(-0.1, 9);
  });

  it('finds the nearest wall within a distance', () => {
    const p = room();
    p.layout.walls.push({ id: 'w2', name: 'С2', x1: 0, y1: 3, x2: 4, y2: 3, th: 0.12 });
    expect(nearestWall(p, 1, 2.5, 1)?.wall.id).toBe('w2');
    expect(nearestWall(p, 1, 1.5, 1)).toBeNull();
  });
});

describe('plan helpers', () => {
  it('finds the centroid of a room polygon', () => {
    expect(polyCentroid([[0, 0], [4, 0], [4, 2], [0, 2]])).toEqual({ x: 2, y: 1 });
  });

  it('bounds an empty Project with a default 6 × 4 m area', () => {
    expect(bounds(emptyProject())).toEqual({ minx: 0, miny: 0, maxx: 6, maxy: 4, empty: true });
  });
});
