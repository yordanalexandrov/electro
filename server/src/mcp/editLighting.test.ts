// Claude links Клавиши with lamps and Изводи: the Осветителни групи it makes, changes and deletes.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, home: string, work: string;
// The sample flat: one lamp and one Клавиш for each of Дневна (d7, d11), Спалня (d9, d12), Кухня (d8, d13);
// „Кл антре“ (d14) has 2 Клавиша, 1 for Антре (d6) and 2 for Баня (d10).
beforeEach(async () => {
  t = await startMcp();
  home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  work = (await t.call('create_variant', { project: home, name: 'Опит' })).data.id;
});
afterEach(() => t.close());

const get = (id = work) => t.api('GET', `/api/projects/${id}`);
const rev = async () => (await get()).rev as number;
async function edit(change: (doc: any) => void): Promise<void> {
  const { data, rev: baseRev } = await get();
  change(data);
  await t.api('PUT', `/api/projects/${work}`, { data, baseRev });
}
const light = async (what: object) => t.call('edit_lighting', { project: work, rev: await rev(), ...what });
const device = (doc: any, id: string) => doc.devices.find((d: any) => d.id === id);
/** the групи of the Клавиши of a Рамка as stored, Модул by Модул */
const keyGroups = (doc: any, id: string) => device(doc, id).modules.map((m: any) => m.keys?.map((k: any) => k.group));
const key = (frame: string, n?: number) => ({ frame, ...(n === undefined ? {} : { key: n }) });

describe('edit_lighting', () => {
  it('lights a lamp from both ends: a second Клавиш makes the група девиаторна, and says why', async () => {
    const { data } = await light({ change: [{ group: 'Антре', add_keys: [key('d11')] }] });
    const [g] = data['променени групи'].filter((x: any) => x.id === 'G4');
    expect(g.Клавиши).toEqual([{ id: 'd11', име: expect.any(String), Клавиш: 1 }, { id: 'd14', име: 'Кл антре', Клавиш: 1 }]);
    expect(g.Управление).toMatchObject({ резултат: '2 девиатора' });
    expect(g.Управление.сметка).toMatch(/^2 места \(.*Кл антре\) → 2 девиатора$/);
    // the same as get_objects explains
    const { data: read } = await t.call('get_objects', { project: work, objects: ['G4'], explain: true });
    expect(read.обекти[0].Обяснения).toEqual([g.Управление]);
    expect(data.преместени).toEqual([expect.stringMatching(/Клавиш 1.*Група Дневна.*Група Антре/)]);
    // the lamp of Дневна is left with no Клавиш: Л5
    expect(JSON.stringify(data['нови от Проверките'])).toContain('Л5');
    expect(keyGroups((await get()).data, 'd11')).toEqual([['G4']]);
  });

  it.each([
    { keys: [key('d11')], says: 'обикновен ключ' },
    { keys: [key('d14', 2)], says: 'сериен ключ' },
    { keys: [key('d11'), key('d12')], says: '2 девиатора' },
    { keys: [key('d11'), key('d12'), key('d13')], says: '2 девиатора, 1 кръстат' },
  ])('makes a група that is „$says“', async ({ keys, says }) => {
    const { data } = await light({ add: [{ name: 'Нова', keys, members: ['Л дневна'] }] });
    const [g] = data['добавени групи'];
    expect(g).toMatchObject({ име: 'Група Нова', членове: [{ id: 'd7' }], Управление: { резултат: says } });
    expect(g.Клавиши).toHaveLength(keys.length);
    const { data: doc } = await get();
    expect(doc.groups.find((x: any) => x.id === g.id)).toMatchObject({ name: 'Нова', color: expect.any(String) });
    expect(device(doc, 'd7').group).toBe(g.id);
  });

  it('takes an Извод за кабел as a member and gives the next name without one', async () => {
    await edit((d) => { d.devices.push({ id: 'i1', type: 'outlet', name: 'И вентилатор', wallId: 'w1', t: 0.9, side: 1, z: 2.2 }); });
    const { data } = await light({ add: [{ keys: [key('Кл антре', 2)], members: ['И вентилатор', 'Л баня'] }] });
    expect(data['добавени групи'][0]).toMatchObject({ име: 'Група 6' });
    expect(data['добавени групи'][0].членове.map((x: any) => x.id).sort()).toEqual(['d10', 'i1']);
  });

  it('drops a група left with nothing and keeps one that still has a lamp or a Клавиш, as the app does', async () => {
    const { data } = await light({ change: [{ group: 'G1', remove_keys: [key('d11')], remove_members: ['d7'] }, { group: 'G2', remove_members: ['d9'] }] });
    expect(data['отпаднали празни групи']).toEqual([{ id: 'G1', име: 'Група Дневна' }]);
    const { data: doc } = await get();
    expect(doc.groups.map((g: any) => g.id)).toEqual(['G2', 'G3', 'G4', 'G5']);
    expect([device(doc, 'd7').group, device(doc, 'd9').group, keyGroups(doc, 'd12')]).toEqual([null, null, [['G2']]]);
  });

  it('renames and deletes: the lamps and Клавиши of a deleted група are in none, and its name is free', async () => {
    const { data } = await light({ remove: ['Група Баня'], change: [{ group: 'G4', name: 'Баня' }] });
    expect(data['изтрити групи']).toEqual([{ id: 'G5', име: 'Група Баня' }]);
    expect(data['променени групи']).toMatchObject([{ id: 'G4', име: 'Група Баня' }]);
    const { data: doc } = await get();
    expect([keyGroups(doc, 'd14'), device(doc, 'd10').group]).toEqual([[['G4', null]], null]);
  });

  it('counts the Клавиши over the whole Рамка, the same in every answer', async () => {
    await edit((d) => { const f = device(d, 'd14'); f.slots = 2; f.modules = [{ kind: 'switch', keys: [{ group: 'G4' }, { group: 'G5' }] }, { kind: 'switch', keys: [{ group: null }] }]; });
    const shown = [{ Клавиш: 1, 'Осветителна група': { id: 'G4', име: 'Група Антре' } }, { Клавиш: 2, 'Осветителна група': { id: 'G5', име: 'Група Баня' } }, { Клавиш: 3, 'Осветителна група': null }];
    const project = (await t.call('get_project', { project: work })).data;
    expect(project.устройства.find((d: any) => d.id === 'd14').Клавиши).toEqual(shown);
    expect(project['Осветителни групи'].find((g: any) => g.id === 'G5')).toMatchObject({ Клавиши: [{ id: 'd14', Клавиш: 2 }], управление: 'сериен ключ' });
    const { data } = await t.call('get_objects', { project: work, objects: ['d14'] });
    expect(data.обекти[0].Модули.flatMap((m: any) => m.Клавиши)).toEqual(shown);
    await light({ change: [{ group: 'G1', add_keys: [key('d14', 3)] }] });
    expect(keyGroups((await get()).data, 'd14')).toEqual([['G4', 'G5'], ['G1']]);
  });

  it.each([
    { name: 'a двуклавишен ключ with no number', what: { change: [{ group: 'G1', add_keys: [key('Кл антре')] }] }, says: [/2 Клавиша/, /Група Антре/, /Група Баня/] },
    { name: 'a Клавиш that is not there', what: { change: [{ group: 'G1', add_keys: [key('d14', 3)] }] }, says: [/няма Клавиш 3/] },
    { name: 'a Рамка without a ключ', what: { change: [{ group: 'G1', add_keys: [key('К кухня 1')] }] }, says: [/няма Клавиши/] },
    { name: 'a lamp as a Рамка', what: { change: [{ group: 'G1', add_keys: [key('Л баня')] }] }, says: [/не е Рамка/] },
    { name: 'a member that is not a lamp or an Извод', what: { change: [{ group: 'G1', add_members: ['Табло'] }] }, says: [/не е Лампа или Извод/] },
    { name: 'taking out what is not in the група', what: { change: [{ group: 'G1', remove_members: ['Л баня'] }] }, says: [/не е в Група Дневна/, /Група Баня/] },
    { name: 'a група with nothing in it', what: { add: [{ name: 'Празна' }] }, says: [/поне един/] },
    { name: 'a taken name', what: { add: [{ name: 'Група баня', members: ['d7'] }] }, says: [/вече има/] },
    { name: 'one Клавиш in two групи', what: { change: [{ group: 'G1', add_keys: [key('d12')] }, { group: 'G3', add_keys: [key('Кл спалня', 1)] }] }, says: [/два пъти/] },
    { name: 'a група both changed and deleted', what: { change: [{ group: 'G1', name: 'Хол' }], remove: ['Дневна'] }, says: [/два пъти/] },
    { name: 'an unknown група', what: { remove: ['Мазе'] }, says: [/Осветителна група/] },
    { name: 'nothing to do', what: {}, says: [/какво/] },
    { name: 'a change with nothing in it', what: { change: [{ group: 'G1' }] }, says: [/какво/] },
  ])('refuses $name', async ({ what, says }) => {
    const res = await light(what);
    expect(res.refused).toBe(true);
    for (const s of says) expect(res.text).toMatch(s);
    expect(await rev()).toBe(1);
  });

  it('writes all or nothing, and lists every refused part', async () => {
    const res = await light({ add: [{ name: 'Добра', keys: [key('d11')], members: ['d7'] }], change: [{ group: 'G2', add_members: ['няма'] }], remove: ['Мазе'] });
    expect(res.refused).toBe(true);
    for (const s of ['Нищо не е записано', 'няма', 'Мазе']) expect(res.text).toContain(s);
    expect((await get()).data.groups).toHaveLength(5);
  });

  it('follows the rules of every change: a dry run, a stale state, no permission', async () => {
    const add = [{ name: 'Нова', members: ['d7'] }];
    const dry = await light({ add, dry_run: true });
    expect(dry.data).toMatchObject({ записано: 'не, само проба', 'добавени групи': [{ име: 'Група Нова' }] });
    expect(await rev()).toBe(1);
    const old = await rev();
    const wet = await light({ add });
    expect(wet.data['добавени групи']).toEqual(dry.data['добавени групи']);
    expect((await t.call('edit_lighting', { project: work, rev: old, add })).refused).toBe(true);
    expect((await t.call('edit_lighting', { project: home, rev: (await get(home)).rev, add })).data.записано).toMatch(/^не.*Предложена промяна/);
    expect((await get(home)).data.groups).toHaveLength(5);
  });
});
