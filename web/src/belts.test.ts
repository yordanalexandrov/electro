import { describe, expect, it } from 'vitest';
import { emptyProject, sampleProject, type CablePoint, type Project } from '@electro/shared';
import { frameFromTemplate } from './frames.ts';
import {
  cornerPoints, levelHeight, levelSurface, routeFindings, snapCeilingAngle, snapFloor, snapToBelts, wallZones,
} from './belts.ts';

// One 4 m wall along the x axis, ceiling at 2.5 m, a socket 1 m from its start at 30 cm
// and a 1 m wide door, 2 m high, centred at 3 m. A second wall goes down from its end.
function room(): Project {
  const p = emptyProject();
  p.layout.H = 2.5;
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1, material: 'brick' });
  p.layout.walls.push({ id: 'w2', name: 'С2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.1, material: 'brick' });
  p.layout.doors.push({ id: 'o1', wallId: 'w1', t: 0.75, w: 1, h: 2, kind: 'door', z: 0 });
  p.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.25, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  p.devices.push({ id: 't1', type: 'panel', name: 'Т1', wallId: 'w2', t: 0.5, side: 1, z: 1.5 });
  return p;
}
const wall = (P: Project, id = 'w1') => P.layout.walls.find((w) => w.id === id)!;
const din = (P: Project) => { P.settings.beltProfile = 'din'; return P; };
const W = (t: number, z: number, wallId = 'w1'): CablePoint => ({ kind: 'wall', wallId, t, z, side: 1 });
const cable = (P: Project, points: CablePoint[]) => ({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '', circuitId: null, points });
const round = (o: { u: number; z: number }) => ({ u: Math.round(o.u * 1000) / 1000, z: Math.round(o.z * 1000) / 1000 });

describe('Поясите на стена', () => {
  it('by Наредба № 3 lie 200 mm under the ceiling and over the floor, and up to 200 mm round a door', () => {
    const zones = wallZones(room(), wall(room()), 'n3').map((z) => ({ ...z, u0: +z.u0.toFixed(3), u1: +z.u1.toFixed(3), z0: +z.z0.toFixed(3), z1: +z.z1.toFixed(3), at: +z.at.toFixed(3) }));
    expect(zones).toEqual(expect.arrayContaining([
      expect.objectContaining({ dir: 'h', u0: 0, u1: 4, z0: 0, z1: 0.3, at: 0.2 }),
      expect.objectContaining({ dir: 'h', u0: 0, u1: 4, z0: 2.2, z1: 2.5, at: 2.3 }),
      expect.objectContaining({ dir: 'v', u0: 2.3, u1: 2.5, at: 2.4 }),
      expect.objectContaining({ dir: 'v', u0: 3.5, u1: 3.7, at: 3.6 }),
      expect.objectContaining({ dir: 'h', u0: 2.3, u1: 3.7, z0: 2, z1: 2.2 }),
    ]));
  });

  it('by DIN 18015-3 are 15–45 cm from ceiling and floor and 10–30 cm from doors and corners', () => {
    const P = room();
    const zones = wallZones(P, wall(P), 'din').map((z) => [z.dir, +z.u0.toFixed(3), +z.u1.toFixed(3), +z.z0.toFixed(3), +z.z1.toFixed(3), +z.at.toFixed(3)]);
    expect(zones).toEqual(expect.arrayContaining([
      ['h', 0, 4, 0.15, 0.45, 0.3],
      ['h', 0, 4, 2.05, 2.35, 2.2],
      ['v', 2.2, 2.4, 0, 2.5, 2.3],
      ['v', 3.6, 3.8, 0, 2.5, 3.7],
      ['v', 0.1, 0.3, 0, 2.5, 0.2],
      ['v', 3.7, 3.9, 0, 2.5, 3.8],
    ]));
  });
});

describe('Прилепване по стена', () => {
  it('pulls a height near a belt onto its line', () => {
    const P = room();
    expect(round(snapToBelts(P, wall(P), 1.7, 2.26, 'n3', 0.1))).toEqual({ u: 1.7, z: 2.3 });
    expect(snapToBelts(P, wall(P), 1.7, 2.26, 'n3', 0.1).label).toBe('пояс под тавана');
  });

  it('pulls the place along the wall onto the vertical over a Рамка', () => {
    const P = room();
    const s = snapToBelts(P, wall(P), 1.04, 1.2, 'n3', 0.1);
    expect(round(s)).toEqual({ u: 1, z: 1.2 });
    expect(s.label).toBe('вертикала на К1');
  });

  it('leaves a point far from every line where it is', () => {
    const P = room();
    expect(round(snapToBelts(P, wall(P), 1.6, 1.2, 'n3', 0.1))).toEqual({ u: 1.6, z: 1.2 });
  });

  it('snaps to other lines with the profile DIN', () => {
    const P = room();
    expect(round(snapToBelts(P, wall(P), 1.7, 2.26, 'din', 0.1))).toEqual({ u: 1.7, z: 2.2 });
  });
});

describe('Прилепване по пода и по тавана', () => {
  it('pulls a floor point near a wall onto the line 150 mm from its face', () => {
    const P = room();
    const s = snapFloor(P, 1.33, 0.12, 0.1);
    expect([+s.x.toFixed(3), +s.y.toFixed(3)]).toEqual([1.33, 0.2]); // face at 0.05, line at 0.2
  });

  it('leaves a floor point in the middle of the room on the grid', () => {
    const s = snapFloor(room(), 1.33, 1.46, 0.1);
    expect([+s.x.toFixed(3), +s.y.toFixed(3)]).toEqual([1.3, 1.5]);
  });

  it('turns a run on the ceiling to 0, 45 or 90° to the nearest wall', () => {
    const P = room();
    const p = snapCeilingAngle(P, { x: 1, y: 1 }, 2.02, 2.1);
    expect([+p.x.toFixed(3), +p.y.toFixed(3)]).toEqual([2.061, 2.061]); // 45°, 1.5 m
    const q = snapCeilingAngle(P, { x: 1, y: 1 }, 2.5, 1.1);
    expect([+q.x.toFixed(3), +q.y.toFixed(3)]).toEqual([2.5, 1]);
  });
});

describe('Нивото в Плана', () => {
  it('gives the height of the belt under the ceiling, over the floor, or of the Рамка', () => {
    const P = room();
    expect(levelHeight(P, 'ceiling', null)).toBeCloseTo(2.3);
    expect(levelHeight(P, 'floor', null)).toBeCloseTo(0.2);
    expect(levelHeight(din(P), 'floor', null)).toBeCloseTo(0.3);
    expect(levelHeight(P, 'frame', 1.1)).toBeCloseTo(1.1);
  });

  it('decides whether a click in a Room is on the ceiling or on the floor', () => {
    const P = room();
    expect(levelSurface(P, 'ceiling', 0.3)).toBe('ceiling');
    expect(levelSurface(P, 'floor', 2.3)).toBe('floor');
    expect(levelSurface(P, 'frame', 0.3)).toBe('floor');
    expect(levelSurface(P, 'frame', 2)).toBe('ceiling');
  });
});

describe('Ъглови точки', () => {
  it('go up the wall to the ceiling before a point on the ceiling', () => {
    const P = room();
    expect(cornerPoints(P, { kind: 'device', deviceId: 'd1' }, { kind: 'ceiling', x: 1, y: 1 }, true))
      .toEqual([W(0.25, 2.5)]);
  });

  it('come down the wall from the ceiling before a point on it', () => {
    const P = room();
    expect(cornerPoints(P, { kind: 'ceiling', x: 1, y: 1 }, W(0.5, 2.3), true)).toEqual([W(0.5, 2.5)]);
  });

  it('go down the wall to the floor before a point in the floor', () => {
    const P = room();
    expect(cornerPoints(P, { kind: 'device', deviceId: 'd1' }, { kind: 'floor', x: 1, y: 0.2 }, true)).toEqual([W(0.25, 0)]);
  });

  it('turn round the corner where two walls meet, at the same height', () => {
    const P = room();
    expect(cornerPoints(P, W(0.5, 2.3), W(0.5, 2.3, 'w2'), true)).toEqual([W(1, 2.3), W(0, 2.3, 'w2')]);
  });

  it('keep a run along a belt horizontal and then go up or down to the point', () => {
    const P = room();
    expect(cornerPoints(P, W(0.5, 2.3), { kind: 'device', deviceId: 'd1' }, true)).toEqual([W(0.25, 2.3)]);
    expect(cornerPoints(P, { kind: 'device', deviceId: 'd1' }, W(0.5, 2.3), true)).toEqual([W(0.25, 2.3)]);
  });

  it('are not added along one wall when snapping is off', () => {
    expect(cornerPoints(room(), W(0.5, 2.3), { kind: 'device', deviceId: 'd1' }, false)).toEqual([]);
  });

  it('are not added between points already in line', () => {
    const P = room();
    expect(cornerPoints(P, W(0.5, 2.3), W(0.1, 2.3), true)).toEqual([]);
    expect(cornerPoints(P, { kind: 'ceiling', x: 1, y: 1 }, { kind: 'ceiling', x: 2, y: 1 }, true)).toEqual([]);
  });
});

describe('Проверките на Трасето', () => {
  it('pass a Cable up from a Рамка to the belt, along it and up to the ceiling', () => {
    const P = room();
    expect(routeFindings(P, cable(P, [{ kind: 'device', deviceId: 'd1' }, W(0.25, 2.3), W(0.5, 2.3), W(0.5, 2.5), { kind: 'ceiling', x: 2, y: 1 }]))).toEqual([]);
  });

  it('Т1: a run on a wall that is neither horizontal nor vertical', () => {
    const P = room();
    expect(routeFindings(P, cable(P, [{ kind: 'device', deviceId: 'd1' }, W(0.5, 2.3)]))).toEqual(['Т1']);
  });

  it('Т2: a horizontal run on a wall outside the belts', () => {
    const P = room();
    expect(routeFindings(P, cable(P, [W(0.1, 1.2), W(0.4, 1.2)]))).toEqual(['Т2']);
  });

  it('Т2: a vertical run away from doors and Рамки', () => {
    const P = room();
    expect(routeFindings(P, cable(P, [W(0.4, 0.2), W(0.4, 2.3)]))).toEqual(['Т2']);
  });

  it('pass a vertical run by the door', () => {
    const P = room();
    expect(routeFindings(P, cable(P, [W(2.4 / 4, 0.2), W(2.4 / 4, 2.3)]))).toEqual([]);
  });

  it('Т4 instead of Т2 with the profile DIN, against its zones', () => {
    const P = din(room());
    expect(routeFindings(P, cable(P, [W(0.1, 1.2), W(0.4, 1.2)]))).toEqual(['Т4']);
    expect(routeFindings(P, cable(P, [W(0.1, 0.3), W(0.4, 0.3)]))).toEqual([]);
    expect(routeFindings(P, cable(P, [W(0.1, 0.2), W(0.4, 0.2)]))).toEqual([]);
    expect(routeFindings(P, cable(P, [W(0.1, 0.1), W(0.4, 0.1)]))).toEqual(['Т4']);
  });

  it('Т3: a Трасе in the floor farther than 150 mm from the wall', () => {
    const P = room();
    expect(routeFindings(P, cable(P, [W(0.25, 0), { kind: 'floor', x: 1, y: 0.2 }, { kind: 'floor', x: 3, y: 0.2 }]))).toEqual([]);
    expect(routeFindings(P, cable(P, [{ kind: 'floor', x: 1, y: 0.2 }, { kind: 'floor', x: 1, y: 1.5 }]))).toEqual(['Т3']);
  });

  it('report each Проверка once for a Cable', () => {
    const P = room();
    expect(routeFindings(P, cable(P, [W(0.1, 1.2), W(0.4, 1.2), W(0.4, 1.0), W(0.6, 1.0)]))).toEqual(['Т2']);
  });
});

describe('примерният Проект', () => {
  it('has no Трасе that breaks Т1–Т4 by Наредба № 3', () => {
    const P = sampleProject();
    expect(P.cables.flatMap((c) => routeFindings(P, c).map((f) => `${f} ${c.name}`))).toEqual([]);
  });
});
