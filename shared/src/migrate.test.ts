import { describe, expect, it } from 'vitest';
import { MIGRATIONS, readProject } from './migrate.ts';
import { emptyProject } from './project.ts';

const wall = (id: string) => ({ id, name: id, x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12 });
/** A document in the current schema (v5) with the given layout and the rest of the fields. */
const doc = (layout: Record<string, unknown>, rest: Record<string, unknown> = {}) => ({ v: 5, layout, ...rest });
const NO_CHECKS = { accepted: [], settings: { disabledWarnings: [] } };

describe('readProject', () => {
  it('fills the fields a stored Project lacks with the empty defaults', () => {
    const r = readProject({ name: 'Стар', walls: [wall('w1')] });
    expect(r).toEqual({
      ok: true,
      project: {
        v: 5, name: 'Стар',
        layout: { H: 2.6, walls: [{ id: 'w1', name: 'w1', x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12 }], doors: [], rooms: [], furniture: [] },
        devices: [], cables: [], seq: {}, ...NO_CHECKS,
      },
    });
  });

  it('keeps the values the stored Project has', () => {
    const r = readProject(doc({ H: 2.7, walls: [] }, { name: 'Рила', seq: { wall: 41 } }));
    expect(r.ok && r.project.layout.H).toBe(2.7);
    expect(r.ok && r.project.seq).toEqual({ wall: 41 });
  });

  it('reads a document in the current schema as it is', () => {
    const v5 = doc({ H: 2.7, walls: [wall('w1')], doors: [], rooms: [], furniture: [] }, { name: 'Рила', devices: [], cables: [], seq: { wall: 1 }, ...NO_CHECKS });
    expect(readProject(v5)).toEqual({ ok: true, project: v5 });
  });

  it('rejects anything that is not a Project object', () => {
    expect(readProject(null).ok).toBe(false);
    expect(readProject('x').ok).toBe(false);
    expect(readProject({ name: 'x' }).ok).toBe(false);
  });

  it('lists a wrong type with the path to the field', () => {
    const r = readProject(doc({ walls: [wall('w1'), { ...wall('w2'), th: 'дебела' }] }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['layout.walls[1].th']);
  });

  it('explains wrong types and missing fields in Bulgarian', () => {
    const { th: _, ...noTh } = wall('w2');
    const r = readProject(doc({ walls: [{ ...wall('w1'), x1: '0' }, noTh] }));
    expect(!r.ok && r.errors).toEqual([
      { path: 'layout.walls[0].x1', message: 'Очаква се число, а е текст.' },
      { path: 'layout.walls[1].th', message: 'Липсва задължително поле.' },
    ]);
  });

  it('rejects an id used twice in the document', () => {
    const r = readProject(doc({ walls: [wall('w1'), wall('w2')] }, {
      devices: [{ id: 'w2', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null }],
    }));
    expect(!r.ok && r.errors).toEqual([
      { path: 'devices[0].id', message: '„w2“ вече е зает от layout.walls[1].' },
    ]);
  });

  it('rejects references to objects that are not in the document', () => {
    const r = readProject(doc({
      walls: [wall('w1')],
      doors: [{ id: 'o1', wallId: 'w9', t: 0.5, w: 0.8, h: 2 }],
    }, {
      devices: [
        { id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3 },
        { id: 'd2', type: 'socket', name: 'К2', wallId: 'w8', t: 0.5, side: 1, z: 0.3 },
      ],
      cables: [{
        id: 'c1', name: 'Каб 1', type: '3x2.5', color: '#c00',
        points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w7', t: 0.2, z: 2.6 }, { kind: 'device', deviceId: 'd9' }],
      }],
    }));
    expect(!r.ok && r.errors).toEqual([
      { path: 'layout.doors[0].wallId', message: 'Няма стена „w9“.' },
      { path: 'devices[1].wallId', message: 'Няма стена „w8“.' },
      { path: 'cables[0].points[1].wallId', message: 'Няма стена „w7“.' },
      { path: 'cables[0].points[2].deviceId', message: 'Няма елемент „d9“.' },
    ]);
  });

  it('requires the fields the place of a device needs', () => {
    const r = readProject(doc({ walls: [wall('w1')] }, {
      devices: [
        { id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', z: 0.3 },
        { id: 'd2', type: 'light', name: 'Л1', wallId: null, x: 1, z: null },
      ],
    }));
    expect(!r.ok && r.errors).toEqual([
      { path: 'devices[0].t', message: 'Липсва задължително поле.' },
      { path: 'devices[1].y', message: 'Липсва задължително поле.' },
    ]);
  });

  it('requires two points per cable', () => {
    const r = readProject(doc({ walls: [] }, {
      devices: [{ id: 'd1', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null }],
      cables: [{ id: 'c1', name: 'Каб 1', type: '3x1.5', color: '#c00', points: [{ kind: 'device', deviceId: 'd1' }] }],
    }));
    expect(!r.ok && r.errors).toEqual([{ path: 'cables[0].points', message: 'Кабелът трябва да има поне 2 точки.' }]);
  });

  describe('v3 → v4', () => {
    const v3 = {
      v: 3, name: 'Рила', H: 2.7,
      walls: [wall('w1')],
      doors: [{ id: 'o1', wallId: 'w1', t: 0.5, w: 0.8, h: 2.1 }],
      rooms: [{ area: 4, pts: [[0, 0], [2, 0], [2, 2]] }],
      furniture: [{ name: 'Маса', x: 1, y: 1, w: 1, d: 1, h: 0.75 }],
      devices: [{ id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3 }],
      cables: [{ id: 'c1', name: 'Каб 1', type: '3x2.5', color: '#c00', points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.2, z: 2.6 }] }],
      seq: { wall: 1, socket: 1 },
    };

    it('moves the walls, doors, Стаи, furniture and the ceiling height into the layout', () => {
      expect(readProject(v3)).toEqual({
        ok: true,
        project: {
          v: 5, name: 'Рила',
          layout: { H: 2.7, walls: v3.walls, doors: v3.doors, rooms: v3.rooms, furniture: v3.furniture },
          devices: v3.devices, cables: v3.cables, seq: v3.seq, ...NO_CHECKS,
        },
      });
    });

    it('reads a document without `v` as v3, the format the POC wrote', () => {
      const { v: _, ...noV } = v3;
      expect(readProject(noV)).toEqual(readProject(v3));
    });

    it('leaves a document without `v` that already has a layout as it is', () => {
      const r = readProject({ name: 'Ръчно', layout: { walls: [wall('w1')] } });
      expect(r.ok && r.project.layout.walls).toEqual([wall('w1')]);
    });

    it('fills what a v3 document lacks with the empty defaults', () => {
      const r = readProject({ v: 3, walls: [wall('w1')] });
      expect(r.ok && r.project.layout).toEqual({ H: 2.6, walls: [wall('w1')], doors: [], rooms: [], furniture: [] });
    });
  });

  describe('v4 → v5', () => {
    it('gives a v4 document no Приети отклонения and no изключени Предупреждения', () => {
      const r = readProject({ v: 4, name: 'Рила', layout: { walls: [wall('w1')] } });
      expect(r.ok && r.project).toMatchObject({ v: 5, name: 'Рила', ...NO_CHECKS });
    });

    it('keeps what a v4 document already has', () => {
      const accepted = [{ check: 'Л16', objectId: 'd1', reason: '' }];
      const r = readProject({ v: 4, layout: { walls: [] }, accepted, settings: { disabledWarnings: ['Л14'] } });
      expect(r.ok && r.project).toMatchObject({ accepted, settings: { disabledWarnings: ['Л14'] } });
    });
  });

  describe('Приети отклонения и изключени Предупреждения', () => {
    const withChecks = (accepted: unknown[], disabledWarnings: string[] = []) => readProject(doc({ walls: [] }, { accepted, settings: { disabledWarnings } }));

    it('keeps a Грешка accepted with a reason and a Предупреждение accepted without one', () => {
      const r = withChecks([{ check: 'Л15', objectId: 'd1', reason: 'Захранва се отвън.' }, { check: 'Л16', objectId: 'd2' }]);
      expect(r.ok && r.project.accepted).toEqual([
        { check: 'Л15', objectId: 'd1', reason: 'Захранва се отвън.' },
        { check: 'Л16', objectId: 'd2', reason: '' },
      ]);
    });

    it('rejects a Грешка accepted without a reason', () => {
      const r = withChecks([{ check: 'Л15', objectId: 'd1', reason: '  ' }]);
      expect(!r.ok && r.errors).toEqual([{ path: 'accepted[0].reason', message: 'Прието отклонение на Грешка иска причина.' }]);
    });

    it('reads a Проверка that is not in the catalog, or a Грешка turned off, without an error', () => {
      expect(withChecks([{ check: 'Х1', objectId: 'd1' }], ['Х2', 'Л15']).ok).toBe(true);
    });

    it('gives every empty Project its own settings', () => {
      const a = emptyProject(), b = emptyProject();
      a.settings.disabledWarnings.push('Л14'); a.accepted.push({ check: 'Л16', objectId: 'd1', reason: '' });
      expect([b.settings.disabledWarnings, b.accepted]).toEqual([[], []]);
    });
  });

  describe('migrations', () => {
    // A made-up older schema: v1 stored walls as `segments` and v2 had the ceiling height in cm.
    const chain = {
      ...MIGRATIONS,
      1: (d: Record<string, unknown>) => { const { segments, ...rest } = d; return { ...rest, v: 2, walls: segments }; },
      2: (d: Record<string, unknown>) => ({ ...d, v: 3, H: (d.H as number) / 100 }),
    };

    it('runs every step from the stored version up to the current one', () => {
      const r = readProject({ v: 1, name: 'Стар', H: 270, segments: [wall('w1')] }, chain);
      expect(r.ok && r.project).toMatchObject({ v: 5, layout: { H: 2.7, walls: [wall('w1')] } });
    });

    it('validates the migrated document', () => {
      const r = readProject({ v: 2, H: 270, walls: [{ ...wall('w1'), th: null }] }, chain);
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['layout.walls[0].th']);
    });

    it('rejects a version the chain has no step for', () => {
      const r = readProject({ v: 0, walls: [] }, chain);
      expect(!r.ok && r.errors).toEqual([{ path: 'v', message: 'Схема v0 не се поддържа: няма миграция от v0.' }]);
    });

    it('rejects a document from a newer schema than the app knows', () => {
      const r = readProject({ v: 6, layout: { walls: [] } }, chain);
      expect(!r.ok && r.errors).toEqual([
        { path: 'v', message: 'Проектът е от по-нова схема (v6), а приложението познава v5. Презаредете страницата.' },
      ]);
    });
  });
});
