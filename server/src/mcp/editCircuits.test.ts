// Claude makes Вериги and arranges the Табло: the tree and its rules, the захранване, the Нерешени стойности.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

// the Табло of the sample: Q0 main → F1 ДТЗ → Q1 B10 Осветление, Q2 B16 Контакти, Q3 B32 Печка, Q4 B20 Бойлер
let t: McpTest, work: string;

beforeEach(async () => {
  t = await startMcp();
  const home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  work = (await t.call('create_variant', { project: home, name: 'Опит' })).data.id;
});
afterEach(() => t.close());

/** what is stored; not when it was opened, which reading it changes */
const get = async () => { const { data, rev } = await t.api('GET', `/api/projects/${work}`); return { data, rev }; };
const doc = async () => (await get()).data;
/** the user changes the Project in the app */
async function edit(change: (d: any) => void): Promise<void> {
  const { data, rev: baseRev } = await get();
  change(data);
  await t.api('PUT', `/api/projects/${work}`, { data, baseRev });
}
const ops = async (operations: object[], more: object = {}) => t.call('edit_circuits', { project: work, rev: (await get()).rev, operations, ...more });
const secondPanel = () => edit((d) => { d.devices.push({ id: 'd90', type: 'panel', name: 'Т2', wallId: 'w1', t: 0.1, side: 1, z: 1.5, supplyLength: 9, supplySection: 6 }); });
/** the refusal says each of these, and nothing is written */
async function refused(operations: object[], ...says: RegExp[]): Promise<void> {
  const before = await get(), res = await ops(operations);
  expect(res.refused, res.text).toBe(true);
  for (const s of says) expect(res.text).toMatch(s);
  expect(await get()).toEqual(before);
}
const breaker = async (id: string) => (await doc()).breakers.find((b: any) => b.id === id);

describe('a new Верига', () => {
  const oven = [
    { op: 'add_breaker', as: 'фурна', under: 'F1', kind: 'mcb', In: 16, curve: 'C' },
    { op: 'add_circuit', as: 'в', breaker: '$фурна', name: 'Фурна' },
  ];

  it('is made with its Апарат in one call', async () => {
    const { data, text } = await ops(oven);
    const d = await doc(), b = d.breakers.at(-1), c = d.circuits.at(-1);
    expect(b, text).toMatchObject({ panelId: 'd1', parentId: 'F1', kind: 'mcb', name: 'Q5', In: 16, curve: 'C', poles: '1P+N', width: 1 });
    expect(c).toMatchObject({ breakerId: b.id, name: 'Фурна', kc: null });
    expect(data.означения).toEqual({ $фурна: b.id, $в: c.id });
    expect(data['засегнати Вериги']).toEqual([expect.objectContaining({ id: c.id, име: 'Фурна', ДТЗ: expect.stringContaining('F1'), 'I_B ≤ I_n ≤ I_Z': '0 A ≤ 16 A ✓ (няма Кабели, затова без I_Z)' })]);
  });

  it('can be named to edit_cables after that', async () => {
    await ops(oven);
    const res = await t.call('edit_cables', { project: work, rev: (await get()).rev, add: [{ from: 'Табло', to: 'РК1', circuit: 'Фурна', section: 2.5 }] });
    expect(res.refused, res.text).toBe(false);
  });

  it('answers a dry run the same without writing', async () => {
    const before = await get(), dry = (await ops(oven, { dry_run: true })).data;
    expect(await get()).toEqual(before);
    const real = (await ops(oven)).data;
    for (const key of ['означения', 'Апарати', 'засегнати Вериги', 'Табла']) expect(dry[key]).toEqual(real[key]);
  });

  it('is refused with all the rest when one operation cannot be done, which is named', async () => {
    await refused([...oven, { op: 'add_circuit', breaker: 'F1' }], /3 \(add_circuit\)/, /автомат или RCBO/, /Нищо не е записано/);
  });
});

describe('the tree of the Табло', () => {
  it.each([
    { name: 'an Апарат under an автомат', op: { op: 'add_breaker', under: 'Q1', kind: 'mcb', In: 10 }, says: /главен прекъсвач или ДТЗ/ },
    { name: 'a second Верига on an автомат', op: { op: 'add_circuit', breaker: 'Q1' }, says: /вече има Верига/ },
    { name: 'an Апарат into its own branch', op: { op: 'move', object: 'Q0', under: 'F1' }, says: /собствения си клон/ },
    { name: 'a Верига onto a ДТЗ', op: { op: 'move', object: 'Печка', under: 'F1' }, says: /автомат или RCBO/ },
    { name: 'a kind that cannot hold what is under it', op: { op: 'change_breaker', breaker: 'F1', kind: 'mcb' }, says: /не може да държи/ },
    { name: 'I_Δn on an автомат', op: { op: 'change_breaker', breaker: 'Q1', idn: 30 }, says: /няма I_Δn/ },
    { name: 'an Апарат without I_n', op: { op: 'add_breaker', under: 'F1', kind: 'mcb' }, says: /подай In/ },
    { name: 'a name taken in the Табло', op: { op: 'change_breaker', breaker: 'Q1', name: 'Q2' }, says: /вече има Апарат/ },
    { name: 'a label nobody gave', op: { op: 'add_circuit', breaker: '$няма' }, says: /означение/ },
    { name: 'an object that is not there', op: { op: 'remove', object: 'Q99' }, says: /Няма/ },
  ])('refuses $name', async ({ op, says }) => { await refused([op], says); });

  it('takes a new ДТЗ, and moves Апарати and a Верига under what was made', async () => {
    const { data, text } = await ops([
      { op: 'add_breaker', as: 'дтз', under: 'Q0', kind: 'rcd', In: 40, idn: 100, delay: 'S', rcd_type: 'AC' },
      { op: 'move', object: 'Q3', under: '$дтз' },
      { op: 'add_breaker', as: 'нов', under: '$дтз', kind: 'rcbo', In: 20 },
      { op: 'move', object: 'Бойлер', under: '$нов' },
      { op: 'move', object: 'Q4', under: 'Табло' },
    ]);
    const d = await doc(), [rcd, rcbo] = d.breakers.slice(-2);
    expect(rcd, text).toMatchObject({ name: 'F2', kind: 'rcd', idn: 100, rcdDelay: 'S', rcdType: 'AC', width: 2 });
    expect((await breaker('Q3')).parentId).toBe(rcd.id);
    expect((await breaker('Q4')).parentId).toBeNull();
    expect(d.circuits.find((c: any) => c.id === 'V4').breakerId).toBe(rcbo.id);
    expect(data['засегнати Вериги'].map((c: any) => c.id)).toEqual(['V3', 'V4']);
  });

  it('refuses to move an Апарат to another Табло', async () => {
    await secondPanel();
    await refused([{ op: 'move', object: 'Q3', under: 'Т2' }], /своето Табло/);
  });

  it('changes the values of an Апарат and shows I_B ≤ I_n ≤ I_Z of its Верига', async () => {
    const { data } = await ops([{ op: 'change_breaker', breaker: 'Q1', In: 63, name: 'QO', poles: '2P', width: 2 }, { op: 'change_circuit', circuit: 'Осветление', name: 'Лампи', kc: 0.5 }]);
    expect(await breaker('Q1')).toMatchObject({ In: 63, name: 'QO', poles: '2P', width: 2 });
    expect((await doc()).circuits[0]).toMatchObject({ name: 'Лампи', kc: 0.5 });
    expect(data['засегнати Вериги']).toHaveLength(1);
    expect(data['засегнати Вериги'][0]['I_B ≤ I_n ≤ I_Z']).toMatch(/≤ 63 A ≤ .*✗ I_n 63 A > I_Z/);
  });
});

describe('deleting', () => {
  it('a Верига leaves its Кабели without one and lists them', async () => {
    const own = (await doc()).cables.filter((c: any) => c.circuitId === 'V2').map((c: any) => c.id);
    const { data } = await ops([{ op: 'remove', object: 'Контакти' }]);
    const d = await doc();
    expect(own.length).toBeGreaterThan(0);
    expect(d.circuits.map((c: any) => c.id)).toEqual(['V1', 'V3', 'V4']);
    expect(d.cables.filter((c: any) => c.circuitId === null).map((c: any) => c.id)).toEqual(own);
    expect(data['останали без Верига Кабели'].map((c: any) => c.id)).toEqual(own);
    expect(data.изтрити).toMatchObject([{ id: 'V2', вид: 'Верига' }]);
  });

  it('an Апарат takes all under it, and the Табло it fed becomes a Входно Табло', async () => {
    await secondPanel();
    await ops([{ op: 'set_panel', panel: 'Т2', feed: 'Печка' }]);
    const { data } = await ops([{ op: 'remove', object: 'F1' }]);
    const d = await doc();
    expect([d.breakers.map((b: any) => b.id), d.circuits]).toEqual([['Q0'], []]);
    expect(d.devices.find((x: any) => x.id === 'd90')).not.toHaveProperty('feed');
    expect(data.изтрити).toHaveLength(9);
    expect(data.Табла.find((x: any) => x.id === 'd90').захранване).toMatch(/Входно Табло/);
  });
});

describe('set_panel', () => {
  const panel = async (id = 'd1') => (await doc()).devices.find((d: any) => d.id === id);

  it('chooses the Корпус, or leaves it automatic, and says when the Апарати do not fit', async () => {
    const small = await ops([{ op: 'set_panel', panel: 'Табло', enclosure: { rows: 1, modules: 4 } }]);
    expect((await panel()).enclosure).toEqual({ count: 1, rows: 1, modules: 4 });
    expect(small.data.Табла[0]).toMatchObject({ Корпус: 'Корпус 1×4', 'не се побират, стига': expect.arrayContaining([expect.stringMatching(/Корпус/)]) });
    await ops([{ op: 'set_panel', panel: 'Табло', enclosure: 'auto' }]);
    expect(await panel()).not.toHaveProperty('enclosure');
  });

  it('feeds a подтабло from a Верига made in the same call, without its захранващ кабел', async () => {
    await secondPanel();
    const { data, text } = await ops([
      { op: 'add_breaker', as: 'а', under: 'Q0', kind: 'mcb', In: 32 }, { op: 'add_circuit', as: 'в', breaker: '$а', name: 'Към Т2' },
      { op: 'set_panel', panel: 'Т2', feed: '$в' },
    ]);
    const t2 = await panel('d90');
    expect(t2.feed, text).toBe((await doc()).circuits.at(-1).id);
    expect(t2).not.toHaveProperty('supplyLength');
    expect(data.Табла.find((x: any) => x.id === 'd90').захранване).toMatch(/Към Т2/);
    await refused([{ op: 'set_panel', panel: 'Т2', supply_length: 5 }], /подтабло/);
    await ops([{ op: 'set_panel', panel: 'Т2', feed: null, supply_length: 5, supply_section: 10 }]);
    expect(await panel('d90')).toMatchObject({ supplyLength: 5, supplySection: 10 });
    expect(await panel('d90')).not.toHaveProperty('feed');
  });

  it('refuses a cycle in the feeding', async () => {
    await secondPanel();
    await refused([{ op: 'set_panel', panel: 'Табло', feed: 'Печка' }], /цикъл/);
    await refused([
      { op: 'set_panel', panel: 'Т2', feed: 'Печка' },
      { op: 'add_breaker', as: 'а', under: 'Т2', kind: 'mcb', In: 10 }, { op: 'add_circuit', as: 'в', breaker: '$а' },
      { op: 'set_panel', panel: 'Табло', feed: '$в' },
    ], /4 \(set_panel\)/, /цикъл/);
  });
});

describe('a Нерешена стойност of an Апарат', () => {
  it('is left with its possibilities and note, and is resolved by a value', async () => {
    const left = await ops([{ op: 'change_breaker', breaker: 'Q2', In: { options: [16, 20], note: 'според фурната' }, curve: { options: [] } }]);
    expect(await breaker('Q2')).toMatchObject({ In: 16, unresolved: { In: { options: [16, 20], note: 'според фурната' }, curve: { options: [], note: '' } } });
    expect(left.data['засегнати Вериги'][0]['I_B ≤ I_n ≤ I_Z']).toMatch(/16 A \| 20 A/);
    expect(left.data['нови от Проверките']['Нерешени стойности']).toHaveLength(2);
    await ops([{ op: 'change_breaker', breaker: 'Q2', In: 20, curve: 'C' }]);
    const b = await breaker('Q2');
    expect(b).toMatchObject({ In: 20, curve: 'C' });
    expect(b).not.toHaveProperty('unresolved');
  });

  it('can be left on a new Апарат', async () => {
    await ops([{ op: 'add_breaker', under: 'F1', kind: 'rcbo', In: { options: [10, 13] }, idn: { options: [10, 30] } }]);
    expect((await doc()).breakers.at(-1)).toMatchObject({ In: 10, idn: 10, unresolved: { In: { options: [10, 13] }, idn: { options: [10, 30] } } });
  });
});
