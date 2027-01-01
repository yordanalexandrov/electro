import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProject, type CablePoint, type NicheStrip, type ProfileStrip, type Project } from '@electro/shared';
import { planSheet } from './planSheet.ts';
import { toolDevice, type Drag } from './snap.ts';
import { placeDevice, placeNiche, placeStrip, removeStructure } from '@electro/shared/devices.ts';
import { LIGHT_INK } from '@electro/shared/ink.ts';
import { flipStrip } from '@electro/shared/strips.ts';
import { frameFromTemplate } from '@electro/shared/frames.ts';
import { app } from './state.ts';

// One 4 m wall along the x axis, a Рамка with a гнездо on it 1 m from its start, a light in the room.
function room(): Project {
  const p = emptyProject();
  p.layout.H = 2.5;
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  p.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.25, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  p.devices.push({ id: 'd2', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 2, z: null, power: 15, ip: 'IP20', group: null });
  return p;
}

beforeEach(() => {
  // 100 px per metre: a mouse grabs at 8 cm and snaps at 10 cm (§16 т. 3)
  Object.assign(app, { S: room(), view: { s: 100, ox: 0, oy: 0 }, viewMode: '2d', tool: 'select', sel: null, draft: null, ortho: true, boxPlace: 'ceiling', cableMode: 'wall', placeH: { panel: 1.5 }, frameTpl: 'socket1', lampKind: 'pendant', mode: 'route', litKey: null, pointer: 'mouse' });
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

    it('with „Лампа“ places the вид chosen, one after another, on the ceiling', () => {
      app.tool = 'light'; app.lampKind = 'downlight';
      for (const x of [1, 3]) {
        const a = planSheet.tap({ x, y: 1 });
        if (a?.kind !== 'place') throw new Error('nothing is placed');
        expect(placeDevice(app.S, toolDevice(a.tool), a.at)).toMatchObject({ type: 'light', kind: 'downlight', power: 7, wallId: null, x, y: 1, z: null });
      }
      app.lampKind = 'pendant';
      expect(placeDevice(app.S, toolDevice('light'), { wallId: null, x: 2, y: 1, z: null })).toMatchObject({ kind: 'pendant', power: 15 });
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

  describe('ЛЕД лента в Профил (#191)', () => {
    const sc = { W: 400, H: 300, colors: LIGHT_INK, sel: null, draft: null, snap: null, showGrid: false, showLabels: true, byFinger: false, draftColor: '' };
    /** draws the clicks as the stage does, up to the last of them */
    const click = (...at: [number, number][]) => {
      for (const [x, y] of at) {
        const a = planSheet.tap({ x, y });
        if (a?.kind !== 'stripPt') throw new Error('no point of a лента');
        app.draft = { type: 'strip', pts: [...(app.draft?.type === 'strip' ? app.draft.pts : []), a.at] };
      }
      return app.draft?.type === 'strip' ? app.draft.pts.map((p) => [Math.round(p.x * 1000) / 1000, Math.round(p.y * 1000) / 1000]) : [];
    };
    const strip = (...line: [number, number][]) => { app.sel = { kind: 'device', id: placeStrip(app.S, line)!.id }; return app.S.devices.at(-1) as ProfileStrip; };

    it('is drawn with a click for every point, on the grid and at 0, 45 or 90° to the wall', () => {
      app.tool = 'light'; app.lampKind = 'profile';
      expect(click([0.52, 1.03], [2.51, 1.1], [2.9, 1.42])).toEqual([[0.5, 1], [2.5, 1], [2.924, 1.424]]);
      app.draft = null; app.lampKind = 'pendant';
      expect(planSheet.tap({ x: 1, y: 1 })).toMatchObject({ kind: 'place', tool: 'light' });
    });

    it('shows its length and its мощност while it is drawn, up to the pointer', () => {
      app.tool = 'light'; app.lampKind = 'profile'; app.S.settings.stripPower = 12;
      click([0.5, 1]);
      expect(planSheet.render({ ...sc, draft: app.draft, snap: planSheet.snap({ x: 2.52, y: 1.04 }) })).toContain('2,00 м · 24 W');
      click([2.5, 1]);
      expect(planSheet.render({ ...sc, draft: app.draft, snap: planSheet.snap({ x: 2.5, y: 2 }) })).toContain('3,00 м · 36 W');
      // a finger has no pointer to go up to
      expect(planSheet.render({ ...sc, draft: app.draft, snap: null })).toContain('2,00 м · 24 W');
    });

    it('is selected by a click anywhere along its line', () => {
      const { id } = strip([0.5, 1], [2.5, 1], [2.5, 1.8]); app.sel = null;
      for (const at of [{ x: 0.5, y: 1 }, { x: 1.5, y: 1.05 }, { x: 2.45, y: 1.6 }]) expect(planSheet.tap(at)).toEqual({ kind: 'select', sel: { kind: 'device', id } });
      expect(planSheet.tap({ x: 1.5, y: 1.3 })).toEqual({ kind: 'select', sel: null });
    });

    it('has a handle at every край and bend, which moves only that point: a край at 0, 45 or 90°, a bend on the grid', () => {
      const s = strip([0.5, 1], [2.5, 1], [2.5, 1.8]);
      expect(planSheet.render({ ...sc, sel: app.sel }).match(/class="handle"/g)).toHaveLength(3);
      const end = planSheet.pickDrag({ x: 2.52, y: 1.82 })!;
      expect(end).toEqual<Drag>({ kind: 'stripPt', id: s.id, i: 2 });
      planSheet.drag(end, { x: 2.55, y: 2.21 }, { x: 2.5, y: 1.8 });
      expect(s.line).toEqual([[0.5, 1], [2.5, 1], [2.5, 2.2]]);
      planSheet.drag(planSheet.pickDrag({ x: 2.5, y: 1 })!, { x: 2.98, y: 1.21 }, { x: 2.5, y: 1 });
      expect(s.line).toEqual([[0.5, 1], [3, 1.2], [2.5, 2.2]]);
      expect(app.sel).toEqual({ kind: 'device', id: s.id });
      // „Конструкция“ is for the стени and the Греди: there it has no handles
      expect(planSheet.render({ ...sc, sel: app.sel, mode: 'construction' })).not.toContain('class="handle"');
      expect(planSheet.render({ ...sc, sel: app.sel, handle: 0 })).not.toContain('class="handle"');
    });

    it('moves as a whole by the middle of its line, on the grid', () => {
      const s = strip([0.5, 1], [2.5, 1], [2.5, 1.8]), d = planSheet.pickDrag({ x: 1.4, y: 1 })!;
      planSheet.drag(d, { x: 1.62, y: 1.31 }, { x: 1.4, y: 1 });
      planSheet.drag(d, { x: 1.61, y: 1.52 }, { x: 1.4, y: 1 });
      expect(s.line).toEqual([[0.7, 1.5], [2.7, 1.5], [2.7, 2.3]]);
    });

    it('takes its Кабел along, moved as a whole or by the handle of its захранен край, and with `keep` only the point in it', () => {
      const s = strip([0.5, 1], [2.5, 1]), corner = () => app.S.cables[0]!.points[1];
      app.S.cables.push({ id: 'c1', name: 'Каб1', kind: 'NYM', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: s.id }, { kind: 'ceiling', x: 0.5, y: 2.8 }, { kind: 'ceiling', x: 3.8, y: 2.8 }] } as Project['cables'][number]);
      const whole = planSheet.pickDrag({ x: 1.4, y: 1 })!;
      planSheet.drag(whole, { x: 1.7, y: 1 }, { x: 1.4, y: 1 });
      expect(corner()).toEqual({ kind: 'ceiling', x: 0.8, y: 2.8 });
      planSheet.drag(whole, { x: 1.7, y: 1 }, { x: 1.4, y: 1 }, true);
      expect([s.line[0], corner()]).toEqual([[0.8, 1], { kind: 'ceiling', x: 0.5, y: 2.8 }]);
      planSheet.drag(whole, { x: 1.4, y: 1 }, { x: 1.4, y: 1 });
      planSheet.drag(planSheet.pickDrag({ x: 2.5, y: 1 })!, { x: 3, y: 1 }, { x: 2.5, y: 1 });
      expect(corner()).toEqual({ kind: 'ceiling', x: 0.5, y: 2.8 });
      const fed = planSheet.pickDrag({ x: 0.5, y: 1 })!;
      planSheet.drag(fed, { x: 1, y: 1 }, { x: 0.5, y: 1 });
      expect(corner()).toEqual({ kind: 'ceiling', x: 1, y: 2.8 });
      planSheet.drag(fed, { x: 1, y: 1 }, { x: 0.5, y: 1 }, true);
      expect(corner()).toEqual({ kind: 'ceiling', x: 0.5, y: 2.8 });
    });

    it('ends a Кабел at its захранен край, which is drawn, and „Обърни“ takes it to the other', () => {
      const s = strip([0.5, 1], [2.5, 1]); app.tool = 'cable';
      expect(planSheet.tap({ x: 0.52, y: 1.02 })).toMatchObject({ kind: 'cablePt', at: { kind: 'device', deviceId: s.id } });
      expect(planSheet.tap({ x: 2.52, y: 1.02 })).toMatchObject({ kind: 'cablePt', at: { kind: 'ceiling' } });
      const fed = () => /data-fed="([^"]+)"/.exec(planSheet.render(sc))![1];
      expect(fed()).toBe('50,100');
      flipStrip(s);
      expect(fed()).toBe('250,100');
      expect(planSheet.tap({ x: 2.52, y: 1.02 })).toMatchObject({ at: { kind: 'device', deviceId: s.id } });
      expect(s.line).toEqual([[0.5, 1], [2.5, 1]]);
    });

    it('is drawn with its name, вграден or открит', () => {
      strip([0.5, 1], [2.5, 1]);
      const mount = () => /data-strip="([^"]+)"/.exec(planSheet.render(sc))![1];
      expect(planSheet.render(sc)).toContain('>ЛЕД1<');
      expect(mount()).toBe('surface');
      app.S.ceilings.push({ id: 't', name: 'ОТ1', pts: [[0, 0], [4, 0], [4, 3], [0, 3]], h: 2.3, insulation: false });
      expect(mount()).toBe('recessed');
    });
  });

  describe('ЛЕД лента в Ниша (#194)', () => {
    const sc = { W: 400, H: 300, colors: LIGHT_INK, sel: null, draft: null, snap: null, showGrid: false, showLabels: true, byFinger: false, draftColor: '' };
    /** ОТ1 from the face of С1, 4 × 2,44 m: only its край 1 is by a wall */
    beforeEach(() => { app.S.ceilings.push({ id: 't', name: 'ОТ1', pts: [[0, 0.06], [4, 0.06], [4, 2.5], [0, 2.5]], h: 2.3, insulation: false }); });
    const draw = () => { app.tool = 'light'; app.lampKind = 'niche'; };
    /** draws with two clicks as the stage does; the text it is refused with, or null */
    const click = (...at: [number, number][]): string | null => {
      for (const [x, y] of at) {
        const a = planSheet.tap({ x, y });
        if (a?.kind === 'say') return a.text;
        if (a?.kind !== 'nichePt') throw new Error('no place on a край');
        const first = app.draft?.type === 'niche' ? app.draft.pts[0]! : null;
        if (!first) { app.draft = { type: 'niche', pts: [a.at] }; continue; }
        app.draft = null;
        app.sel = { kind: 'device', id: placeNiche(app.S, app.S.ceilings[0]!, first.edge, first.along, a.at.along).id };
      }
      return null;
    };
    const strip = () => app.S.devices.at(-1) as NicheStrip;
    const line = () => { const s = planSheet.render(sc), m = /data-strip="niche"[^>]*>|points="[^"]*"[^>]*data-strip="niche"/.exec(s)![0]; return /points="([^"]*)"/.exec(m)?.[1] ?? /points="([^"]*)"[^>]*data-strip="niche"/.exec(s)![1]; };
    const span = () => [strip().from * 4, strip().to * 4].map((v) => Math.round(v * 100) / 100);

    it('is drawn with two clicks along one край, захранена from the first; near an ъгъл it goes to it, for the whole край', () => {
      draw();
      expect(click([3.95, 0.1], [0.04, 0.6])).toBeNull();
      expect(strip()).toMatchObject({ kind: 'niche', ceilingId: 't', edge: 0, corners: 4, from: 0, to: 1, gap: 0.1, fed: 'end', driverPlace: 'в нишата, до захранения край' });
      expect(click([1.03, 0.08], [2.52, 0.02])).toBeNull();
      expect([span(), strip().fed]).toEqual([[1, 2.5], 'start']);
      // with Shift to the centimetre
      app.shiftDown = true;
      try { expect(click([1.03, 0.08], [2.52, 0.02])).toBeNull(); } finally { app.shiftDown = false; }
      expect(span()).toEqual([1.03, 2.52]);
    });

    it('says why it cannot be there: by no край, by a край with no wall, too short, with no таван', () => {
      draw();
      expect(click([2, 1.2])).toBe('Кликнете върху край на Окачен таван до стена');
      expect(click([2, 2.48])).toMatch(/^Край 3 на ОТ1 не става за Ниша: до него няма успоредна стена\. Ниша става по край, който е до 5 см от лице на стена/);
      expect(click([2, 0.06], [2.02, 0.06])).toMatch(/поне 10 см/);
      app.draft = null; app.S.ceilings = [];
      expect(click([2, 0.06])).toMatch(/Няма Окачен таван/);
    });

    it('shows its length and its мощност while it is drawn', () => {
      draw(); click([0.02, 0.06]);
      expect(planSheet.render({ ...sc, draft: app.draft, snap: planSheet.snap({ x: 2.52, y: 0.1 }) })).toContain('2,50 м · 25 W');
    });

    it('is drawn as its процеп by the wall, and is selected by its line', () => {
      draw(); click([1, 0.06], [3, 0.06]);
      expect(line()).toBe('100,6 300,6 300,16 100,16');
      strip().gap = 0.2;
      expect(line()).toBe('100,6 300,6 300,26 100,26');
      app.tool = 'select';
      expect(planSheet.tap({ x: 2, y: 0.28 })).toEqual({ kind: 'select', sel: { kind: 'device', id: strip().id } });
    });

    it('does not cover the devices on its wall: they are drawn over its процеп', () => {
      draw(); click([0, 0.06], [4, 0.06]);
      const svg = planSheet.render(sc);
      expect(svg.indexOf('>К1<')).toBeGreaterThan(svg.indexOf('data-strip="niche"'));
    });

    it('has a handle at each край, which goes along the край of the таван and not past its end, nor past the other handle', () => {
      draw(); click([1, 0.06], [3, 0.06]); app.tool = 'select';
      expect(planSheet.render({ ...sc, sel: app.sel }).match(/class="handle"/g)).toHaveLength(2);
      const end = planSheet.pickDrag({ x: 3, y: 0.16 })!;
      expect(end).toEqual<Drag>({ kind: 'stripPt', id: strip().id, i: 1 });
      const to = (x: number, y = 1) => { planSheet.drag(end, { x, y }, { x: 3, y: 0.16 }); return span(); };
      expect([to(2.52), to(3.95), to(9), to(0)]).toEqual([[1, 2.5], [1, 4], [1, 4], [1, 1.1]]);
    });

    it('moves as a whole along its край, and does not go where there is no wall', () => {
      draw(); click([1, 0.06], [2, 0.06]); app.tool = 'select';
      const d = planSheet.pickDrag({ x: 1.5, y: 0.16 })!, by = (x: number) => { planSheet.drag(d, { x: 1.5 + x, y: 0.5 }, { x: 1.5, y: 0.16 }); return span(); };
      expect([by(0.72), by(-5), by(9)]).toEqual([[1.7, 2.7], [0, 1], [3, 4]]);
      app.S.layout.walls[0]!.x2 = 2.5; by(0);
      expect(by(2)).toEqual([1, 2]);
    });

    it('ends inside the таван at an acute ъгъл: the length while it is drawn, the процеп and the handle', () => {
      app.S.ceilings[0]!.pts = [[0, 0.06], [4, 0.06], [4, 4.06]];
      draw(); click([3.98, 0.06]);
      expect(planSheet.render({ ...sc, draft: app.draft, snap: planSheet.snap({ x: 0.02, y: 0.06 }) })).toContain('3,90 м · 39 W');
      expect(click([0.02, 0.06])).toBeNull();
      expect(line()).toBe('0,6 400,6 400,16 10,16');
      app.tool = 'select';
      // the handle is where the лента ends, and goes back to the whole край by the ъгъл
      const end = planSheet.pickDrag({ x: 0.1, y: 0.16 })!, to = (x: number) => { planSheet.drag(end, { x, y: 0.16 }, { x: 0.1, y: 0.16 }); return span(); };
      expect(end).toEqual<Drag>({ kind: 'stripPt', id: strip().id, i: 0 });
      expect([to(1), to(0.1)]).toEqual([[1, 4], [0, 4]]);
      expect(line()).toBe('0,6 400,6 400,16 10,16');
    });

    it('follows a dragged ъгъл of its таван, with its Кабел', () => {
      draw(); click([4, 0.06], [2, 0.06]);
      app.S.cables.push({ id: 'c', name: 'Каб1', cores: 3, section: 1.5, core: 'solid', shielded: false, color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: 'd2' }, { kind: 'device', deviceId: strip().id }], segments: [] } as never);
      app.tool = 'select'; app.mode = 'construction'; app.sel = { kind: 'ceiling', id: 't' };
      const fed = () => /data-fed="([^"]+)"/.exec(planSheet.render(sc))![1];
      expect(fed()).toBe('400,16');
      planSheet.drag(planSheet.pickDrag({ x: 4, y: 0.06 })!, { x: 3, y: 0.06 }, { x: 4, y: 0.06 });
      expect(app.S.ceilings[0]!.pts[1]![0]).toBeCloseTo(3);
      expect(fed()).toMatch(/^(299\.\d+|300),1\d/);
      expect(planSheet.render(sc)).toMatch(/L(299\.\d+|300)[, ]1\d|(299\.\d+|300),1\d/);
    });

    it('takes its Кабел along, dragged along its край, by a handle or with a dragged ъгъл of its таван, and with `keep` only the point in it', () => {
      draw(); click([1, 0.06], [2, 0.06]); app.tool = 'select';
      app.S.cables.push({ id: 'c1', name: 'Каб1', kind: 'NYM', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: strip().id }, { kind: 'ceiling', x: 1, y: 2.8 }, { kind: 'ceiling', x: 3.8, y: 2.8 }] } as Project['cables'][number]);
      const corner = () => { const p = app.S.cables[0]!.points[1]!; return p.kind === 'ceiling' ? Math.round(p.x * 100) / 100 : null; };
      const drag = (from: [number, number], to: [number, number]) => {
        const [a, b] = [from, to].map(([x, y]) => ({ x, y })) as [{ x: number; y: number }, { x: number; y: number }], d = planSheet.pickDrag(a)!, out: (number | null)[] = [];
        for (const [at, keep] of [[b, false], [b, true], [a, false]] as const) { planSheet.drag(d, at, a, keep); out.push(corner()); }
        return out;
      };
      expect(drag([1.5, 0.16], [2, 0.16])).toEqual([1.5, 1, 1]);
      expect(drag([1, 0.16], [1.5, 0.16])).toEqual([1.5, 1, 1]);
      app.mode = 'construction'; app.sel = { kind: 'ceiling', id: 't' };
      // the лента starts at a quarter of the край
      expect(drag([4, 0.06], [3, 0.06])).toEqual([0.75, 1, 1]);
    });

    it('goes with its таван when it is deleted, and the Луни stay', () => {
      draw(); click([0, 0.06], [4, 0.06]);
      const { id } = strip(), luna = placeDevice(app.S, { type: 'light', kind: 'downlight' }, { wallId: null, x: 2, y: 1, z: null })!;
      app.S.cables.push({ id: 'c', name: 'Каб1', color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: 'd2' }, { kind: 'ceiling', x: 2, y: 1 }, { kind: 'device', deviceId: id }], segments: [{}, {}] } as never);
      removeStructure(app.S, { kind: 'ceiling', id: 't' });
      expect(app.S.ceilings).toEqual([]);
      expect(app.S.devices.map((d) => d.id)).toEqual(['d1', 'd2', luna.id]);
      expect(app.S.cables.flatMap((c) => c.points)).not.toContainEqual({ kind: 'device', deviceId: id });
    });
  });
});
