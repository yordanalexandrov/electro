import type { Project } from '@electro/shared';
import { checkReport, type CheckRow } from '@electro/shared/validate.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, id: string, P: Project;
beforeEach(async () => {
  t = await startMcp();
  id = (await t.api('POST', '/api/projects', { name: 'Пример', from: 'sample' })).id;
  // the kitchen has 2 of the 7 contacts Р4 wants, the баня no изравняване (Б6)
  await edit((doc) => {
    doc.layout.rooms = [
      { id: 'r1', name: 'Кухня', kind: 'kitchen', pts: [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]] },
      { id: 'r2', name: 'Баня', kind: 'bathroom', pts: [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]] },
    ];
  });
});
afterEach(() => t.close());

/** Changes the Project as the browser does; `P` is then what is stored. */
async function edit(change: (doc: any) => void): Promise<void> {
  const { data, rev } = await t.api('GET', `/api/projects/${id}`);
  change(data);
  await t.api('PUT', `/api/projects/${id}`, { data, baseRev: rev });
  P = (await t.api('GET', `/api/projects/${id}`)).data;
}
const run = async (more: object = {}) => (await t.call('run_checks', { project: id, ...more })).data;
const GROUPS = ['Грешки', 'Предупреждения', 'Приети отклонения'] as const;
/** every row as „Проверка object value“ */
const said = (rows: any[]) => rows.map((x) => [x.проверка, x.обект?.id ?? null, x.стойност ?? null]);
const rowsOf = (rows: CheckRow[]) => rows.map((x) => [x.check.id, x.sel?.id ?? null, x.detail ?? null]);

describe('run_checks', () => {
  it('gives the Грешки, the Предупреждения, the Приети отклонения and the Нерешени стойности the app shows', async () => {
    await edit((doc) => {
      doc.accepted = [{ check: 'Б6', objectId: 'r2', reason: 'няма метални части' }];
      doc.breakers.find((b: any) => b.id === 'Q4').unresolved = { In: { options: [16, 32], note: 'според бойлера' } };
    });
    const data = await run(), r = checkReport(P);
    expect(said(data.Грешки)).toEqual(rowsOf(r.errors));
    expect(said(data.Предупреждения)).toEqual(rowsOf(r.warnings));
    expect(data['Приети отклонения']).toEqual([expect.objectContaining({ проверка: 'Б6', обект: { id: 'r2', вид: 'Стая', име: 'Стая Баня' }, причина: 'няма метални части', ниво: 'Грешка' })]);
    // I_n 32 A is over the 30 A of 3×4 mm² in a тръба
    expect(data.Предупреждения).toContainEqual(expect.objectContaining({ проверка: 'В2', 'не минава само с': ['B32'] }));
    expect(data['Нерешени стойности']).toEqual([expect.objectContaining({ обект: { id: 'Q4', вид: 'Апарат', име: 'Апарат Q4' }, стойност: 'нерешено I_n: B16 | B32', бележка: 'според бойлера' })]);
    expect(data.брой).toEqual({ Грешки: r.errors.length, Предупреждения: r.warnings.length, 'Приети отклонения': 1, 'Нерешени стойности': 1 });
    expect(data['знак за състоянието (rev)']).toBe((await t.api('GET', `/api/projects/${id}`)).rev);
  });

  it('explains each Проверка that has a row once: why, how to put it right and the source', async () => {
    const data = await run();
    const used = new Set(GROUPS.flatMap((g) => data[g].map((x: any) => x.проверка)));
    expect(new Set(Object.keys(data.Проверки))).toEqual(used);
    expect(data.Проверки.Б6).toMatchObject({ заглавие: 'Баня без допълнително изравняване на потенциалите', източник: expect.stringContaining('чл. 1805') });
    expect(data.Проверки.Б6.защо).not.toBe('');
    expect(data.Проверки.Б6['как да се поправи']).not.toBe('');
  });

  it('says which Предупреждения are turned off, so their absence is not taken for a pass', async () => {
    await edit((doc) => { doc.settings.disabledWarnings = ['В10а']; });
    const data = await run();
    expect(data.Предупреждения.map((x: any) => x.проверка)).not.toContain('В10а');
    expect(data['изключени Предупреждения']).toEqual(['В10а']);
  });

  it('tells only of a Стая, a Верига or a Кабел when asked', async () => {
    // too thin for a контактна Верига (В1), from РК3 to К кухня 1
    await edit((doc) => { doc.cables.find((c: any) => c.id === 'c15').section = 1.5; });
    const has = (data: any, id: string) => GROUPS.some((g) => data[g].some((x: any) => x.обект?.id === id));

    const kitchen = await run({ room: 'Кухня' });
    expect(said(kitchen.Грешки)).toContainEqual(['Р4', 'r1', expect.any(String)]);
    expect(has(kitchen, 'c15')).toBe(true);
    expect(has(kitchen, 'r2')).toBe(false);
    const bath = await run({ room: 'Баня' });
    expect(said(bath.Грешки)).toEqual([['Б6', 'r2', null]]);

    const circuit = await run({ circuit: 'Печка' });
    expect(circuit.Грешки).toEqual([]);
    expect(said(circuit.Предупреждения).map(([c, o]) => [c, o])).toEqual([['В10а', 'V3']]);

    const cable = await run({ cable: 'c15' });
    expect(said(cable.Грешки)).toEqual([['В1', 'c15', '1,5 mm² < 2,5 mm²']]);
    expect(cable['само за']).toEqual({ id: 'c15', вид: 'Кабел', име: 'Каб 13' });
    // and what is left out is not lost from sight
    expect(cable['брой в целия Проект'].Грешки).toBe(checkReport(P).errors.length);
  });

  it('refuses two parts at once, and a name of another kind', async () => {
    expect((await t.call('run_checks', { project: id, room: 'Кухня', circuit: 'Печка' })).refused).toBe(true);
    expect((await t.call('run_checks', { project: id, room: 'Печка' })).refused).toBe(true);
  });

  it('gives each row a ключ of its own that a change elsewhere leaves as it was', async () => {
    const keys = async () => { const d = await run(); return GROUPS.flatMap((g) => d[g].map((x: any) => x.ключ)) as string[]; };
    const before = await keys();
    expect(new Set(before).size).toBe(before.length);
    // renamed, so every text about it differs, and a new Грешка (В1)
    await edit((doc) => { doc.circuits.find((c: any) => c.id === 'V3').name = 'Котлон'; doc.cables.find((c: any) => c.id === 'c15').section = 1.5; });
    const after = await keys();
    expect(before.some((k) => k.includes('V3'))).toBe(true);
    expect(before.filter((k) => !after.includes(k))).toEqual([]);
    expect(after.filter((k) => !before.includes(k))).toEqual(['В1:c15']);
  });

  it('says when the answer is cut, and the rest comes from where it says', async () => {
    // loose Кабели, each a few Грешки
    await edit((doc) => { for (let i = 0; i < 500; i++) doc.cables.push({ ...structuredClone(doc.cables[0]), id: `x${i}`, name: `Свободен ${i}`, circuitId: null }); });
    const first = await run(), r = checkReport(P);
    expect(first.съкратено.останалото).toMatch(/from: \d+/);
    const seen: string[] = [];
    for (let data = first; ;) {
      seen.push(...data.Грешки.map((x: any) => x.ключ));
      const next = /from: (\d+)/.exec(data.съкратено.останалото);
      if (!next) break;
      data = await run({ from: Number(next[1]) });
    }
    expect(new Set(seen).size).toBe(r.errors.length);
    expect(first.брой.Грешки).toBe(r.errors.length);
    expect((await t.call('run_checks', { project: id, from: 100000 })).refused).toBe(true);
  });
});
