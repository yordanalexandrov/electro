import { DOMParser } from '@xmldom/xmldom';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { Device, Project } from '@electro/shared';
import { importSh3d } from './sh3d.ts';
import { mostWallsUnmatched, pruneGoneWalls, reimportSh3d } from './reimport.ts';
import { validate } from './validate.ts';
import { devPos } from './geometry.ts';

/** A .sh3d as Sweet Home 3D writes it: a ZIP with `Home.xml` in it. */
function sh3d(body: string): Uint8Array {
  const xml = `<?xml version='1.0'?>\n<home version="7400" wallHeight="250">${body}</home>`;
  return zipSync({ 'Home.xml': strToU8(xml) }, { level: 0 });
}
const parser = new DOMParser() as unknown as globalThis.DOMParser;
const wall = (id: string, x1: number, y1: number, x2: number, y2: number, th = 10) =>
  `<wall id="${id}" xStart="${x1}" yStart="${y1}" xEnd="${x2}" yEnd="${y2}" thickness="${th}"/>`;
const room = (name: string, pts: [number, number][]) => `<room name="${name}">${pts.map(([x, y]) => `<point x="${x}" y="${y}"/>`).join('')}</room>`;
const door = (x: number, y: number) =>
  `<doorOrWindow name="Врата" catalogId="eTeks#door" x="${x}" y="${y}" elevation="0" angle="0" width="90" depth="10" height="210"/>`;

/** A box 400 × 300 cm with its corner at (100, 200) of the file: С1 north (y = 0 here), С2 east, С3 south, С4 west. */
const A = wall('wall-a', 100, 200, 500, 200), B = wall('wall-b', 500, 200, 500, 500), C = wall('wall-c', 500, 500, 100, 500), D = wall('wall-d', 100, 500, 100, 200);
const ROOM = room('Хол', [[100, 200], [500, 200], [500, 500], [100, 500]]);

/** The Project of the first import of `body`, with what the test puts on its walls. */
function first(body: string, add: (P: Project) => void = () => {}): Project {
  const P = importSh3d(sh3d(body), { file: 'Rila.sh3d', parser, now: '2026-12-01T10:00:00.000Z' }).project;
  add(P);
  return P;
}
const reimport = (P: Project, body: string, file = 'Rila.sh3d') =>
  reimportSh3d(P, sh3d(body), { file, parser, now: '2026-12-02T10:00:00.000Z' });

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

  it('puts a device the shorter wall no longer reaches at its end, as a row of the Доклад', () => {
    const P = first(A + B + C + D, (p) => p.devices.push(frame('d1', 'w1', 0.875)));
    const r = reimport(P, wall('wall-a', 100, 200, 400, 200) + wall('wall-e', 400, 200, 500, 200) + B + C + D);
    expect(devPos(r.project, r.project.devices[0]!)).toMatchObject({ x: 3, y: 0 });
    expect(r.project.report!.rows).toEqual([{ kind: 'moved', object: { kind: 'device', id: 'd1' }, name: 'd1', by: 0.5, end: true, reviewed: false }]);
    expect(r.counts.changes).toMatchObject({ added: 1, moved: 1 });
    expect(r.project.layout.walls.map((w) => [w.id, w.name])).toEqual([['w1', 'С1'], ['w5', 'С5'], ['w2', 'С2'], ['w3', 'С3'], ['w4', 'С4']]);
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
