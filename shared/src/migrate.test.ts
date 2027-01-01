import { describe, expect, it } from 'vitest';
import { MIGRATIONS, readProject } from './migrate.ts';
import { emptyProject } from './project.ts';

const wall = (id: string) => ({ id, name: id, x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12, material: 'brick' });
/** A wall as the schemas before v6 kept it: without a Материал. */
const oldWall = (id: string) => ({ id, name: id, x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12 });
/** A document in the current schema (v26) with the given layout and the rest of the fields. */
const doc = (layout: Record<string, unknown>, rest: Record<string, unknown> = {}) => ({ v: 27, layout, ...rest });
/** A Рамка with one гнездо, as a socket of v5 becomes. */
const socketFrame = { type: 'frame', slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko' }] };
const NO_CHECKS = { accepted: [], settings: { disabledWarnings: [], beltProfile: 'n3', lampPower: 15, downlightPower: 7, stripPower: 10, socketPower: 300, kc: { lighting: 1, socket: 0.6, special: 1 }, accessible: false, wetDistance: 0.6, holeFill: 0.4, spareShare: 0.2, endReserve: 0.3, panelReserve: 0.5, margin: 0.1 } };
/** No Апарати and no Вериги, as every schema before v7. */
const NO_BOARDS = { breakers: [], circuits: [] };
/** No Конструкция: what a document before v10 is read with, and without Окачени тавани, Обшивки and Забранени зони before v14, and no gone walls before v20. */
const NO_STRUCTURE = { beams: [], columns: [], holes: [], ceilings: [], linings: [], zones: [], goneWalls: [] };
/** No Уреди: what a document before v12 is read with. */
const NO_APPLIANCES = { appliances: [] };
/** No Осветителни групи: what a document before v13 is read with. */
const NO_GROUPS = { groups: [] };
/**
 * The Cables of an older schema as the current one reads them: without a Верига (v7), and with
 * the type „3x2.5“ as СВТ 3 × 2,5 mm² and every Участък „в мазилка“ in a тръба (v11).
 */
const noCircuit = (cables: { type: string; points: object[] }[]) => cables.map(({ type, ...c }) => {
  const [cores, section] = type.split('x').map(Number);
  return { ...c, circuitId: null, kind: 'СВТ', cores, section, segments: c.points.slice(1).map(() => ({ place: 'plaster', conduit: true })) };
});

describe('readProject', () => {
  it('fills the fields a stored Project lacks with the empty defaults', () => {
    const r = readProject({ name: 'Стар', walls: [oldWall('w1')] });
    expect(r).toEqual({
      ok: true,
      project: {
        v: 27, name: 'Стар',
        layout: { H: 2.6, walls: [{ id: 'w1', name: 'w1', x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12, material: 'brick' }], doors: [], rooms: [], furniture: [] },
        devices: [], cables: [], seq: {}, ...NO_CHECKS, ...NO_BOARDS, ...NO_STRUCTURE, ...NO_APPLIANCES, ...NO_GROUPS,
      },
    });
  });

  it('keeps the values the stored Project has', () => {
    const r = readProject(doc({ H: 2.7, walls: [] }, { name: 'Рила', seq: { wall: 41 } }));
    expect(r.ok && r.project.layout.H).toBe(2.7);
    expect(r.ok && r.project.seq).toEqual({ wall: 41 });
  });

  it('reads a document in the current schema as it is', () => {
    const current = doc({ H: 2.7, walls: [wall('w1')], doors: [], rooms: [{ id: 'r1', name: 'Баня', kind: 'bathroom', bonding: true, area: 4, pts: [[0, 0], [2, 0], [2, 2]] }], furniture: [] }, {
      name: 'Рила', seq: { wall: 1 }, ...NO_CHECKS, ...NO_BOARDS, ...NO_STRUCTURE, ...NO_APPLIANCES, ...NO_GROUPS, cables: [],
      devices: [
        { id: 'd1', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...socketFrame },
        { id: 'd2', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP44', group: null },
      ],
    });
    expect(readProject(current)).toEqual({ ok: true, project: current });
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
      devices: [{ id: 'w2', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15 }],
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
        { id: 'd1', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...socketFrame },
        { id: 'd2', name: 'К2', wallId: 'w8', t: 0.5, side: 1, z: 0.3, ...socketFrame },
      ],
      cables: [{
        id: 'c1', name: 'Каб 1', cores: 3, section: 2.5, color: '#c00',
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
        { id: 'd1', name: 'К1', wallId: 'w1', z: 0.3, ...socketFrame },
        { id: 'd2', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, z: null, power: 15 },
      ],
    }));
    expect(!r.ok && r.errors).toEqual([
      { path: 'devices[0].t', message: 'Липсва задължително поле.' },
      { path: 'devices[1].y', message: 'Липсва задължително поле.' },
    ]);
  });

  it('requires two points per cable', () => {
    const r = readProject(doc({ walls: [] }, {
      devices: [{ id: 'd1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15 }],
      cables: [{ id: 'c1', name: 'Каб 1', cores: 3, section: 1.5, color: '#c00', points: [{ kind: 'device', deviceId: 'd1' }] }],
    }));
    expect(!r.ok && r.errors).toEqual([{ path: 'cables[0].points', message: 'Кабелът трябва да има поне 2 точки.' }]);
  });

  describe('v3 → v4', () => {
    const v3 = {
      v: 3, name: 'Рила', H: 2.7,
      walls: [oldWall('w1')],
      doors: [{ id: 'o1', wallId: 'w1', t: 0.5, w: 0.8, h: 2.1 }],
      rooms: [{ area: 4, pts: [[0, 0], [2, 0], [2, 2]] }],
      furniture: [{ name: 'Маса', x: 1, y: 1, w: 1, d: 1, h: 0.75 }],
      devices: [{ id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3 }],
      cables: [{ id: 'c1', name: 'Каб 1', type: '3x2.5', color: '#c00', points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.2, z: 2.6 }] }],
      seq: { wall: 1, socket: 1 },
    };

    it('moves the walls, doors, Стаи, furniture and the ceiling height into the layout', () => {
      const { H, walls, doors, rooms, furniture, ...rest } = v3;
      expect(MIGRATIONS[3]!(v3)).toEqual({ ...rest, layout: { H, walls, doors, rooms, furniture } });
    });

    it('reads a v3 document up to the current schema', () => {
      expect(readProject(v3)).toEqual({
        ok: true,
        project: {
          v: 27, name: 'Рила',
          layout: { H: 2.7, walls: [wall('w1')], doors: v3.doors.map((o) => ({ ...o, kind: 'door', z: 0 })), rooms: [{ id: 'r1', name: '', kind: null, bonding: false, ...v3.rooms[0] }], furniture: v3.furniture },
          devices: [{ id: 'd1', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...socketFrame }],
          cables: noCircuit(v3.cables), seq: v3.seq, ...NO_CHECKS, ...NO_BOARDS, ...NO_STRUCTURE, ...NO_APPLIANCES, ...NO_GROUPS,
        },
      });
    });

    it('reads a document without `v` as v3, the format the POC wrote', () => {
      const { v: _, ...noV } = v3;
      expect(readProject(noV)).toEqual(readProject(v3));
    });

    it('leaves a document without `v` that already has a layout as it is', () => {
      const r = readProject({ name: 'Ръчно', layout: { walls: [oldWall('w1')] } });
      expect(r.ok && r.project.layout.walls).toEqual([wall('w1')]);
    });

    it('fills what a v3 document lacks with the empty defaults', () => {
      const r = readProject({ v: 3, walls: [oldWall('w1')] });
      expect(r.ok && r.project.layout).toEqual({ H: 2.6, walls: [wall('w1')], doors: [], rooms: [], furniture: [] });
    });
  });

  describe('v4 → v5', () => {
    it('gives a v4 document no Приети отклонения and no изключени Предупреждения', () => {
      const r = readProject({ v: 4, name: 'Рила', layout: { walls: [oldWall('w1')] } });
      expect(r.ok && r.project).toMatchObject({ v: 27, name: 'Рила', ...NO_CHECKS });
    });

    it('keeps what a v4 document already has', () => {
      const accepted = [{ check: 'Л16', objectId: 'd1', reason: '' }];
      const r = readProject({ v: 4, layout: { walls: [] }, accepted, settings: { disabledWarnings: ['Л14'] } });
      expect(r.ok && r.project).toMatchObject({ accepted, settings: { disabledWarnings: ['Л14'] } });
    });
  });

  describe('v5 → v6', () => {
    const v5 = {
      v: 5, name: 'Рила',
      layout: {
        H: 2.6, walls: [oldWall('w1'), oldWall('w2')],
        rooms: [{ area: 4, pts: [[0, 0], [2, 0], [2, 2]] }, { pts: [[3, 0], [4, 0], [4, 1]] }],
      },
      devices: [
        { id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3 },
        { id: 'd2', type: 'switch', name: 'Кл1', wallId: 'w2', t: 0.2, side: -1, z: 1.1 },
        { id: 'd3', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null, side: 1 },
        { id: 'd4', type: 'box', name: 'РК1', wallId: null, x: 2, y: 1, z: null },
        { id: 'd5', type: 'panel', name: 'Т', wallId: 'w1', t: 0.9, side: 1, z: 1.5 },
      ],
      cables: [{ id: 'c1', name: 'Каб 1', type: '3x2.5', color: '#c00', points: [{ kind: 'device', deviceId: 'd5' }, { kind: 'device', deviceId: 'd1' }] }],
      seq: { socket: 1, switch: 1 }, ...NO_CHECKS,
    };
    const read = () => { const r = readProject(v5); if (!r.ok) throw new Error(JSON.stringify(r.errors)); return r.project; };

    it('gives a v5 document the Профил на поясите of Наредба № 3 and keeps its изключени Предупреждения', () => {
      const r = readProject({ ...v5, settings: { disabledWarnings: ['Л14'] } });
      expect(r.ok && r.project.settings).toEqual({ ...NO_CHECKS.settings, disabledWarnings: ['Л14'] });
    });

    it('turns a socket into a Рамка with one гнездо', () => {
      expect(read().devices[0]).toEqual({ id: 'd1', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...socketFrame });
    });

    it('turns a switch into a Рамка with a one-Клавиш ключ in no Осветителна група', () => {
      expect(read().devices[1]).toEqual({
        id: 'd2', type: 'frame', name: 'Кл1', wallId: 'w2', t: 0.2, side: -1, z: 1.1,
        slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: [{ group: null }] }],
      });
    });

    it('gives a lamp 15 W and leaves boxes and panels as they are', () => {
      expect(read().devices.slice(2)).toEqual([{ ...v5.devices[2], kind: 'pendant', power: 15, ip: 'IP20', group: null }, v5.devices[3], v5.devices[4]]);
    });

    it('makes every wall brick', () => {
      expect(read().layout.walls.map((w) => w.material)).toEqual(['brick', 'brick']);
    });

    it('gives the Стаи an id, an empty name and no Вид, which is „жилищна“ with Л7', () => {
      expect(read().layout.rooms).toEqual([
        { id: 'r1', name: '', kind: null, bonding: false, area: 4, pts: [[0, 0], [2, 0], [2, 2]] },
        { id: 'r2', name: '', kind: null, bonding: false, pts: [[3, 0], [4, 0], [4, 1]] },
      ]);
    });

    it('gives a Стая an id no other object has', () => {
      const r = readProject({ ...v5, layout: { ...v5.layout, walls: [oldWall('r1')] }, devices: [], cables: [] });
      expect(r.ok && r.project.layout.rooms.map((x) => x.id)).toEqual(['r1-2', 'r2']);
    });

    it('keeps the Cables as they are, without a Верига', () => {
      expect(read().cables).toEqual(noCircuit(v5.cables));
    });
  });

  describe('v7 → v8', () => {
    it('reads the doors of v7 as doors from the floor, with nothing from Sweet Home 3D', () => {
      const r = readProject({ v: 7, layout: { walls: [wall('w1')], doors: [{ id: 'o1', wallId: 'w1', t: 0.5, w: 0.9, h: 2.05 }] } });
      expect(r.ok && r.project.v).toBe(27);
      expect(r.ok && r.project.layout.doors).toEqual([{ id: 'o1', wallId: 'w1', t: 0.5, w: 0.9, h: 2.05, kind: 'door', z: 0 }]);
      expect(r.ok && r.project.sh3d).toBeUndefined();
      expect(r.ok && r.project.report).toBeUndefined();
    });

    it('keeps the ids of Sweet Home 3D on the walls and the Стаи', () => {
      const r = readProject(doc({
        walls: [{ ...wall('w1'), sh3dId: 'wall-1' }],
        rooms: [{ id: 'r1', name: '', kind: null, pts: [[0, 0], [1, 0], [1, 1]], sh3dId: 'room-1' }],
      }));
      expect(r.ok && r.project.layout.walls[0].sh3dId).toBe('wall-1');
      expect(r.ok && r.project.layout.rooms[0].sh3dId).toBe('room-1');
    });
  });

  describe('v8 → v9', () => {
    const v8 = {
      v: 8, name: 'Баня', seq: {}, cables: [], ...NO_CHECKS,
      layout: { H: 2.6, walls: [wall('w1')], rooms: [{ id: 'r1', name: 'Баня', kind: 'bathroom', pts: [[0, 0], [2, 0], [2, 2]] }] },
      devices: [
        { id: 'd1', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...socketFrame, ip: 'IP44' },
        { id: 'd2', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15 },
      ],
    };
    const read = () => { const r = readProject(v8); if (!r.ok) throw new Error(JSON.stringify(r.errors)); return r.project; };

    it('gives every Стая, a баня too, no „допълнително изравняване на потенциалите“', () => {
      expect(read().layout.rooms.map((r) => [r.kind, r.bonding])).toEqual([['bathroom', false]]);
    });

    it('gives a lamp IP20 whatever its Стая, and leaves the IP of a Рамка as it is', () => {
      expect(read().devices.map((d) => (d.type === 'frame' || d.type === 'light' ? d.ip : null))).toEqual(['IP44', 'IP20']);
    });
  });

  describe('Рамки, Стаи и Материал на стена', () => {
    const frame = (over: Record<string, unknown>) => ({ id: 'd1', name: 'Р1', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...socketFrame, ...over });
    const withDevices = (devices: unknown[]) => readProject(doc({ walls: [wall('w1')] }, { devices }));

    it('keeps a Рамка with a ключ with two Клавиша and a гнездо', () => {
      const modules = [{ kind: 'switch', size: 1, keys: [{ group: null }, { group: null }] }, { kind: 'socket', size: 1, socket: 'usb' }];
      const r = withDevices([frame({ slots: 2, ip: 'IP44', orient: 'v', modules })]);
      expect(r.ok && r.project.devices[0]).toMatchObject({ slots: 2, ip: 'IP44', orient: 'v', modules });
    });

    it('rejects Модули that take more places than the Рамка has', () => {
      const r = withDevices([frame({ slots: 1, modules: [{ kind: 'socket', size: 1 }, { kind: 'socket', size: 1 }] })]);
      expect(!r.ok && r.errors).toEqual([{ path: 'devices[0].modules', message: 'Модулите заемат 2 места, а Рамката има 1.' }]);
    });

    it('allows from 1 to 5 places in a Рамка', () => {
      expect(withDevices([frame({ slots: 5 })]).ok).toBe(true);
      expect(!withDevices([frame({ slots: 6 })]).ok).toBe(true);
      expect(!withDevices([frame({ slots: 0 })]).ok).toBe(true);
    });

    it('allows a ключ with one or two Клавиша', () => {
      const sw = (n: number) => frame({ slots: 1, modules: [{ kind: 'switch', size: 1, keys: Array.from({ length: n }, () => ({ group: null })) }] });
      expect([0, 1, 2, 3].map((n) => withDevices([sw(n)]).ok)).toEqual([false, true, true, false]);
    });

    it('knows no socket or switch outside a Рамка any more', () => {
      const r = withDevices([{ id: 'd1', type: 'socket', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3 }]);
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['devices[0].type']);
    });

    it('rejects a Стая whose id another object has', () => {
      const r = readProject(doc({ walls: [wall('w1')], rooms: [{ id: 'w1', pts: [] }] }));
      expect(!r.ok && r.errors).toEqual([{ path: 'layout.rooms[0].id', message: '„w1“ вече е зает от layout.walls[0].' }]);
    });

    it('rejects a Вид на Стая and a Материал it does not know', () => {
      const r = readProject(doc({ walls: [{ ...wall('w1'), material: 'дърво' }], rooms: [{ id: 'r1', kind: 'гараж', pts: [] }] }));
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['layout.walls[0].material', 'layout.rooms[0].kind']);
    });
  });

  describe('v6 → v7', () => {
    it('gives a v6 document no Апарати and no Вериги, and its Cables no Верига', () => {
      const r = readProject({
        v: 6, layout: { walls: [] },
        devices: [{ id: 'd1', type: 'panel', name: 'Т', wallId: null, x: 0, y: 0, z: null }, { id: 'd2', type: 'box', name: 'РК', wallId: null, x: 1, y: 0, z: null }],
        cables: [{ id: 'c1', name: 'Каб 1', type: '3x2.5', color: '#c00', points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'device', deviceId: 'd2' }] }],
      });
      expect(r.ok && r.project).toMatchObject({ v: 27, breakers: [], circuits: [], cables: [{ id: 'c1', circuitId: null }] });
    });
  });

  describe('Табла, Апарати и Вериги', () => {
    const panel = (id: string) => ({ id, type: 'panel', name: id, wallId: null, x: 0, y: 0, z: null });
    const box = (id: string) => ({ id, type: 'box', name: id, wallId: null, x: 1, y: 0, z: null });
    const brk = (id: string, kind: string, panelId: string, parentId: string | null = null) => ({ id, panelId, parentId, kind, name: id });
    const cable = (circuitId: string | null) => ({ id: 'c1', name: 'Каб 1', type: '3x2.5', color: '#c00', circuitId, points: [{ kind: 'device', deviceId: 'T' }, { kind: 'device', deviceId: 'B' }] });
    const board = (extra: Record<string, unknown> = {}) => doc({ walls: [] }, {
      v: 9, devices: [panel('T'), box('B')],
      breakers: [brk('Q0', 'main', 'T'), brk('F1', 'rcd', 'T', 'Q0'), brk('Q1', 'mcb', 'T', 'F1')],
      circuits: [{ id: 'V1', breakerId: 'Q1', name: 'Контакти хол' }],
      cables: [cable('V1')],
      ...extra,
    });

    it('keeps a tree of Апарати with a Верига on an автомат and a Cable on the Верига', () => {
      const r = readProject(board());
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      expect(r.project.breakers.map((b) => [b.id, b.parentId, b.kind])).toEqual([['Q0', null, 'main'], ['F1', 'Q0', 'rcd'], ['Q1', 'F1', 'mcb']]);
      expect(r.project.circuits).toEqual([{ id: 'V1', breakerId: 'Q1', name: 'Контакти хол', kc: null }]);
      expect(r.project.cables[0]!.circuitId).toBe('V1');
    });

    it('gives an Апарат the defaults of its fields', () => {
      const r = readProject(board());
      expect(r.ok && r.project.breakers[2]).toMatchObject({ In: 16, curve: 'B', poles: '1P+N', width: 1 });
    });

    it('rejects an Апарат in a device that is not a Табло, or under an Апарат of another Табло', () => {
      const r = readProject(board({ devices: [panel('T'), box('B'), panel('T2')], breakers: [brk('Q0', 'main', 'T'), brk('F1', 'rcd', 'B'), brk('Q1', 'mcb', 'T2', 'Q0')], circuits: [] , cables: [cable(null)] }));
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['breakers[1].panelId', 'breakers[2].parentId']);
    });

    it('puts an Апарат only under a главен прекъсвач or a ДТЗ', () => {
      const r = readProject(board({ breakers: [brk('Q0', 'main', 'T'), brk('F1', 'rcd', 'T', 'Q0'), brk('Q1', 'mcb', 'T', 'F1'), brk('Q2', 'mcb', 'T', 'Q1')] }));
      expect(!r.ok && r.errors).toEqual([{ path: 'breakers[3].parentId', message: 'Апарат стои само под главен прекъсвач или ДТЗ, а „Q1“ е автомат.' }]);
    });

    it('rejects a loop in the tree of Апарати', () => {
      const r = readProject(board({ breakers: [brk('Q0', 'main', 'T', 'Q1'), brk('F1', 'rcd', 'T', 'Q0'), brk('Q1', 'mcb', 'T', 'F1')] }));
      expect(!r.ok && r.errors.map((e) => e.message)).toContain('Апаратите образуват цикъл.');
    });

    it('hangs a Верига only on an Апарат with токова защита: an автомат or an RCBO', () => {
      const r = readProject(board({ circuits: [{ id: 'V1', breakerId: 'F1', name: '' }] }));
      expect(!r.ok && r.errors).toEqual([{ path: 'circuits[0].breakerId', message: 'Верига виси само на автомат или RCBO, а „F1“ е ДТЗ.' }]);
    });

    it('rejects a Cable on a Верига that is not in the document', () => {
      const r = readProject(board({ cables: [cable('V9')] }));
      expect(!r.ok && r.errors).toEqual([{ path: 'cables[0].circuitId', message: 'Няма Верига „V9“.' }]);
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

    it('reads the Профил на поясите, Наредба № 3 when a document has none, and rejects an unknown one', () => {
      const r = withChecks([]);
      expect(r.ok && r.project.settings).toEqual(NO_CHECKS.settings);
      const din = readProject(doc({ walls: [] }, { settings: { disabledWarnings: [], beltProfile: 'din' } }));
      expect(din.ok && din.project.settings.beltProfile).toBe('din');
      expect(readProject(doc({ walls: [] }, { settings: { beltProfile: 'bs' } })).ok).toBe(false);
    });

    it('reads the profile „Достъпна среда“ and the Праг Р5, off and 0,6 m when a document has none, and rejects a Праг that is not positive', () => {
      const r = readProject(doc({ walls: [] }, { settings: { accessible: true, wetDistance: 0.3 } }));
      expect(r.ok && r.project.settings).toMatchObject({ accessible: true, wetDistance: 0.3 });
      expect(readProject(doc({ walls: [] }, { settings: { wetDistance: 0 } })).ok).toBe(false);
    });

    it('reads a Cable with a point in the floor', () => {
      const cables = [{ id: 'c1', name: 'Каб1', cores: 3, section: 2.5, color: '', points: [{ kind: 'ceiling', x: 1, y: 1 }, { kind: 'floor', x: 1, y: 0.2 }] }];
      const r = readProject(doc({ walls: [] }, { cables }));
      expect(r.ok && r.project.cables[0]!.points[1]).toEqual({ kind: 'floor', x: 1, y: 0.2 });
    });

    it('gives every empty Project its own settings', () => {
      const a = emptyProject(), b = emptyProject();
      a.settings.disabledWarnings.push('Л14'); a.accepted.push({ check: 'Л16', objectId: 'd1', reason: '' });
      expect([b.settings.disabledWarnings, b.accepted]).toEqual([[], []]);
    });
  });

  describe('v9 → v10', () => {
    it('gives a v9 document no Греди, Колони and Отвори', () => {
      const r = readProject({ v: 9, layout: { walls: [wall('w1')] } });
      expect(r.ok && { beams: r.project.beams, columns: r.project.columns, holes: r.project.holes }).toEqual({ beams: [], columns: [], holes: [] });
    });
  });

  describe('v10 → v11', () => {
    const pts = [{ kind: 'device', deviceId: 'd1' }, { kind: 'ceiling', x: 1, y: 1 }, { kind: 'ceiling', x: 2, y: 1 }];
    const v10 = (type: string) => readProject({ v: 10, layout: { walls: [] }, devices: [{ id: 'd1', type: 'box', name: 'РК1', wallId: null, x: 0, y: 0, z: null }], cables: [{ id: 'c1', name: 'Каб1', type, color: '#c00', circuitId: null, points: pts }] });

    it('turns the type of a Cable into СВТ with its Жила and сечение, and gives each Участък „в мазилка“ in a тръба', () => {
      const r = v10('3x2.5');
      expect(r.ok && r.project.cables[0]).toEqual({
        id: 'c1', name: 'Каб1', color: '#c00', circuitId: null, points: pts,
        kind: 'СВТ', cores: 3, section: 2.5,
        segments: [{ place: 'plaster', conduit: true }, { place: 'plaster', conduit: true }],
      });
      expect(v10('5x2.5').ok && (v10('5x2.5') as { project: { cables: { cores: number; section: number }[] } }).project.cables[0]).toMatchObject({ cores: 5, section: 2.5 });
    });

    it('makes a Cable of a type it does not know, or one the schema would refuse, 3×2,5', () => {
      for (const type of ['нещо', '3x0.75', '2x1', '7x1.5']) {
        const r = v10(type);
        expect(r.ok && r.project.cables[0], type).toMatchObject({ kind: 'СВТ', cores: 3, section: 2.5 });
      }
    });
  });

  describe('Участъци от Кабел', () => {
    const cable = (rest: Record<string, unknown>) => ({ id: 'c1', name: 'Каб1', color: '', kind: 'СВТ', cores: 3, section: 2.5, points: [{ kind: 'ceiling', x: 0, y: 0 }, { kind: 'ceiling', x: 1, y: 0 }], ...rest });
    const read = (c: Record<string, unknown>) => readProject(doc({ walls: [] }, { v: 12, cables: [c] }));

    it('reads a Участък in a кухина, in the изолация, without a тръба, and one with a diameter of the гофре set by hand', () => {
      const r = read(cable({ segments: [{ place: 'insulation', conduit: false }] }));
      expect(r.ok && r.project.cables[0]!.segments).toEqual([{ place: 'insulation', conduit: false }]);
      const d = read(cable({ segments: [{ place: 'surface', conduitDia: 20 }] }));
      expect(d.ok && d.project.cables[0]!.segments).toEqual([{ place: 'surface', conduit: true, conduitDia: 20 }]);
    });

    it('rejects a сечение the table of I_Z does not have, and a Cable of one Жило', () => {
      const r = read(cable({ section: 3, cores: 1 }));
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['cables[0].cores', 'cables[0].section']);
    });
  });

  describe('v11 → v12', () => {
    it('gives a v11 document no Уреди, and leaves its гнезда without one', () => {
      const k1 = { id: 'k1', name: 'К1', wallId: 'w1', t: 0.5, z: 0.3, ...socketFrame };
      const r = readProject({ v: 11, layout: { walls: [wall('w1')] }, devices: [k1] });
      expect(r.ok && r.project.appliances).toEqual([]);
      expect(r.ok && r.project.devices).toEqual([k1]);
    });
  });

  describe('Уреди и Изводи за кабел', () => {
    const boiler = { id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 };
    const washer = { id: 'u2', name: 'Пералня', template: 'washer', power: 2200 };
    const outlet = { id: 'i1', name: 'Изв1', type: 'outlet', wallId: 'w1', t: 0.5, z: 1.8, ip: 'IP44', appliance: 'u1' };
    const frame = (appliance: string | null) => ({ id: 'k1', name: 'К1', wallId: 'w1', t: 0.2, z: 1.1, ...socketFrame, modules: [{ kind: 'socket', size: 1, socket: 'schuko', appliance }] });
    const read = (devices: unknown[], appliances: unknown[]) => readProject(doc({ walls: [wall('w1')] }, { devices, appliances }));

    it('reads a Извод за кабел with its Уред, and a Уред on a гнездо', () => {
      const r = read([outlet, frame('u2')], [boiler, washer]);
      expect(r.ok && r.project.devices[0]).toEqual({ ...outlet, group: null });
      expect(r.ok && r.project.appliances).toEqual([boiler, washer]);
    });

    it('reads a Извод за кабел without a Уред, IP20 when it has none, and a Уред connected to nothing', () => {
      const { ip: _ip, appliance: _a, ...bare } = outlet;
      const r = read([bare], [boiler]);
      expect(r.ok && r.project.devices[0]).toEqual({ ...bare, ip: 'IP20', group: null });
    });

    it('reads a Извод за кабел on the ceiling', () => {
      const r = read([{ ...outlet, wallId: null, t: undefined, x: 1, y: 1, z: null }], [boiler]);
      expect(r.ok).toBe(true);
    });

    it('rejects a Крайна точка with a Уред that is not in the document', () => {
      const r = read([outlet, frame('u9')], []);
      expect(!r.ok && r.errors).toEqual([
        { path: 'devices[0].appliance', message: 'Няма Уред „u1“.' },
        { path: 'devices[1].modules[0].appliance', message: 'Няма Уред „u9“.' },
      ]);
    });

    it('rejects a Уред on its own контакт at a Извод, and a директно захранен Уред at a гнездо', () => {
      const r = read([{ ...outlet, appliance: 'u2' }, frame('u1')], [boiler, washer]);
      expect(!r.ok && r.errors).toEqual([
        { path: 'devices[0].appliance', message: 'Уредът „Пералня“ е на собствен контакт, в гнездо, а не на Извод за кабел.' },
        { path: 'devices[1].modules[0].appliance', message: 'Уредът „Бойлер“ се захранва директно, от Извод за кабел, а не от гнездо.' },
      ]);
    });

    it('rejects a Уред connected to two Крайни точки', () => {
      const r = read([outlet, { ...outlet, id: 'i2', name: 'Изв2' }], [boiler]);
      expect(!r.ok && r.errors).toEqual([{ path: 'devices[1].appliance', message: 'Уредът „Бойлер“ вече е свързан с Изв1.' }]);
    });

    it('rejects a Уред of an unknown template or with a negative power', () => {
      const r = read([], [{ ...boiler, template: 'fridge' }, { ...washer, power: -1 }]);
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['appliances[0].template', 'appliances[1].power']);
    });

    it('rejects a Уред with the id of another object', () => {
      const r = read([], [{ ...boiler, id: 'w1' }]);
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['appliances[0].id']);
    });
  });

  describe('Греди, Колони и Отвори', () => {
    const concrete = { ...wall('w1'), material: 'concrete' };
    const beam = { id: 'b1', name: 'Г1', x1: 0, y1: 1, x2: 4, y2: 1 };
    const column = { id: 'k1', name: 'К1', x: 2, y: 2 };
    const read = (rest: Record<string, unknown>, walls: unknown[] = [concrete]) => readProject(doc({ walls }, rest));

    it('reads a Греда with 250 mm width, no offset and 350 mm under the ceiling, and a Колона of 300 × 300 mm', () => {
      const r = read({ beams: [beam], columns: [column] });
      expect(r.ok && r.project.beams).toEqual([{ ...beam, w: 0.25, off: 0, depth: 0.35 }]);
      expect(r.ok && r.project.columns).toEqual([{ ...column, w: 0.3, d: 0.3, a: 0 }]);
    });

    it('reads an existing Отвор in a Греда, a Колона and a стоманобетонна стена', () => {
      const holes = [
        { id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4 },
        { id: 'o2', name: 'О2', host: 'column', hostId: 'k1', t: 0.5, z: 1 },
        { id: 'o3', name: 'О3', host: 'wall', hostId: 'w1', t: 0.2, z: 2.4 },
      ];
      const r = read({ beams: [beam], columns: [column], holes });
      expect(r.ok && r.project.holes[0]).toEqual({ ...holes[0], dia: 0.05, status: 'existing', reason: '' });
      expect(r.ok && r.project.holes.length).toBe(3);
    });

    it('rejects an Отвор in a wall that is not стоманобетон', () => {
      const r = read({ holes: [{ id: 'o1', name: 'О1', host: 'wall', hostId: 'w1', t: 0.5, z: 1 }] }, [wall('w1')]);
      expect(!r.ok && r.errors).toEqual([{ path: 'holes[0].hostId', message: 'Отвор има само в Греда, Колона или стоманобетонна стена.' }]);
    });

    it('rejects an Отвор in a Греда or Колона that is not in the document', () => {
      const r = read({ holes: [{ id: 'o1', name: 'О1', host: 'beam', hostId: 'b9', t: 0.5, z: 1 }, { id: 'o2', name: 'О2', host: 'column', hostId: 'k9', t: 0.5, z: 1 }] });
      expect(!r.ok && r.errors.map((e) => e.message)).toEqual(['Няма Греда „b9“.', 'Няма Колона „k9“.']);
    });

    it('rejects a разрешен Отвор without a reason and keeps one with it', () => {
      const o = { id: 'o1', name: 'О1', host: 'wall', hostId: 'w1', t: 0.5, z: 1, status: 'permitted' };
      const r = read({ holes: [{ ...o, reason: ' ' }] });
      expect(!r.ok && r.errors).toEqual([{ path: 'holes[0].reason', message: 'Разрешеният Отвор иска причина.' }]);
      expect(read({ holes: [{ ...o, reason: 'Съгласувано с конструктора.' }] }).ok).toBe(true);
    });

    it('rejects a Греда or a Колона whose id another object has', () => {
      const r = read({ beams: [{ ...beam, id: 'w1' }], columns: [{ ...column, id: 'w1' }] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['beams[0].id', 'columns[0].id']);
    });
  });

  describe('v12 → v13', () => {
    it('gives a v12 document no Осветителни групи, its lamps no група and its Клавиши none', () => {
      const r = readProject({
        v: 12, layout: { walls: [wall('w1')] },
        devices: [
          { id: 'd1', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP20' },
          { id: 'd2', type: 'frame', name: 'Кл1', wallId: 'w1', t: 0.5, z: 1, slots: 1, ip: 'IP20', modules: [{ kind: 'switch', size: 1, keys: [{ group: 'g?' }] }] },
        ],
      });
      expect(r.ok && r.project.groups).toEqual([]);
      expect(r.ok && r.project.devices.map((d) => (d.type === 'light' ? d.group : d.type === 'frame' && d.modules[0]!.kind === 'switch' ? d.modules[0]!.keys : null))).toEqual([null, [{ group: null }]]);
    });
  });

  describe('Осветителни групи', () => {
    const lamp = (id: string, group: string | null) => ({ id, type: 'light', kind: 'pendant', name: id, wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP20', group });
    const ключ = (id: string, groups: (string | null)[]) => ({ id, type: 'frame', name: id, wallId: 'w1', t: 0.5, z: 1, slots: 1, ip: 'IP20', modules: [{ kind: 'switch', size: 1, keys: groups.map((group) => ({ group })) }] });
    const read = (rest: Record<string, unknown>) => readProject(doc({ walls: [wall('w1')] }, rest));

    it('reads a група with a name, the lamps in it and the Клавиши that switch it', () => {
      const r = read({ groups: [{ id: 'g1', name: 'Хол' }], devices: [lamp('l1', 'g1'), ключ('s1', ['g1', null])] });
      expect(r.ok && r.project.groups).toEqual([{ id: 'g1', name: 'Хол' }]);
    });

    it('rejects a lamp or a Клавиш in a група that is not in the document', () => {
      const r = read({ devices: [lamp('l1', 'g9'), ключ('s1', ['g8'])] });
      expect(!r.ok && r.errors).toEqual([
        { path: 'devices[0].group', message: 'Няма Осветителна група „g9“.' },
        { path: 'devices[1].modules[0].keys[0].group', message: 'Няма Осветителна група „g8“.' },
      ]);
    });

    it('rejects a група whose id another object has', () => {
      const r = read({ groups: [{ id: 'w1', name: '' }] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['groups[0].id']);
    });
  });

  describe('v13 → v14', () => {
    it('gives a v13 document no Окачени тавани, Обшивки and Забранени зони, and leaves its кутии without a ревизионен отвор', () => {
      const r = readProject({ v: 13, layout: { walls: [wall('w1')] }, devices: [{ id: 'd1', type: 'box', name: 'РК1', wallId: null, x: 1, y: 1, z: null }] });
      expect(r.ok && { ceilings: r.project.ceilings, linings: r.project.linings, zones: r.project.zones }).toEqual({ ceilings: [], linings: [], zones: [] });
      expect(r.ok && r.project.devices[0]).toEqual({ id: 'd1', type: 'box', name: 'РК1', wallId: null, x: 1, y: 1, z: null });
    });
  });

  describe('v22 → v23', () => {
    it('reads the Уреди of a v22 document as they were, and takes ЛЕД осветление and Вентилатор', () => {
      const u = (template: string) => ({ id: 'u1', name: 'У', template, power: 40 });
      const old = readProject({ v: 22, layout: { walls: [] }, appliances: [u('hob')] });
      expect(old.ok && old.project).toMatchObject({ v: 27, appliances: [u('hob')] });
      for (const t of ['led', 'fan']) {
        const r = readProject(doc({ walls: [] }, { appliances: [u(t)] }));
        expect(r.ok && r.project.appliances).toEqual([u(t)]);
      }
    });
  });

  describe('v21 → v22', () => {
    it('reads the Рамки and the Модули of a v21 document as they were', () => {
      const modules = [
        { kind: 'socket', size: 1, socket: 'usb' }, { kind: 'switch', size: 1, keys: [{ group: null }, { group: null }] }, { kind: 'socket', size: 1, socket: 'schuko-ip44' },
      ];
      const frame = { id: 'd1', type: 'frame', name: 'К1', wallId: null, x: 1, y: 1, z: 0.3, slots: 5, ip: 'IP20', orient: 'v', modules };
      const r = readProject({ v: 21, layout: { walls: [] }, devices: [frame] });
      expect(r.ok && r.project.devices).toEqual([frame]);
    });

    it('takes a LAN Модул, and counts its place', () => {
      const frame = (slots: number) => ({ id: 'd1', type: 'frame', name: 'К1', wallId: null, x: 1, y: 1, z: 0.3, slots, ip: 'IP20', modules: [{ kind: 'lan' }, { kind: 'socket' }] });
      const r = readProject(doc({ walls: [] }, { devices: [frame(2)] }));
      expect(r.ok && r.project.devices).toMatchObject([{ modules: [{ kind: 'lan', size: 1 }, { kind: 'socket' }] }]);
      expect(readProject(doc({ walls: [] }, { devices: [frame(1)] })).ok).toBe(false);
    });
  });

  describe('v20 → v21', () => {
    it('reads a v20 document as it was, without refused предложения', () => {
      const row = { kind: 'moved', object: { kind: 'device', id: 'd1' }, name: 'К1', by: 0.1, end: false, reviewed: true };
      const report = { at: '2026-12-01T10:00:00.000Z', file: 'Rila.sh3d', counts: { walls: 0, arcWalls: 0, doors: 0, windows: 0, rooms: 0, furniture: 0, unattached: 0 }, rows: [row] };
      const r = readProject({ v: 20, layout: { walls: [] }, report });
      expect(r.ok && { declined: r.project.declined, report: r.project.report }).toEqual({ declined: undefined, report });
    });

    it('takes the rows of предложения and a Уред that remembers its мебел', () => {
      const furniture = { name: 'Пералня', x: 1, y: 2, sh3dId: 'pieceOfFurniture-1' };
      const rows = [
        { kind: 'appliance', furniture, template: 'washer', answer: 'accepted', object: { kind: 'device', id: 'd1' }, reviewed: false },
        { kind: 'roomKind', object: { kind: 'room', id: 'r1' }, name: 'Баня', suggest: 'bathroom', answer: null, reviewed: false },
        { kind: 'height', from: 2.6, to: 2.7, reviewed: false },
      ];
      const report = { at: '2026-12-01T10:00:00.000Z', file: 'Rila.sh3d', counts: { walls: 0, arcWalls: 0, doors: 0, windows: 0, rooms: 0, furniture: 0, unattached: 0 }, rows };
      const r = readProject({ v: 23, layout: { walls: [] }, report, appliances: [{ id: 'u1', name: 'Пералня', template: 'washer', power: 2200, furniture }], declined: [furniture] });
      expect(r.ok && r.project.report!.rows).toEqual(rows);
      expect(r.ok && r.project.appliances[0]!.furniture).toEqual(furniture);
    });
  });

  describe('v19 → v20', () => {
    it('reads a v19 document as it was, with no gone walls and the rows of its Доклад', () => {
      const row = { kind: 'unattached', what: 'door', name: 'Врата', x: 1, y: 2, w: 0.8, reviewed: false };
      const report = { at: '2026-12-01T10:00:00.000Z', file: 'Rila.sh3d', counts: { walls: 0, arcWalls: 0, doors: 1, windows: 0, rooms: 0, furniture: 0, unattached: 1 }, rows: [row] };
      const r = readProject({ v: 19, layout: { walls: [] }, report });
      expect(r.ok && { goneWalls: r.project.goneWalls, report: r.project.report }).toEqual({ goneWalls: [], report });
    });

    it('takes an object on a gone wall, but a door only in a wall of the layout', () => {
      const gone = { id: 'w9', name: 'С9', x1: 0, y1: 0, x2: 2, y2: 0, th: 0.1, material: 'brick' };
      const dev = { id: 'd1', type: 'box', name: 'РК1', wallId: 'w9', t: 0.5, z: 1 };
      expect(readProject({ v: 23, layout: { walls: [] }, goneWalls: [gone], devices: [dev] }).ok).toBe(true);
      const door = { id: 'o1', wallId: 'w9', t: 0.5, w: 0.8, h: 2 };
      const r = readProject({ v: 23, layout: { walls: [], doors: [door] }, goneWalls: [gone] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['layout.doors[0].wallId']);
    });
  });

  describe('v18 → v19', () => {
    it('reads a v18 document as it was, with the Резерв на край 0,15 m and 0,5 m and the Запас 10 %', () => {
      const r = readProject({ v: 18, layout: { walls: [] }, settings: { spareShare: 0.3 } });
      expect(r.ok && r.project.settings).toMatchObject({ spareShare: 0.3, endReserve: 0.3, panelReserve: 0.5, margin: 0.1 });
    });
  });

  describe('v17 → v18', () => {
    it('reads a v17 document as it was: the Табло takes the Корпус by default and the подредба from the tree, Л9 at 20 %', () => {
      const panel = { id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null };
      const r = readProject({ v: 17, layout: { walls: [] }, devices: [panel] });
      expect(r.ok && r.project.devices).toEqual([panel]);
      expect(r.ok && r.project.settings.spareShare).toBe(0.2);
    });
  });

  describe('Корпус и ръчни места в Изгледа отпред', () => {
    const panel = (rest: object) => ({ id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null, ...rest });
    const breaker = (id: string, panelId = 'T') => ({ id, panelId, kind: 'mcb' });
    const read = (devices: object[], breakers: object[] = []) => readProject(doc({ walls: [] }, { devices, breakers }));

    it('reads 2 Корпуса 3×12 and the rows of the Апарати', () => {
      const r = read([panel({ enclosure: { count: 2, rows: 3, modules: 12 }, front: [['A1'], [], ['A2']] })], [breaker('A1'), breaker('A2')]);
      expect(r.ok && r.project.devices[0]).toMatchObject({ enclosure: { count: 2, rows: 3, modules: 12 }, front: [['A1'], [], ['A2']] });
    });

    it('refuses a Корпус without rows and an Апарат of another Табло or twice in the rows', () => {
      const r = read([panel({ enclosure: { count: 1, rows: 0, modules: 12 }, front: [['A1', 'B1'], ['A1']] }), panel({ id: 'T2' })], [breaker('A1'), breaker('B1', 'T2')]);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['devices[0].enclosure.rows', 'devices[0].front[0][1]', 'devices[0].front[1][0]']);
    });
  });

  describe('v16 → v17', () => {
    it('reads a v16 document as it was, with Запълване на Отвор at 40 %', () => {
      const cable = { id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, color: '#000', circuitId: null, segments: [{ place: 'plaster', conduit: true }], points: [{ kind: 'ceiling', x: 0, y: 0 }, { kind: 'ceiling', x: 1, y: 0 }] };
      const r = readProject({ v: 16, layout: { walls: [wall('w1')] }, cables: [cable] });
      expect(r.ok && r.project.cables).toEqual([cable]);
      expect(r.ok && r.project.settings.holeFill).toBe(0.4);
    });
  });

  describe('Отвор и Пробив по Трасето', () => {
    const concrete = { ...wall('w1'), material: 'concrete' };
    const hole = { id: 'o1', name: 'О1', host: 'wall', hostId: 'w1', t: 0.5, z: 2.4 };
    const cable = (points: object[], segments: object[] = []) => ({ id: 'c1', name: 'Каб1', cores: 3, section: 2.5, color: '#000', segments, points });
    const read = (rest: Record<string, unknown>) => readProject(doc({ walls: [concrete] }, rest));

    it('reads a point in an Отвор and a Участък with a Пробив of 25 mm through a wall', () => {
      const r = read({ holes: [hole], cables: [cable([{ kind: 'ceiling', x: 0.5, y: -1 }, { kind: 'hole', holeId: 'o1' }, { kind: 'ceiling', x: 0.5, y: 1 }], [{ place: 'plaster', conduit: true, drill: { w1: 25 } }])] });
      expect(r.ok && r.project.cables[0]!.points[1]).toEqual({ kind: 'hole', holeId: 'o1' });
      expect(r.ok && r.project.cables[0]!.segments[0]).toEqual({ place: 'plaster', conduit: true, drill: { w1: 25 } });
    });

    it('rejects a point in an Отвор that is not in the document', () => {
      const r = read({ cables: [cable([{ kind: 'ceiling', x: 0.5, y: -1 }, { kind: 'hole', holeId: 'o9' }])] });
      expect(!r.ok && r.errors).toEqual([{ path: 'cables[0].points[1].holeId', message: 'Няма Отвор „o9“.' }]);
    });

    it('rejects a Пробив without a diameter over 0', () => {
      const r = read({ cables: [cable([{ kind: 'ceiling', x: 0, y: 0 }, { kind: 'ceiling', x: 1, y: 0 }], [{ drill: { w1: 0 } }])] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['cables[0].segments[0].drill.w1']);
    });

    it('rejects Запълване на Отвор over 100 %', () => {
      const r = read({ settings: { holeFill: 1.5 } });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['settings.holeFill']);
    });
  });

  describe('Окачени тавани, Обшивки и Забранени зони', () => {
    const ceiling = { id: 't1', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 2], [0, 2]], h: 2.4 };
    const lining = { id: 'p1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0.2, t2: 0.8 };
    const read = (rest: Record<string, unknown>) => readProject(doc({ walls: [wall('w1')] }, rest));

    it('reads an Окачен таван without insulation, an Обшивка with a 50 mm cavity and no insulation', () => {
      const r = read({ ceilings: [ceiling], linings: [lining] });
      expect(r.ok && r.project.ceilings).toEqual([{ ...ceiling, insulation: false }]);
      expect(r.ok && r.project.linings).toEqual([{ ...lining, depth: 0.05, insulation: false }]);
    });

    it('reads a Забранена зона on a wall, on the ceiling and on the floor, with a reason', () => {
      const zones = [
        { id: 'z1', name: 'ЗЗ1', on: 'wall', wallId: 'w1', side: -1, t1: 0.1, t2: 0.4, z1: 0.5, z2: 1.5, reason: 'Тръби на съседа' },
        { id: 'z2', name: 'ЗЗ2', on: 'ceiling', x1: 0, y1: 0, x2: 1, y2: 1 },
        { id: 'z3', name: 'ЗЗ3', on: 'floor', x1: 0, y1: 0, x2: 1, y2: 1, reason: 'Подово отопление' },
      ];
      const r = read({ zones });
      expect(r.ok && r.project.zones).toEqual([zones[0], { ...zones[1], reason: '' }, zones[2]]);
    });

    it('rejects an Окачен таван with fewer than three corners', () => {
      const r = read({ ceilings: [{ ...ceiling, pts: [[0, 0], [1, 0]] }] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['ceilings[0].pts']);
    });

    it('rejects an Обшивка or a Забранена зона on a wall that is not in the document', () => {
      const r = read({ linings: [{ ...lining, wallId: 'w9' }], zones: [{ id: 'z1', name: 'ЗЗ1', on: 'wall', wallId: 'w9', side: 1, t1: 0, t2: 1, z1: 0, z2: 1 }] });
      expect(!r.ok && r.errors).toEqual([
        { path: 'linings[0].wallId', message: 'Няма стена „w9“.' },
        { path: 'zones[0].wallId', message: 'Няма стена „w9“.' },
      ]);
    });

    it('rejects an Обшивка or a Забранена зона with no length or no height', () => {
      const r = read({ linings: [{ ...lining, t2: 0.2 }], zones: [{ id: 'z1', name: 'ЗЗ1', on: 'wall', wallId: 'w1', side: 1, t1: 0, t2: 1, z1: 1, z2: 1 }, { id: 'z2', name: 'ЗЗ2', on: 'floor', x1: 0, y1: 0, x2: 0, y2: 1 }] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['linings[0].t2', 'zones[0].z2', 'zones[1].x2']);
    });

    it('rejects an Окачен таван, an Обшивка or a Забранена зона whose id another object has', () => {
      const r = read({ ceilings: [{ ...ceiling, id: 'w1' }], linings: [{ ...lining, id: 'w1' }], zones: [{ id: 'w1', name: 'ЗЗ', on: 'floor', x1: 0, y1: 0, x2: 1, y2: 1 }] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['ceilings[0].id', 'linings[0].id', 'zones[0].id']);
    });

    it('keeps the ревизионен отвор of a кутия', () => {
      const r = read({ devices: [{ id: 'd1', type: 'box', name: 'РК1', wallId: null, x: 1, y: 1, z: null, access: true }] });
      expect(r.ok && r.project.devices[0]).toMatchObject({ access: true });
    });
  });

  describe('v14 → v15', () => {
    it('reads a v14 document as it is: no Нерешени стойности', () => {
      const brk = { id: 'Q1', panelId: 'T', kind: 'mcb', name: 'Q1' };
      const r = readProject({ v: 14, layout: { walls: [] }, devices: [{ id: 'T', type: 'panel', name: 'T', wallId: null, x: 0, y: 0, z: null }], breakers: [brk] });
      expect(r.ok && r.project.breakers[0]).not.toHaveProperty('unresolved');
      expect(r.ok && r.project.v).toBe(27);
    });
  });

  describe('Нерешени стойности', () => {
    const panel = { id: 'T', type: 'panel', name: 'T', wallId: null, x: 0, y: 0, z: null };
    const outlet = { id: 'И1', type: 'outlet', name: 'И1', wallId: null, x: 1, y: 0, z: null, appliance: 'u1' };
    const cable = { id: 'c1', name: 'Каб1', cores: 3, section: 1.5, color: '#c00', points: [{ kind: 'device', deviceId: 'T' }, { kind: 'device', deviceId: 'И1' }] };
    const read = (rest: Record<string, unknown>) => readProject(doc({ walls: [] }, { devices: [panel, outlet], ...rest }));

    it('keeps I_n, характеристика and I_Δn of an Апарат, сечение and Жила of a Кабел and мощност of a Уред, each with its possibilities and note', () => {
      const r = read({
        breakers: [{ id: 'Q1', panelId: 'T', kind: 'rcbo', name: 'Q1', unresolved: { In: { options: [10, 16], note: 'B10 или B16' }, curve: { options: ['B', 'C'] }, idn: { options: [], note: 'според бойлера' } } }],
        cables: [{ ...cable, unresolved: { section: { options: [1.5, 2.5] }, cores: { options: [3, 5], note: 'и за управление' } } }],
        appliances: [{ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000, unresolved: { power: { options: [], note: 'според бойлера' } } }],
      });
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      expect(r.project.breakers[0]!.unresolved).toEqual({ In: { options: [10, 16], note: 'B10 или B16' }, curve: { options: ['B', 'C'], note: '' }, idn: { options: [], note: 'според бойлера' } });
      expect(r.project.cables[0]!.unresolved).toEqual({ section: { options: [1.5, 2.5], note: '' }, cores: { options: [3, 5], note: 'и за управление' } });
      expect(r.project.appliances[0]!.unresolved).toEqual({ power: { options: [], note: 'според бойлера' } });
    });

    it('rejects a possibility the field cannot have', () => {
      const r = read({
        breakers: [{ id: 'Q1', panelId: 'T', kind: 'mcb', name: 'Q1', unresolved: { In: { options: [0] }, curve: { options: ['D'] } } }],
        cables: [{ ...cable, unresolved: { section: { options: [3] }, cores: { options: [7] } } }],
      });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual([
        'cables[0].unresolved.section.options[0]', 'cables[0].unresolved.cores.options[0]',
        'breakers[0].unresolved.In.options[0]', 'breakers[0].unresolved.curve.options[0]',
      ]);
    });

    it('drops the Нерешена стойност of a field the kind of the Апарат does not have: I_Δn of an автомат, any of an SPD', () => {
      const r = read({
        breakers: [
          { id: 'Q1', panelId: 'T', kind: 'mcb', name: 'Q1', unresolved: { In: { options: [10] }, idn: { options: [30] } } },
          { id: 'F1', panelId: 'T', kind: 'spd', name: 'F1', unresolved: { In: { options: [10] } } },
        ],
        appliances: [{ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 }],
      });
      if (!r.ok) throw new Error(JSON.stringify(r.errors));
      expect(r.project.breakers[0]!.unresolved).toEqual({ In: { options: [10], note: '' } });
      expect(r.project.breakers[1]).not.toHaveProperty('unresolved');
    });

    it('drops a field outside the closed list (§11 т. 1): the вид of a Кабел cannot be unresolved', () => {
      const r = read({ cables: [{ ...cable, unresolved: { kind: { options: ['NYM'] } } }], appliances: [{ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 }] });
      expect(r.ok && r.project.cables[0]!.unresolved).toEqual({});
    });
  });

  describe('v15 → v16', () => {
    it('reads every Табло of a v15 document as a Входно Табло, its ДТЗ as обикновена and its Кабели with the diameter of the table', () => {
      const r = readProject({
        v: 15, layout: { walls: [wall('w1')] }, devices: [{ id: 't1', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.5, z: 1.5 }],
        breakers: [{ id: 'F1', panelId: 't1', kind: 'rcd', name: 'F1' }],
        cables: [{ id: 'c1', name: 'Каб1', cores: 3, section: 2.5, color: '', points: [{ kind: 'device', deviceId: 't1' }, { kind: 'ceiling', x: 1, y: 1 }] }],
      });
      expect(r.ok && r.project.devices[0]).toEqual({ id: 't1', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.5, z: 1.5 });
      expect(r.ok && r.project.breakers[0]).not.toHaveProperty('rcdDelay');
      expect(r.ok && r.project.cables[0]).not.toHaveProperty('outerDia');
    });

    it('keeps a selective ДТЗ and an outer diameter set by hand, and rejects one of 0 mm', () => {
      const base = { v: 16, layout: { walls: [] }, devices: [{ id: 't1', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null }] };
      const cable = { id: 'c1', name: 'Каб1', cores: 3, section: 2.5, color: '', points: [{ kind: 'device', deviceId: 't1' }, { kind: 'ceiling', x: 1, y: 1 }] };
      const r = readProject({ ...base, breakers: [{ id: 'F1', panelId: 't1', kind: 'rcd', name: 'F1', idn: 300, rcdDelay: 'S' }], cables: [{ ...cable, outerDia: 12 }] });
      expect(r.ok && [r.project.breakers[0]!.rcdDelay, r.project.cables[0]!.outerDia]).toEqual(['S', 12]);
      const bad = readProject({ ...base, cables: [{ ...cable, outerDia: 0 }] });
      expect(!bad.ok && bad.errors.map((e) => e.path)).toEqual(['cables[0].outerDia']);
    });
  });

  describe('Подтабло и захранващ кабел', () => {
    const panel = (id: string, more: Record<string, unknown> = {}) => ({ id, type: 'panel', name: id, wallId: null, x: 1, y: 1, z: null, ...more });
    const boards = {
      breakers: [{ id: 'Q1', panelId: 't1', kind: 'mcb', name: 'Q1' }],
      circuits: [{ id: 'V1', breakerId: 'Q1' }],
    };

    it('reads a подтабло fed by a Верига of another Табло, and a Входно Табло with its захранващ кабел', () => {
      const r = readProject(doc({ walls: [] }, { devices: [panel('t1', { supplyLength: 12.5, supplySection: 10 }), panel('t2', { feed: 'V1' })], ...boards }));
      expect(r.ok && r.project.devices).toMatchObject([{ id: 't1', supplyLength: 12.5, supplySection: 10 }, { id: 't2', feed: 'V1' }]);
    });

    it('rejects a захранваща Верига that is not in the document, and a захранващ кабел of a сечение not in the table', () => {
      const r = readProject(doc({ walls: [] }, { devices: [panel('t1', { supplySection: 3 }), panel('t2', { feed: 'V9' })], ...boards }));
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['devices[0].supplySection', 'devices[1].feed']);
    });

    it('keeps a Табло fed by its own Верига: the cycle is Л4, not an error of the document', () => {
      const r = readProject(doc({ walls: [] }, { devices: [panel('t1', { feed: 'V1' })], ...boards }));
      expect(r.ok).toBe(true);
    });
  });

  describe('v23 → v24 (#190)', () => {
    const lamp = { id: 'd1', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null, side: 1, power: 40, ip: 'IP44', group: 'g1' };
    const old = { v: 23, layout: { walls: [] }, devices: [lamp], groups: [{ id: 'g1', name: 'Хол' }], settings: { lampPower: 20 } };

    it('makes every Лампа a Пендел and changes nothing else of it', () => {
      const r = readProject(old);
      expect(r.ok && r.project.devices).toEqual([{ ...lamp, kind: 'pendant' }]);
      expect(r.ok && r.project.settings).toMatchObject({ lampPower: 20, downlightPower: 7 });
    });

    it('refuses a вид there is not', () => {
      const r = readProject({ ...old, v: 27, devices: [{ ...lamp, kind: 'spot' }] });
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['devices[0].kind']);
    });
  });

  describe('v24 → v25 (#191)', () => {
    const pendant = { id: 'd1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, side: 1, power: 40, ip: 'IP44', group: 'g1' };
    const strip = { id: 'd2', type: 'light', kind: 'profile', name: 'ЛЕД1', wallId: null, z: null, line: [[1, 1], [3, 1]], wattsPerMetre: 10, fed: 'start', ip: 'IP20', driverPlace: '', group: 'g1' };
    const old = { v: 24, layout: { walls: [] }, devices: [pendant], groups: [{ id: 'g1', name: 'Хол' }], settings: { lampPower: 20, downlightPower: 5 } };

    it('leaves every Лампа as it was; the settings get Мощност на ЛЕД лента', () => {
      const r = readProject(old);
      expect(r.ok && r.project).toMatchObject({ v: 27, devices: [pendant], settings: { lampPower: 20, downlightPower: 5, stripPower: 10 } });
    });

    it('keeps a ЛЕД лента by its line, with no place and no power of its own', () => {
      const r = readProject({ ...old, v: 27, devices: [pendant, strip] });
      expect(r.ok && r.project.devices).toEqual([pendant, strip]);
    });

    it('refuses a ЛЕД лента of one point, or in a group there is not', () => {
      const r = readProject({ ...old, v: 27, devices: [{ ...strip, line: [[1, 1]] }] });
      expect(!r.ok && r.errors).toEqual([{ path: 'devices[0].line', message: 'Лентата трябва да има поне 2 точки.' }]);
      const g = readProject({ ...old, v: 27, devices: [{ ...strip, group: 'g9' }] });
      expect(!g.ok && g.errors.map((e) => e.path)).toEqual(['devices[0].group']);
    });
  });

  describe('v26 → v27 (#194)', () => {
    const profile = { id: 'd2', type: 'light', kind: 'profile', name: 'ЛЕД1', wallId: null, z: null, line: [[1, 1], [3, 1]], wattsPerMetre: 12, fed: 'end', driverPlace: 'в шкафа', ip: 'IP44', group: null };
    const ceiling = { id: 't1', name: 'ОТ1', pts: [[0, 0], [4, 0], [4, 3], [0, 3]], h: 2.4, insulation: false };
    const niche = { id: 'd3', type: 'light', kind: 'niche', name: 'ЛЕД2', wallId: null, z: null, ceilingId: 't1', edge: 0, corners: 4, from: 0, to: 1, wattsPerMetre: 10, group: null };
    const read = (x: object) => readProject(doc({ walls: [] }, { ceilings: [ceiling], devices: [{ ...niche, ...x }] }));

    it('leaves the Лампи and the Окачени тавани as they were', () => {
      const r = readProject({ v: 26, layout: { walls: [] }, devices: [profile], ceilings: [ceiling] });
      expect(r.ok && r.project).toMatchObject({ v: 27, devices: [profile], ceilings: [ceiling] });
      expect(r.ok && r.project.devices).toEqual([profile]);
    });

    it('keeps a лента in a Ниша by its таван and its край, with a процеп of 10 cm', () => {
      const r = read({});
      expect(r.ok && r.project.devices).toEqual([{ ...niche, gap: 0.1, fed: 'start', driverPlace: 'в нишата, до захранения край', ip: 'IP20' }]);
    });

    it('refuses one with no таван, with a край there is not, or that ends before it begins', () => {
      const paths = (x: object) => { const r = read(x); return !r.ok && r.errors.map((e) => e.path); };
      expect([paths({ ceilingId: 't9' }), paths({ edge: 4 }), paths({ from: 0.6, to: 0.6 }), paths({ gap: 0 })]).toEqual([['devices[0].ceilingId'], ['devices[0].edge'], ['devices[0].to'], ['devices[0].gap']]);
    });
  });

  describe('v25 → v26 (#192)', () => {
    const strip = { id: 'd2', type: 'light', kind: 'profile', name: 'ЛЕД1', wallId: null, z: null, line: [[1, 1], [3, 1]], wattsPerMetre: 12, fed: 'end', ip: 'IP44', group: null };

    it('leaves a ЛЕД лента as it was, with an empty „Място на драйвера“', () => {
      const r = readProject({ v: 25, layout: { walls: [] }, devices: [strip] });
      expect(r.ok && r.project).toMatchObject({ v: 27, devices: [{ ...strip, driverPlace: '' }] });
    });

    it('keeps the „Място на драйвера“ that is written', () => {
      const r = readProject(doc({ walls: [] }, { devices: [{ ...strip, driverPlace: 'в шкафа' }] }));
      expect(r.ok && r.project.devices).toEqual([{ ...strip, driverPlace: 'в шкафа' }]);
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
      const r = readProject({ v: 1, name: 'Стар', H: 270, segments: [oldWall('w1')] }, chain);
      expect(r.ok && r.project).toMatchObject({ v: 27, layout: { H: 2.7, walls: [wall('w1')] } });
    });

    it('validates the migrated document', () => {
      const r = readProject({ v: 2, H: 270, walls: [{ ...oldWall('w1'), th: null }] }, chain);
      expect(!r.ok && r.errors.map((e) => e.path)).toEqual(['layout.walls[0].th']);
    });

    it('rejects a version the chain has no step for', () => {
      const r = readProject({ v: 0, walls: [] }, chain);
      expect(!r.ok && r.errors).toEqual([{ path: 'v', message: 'Схема v0 не се поддържа: няма миграция от v0.' }]);
    });

    it('rejects a document from a newer schema than the app knows', () => {
      const r = readProject({ v: 28, layout: { walls: [] } }, chain);
      expect(!r.ok && r.errors).toEqual([
        { path: 'v', message: 'Проектът е от по-нова схема (v28), а приложението познава v27. Презаредете страницата.' },
      ]);
    });
  });
});
