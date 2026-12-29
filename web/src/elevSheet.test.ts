import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProject, type Project } from '@electro/shared';
import { frameOf, type Frame } from '@electro/shared/elevation.ts';
import { elevSheet, elevWall } from './elevSheet.ts';
import { frameFromTemplate } from '@electro/shared/frames.ts';
import { app } from './state.ts';

// Two walls; on С1 (4 m along x, ceiling at 2.5 m) a Рамка with a гнездо 1 m from its start at 30 cm.
function room(): Project {
  const p = emptyProject();
  p.layout.H = 2.5;
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  p.layout.walls.push({ id: 'w2', name: 'С2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.12, material: 'brick' });
  p.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.25, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  return p;
}
const face = (): Frame => frameOf(app.S, 'w1', 1)!;
/** The sheet's world point of (u, z) on С1: (u, H − z). */
const at = (u: number, z: number) => ({ x: u, y: 2.5 - z });

beforeEach(() => {
  // 100 px per metre: a mouse grabs at 8 cm and snaps at 10 cm (§16 т. 3)
  Object.assign(app, {
    S: room(), viewMode: 'elev', elev: { wallId: 'w1', side: 1, view: { s: 100, ox: 0, oy: 0 } },
    tool: 'select', sel: null, draft: null, ortho: true, fixDevH: true, cableMode: 'wall', placeH: { panel: 1.5 }, frameTpl: 'switch1', showBack: true, pointer: 'mouse',
  });
});

describe('Разгъвката като лист', () => {
  it('fits the face into the box, with 48 px around it', () => {
    expect(elevSheet(face()).fit(500, 400)).toEqual({ s: 101, ox: 48, oy: 73.75 });
  });

  it('shows the pointer as the place along the wall and the height', () => {
    expect(elevSheet(face()).coords(at(1.5, 1.2))).toBe('по стената 1,50 м  h 120 см');
  });

  it('snaps a Cable to the device on the face', () => {
    app.tool = 'cable';
    expect(elevSheet(face()).snap(at(1.05, 0.32))).toMatchObject({ kind: 'device', deviceId: 'd1' });
  });

  describe('a tap', () => {
    it('with „Избор“ selects the device under it, else the wall itself', () => {
      expect(elevSheet(face()).tap(at(1, 0.3))).toEqual({ kind: 'select', sel: { kind: 'device', id: 'd1' } });
      expect(elevSheet(face()).tap(at(3, 1.5))).toEqual({ kind: 'select', sel: { kind: 'wall', id: 'w1' } });
    });

    it('with „Отзад“ off does not select what is on the other face, only the wall', () => {
      const back = frameOf(app.S, 'w1', -1)!;
      expect(elevSheet(back).tap(at(3, 0.3))).toEqual({ kind: 'select', sel: { kind: 'device', id: 'd1' } });
      app.showBack = false;
      expect(elevSheet(back).tap(at(3, 0.3))).toEqual({ kind: 'select', sel: { kind: 'wall', id: 'w1' } });
    });

    it('with „Стена“ says where walls are drawn', () => {
      app.tool = 'wall';
      expect(elevSheet(face()).tap(at(3, 1.5))).toEqual({ kind: 'say', text: 'Стените се чертаят в Плана или в 3D' });
    });

    it('with a device places it on the face at the height set, or says why it cannot', () => {
      app.tool = 'frame';
      expect(elevSheet(face()).tap(at(3, 1.7))).toMatchObject({ kind: 'place', tool: 'frame', at: { wallId: 'w1', t: 0.75, side: 1, z: 1 } });
      app.tool = 'light';
      expect(elevSheet(face()).tap(at(3, 1.7))).toMatchObject({ kind: 'say', text: expect.stringContaining('на тавана') });
    });

    it('with „Кабел“ puts a point on the face, on the 5 cm step', () => {
      app.tool = 'cable';
      expect(elevSheet(face()).tap(at(3.02, 1.52))).toMatchObject({ kind: 'cablePt', at: { kind: 'wall', wallId: 'w1', t: 0.75, z: 1.5, side: 1 } });
    });
  });

  describe('a drag', () => {
    it('picks a device on the face and moves it on the face, selected', () => {
      const sh = elevSheet(face());
      const d = sh.pickDrag(at(1, 0.3))!;
      expect(d).toEqual({ kind: 'device', id: 'd1' });
      sh.drag(d, at(2, 1.1), at(1, 0.3));
      expect(app.S.devices[0]).toMatchObject({ wallId: 'w1', t: 0.5, z: 1.1, x: 2, y: 0 });
      expect(app.sel).toEqual({ kind: 'device', id: 'd1' });
    });

    it('takes the Кабели of a device along, or with `keep` only their point in it', () => {
      const up = { kind: 'wall', wallId: 'w1', t: 0.25, z: 2.3, side: 1 } as const;
      app.S.cables = [{ id: 'c1', name: 'Каб1', kind: 'NYM', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { ...up }, { ...up, t: 0.9 }] } as Project['cables'][number]];
      const sh = elevSheet(face()), d = sh.pickDrag(at(1, 0.3))!;
      sh.drag(d, at(2, 0.3), at(1, 0.3));
      expect(app.S.cables[0]!.points[1]).toMatchObject({ t: 0.5, z: 2.3 });
      sh.drag(d, at(2, 0.3), at(1, 0.3), true);
      expect(app.S.cables[0]!.points[1]).toEqual(up);
    });

    it('picks nothing on an empty spot: the press moves the view', () => {
      expect(elevSheet(face()).pickDrag(at(3, 1.5))).toBeNull();
    });
  });

  it('without a wall is empty, but has its view to pan and zoom', () => {
    app.tool = 'frame';
    const sh = elevSheet(null);
    expect(sh.view).toBe(app.elev.view);
    expect([sh.fit(500, 400), sh.snap(at(1, 1)), sh.tap(at(1, 1)), sh.pickDrag(at(1, 1))]).toEqual([null, null, null, null]);
  });
});

describe('Стената на Разгъвката', () => {
  it('stays the chosen one, on the chosen face, while it exists', () => {
    expect(elevWall(app.S, { wallId: 'w2', side: -1 }, null)).toEqual({ wallId: 'w2', side: -1, notice: null });
  });

  it('is first the selected wall, else the first one, without a word', () => {
    expect(elevWall(app.S, { wallId: null, side: 1 }, { kind: 'wall', id: 'w2' })).toEqual({ wallId: 'w2', side: 1, notice: null });
    expect(elevWall(app.S, { wallId: null, side: 1 }, { kind: 'device', id: 'd1' })).toEqual({ wallId: 'w1', side: 1, notice: null });
  });

  it('when deleted, is the selected or the first wall, on its front face, and the user is told', () => {
    app.S.layout.walls.shift();
    expect(elevWall(app.S, { wallId: 'w1', side: -1 }, null)).toEqual({ wallId: 'w2', side: 1, notice: 'Стената на Разгъвката я няма. Показана е стена С2.' });
  });

  it('deleted by the user from the Разгъвка, says „Изтрито“ with where it went', () => {
    app.S.layout.walls.shift();
    expect(elevWall(app.S, { wallId: 'w1', side: -1 }, null, true)).toEqual({ wallId: 'w2', side: 1, notice: 'Изтрито. Показана е стена С2.' });
    app.S.layout.walls = [];
    expect(elevWall(app.S, { wallId: 'w1', side: 1 }, null, true)).toEqual({ wallId: null, side: 1, notice: 'Изтрито. Други стени няма.' });
  });

  it('when deleted with no wall left, is none, and the user is told once', () => {
    app.S.layout.walls = [];
    const gone = elevWall(app.S, { wallId: 'w1', side: 1 }, null);
    expect(gone).toEqual({ wallId: null, side: 1, notice: 'Стената на Разгъвката я няма, а други стени няма.' });
    expect(elevWall(app.S, gone, null).notice).toBeNull();
  });
});
