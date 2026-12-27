// Claude changes and deletes Кабели that are there, in one call with the new ones.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, work: string;
beforeEach(async () => {
  t = await startMcp();
  const home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  work = (await t.call('create_variant', { project: home, name: 'Опит' })).data.id;
});
afterEach(() => t.close());

const get = () => t.api('GET', `/api/projects/${work}`);
const stored = async () => { const { data, rev } = await get(); return { data, rev }; };
const cable = async (id: string) => (await get()).data.cables.find((c: any) => c.id === id);
/** the user changes the Project in the app */
async function edit(change: (doc: any) => void): Promise<void> {
  const { data, rev: baseRev } = await get();
  change(data);
  await t.api('PUT', `/api/projects/${work}`, { data, baseRev });
}
const call = async (args: object) => t.call('edit_cables', { project: work, rev: (await get()).rev, ...args });
const belt = (wall: string, along: number, at = 'ceiling') => ({ wall, along, side: 1, belt: at });
/** from the ceiling to the floor with nothing between */
const AIR = [{ ceiling: [7, 5] }, { floor: [7, 5] }];
const stove = { from: 'Табло', to: 'К печка', circuit: 'Печка', section: 6 };
/** draws a Кабел to the печка round the corner of С2 and С1 and gives its id */
const drawn = async (more: object = {}) => (await call({ add: [{ ...stove, name: 'Мой', via: [belt('С2', 3)], ...more }] })).data['добавени Кабели'][0].id as string;
const keys = (data: any, g: string) => Object.values(data[g] as Record<string, any[]>).flatMap((r) => r.map((x) => x.ключ));

describe('a changed Кабел', () => {
  it('keeps its id, name, place in the list and everything that is not named', async () => {
    await edit((d) => { Object.assign(d.cables.find((c: any) => c.id === 'c15'), { kind: 'NYM', outerDia: 11 }); });
    const before = (await get()).data;
    const { data } = await call({ change: [{ cable: 'Каб 13', circuit: 'Бойлер', cores: 5 }] });
    const after = (await get()).data, was = before.cables.find((c: any) => c.id === 'c15');
    expect(after.cables).toEqual(before.cables.map((c: any) => (c.id === 'c15' ? { ...was, circuitId: 'V4', cores: 5 } : c)));
    expect(data['променени Кабели']).toMatchObject([{ id: 'c15', име: 'Каб 13', Верига: 'Бойлер', 'разлика, m': 0 }]);
  });

  it('is left without a Верига with null', async () => {
    await call({ change: [{ cable: 'c15', circuit: null }] });
    expect((await cable('c15')).circuitId).toBeNull();
  });

  it('takes the colour of its new сечение, unless the colour was set by hand', async () => {
    await edit((d) => { d.cables.find((c: any) => c.id === 'c16').color = '#123456'; });
    await call({ change: [{ cable: 'c15', section: 4 }, { cable: 'c16', section: 4 }] });
    expect([(await cable('c15')).color, (await cable('c16')).color]).toEqual(['#8e44c9', '#123456']);
  });

  it('is laid elsewhere along its whole length, and a Пробив and the диаметър of the гофре stay', async () => {
    const id = await drawn();
    await edit((d) => { const c = d.cables.find((x: any) => x.id === id); c.segments[1] = { place: 'plaster', conduit: true, conduitDia: 20, drill: { w7: 30 } }; });
    await call({ change: [{ cable: id, place: 'surface' }] });
    const { segments } = await cable(id);
    expect(segments.every((s: any) => s.place === 'surface' && s.conduit)).toBe(true);
    expect(segments[1]).toMatchObject({ conduitDia: 20, drill: { w7: 30 } });
  });

  it('goes along a new Трасе between the same devices, and the answer tells the difference in length', async () => {
    const id = await drawn();
    const { data } = await call({ change: [{ cable: 'Мой', via: [belt('С2', 3, 'floor')] }] });
    const c = await cable(id);
    expect([c.name, c.points[0].deviceId, c.points.at(-1).deviceId]).toEqual(['Мой', 'd1', 'd22']);
    expect(c.points.filter((p: any) => p.kind === 'wall').every((p: any) => Math.abs(p.z - 0.2) < 1e-9)).toBe(true);
    expect(c.segments).toHaveLength(c.points.length - 1);
    // the stretch along the walls is the same 4,9; 0,9 up and 2,1 down became 1,3 down and 0,1 up
    expect(data['променени Кабели'][0]).toMatchObject({ 'дължина, m': 6.3, 'беше, m': 7.9, 'разлика, m': -1.6 });
    expect(data['променени Кабели'][0].Трасе.length).toBe(c.points.length);
    expect(data['разлика в дължината, m']).toBe(-1.6);
  });

  it('ends at another device', async () => {
    const id = await drawn();
    expect((await call({ change: [{ cable: id, to: 'РК1', via: [] }] })).refused).toBe(false);
    expect((await cable(id)).points.at(-1)).toEqual({ kind: 'device', deviceId: 'd2' });
  });

  it('keeps each Участък that stays, and a new one is laid as the one it replaces, without its Пробив', async () => {
    const id = await drawn();
    // d1 ↑ С2 at 4,3 → 3 → 0 | С1 at 8 → 7,4 ↓ d22
    await edit((d) => {
      const c = d.cables.find((x: any) => x.id === id);
      c.segments = c.segments.map((_: any, i: number) => ({ place: i < 2 ? 'surface' : 'plaster', conduit: i >= 2, conduitDia: 16, drill: { w7: 30 + i } }));
    });
    const before = await cable(id);
    // the same start, then down С2 to the пояс over the floor
    await call({ change: [{ cable: id, via: [belt('С2', 3), belt('С2', 1, 'floor')] }] });
    const after = await cable(id);
    expect(after.points.slice(0, 3)).toEqual(before.points.slice(0, 3));
    expect(after.segments.slice(0, 2)).toEqual(before.segments.slice(0, 2));
    expect(after.segments.slice(2).every((s: any) => s.place === 'plaster' && s.conduit && s.conduitDia === 16 && !s.drill)).toBe(true);
  });

  it('keeps a Прието отклонение while its Проверка fails and loses it once it passes', async () => {
    const id = await drawn({ via: [{ wall: 'С2', along: 3, height: 1.2, side: 1 }] });
    await edit((d) => { d.accepted = [{ check: 'Т2', objectId: id, reason: 'така е' }]; });
    await call({ change: [{ cable: id, cores: 5 }] });
    expect((await get()).data.accepted).toHaveLength(1);
    const { data } = await call({ change: [{ cable: id, via: [belt('С2', 3)] }] });
    expect((await get()).data.accepted).toEqual([]);
    expect(keys(data, 'отпаднали от Проверките')).toContain(`Т2:${id}`);
  });

  it('keeps a Нерешена стойност until that value is given', async () => {
    const unresolved = { section: { options: [2.5, 4], note: 'според фурната' }, cores: { options: [3, 5], note: '' } };
    await edit((d) => { d.cables.find((c: any) => c.id === 'c15').unresolved = unresolved; });
    await call({ change: [{ cable: 'c15', circuit: 'Бойлер' }] });
    expect((await cable('c15')).unresolved).toEqual(unresolved);
    const { data } = await call({ change: [{ cable: 'c15', section: 4 }] });
    expect(await cable('c15')).toMatchObject({ section: 4, color: '#8e44c9', unresolved: { cores: unresolved.cores } });
    expect(keys(data, 'отпаднали от Проверките')).toContain('нерешено:c15:section');
    await call({ change: [{ cable: 'c15', cores: 3 }] });
    expect(await cable('c15')).not.toHaveProperty('unresolved');
  });

  it.each([
    [{ cable: 'Каб 99', cores: 5 }, /Каб 99/], [{ cable: 'c15' }, /какво/], [{ cable: 'c15', to: 'РК1' }, /via/],
    [{ cable: 'c15', circuit: 'Няма' }, /Верига/], [{ cable: 'c15', section: 3 }, /Сечението/], [{ cable: 'c15', name: 'Друг' }, /./],
    [{ cable: 'c15', from: 'К печка', to: 'К печка', via: [] }, /едно и също/],
    [{ cable: 'c15', via: AIR }, /не лежи на/], [{ cable: 'c15', via: [{ ceiling: [12, 2] }] }, /извън стените/],
  ])('is refused with %j', async (change, says) => {
    const before = await stored(), res = await call({ change: [change] });
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(says);
    expect(await stored()).toEqual(before);
  });
});

describe('a deleted Кабел', () => {
  it('goes with its Приети отклонения and Нерешени стойности, and the answer names it', async () => {
    const id = await drawn({ via: [{ wall: 'С2', along: 3, height: 1.2, side: 1 }] });
    await edit((d) => {
      d.accepted = [{ check: 'Т2', objectId: id, reason: 'така е' }];
      d.cables.find((c: any) => c.id === id).unresolved = { cores: { options: [3, 5], note: '' } };
    });
    const before = (await get()).data;
    const { data } = await call({ remove: ['Мой'] });
    const after = (await get()).data;
    expect(after.cables).toEqual(before.cables.filter((c: any) => c.id !== id));
    expect(after.accepted).toEqual([]);
    expect(data['изтрити Кабели']).toMatchObject([{ id, име: 'Мой', от: 'Табло', до: 'К печка' }]);
    expect(keys(data, 'отпаднали от Проверките')).toEqual(expect.arrayContaining([`Т2:${id}`, `нерешено:${id}:cores`]));
    expect(data['разлика в дължината, m']).toBe(-data['изтрити Кабели'][0]['дължина, m']);
  });

  it('does not leave its id, nor what was accepted for it, to a new one', async () => {
    await edit((d) => { d.accepted = [{ check: 'Т2', objectId: 'c5', reason: 'старо' }]; });
    const { data } = await call({ remove: ['c5'], add: [{ ...stove, via: [{ wall: 'С2', along: 3, height: 1.2, side: 1 }] }] });
    expect(data['добавени Кабели'][0].id).not.toBe('c5');
    expect((await get()).data.accepted).toEqual([]);
  });
});

describe('add, change and remove in one call', () => {
  it('are written together, and a new Кабел may take the name of a deleted one', async () => {
    const id = await drawn(), before = await get();
    const { data } = await call({ remove: ['Мой'], change: [{ cable: 'c15', cores: 5 }], add: [{ ...stove, name: 'Мой', via: [belt('С2', 2)] }] });
    const after = await get();
    expect(after.rev).toBe(before.rev + 1);
    expect(after.data.cables.filter((c: any) => c.name === 'Мой').map((c: any) => c.id)).not.toContain(id);
    expect(after.data.cables).toHaveLength(before.data.cables.length);
    expect((await cable('c15')).cores).toBe(5);
    expect(Object.keys(data)).toEqual(expect.arrayContaining(['изтрити Кабели', 'променени Кабели', 'добавени Кабели']));
  });

  it('are all refused for one that cannot be, each named', async () => {
    const before = await stored();
    const res = await call({
      remove: ['c5', 'Няма такъв'], change: [{ cable: 'c15', cores: 5 }, { cable: 'Каб 99', cores: 5 }, { cable: 'c16', via: AIR }], add: [{ ...stove, to: 'К99' }],
    });
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(/Няма такъв[\s\S]*Промяна 2[\s\S]*Промяна 3\. Каб 14[\s\S]*К99/);
    expect(res.text).not.toMatch(/Каб 13/);
    expect(await stored()).toEqual(before);
  });

  it('refuse a Кабел named twice, and a call with nothing in it', async () => {
    for (const args of [{ remove: ['c5'], change: [{ cable: 'c5', cores: 5 }] }, { remove: ['c5', 'c5'] }]) expect((await call(args)).text).toMatch(/повече от веднъж/);
    expect((await call({})).refused).toBe(true);
  });

  it('answer a dry run without writing', async () => {
    const before = await stored();
    const { data } = await call({ remove: ['c5'], change: [{ cable: 'c15', cores: 5 }], dry_run: true });
    expect(data).toMatchObject({ записано: 'не, само проба', 'изтрити Кабели': [{ id: 'c5' }], 'променени Кабели': [{ id: 'c15' }] });
    expect(await stored()).toEqual(before);
  });
});
