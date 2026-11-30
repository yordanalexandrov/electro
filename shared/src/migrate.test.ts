import { describe, expect, it } from 'vitest';
import { readProject } from './migrate.ts';

const wall = (id: string) => ({ id, name: id, x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12 });

describe('readProject', () => {
  it('fills the fields a stored Project lacks with the empty defaults', () => {
    const r = readProject({ name: 'Стар', walls: [wall('w1')] });
    expect(r).toEqual({
      ok: true,
      project: {
        v: 3, name: 'Стар', H: 2.6,
        walls: [{ id: 'w1', name: 'w1', x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12 }],
        doors: [], rooms: [], furniture: [], devices: [], cables: [], seq: {},
      },
    });
  });

  it('keeps the values the stored Project has', () => {
    const r = readProject({ v: 3, name: 'Рила', H: 2.7, walls: [], seq: { wall: 41 } });
    expect(r.ok && r.project.H).toBe(2.7);
    expect(r.ok && r.project.seq).toEqual({ wall: 41 });
  });

  it('rejects anything that is not a Project object', () => {
    expect(readProject(null).ok).toBe(false);
    expect(readProject('x').ok).toBe(false);
    expect(readProject({ name: 'x' }).ok).toBe(false);
  });

  it('lists a wrong type with the path to the field', () => {
    const r = readProject({ walls: [wall('w1'), { ...wall('w2'), th: 'дебела' }] });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['walls[1].th']);
  });

  it('explains wrong types and missing fields in Bulgarian', () => {
    const { th: _, ...noTh } = wall('w2');
    const r = readProject({ walls: [{ ...wall('w1'), x1: '0' }, noTh] });
    expect(!r.ok && r.errors).toEqual([
      { path: 'walls[0].x1', message: 'Очаква се число, а е текст.' },
      { path: 'walls[1].th', message: 'Липсва задължително поле.' },
    ]);
  });

  it('rejects an id used twice in the document', () => {
    const r = readProject({
      walls: [wall('w1'), wall('w2')],
      devices: [{ id: 'w2', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null }],
    });
    expect(!r.ok && r.errors).toEqual([
      { path: 'devices[0].id', message: '„w2“ вече е зает от walls[1].' },
    ]);
  });

  it('rejects references to objects that are not in the document', () => {
    const r = readProject({
      walls: [wall('w1')],
      doors: [{ id: 'o1', wallId: 'w9', t: 0.5, w: 0.8, h: 2 }],
      devices: [
        { id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3 },
        { id: 'd2', type: 'socket', name: 'К2', wallId: 'w8', t: 0.5, side: 1, z: 0.3 },
      ],
      cables: [{
        id: 'c1', name: 'Каб 1', type: '3x2.5', color: '#c00',
        points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w7', t: 0.2, z: 2.6 }, { kind: 'device', deviceId: 'd9' }],
      }],
    });
    expect(!r.ok && r.errors).toEqual([
      { path: 'doors[0].wallId', message: 'Няма стена „w9“.' },
      { path: 'devices[1].wallId', message: 'Няма стена „w8“.' },
      { path: 'cables[0].points[1].wallId', message: 'Няма стена „w7“.' },
      { path: 'cables[0].points[2].deviceId', message: 'Няма елемент „d9“.' },
    ]);
  });

  it('requires the fields the place of a device needs', () => {
    const r = readProject({
      walls: [wall('w1')],
      devices: [
        { id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', z: 0.3 },
        { id: 'd2', type: 'light', name: 'Л1', wallId: null, x: 1, z: null },
      ],
    });
    expect(!r.ok && r.errors).toEqual([
      { path: 'devices[0].t', message: 'Липсва задължително поле.' },
      { path: 'devices[1].y', message: 'Липсва задължително поле.' },
    ]);
  });

  it('requires two points per cable', () => {
    const r = readProject({
      walls: [], devices: [{ id: 'd1', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null }],
      cables: [{ id: 'c1', name: 'Каб 1', type: '3x1.5', color: '#c00', points: [{ kind: 'device', deviceId: 'd1' }] }],
    });
    expect(!r.ok && r.errors).toEqual([{ path: 'cables[0].points', message: 'Кабелът трябва да има поне 2 точки.' }]);
  });

  describe('migrations', () => {
    // A made-up older schema: v1 stored walls as `segments` and v2 had the ceiling height in cm.
    const chain = {
      1: (d: Record<string, unknown>) => { const { segments, ...rest } = d; return { ...rest, v: 2, walls: segments }; },
      2: (d: Record<string, unknown>) => ({ ...d, v: 3, H: (d.H as number) / 100 }),
    };

    it('runs every step from the stored version up to the current one', () => {
      const r = readProject({ v: 1, name: 'Стар', H: 270, segments: [wall('w1')] }, chain);
      expect(r.ok && r.project).toMatchObject({ v: 3, H: 2.7, walls: [wall('w1')] });
    });

    it('validates the migrated document', () => {
      const r = readProject({ v: 2, H: 270, walls: [{ ...wall('w1'), th: null }] }, chain);
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['walls[0].th']);
    });

    it('rejects a version the chain has no step for', () => {
      const r = readProject({ v: 0, walls: [] }, chain);
      expect(!r.ok && r.errors).toEqual([{ path: 'v', message: 'Схема v0 не се поддържа: няма миграция от v0.' }]);
    });

    it('rejects a document from a newer schema than the app knows', () => {
      const r = readProject({ v: 4, walls: [] }, chain);
      expect(!r.ok && r.errors).toEqual([
        { path: 'v', message: 'Проектът е от по-нова схема (v4), а приложението познава v3. Презаредете страницата.' },
      ]);
    });
  });
});
