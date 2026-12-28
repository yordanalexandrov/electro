import { describe, expect, it } from 'vitest';
import { emptyProject, type Project } from './index.ts';
import { inPoly } from './util.ts';
import { describeScene, lookOf, type Block, type VizScene } from './visualization.ts';

/** A wall W1 of 4 m along y = 0, 20 cm thick, in a flat 2,6 m high. */
function flat(): Project {
  const P = emptyProject();
  P.layout.H = 2.6;
  P.layout.walls.push({ id: 'W1', name: 'W1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.2, material: 'brick' });
  return P;
}
const scene = (P: Project): VizScene => describeScene(P, { look: 'model' });
/** What stands at the point (x, y) of the plan, `z` m over the floor. */
const at = (s: VizScene, x: number, y: number, z: number): Block['of'][] => s.blocks.filter((b) => {
  const dx = x - b.x, dy = y - b.y, c = Math.cos(b.a), n = Math.sin(b.a);
  return Math.abs(dx * c + dy * n) <= b.w / 2 && Math.abs(dy * c - dx * n) <= b.d / 2 && z >= b.z0 && z <= b.z1;
}).map((b) => b.of);

describe('Визуализация: „Бял макет“', () => {
  it('leaves a врата an open passage under its lintel', () => {
    const P = flat();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    const s = scene(P);
    expect(at(s, 1, 0, 1)).toEqual([]);
    expect(at(s, 1, 0, 2.3)).toEqual(['wall']);
    expect(at(s, 2, 0, 1)).toEqual(['wall']);
  });

  it('puts glass in a прозорец, over the wall under it', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 });
    const s = scene(P);
    expect(at(s, 2.8, 0, 1.6)).toEqual(['glass']);
    expect(at(s, 3, 0, 0.5)).toEqual(['wall']);
    expect(at(s, 3, 0, 2.4)).toEqual(['wall']);
    // the frame goes round it
    expect(at(s, 2.42, 0, 1.6)).toContain('frame');
  });

  it('shows Греди, Колони and walls of every Материал in one finish', () => {
    const P = flat();
    P.layout.walls.push({ id: 'W2', name: 'W2', x1: 0, y1: 0, x2: 0, y2: 3, th: 0.12, material: 'concrete' }, { id: 'W3', name: 'W3', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.1, material: 'drywall' });
    P.beams.push({ id: 'b', name: 'Г1', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.25, off: 0, depth: 0.35 });
    P.columns.push({ id: 'k', name: 'К1', x: 2, y: 1, w: 0.3, d: 0.3, a: 0 });
    const s = scene(P);
    // the Греда hangs from the ceiling, the Колона goes from the floor up
    expect([at(s, 2, 2, 2.4), at(s, 2, 2, 2.2)]).toEqual([['beam'], []]);
    expect([at(s, 2, 1, 0.1), at(s, 2, 1, 2.5)]).toEqual([['column'], ['column']]);
    expect(new Set(s.blocks.map((b) => b.finish)).size).toBe(1);
  });

  it('puts мебели as boxes of their size where they are, turned as they are', () => {
    const P = flat();
    // a диван 2 × 0,8 m turned by 90°: it is long along y
    P.layout.furniture.push({ name: 'Диван', x: 2, y: 2, w: 2, d: 0.8, h: 0.7, a: Math.PI / 2 });
    const s = scene(P);
    expect(at(s, 2, 2.9, 0.6)).toEqual(['furniture']);
    expect(at(s, 2.9, 2, 0.6)).toEqual([]);
    expect(at(s, 2, 2, 0.8)).toEqual([]);
  });

  it('has a floor of one finish in every Стая, and in the passages between them', () => {
    const P = flat();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 }, { id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 });
    // the Стаи end at the faces of the wall, as Sweet Home 3D has them
    P.layout.rooms.push(
      { id: 'r1', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] },
      { id: 'r2', name: 'Баня', kind: 'bathroom', bonding: false, pts: [[0, -3], [4, -3], [4, -0.1], [0, -0.1]] },
    );
    const s = scene(P), floor = (x: number, y: number) => s.floors.some((f) => inPoly(f.pts, x, y));
    expect([floor(2, 1), floor(2, -1), floor(1, 0), floor(3, 0), floor(2, 5)]).toEqual([true, true, true, false, false]);
    expect(new Set(s.floors.map((f) => f.finish)).size).toBe(1);
  });

  it('says how big the flat is, for the view to take it all in', () => {
    const P = flat();
    P.layout.walls.push({ id: 'W2', name: 'W2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.2, material: 'brick' });
    expect(scene(P).size).toMatchObject({ minx: 0, miny: 0, maxx: 4, maxy: 3, H: 2.6 });
  });

  it('is empty for an empty Проект, with a size to look at', () => {
    const s = scene(emptyProject());
    expect([s.blocks, s.floors]).toEqual([[], []]);
    expect(s.size.maxx).toBeGreaterThan(s.size.minx);
  });

  it('leaves the Проект as it was', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 }, { id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    const before = structuredClone(P);
    scene(P);
    expect(P).toEqual(before);
  });
});

describe('Начин на показване', () => {
  it('is the one kept for the device, or the first when that is not known', () => {
    expect(lookOf('model')).toBe('model');
    expect([lookOf('старо'), lookOf(undefined)]).toEqual(['model', 'model']);
  });
});
