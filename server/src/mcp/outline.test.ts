// A Трасе over the ceiling and in the floor stays inside the walls of the flat, whatever its shape (#140).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, work: string;
beforeEach(async () => { t = await startMcp(); });
afterEach(() => t.close());

type Line = [number, number, number, number];
/** a flat like „Г“: 10 × 8 m without the corner past [5, 4] */
const L: Line[] = [[0, 0, 10, 0], [10, 0, 10, 4], [10, 4, 5, 4], [5, 4, 5, 8], [5, 8, 0, 8], [0, 8, 0, 0]];
const light = (id: string, name: string, x: number, y: number) => ({ id, type: 'light', kind: 'pendant', name, wallId: null, x, y, z: null, side: 1, ip: 'IP20', power: 10, group: null });

/** a Работен Вариант with these walls: a lamp in each arm of the flat, a third by the first, and a Верига for them */
async function flat(lines: Line[], more: { rooms?: number[][][]; devices?: object[]; th?: number } = {}): Promise<void> {
  const { id } = await t.api('POST', '/api/projects', { from: 'sample' });
  const { data, rev: baseRev } = await t.api('GET', `/api/projects/${id}`);
  data.layout.walls = lines.map(([x1, y1, x2, y2], i) => ({ id: `w${i}`, name: `С${i}`, x1, y1, x2, y2, th: more.th ?? 0.12, material: 'brick' }));
  data.layout.rooms = (more.rooms ?? []).map((pts, i) => ({ id: `r${i}`, name: `Стая ${i}`, kind: 'other', pts }));
  data.cables = []; data.groups = [];
  data.devices = [{ ...data.devices[0], wallId: 'w0', t: 0.5 }, light('d2', 'Изток', 9, 3), light('d3', 'Юг', 4, 7), light('d4', 'Център', 2, 2), ...(more.devices ?? [])];
  await t.api('PUT', `/api/projects/${id}`, { data, baseRev });
  work = (await t.call('create_variant', { project: id })).data.id;
}
const rev = async () => (await t.api('GET', `/api/projects/${work}`)).rev;
const draw = async (from: string, to: string, via: object[] = []) => t.call('edit_cables', { project: work, rev: await rev(), dry_run: true, add: [{ from, to, circuit: 'Осветление', section: 1.5, via }] });
const refused = async (res: Promise<any>, says: RegExp) => { const { refused: no, text } = await res; expect([no, text]).toEqual([true, expect.stringMatching(says)]); };
const taken = async (res: Promise<any>) => { const { refused: no, text } = await res; expect(no, text).toBe(false); };

describe('in a flat that is not a rectangle', () => {
  it.each([['without Стаи', undefined], ['with them', [[[0, 0], [10, 0], [10, 4], [0, 4]], [[0, 4], [5, 4], [5, 8], [0, 8]]]]])('%s, a place outside the walls is refused', async (_name, rooms) => {
    await flat(L, { rooms });
    await refused(draw('Изток', 'Юг', [{ ceiling: [8, 7] }]), /таван \[8\.00, 7\.00\]“? е извън стените/);
    await refused(draw('Изток', 'Юг', [{ floor: [8, 7] }]), /извън стените/);
    await refused(t.call('edit_devices', { project: work, rev: await rev(), add: [{ type: 'box', place: { ceiling: [8, 7] } }] }), /извън стените/);
  });

  it('a участък that leaves the walls between two places inside is refused', async () => {
    await flat(L);
    await refused(draw('Изток', 'Юг'), /участъкът от „Изток“ до „Юг“ излиза извън стените/);
    // from the top of one wall to the top of another
    await refused(draw('Изток', 'Юг', [{ wall: 'С2', along: 1, height: 2.6, side: 1 }, { wall: 'С3', along: 3, height: 2.6, side: 1 }]), /излиза извън стените/);
  });

  it.each([0.12, 0.3])('one that stays inside is not, along and over the walls too, walls of %f m', async (th) => {
    await flat([...L, [5, 0, 5, 4]], { th });
    await taken(draw('Изток', 'Юг', [{ ceiling: [4, 3] }]));
    // on the axis of the walls, round the inner corner and the outer ones
    await taken(draw('Изток', 'Юг', [{ ceiling: [9, 4] }, { ceiling: [5, 4] }, { ceiling: [5, 7] }]));
    await taken(draw('Изток', 'Юг', [{ ceiling: [10, 3] }, { ceiling: [10, 0] }, { ceiling: [0, 0] }, { ceiling: [0, 8] }, { ceiling: [4, 8] }]));
    // the outer corner of the thickness of the walls
    await taken(draw('Изток', 'Юг', [{ ceiling: [10, 0] }, { ceiling: [th / 2 - 0.01, 0] }, { ceiling: [0, 0] }]));
  });

  it('a wall that ends a little short of the next one still closes the flat, and a free end inside it does not open it', async () => {
    await flat([[0, 0, 9.95, 0], ...L.slice(1), [3, 0, 3, 1.5]]);
    await refused(draw('Изток', 'Юг'), /излиза извън стените/);
  });
});

describe('when the outline is not sure', () => {
  it('walls that do not close refuse nothing but what is past all of them', async () => {
    // the wall past the inner corner is not drawn
    await flat(L.filter((_, i) => i !== 3));
    await taken(draw('Изток', 'Юг'));
    await refused(draw('Изток', 'Юг', [{ ceiling: [12, 3] }]), /извън стените/);
  });

  it('a Стая without walls, as a тераса, is of the flat', async () => {
    await flat(L, { rooms: [[[5, 4], [10, 4], [10, 8], [5, 8]]] });
    await taken(draw('Изток', 'Юг', [{ ceiling: [8, 7] }]));
  });

  it('a lamp the user has put outside the walls can be reached', async () => {
    await flat(L, { devices: [light('d9', 'Навън', 6, 5)] });
    await taken(draw('Изток', 'Навън'));
    await refused(draw('Изток', 'Навън', [{ ceiling: [8, 7] }]), /извън стените/);
  });
});
