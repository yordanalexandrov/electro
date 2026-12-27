// A разрешен Отвор made by Claude on the word of the user, and the Кабели through it (#149).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STATE } from './projects.ts';
import { startMcp, type McpTest, type ToolAnswer } from './testClient.ts';

let t: McpTest, home: string, work: string;
const REASON = 'съгласуван с конструктора';
const get = (id = work) => t.api('GET', `/api/projects/${id}`);
async function edit(change: (doc: any) => void, id = work): Promise<void> {
  const { data, rev: baseRev } = await get(id);
  change(data);
  await t.api('PUT', `/api/projects/${id}`, { data, baseRev });
}
beforeEach(async () => {
  t = await startMcp();
  home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  await edit((d) => {
    d.layout.rooms = [['Дневна', [[0, 0], [4.5, 0], [4.5, 3.2], [0, 3.2]]], ['Кухня', [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]]], ['Антре', [[6.3, 3.5], [8, 3.5], [8, 6], [6.3, 6]]]]
      .map(([name, pts], i) => ({ id: `r${i}`, name, pts, kind: 'other' }));
    // Г1 across the Кухня, its end against С2, and a Колона
    d.beams = [{ id: 'b1', name: 'Г1', x1: 8, y1: 1.5, x2: 4.5, y2: 1.5, w: 0.25, depth: 0.35 }];
    d.columns = [{ id: 'k1', name: 'К1', x: 5.4, y: 1.4, w: 0.3, d: 0.3, a: Math.PI / 2 }];
  }, home);
  work = (await t.call('create_variant', { project: home, name: 'Опит' })).data.id;
});
afterEach(() => t.close());

/** С7, between the Кухня and the Антре, of стоманобетон */
const concrete = () => edit((d) => { d.layout.walls.find((w: any) => w.id === 'w7').material = 'concrete'; });

const state = async (project: string) => (await t.call('get_project', { project })).data[STATE];
const add = async (input: object, project = work): Promise<ToolAnswer> => t.call('add_hole', { project, rev: await state(project), reason: REASON, ...input });
const cables = async (input: object, project = work): Promise<ToolAnswer> => t.call('edit_cables', { project, rev: await state(project), ...input });
const belt = (wall: string, along: number, room: string) => ({ wall, along, room, belt: 'ceiling' });
const stove = (hole: string) => ({ from: 'Табло', to: 'К печка', circuit: 'Печка', section: 6, via: [belt('С2', 3, 'Кухня'), { hole }] });
/** near С2, at a height the пояс comes to */
const inBeam = { in: 'Г1', along: 0.35, height: 2.35 };

/** the points of the last Кабел, each on a wall as [wall, along, height, side] */
async function route(find = (c: any[]) => c.at(-1)): Promise<any[]> {
  const { data } = await get(), r = (v: number) => Math.round(v * 1000) / 1000;
  return find(data.cables).points.map((p: any) => {
    if (p.kind !== 'wall') return p.deviceId ?? p.holeId ?? [p.kind, r(p.x), r(p.y)];
    const w = data.layout.walls.find((x: any) => x.id === p.wallId);
    return [p.wallId, r(p.t * Math.hypot(w.x2 - w.x1, w.y2 - w.y1)), r(p.z), p.side];
  });
}
const around = (pts: any[], id: string) => { const i = pts.indexOf(id); return [pts[i - 1], pts[i + 1]]; };

describe('add_hole', () => {
  it.each([
    { name: 'a Греда', input: inBeam, at: 'Греда Г1, на 0.35 m от началото', x: 7.65, y: 1.5, z: 2.35, host: 'beam' },
    { name: 'a Греда by a point, in the middle of its height', input: { in: 'Г1', at: [6, 1.45] }, at: 'Греда Г1, на 2 m от началото', x: 6, y: 1.5, z: 2.425, host: 'beam' },
    { name: 'a Колона', input: { in: 'К1', height: 2.4 }, at: 'Колона К1', x: 5.4, y: 1.4, z: 2.4, host: 'column' },
    { name: 'a стоманобетонна стена', input: { in: 'С7', along: 2.5, height: 2.4 }, at: 'стоманобетонна стена С7, на 2.5 m от началото', x: 7, y: 3.5, z: 2.4, host: 'wall' },
  ])('makes a разрешен one in $name and says where, how high, how wide and why', async ({ input, at, x, y, z, host }) => {
    await concrete();
    const before = (await get()).data, { data } = await add(input);
    expect(data['нов Отвор']).toMatchObject({ място: at, x, y, 'височина, m': z, 'диаметър, mm': 50, състояние: 'разрешен', причина: REASON });
    expect(data.носимост).toMatch(/не преценява/);
    // nothing else changes: not the rest of the Конструкция, nor anything drawn
    const { holes, seq, ...rest } = (await get()).data, { holes: _, seq: __, ...was } = before;
    expect(holes).toMatchObject([{ id: data['нов Отвор'].id, host, status: 'permitted', reason: REASON, dia: 0.05 }]);
    expect(rest).toEqual(was);
  });

  it('refuses without a reason and has Claude ask the user', async () => {
    for (const reason of [undefined, '', '  ']) {
      const res = await add({ ...inBeam, reason });
      expect(res.refused).toBe(true);
      expect(res.text).toMatch(/попитай потребителя/);
    }
    expect((await get()).data.holes).toEqual([]);
    expect(t.client.getInstructions()).toMatch(/add_hole само по изрична заръка и само с причина.*попитай го/);
  });

  it.each([
    ['a brick wall', { in: 'С2', along: 1 }, /тухла/], ['what is not there', { in: 'Г9', along: 1 }, /Няма/], ['no place', { in: 'Г1' }, /along или at/], ['two places', { ...inBeam, at: [7, 1.5] }, /само едно/],
    ['past the end', { in: 'Г1', along: 3.6 }, /дължина 3,50/], ['over its end', { in: 'Г1', along: 0.01 }, /края/], ['under the Греда', { ...inBeam, height: 2.2 }, /от 2,25 до 2,60/],
    ['half out of the Греда', { ...inBeam, height: 2.26 }, /центърът може да е от 2,275 до 2,575/], ['wider than the Греда', { ...inBeam, diameter: 400 }, /не е целият/],
    ['a point off the Греда', { in: 'Г1', at: [6, 2] }, /не е в Греда Г1/],
  ])('refuses %s', async (_, input, says) => {
    const res = await add(input);
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(says);
    expect((await get()).data.holes).toEqual([]);
  });

  it('refuses one in a врата and one into another Отвор', async () => {
    await concrete();
    await edit((d) => { d.layout.doors = [{ id: 'o1', wallId: 'w7', t: 0.8, w: 0.8, h: 2 }]; });
    expect((await add({ in: 'С7', along: 2.8, height: 1 })).text).toMatch(/врата/);
    expect((await add({ in: 'С7', along: 2.8, height: 2.4 })).refused).toBe(false);
    expect((await add({ in: 'С7', along: 2.82, height: 2.4 })).text).toMatch(/вече има Отвор О1/);
  });

  it('gives with dry_run the id the Отвор gets when it is made', async () => {
    const tried = (await add({ ...inBeam, dry_run: true })).data['нов Отвор'];
    expect((await get()).data.holes).toEqual([]);
    expect((await add(inBeam)).data['нов Отвор']).toEqual(tried);
  });
});

describe('a Кабел through { hole }', () => {
  it('along the wall in the belt goes down to it right at the Греда, also when the next place is on another wall', async () => {
    const { id } = (await add(inBeam)).data['нов Отвор'], res = await cables({ add: [stove(id)] });
    expect(res.data['нови от Проверките']).toEqual({});
    expect(await route()).toEqual([
      'd1', ['w2', 4.3, 2.4, 1], ['w2', 3, 2.4, 1], ['w2', 1.637, 2.4, 1], ['w2', 1.637, 2.35, 1], id, ['w2', 1.363, 2.35, 1], ['w2', 1.363, 2.4, 1],
      ['w2', 0, 2.4, 1], ['w1', 8, 2.4, 1], ['w1', 7.4, 2.4, 1], 'd22',
    ]);
    // and the other way round
    await cables({ add: [{ ...stove(id), from: 'К печка', to: 'Табло', via: [{ hole: 'О1' }, belt('С2', 3, 'Кухня')] }] });
    expect(around(await route(), id)).toEqual([['w2', 1.363, 2.35, 1], ['w2', 1.637, 2.35, 1]]);
  });

  it('on the ceiling comes to the faces of the Греда and of the Колона', async () => {
    const run = { from: 'РК3', to: 'РК2', circuit: 'Контакти', section: 2.5 };
    const column = (await add({ in: 'К1', height: 2.4 })).data['нов Отвор'].id;
    await cables({ add: [{ ...run, via: [{ hole: column }] }] });
    expect(around(await route(), column)).toEqual([['ceiling', 5.562, 1.4], ['ceiling', 5.238, 1.4]]);
    await edit((d) => { d.columns = []; d.cables.pop(); d.holes = []; d.beams = [{ ...d.beams[0], x1: 5.5, y1: 0, x2: 5.5, y2: 3.5 }]; });
    const beam = (await add({ in: 'Г1', along: 1.4 })).data['нов Отвор'].id;
    await cables({ add: [{ ...run, via: [{ hole: beam }] }] });
    expect(around(await route(), beam)).toEqual([['ceiling', 5.637, 1.4], ['ceiling', 5.363, 1.4]]);
  });

  it.each([['along its width', Math.PI / 2], ['across its depth', 0]])('along the wall goes down to it right at a Колона that stands there, %s', async (_, a) => {
    // against С2, which goes up the Plan at x = 8: from 1,85 to 2,15 m along it
    await edit((d) => { d.beams = []; d.columns = [{ id: 'k1', name: 'К1', x: 7.79, y: 2, w: 0.3, d: 0.3, a }]; });
    const { id } = (await add({ in: 'К1', height: 2.35 })).data['нов Отвор'], res = await cables({ add: [stove(id)] });
    expect(res.data['нови от Проверките']).toEqual({});
    const pts = await route(), i = pts.indexOf(id);
    expect(pts.slice(i - 2, i + 3)).toEqual([['w2', 2.162, 2.4, 1], ['w2', 2.162, 2.35, 1], id, ['w2', 1.838, 2.35, 1], ['w2', 1.838, 2.4, 1]]);
  });

  it('goes through two Греди one after the other', async () => {
    await edit((d) => { d.beams.push({ ...d.beams[0], id: 'b2', name: 'Г2', y1: 2.2, y2: 2.2 }); });
    const one = (await add(inBeam)).data['нов Отвор'].id, two = (await add({ ...inBeam, in: 'Г2' })).data['нов Отвор'].id;
    const res = await cables({ add: [{ ...stove(two), via: [belt('С2', 3, 'Кухня'), { hole: two }, { hole: one }] }] });
    expect(res.text).toMatch(/"записано":"да"/);
    const pts = await route();
    expect([around(pts, two), around(pts, one)]).toEqual([[['w2', 2.337, 2.35, 1], ['w2', 2.063, 2.35, 1]], [['w2', 1.637, 2.35, 1], ['w2', 1.363, 2.35, 1]]]);
  });

  it('goes through a стоманобетонна стена, straight from one face to the other', async () => {
    await concrete();
    const { id } = (await add({ in: 'С7', along: 2.5, height: 2.35 })).data['нов Отвор'];
    const res = await cables({ add: [{ ...stove(id), via: [belt('С7', 3, 'Антре'), { hole: id }, belt('С7', 3, 'Кухня'), belt('С2', 3, 'Кухня'), { hole: (await add(inBeam)).data['нов Отвор'].id }] }] });
    expect(res.refused).toBe(false);
    expect(around(await route(), id)).toEqual([['w7', 2.5, 2.35, 1], ['w7', 2.5, 2.35, -1]]);
  });

  it('is kept on a new Трасе of a Кабел that has it: Claude sees the Отвор in the Трасе and in the lists', async () => {
    const { id } = (await add(inBeam)).data['нов Отвор'];
    await cables({ add: [{ ...stove(id), name: 'Нов' }] });
    const seen = (await t.call('get_objects', { project: work, objects: ['Нов'] })).data.обекти[0];
    expect(seen.Трасе).toContainEqual(expect.objectContaining({ Отвор: { id, име: 'О1' } }));
    const listed = (await t.call('get_routing_context', { project: work })).data.Отвори;
    expect(listed).toMatchObject([{ id, в: 'Г1', 'диаметър, mm': 50, състояние: 'разрешен', Кабели: ['Нов'] }]);
    const res = await cables({ change: [{ cable: 'Нов', via: [belt('С2', 2, 'Кухня'), { hole: id }] }] });
    expect(res.data['променени Кабели'][0].Трасе).toContain('Отвор О1');
    expect(around(await route((c) => c.find((x: any) => x.name === 'Нов')), id)).toEqual([['w2', 1.637, 2.35, 1], ['w2', 1.363, 2.35, 1]]);
  });

  it('is refused when the places are on one side of the Греда, and for an Отвор that is not there', async () => {
    const { id } = (await add(inBeam)).data['нов Отвор'];
    const same = await cables({ add: [{ ...stove(id), via: [belt('С2', 3, 'Кухня'), { hole: id }, belt('С2', 2, 'Кухня')] }] });
    expect(same.refused).toBe(true);
    expect(same.text).toMatch(/от двете страни на Отвор О1/);
    expect((await cables({ add: [stove('О9')] })).text).toMatch(/Няма Отвор.*add_hole/);
  });

  it('shows a too full Отвор in the new Предупреждения', async () => {
    const { id } = (await add({ ...inBeam, diameter: 16 })).data['нов Отвор'];
    const res = await cables({ add: [stove(id)] });
    expect(JSON.stringify(res.data['нови от Проверките'].Предупреждения)).toMatch(/К7.*Отвор О1|Отвор О1.*К7/);
  });
});

describe('outside a Работен Вариант', () => {
  it('the Отвор is in the Предложена промяна, and a Кабел can go through it there', async () => {
    const before = await get(home), made = await add(inBeam, home);
    expect(made.data.записано).toMatch(/^не.*Предложена промяна/);
    const { id } = made.data['нов Отвор'], res = await cables({ add: [{ ...stove(id), name: 'Нов' }] }, home);
    expect(res.refused).toBe(false);
    expect(await get(home)).toMatchObject({ data: before.data, rev: before.rev });
    const { data } = await t.api('GET', `/api/projects/${home}/proposal`);
    expect(data.holes).toMatchObject([{ id, status: 'permitted', reason: REASON }]);
    expect(data.cables.at(-1).points).toContainEqual({ kind: 'hole', holeId: id });
    const { status } = await t.app.inject({ method: 'POST', url: `/api/projects/${home}/proposal/apply`, payload: { state: res.data[STATE] } }).then((r) => ({ status: r.statusCode }));
    expect(status).toBe(200);
    expect((await get(home)).data.holes).toMatchObject([{ id }]);
  });
});

it('no other tool changes the Конструкция', async () => {
  const { tools } = await t.client.listTools();
  expect(tools.filter((x) => !x.annotations?.readOnlyHint).map((x) => x.name).sort())
    .toEqual(['add_hole', 'create_variant', 'edit_cables', 'edit_circuits', 'edit_devices', 'edit_lighting', 'versions']);
});
