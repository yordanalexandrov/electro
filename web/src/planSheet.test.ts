import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProject, type CablePoint, type Project } from '@electro/shared';
import { planSheet } from './planSheet.ts';
import type { Drag } from './snap.ts';
import { frameFromTemplate } from '@electro/shared/frames.ts';
import { app } from './state.ts';

// One 4 m wall along the x axis, a Рамка with a гнездо on it 1 m from its start, a light in the room.
function room(): Project {
  const p = emptyProject();
  p.layout.H = 2.5;
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  p.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.25, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  p.devices.push({ id: 'd2', type: 'light', name: 'Л1', wallId: null, x: 2, y: 2, z: null, power: 15, ip: 'IP20', group: null });
  return p;
}

beforeEach(() => {
  // 100 px per metre: a mouse grabs at 8 cm and snaps at 10 cm (§16 т. 3)
  Object.assign(app, { S: room(), view: { s: 100, ox: 0, oy: 0 }, viewMode: '2d', tool: 'select', sel: null, draft: null, ortho: true, boxPlace: 'ceiling', cableMode: 'wall', placeH: { panel: 1.5 }, frameTpl: 'socket1', mode: 'route', litKey: null, pointer: 'mouse' });
});

describe('Планът като лист', () => {
  it('fits the drawing into the box, with 40 px around it', () => {
    const v = planSheet.fit(500, 400)!;
    expect(v.s).toBeCloseTo(105); // (500 − 80) / 4 m across, (400 − 80) / 2 m down → the smaller
    expect(v.ox + 0 * v.s).toBeCloseTo(40);
    expect(v.oy + 1 * v.s).toBeCloseTo(200); // the middle of 0..2 m is in the middle of the box
  });

  it('shows the pointer in metres', () => {
    expect(planSheet.coords({ x: 1.5, y: 2 })).toBe('x 1,50  y 2,00 м');
  });

  it('snaps a wall corner to the end of another wall', () => {
    app.tool = 'wall';
    expect(planSheet.snap({ x: 4.05, y: 0.05 })).toMatchObject({ x: 4, y: 0, label: 'ъгъл' });
  });

  describe('a tap', () => {
    it('with „Избор“ selects the device under it, else the wall, else nothing', () => {
      expect(planSheet.tap({ x: 1, y: 0.15 })).toEqual({ kind: 'select', sel: { kind: 'device', id: 'd1' } });
      expect(planSheet.tap({ x: 3, y: 0.05 })).toEqual({ kind: 'select', sel: { kind: 'wall', id: 'w1' } });
      expect(planSheet.tap({ x: 3, y: 1 })).toEqual({ kind: 'select', sel: null });
    });

    it('with „Стена“ puts the next corner', () => {
      app.tool = 'wall';
      expect(planSheet.tap({ x: 1.02, y: 1.01 })).toEqual({ kind: 'wallPt', at: { x: 1, y: 1, label: '' } });
    });

    it('with a device places it on the wall, at its height, or says why it cannot', () => {
      app.tool = 'frame';
      expect(planSheet.tap({ x: 3, y: 0.05 })).toMatchObject({ kind: 'place', tool: 'frame', at: { wallId: 'w1', x: 3, y: 0, z: 0.3 } });
      expect(planSheet.tap({ x: 3, y: 1 })).toEqual({ kind: 'say', text: 'Поставете върху стена' });
    });

    it('with „Кабел“ starts at the device under it', () => {
      app.tool = 'cable';
      expect(planSheet.tap({ x: 2, y: 2 })).toMatchObject({ kind: 'cablePt', at: { kind: 'device', deviceId: 'd2' } });
    });
  });

  describe('a tap in „Осветление“', () => {
    // a ключ 3 m along the wall: its Клавиш comes out 30 px (0.3 m at 100 px per metre) from the glyph, 0.17 m off the wall
    beforeEach(() => {
      app.S.devices.push({ id: 's', type: 'frame', name: 'Кл1', wallId: 'w1', t: 0.75, side: 1, z: 1, ...frameFromTemplate('switch1', null) });
      app.mode = 'lighting';
    });

    it('on the square of a Клавиш makes it the active one', () => {
      expect(planSheet.tap({ x: 3.03, y: 0.47 })).toEqual({ kind: 'key', ref: { frameId: 's', module: 0, key: 0 } });
    });

    it('on a lamp links it with the active Клавиш, and selects it while none is active', () => {
      expect(planSheet.tap({ x: 2, y: 2 })).toEqual({ kind: 'select', sel: { kind: 'device', id: 'd2' } });
      app.litKey = { frameId: 's', module: 0, key: 0 };
      expect(planSheet.tap({ x: 2, y: 2 })).toEqual({ kind: 'link', memberId: 'd2' });
    });

    it('links a lamp taken from „Кое?“ or by a finger with the active Клавиш, as a click does', () => {
      expect(planSheet.choose({ kind: 'device', id: 'd2' })).toEqual({ kind: 'select', sel: { kind: 'device', id: 'd2' } });
      app.litKey = { frameId: 's', module: 0, key: 0 };
      expect(planSheet.choose({ kind: 'device', id: 'd2' })).toEqual({ kind: 'link', memberId: 'd2' });
      expect(planSheet.choose({ kind: 'wall', id: 'w1' })).toEqual({ kind: 'select', sel: { kind: 'wall', id: 'w1' } });
    });

    it('elsewhere selects as „Избор“ does', () => {
      app.litKey = { frameId: 's', module: 0, key: 0 };
      expect(planSheet.tap({ x: 3, y: 1.5 })).toEqual({ kind: 'select', sel: null });
    });

    it('does not drag the Рамка from the square of its Клавиш', () => {
      expect(planSheet.pickDrag({ x: 3, y: 0.47 })).toBeNull();
    });
  });

  describe('the zones of the pointer (§16 т. 3)', () => {
    it('grab a wall farther away with a finger than with a mouse', () => {
      app.pointer = 'mouse';
      expect(planSheet.tap({ x: 3, y: 0.2 })).toEqual({ kind: 'select', sel: null });
      app.pointer = 'touch';
      expect(planSheet.tap({ x: 3, y: 0.2 })).toEqual({ kind: 'select', sel: { kind: 'wall', id: 'w1' } });
    });

    it('grab a device just as far as the table says, the same as any object: 8 px with a mouse', () => {
      const at = (dy: number) => planSheet.tap({ x: 1, y: 0.17 + dy }); // the Рамка is drawn 17 cm off the axis of С1
      expect(at(0.075)).toEqual({ kind: 'select', sel: { kind: 'device', id: 'd1' } });
      expect(at(0.09)).toEqual({ kind: 'select', sel: null });
    });

    it('snap a wall corner farther away with a pen than with a mouse', () => {
      app.tool = 'wall';
      app.pointer = 'mouse';
      expect(planSheet.snap({ x: 4.09, y: 0.05 })).not.toMatchObject({ label: 'ъгъл' });
      app.pointer = 'pen';
      expect(planSheet.snap({ x: 4.09, y: 0.05 })).toMatchObject({ x: 4, y: 0, label: 'ъгъл' });
    });
  });

  describe('„Кое?“', () => {
    it('lists every object under the pointer, the one a tap selects first', () => {
      app.pointer = 'touch';
      expect(planSheet.pickAll({ x: 1, y: 0.1 })).toEqual([{ kind: 'device', id: 'd1' }, { kind: 'wall', id: 'w1' }]);
      expect(planSheet.pickAll({ x: 3, y: 1 })).toEqual([]);
    });

    it('lists a Cable over a wall, nearest first', () => {
      app.S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'wall', wallId: 'w1', t: 0.5, z: 2.5, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.9, z: 2.5, side: 1 }] });
      expect(planSheet.pickAll({ x: 3, y: 0.06 })).toEqual([{ kind: 'cable', id: 'c1' }, { kind: 'wall', id: 'w1' }]);
    });
  });

  describe('a Cable round a corner of two walls (#157)', () => {
    // walls of 25 cm: the line goes along y = 0.155 to x = 3.845 and turns down there
    const on = (wallId: string, t: number): CablePoint => ({ kind: 'wall', wallId, t, z: 0.15, side: 1 });
    beforeEach(() => {
      app.S.layout.walls[0]!.th = 0.25;
      app.S.layout.walls.push({ id: 'w2', name: 'С2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.25, material: 'brick' });
      app.S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [on('w1', 0.5), on('w1', 1), on('w2', 0), on('w2', 0.5)] });
    });

    it('is picked where it is drawn, and not in the corner of the walls', () => {
      expect(planSheet.tap({ x: 3.8, y: 0.2 })).toEqual({ kind: 'select', sel: { kind: 'cable', id: 'c1' } });
      expect(planSheet.pickAll({ x: 3.9, y: 0.04 }).map((s) => s.kind)).not.toContain('cable');
    });

    it('has the handle of the corner where it turns', () => {
      app.sel = { kind: 'cable', id: 'c1' };
      expect(planSheet.pickDrag({ x: 3.845, y: 0.155 })).toEqual({ kind: 'cablePt', id: 'c1', idx: 1 });
      expect(planSheet.pickDrag({ x: 4, y: 0.155 })).toBeNull();
    });
  });

  describe('a drag', () => {
    it('picks a device, and moves it along its wall, selected', () => {
      const d = planSheet.pickDrag({ x: 1, y: 0.15 })!;
      expect(d).toEqual({ kind: 'device', id: 'd1' });
      planSheet.drag(d, { x: 2.5, y: 0.05 }, { x: 1, y: 0.15 });
      expect(app.S.devices[0]).toMatchObject({ wallId: 'w1', t: 0.625, x: 2.5, y: 0 });
      expect(app.sel).toEqual({ kind: 'device', id: 'd1' });
    });

    it('takes the Кабели of a device along, or with `keep` only their point in it', () => {
      const corner = { kind: 'ceiling', x: 3, y: 2 } as const;
      app.S.cables.push({ id: 'c1', name: 'Каб1', kind: 'NYM', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: 'd2' }, { ...corner }, { kind: 'ceiling', x: 3, y: 4 }] } as Project['cables'][number]);
      const d = planSheet.pickDrag({ x: 2, y: 2 })!;
      planSheet.drag(d, { x: 2, y: 3 }, { x: 2, y: 2 });
      expect(app.S.cables[0]!.points[1]).toEqual({ kind: 'ceiling', x: 3, y: 3 });
      planSheet.drag(d, { x: 2, y: 3 }, { x: 2, y: 2 }, true);
      expect(app.S.devices[1]).toMatchObject({ x: 2, y: 3 });
      expect(app.S.cables[0]!.points[1]).toEqual(corner);
    });

    it('picks an end of the selected wall and moves it on the grid', () => {
      app.sel = { kind: 'wall', id: 'w1' };
      const d = planSheet.pickDrag({ x: 4.05, y: 0 })!;
      expect(d).toEqual<Drag>({ kind: 'wallEnd', id: 'w1', end: 2 });
      planSheet.drag(d, { x: 5.02, y: 0.3 }, { x: 4.05, y: 0 });
      expect(app.S.layout.walls[0]).toMatchObject({ x2: 5, y2: 0 }); // „орто“ keeps it along x
    });

    it('picks nothing on an empty spot: the press moves the view', () => {
      expect(planSheet.pickDrag({ x: 3, y: 1 })).toBeNull();
    });
  });
});
