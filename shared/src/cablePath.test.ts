import { describe, expect, it } from 'vitest';
import { emptyProject, type CablePoint, type Project } from './index.ts';
import { cablePath } from './cablePath.ts';

// A Греда 20 cm wide and 60 cm deep along y = 2 under a ceiling at 2.7 m, with an Отвор at x = 2, 2.4 m high.
function flat(): Project {
  const p = emptyProject();
  p.layout.H = 2.7;
  p.beams.push({ id: 'b1', name: 'Г1', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.2, off: 0, depth: 0.6 });
  p.holes.push({ id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
  return p;
}
const ceil = (x: number, y: number): CablePoint => ({ kind: 'ceiling', x, y });
const hole: CablePoint = { kind: 'hole', holeId: 'o1' };
const line = (p: Project, pts: CablePoint[]) => cablePath(p, pts).map((q) => [q.x, q.y, q.z].map((v) => Math.round(v * 100) / 100));

describe('Кабел през Отвор в 3D', () => {
  it('goes down the face of the Греда, straight through the Отвор and up the other face', () => {
    expect(line(flat(), [ceil(2, 0), hole, ceil(2, 4)])).toEqual([
      [2, 0, 2.69], [2, 1.89, 2.69], [2, 1.89, 2.4], [2, 2, 2.4], [2, 2.11, 2.4], [2, 2.11, 2.69], [2, 4, 2.69],
    ]);
  });

  it('goes on at the height of the Отвор to a lower point, and down there', () => {
    expect(line(flat(), [hole, { kind: 'floor', x: 1, y: 4 }])).toEqual([[2, 2, 2.4], [2, 2.11, 2.4], [1, 4, 2.4], [1, 4, 0.01]]);
  });

  it('is the same the other way round', () => {
    const p = flat(), there = line(p, [ceil(1, 0), hole, ceil(3, 4)]);
    expect(line(p, [ceil(3, 4), hole, ceil(1, 0)])).toEqual(there.reverse());
  });

  it('goes along the depth of a Колона and through the thickness of a стоманобетонна стена', () => {
    const p = flat(); p.beams = [];
    p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 2, w: 0.6, d: 0.4, a: Math.PI / 2 });
    p.holes[0] = { ...p.holes[0]!, host: 'column', hostId: 'k1' };
    expect(line(p, [ceil(0, 2), hole, ceil(4, 2)]).slice(1, -2)).toEqual([[1.79, 2, 2.69], [1.79, 2, 2.4], [2, 2, 2.4], [2.21, 2, 2.4]]);
    p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 2, x2: 4, y2: 2, th: 0.3, material: 'concrete' });
    p.holes[0] = { ...p.holes[0]!, host: 'wall', hostId: 'w1' };
    expect(line(p, [ceil(2, 0), hole, ceil(2, 4)]).slice(1, -2)).toEqual([[2, 1.84, 2.69], [2, 1.84, 2.4], [2, 2, 2.4], [2, 2.16, 2.4]]);
  });

  it('goes through a Колона at a wall along the wall when the Трасе does, not into the wall', () => {
    const p = flat(); p.beams = [];
    p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 0.2, w: 0.4, d: 0.3, a: 0 });
    p.holes[0] = { ...p.holes[0]!, host: 'column', hostId: 'k1', t: 0.75 };
    const through = [[1.79, 0.2, 2.69], [1.79, 0.2, 2.4], [2.1, 0.2, 2.4], [2.21, 0.2, 2.4], [2.21, 0.2, 2.69]];
    expect(line(p, [ceil(1, 0.1), hole, ceil(3, 0.1)]).slice(1, -1)).toEqual(through);
    expect(line(p, [ceil(1, 0.2), hole, ceil(3, 0.2)]).slice(1, -1)).toEqual(through);
  });

  it('still goes round a Греда it crosses without an Отвор', () => {
    expect(line(flat(), [ceil(2, 0), ceil(2, 4)])).toEqual([[2, 0, 2.69], [2, 1.9, 2.69], [2, 1.9, 2.09], [2, 2.1, 2.09], [2, 2.1, 2.69], [2, 4, 2.69]]);
  });
});

describe('Кабел до устройство на тавана в 3D', () => {
  // An Окачен таван at 2.4 m over x = 0…2, the slab at 2.7 m elsewhere; a lamp on each.
  function lamps(): Project {
    const p = flat(); p.beams = []; p.holes = [];
    p.ceilings.push({ id: 't1', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 4], [0, 4]], h: 2.4, insulation: false });
    p.devices.push({ id: 'l1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP20', group: null });
    p.devices.push({ id: 'l2', type: 'light', kind: 'pendant', name: 'Л2', wallId: null, x: 3, y: 1, z: null, power: 15, ip: 'IP20', group: null });
    return p;
  }
  const to = (id: string): CablePoint => ({ kind: 'device', deviceId: id });

  it('goes over the Окачен таван and comes down to the lamp on it', () => {
    expect(line(lamps(), [ceil(1, 3), to('l1')])).toEqual([[1, 3, 2.69], [1, 1, 2.69], [1, 1, 2.39]]);
  });

  it('stays at the slab to a lamp with no Окачен таван over it', () => {
    expect(line(lamps(), [ceil(3, 3), to('l2')])).toEqual([[3, 3, 2.69], [3, 1, 2.69]]);
  });
});
