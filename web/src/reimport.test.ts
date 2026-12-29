import { DOMParser } from '@xmldom/xmldom';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { Device, Project } from '@electro/shared';
import { importSh3d } from './sh3d.ts';
import { pruneGoneWalls } from '@electro/shared/detached.ts';
import { mostWallsUnmatched, reimportSh3d } from './reimport.ts';
import { validate } from '@electro/shared/validate.ts';
import { acceptSuggestion, applianceOf, declineSuggestion } from './suggest.ts';
import { placeNiche } from '@electro/shared/devices.ts';
import { devPos } from '@electro/shared/geometry.ts';

/** A .sh3d as Sweet Home 3D writes it: a ZIP with `Home.xml` in it. */
function sh3d(body: string, version = 7400, H = 250): Uint8Array {
  const xml = `<?xml version='1.0'?>\n<home version="${version}" wallHeight="${H}">${body}</home>`;
  return zipSync({ 'Home.xml': strToU8(xml) }, { level: 0 });
}
const parser = new DOMParser() as unknown as globalThis.DOMParser;
const wall = (id: string, x1: number, y1: number, x2: number, y2: number, th = 10) =>
  `<wall id="${id}" xStart="${x1}" yStart="${y1}" xEnd="${x2}" yEnd="${y2}" thickness="${th}"/>`;
const room = (name: string, pts: [number, number][], id = '') => `<room ${id ? `id="${id}" ` : ''}name="${name}">${pts.map(([x, y]) => `<point x="${x}" y="${y}"/>`).join('')}</room>`;
const door = (x: number, y: number) =>
  `<doorOrWindow name="Врата" catalogId="eTeks#door" x="${x}" y="${y}" elevation="0" angle="0" width="90" depth="10" height="210"/>`;

/** A box 400 × 300 cm with its corner at (100, 200) of the file: С1 north (y = 0 here), С2 east, С3 south, С4 west. */
const A = wall('wall-a', 100, 200, 500, 200), B = wall('wall-b', 500, 200, 500, 500), C = wall('wall-c', 500, 500, 100, 500), D = wall('wall-d', 100, 500, 100, 200);
const ROOM = room('Хол', [[100, 200], [500, 200], [500, 500], [100, 500]]);

/** The Project of the first import of `body`, with what the test puts on its walls. */
function first(body: string, add: (P: Project) => void = () => {}, version = 7400): Project {
  const P = importSh3d(sh3d(body, version), { file: 'Rila.sh3d', parser, now: '2026-12-01T10:00:00.000Z' }).project;
  add(P);
  return P;
}
const reimport = (P: Project, body: string, file = 'Rila.sh3d', version = 7400, H = 250) =>
  reimportSh3d(P, sh3d(body, version, H), { file, parser, now: '2026-12-02T10:00:00.000Z' });

const frame = (id: string, wallId: string, t: number, side = 1): Device =>
  ({ id, type: 'frame', name: id, wallId, t, side, z: 0.3, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko' }] });

describe('reimportSh3d', () => {
  it('moves the devices of a moved wall onto its new axis, where they were along it, at their height', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.5)));
    const r = reimport(P, wall('wall-a', 100, 204, 500, 204) + B + C + D);
    const d = r.project.devices[0]!;
    expect(d.wallId).toBe('w1');
    expect(r.project.layout.walls[0]).toMatchObject({ id: 'w1', name: 'С1', x1: 0, y1: 0.04, x2: 4, y2: 0.04 });
    expect(devPos(r.project, d)).toEqual({ x: 2, y: 0.04, z: 0.3 });
    expect(r.counts.changes).toEqual({ added: 0, moved: 1, removed: 0, kept: 4, devices: 1, cables: 0, detached: 0 });
  });

  it('keeps the origin of the first import, so a wall grown past the corner does not move the rest', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.5)));
    const r = reimport(P, wall('wall-a', 0, 200, 500, 200) + B + C + D);
    expect(r.project.sh3d!.origin).toEqual([100, 200]);
    expect(r.project.layout.walls[1]).toMatchObject({ id: 'w2', x1: 4, y1: 0, x2: 4, y2: 3 });
    expect(r.project.devices[0]).toMatchObject({ wallId: 'w1', t: 0.6 });
    expect(r.project.report!.rows).toEqual([]);
  });

  it('leaves a ЛЕД лента in a Ниша by its таван, with Л23 when the wall by it moved away (#194)', () => {
    const P = first(A + B + C + D + ROOM, (p) => {
      p.ceilings.push({ id: 't', name: 'ОТ1', pts: [[0, 0.05], [4, 0.05], [4, 2.95], [0, 2.95]], h: 2.3, insulation: false });
      placeNiche(p, p.ceilings[0]!, 0, 1, 3);
    });
    const lost = (p: Project) => validate(p).filter((e) => e.check === 'Л23').map((e) => e.detail);
    expect(lost(reimport(P, A + B + C + D + ROOM).project)).toEqual([]);
    const r = reimport(P, wall('wall-a', 100, 170, 500, 170) + B + C + D + ROOM);
    expect(r.project.devices).toEqual(P.devices);
    expect(lost(r.project)).toEqual(['край 1 на ОТ1: лицето на стена С1 е на 30 см от него']);
  });

  it('puts a device the shorter wall no longer reaches at its end, as a row of the Доклад', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.875)));
    const r = reimport(P, wall('wall-a', 100, 200, 400, 200) + B + C + D);
    expect(devPos(r.project, r.project.devices[0]!)).toMatchObject({ x: 3, y: 0 });
    expect(r.project.report!.rows).toEqual([{ kind: 'moved', object: { kind: 'device', id: 'd1' }, name: 'd1', by: 0.5, end: true, reviewed: false }]);
    expect(r.counts.changes).toMatchObject({ added: 0, moved: 1 });
  });

  it('turns the face and the ends of what is on a wall drawn the other way', () => {
    const P = first(A + B + C + D, (p) => {
      p.devices.push(frame('d1', 'w1', 0.25, 1));
      p.linings.push({ id: 'p1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0.1, t2: 0.3, depth: 0.05, insulation: false });
    });
    const r = reimport(P, wall('wall-a', 500, 200, 100, 200) + B + C + D);
    expect(r.project.devices[0]).toMatchObject({ wallId: 'w1', t: 0.75, side: -1 });
    expect(r.project.linings[0]).toMatchObject({ wallId: 'w1', side: -1, t1: 0.7, t2: 0.9 });
  });

  it('leaves what was on a deleted wall Откачен, where it was, with Л11 and a row of the Доклад each', () => {
    const P = first(A + B + C + D, (p) => {
      p.devices.push(frame('d1', 'w1', 0.5), frame('d2', 'w2', 0.5));
      p.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: 'd2' }, { kind: 'wall', wallId: 'w1', t: 0.9, z: 2.4 }] });
    });
    const r = reimport(P, B + C + D);
    expect(r.project.layout.walls.map((w) => w.id)).toEqual(['w2', 'w3', 'w4']);
    expect(r.project.goneWalls.map((w) => w.id)).toEqual(['w1']);
    expect(devPos(r.project, r.project.devices[0]!)).toEqual({ x: 2, y: 0, z: 0.3 });
    expect(r.project.report!.rows).toEqual([
      { kind: 'detached', object: { kind: 'device', id: 'd1' }, name: 'd1', reviewed: false },
      { kind: 'detached', object: { kind: 'cable', id: 'c1' }, name: 'Каб1', reviewed: false },
    ]);
    expect(r.counts.changes).toEqual({ added: 0, moved: 0, removed: 1, kept: 3, devices: 1, cables: 1, detached: 2 });
    const l11 = validate(r.project).filter((f) => f.check === 'Л11').map((f) => f.sel);
    expect(l11).toEqual([{ kind: 'device', id: 'd1' }, { kind: 'cable', id: 'c1' }]);
  });

  it('drops a deleted wall with nothing on it', () => {
    const r = reimport(first(A + B + C + D), B + C + D);
    expect(r.project.goneWalls).toEqual([]);
    expect(r.counts.changes.removed).toBe(1);
  });

  it('brings the doors of the file on the walls as they are now, and a Стая keeps its name and Вид', () => {
    const P = first(A + B + C + D + ROOM, (p) => { p.layout.rooms[0]!.kind = 'living'; p.layout.rooms[0]!.name = 'Дневна'; });
    const r = reimport(P, wall('wall-x', 300, 200, 300, 500) + A + B + C + D + door(200, 200) + ROOM);
    expect(r.project.layout.walls.map((w) => w.id)).toEqual(['w5', 'w1', 'w2', 'w3', 'w4']);
    expect(r.project.layout.doors).toMatchObject([{ wallId: 'w1', t: 0.25 }]);
    expect(r.project.layout.rooms).toMatchObject([{ id: 'r1', name: 'Дневна', kind: 'living' }]);
  });

  it('keeps the file, version and level, and says when the file has another name', () => {
    const P = first(A + B + C + D);
    expect(reimport(P, A + B + C + D).otherFile).toBe(false);
    const r = reimport(P, A + B + C + D, 'Rila-2.sh3d');
    expect(r.otherFile).toBe(true);
    expect(r.project.sh3d).toEqual({ file: 'Rila-2.sh3d', version: 7400, level: null, origin: [100, 200] });
    expect(r.project.report).toMatchObject({ file: 'Rila-2.sh3d', at: '2026-12-02T10:00:00.000Z' });
  });

  it('says when the level of the first import is not in the file', () => {
    const lv = (id: string) => `<level id="${id}" name="${id}" elevation="0" height="265"/>`;
    const on = (body: string, id: string) => body.replaceAll('/>', ` level="${id}"/>`);
    const P = first(lv('lv1') + on(A + B + C + D, 'lv1'));
    expect(reimport(P, lv('lv1') + on(A + B + C + D, 'lv1')).levelMissing).toBe(false);
    const r = reimport(P, lv('lv2') + on(A + B + C + D, 'lv2'));
    expect(r.levelMissing).toBe(true);
    expect(r.level).toBe('lv2');
  });

  it('works as a first import by geometry in a Project drawn by hand', () => {
    const P = first(A + B + C + D, (p) => { delete p.sh3d; delete p.report; p.layout.walls[0]!.material = 'concrete'; p.devices.push(frame('d1', 'w1', 0.5)); });
    const r = reimport(P, A + B + C + D);
    expect(r.otherFile).toBe(false);
    expect(r.project.sh3d).toMatchObject({ file: 'Rila.sh3d', origin: [100, 200] });
    expect(r.project.layout.walls[0]).toMatchObject({ id: 'w1', material: 'concrete' });
    expect(r.project.devices[0]).toMatchObject({ wallId: 'w1', t: 0.5 });
  });

  it('puts an Откачен обект back on its wall when a later import brings the wall back', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.5)));
    const gone = reimport(P, B + C + D).project;
    const r = reimport(gone, A + B + C + D);
    expect(r.project.goneWalls).toEqual([]);
    expect(r.project.layout.walls[0]!.id).toBe('w1');
    expect(validate(r.project).some((f) => f.check === 'Л11')).toBe(false);
  });

  it('lets the gone wall go once its Откачен обект is on a wall again or deleted', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.5), frame('d2', 'w1', 0.2)));
    const N = reimport(P, B + C + D).project;
    Object.assign(N.devices[0]!, { wallId: 'w2', t: 0.5 });
    pruneGoneWalls(N);
    expect(N.goneWalls.map((w) => w.id)).toEqual(['w1']);
    N.devices.pop();
    pruneGoneWalls(N);
    expect(N.goneWalls).toEqual([]);
    expect(validate(N).some((f) => f.check === 'Л11')).toBe(false);
  });

  it('counts the old walls a new one took, for the warning about the origin', () => {
    const P = first(A + B + C + D);
    expect(reimport(P, A + B + D).counts.changes).toMatchObject({ kept: 3, removed: 1 });
  });
});

describe('mostWallsUnmatched', () => {
  const c = (kept: number, removed: number) => ({ added: 0, moved: 0, removed, kept, devices: 0, cables: 0, detached: 0 });
  it('warns when less than half of the old walls found a new one', () => {
    expect(mostWallsUnmatched(c(1, 3))).toBe(true);
    expect(mostWallsUnmatched(c(0, 4))).toBe(true);
  });
  it('does not warn from half up, nor for a Project without walls', () => {
    expect(mostWallsUnmatched(c(2, 2))).toBe(false);
    expect(mostWallsUnmatched(c(4, 0))).toBe(false);
    expect(mostWallsUnmatched(c(0, 0))).toBe(false);
  });
  it('warns for a Project drawn by hand from another origin than the file', () => {
    const P = first(A + B + C + D, (p) => {
      delete p.sh3d; delete p.report;
      for (const w of p.layout.walls) { w.x1 += 1; w.x2 += 1; w.y1 += 1; w.y2 += 1; }
    });
    expect(mostWallsUnmatched(reimport(P, A + B + C + D).counts.changes)).toBe(true);
  });
});

describe('reimportSh3d: matching by id (§14 т. 10)', () => {
  it('matches a wall by its id when both files are from 6.4 up, however far it moved', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.5)));
    const r = reimport(P, wall('wall-a', 100, 150, 500, 150) + B + C + D);
    expect(r.project.layout.walls[0]).toMatchObject({ id: 'w1', name: 'С1', y1: -0.5 });
    expect(r.project.devices[0]).toMatchObject({ wallId: 'w1', t: 0.5 });
    expect(r.project.report!.rows).toEqual([{ kind: 'moved', object: { kind: 'device', id: 'd1' }, name: 'd1', by: 0.5, end: false, reviewed: false }]);
    expect(r.counts.changes).toMatchObject({ kept: 4, removed: 0, detached: 0 });
    expect(r.counts.changes.oldFile).toBeFalsy();
  });

  it('matches by geometry, with a note, when a file is older than 6.4', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.5)), 6300);
    const near = reimport(P, wall('wall-a', 100, 204, 500, 204) + B + C + D, 'Rila.sh3d', 6300);
    expect(near.project.devices[0]).toMatchObject({ wallId: 'w1' });
    expect(near.counts.changes.oldFile).toBe(true);
    const far = reimport(P, wall('wall-a', 100, 150, 500, 150) + B + C + D, 'Rila.sh3d', 7400);
    expect(far.counts.changes).toMatchObject({ removed: 1, detached: 1, oldFile: true });
  });

  it('matches by geometry what got a new id: a wall copied and pasted in Sweet Home 3D', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.5)));
    const r = reimport(P, wall('wall-a2', 100, 204, 500, 204) + B + C + D);
    expect(r.project.devices[0]).toMatchObject({ wallId: 'w1' });
    expect(r.project.layout.walls[0]).toMatchObject({ id: 'w1', sh3dId: 'wall-a2' });
  });
});

describe('reimportSh3d: split and merged walls (§14 т. 11)', () => {
  it('puts what was on a split wall on the part it falls in, and both parts keep the Материал', () => {
    const P = first(A + B + C + D, (p) => {
      p.layout.walls[0]!.material = 'concrete';
      p.devices.push(frame('d1', 'w1', 0.25), frame('d2', 'w1', 0.875));
    });
    const r = reimport(P, wall('wall-a1', 100, 200, 400, 200) + wall('wall-a2', 400, 200, 500, 200) + B + C + D);
    const [a1, a2] = r.project.layout.walls;
    expect(a1).toMatchObject({ id: 'w1', material: 'concrete', x2: 3 });
    expect(a2).toMatchObject({ id: 'w5', name: 'С5', material: 'concrete', x1: 3, x2: 4 });
    expect(r.project.devices.map((d) => [d.wallId, d.t])).toEqual([['w1', 0.333333], ['w5', 0.5]]);
    expect(r.project.report!.rows).toEqual([]);
    expect(r.counts.changes).toMatchObject({ added: 1, removed: 0, detached: 0 });
  });

  it('puts what was on merged walls on the one wall, with the Материал of the longer and a row when they differ', () => {
    const P = first(wall('wall-a1', 100, 200, 400, 200) + wall('wall-a2', 400, 200, 500, 200) + B + C + D, (p) => {
      p.layout.walls[0]!.material = 'concrete';
      p.devices.push(frame('d1', 'w2', 0.5));
    });
    const r = reimport(P, A + B + C + D);
    expect(r.project.layout.walls[0]).toMatchObject({ id: 'w1', material: 'concrete', x1: 0, x2: 4 });
    expect(r.project.devices[0]).toMatchObject({ wallId: 'w1', t: 0.875 });
    expect(r.project.goneWalls).toEqual([]);
    expect(r.counts.changes).toMatchObject({ removed: 0, detached: 0 });
    expect(r.project.report!.rows).toEqual([
      { kind: 'material', object: { kind: 'wall', id: 'w1' }, name: 'С1', kept: 'concrete', other: ['brick'], reviewed: false },
    ]);
  });
});

describe('reimportSh3d: Стаи (§14 т. 12)', () => {
  const kept = (p: Project) => { const r = p.layout.rooms[0]!; r.name = 'Дневна'; r.kind = 'living'; r.bonding = true; };

  it('keeps the name and Вид of a Стая with the same id, however it changed', () => {
    const P = first(A + B + C + D + room('Хол', [[100, 200], [300, 200], [300, 300], [100, 300]], 'room-1'), kept);
    const r = reimport(P, A + B + C + D + room('Хол', [[300, 300], [500, 300], [500, 500], [300, 500]], 'room-1'));
    expect(r.project.layout.rooms).toMatchObject([{ id: 'r1', name: 'Дневна', kind: 'living', bonding: true, pts: [[2, 1], [4, 1], [4, 3], [2, 3]] }]);
  });

  it('keeps them by the area overlapping by half when the file is older than 6.4', () => {
    const P = first(A + B + C + D + ROOM, kept, 6300);
    const r = reimport(P, A + B + C + D + room('Хол', [[100, 200], [500, 200], [500, 450], [100, 450]]), 'Rila.sh3d', 6300);
    expect(r.project.layout.rooms).toMatchObject([{ id: 'r1', name: 'Дневна', kind: 'living' }]);
  });

  it('gives them to the larger part of a split Стая, and the other part is new with a предложение за Вид', () => {
    const P = first(A + B + C + D + ROOM, kept);
    const r = reimport(P, A + B + C + D + room('Баня', [[400, 200], [500, 200], [500, 500], [400, 500]], 'room-2') + room('Хол', [[100, 200], [400, 200], [400, 500], [100, 500]], 'room-3'));
    expect(r.project.layout.rooms.map((x) => [x.id, x.name, x.kind])).toEqual([['r2', 'Баня', null], ['r1', 'Дневна', 'living']]);
    expect(r.project.report!.rows).toEqual([{ kind: 'roomKind', object: { kind: 'room', id: 'r2' }, name: 'Баня', suggest: 'bathroom', answer: null, reviewed: false }]);
  });

  it('suggests no Вид for a Стая that is not new', () => {
    const P = first(A + B + C + D + room('Баня', [[100, 200], [500, 200], [500, 500], [100, 500]]));
    expect(reimport(P, A + B + C + D + room('Баня', [[100, 200], [500, 200], [500, 500], [100, 500]])).project.report!.rows).toEqual([]);
  });
});

describe('Доклад от вноса: what the new layout does to what stays (§14 т. 15–16, 18)', () => {
  const light = (id: string): Device => ({ id, type: 'light', kind: 'pendant', name: id, wallId: null, x: 2, y: 1.5, z: null, power: 15, ip: 'IP20', group: null });

  it('has a row for a new height of the ceiling, which the devices on it follow and those on walls do not', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(light('l1'), frame('d1', 'w1', 0.5)));
    const r = reimport(P, A + B + C + D, 'Rila.sh3d', 7400, 270);
    expect(r.project.report!.rows).toEqual([{ kind: 'height', from: 2.5, to: 2.7, reviewed: false }]);
    expect(devPos(r.project, r.project.devices[0]!).z).toBe(2.7);
    expect(devPos(r.project, r.project.devices[1]!).z).toBe(0.3);
  });

  it('has a row for an Окачен таван in no Стая', () => {
    const ceiling = (id: string, x: number) => ({ id, name: id, pts: [[x, 0.5], [x + 1, 0.5], [x + 1, 1.5]] as [number, number][], h: 2.4, insulation: false });
    const P = first(A + B + C + D + ROOM, (p) => p.ceilings.push(ceiling('t1', 0.5), ceiling('t2', 2.5)));
    const r = reimport(P, A + B + C + D + room('Хол', [[100, 200], [300, 200], [300, 500], [100, 500]]));
    expect(r.project.report!.rows).toEqual([{ kind: 'ceilingOut', object: { kind: 'ceiling', id: 't2' }, name: 't2', reviewed: false }]);
  });

  it('has a row, and Л12, for a Рамка a door moved onto', () => {
    const P = first(A + B + C + D, (p) => p.devices.push({ ...frame('d1', 'w1', 0.25), z: 1 } as Device));
    const r = reimport(P, A + B + C + D + door(200, 200));
    expect(r.project.report!.rows).toEqual([{ kind: 'inOpening', object: { kind: 'device', id: 'd1' }, name: 'd1', reviewed: false }]);
    expect(validate(r.project).filter((f) => f.check === 'Л12').map((f) => f.sel)).toEqual([{ kind: 'device', id: 'd1' }]);
  });
});

describe('предложения за Уред (§14 т. 16)', () => {
  const piece = (name: string, x: number, y: number, id: string, depth = 60) =>
    `<pieceOfFurniture id="${id}" name="${name}" x="${x}" y="${y}" elevation="0" angle="0" width="60" depth="${depth}" height="85"/>`;
  const WASHER = piece('Пералня', 200, 230, 'pf-washer');

  it('comes with the first import for a мебел with a known name, and nothing is made by itself', () => {
    const P = first(A + B + C + D + WASHER + piece('Легло', 300, 400, 'pf-bed', 200));
    expect(P.report!.rows).toEqual([{ kind: 'appliance', furniture: { name: 'Пералня', x: 1, y: 0.3, sh3dId: 'pf-washer' }, template: 'washer', answer: null, reviewed: false }]);
    expect(P.devices).toEqual([]);
    expect(P.appliances).toEqual([]);
  });

  it('„на собствен контакт“ makes a Рамка with a гнездо on the wall behind the мебел, with the Уред, which remembers its мебел', () => {
    const P = first(A + B + C + D + WASHER);
    const row = P.report!.rows[0]!;
    expect(acceptSuggestion(P, row)).toBe(true);
    const [d] = P.devices;
    expect(d).toMatchObject({ type: 'frame', wallId: 'w1', t: 0.25, side: 1, z: 1.1, ip: 'IP44' });
    const a = P.appliances[0]!;
    expect(a).toMatchObject({ template: 'washer', furniture: { name: 'Пералня', sh3dId: 'pf-washer' } });
    expect(d!.type === 'frame' && d!.modules[0]).toMatchObject({ kind: 'socket', appliance: a.id });
    expect(row).toMatchObject({ answer: 'accepted', object: { kind: 'device', id: d!.id }, reviewed: true });
    // its мебел is not offered again
    expect(reimport(P, A + B + C + D + WASHER).project.report!.rows).toEqual([]);
  });

  it('„директно“ makes a Извод за кабел at the height of the template', () => {
    const P = first(A + B + C + D + piece('Бойлер', 450, 230, 'pf-boiler', 40));
    acceptSuggestion(P, P.report!.rows[0]!);
    expect(P.devices[0]).toMatchObject({ type: 'outlet', wallId: 'w1', t: 0.875, z: 1.8, ip: 'IP44', appliance: P.appliances[0]!.id });
    expect(P.appliances[0]).toMatchObject({ template: 'boiler' });
  });

  it('a хладилник gets a Рамка with a гнездо, without a Уред', () => {
    const P = first(A + B + C + D + piece('Хладилник', 200, 230, 'pf-fridge'));
    expect(P.report!.rows[0]).toMatchObject({ template: null });
    acceptSuggestion(P, P.report!.rows[0]!);
    expect(P.devices[0]).toMatchObject({ type: 'frame', z: 0.3, modules: [{ kind: 'socket' }] });
    expect(P.appliances).toEqual([]);
  });

  it('remembers a refusal and does not offer the мебел again, even moved a little in a file without ids', () => {
    const P = first(A + B + C + D + WASHER, () => {}, 6300);
    declineSuggestion(P, P.report!.rows[0]!);
    expect(P.declined).toEqual([{ name: 'Пералня', x: 1, y: 0.3, sh3dId: 'pf-washer' }]);
    expect(P.report!.rows[0]).toMatchObject({ answer: 'declined', reviewed: true });
    expect(reimport(P, A + B + C + D + piece('Пералня', 200, 232, 'pf-other'), 'Rila.sh3d', 6300).project.report!.rows).toEqual([]);
  });

  it('has a row when the мебел of a Уред moved or is gone; the Уред stays', () => {
    const P = first(A + B + C + D + WASHER);
    acceptSuggestion(P, P.report!.rows[0]!);
    const d = P.devices[0]!;
    const movedOn = reimport(P, A + B + C + D + piece('Пералня', 300, 230, 'pf-washer')).project;
    expect(movedOn.report!.rows).toEqual([{ kind: 'furniture', object: { kind: 'device', id: d.id }, name: 'Пералня', by: 1, reviewed: false }]);
    expect(movedOn.appliances[0]!.furniture).toMatchObject({ x: 2 });
    expect(movedOn.devices[0]).toMatchObject({ wallId: 'w1', t: 0.25 });
    const gone = reimport(P, A + B + C + D).project;
    expect(gone.report!.rows).toEqual([{ kind: 'furniture', object: { kind: 'device', id: d.id }, name: 'Пералня', by: null, reviewed: false }]);
  });

  it('knows the English names of the catalogue of Sweet Home 3D, a dishwasher not as a washer', () => {
    expect(['Dishwasher', 'Washing machine', 'Cooktop', 'Hobby table', 'Microwave oven', 'Хладилник'].map(applianceOf)).toEqual(['dishwasher', 'washer', 'hob', undefined, undefined, null]);
  });

  it('keeps a refusal for a мебел that moved, matched by its id', () => {
    const P = first(A + B + C + D + WASHER);
    declineSuggestion(P, P.report!.rows[0]!);
    const N = reimport(P, A + B + C + D + piece('Пералня', 300, 230, 'pf-washer')).project;
    expect(N.declined).toEqual([{ name: 'Пералня', x: 2, y: 0.3, sh3dId: 'pf-washer' }]);
    expect(N.report!.rows).toEqual([]);
  });

  it('a Вид of a new Стая from its name, else from its мебели; accepted, it is the Вид of the Стая', () => {
    const P = first(A + B + C + D + room('Стая 3', [[100, 200], [500, 200], [500, 500], [100, 500]]) + piece('Душ кабина', 300, 300, 'pf-shower'));
    const row = P.report!.rows.find((r) => r.kind === 'roomKind')!;
    expect(row).toMatchObject({ suggest: 'bathroom', object: { kind: 'room', id: 'r1' } });
    acceptSuggestion(P, row);
    expect(P.layout.rooms[0]!.kind).toBe('bathroom');
  });
});
