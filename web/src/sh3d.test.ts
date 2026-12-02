import { DOMParser } from '@xmldom/xmldom';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { importSh3d } from './sh3d.ts';

/** A .sh3d as Sweet Home 3D writes it: a ZIP with the serialized `Home`, `Home.xml` and the models. */
function sh3d(body: string, home = 'wallHeight="250"'): Uint8Array {
  const xml = `<?xml version='1.0'?>\n<home version="7400" ${home}>${body}</home>`;
  return zipSync({ Home: strToU8('java'), 'Home.xml': strToU8(xml), '0': strToU8('model') }, { level: 0 });
}

const parser = new DOMParser() as unknown as globalThis.DOMParser;
const read = (bytes: Uint8Array, level?: string | null) => importSh3d(bytes, { file: 'Rila.sh3d', parser, level, now: '2026-12-01T10:00:00.000Z' });

const wall = (id: string, x1: number, y1: number, x2: number, y2: number, more = '') =>
  `<wall id="${id}" xStart="${x1}" yStart="${y1}" xEnd="${x2}" yEnd="${y2}" thickness="10" ${more}/>`;
/** A box 400 × 300 cm with its corner at (100, 200) in the coordinates of the file. */
const BOX = wall('wall-a', 100, 200, 500, 200) + wall('wall-b', 500, 200, 500, 500) + wall('wall-c', 500, 500, 100, 500) + wall('wall-d', 100, 500, 100, 200);

describe('importSh3d', () => {
  it('reads the walls in metres, moved so the plan starts at (0, 0), with the ceiling at home@wallHeight', () => {
    const r = read(sh3d(BOX));
    expect(r.project.layout.H).toBe(2.5);
    expect(r.project.layout.walls[0]).toEqual({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1, material: 'brick', sh3dId: 'wall-a' });
    expect(r.project.layout.walls.map((w) => [w.x2, w.y2])).toEqual([[4, 0], [4, 3], [0, 3], [0, 0]]);
    expect(r.project.sh3d).toEqual({ file: 'Rila.sh3d', version: 7400, level: null, origin: [100, 200] });
    expect(r.project.name).toBe('Rila');
    expect(r.project.seq.wall).toBe(4);
  });

  describe('doors and windows (§14 т. 5)', () => {
    /** A door 90 × 210 cm, deeper than the wall, as the magnetism of Sweet Home 3D puts it: its centre off the axis. */
    const door = (x: number, y: number, angle: number, more = '') =>
      `<doorOrWindow id="door-${x}-${y}" name="Врата" catalogId="eTeks#frontDoor" x="${x}" y="${y}" elevation="0" angle="${angle}" width="90" depth="30" height="210" wallThickness="0.33" wallDistance="0.6" ${more}/>`;

    it('attaches a door whose centre is off the axis of a thin wall', () => {
      const r = read(sh3d(BOX + door(300, 207.95, 0)));
      expect(r.project.layout.doors).toEqual([{ id: 'o1', wallId: 'w1', t: 0.5, w: 0.9, h: 2.1, kind: 'door', z: 0, sh3dId: 'door-300-207.95' }]);
      expect(r.counts).toMatchObject({ doors: 1, windows: 0, unattached: 0 });
    });

    it('attaches a door turned by 180°, and one on a wall running the other way', () => {
      const r = read(sh3d(BOX + door(300, 192.05, Math.PI) + door(500, 350, Math.PI / 2 + 0.03)));
      expect(r.project.layout.doors.map((o) => o.wallId)).toEqual(['w1', 'w2']);
      expect(r.project.layout.doors.map((o) => o.t)).toEqual([0.5, expect.closeTo(0.5, 2)]);
    });

    it('attaches the doors inside groups, at any depth, on the level of the group', () => {
      const group = `<furnitureGroup id="g1" name="Спалня" level="lv1"><furnitureGroup id="g2" name="Вход">${door(300, 500, 0)}</furnitureGroup></furnitureGroup>`;
      const levels = '<level id="lv1" name="Етаж" elevation="0" floorThickness="12" height="265"/>';
      const r = read(sh3d(levels + group + BOX.replaceAll('/>', ' level="lv1"/>')));
      expect(r.project.layout.doors.map((o) => o.wallId)).toEqual(['w3']);
      expect(r.project.layout.furniture).toEqual([]);
    });

    it('gives a door on a wall split near it to the part with the larger share of it', () => {
      const split = wall('wall-1', 100, 200, 280, 200) + wall('wall-2', 280, 200, 500, 200);
      const r = read(sh3d(split + door(300, 200, 0)));
      expect(r.project.layout.doors.map((o) => o.wallId)).toEqual(['w2']);
    });

    it('keeps a door no wall takes in the Доклад от вноса, where it was', () => {
      const r = read(sh3d(BOX + door(300, 350, 0)));
      expect(r.project.layout.doors).toEqual([]);
      expect(r.counts.unattached).toBe(1);
      expect(r.project.report?.rows).toEqual([{ kind: 'unattached', what: 'door', name: 'Врата', x: 2, y: 1.5 + 0.0795, w: 0.9, sh3dId: 'door-300-350', reviewed: false }]);
    });

    it('takes a window with its sill, and the older pieceOfFurniture doorOrWindow="true"', () => {
      const win = '<doorOrWindow id="w" name="Прозорец" catalogId="eTeks#window" x="100" y="350" elevation="90" angle="1.5708" width="120" depth="10" height="140"/>';
      const old = '<pieceOfFurniture id="old" name="Стара врата" doorOrWindow="true" x="400" y="500" angle="0" width="80" depth="10" height="200"/>';
      const r = read(sh3d(BOX + win + old));
      expect(r.project.layout.doors).toEqual([
        { id: 'o1', wallId: 'w4', t: 0.5, w: 1.2, h: 1.4, kind: 'window', z: 0.9, sh3dId: 'w' },
        { id: 'o2', wallId: 'w3', t: 0.25, w: 0.8, h: 2, kind: 'door', z: 0, sh3dId: 'old' },
      ]);
      expect(r.counts).toMatchObject({ doors: 1, windows: 1 });
    });
  });

  it('takes the height most walls have for the ceiling when the file says no other', () => {
    const walls = wall('a', 0, 0, 400, 0, 'height="270"') + wall('b', 400, 0, 400, 300, 'height="265"') + wall('c', 400, 300, 0, 300, 'height="265"');
    const r = read(sh3d(walls, ''));
    expect(r.project.layout.H).toBe(2.65);
  });

  describe('levels (§14 т. 4)', () => {
    const levels = '<level id="a" name="Вариант A" elevation="0" floorThickness="12" height="270" elevationIndex="0"/>'
      + '<level id="b" name="Вариант C" elevation="0" floorThickness="12" height="255" elevationIndex="1"/>';
    const onLevel = (lv: string) => BOX.replaceAll('/>', ` level="${lv}"/>`);
    const file = sh3d(levels + onLevel('a') + wall('wall-x', 100, 200, 300, 400, 'level="b"'), 'wallHeight="250" selectedLevel="b"');

    it('takes the level selected in the file, with only its walls and its height for the ceiling', () => {
      const r = read(file);
      expect(r.level).toBe('b');
      expect(r.levels.map((l) => l.name)).toEqual(['Вариант A', 'Вариант C']);
      expect(r.project.layout.walls.map((w) => w.sh3dId)).toEqual(['wall-x']);
      expect(r.project.layout.H).toBe(2.55);
      expect(r.project.sh3d?.level).toBe('b');
    });

    it('takes another level when asked', () => {
      const r = read(file, 'a');
      expect(r.project.layout.walls).toHaveLength(4);
      expect(r.project.layout.H).toBe(2.7);
    });
  });

  it('brings a curved wall in as straight walls on its arc', () => {
    // a quarter of a circle on a chord of 1 m: radius 1/√2, the centre 0.5 m from the chord, on the side of +y
    const r = read(sh3d(wall('wall-arc', 0, 0, 100, 0, `arcExtent="${Math.PI / 2}"`)));
    const ws = r.project.layout.walls;
    expect(r.counts).toMatchObject({ walls: ws.length, arcWalls: 1 });
    expect(ws.length).toBeGreaterThan(2);
    expect(ws.every((w) => w.sh3dId === 'wall-arc')).toBe(true);
    const top = Math.SQRT1_2 - 0.5; // the arc bulges to -y, so the plan starts that much above the chord
    expect(ws[0]).toMatchObject({ x1: 0, y1: expect.closeTo(top, 4) });
    expect(ws.at(-1)).toMatchObject({ x2: 1, y2: expect.closeTo(top, 4) });
    for (const w of ws) expect(Math.hypot(w.x2 - 0.5, w.y2 - (top + 0.5))).toBeCloseTo(Math.SQRT1_2, 3);
    expect(Math.min(...ws.map((w) => w.y1))).toBeCloseTo(0, 4);
  });

  it('reads the Стаи and the furniture, also lights and pieces in groups, with their ids', () => {
    const room = '<room id="room-1" name="Спалня"><point x="100" y="200"/><point x="500" y="200"/><point x="500" y="500"/></room>';
    const furn = '<pieceOfFurniture id="pf-1" name="Легло" x="300" y="300" elevation="0" angle="1.5708" width="160" depth="200" height="50"/>'
      + '<furnitureGroup id="g"><light id="l-1" name="Лампа" x="200" y="250" width="30" depth="30" height="20" power="0.5"/></furnitureGroup>'
      + '<pieceOfFurniture id="hidden" name="Скрит" x="1" y="1" width="1" depth="1" height="1" visible="false"/>';
    const r = read(sh3d(BOX + room + furn));
    expect(r.project.layout.rooms).toEqual([{ id: 'r1', name: 'Спалня', kind: null, bonding: false, pts: [[0, 0], [4, 0], [4, 3]], sh3dId: 'room-1' }]);
    expect(r.project.layout.furniture).toEqual([
      { name: 'Легло', x: 2, y: 1, w: 1.6, d: 2, h: 0.5, a: 1.5708, sh3dId: 'pf-1' },
      { name: 'Лампа', x: 1, y: 0.5, w: 0.3, d: 0.3, h: 0.2, a: 0, sh3dId: 'l-1' },
    ]);
    expect(r.counts).toMatchObject({ rooms: 1, furniture: 2 });
  });

  it('makes a Project the schema takes', async () => {
    const { readProject } = await import('@electro/shared');
    const r = read(sh3d(BOX + '<doorOrWindow id="d" x="300" y="200" width="90" depth="10" height="210"/><doorOrWindow id="far" x="0" y="0" width="90" depth="10" height="210"/>'));
    expect(readProject(r.project)).toEqual({ ok: true, project: r.project });
    expect(r.project).toMatchObject({ v: 14, breakers: [], circuits: [], beams: [], columns: [], holes: [], appliances: [], ceilings: [], linings: [], zones: [], devices: [], cables: [] });
  });

  it('says what is wrong with a file it cannot read', () => {
    expect(() => read(strToU8('not a zip'))).toThrow('не е ZIP');
    expect(() => read(zipSync({ Home: strToU8('java') }))).toThrow('няма Home.xml');
    expect(() => read(zipSync({ 'Home.xml': strToU8('<home') }))).toThrow('не се чете');
    expect(() => read(sh3d(''))).toThrow('няма стени');
  });
});
