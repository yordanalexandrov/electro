// Claude draws Кабели: the Трасе it gets, and the rules every tool that changes a Project shares.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STATE } from './projects.ts';
import { startMcp, type McpTest } from './testClient.ts';

const MIN = 60_000;
let t: McpTest, clock: number, home: string, work: string;
/** the Стаи of the sample flat, which has none of its own */
const ROOMS: [string, number[][]][] = [
  ['Дневна', [[0, 0], [4.5, 0], [4.5, 3.2], [0, 3.2]]], ['Спалня', [[0, 3.2], [4.5, 3.2], [4.5, 6], [0, 6]]], ['Кухня', [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]]],
  ['Баня', [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]]], ['Антре', [[6.3, 3.5], [8, 3.5], [8, 6], [6.3, 6]]],
];

beforeEach(async () => {
  clock = Date.parse('2026-12-01T10:00:00Z');
  t = await startMcp({ now: () => new Date(clock) });
  home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  await edit(home, (d) => { d.layout.rooms = ROOMS.map(([name, pts], i) => ({ id: `r${i}`, name, pts, kind: 'other' })); });
  work = (await t.call('create_variant', { project: home, name: 'Опит' })).data.id;
});
afterEach(() => t.close());

const get = (id = work) => t.api('GET', `/api/projects/${id}`);
const rev = async () => (await get()).rev as number;
const history = async () => (await t.api('GET', `/api/projects/${work}/versions`)) as { id: string; kind: string; label: string | null; rev: number }[];
/** the user changes the Project in the app */
async function edit(id: string, change: (doc: any) => void): Promise<void> {
  const { data, rev: baseRev } = await get(id);
  change(data);
  await t.api('PUT', `/api/projects/${id}`, { data, baseRev });
}
const stove = { from: 'Табло', to: 'К печка', circuit: 'Печка', section: 6 };
const belt = (wall: string, along: number, room: string, at = 'ceiling') => ({ wall, along, room, belt: at });
const draw = async (add: object[], more: object = {}) => t.call('edit_cables', { project: work, rev: await rev(), add, ...more });
/** the points of the last Кабел as stored, each on a wall as [wall, along, height, side] */
async function lastRoute(): Promise<unknown[]> {
  const { data } = await get(), r = (v: number) => Math.round(v * 1000) / 1000;
  return data.cables.at(-1).points.map((p: any) => {
    if (p.kind !== 'wall') return p.deviceId ?? [p.kind, p.x, p.y];
    const w = data.layout.walls.find((x: any) => x.id === p.wallId);
    return [p.wallId, r(p.t * Math.hypot(w.x2 - w.x1, w.y2 - w.y1)), r(p.z), p.side];
  });
}

describe('Трасе', () => {
  it('goes up to the belt, round the corner of two walls and down to the device', async () => {
    const { data } = await draw([{ ...stove, via: [belt('С2', 3, 'Кухня')] }]);
    expect(await lastRoute()).toEqual(['d1', ['w2', 4.3, 2.4, 1], ['w2', 3, 2.4, 1], ['w2', 0, 2.4, 1], ['w1', 8, 2.4, 1], ['w1', 7.4, 2.4, 1], 'd22']);
    // 0,9 up, 4,3 to the corner, 0,6 along С1 and 2,1 down
    expect(data['добавени Кабели'][0]).toMatchObject({ от: 'Табло', до: 'К печка', Верига: 'Печка', 'дължина, m': 7.9 });
  });

  it('reaches the belt before the corner when only the next place is on it', async () => {
    await draw([{ ...stove, via: [belt('С1', 7.8, 'Кухня')] }]);
    expect((await lastRoute()).slice(0, 4)).toEqual(['d1', ['w2', 4.3, 2.4, 1], ['w2', 0, 2.4, 1], ['w1', 8, 2.4, 1]]);
  });

  it('turns where a wall stands against the middle of another, on the face of that wall', async () => {
    await draw([{ from: 'Табло', to: 'К бойлер', circuit: 'Бойлер', section: 4, via: [belt('С2', 4, 'Антре'), belt('С7', 1, 'Баня'), belt('С5', 4, 'Баня')] }]);
    expect(await lastRoute()).toEqual([
      'd1', ['w2', 4.3, 2.4, 1], ['w2', 4, 2.4, 1], ['w2', 3.56, 2.4, 1], ['w7', 3.5, 2.4, 1], ['w7', 1, 2.4, 1], ['w7', 0, 2.4, 1],
      ['w5', 3.56, 2.4, -1], ['w5', 4, 2.4, -1], ['w5', 4.2, 2.4, -1], 'd23',
    ]);
  });

  it('puts a belt on its exact line in both profiles and takes a number as it is', async () => {
    const via = [belt('С2', 3, 'Кухня'), { wall: 'С2', along: 2, height: 2.37, room: 'Кухня' }, belt('С2', 1, 'Кухня', 'floor')];
    const heights = async () => { await draw([{ ...stove, via }]); return (await lastRoute()).filter((p: any) => p[0] === 'w2' && [3, 2, 1].includes(p[1])).map((p: any) => p[2]); };
    const n3 = await heights();
    expect([n3[0], n3.includes(2.37), n3.at(-1)]).toEqual([2.4, true, 0.2]);
    await edit(work, (d) => { d.settings.beltProfile = 'din'; });
    const din = await heights();
    expect([din[0], din.includes(2.37), din.at(-1)]).toEqual([2.3, true, 0.3]);
  });

  it('goes over the ceiling and through the floor', async () => {
    await draw([{ from: 'Табло', to: 'РК1', circuit: 'Контакти', section: 2.5 }, { ...stove, via: [{ floor: [7.79, 4.3] }, { floor: [7.79, 0.21] }, { floor: [7.4, 0.21] }] }]);
    expect(await lastRoute()).toEqual(['d1', ['w2', 4.3, 0, 1], ['floor', 7.79, 4.3], ['floor', 7.79, 0.21], ['floor', 7.4, 0.21], ['w1', 7.4, 0, 1], 'd22']);
    expect((await get()).data.cables.at(-2).points).toMatchObject([{ kind: 'device' }, { kind: 'wall', z: 2.6 }, { kind: 'device', deviceId: 'd2' }]);
  });

  it.each([
    { name: 'between walls that do not touch', via: [belt('С4', 3, 'Спалня')], says: [/Табло/, /С4 при 3,00 m/, /не лежи на/] },
    { name: 'from the ceiling to the floor', via: [{ ceiling: [7, 5] }, { floor: [7, 5] }], says: [/таван \[7\.00, 5\.00\]/, /под \[7\.00/, /не лежи на/] },
    { name: 'to the other face of a wall', via: [belt('С7', 3, 'Антре'), belt('С7', 2, 'Кухня')], says: [/С7/, /през стената/] },
    { name: 'round a corner onto a face that does not touch', via: [{ wall: 'С1', along: 7.8, belt: 'ceiling', side: -1 }], says: [/не се допират/] },
    { name: 'to a place outside the apartment', via: [{ ceiling: [12, 2] }], says: [/извън стените/] },
    { name: 'past the end of a wall', via: [belt('С2', 7, 'Антре')], says: [/дълга 6,00/] },
    { name: 'to a face that is not of the Стая', via: [belt('С2', 5, 'Кухня')], says: [/няма лице към Стая „Кухня“/, /Антре/] },
    { name: 'to a wall with faces to several Стаи and no room', via: [{ wall: 'С7', along: 3, belt: 'ceiling' }], says: [/посочи room/] },
  ])('refuses a Кабел $name and says where', async ({ via, says }) => {
    const res = await draw([{ ...stove, via }]);
    expect(res.refused).toBe(true);
    for (const s of says) expect(res.text).toMatch(s);
    expect((await get()).rev).toBe(1);
  });

  it('goes through a brick wall from one face straight to the other', async () => {
    expect((await draw([{ ...stove, via: [belt('С7', 3, 'Антре'), belt('С7', 3, 'Кухня'), belt('С2', 1, 'Кухня')] }])).refused).toBe(false);
  });

  it('turns also where the wall ends at the face of the other, as Sweet Home 3D may draw it', async () => {
    await edit(work, (d) => { d.layout.walls.find((w: any) => w.id === 'w7').x2 = 7.94; });
    const res = await draw([{ from: 'Табло', to: 'К бойлер', circuit: 'Бойлер', section: 4, via: [belt('С2', 4, 'Антре'), belt('С7', 1, 'Баня')] }]);
    expect(res.refused).toBe(false);
    expect(await lastRoute()).toEqual(expect.arrayContaining([['w2', 3.56, 2.4, 1], ['w7', 3.44, 2.4, 1]]));
  });
});

describe('the Кабел', () => {
  it('is in мазилка and гофре unless said otherwise, on the given Верига, with the given сечение and Жила', async () => {
    const { data } = await draw([{ ...stove, cores: 5 }, { ...stove, name: 'Резерва', place: 'surface', conduit: false }]);
    const [a, b] = (await get()).data.cables.slice(-2);
    expect(a).toMatchObject({ id: 'c27', name: 'Каб27', circuitId: 'V3', section: 6, cores: 5, kind: 'СВТ' });
    expect(a.segments).toHaveLength(a.points.length - 1);
    expect(new Set(a.segments.map((s: any) => `${s.place} ${s.conduit}`))).toEqual(new Set(['plaster true']));
    expect(new Set(b.segments.map((s: any) => `${s.place} ${s.conduit}`))).toEqual(new Set(['surface false']));
    expect(data['добавени Кабели'].map((c: any) => [c.id, c.име])).toEqual([['c27', 'Каб27'], ['c28', 'Резерва']]);
  });

  it.each([
    [{ circuit: 'Няма' }, /Верига/], [{ to: 'К99' }, /устройство/], [{ to: 'Табло' }, /едно и също/], [{ name: 'Каб 1' }, /вече има Кабел/],
    [{ section: 3 }, /Сечението/], [{ via: [{ hole: 'О1' }] }, /./], [{ segments: [] }, /./],
  ])('is refused with %j', async (bad, says) => {
    const res = await draw([{ ...stove, ...bad }]);
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(says);
    expect(await rev()).toBe(1);
  });
});

describe('a change of Claude', () => {
  it('is what the HTTP API gives, and the source Проект stays as it was', async () => {
    const before = await get(home), n = before.data.cables.length;
    const { data } = await draw([stove]);
    const after = await get();
    expect(after.data.cables).toHaveLength(n + 1);
    expect(after.data.cables.slice(0, n)).toEqual(before.data.cables);
    expect(data).toMatchObject({ Проект: { id: work, име: 'Опит' }, [STATE]: after.rev, записано: 'да' });
    const { data: doc, rev: r } = await get(home);
    expect([doc, r]).toEqual([before.data, before.rev]);
  });

  it('is all or nothing: one invalid Кабел stops the group, and every invalid one is named', async () => {
    const before = await get();
    const res = await draw([stove, { ...stove, name: 'Лош', via: [belt('С4', 3, 'Спалня')] }, { ...stove, to: 'К99' }]);
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(/2\. Лош[\s\S]*3\. Кабел/);
    expect(res.text).not.toMatch(/1\. /);
    expect((await get()).data).toEqual(before.data);
    expect((await get()).rev).toBe(before.rev);
    expect(await history()).toEqual([]);
  });

  it('answers a dry run the same without writing', async () => {
    const before = await get();
    const { data: dry } = await draw([stove, stove], { dry_run: true });
    expect((await get()).data).toEqual(before.data);
    expect(dry).toMatchObject({ [STATE]: before.rev, записано: 'не, само проба' });
    expect(await history()).toEqual([]);
    const { data: real } = await draw([stove, stove]);
    const rest = ({ [STATE]: _r, записано: _w, ...x }: any) => x;
    expect(rest(dry)).toEqual(rest(real));
  });

  it('is refused over a state it has not read, and nothing is lost or kept', async () => {
    const read = await rev();
    await edit(work, (d) => { d.name = 'Мое'; });
    const before = [(await get()).data, await history()];
    for (const dry_run of [false, true]) {
      const res = await t.call('edit_cables', { project: work, rev: read, add: [stove], dry_run });
      expect(res.refused).toBe(true);
      expect(res.text).toMatch(/Прочети го отново/);
    }
    expect([(await get()).data, await history()]).toEqual(before);
  });

  it('is refused in a Проект that is not a Работен Вариант, a dry run too', async () => {
    const { rev: at } = await get(home);
    for (const dry_run of [false, true]) {
      const res = await t.call('edit_cables', { project: home, rev: at, add: [stove], dry_run });
      expect(res.text).toMatch(/не е Работен Вариант/);
    }
    expect((await get(home)).rev).toBe(at);
  });

  it('tells what is new and what is gone from the Проверки', async () => {
    await edit(work, (d) => { d.devices.push({ id: 'd99', type: 'frame', name: 'Нова', wallId: 'w1', t: 0.95, side: 1, z: 0.3, slots: 1, ip: 'IP20', modules: [{ kind: 'socket' }] }); });
    // in the air of no belt: along С1 at half height
    const { data } = await draw([{ from: 'К печка', to: 'Нова', circuit: 'Печка', section: 6, via: [{ wall: 'С1', along: 7.5, height: 1.2, room: 'Кухня' }] }]);
    const keys = (rows: any[] = []) => rows.map((x) => x.ключ);
    const id = data['добавени Кабели'][0].id, all = (g: string) => Object.values(data[g] as Record<string, any[]>).flatMap((r) => keys(r));
    expect(all('отпаднали от Проверките')).toContain('Л15:d99');
    expect(all('нови от Проверките')).toEqual(expect.arrayContaining([`Т2:${id}`, `Л14:${id}`]));
    expect(all('нови от Проверките')).not.toContain('Л15:d99');
    expect(data.Проверки.Т2).toHaveProperty('как да се поправи');
    const now = (await t.call('run_checks', { project: work })).data;
    expect(data['общо сега']).toEqual(now.брой);
  });

  it('drops a Прието отклонение whose Проверка now passes, so the open browser has nothing to write', async () => {
    await edit(work, (d) => {
      d.devices.push({ id: 'd99', type: 'frame', name: 'Нова', wallId: 'w1', t: 0.95, side: 1, z: 0.3, slots: 1, ip: 'IP20', modules: [{ kind: 'socket' }] });
      d.accepted = [{ check: 'Л15', objectId: 'd99', reason: 'после' }];
    });
    await draw([{ ...stove, to: 'Нова' }]);
    expect((await get()).data.accepted).toEqual([]);
  });
});

describe('Автоматична Версия', () => {
  const autos = async () => (await history()).map((v) => [v.kind, v.rev]);
  const step = async (ms = MIN) => { clock += ms; expect((await draw([stove])).refused).toBe(false); };

  it('is made before the first change of a series and not before the next ones', async () => {
    await step(); await step(); await step();
    expect(await autos()).toEqual([['auto', 1]]);
    expect((await history())[0]!.label).toBe('преди промени на Claude');
  });

  it('is made again when the newest Версия is older than 10 minutes', async () => {
    await step(); await step(11 * MIN); await step();
    expect(await autos()).toEqual([['auto', 2], ['auto', 1]]);
  });

  it.each([
    { name: 'a save of the browser', write: () => edit(work, (d) => { d.layout.H = 2.7; }) },
    { name: 'a rename', write: () => t.api('PATCH', `/api/projects/${work}`, { name: 'Друго' }) },
    { name: 'a restored Версия', write: async () => t.api('POST', `/api/projects/${work}/versions/${(await history())[0]!.id}/restore`) },
  ])('is made before the first change after $name, however recent the newest one is', async ({ write }) => {
    await step(); await write();
    const at = await rev(), state = (await get()).data, n = (await history()).length;
    await step(1000);
    const now = await history();
    expect(now).toHaveLength(n + 1);
    expect(now[0]).toMatchObject({ kind: 'auto', rev: at });
    expect((await t.api('GET', `/api/projects/${work}/versions/${now[0]!.id}`)).data).toEqual(state);
    await step(1000);
    expect(await history()).toHaveLength(n + 1);
  });

  it('goes on with the series after Claude itself restored a Версия', async () => {
    await step();
    const [first] = await history();
    await t.call('versions', { project: work, restore: first!.id, rev: await rev() });
    const n = (await history()).length;
    await step(1000);
    expect(await history()).toHaveLength(n);
  });
});

describe('get_routing_context', () => {
  it('gives the walls with where they touch and which Стаи they look to, the belts and the devices', async () => {
    const { data } = await t.call('get_routing_context', { project: work });
    expect(data).toMatchObject({ [STATE]: 1, 'височина на тавана': 2.6, пояси: { 'belt: ceiling, на височина': 2.4, 'belt: floor, на височина': 0.2 } });
    const w7 = data.стени.find((w: any) => w.име === 'С7');
    expect(w7).toMatchObject({ дължина: 3.5, лица: [
      { лице: 1, Стаи: [{ Стая: 'Баня', 'по стената': [0, 1.8] }, { Стая: 'Антре', 'по стената': [1.8, 3.5] }] },
      { лице: -1, Стаи: [{ Стая: 'Кухня', 'по стената': [0, 3.5] }] },
    ] });
    expect(w7['допира се до']).toEqual([{ стена: 'С2', 'по стената': 3.5 }, { стена: 'С5', 'по стената': 0 }, { стена: 'С8', 'по стената': 1.8 }]);
    expect(data.устройства.find((d: any) => d.име === 'К печка')).toMatchObject({ стена: 'С1', 'по стената': 7.4, височина: 0.3, Стая: 'Кухня' });
  });

  it('gives the Конструкция and the doors', async () => {
    await edit(work, (d) => {
      d.layout.doors = [{ id: 'o1', wallId: 'w7', t: 0.8, w: 0.8, h: 2 }];
      d.beams = [{ id: 'b1', name: 'Г1', x1: 4.5, y1: 1, x2: 8, y2: 1 }];
      d.columns = [{ id: 'k1', name: 'К1', x: 1, y: 1 }];
      d.holes = [{ id: 'h1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4 }];
      d.zones = [{ id: 'z1', name: 'З1', reason: 'тръби', on: 'wall', wallId: 'w2', side: 1, t1: 0, t2: 0.5, z1: 0, z2: 1 }];
    });
    const { data } = await t.call('get_routing_context', { project: work });
    expect(data.стени.find((w: any) => w.име === 'С7')['врати и прозорци']).toMatchObject([{ вид: 'врата', 'по стената': [2.4, 3.2], височина: [0, 2] }]);
    expect(data.Отвори).toMatchObject([{ в: 'Г1', на: [6.25, 1], височина: 2.4 }]);
    expect(data['Забранени зони']).toMatchObject([{ стена: 'С2', 'към Стая': 'Кухня', 'по стената': [0, 3], височина: [0, 1], причина: 'тръби' }]);
    expect(Object.keys(data)).toEqual(expect.arrayContaining(['Греди', 'Колони']));
  });
});
