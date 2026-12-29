// Claude places devices and Уреди: the same defaults as the app, and what a change or a deletion does to the rest.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flats } from '../../trial/flats.ts';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, home: string, work: string;
/** the Стаи of the sample flat, which has none of its own */
const ROOMS: [string, string, number[][]][] = [
  ['Дневна', 'living', [[0, 0], [4.5, 0], [4.5, 3.2], [0, 3.2]]], ['Спалня', 'living', [[0, 3.2], [4.5, 3.2], [4.5, 6], [0, 6]]], ['Кухня', 'kitchen', [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]]],
  ['Баня', 'bathroom', [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]]], ['Антре', 'corridor', [[6.3, 3.5], [8, 3.5], [8, 6], [6.3, 6]]],
];

beforeEach(async () => {
  t = await startMcp();
  home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  const { data, rev: baseRev } = await t.api('GET', `/api/projects/${home}`);
  data.layout.rooms = ROOMS.map(([name, kind, pts], i) => ({ id: `r${i}`, name, kind, pts }));
  await t.api('PUT', `/api/projects/${home}`, { data, baseRev });
  work = (await t.call('create_variant', { project: home, name: 'Опит' })).data.id;
});
afterEach(() => t.close());

const get = () => t.api('GET', `/api/projects/${work}`);
const doc = async () => (await get()).data;
const run = async (change: object, project = work) => t.call('edit_devices', { project, rev: (await t.api('GET', `/api/projects/${project}`)).rev, ...change });
/** a change that has to go through */
async function done(change: object) { const res = await run(change); expect(res.text).not.toMatch(/^Нищо/); expect(res.refused).toBe(false); return res.data; }
const byName = (P: any, name: string) => [...P.devices, ...P.appliances].find((x: any) => x.name === name);
const kitchen = { wall: 'С1', along: 6, room: 'Кухня' };

describe('placing', () => {
  it('puts every kind of device with the defaults of the app', async () => {
    const data = await done({ add: [
      { type: 'panel', place: { wall: 'С2', along: 5, room: 'Антре' } },
      { type: 'box', place: { wall: 'С2', along: 4, room: 'Антре' } },
      { type: 'box', place: { ceiling: [7, 5] } },
      { type: 'frame', template: 'socket2', place: kitchen },
      { type: 'frame', template: 'switch2', place: kitchen },
      { type: 'frame', template: 'socket1', place: { wall: 'С5', along: 5, room: 'Баня' } },
      { type: 'light', place: { ceiling: [5.4, 5] } },
      { type: 'outlet', place: kitchen },
      { type: 'outlet', appliance: { template: 'hob' }, place: { wall: 'С5', along: 5.5, room: 'Баня' } },
    ] });
    const made = (await doc()).devices.slice(-9);
    expect(made).toMatchObject([
      { type: 'panel', name: 'Т2', wallId: 'w2', side: 1, z: 1.5 },
      { type: 'box', name: 'РК5', wallId: 'w2', z: 2.4 },
      { type: 'box', name: 'РК6', wallId: null, x: 7, y: 5, z: null },
      { type: 'frame', name: 'К10', wallId: 'w1', t: 0.75, z: 0.3, slots: 2, ip: 'IP20', modules: [{ kind: 'socket', socket: 'schuko' }, { kind: 'socket', socket: 'schuko' }] },
      { type: 'frame', name: 'Кл5', z: 1, modules: [{ kind: 'switch', keys: [{ group: null }, { group: null }] }] },
      { type: 'frame', name: 'К11', side: -1, ip: 'IP44', modules: [{ kind: 'socket', socket: 'schuko-ip44' }] },
      { type: 'light', name: 'Л6', wallId: null, z: null, ip: 'IP44', group: null },
      { type: 'outlet', name: 'И1', z: 1.1, ip: 'IP20' },
      { type: 'outlet', name: 'И2', z: 0.2, ip: 'IP44' },
    ]);
    expect(made[0].t).toBeCloseTo(5 / 6);
    expect(data['добавени устройства'].map((d: any) => [d.id, d.име])).toEqual(made.map((d: any) => [d.id, d.name]));
    expect(data['добавени устройства'][0]).toMatchObject({ Стая: 'Антре' });
  });

  it('takes what is said instead of the defaults, and as many гнезда as asked', async () => {
    await done({ add: [
      { type: 'frame', template: 'socket1', name: 'К плот', place: { ...kitchen, height: 1.15 }, ip: 'IP44', orient: 'v', add_modules: [{ kind: 'socket', socket: 'usb' }, { kind: 'switch', keys: 2 }] },
      { type: 'light', name: 'Л плот', place: { ceiling: [6, 1] }, power: 30 },
      { type: 'box', name: 'РК ревизия', place: { ceiling: [6, 2] }, access: true },
      { type: 'outlet', name: 'И фурна', place: { ...kitchen, height: 1.1 }, appliance: { template: 'oven' } },
    ] });
    expect((await doc()).devices.slice(-4)).toMatchObject([
      { name: 'К плот', z: 1.15, ip: 'IP44', orient: 'v', slots: 3, modules: [{ kind: 'socket', socket: 'schuko' }, { kind: 'socket', socket: 'usb' }, { kind: 'switch', keys: [{}, {}] }] },
      { name: 'Л плот', power: 30 }, { name: 'РК ревизия', access: true }, { name: 'И фурна', z: 1.1 },
    ]);
  });

  it.each([
    ['a лампа on a wall', { add: [{ type: 'light', place: kitchen }] }, /Лампа не се поставя на стена/],
    ['a Рамка on the ceiling', { add: [{ type: 'frame', template: 'socket1', place: { ceiling: [6, 1] } }] }, /Рамка не се поставя на тавана/],
    ['a place outside the apartment', { add: [{ type: 'box', place: { ceiling: [12, 1] } }] }, /извън стените/],
    ['a place past the end of the wall', { add: [{ type: 'box', place: { ...kitchen, along: 9 } }] }, /дълга 8,00/],
    ['a height over the ceiling', { change: [{ device: 'К1', height: 3 }] }, /над тавана/],
    ['a taken name', { add: [{ type: 'box', name: 'РК1', place: { ceiling: [6, 1] } }] }, /вече има устройство/],
    ['six Модула', { add: [{ type: 'frame', template: 'socket2', place: kitchen, add_modules: Array(4).fill({ kind: 'socket' }) }] }, /няма свободно място/],
    ['a field the device does not have', { change: [{ device: 'РК1', power: 5 }] }, /няма power/],
    ['a пералня on a Извод', { add: [{ type: 'outlet', place: kitchen, appliance: { template: 'washer' } }] }, /на гнездо/],
    ['a котлон on a гнездо', { add_appliances: [{ template: 'hob', to: { device: 'К1' } }] }, /не се свързва с гнездо 1/],
    ['a Уред on a кутия', { add_appliances: [{ template: 'hob', to: { device: 'РК1' } }] }, /няма Крайна точка/],
    ['nothing at all', {}, /Няма какво/],
  ])('refuses %s', async (_name, change, says) => {
    const res = await run(change);
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(says);
    expect((await get()).rev).toBe(1);
  });
});

describe('Уреди', () => {
  it('come from a template with its power, which goes into the товар and is named as an assumed one', async () => {
    const data = await done({ add: [
      { type: 'outlet', name: 'И котлон', place: kitchen, appliance: { template: 'hob' } },
      { type: 'outlet', name: 'И бойлер', place: { wall: 'С5', along: 5, room: 'Баня' }, appliance: { template: 'boiler', name: 'Бойлер 80 л', power: 2000 } },
      { type: 'frame', template: 'washer', name: 'К пералня', place: { wall: 'С5', along: 5.5, room: 'Баня' } },
    ], add_appliances: [{ template: 'dishwasher', to: { device: 'К кухня 1' } }] });
    const P = await doc();
    expect(P.appliances).toMatchObject([{ name: 'Котлон', power: 7000 }, { name: 'Бойлер 80 л', power: 2000 }, { name: 'Пералня', power: 2200 }, { name: 'Съдомиялна', power: 2000 }]);
    expect(byName(P, 'И котлон').appliance).toBe(P.appliances[0].id);
    expect(byName(P, 'К пералня').modules[0].appliance).toBe(P.appliances[2].id);
    // a Рамка keeps its height and IP
    expect(byName(P, 'К кухня 1')).toMatchObject({ z: 1.1, modules: [{ appliance: P.appliances[3].id }] });
    expect(data['приети мощности'].map((x: any) => [x.Уред, x['мощност, W']])).toEqual([['Котлон', 7000], ['Пералня', 2200], ['Съдомиялна', 2000]]);

    const drawn = await t.call('edit_cables', { project: work, rev: (await get()).rev, add: [{ from: 'Табло', to: 'И котлон', circuit: 'Печка', section: 6, via: [{ wall: 'С2', along: 3, belt: 'ceiling', room: 'Кухня' }] }] });
    expect(drawn.refused).toBe(false);
    const { data: circuit } = await t.call('get_objects', { project: work, objects: ['V3'], explain: true });
    const ib = circuit.обекти[0].Обяснения.find((x: any) => JSON.stringify(x).includes('I_B'));
    expect(JSON.stringify(ib)).toMatch(/Котлон/);
    expect(JSON.stringify(ib)).toMatch(/7\s000 W/);
  });

  it('may stay a Нерешена стойност with its possibilities and a note, and be decided later', async () => {
    const data = await done({ add: [{ type: 'outlet', place: kitchen, appliance: { template: 'hob', unresolved: { options: [3500, 7000], note: 'според модела' } } }, { type: 'outlet', place: kitchen, appliance: { template: 'floorHeating' } }] });
    expect(data['приети мощности']).toBeUndefined();
    expect(data.Уреди[0].мощност).toMatch(/3.?500 W \| 7.?000 W/);
    const [hob, floor] = (await doc()).appliances;
    expect(hob.unresolved.power).toEqual({ options: [3500, 7000], note: 'според модела' });
    expect(floor.unresolved.power.options).toEqual([]);
    await done({ change_appliances: [{ appliance: 'Котлон', power: 3500 }] });
    expect((await doc()).appliances[0]).toEqual({ id: hob.id, name: 'Котлон', template: 'hob', power: 3500 });
  });

  it('move to another Крайна точка, are let go and deleted', async () => {
    await done({ add: [{ type: 'outlet', name: 'А', place: kitchen, appliance: { template: 'hob' } }, { type: 'outlet', name: 'Б', place: kitchen }] });
    const moved = await done({ change_appliances: [{ appliance: 'Котлон', to: { device: 'Б' } }] });
    let P = await doc();
    expect(byName(P, 'А').appliance).toBeUndefined();
    // the Извод takes the height of the template, as in the app
    expect(byName(P, 'Б')).toMatchObject({ appliance: P.appliances[0].id, z: 0.2 });
    expect(moved.Уреди).toMatchObject([{ 'свързан с': 'Извод за кабел Б' }]);
    expect((await done({ change_appliances: [{ appliance: 'Котлон', to: null }] })).последици).toEqual({ 'Уреди, останали несвързани': ['Котлон'] });
    await done({ remove_appliances: ['Котлон'] });
    P = await doc();
    expect(P.appliances).toEqual([]);
  });
});

describe('changing', () => {
  it('moves a device and leaves the other points of its Кабели, and says where the Трасе is broken', async () => {
    const before = await doc();
    const data = await done({ change: [{ device: 'К1', place: { wall: 'С1', along: 2, room: 'Дневна' } }, { device: 'К2', place: { wall: 'С4', along: 5, room: 'Дневна' } }] });
    const P = await doc();
    expect(byName(P, 'К1')).toMatchObject({ wallId: 'w1', t: 0.25, x: 2, z: 0.3 });
    expect(P.cables).toEqual(before.cables);
    const [a, b] = data['Кабели на преместените'];
    expect(a).toEqual({ id: 'c10', Кабел: 'Каб 8', устройство: 'К1' });
    expect(b).toMatchObject({ Кабел: 'Каб 9', 'Трасето вече не е наред': [expect.stringMatching(/К2/)] });
    expect(JSON.stringify(data['нови от Проверките'])).toContain('Т1:c10');
  });

  it('changes the height, the Модули and the place of a кутия between wall and ceiling', async () => {
    await done({ change: [
      { device: 'К1', height: 0.5, name: 'К диван', add_modules: [{ kind: 'socket' }] },
      { device: 'РК1', place: { wall: 'С2', along: 4, room: 'Антре' } },
    ] });
    let P = await doc();
    expect(byName(P, 'К диван')).toMatchObject({ z: 0.5, slots: 2, modules: [{ kind: 'socket' }, { kind: 'socket' }] });
    expect(byName(P, 'РК1')).toMatchObject({ wallId: 'w2', z: 2.4 });
    await done({ change: [{ device: 'К диван', set_modules: [{ module: 2, socket: 'usb' }], remove_modules: [1] }, { device: 'РК1', place: { ceiling: [7, 4] } }] });
    P = await doc();
    expect(byName(P, 'К диван').modules).toEqual([{ kind: 'socket', size: 1, socket: 'usb' }]);
    expect(byName(P, 'РК1')).toMatchObject({ wallId: null, x: 7, y: 4, z: null });
  });

  it('adds a LAN before the гнезда that are there, reorders and removes it', async () => {
    const lan = { kind: 'lan', size: 1 };
    const kinds = async () => byName(await doc(), 'К кухня').modules.map((m: any) => m.kind);
    await done({ add: [{ type: 'frame', template: 'washer', name: 'К кухня', place: kitchen }] });
    const washer = byName(await doc(), 'К кухня').modules[0];
    const added = await done({ change: [{ device: 'К кухня', add_modules: [{ kind: 'lan', at: 1 }, { kind: 'switch' }] }] });
    expect(byName(await doc(), 'К кухня')).toMatchObject({ slots: 3, modules: [lan, washer, { kind: 'switch' }] });
    // the answer names it, and gives it neither a Уред nor Клавиши
    expect(added['променени устройства'][0].Модули[0]).toEqual({ Модул: 1, вид: 'LAN розетка' });
    await done({ change: [{ device: 'К кухня', order_modules: [2, 3, 1] }] });
    expect(byName(await doc(), 'К кухня').modules).toMatchObject([washer, { kind: 'switch' }, lan]);
    // the numbers are those before the change, whatever goes and comes in it
    await done({ change: [{ device: 'К кухня', remove_modules: [2], order_modules: [3, 1], add_modules: [{ kind: 'socket', at: 2 }] }] });
    expect(await kinds()).toEqual(['lan', 'socket', 'socket']);
    await done({ change: [{ device: 'К кухня', remove_modules: [1] }] });
    expect(await kinds()).toEqual(['socket', 'socket']);
  });

  it('places a Рамка only with LAN', async () => {
    const data = await done({ add: [{ type: 'frame', template: 'lan', name: 'LAN дневна', place: kitchen }] });
    expect(byName(await doc(), 'LAN дневна')).toMatchObject({ slots: 1, z: 0.3, modules: [{ kind: 'lan', size: 1 }] });
    expect(JSON.stringify(data['нови от Проверките'] ?? '')).not.toContain('Л15');
  });

  it('refuses an order that is not of all the Модули, and what a LAN does not have', async () => {
    await done({ add: [{ type: 'frame', template: 'socket1', name: 'К кухня', place: kitchen, add_modules: [{ kind: 'lan' }] }] });
    for (const [change, says] of [
      [{ order_modules: [2] }, /order_modules/], [{ order_modules: [1, 1] }, /order_modules/], [{ order_modules: [1, 2], remove_modules: [2] }, /order_modules/],
      [{ add_modules: [{ kind: 'lan', at: 5 }] }, /Модул 5/],
      [{ set_modules: [{ module: 2, socket: 'usb' }] }, /LAN розетка, а не гнездо/], [{ set_modules: [{ module: 2, keys: 1 }] }, /LAN розетка, а не ключ/],
    ] as const) {
      const res = await run({ change: [{ device: 'К кухня', ...change }] });
      expect(res.text).toMatch(/^Нищо/); expect(res.text).toMatch(says);
    }
    const res = await run({ add_appliances: [{ template: 'washer', to: { device: 'К кухня', module: 2 } }] });
    expect(res.text).toMatch(/Модул 2 на Рамка К кухня не е гнездо/);
  });

  it('takes the Осветителна група with its last lamp and Клавиш', async () => {
    const data = await done({ change: [{ device: 'Кл спалня', remove_modules: [1] }], remove: ['Л спалня'] });
    expect(data.последици).toMatchObject({ 'изтрити Осветителни групи': ['Група Спалня'], 'изтрити Кабели': ['Каб 19'] });
    expect((await doc()).groups.map((g: any) => g.name)).not.toContain('Спалня');
  });
});

describe('moving a device with a Кабел past what is in the way', () => {
  /** in the flat of the trial with врати, a Греда and a Забранена зона: two кутии on a wall and a Кабел between them */
  async function boxes(wall: string, room: string, height: number, at: [number, number]): Promise<{ id: string; move: (place: object, more?: object) => Promise<any> }> {
    const source = (await t.api('POST', '/api/projects', { from: 'json', data: flats().find((f) => f.id === 's-vrati')!.project })).id;
    const { id } = (await t.call('create_variant', { project: source })).data;
    const now = async () => (await t.api('GET', `/api/projects/${id}`)).rev;
    const place = (along: number, z = height) => ({ wall, along, room, height: z });
    const placed = await run({ add: [{ type: 'panel', name: 'Табло', place: { wall: 'С2', along: 4.6, room: 'Коридор' } }, { type: 'box', name: 'А', place: place(at[0]) }, { type: 'box', name: 'Б', place: place(at[1]) }] }, id);
    expect(placed.refused).toBe(false);
    const made = await t.call('edit_circuits', { project: id, rev: await now(), operations: [{ op: 'add_breaker', as: 'q', under: 'Табло', kind: 'mcb', In: 16 }, { op: 'add_circuit', breaker: '$q', name: 'Първа' }] });
    expect(made.refused, made.text).toBe(false);
    expect((await t.call('edit_cables', { project: id, rev: await now(), add: [{ from: 'А', to: 'Б', circuit: 'Първа', section: 2.5, name: 'Връзка' }] })).refused).toBe(false);
    return { id, move: async (to, more = {}) => { const res = await run({ change: [{ device: 'Б', place: { ...place(0), ...to } }], ...more }, id); expect(res.refused).toBe(false); return res.data; } };
  }
  const flagged = (data: any) => data['Кабели на преместените'][0];

  it.each([
    { what: 'a Греда', wall: 'С7', room: 'Коридор', height: 2.4, at: [1.5, 1.9], along: 3, says: /Греда Г1/ },
    { what: 'a врата', wall: 'С5', room: 'Хол', height: 0.3, at: [2.3, 2.6], along: 3.75, says: /врата в стена С5/ },
    { what: 'a Забранена зона', wall: 'С6', room: 'Хол', height: 2.4, at: [2, 2.3], along: 3.5, says: /Забранена зона З1/ },
  ])('is done, and tells that the Кабел goes through $what and has to be rerouted now', async ({ wall, room, height, at, along, says }) => {
    const { id, move } = await boxes(wall, room, height, at as [number, number]);
    const row = flagged(await move({ along }));
    expect(row).toMatchObject({ Кабел: 'Връзка', устройство: 'Б', 'Трасето вече не е наред': [expect.stringMatching(says)], 'какво да се направи': expect.stringMatching(/edit_cables/) });
    // it was moved all the same
    const { data } = await t.api('GET', `/api/projects/${id}`), w = data.layout.walls.find((x: any) => x.name === wall);
    expect(byName(data, 'Б').t * Math.hypot(w.x2 - w.x1, w.y2 - w.y1)).toBeCloseTo(along);
  });

  it('says nothing of a Кабел that is still in order, and tells it in a dry run too', async () => {
    const { move } = await boxes('С7', 'Коридор', 2.4, [1.5, 1.9]);
    expect(flagged(await move({ along: 2 }))).toEqual({ id: expect.any(String), Кабел: 'Връзка', устройство: 'Б' });
    expect(flagged(await move({ along: 3 }, { dry_run: true }))).toHaveProperty('Трасето вече не е наред');
  });

  it('knows also a Извод whose height followed its new Уред', async () => {
    const kitchenPlace = { wall: 'С1', along: 6, room: 'Кухня' };
    await done({ add: [{ type: 'outlet', name: 'А', place: kitchenPlace, appliance: { template: 'hob' } }, { type: 'outlet', name: 'Б', place: { ...kitchenPlace, along: 7 } }] });
    await t.call('edit_cables', { project: work, rev: (await get()).rev, add: [{ from: 'К печка', to: 'Б', circuit: 'Печка', section: 6, name: 'Към Б' }] });
    const data = await done({ change_appliances: [{ appliance: 'Котлон', to: { device: 'Б' } }] });
    expect(data['Кабели на преместените']).toMatchObject([{ Кабел: 'Към Б', устройство: 'Б' }]);
  });
});

describe('deleting', () => {
  it('takes the point out of the Кабели, and the Кабел when nothing is left of it', async () => {
    const data = await done({ remove: ['РК1', 'Л антре'] });
    const P = await doc();
    expect(data['изтрити устройства']).toEqual(['РК1', 'Л антре']);
    expect(data.последици['изтрити Кабели']).toEqual(['Каб 21']);
    expect(data.последици['Кабели, откачени от изтрито устройство']).toContain('Каб 1');
    expect(P.cables.find((c: any) => c.id === 'c23')).toBeUndefined();
    const c1 = P.cables.find((c: any) => c.id === 'c1');
    expect(c1.points.at(-1)).toMatchObject({ kind: 'ceiling', x: 7.6, y: 3.9 });
    expect(c1.segments).toHaveLength(c1.points.length - 1);
  });

  it('does not give the id of what is deleted to what is added', async () => {
    const data = await done({ remove: ['РК1'], add: [{ type: 'box', place: { ceiling: [7, 5] } }] });
    expect(data['изтрити устройства']).toEqual(['РК1']);
    expect(data['добавени устройства'][0].id).not.toBe('d2');
    expect(data.последици['Кабели, откачени от изтрито устройство']).toContain('Каб 1');
  });

  it('of a Табло takes its Апарати and Вериги; the Кабели stay without a Верига', async () => {
    const data = await done({ remove: ['Табло'] });
    const P = await doc();
    expect([P.breakers, P.circuits]).toEqual([[], []]);
    expect(P.cables).toHaveLength(26);
    expect(P.cables.every((c: any) => c.circuitId === null)).toBe(true);
    expect(data.последици['изтрити Вериги']).toEqual(['Осветление', 'Контакти', 'Печка', 'Бойлер']);
    expect(data.последици['Кабели, останали без Верига']).toHaveLength(26);
  });
});

describe('the rules of every change', () => {
  const box = { type: 'box', place: { ceiling: [6, 1] } };
  it('writes all or nothing and names every refused item', async () => {
    const before = await get();
    const res = await run({ add: [box, { ...box, name: 'Лоша', place: { ceiling: [20, 1] } }], remove: ['Няма'] });
    expect(res.text).toMatch(/2 от 3[\s\S]*remove 1\. Няма[\s\S]*add 2\. Разклонителна кутия Лоша/);
    expect((await get()).data).toEqual(before.data);
  });

  it('answers a dry run the same without writing', async () => {
    const before = await get();
    const dry = await done({ add: [box], dry_run: true });
    expect((await get()).data).toEqual(before.data);
    expect((await done({ add: [box] }))['добавени устройства']).toEqual(dry['добавени устройства']);
  });

  it('refuses a stale state and does not write in a Проект that is not a Работен Вариант', async () => {
    await done({ add: [box] });
    expect((await t.call('edit_devices', { project: work, rev: 1, add: [box] })).text).toMatch(/Прочети го отново/);
    const { data, rev } = await t.api('GET', `/api/projects/${home}`);
    expect((await run({ add: [box] }, home)).data.записано).toMatch(/^не.*Предложена промяна/);
    expect(await t.api('GET', `/api/projects/${home}`)).toMatchObject({ data, rev });
  });

  it('tells Claude not to touch what the user placed', () => {
    expect(t.client.getInstructions()).toMatch(/Не мести, не променяй и не трий поставеното от потребителя/);
  });
});

describe('видове лампи', () => {
  /** an Окачен таван over the хол, drawn in the app, and what else is changed there */
  async function inApp(change: (P: any) => void = () => {}) {
    const { data, rev: baseRev } = await get();
    data.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[0, 0], [4.5, 0], [4.5, 3.2], [0, 3.2]], h: 2.4, insulation: false });
    change(data);
    await t.api('PUT', `/api/projects/${work}`, { data, baseRev });
  }
  /** the devices a Проверка fails for */
  const failing = async (check: string) => [...(await t.call('run_checks', { project: work })).text.matchAll(new RegExp(`"${check}:([^"]+)"`, 'g'))].map((m) => m[1]);
  const luna = { type: 'light', lamp_kind: 'downlight', name: 'Луна хол', place: { ceiling: [1, 1] } };

  it('are placed with the power of each, IP44 in a баня, and named in every answer', async () => {
    await inApp();
    const data = await done({ add: [luna, { type: 'light', name: 'Пендел хол', place: { ceiling: [3, 1] } }, { type: 'light', lamp_kind: 'downlight', name: 'Луна баня', place: { ceiling: [5.4, 5] } }] });
    expect((await doc()).devices.slice(-3)).toMatchObject([
      { name: 'Луна хол', kind: 'downlight', power: 7, ip: 'IP20' }, { name: 'Пендел хол', kind: 'pendant', power: 15, ip: 'IP20' }, { name: 'Луна баня', kind: 'downlight', power: 7, ip: 'IP44' },
    ]);
    expect(data['добавени устройства'].map((d: any) => d['вид лампа'])).toEqual(['Луна', 'Пендел', 'Луна']);
    expect(data['приети мощности'].map((x: any) => [x['мощност, W'], x.от])).toEqual([[7, 'настройката „Мощност на луна“'], [15, 'настройката „Мощност на лампа“'], [7, 'настройката „Мощност на луна“']]);
    const seen = async (tool: string, args: object = {}) => (await t.call(tool, { project: work, ...args })).data;
    expect((await seen('get_project')).устройства.find((d: any) => d.име === 'Луна хол')).toMatchObject({ вид: 'Лампа', 'вид лампа': 'Луна' });
    expect((await seen('get_objects', { objects: ['Луна хол'] })).обекти[0]).toMatchObject({ 'вид лампа': 'Луна', 'мощност, W': 7 });
    let from: number | undefined; const devices: any[] = [];
    do { const page = await seen('get_routing_context', from === undefined ? {} : { from }); devices.push(...(page.устройства ?? [])); from = Number(/from: (\d+)/.exec(page.съкратено?.останалото ?? '')?.[1]) || undefined; } while (from !== undefined);
    expect(devices.find((d) => d.име === 'Луна хол')).toMatchObject({ 'вид лампа': 'Луна', височина: 2.4 });
  });

  it('take the power of the other kind on a change only when it was the default one, and keep the група and the Кабели', async () => {
    await inApp((P) => { P.settings.downlightPower = 9; });
    const was = byName(await doc(), 'Л дневна'), cables = (await doc()).cables;
    await done({ add: [{ type: 'light', name: 'Силна', place: { ceiling: [3, 1] }, power: 40 }] });
    const data = await done({ change: [{ device: 'Л дневна', lamp_kind: 'downlight' }, { device: 'Силна', lamp_kind: 'downlight' }] });
    let P = await doc();
    expect(was.group).not.toBeNull();
    expect(byName(P, 'Л дневна')).toEqual({ ...was, kind: 'downlight', power: 9 });
    expect(byName(P, 'Силна')).toMatchObject({ kind: 'downlight', power: 40 });
    expect(P.cables).toEqual(cables);
    expect(data['приети мощности'].map((x: any) => [x.Лампа, x['мощност, W']])).toEqual([['Л дневна', 9]]);
    await done({ change: [{ device: 'Л дневна', lamp_kind: 'pendant' }, { device: 'Силна', lamp_kind: 'pendant', power: 25 }] });
    P = await doc();
    expect(byName(P, 'Л дневна')).toEqual(was);
    expect(byName(P, 'Силна')).toMatchObject({ kind: 'pendant', power: 25 });
  });

  it('refuse a вид on what is not a Лампа, and one that is not there', async () => {
    expect((await run({ change: [{ device: 'РК1', lamp_kind: 'downlight' }] })).text).toMatch(/няма lamp_kind/);
    expect((await run({ add: [{ ...luna, lamp_kind: 'spot' }] })).refused).toBe(true);
  });

  it('give Л22 for a Луна with no Окачен таван over it, until it is moved under one or is a Пендел', async () => {
    await inApp();
    const data = await done({ add: [luna, { ...luna, name: 'Луна кухня', place: { ceiling: [6, 1] } }, { type: 'light', name: 'Пендел кухня', place: { ceiling: [7, 1] } }] });
    const out = byName(await doc(), 'Луна кухня');
    expect(JSON.stringify(data['нови от Проверките'])).toContain(`Л22:${out.id}`);
    expect(await failing('Л22')).toEqual([out.id]);
    await done({ change: [{ device: 'Луна кухня', place: { ceiling: [3, 1] } }] });
    expect(await failing('Л22')).toEqual([]);
    await done({ change: [{ device: 'Луна кухня', place: { ceiling: [6, 1] } }] });
    expect(await failing('Л22')).toEqual([out.id]);
    await done({ change: [{ device: 'Луна кухня', lamp_kind: 'pendant' }] });
    expect(await failing('Л22')).toEqual([]);
  });

  it('are alike for the Проверки, the товар and the Вид на Верига, and are Консуматори and not Позиции', async () => {
    await inApp();
    const explain = async () => JSON.stringify((await t.call('get_objects', { project: work, objects: ['Осветление'], explain: true })).data.обекти);
    const positions = async () => (await t.call('get_bom', { project: work, by: 'total' })).data;
    const before = await positions();
    // the same power for both, so that only the вид is other
    await done({ change: ['Л дневна', 'Л спалня'].map((device) => ({ device, lamp_kind: 'downlight', power: 15 })) });
    const after = await positions();
    expect(after.групи).toEqual(before.групи);
    expect(before.Консуматори.map((c: any) => c.име)).toContain('Пендел Л дневна');
    expect(after.Консуматори).toContainEqual(expect.objectContaining({ име: 'Луна Л дневна', мощност: '15 W', Верига: 'Q1 Осветление' }));
    expect(await explain()).toContain('осветителна');
    const asPendants = await explain();
    await done({ change: ['Л дневна', 'Л спалня'].map((device) => ({ device, lamp_kind: 'pendant', power: 15 })) });
    expect(await explain()).toBe(asPendants);
    // out of every група it is Л5, as any Лампа
    await done({ add: [luna] });
    const id = (await doc()).devices.at(-1).id;
    expect(await failing('Л5')).toContain(id);
  });
});

describe('ЛЕД лента в Профил', () => {
  /** changes the Работен Вариант as the app does */
  async function inApp(change: (P: any) => void) { const { data, rev: baseRev } = await get(); change(data); await t.api('PUT', `/api/projects/${work}`, { data, baseRev }); }
  const failing = async (check: string) => [...(await t.call('run_checks', { project: work })).text.matchAll(new RegExp(`"${check}:([^"]+)"`, 'g'))].map((m) => m[1]);
  /** 3 m in the дневна, with a bend: 2 m along the wall and 1 m down */
  const strip = { type: 'strip', line: [[1, 1], [3, 1], [3, 2]] };
  const cable = async (change: object) => { const res = await t.call('edit_cables', { project: work, rev: (await get()).rev, ...change }); expect(res.text).not.toMatch(/^Нищо/); expect(res.refused).toBe(false); };
  const seen = async (name = 'ЛЕД1') => (await t.call('get_objects', { project: work, objects: [name], explain: true })).data.обекти[0];

  it('is drawn by its points, 10 W/m, захранена from the first, and tells its length, мощност and захранен край', async () => {
    const data = await done({ add: [strip, { type: 'strip', line: [[5, 4], [5, 5]], watts_per_metre: 14.4, fed: 'end', name: 'Огледало' }] });
    expect((await doc()).devices.slice(-2)).toMatchObject([
      { name: 'ЛЕД1', type: 'light', kind: 'profile', line: strip.line, wattsPerMetre: 10, fed: 'start', driverPlace: '', ip: 'IP20', group: null },
      { name: 'Огледало', wattsPerMetre: 14.4, fed: 'end', ip: 'IP44' },
    ]);
    const line = { 'вид лампа': 'ЛЕД лента в Профил', Стая: 'Дневна', 'дължина, m': 3, 'мощност на метър, W/m': 10, 'мощност, W': 30, Профил: 'открит, под тавана', 'захранен край': [1, 1] };
    expect(data['добавени устройства'][0]).toMatchObject({ ...line, линия: strip.line, x: 1, y: 1 });
    expect(data['добавени устройства'][1]).toMatchObject({ Стая: 'Баня', 'мощност, W': 14.4, 'захранен край': [5, 5] });
    expect(data['приети мощности']).toEqual([{ id: expect.any(String), Лампа: 'ЛЕД1', 'мощност, W/m': 10, от: 'настройката „Мощност на ЛЕД лента“' }]);
    const object = await seen();
    expect(object).toMatchObject(line);
    expect(JSON.stringify(object)).toContain('P = 3,00 м × 10 W/m = 30 W');
    expect((await t.call('get_project', { project: work })).data.устройства.find((d: any) => d.име === 'ЛЕД1')).toMatchObject(line);
  });

  it('is in the data for routing with its line and its захранен край', async () => {
    await done({ add: [strip] });
    let from: number | undefined; const devices: any[] = [];
    do { const page = (await t.call('get_routing_context', { project: work, ...(from === undefined ? {} : { from }) })).data; devices.push(...(page.устройства ?? [])); from = Number(/from: (\d+)/.exec(page.съкратено?.останалото ?? '')?.[1]) || undefined; } while (from !== undefined);
    expect(devices.find((d) => d.име === 'ЛЕД1')).toMatchObject({ 'вид лампа': 'ЛЕД лента в Профил', таван: [1, 1], 'захранен край': [1, 1], линия: strip.line, 'дължина, m': 3, 'мощност, W': 30 });
  });

  it('moves, turns and changes its W/m; „fed“ changes the захранен край and the Кабел follows it, while the line and the Профил stay', async () => {
    await done({ add: [strip, { type: 'box', name: 'РК лента', place: { ceiling: [1, 2] } }] });
    await cable({ add: [{ from: 'РК лента', to: 'ЛЕД1', circuit: 'Осветление', section: 1.5, name: 'Към лентата' }] });
    const length = async () => (await t.call('get_objects', { project: work, objects: ['Към лентата'] })).data.обекти[0]['дължина, m'];
    expect(await length()).toBeCloseTo(1);
    const flipped = await done({ change: [{ device: 'ЛЕД1', fed: 'end' }] });
    expect(flipped['променени устройства'][0]).toMatchObject({ 'захранен край': [3, 2], линия: strip.line, Профил: 'открит, под тавана', 'дължина, m': 3 });
    expect(flipped['Кабели на преместените'][0]).toMatchObject({ Кабел: 'Към лентата', устройство: 'ЛЕД1' });
    expect(await length()).toBeCloseTo(2);
    const changed = await done({ change: [{ device: 'ЛЕД1', line: [[1, 2.5], [3, 2.5]], watts_per_metre: 20 }] });
    expect(changed['променени устройства'][0]).toMatchObject({ 'дължина, m': 2, 'мощност, W': 40, 'захранен край': [3, 2.5] });
    // away from the захранен край the Кабел has nothing to follow
    expect((await done({ change: [{ device: 'ЛЕД1', line: [[2, 2.5], [3, 2.5]] }] }))['Кабели на преместените']).toBeUndefined();
  });

  it.each([
    ['one point', { add: [{ type: 'strip', line: [[1, 1]] }] }, /line/],
    ['a line with no length', { add: [{ type: 'strip', line: [[1, 1], [1, 1]] }] }, /поне две различни точки/],
    ['a line out of the flat', { add: [{ type: 'strip', line: [[1, 1], [-2, 1]] }] }, /извън стените/],
    ['a power of its own', { change: [{ device: 'Лента', power: 50 }] }, /watts_per_metre/],
    ['a place at a point', { change: [{ device: 'Лента', place: { ceiling: [2, 2] } }] }, /дай line/],
    ['another вид', { change: [{ device: 'Лента', lamp_kind: 'pendant' }] }, /не става Пендел или Луна/],
    ['a line of a Пендел', { change: [{ device: 'Л дневна', line: strip.line }] }, /не е ЛЕД лента/],
    ['a Пендел made a лента', { change: [{ device: 'Л дневна', lamp_kind: 'profile' }] }, /lamp_kind/],
  ])('refuses %s', async (_, change, why) => {
    await done({ add: [{ ...strip, name: 'Лента' }] });
    const before = await doc(), res = await run(change);
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(why);
    expect(await doc()).toEqual(before);
  });

  it('is вграден only when the whole of it is under an Окачен таван, and it is never a Луна without one', async () => {
    await inApp((P) => P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 3.2], [0, 3.2]], h: 2.4, insulation: false }));
    await done({ add: [{ type: 'strip', name: 'Под него', line: [[0.5, 1], [1.5, 1]] }, { type: 'strip', name: 'До него', line: [[2.5, 1], [3.5, 1]] }, { type: 'strip', name: 'През него', line: [[1, 2], [3, 2]] }] });
    expect(await Promise.all(['Под него', 'До него', 'През него'].map(async (n) => (await seen(n)).Профил))).toEqual(['вграден в Окачения таван', 'открит, под тавана', 'открит, под тавана']);
    expect(await failing('Л22')).toEqual([]);
    // out and in at the step between 2,40 and 2,60 m
    expect(await failing('Л23')).toEqual([byName(await doc(), 'През него').id]);
    expect((await t.call('run_checks', { project: work })).text).toContain('през стъпало между тавани на 2,60 и 2,40 м');
  });

  it('gives Л23 through a стена and a Греда, and not through a Греда over the Окачен таван it is in, or along the face of a стена', async () => {
    await inApp((P) => {
      P.beams.push({ id: 'g1', name: 'Г1', x1: 0, y1: 2, x2: 4.5, y2: 2, w: 0.25, off: 0, depth: 0.2 });
      P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 3.2], [0, 3.2]], h: 2.3, insulation: false });
    });
    const lines: Record<string, number[][]> = { 'През стена': [[4, 1], [5, 1]], 'През Греда': [[3, 1], [3, 3]], 'Под Греда': [[1, 1], [1, 3]], 'Край стена': [[2.5, 0.06], [4, 0.06]] };
    await done({ add: Object.entries(lines).map(([name, line]) => ({ type: 'strip', name, line })) });
    const P = await doc();
    expect(await failing('Л23')).toEqual(['През стена', 'През Греда'].map((n) => byName(P, n).id));
    const { text } = await t.call('run_checks', { project: work });
    expect(text).toContain('през стена С5');
    expect(text).toContain('през Греда Г1');
  });

  it('is measured for the зони in the баня by its nearest point, not by its захранен край', async () => {
    // under a ceiling low enough for the zones to reach it; the душ is at the far end of the line
    await inApp((P) => {
      P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]], h: 2.2, insulation: false });
      P.layout.furniture.push({ name: 'Душ', x: 5.7, y: 5.5, w: 0.8, d: 0.8, h: 2 });
    });
    const line = [[4.7, 3.8], [5.7, 3.8], [5.7, 5.5]];
    await done({ add: [{ type: 'strip', name: 'До душа', line, ip: 'IP20' }, { type: 'strip', name: 'Далеч', line: line.slice(0, 2), ip: 'IP20' }] });
    const P = await doc();
    expect((await failing('Б2')).filter((id) => id === byName(P, 'До душа').id || id === byName(P, 'Далеч').id)).toEqual([byName(P, 'До душа').id]);
    expect((await seen('До душа'))['Зона в баня']).toBe(1);
    // the same from the other end
    await done({ change: [{ device: 'До душа', fed: 'end' }] });
    expect((await seen('До душа'))['Зона в баня']).toBe(1);
  });

  it('is a Лампа for the групи, the товар, the Вид на Верига, Л5, Л14 and „лампа след лампа“, and is in „Консуматори“', async () => {
    await done({ add: [strip, { type: 'strip', line: [[1, 2.6], [3, 2.6]] }] });
    const ids = ['ЛЕД1', 'ЛЕД2'].map(async (n) => byName(await doc(), n).id), [one, two] = await Promise.all(ids);
    expect(await failing('Л5')).toEqual(expect.arrayContaining([one, two]));
    const circuit = async () => JSON.stringify((await t.call('get_objects', { project: work, objects: ['Осветление'], explain: true })).data.обекти);
    await cable({ add: [{ from: 'Л дневна', to: 'ЛЕД1', via: [], circuit: 'Осветление', section: 1.5, name: 'К1л' }, { from: 'ЛЕД1', to: 'ЛЕД2', via: [], circuit: 'Осветление', section: 1.5, name: 'К2л' }] });
    const cables = (await doc()).cables.slice(-2).map((c: any) => c.id);
    expect(await failing('Л14')).toEqual(cables);
    const group = byName(await doc(), 'Л дневна').group;
    await inApp((P) => { for (const d of P.devices) if (d.id === one || d.id === two) d.group = group; });
    expect(await failing('Л14')).toEqual([]);
    expect((await failing('Л5')).filter((id) => id === one || id === two)).toEqual([]);
    expect(await circuit()).toContain('осветителна');
    expect(await circuit()).toContain('Мощност на ЛЕД лента ЛЕД1, P = 3,00 м × 10 W/m = 30 W');
    const { Консуматори } = (await t.call('get_bom', { project: work, by: 'total' })).data;
    expect(Консуматори).toContainEqual(expect.objectContaining({ име: 'ЛЕД лента в Профил ЛЕД1', мощност: '30 W', Стая: 'Дневна', Верига: 'Q1 Осветление' }));
  });

  describe('Драйвер и сметка', () => {
    /** a лента of `L` m from (x, 1) down the дневна, at `w` W/m */
    const long = (name: string, L: number, w = 10, more: object = {}) => ({ type: 'strip', name, line: [[1, 0.5], [1, 0.5 + L]], watts_per_metre: w, ...more });
    const bomOf = async (more: object = {}) => (await t.call('get_bom', { project: work, by: 'total', ...more })).data.групи;
    const positions = async (more: object = {}) => (await bomOf(more)).flatMap((g: any) => g.Позиции);
    const named = async (start: string) => (await positions()).filter((l: any) => l.позиция.startsWith(start)).map((l: any) => [l.позиция, l.количество, l.мярка]);

    it.each([
      ['4 m × 10 W/m', 2, 20, '60 W', 'P × 1,2 = 40 W × 1,2 = 48 W → 60 W'],
      ['just at a size', 2.5, 10, '30 W', '25 W × 1,2 = 30 W → 30 W'],
      ['just over a size', 2.5, 10.1, '60 W', '= 30,3 W → 60 W'],
      ['at the greatest size, with a length that is not a round number', 1.9, 166.6666666667 / 1.9, '200 W', '= 200 W → 200 W'],
      ['over 200 W', 2, 104.2, '2 × 150 W', '= 250,08 W > 200 W → 2 × 125,04 W → 2 × 150 W'],
      ['far over 200 W', 2, 250, '3 × 200 W', '= 600 W > 200 W → 3 × 200 W → 3 × 200 W'],
    ])('chooses the Драйвер: %s', async (_, L, w, size, calc) => {
      await done({ add: [long('Лента', L, w)] });
      const object = await seen('Лента');
      expect(object.Драйвер).toBe(size);
      expect(JSON.stringify(object)).toContain(calc);
      expect(JSON.stringify(object)).toContain('правило на приложението: Драйверът да не работи на предела си');
    });

    it('leaves the мощност of the лента, not that of the Драйвер, in the товар of the Верига', async () => {
      await done({ add: [long('Лента', 2, 20)] });
      await cable({ add: [{ from: 'Л дневна', to: 'Лента', via: [], circuit: 'Осветление', section: 1.5, name: 'К1л' }] });
      const circuit = JSON.stringify((await t.call('get_objects', { project: work, objects: ['Осветление'], explain: true })).data.обекти);
      expect(circuit).toContain('P = 2,00 м × 20 W/m = 40 W');
      expect(circuit).not.toContain('60 W');
    });

    it('takes „Място на драйвера“ as free text, empty for a new лента, and refuses it for another лампа', async () => {
      await done({ add: [long('Без място', 1), long('С място', 1, 10, { driver_place: ' в шкафа ' })] });
      expect((await doc()).devices.slice(-2)).toMatchObject([{ driverPlace: '' }, { driverPlace: 'в шкафа' }]);
      expect((await seen('Без място'))['място на драйвера']).toBe('не е описано');
      const data = await done({ change: [{ device: 'Без място', driver_place: 'над вратата' }] });
      expect(data['променени устройства'][0]).toMatchObject({ Драйвер: '30 W', 'място на драйвера': 'над вратата' });
      const res = await run({ change: [{ device: 'Л дневна', driver_place: 'в шкафа' }] });
      expect(res.refused).toBe(true);
      expect(res.text).toMatch(/не е ЛЕД лента/);
    });

    it('gives Л24 for a вграден Профил with no „Място на драйвера“, and not for an открит one', async () => {
      await inApp((P) => P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 3.2], [0, 3.2]], h: 2.4, insulation: false }));
      await done({ add: [long('Вграден', 1), long('Описан', 1, 10, { driver_place: 'в шкафа' }), { type: 'strip', name: 'Открит', line: [[2.5, 1], [3.5, 1]] }] });
      expect(await failing('Л24')).toEqual([byName(await doc(), 'Вграден').id]);
      await done({ change: [{ device: 'Вграден', driver_place: 'в шкафа' }, { device: 'Описан', driver_place: '  ' }] });
      expect(await failing('Л24')).toEqual([byName(await doc(), 'Описан').id]);
    });

    it('is in the сметка: лента by W/m and Профил by its mounting in metres with no запас, Драйвер in бройки by size', async () => {
      await inApp((P) => P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 3.2], [0, 3.2]], h: 2.4, insulation: false }));
      await done({ add: [
        long('А', 2.01, 10, { driver_place: 'в шкафа' }), long('Б', 1, 14.4),
        { type: 'strip', name: 'В', line: [[2.5, 1], [3.5, 1]], driver_place: 'над вратата' }, { type: 'strip', name: 'Г', line: [[2.5, 2], [4.4, 2]], watts_per_metre: 200 },
      ] });
      // 2,01 goes up to 2,1 as a Кабел does; 2,1 + 1 = 3,1 → 4 m
      expect(await named('ЛЕД лента')).toEqual([['ЛЕД лента 24 V, 10 W/m', 4, 'м'], ['ЛЕД лента 24 V, 14,4 W/m', 1, 'м'], ['ЛЕД лента 24 V, 200 W/m', 2, 'м']]);
      expect(await named('Профил')).toEqual([['Профил за ЛЕД лента, вграден', 4, 'м'], ['Профил за ЛЕД лента, открит', 3, 'м']]);
      // Г: 1,9 m × 200 W/m × 1,2 = 456 W in three
      expect(await named('Драйвер')).toEqual([['Драйвер 24 V, 30 W', 3, 'бр.'], ['Драйвер 24 V, 200 W', 3, 'бр.']]);
      // the place is in the Обяснение, and the ones of a size are one Позиция wherever they are
      const line = (await positions({ explain: true })).find((l: any) => l.позиция === 'Драйвер 24 V, 30 W');
      expect(JSON.stringify(line.Обяснение)).toContain('в шкафа');
      expect(JSON.stringify(line.Обяснение)).toContain('над вратата');
      expect(JSON.stringify(line.Обяснение)).toContain('мястото не е описано');
    });

    it('is in the сметка in the Стая of its захранен край and in the Верига of its Кабел', async () => {
      await done({ add: [{ type: 'strip', name: 'Лента', line: [[3, 1], [5, 1]] }] });
      await cable({ add: [{ from: 'Л дневна', to: 'Лента', via: [], circuit: 'Осветление', section: 1.5, name: 'К1л' }] });
      const groups = async (by: string) => (await bomOf({ by })).filter((g: any) => g.Позиции.some((l: any) => l.позиция === 'Драйвер 24 V, 30 W')).map((g: any) => [g.група, g.Позиции.filter((l: any) => /ЛЕД|Драйвер/.test(l.позиция)).length]);
      expect(await groups('room')).toEqual([['Дневна', 3]]);
      expect(await groups('circuit')).toEqual([['Q1 Осветление', 3]]);
    });
  });
});

describe('ЛЕД лента в Ниша', () => {
  /** changes the Работен Вариант as the app does */
  async function inApp(change: (P: any) => void, project = work) { const { data, rev: baseRev } = await t.api('GET', `/api/projects/${project}`); change(data); return t.api('PUT', `/api/projects/${project}`, { data, baseRev }); }
  const failing = async (check: string) => [...(await t.call('run_checks', { project: work })).text.matchAll(new RegExp(`"${check}:([^"]+)"`, 'g'))].map((m) => m[1]);
  const cable = async (change: object) => { const res = await t.call('edit_cables', { project: work, rev: (await get()).rev, ...change }); expect(res.text).not.toMatch(/^Нищо/); expect(res.refused).toBe(false); };
  const seen = async (name = 'ЛЕД1') => (await t.call('get_objects', { project: work, objects: [name], explain: true })).data.обекти[0];
  /** the хол from face to face, 4,38 × 3,08 m: its край 1 is along С1 */
  const HALL = [[0.06, 0.06], [4.44, 0.06], [4.44, 3.14], [0.06, 3.14]];
  const ceiling = (more: object = {}) => ({ id: 'ot', name: 'ОТ1', pts: HALL.map((p) => [...p]), h: 2.4, insulation: false, ...more });
  const niche = { type: 'niche', ceiling: 'ОТ1', edge: 1 };
  beforeEach(() => inApp((P) => P.ceilings.push(ceiling())));

  it('is along the whole край by default, 10 cm from the wall, захранена from its first ъгъл, with its Драйвер in the Ниша', async () => {
    const data = await done({ add: [niche, { ...niche, name: 'Част', from: 1, to: 3, gap: 0.15, watts_per_metre: 14, fed: 'end', driver_place: 'в шкафа' }] });
    expect(data['добавени устройства'][0]).toMatchObject({
      име: 'ЛЕД1', 'вид лампа': 'ЛЕД лента в Ниша', Стая: 'Дневна', 'дължина, m': 4.38, 'мощност на метър, W/m': 10, 'мощност, W': 43.8, Драйвер: '60 W', 'място на драйвера': 'в нишата, до захранения край',
      Ниша: { 'Окачен таван': 'ОТ1', край: 1, 'от, m': 0, 'до, m': 4.38, 'процеп, m': 0.1 }, линия: [[0.06, 0.16], [4.44, 0.16]], 'захранен край': [0.06, 0.16], 'височина, m': 2.4, IP: 'IP20',
    });
    expect(data['добавени устройства'][0]).not.toHaveProperty('Профил');
    expect(data['добавени устройства'][1]).toMatchObject({ линия: [[1.06, 0.21], [3.06, 0.21]], 'захранен край': [3.06, 0.21], 'мощност, W': 28, 'място на драйвера': 'в шкафа', Ниша: { 'процеп, m': 0.15 } });
    expect(data['приети мощности']).toEqual([{ id: expect.any(String), Лампа: 'ЛЕД1', 'мощност, W/m': 10, от: 'настройката „Мощност на ЛЕД лента“' }]);
    expect(JSON.stringify(await seen())).toContain('P = 4,38 м × 10 W/m = 44 W');
    expect((await doc()).ceilings).toEqual([ceiling()]);
    expect(await failing('Л23')).toEqual([]);
    expect(await failing('Л24')).toEqual([]);
  });

  it('is offered to Claude with the краища that have a wall, and is in the data for routing', async () => {
    await inApp((P) => { P.ceilings[0].pts[2][1] = P.ceilings[0].pts[3][1] = 2; });
    await done({ add: [niche] });
    const rows: any = {}; let from: number | undefined;
    do { const page = (await t.call('get_routing_context', { project: work, ...(from === undefined ? {} : { from }) })).data; for (const k of ['устройства', 'Окачени тавани']) rows[k] = [...(rows[k] ?? []), ...(page[k] ?? [])]; from = Number(/from: (\d+)/.exec(page.съкратено?.останалото ?? '')?.[1]) || undefined; } while (from !== undefined);
    // the край 3 is out in the хол
    expect(rows['Окачени тавани'][0]['краища за Ниша']).toMatchObject([{ край: 1, 'дължина, m': 4.38, стена: 'С1', 'по края, m': [0, 4.38] }, { край: 2, стена: 'С5' }, { край: 4, стена: 'С4' }]);
    expect(rows.устройства.find((d: any) => d.име === 'ЛЕД1')).toMatchObject({ 'вид лампа': 'ЛЕД лента в Ниша', 'захранен край': [0.06, 0.16], линия: [[0.06, 0.16], [4.44, 0.16]], Ниша: { край: 1 } });
    expect((await seen('ОТ1'))['краища за Ниша'].map((k: any) => k.край)).toEqual([1, 2, 4]);
  });

  it('takes a край up to 5 cm from the face of a wall, on either side of it, and washes that wall with the same процеп', async () => {
    for (const [y, stays] of [[0.11, 0.16], [0.01, 0.16]] as const) {
      await inApp((P) => { P.devices = P.devices.filter((d: any) => d.kind !== 'niche'); P.ceilings[0].pts[0][1] = P.ceilings[0].pts[1][1] = y; });
      expect((await done({ add: [niche] }))['добавени устройства'][0].линия).toEqual([[0.06, stays], [4.44, stays]]);
    }
  });

  it.each([
    ['a край with no wall', { add: [{ ...niche, edge: 3 }] }, /Край 3 на ОТ1 не става за Ниша: до него няма успоредна стена\. Ниша става по край, който е до 5 см от лице на стена и е успореден/, [[0.06, 0.06], [4.44, 0.06], [4.44, 1.6], [0.06, 1.6]]],
    ['a край 6 cm from the wall', { add: [niche] }, /лицето на стена С1 е на 6 см от него/, [[0.06, 0.12], [4.44, 0.12], [4.44, 3.14], [0.06, 3.14]]],
    ['a край that goes away from the wall', { add: [niche] }, /не става за Ниша/, [[0.06, 0.06], [4.44, 0.5], [4.44, 3.14], [0.06, 3.14]]],
    ['a part past the end of the wall', { add: [{ ...niche, edge: 4 }] }, /от 1,60 до 6,54 м по него няма стена/, [[0.06, -5], [4.44, -5], [4.44, 1.54], [0.06, 1.54]]],
    ['a край there is not', { add: [{ ...niche, edge: 7 }] }, /ОТ1 има 4 края/],
    ['a таван there is not', { add: [{ ...niche, ceiling: 'ОТ9' }] }, /Няма Окачен таван/],
    ['a part longer than the край', { add: [{ ...niche, to: 6 }] }, /е дълъг 4,38 m, а to е 6,00/],
    ['a лента that ends before its start', { add: [{ ...niche, from: 2, to: 1 }] }, /from трябва да е преди to/],
    ['a лента shorter than 10 cm', { add: [{ ...niche, from: 2, to: 2.05 }] }, /поне 10 см/],
    ['a процеп too wide', { add: [{ ...niche, gap: 2 }] }, /gap/],
    ['a line of its own', { change: [{ device: 'Ниша', line: [[1, 1], [2, 1]] }] }, /в Ниша и няма line.*не става лента в Профил/],
    ['a Ниша for one in a Профил', { change: [{ device: 'Профил', niche: { edge: 1, ceiling: 'ОТ1' } }] }, /в Профил и няма niche.*не става лента в Ниша/],
    ['a Ниша for a Пендел', { change: [{ device: 'Л дневна', niche: { edge: 1 } }] }, /не е ЛЕД лента/],
    ['another вид', { change: [{ device: 'Ниша', lamp_kind: 'pendant' }] }, /не става Пендел или Луна/],
    ['a power of its own', { change: [{ device: 'Ниша', power: 50 }] }, /watts_per_metre/],
    ['a place at a point', { change: [{ device: 'Ниша', place: { ceiling: [2, 2] } }] }, /дай niche/],
    ['a move to a край with no wall', { change: [{ device: 'Ниша', niche: { edge: 3 } }] }, /не става за Ниша/, [[0.06, 0.06], [4.44, 0.06], [4.44, 1.6], [0.06, 1.6]]],
  ] as [string, object, RegExp, number[][]?][])('refuses %s', async (_, change, why, pts) => {
    await done({ add: [{ ...niche, name: 'Ниша' }, { type: 'strip', name: 'Профил', line: [[1, 1], [2, 1]] }] });
    if (pts) await inApp((P) => { P.ceilings[0].pts = pts; });
    const before = await doc(), res = await run(change);
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(why);
    expect(await doc()).toEqual(before);
  });

  it('moves along its край, to another one and to another процеп; what is not given stays', async () => {
    await done({ add: [{ ...niche, from: 1, to: 3 }] });
    const place = async (x: object) => (await done({ change: [{ device: 'ЛЕД1', niche: x }] }))['променени устройства'][0];
    expect(await place({ to: 4 })).toMatchObject({ Ниша: { край: 1, 'от, m': 1, 'до, m': 4, 'процеп, m': 0.1 }, 'дължина, m': 3 });
    expect(await place({ gap: 0.2 })).toMatchObject({ Ниша: { 'от, m': 1, 'до, m': 4, 'процеп, m': 0.2 }, линия: [[1.06, 0.26], [4.06, 0.26]] });
    expect(await place({ edge: 2 })).toMatchObject({ Ниша: { край: 2, 'от, m': 0, 'до, m': 3.08, 'процеп, m': 0.2 }, линия: [[4.24, 0.06], [4.24, 3.14]] });
  });

  /** a таван with 45° between its край 1, 3,08 m along С1, and its край 3 */
  const ACUTE = [[0.06, 0.06], [3.14, 0.06], [3.14, 3.14]];
  it('ends at the other край where they meet at an acute ъгъл: its length, its мощност and its Драйвер are of what is left', async () => {
    await inApp((P) => { P.ceilings[0].pts = ACUTE; });
    const [whole] = (await done({ add: [{ ...niche, watts_per_metre: 17 }] }))['добавени устройства'];
    // 3,08 m by 17 W/m and 20 % more would be over 60 W
    expect(whole).toMatchObject({ линия: [[0.16, 0.16], [3.14, 0.16]], 'захранен край': [0.16, 0.16], 'дължина, m': 2.98, Драйвер: '100 W', Стая: 'Дневна', Ниша: { 'от, m': 0, 'до, m': 3.08 } });
    const [wide] = (await done({ change: [{ device: 'ЛЕД1', niche: { gap: 0.5 }, watts_per_metre: 19 }] }))['променени устройства'];
    expect(wide).toMatchObject({ линия: [[0.56, 0.56], [3.14, 0.56]], 'дължина, m': 2.58, 'мощност, W': 49, Драйвер: '60 W' });
    // a part of the край away from the ъгъл is as long as it is told to be
    expect((await done({ change: [{ device: 'ЛЕД1', niche: { from: 1, to: 2 } }] }))['променени устройства'][0].линия).toEqual([[1.06, 0.56], [2.06, 0.56]]);
    expect(await failing('Л23')).toEqual([]);
  });

  it('is refused where its процеп leaves no 10 cm for it, and gives Л23 when that comes later', async () => {
    await inApp((P) => { P.ceilings[0].pts = ACUTE; });
    expect((await run({ add: [{ ...niche, to: 0.15 }] })).text).toMatch(/при процеп 10 см .*остават под 10 см за лентата/);
    await done({ add: [{ ...niche, to: 0.45 }] });
    expect(await failing('Л23')).toEqual([]);
    await done({ change: [{ device: 'ЛЕД1', niche: { gap: 0.5 } }] });
    expect(await failing('Л23')).toEqual([byName(await doc(), 'ЛЕД1').id]);
  });

  it('follows its таван when a ъгъл moves and when the height changes, and its Кабел follows the захранен край', async () => {
    await done({ add: [{ ...niche, fed: 'end' }, { type: 'box', name: 'РК лента', access: true, place: { ceiling: [3, 1.16] } }] });
    await cable({ add: [{ from: 'РК лента', to: 'ЛЕД1', circuit: 'Осветление', section: 1.5, name: 'Към лентата' }] });
    const length = async () => (await t.call('get_objects', { project: work, objects: ['Към лентата'] })).data.обекти[0]['дължина, m'];
    expect(await length()).toBeCloseTo(1.75, 2);
    const strip = byName(await doc(), 'ЛЕД1');
    await inApp((P) => { P.ceilings[0].pts[1][0] = 3.44; });
    expect(await seen()).toMatchObject({ 'дължина, m': 3.38, 'мощност, W': 33.8, 'захранен край': [3.44, 0.16] });
    expect(await length()).toBeCloseTo(1.09, 2);
    await inApp((P) => { P.ceilings[0].pts[1][0] = 4.44; P.ceilings[0].h = 2.2; });
    expect(await seen()).toMatchObject({ 'височина, m': 2.2, 'захранен край': [4.44, 0.16] });
    // „Обърни“
    await done({ change: [{ device: 'ЛЕД1', fed: 'start' }] });
    expect(await seen()).toMatchObject({ 'захранен край': [0.06, 0.16] });
    // nothing of the лента itself was changed by the таван
    expect(byName(await doc(), 'ЛЕД1')).toEqual({ ...strip, fed: 'start' });
  });

  it('gives Л23 when the wall by it is gone or moved, and when the ъгли of the таван are others, and never goes to another край', async () => {
    await done({ add: [{ ...niche, from: 1, to: 3 }] });
    const id = byName(await doc(), 'ЛЕД1').id, detail = async () => (await t.call('run_checks', { project: work })).text;
    await inApp((P) => { const w = P.layout.walls.find((o: any) => o.id === 'w1'); w.y1 = w.y2 = -0.4; });
    expect(await failing('Л23')).toEqual([id]);
    expect(await detail()).toContain('край 1 на ОТ1: лицето на стена С1 е на 40 см от него');
    await inApp((P) => { const w = P.layout.walls.find((o: any) => o.id === 'w1'); w.y1 = w.y2 = 0; });
    expect(await failing('Л23')).toEqual([]);
    // a new ъгъл before the край: its number is now that of another one
    await inApp((P) => { P.ceilings[0].pts.unshift([0.06, 1]); });
    expect(await failing('Л23')).toEqual([id]);
    expect(await detail()).toContain('ъглите на ОТ1 са станали 5, а бяха 4');
    expect((await run({ change: [{ device: 'ЛЕД1', niche: { from: 0.5 } }] })).text).toMatch(/Дай и edge/);
    await done({ change: [{ device: 'ЛЕД1', niche: { edge: 2 } }] });
    expect(await failing('Л23')).toEqual([]);
  });

  it('refuses a document in which the таван is gone and the лента is left', async () => {
    await done({ add: [niche] });
    await expect(inApp((P) => { P.ceilings = []; })).rejects.toThrow('Няма Окачен таван');
    expect((await doc()).ceilings).toHaveLength(1);
  });

  it('is measured for the зони in the баня all along, gets IP44 there and is in its Стая whichever край is захранен', async () => {
    await inApp((P) => {
      P.ceilings.push(ceiling({ id: 'ot2', name: 'ОТ2', pts: [[4.56, 3.56], [6.24, 3.56], [6.24, 5.94], [4.56, 5.94]], h: 2.2 }));
      P.layout.furniture.push({ name: 'Душ', x: 5, y: 5.5, w: 0.8, d: 0.8, h: 2 });
    });
    await done({ add: [{ ...niche, ceiling: 'ОТ2', edge: 4, name: 'До душа', fed: 'end' }, { ...niche, ceiling: 'ОТ2', edge: 1, name: 'Далеч' }] });
    const P = await doc();
    expect([byName(P, 'До душа').ip, byName(P, 'Далеч').ip]).toEqual(['IP44', 'IP44']);
    expect(await seen('До душа')).toMatchObject({ Стая: 'Баня', 'Зона в баня': 1, 'захранен край': [4.66, 3.56] });
    expect(await seen('Далеч')).toMatchObject({ Стая: 'Баня' });
    await done({ change: [{ device: 'До душа', ip: 'IP20' }] });
    expect(await failing('Б2')).toContain(byName(P, 'До душа').id);
  });

  it('is a Лампа for the групи, the Вериги and Л14, and is in the сметка with its метри and Драйвер, without a Профил', async () => {
    await done({ add: [{ ...niche, from: 0, to: 2 }] });
    const id = byName(await doc(), 'ЛЕД1').id;
    expect(await failing('Л5')).toContain(id);
    await cable({ add: [{ from: 'Л дневна', to: 'ЛЕД1', via: [], circuit: 'Осветление', section: 1.5, name: 'К1л' }] });
    expect(await failing('Л14')).toHaveLength(1);
    await inApp((P) => { byName(P, 'ЛЕД1').group = byName(P, 'Л дневна').group; });
    expect(await failing('Л14')).toEqual([]);
    expect(await failing('Л5')).not.toContain(id);
    const circuit = JSON.stringify((await t.call('get_objects', { project: work, objects: ['Осветление'], explain: true })).data.обекти);
    expect(circuit).toContain('Мощност на ЛЕД лента ЛЕД1, P = 2,00 м × 10 W/m = 20 W');
    expect(circuit).toContain('осветителна');
    const { групи } = (await t.call('get_bom', { project: work, by: 'total', explain: true })).data, lines = групи.flatMap((g: any) => g.Позиции);
    const led = lines.filter((l: any) => /ЛЕД|Драйвер|Профил/.test(l.позиция));
    expect(led.map((l: any) => [l.позиция, l.количество, l.мярка])).toEqual([['ЛЕД лента 24 V, 10 W/m', 2, 'м'], ['Драйвер 24 V, 30 W', 1, 'бр.']]);
    expect(JSON.stringify(led)).toContain('в нишата, до захранения край');
    expect((await t.call('get_bom', { project: work })).data.Консуматори).toContainEqual(expect.objectContaining({ име: 'ЛЕД лента в Ниша ЛЕД1', мощност: '20 W', Стая: 'Дневна', Верига: 'Q1 Осветление' }));
  });

  it('is deleted as any device', async () => {
    await done({ add: [niche] });
    expect((await done({ remove: ['ЛЕД1'] }))['изтрити устройства']).toEqual(['ЛЕД1']);
    expect((await doc()).ceilings).toEqual([ceiling()]);
  });
});
