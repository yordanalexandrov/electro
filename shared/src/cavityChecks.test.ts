import { describe, expect, it } from 'vitest';
import { emptyProject, type Cable, type CablePoint, type Project } from './index.ts';
import { cavityFindings, effectivePlace, effectiveSegments, segmentCavity } from './cavityChecks.ts';
import { cableIZ, circuitIZ } from './rating.ts';
import { newSegments } from './segments.ts';
import { routeFindings } from './belts.ts';
import { devPos } from './geometry.ts';
import { validate } from './validate.ts';

// A 4 m wall along the x axis with a room in front of it (y > 0), ceiling at 2.6 m. An Окачен таван
// with insulation over x 0..2 at 2.4 m, and an Обшивка on the room's face from 1 m to 3 m.
function room(): Project {
  const p = emptyProject();
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.2, material: 'brick' });
  p.ceilings.push({ id: 't1', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 3], [0, 3]], h: 2.4, insulation: true });
  p.linings.push({ id: 'p1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0.25, t2: 0.75, depth: 0.05, insulation: false });
  return p;
}
const cable = (points: CablePoint[], segments?: Cable['segments']): Cable => ({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, color: '', circuitId: null, points, segments: segments ?? newSegments(points) });
const W = (t: number, z: number, side = 1): CablePoint => ({ kind: 'wall', wallId: 'w1', t, z, side });

describe('Участък в кухина', () => {
  it('is in the cavity of an Окачен таван when it runs on the ceiling over it', () => {
    const p = room(), c = cable([{ kind: 'ceiling', x: 0.5, y: 1 }, { kind: 'ceiling', x: 1.5, y: 1 }, { kind: 'ceiling', x: 2.4, y: 1 }]);
    expect(segmentCavity(p, c, 0)).toMatchObject({ kind: 'ceiling', ceiling: { id: 't1' } });
    expect(segmentCavity(p, c, 1)).toMatchObject({ kind: 'ceiling' }); // past its edge, but its middle is over it
    expect(segmentCavity(p, cable([{ kind: 'ceiling', x: 2.5, y: 1 }, { kind: 'ceiling', x: 3.5, y: 1 }]), 0)).toBeNull();
  });

  it('is in the cavity of an Окачен таван when it goes down to a lamp in it', () => {
    const p = room();
    p.devices.push({ id: 'l1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP20', group: null });
    expect(segmentCavity(p, cable([{ kind: 'ceiling', x: 0.5, y: 1 }, { kind: 'device', deviceId: 'l1' }]), 0)).toMatchObject({ kind: 'ceiling' });
  });

  it('is in the cavity of an Обшивка when it runs on the face behind it', () => {
    const p = room();
    expect(segmentCavity(p, cable([W(0.3, 0.2), W(0.7, 0.2)]), 0)).toMatchObject({ kind: 'lining', lining: { id: 'p1' } });
    expect(segmentCavity(p, cable([W(0.3, 0.2, -1), W(0.7, 0.2, -1)]), 0)).toBeNull();
    // partly behind it is in its cavity too
    expect(segmentCavity(p, cable([W(0.1, 0.2), W(0.7, 0.2)]), 0)).toMatchObject({ kind: 'lining' });
    expect(segmentCavity(p, cable([W(0.85, 0.2), W(0.95, 0.2)]), 0)).toBeNull();
  });

  it('is in a cavity when only a part of it is, and in the one with вата before one without', () => {
    const p = room();
    // half in the plaster of the slab, half over the Окачен таван with вата
    const c = cable([{ kind: 'ceiling', x: 1, y: 1 }, { kind: 'ceiling', x: 3, y: 1 }], [{ place: 'plaster', conduit: false }]);
    expect(segmentCavity(p, c, 0)).toMatchObject({ kind: 'ceiling', ceiling: { id: 't1' } });
    expect(cableIZ(c, effectiveSegments(p, c)).value).toBe(19.5);
    // a wall run up from the room into the cavity over the gypsum board
    expect(segmentCavity(p, cable([W(0.05, 1), W(0.05, 2.6)]), 0)).toMatchObject({ kind: 'ceiling' });
    // two Окачени тавани: the one with вата wins over the one without, whichever comes first
    p.ceilings[0]!.insulation = false;
    p.ceilings.push({ id: 't2', name: 'ОТ2', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.4, insulation: true });
    expect(segmentCavity(p, c, 0)).toMatchObject({ kind: 'ceiling', ceiling: { id: 't2' } });
  });

  it('is in the cavity of an Окачен таван when it runs on a wall between its gypsum board and the slab', () => {
    const p = room();
    expect(segmentCavity(p, cable([W(0.05, 2.5), W(0.15, 2.5)]), 0)).toMatchObject({ kind: 'ceiling', ceiling: { id: 't1' } });
    expect(segmentCavity(p, cable([W(0.1, 2.5), { kind: 'ceiling', x: 1, y: 1 }]), 0)).toMatchObject({ kind: 'ceiling' });
    // under the gypsum board it is in the room, and on the other face there is no Окачен таван
    expect(segmentCavity(p, cable([W(0.05, 2.3), W(0.15, 2.3)]), 0)).toBeNull();
    expect(segmentCavity(p, cable([W(0.05, 2.5, -1), W(0.15, 2.5, -1)]), 0)).toBeNull();
  });

  it('is in the insulation of a cavity with вата by default, and over it when „над изолацията“ is kept', () => {
    const p = room(), ceiling = { kind: 'ceiling' as const, ceiling: p.ceilings[0]! }, lining = { kind: 'lining' as const, lining: p.linings[0]! };
    expect(effectivePlace(ceiling, 'plaster')).toBe('insulation');
    expect(effectivePlace(ceiling, 'insulation')).toBe('insulation');
    expect(effectivePlace(ceiling, 'cavity')).toBe('cavity');
    // the Обшивка has no вата: a cavity, whatever is kept
    expect(effectivePlace(lining, 'insulation')).toBe('cavity');
  });

  it('out of a cavity is what is kept, „в мазилка“ or „открито“, and a cavity kept there is „в мазилка“', () => {
    expect(effectivePlace(null, 'surface')).toBe('surface');
    expect(effectivePlace(null, 'plaster')).toBe('plaster');
    expect(effectivePlace(null, 'insulation')).toBe('plaster');
  });

  it('gives I_Z by where the участък is: 3×2,5 without a тръба in the вата of an Окачен таван is A1, 19,5 A', () => {
    const p = room(), pts: CablePoint[] = [{ kind: 'ceiling', x: 0.5, y: 1 }, { kind: 'ceiling', x: 1.5, y: 1 }];
    const c = cable(pts, [{ place: 'plaster', conduit: false }]);
    expect(effectiveSegments(p, c)).toEqual([{ place: 'insulation', conduit: false }]);
    expect(cableIZ(c, effectiveSegments(p, c)).value).toBe(19.5);
    expect(cableIZ(cable(pts, [{ place: 'cavity', conduit: false }]), effectiveSegments(p, cable(pts, [{ place: 'cavity', conduit: false }]))).value).toBe(23);
    // the I_Z of a Верига reads the участъци as they are laid
    p.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null });
    p.breakers.push({ id: 'Q1', panelId: 'T', parentId: null, kind: 'mcb', name: 'Q1', In: 16, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
    p.circuits.push({ id: 'V1', breakerId: 'Q1', name: '', kc: null });
    p.cables.push({ ...c, circuitId: 'V1' });
    expect(circuitIZ(p, p.circuits[0]!)?.value).toBe(19.5);
  });
});

describe('Височина под Окачен таван', () => {
  it('puts a lamp on the ceiling over it on its gypsum board', () => {
    const p = room();
    p.devices.push({ id: 'l1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP20', group: null });
    p.devices.push({ id: 'l2', type: 'light', kind: 'pendant', name: 'Л2', wallId: null, x: 3, y: 1, z: null, power: 15, ip: 'IP20', group: null });
    expect(devPos(p, p.devices[0]!).z).toBe(2.4);
    expect(devPos(p, p.devices[1]!).z).toBe(2.6);
  });

  it('keeps the height of a device on a wall: over the Окачен таван it is in its cavity', () => {
    const p = room();
    p.devices.push({ id: 'b1', type: 'box', name: 'РК1', wallId: 'w1', t: 0.1, side: 1, z: 2.5 });
    expect(devPos(p, p.devices[0]!).z).toBe(2.5);
  });
});

describe('Проверки К4–К6', () => {
  it('К4: gives each of two Окачени тавани that overlap', () => {
    const p = room();
    p.ceilings.push({ id: 't2', name: 'ОТ2', pts: [[1, 1], [3, 1], [3, 2], [1, 2]], h: 2.3, insulation: false });
    p.ceilings.push({ id: 't3', name: 'ОТ3', pts: [[2, 0], [4, 0], [4, 1], [2, 1]], h: 2.3, insulation: false });
    expect(cavityFindings(p).filter((f) => f.check === 'К4').map((f) => f.sel?.id).sort()).toEqual(['t1', 't2']);
  });

  it('К5: gives a кутия in an Окачен таван or an Обшивка without „с ревизионен отвор“', () => {
    const p = room();
    p.devices.push({ id: 'b1', type: 'box', name: 'РК1', wallId: null, x: 1, y: 1, z: null });
    p.devices.push({ id: 'b2', type: 'box', name: 'РК2', wallId: null, x: 1, y: 2, z: null, access: true });
    p.devices.push({ id: 'b3', type: 'box', name: 'РК3', wallId: null, x: 3, y: 1, z: null });
    p.devices.push({ id: 'b4', type: 'box', name: 'РК4', wallId: 'w1', t: 0.5, side: 1, z: 2.3 });
    p.devices.push({ id: 'b5', type: 'box', name: 'РК5', wallId: 'w1', t: 0.5, side: -1, z: 2.3 });
    expect(cavityFindings(p).filter((f) => f.check === 'К5').map((f) => f.sel?.id)).toEqual(['b1', 'b4']);
  });

  it('К5: gives a кутия on a wall above an Окачен таван, but not one under it or with „с ревизионен отвор“', () => {
    const p = room();
    p.devices.push({ id: 'b1', type: 'box', name: 'РК1', wallId: 'w1', t: 0.1, side: 1, z: 2.5 });
    p.devices.push({ id: 'b2', type: 'box', name: 'РК2', wallId: 'w1', t: 0.1, side: 1, z: 2.2 });
    p.devices.push({ id: 'b3', type: 'box', name: 'РК3', wallId: 'w1', t: 0.1, side: 1, z: 2.5, access: true });
    p.devices.push({ id: 'b4', type: 'box', name: 'РК4', wallId: 'w1', t: 0.9, side: 1, z: 2.5 });
    expect(cavityFindings(p).filter((f) => f.check === 'К5').map((f) => f.sel?.id)).toEqual(['b1']);
  });

  it('К6: a run in an Обшивка outside the belts is a Предупреждение, not Т2', () => {
    const p = room();
    expect(routeFindings(p, cable([W(0.3, 1.2), W(0.7, 1.2)]))).toEqual(['К6']);
    expect(routeFindings(p, cable([W(0.3, 1.2, -1), W(0.7, 1.2, -1)]))).toEqual(['Т2']);
    expect(routeFindings(p, cable([W(0.3, 0.2), W(0.7, 0.2)]))).toEqual([]);
  });

  it('come out of the Проверки of the Project with the names of their objects', () => {
    const p = room();
    p.ceilings.push({ id: 't2', name: 'ОТ2', pts: [[1, 1], [3, 1], [3, 2], [1, 2]], h: 2.3, insulation: false });
    p.devices.push({ id: 'b1', type: 'box', name: 'РК1', wallId: null, x: 1, y: 1, z: null });
    const f = validate(p);
    expect(f).toEqual(expect.arrayContaining([
      { check: 'К4', sel: { kind: 'ceiling', id: 't1' }, name: 'Окачен таван ОТ1' },
      { check: 'К5', sel: { kind: 'device', id: 'b1' }, name: 'Разклонителна кутия РК1' },
    ]));
  });
});
