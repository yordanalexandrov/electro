// The Трасе of Claude past the Конструкция, the doors and the Забранени зони (#147): the way it takes, and what a refusal says.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, work: string;
/** the Стаи of the sample flat, which has none of its own */
const ROOMS: [string, number[][]][] = [
  ['Дневна', [[0, 0], [4.5, 0], [4.5, 3.2], [0, 3.2]]], ['Спалня', [[0, 3.2], [4.5, 3.2], [4.5, 6], [0, 6]]], ['Кухня', [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]]],
  ['Баня', [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]]], ['Антре', [[6.3, 3.5], [8, 3.5], [8, 6], [6.3, 6]]],
];

beforeEach(async () => {
  t = await startMcp();
  const home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  work = (await t.call('create_variant', { project: home, name: 'Опит' })).data.id;
  await edit((d) => { d.layout.rooms = ROOMS.map(([name, pts], i) => ({ id: `r${i}`, name, pts, kind: 'other' })); });
});
afterEach(() => t.close());

const get = () => t.api('GET', `/api/projects/${work}`);
async function edit(change: (doc: any) => void): Promise<void> {
  const { data, rev: baseRev } = await get();
  change(data);
  await t.api('PUT', `/api/projects/${work}`, { data, baseRev });
}
const belt = (wall: string, along: number, room: string, at = 'ceiling') => ({ wall, along, room, belt: at });
const call = async (input: object) => t.call('edit_cables', { project: work, rev: (await get()).rev, ...input });
/** from the Табло along С2 through the Кухня: at 2,40 m on the wall, from 4,30 to its start at 0 */
const stove = { from: 'Табло', to: 'К печка', circuit: 'Печка', section: 6, via: [belt('С2', 3, 'Кухня')] };
const draw = (over: object = {}) => call({ add: [{ ...stove, ...over }] });
const onCeiling = (via: number[][] = []) => draw({ from: 'РК3', to: 'РК2', circuit: 'Контакти', section: 2.5, via: via.map((ceiling) => ({ ceiling })) });

/** the points of a Кабел as stored, each on a wall as [wall, along, height, side] */
async function route(id?: string): Promise<any[]> {
  const { data } = await get(), r = (v: number) => Math.round(v * 1000) / 1000;
  return (id ? data.cables.find((c: any) => c.id === id) : data.cables.at(-1)).points.map((p: any) => {
    if (p.kind !== 'wall') return p.deviceId ?? p.holeId ?? [p.kind, r(p.x), r(p.y)];
    const w = data.layout.walls.find((x: any) => x.id === p.wallId);
    return [p.wallId, r(p.t * Math.hypot(w.x2 - w.x1, w.y2 - w.y1)), r(p.z), p.side];
  });
}
const past = (res: any): string[] => res.data['добавени Кабели'][0].препятствия;
/** no new Грешка came with it */
const clean = (res: any) => { expect(res.text).toMatch(/"записано"/); expect(res.data['нови от Проверките']).not.toHaveProperty('Грешки'); };
async function refused(res: any, ...says: RegExp[]): Promise<void> {
  expect(res.refused).toBe(true);
  for (const s of says) expect(res.text).toMatch(s);
  expect((await get()).data.cables).toHaveLength(26);
}

/** a Греда across the Кухня whose end stands against С2 between 1,375 and 1,625 m */
const beam = (over = {}) => ({ id: 'b1', name: 'Г1', x1: 8, y1: 1.5, x2: 4.5, y2: 1.5, w: 0.25, depth: 0.35, ...over });
const hole = (over = {}) => ({ id: 'h1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.1, z: 2.35, ...over });

describe('Греда, whose end stands against the wall', () => {
  it('is refused without an Отвор, with the ways round it and the offer of an Отвор', async () => {
    await edit((d) => { d.beams = [beam()]; });
    await refused(await draw(), /Греда Г1/, /обход под нея: \d+,\d\d m; .*Т2/, /може да се направи Отвор/i, /попитай/);
  });

  it('is gone through by the Отвор in it, down to it right at the Греда', async () => {
    await edit((d) => { d.beams = [beam()]; d.holes = [hole()]; });
    const res = await draw();
    clean(res);
    expect(await route()).toEqual([
      'd1', ['w2', 4.3, 2.4, 1], ['w2', 3, 2.4, 1], ['w2', 1.637, 2.4, 1], ['w2', 1.637, 2.35, 1], 'h1', ['w2', 1.363, 2.35, 1], ['w2', 1.363, 2.4, 1],
      ['w2', 0, 2.4, 1], ['w1', 8, 2.4, 1], ['w1', 7.4, 2.4, 1], 'd22',
    ]);
    expect(past(res)).toEqual(['Греда Г1: през Отвор О1 (Ø 50 mm)']);
  });

  it('is passed under when that stays in the belt: nothing goes through it then', async () => {
    await edit((d) => { d.beams = [beam({ depth: 0.22 })]; });
    const res = await draw();
    clean(res);
    expect(past(res)).toEqual(['Греда Г1: обход под нея']);
    expect(await route()).toEqual(expect.arrayContaining([['w2', 1.637, 2.33, 1], ['w2', 1.363, 2.33, 1]]));
  });

  it('is found also when it is drawn only up to the face of the wall, or a little short of it', async () => {
    for (const x1 of [7.94, 7.9]) {
      await edit((d) => { d.beams = [beam({ x1 })]; });
      await refused(await draw(), /Греда Г1/);
    }
  });

  it('is not in the way below it, nor on the other side of the wall it ends at', async () => {
    await edit((d) => { d.beams = [beam({ x1: 8, x2: 4.5 })]; });
    expect(past(await draw({ via: [{ wall: 'С2', along: 3, height: 0.2, room: 'Кухня' }] }))).toBeUndefined();
    clean(await draw({ to: 'Кл дневна', circuit: 'Осветление', section: 1.5, from: 'РК2', via: [{ ceiling: [4, 1.4] }, belt('С5', 1, 'Дневна')] }));
  });

  it('is refused also for a vertical inside its end', async () => {
    await edit((d) => { d.beams = [beam()]; });
    await refused(await draw({ from: 'РК3', via: [{ ceiling: [7.5, 1.5] }, belt('С2', 1.5, 'Кухня')] }), /Греда Г1/);
  });

  it('lets a Кабел down from the ceiling when it hangs along the wall, but not along inside it', async () => {
    await edit((d) => { d.beams = [beam({ x1: 4.5, y1: 0.185, x2: 8, y2: 0.185 })]; });
    expect((await draw({ from: 'РК3', circuit: 'Контакти', section: 2.5, via: [{ ceiling: [7.4, 1.6] }] })).refused).toBe(false);
    const n = (await get()).data.cables.length;
    const res = await draw();
    expect([res.refused, (await get()).data.cables.length]).toEqual([true, n]);
    expect(res.text).toMatch(/по дължината на стената/);
  });
});

describe('Греда over a wall', () => {
  it('is not in the way along the wall and round its corners, only of a Кабел straight through the wall', async () => {
    // „Отбележи греда“ on С1, С2 and С7: as wide as the wall
    await edit((d) => { d.beams = [beam({ x1: 0, y1: 0, x2: 8, y2: 0, w: 0.12 }), beam({ id: 'b2', name: 'Г2', x1: 4.5, y1: 3.5, x2: 7.9, y2: 3.5, w: 0.12 })]; });
    const through = [belt('С7', 1, 'Баня'), belt('С7', 1, 'Кухня'), belt('С1', 5, 'Кухня')], boiler = { from: 'К бойлер', to: 'К печка' };
    await refused(await draw({ ...boiler, via: [belt('С5', 4, 'Баня'), ...through.slice(0, 2), belt('С5', 1, 'Кухня')] }), /Греда Г2/);
    await edit((d) => { d.holes = [hole({ hostId: 'b2', t: 1.5 / 3.4, z: 2.35 })]; });
    const res = await draw({ ...boiler, via: [belt('С5', 4, 'Баня'), ...through.slice(0, 2), belt('С5', 1, 'Кухня')] });
    expect(past(res)).toEqual(['Греда Г2: през Отвор О1 (Ø 50 mm)']);
    const pts = await route(), at = pts.indexOf('h1');
    expect([pts[at - 1], pts[at + 1]]).toEqual([['w7', 1.5, 2.35, 1], ['w7', 1.5, 2.35, -1]]);
  });
});

describe('Греда on the ceiling', () => {
  it('is followed on its surface, and by an Отвор when that is shorter, with the ceiling points at its faces', async () => {
    await edit((d) => { d.beams = [beam({ x1: 5.5, y1: 0, x2: 5.5, y2: 3.5 })]; });
    const over = await onCeiling();
    clean(over);
    expect(past(over)).toEqual(['Греда Г1: обход по повърхността ѝ (страна, дъно, страна)']);
    await edit((d) => { d.holes = [hole({ t: 1.4 / 3.5, z: 2.45 })]; });
    const through = await onCeiling();
    clean(through);
    expect(await route()).toEqual(['d4', ['ceiling', 5.637, 1.4], 'h1', ['ceiling', 5.363, 1.4], 'd3']);
    expect(through.data['добавени Кабели'][0]['дължина, m']).toBeLessThan(over.data['добавени Кабели'][0]['дължина, m']);
  });
});

describe('врата and прозорец', () => {
  const door = (over = {}) => ({ id: 'o1', wallId: 'w7', t: 0.8, w: 0.8, h: 2, ...over });
  const along = (over: object) => draw({ via: [{ wall: 'С2', along: 3.7, room: 'Антре', ...over }, { wall: 'С7', along: 2, room: 'Антре', ...over }, { wall: 'С7', along: 2, room: 'Кухня', ...over }, { wall: 'С2', along: 3, room: 'Кухня', ...over }] });

  it('a Кабел along the wall through the door is refused, over it it goes', async () => {
    await edit((d) => { d.layout.doors = [door()]; });
    await refused(await along({ belt: 'floor' }), /през отвора на врата в стена С7/, /над 2,00 m/);
    const res = await along({ belt: 'ceiling' });
    clean(res);
    expect(past(res)).toBeUndefined();
  });

  it('a window is the same, and under it there is wall', async () => {
    await edit((d) => { d.layout.doors = [door({ kind: 'window', z: 0.9, h: 1.2 })]; });
    await refused(await along({ height: 1.5 }), /през отвора на прозорец в стена С7/, /под 0,90 m/);
    expect((await along({ belt: 'floor' })).refused).toBe(false);
  });

  it('straight through the wall in the opening is refused too', async () => {
    await edit((d) => { d.layout.doors = [door()]; });
    await refused(await draw({ via: [{ wall: 'С7', along: 2.8, height: 1.5, room: 'Антре' }, { wall: 'С7', along: 2.8, height: 1.5, room: 'Кухня' }, belt('С2', 3, 'Кухня')] }), /врата/);
  });
});

describe('стоманобетонна стена', () => {
  const concrete = (d: any) => { d.layout.walls.find((w: any) => w.id === 'w7').material = 'concrete'; };
  const opposite = [belt('С7', 3, 'Антре'), belt('С7', 3, 'Кухня'), belt('С2', 3, 'Кухня')];

  it('between two opposite points needs an Отвор, and goes by it', async () => {
    await edit(concrete);
    await refused(await draw({ via: opposite }), /стоманобетонна стена С7/, /Отвор/);
    await edit((d) => { d.holes = [hole({ host: 'wall', hostId: 'w7', t: 2.5 / 3.5, z: 2.35 })]; });
    const res = await draw({ via: opposite });
    clean(res);
    expect(past(res)).toEqual(['стоманобетонна стена С7: през Отвор О1 (Ø 50 mm)']);
    const pts = await route(), at = pts.indexOf('h1');
    expect(pts.slice(at - 2, at + 3)).toEqual([['w7', 2.5, 2.4, 1], ['w7', 2.5, 2.35, 1], 'h1', ['w7', 2.5, 2.35, -1], ['w7', 2.5, 2.4, -1]]);
  });

  it('is not passed where its end stands against the wall the Кабел is on, nor through a door in it', async () => {
    for (const x2 of [8, 7.94]) {
      await edit((d) => { concrete(d); d.layout.walls.find((w: any) => w.id === 'w7').x2 = x2; d.layout.doors = [{ id: 'o1', wallId: 'w7', t: 0.5, w: 0.8, h: 2 }]; });
      await refused(await draw(), /стоманобетонна стена С7/);
    }
    await refused(await draw({ via: opposite }), /обход през врата \(до страницата ѝ\): \d+,\d\d m; минава през врата в стена С7/);
  });
});

describe('Забранена зона and Колона', () => {
  const zone = (z1: number, z2: number) => ({ id: 'z1', name: 'З1', reason: 'тръби', on: 'wall', wallId: 'w2', side: 1, t1: 1 / 6, t2: 2 / 6, z1, z2 });

  it('takes the shorter way round it that stays in the belt', async () => {
    await edit((d) => { d.zones = [zone(2.36, 2.45)]; });
    const res = await draw();
    clean(res);
    expect(past(res)).toEqual(['Забранена зона З1: обход отдолу (по контура)']);
    expect(await route()).toEqual(expect.arrayContaining([['w2', 2.05, 2.31, 1], ['w2', 0.95, 2.31, 1]]));
  });

  it('takes the longer way when the shorter one leaves the belt', async () => {
    await edit((d) => { d.zones = [zone(2.33, 2.5)]; });
    const res = await draw();
    clean(res);
    expect(past(res)).toEqual(['Забранена зона З1: обход отгоре (по контура)']);
  });

  it('is refused when every way round leaves the belt, with their lengths and the Проверка', async () => {
    await edit((d) => { d.zones = [zone(2.2, 2.6)]; });
    await refused(await draw(), /Забранена зона З1 \(тръби\)/, /обход отдолу \(по контура\): \d+,\d\d m; .*Т2/, /друго Трасе/);
    expect((await draw()).text).not.toMatch(/Отвор/);
  });

  it('goes round both on the ceiling, one after the other', async () => {
    await edit((d) => {
      d.columns = [{ id: 'k1', name: 'К1', x: 5.4, y: 1.55 }];
      d.zones = [{ id: 'z1', name: 'З1', reason: '', on: 'ceiling', x1: 3, y1: 1, x2: 3.5, y2: 1.8 }];
    });
    const res = await onCeiling();
    clean(res);
    expect(past(res).map((s) => s.split(':')[0]).sort()).toEqual(['Забранена зона З1', 'Колона К1']);
  });
});

describe('Отвор in a Колона', () => {
  it.each([
    { name: 'across its depth', column: { x: 5.4, y: 1.5, w: 0.3, d: 0.3, a: Math.PI / 2 }, sides: [['ceiling', 5.562, 1.5], ['ceiling', 5.238, 1.5]] },
    { name: 'along its width', column: { x: 5.4, y: 1.5, w: 0.3, d: 1.2, a: 0 }, sides: [['ceiling', 5.562, 1.5], ['ceiling', 5.238, 1.5]] },
  ])('is one of the ways, $name', async ({ column, sides }) => {
    // a зона on both sides of the Колона leaves only the Отвор
    await edit((d) => {
      d.columns = [{ id: 'k1', name: 'К1', ...column }];
      d.holes = [hole({ host: 'column', hostId: 'k1', t: 0.5, z: 2.4 })];
      d.zones = [[-0.5, 1.4], [1.6, 3.4]].map(([y1, y2], i) => ({ id: `z${i}`, name: `З${i}`, reason: '', on: 'ceiling', x1: 5.3, x2: 5.5, y1, y2 }));
    });
    const res = await onCeiling();
    clean(res);
    expect(past(res)).toEqual(['Колона К1: през Отвор О1 (Ø 50 mm)']);
    const pts = await route(), at = pts.indexOf('h1');
    expect([pts[at - 1], pts[at + 1]]).toEqual(sides);
  });
});

describe('the ways', () => {
  it('leave a full Отвор for one with room in it', async () => {
    await edit((d) => { d.beams = [beam()]; d.holes = [hole({ dia: 0.012 }), hole({ id: 'h2', name: 'О2', t: 0.5, dia: 0.05 })]; });
    const res = await draw();
    expect(past(res)).toEqual(['Греда Г1: през Отвор О2 (Ø 50 mm)']);
  });

  it('are the same for a new Трасе of an old Кабел, which keeps its name and Участъци', async () => {
    await edit((d) => { d.beams = [beam()]; d.holes = [hole()]; d.cables.find((c: any) => c.id === 'c3').segments = d.cables.find((c: any) => c.id === 'c3').segments.map((s: any) => ({ ...s, place: 'surface' })); });
    const res = await call({ change: [{ cable: 'Каб печка', via: stove.via }] });
    clean(res);
    expect(res.data['променени Кабели'][0].препятствия).toEqual(['Греда Г1: през Отвор О1 (Ø 50 mm)']);
    const c = (await get()).data.cables.find((x: any) => x.id === 'c3');
    expect([c.name, c.segments.length, new Set(c.segments.map((s: any) => s.place))]).toEqual(['Каб печка', c.points.length - 1, new Set(['surface'])]);
    expect(await route('c3')).toContain('h1');
    await edit((d) => { d.holes = []; for (const x of d.cables) x.points = x.points.filter((p: any) => p.kind !== 'hole'); for (const x of d.cables) x.segments = x.segments.slice(0, x.points.length - 1); });
    const before = (await get()).data;
    expect((await call({ change: [{ cable: 'Каб печка', via: stove.via }] })).text).toMatch(/Греда Г1/);
    expect((await get()).data).toEqual(before);
  });

  it('of a group are all or nothing: one Кабел with no way stops the rest', async () => {
    await edit((d) => { d.beams = [beam()]; });
    await refused(await call({ add: [{ ...stove, via: [belt('С2', 3, 'Кухня', 'floor')] }, { ...stove, name: 'Лош' }] }), /Добавяне 2\. Лош/);
  });

  it('never have a Пробив', async () => {
    await edit((d) => { d.beams = [beam({ x1: 5.5, y1: 0, x2: 5.5, y2: 3.5 })]; });
    await onCeiling();
    expect((await get()).data.cables.at(-1).segments.some((s: any) => s.drill)).toBe(false);
  });

  it('for 30 Кабели, each with obstacles, take a few seconds at most', async () => {
    await edit((d) => {
      d.beams = [beam(), beam({ id: 'b2', name: 'Г2', x1: 5.5, y1: 0, x2: 5.5, y2: 3.5 }), beam({ id: 'b3', name: 'Г3', x1: 3.8, y1: 0, x2: 3.8, y2: 3.2 })];
      d.holes = [hole({ dia: 0.4 }), hole({ id: 'h2', name: 'О2', hostId: 'b2', dia: 0.4, t: 0.3 })];
      d.columns = [{ id: 'k1', name: 'К1', x: 5, y: 1.55 }];
      d.zones = [{ id: 'z1', name: 'З1', reason: '', on: 'ceiling', x1: 3, y1: 1, x2: 3.5, y2: 1.8 }];
    });
    const add = Array.from({ length: 30 }, (_, i) => (i % 2 ? stove : { from: 'РК3', to: 'РК2', circuit: 'Контакти', section: 2.5 }));
    const at = performance.now(), res = await call({ add }), ms = performance.now() - at;
    if (process.env.TIMES) console.log(`30 Кабели: ${Math.round(ms)} ms`);
    expect(res.refused).toBe(false);
    expect(ms).toBeLessThan(10_000);
  });
});
