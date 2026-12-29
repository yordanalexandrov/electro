import type { Project } from '@electro/shared';
import { bom, bomConsumers, type BomBy } from '@electro/shared/bom.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, id: string, P: Project;
beforeEach(async () => {
  t = await startMcp();
  id = (await t.api('POST', '/api/projects', { name: 'Пример', from: 'sample' })).id;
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
const get = async (more: object = {}) => (await t.call('get_bom', { project: id, ...more })).data;
const shown = (by: BomBy) => bom(P, by).map((g) => [g.title, g.lines.map((l) => [l.name, l.qty.value, l.unit])]);
const said = (data: any) => data.групи.map((g: any) => [g.група, g.Позиции.map((l: any) => [l.позиция, l.количество, l.мярка])]);

describe('get_bom', () => {
  it('gives the Количествена сметка по Стаи, по Вериги or обща, as the app shows it', async () => {
    expect(said(await get())).toEqual(shown('room'));
    expect(said(await get({ by: 'room' }))).toEqual(shown('room'));
    expect(said(await get({ by: 'circuit' }))).toEqual(shown('circuit'));
    const total = await get({ by: 'total' });
    expect(said(total)).toEqual(shown('total'));
    // 9 Рамки with one гнездо each and 4 with a ключ
    expect(total.групи[0].Позиции).toContainEqual({ позиция: 'Рамка 1 място', количество: 13, мярка: 'бр.' });
    expect(total['знак за състоянието (rev)']).toBe((await t.api('GET', `/api/projects/${id}`)).rev);
  });

  it('lists the Консуматори, which are not Позиции', async () => {
    const { Консуматори } = await get();
    expect(Консуматори).toHaveLength(bomConsumers(P).length);
    expect(Консуматори).toContainEqual({ име: 'Пендел Л баня', Стая: 'Баня', мощност: '15 W', Верига: 'Q1 Осветление' });
  });

  it('marks what waits for a Нерешена стойност', async () => {
    await edit((doc) => { doc.cables.find((c: any) => c.id === 'c3').unresolved = { section: { options: [4, 6], note: 'според печката' } }; });
    const line = (await get({ by: 'total' })).групи[0].Позиции.find((l: any) => l['за уточняване']);
    expect(line['за уточняване']).toContain('според печката');
  });

  it('says where a quantity comes from when asked', async () => {
    expect((await get({ by: 'total' })).групи[0].Позиции[0]).not.toHaveProperty('Обяснение');
    const line = (await get({ by: 'total', explain: true })).групи[0].Позиции.find((l: any) => l.позиция === 'Кабел СВТ 3×6 mm²');
    const q = bom(P, 'total')[0]!.lines.find((l) => l.name === 'Кабел СВТ 3×6 mm²')!.qty;
    expect(line.Обяснение).toMatchObject({ формула: q.derivation.formula, сметка: q.derivation.calc });
    expect(line.Обяснение.числа.map((x: any) => x.име)).toContain('Каб печка');
  });

  it('says when the answer is cut, and the rest comes from where it says', async () => {
    await edit((doc) => {
      const lamp = doc.devices.find((d: any) => d.id === 'd7');
      for (let i = 0; i < 500; i++) doc.devices.push({ ...lamp, id: `x${i}`, name: `Л ${i}` });
    });
    let positions = 0, consumers = 0, calls = 0;
    for (let from = 0; ;) {
      const data = await get({ from });
      calls++; consumers += data.Консуматори.length;
      positions += data.групи.reduce((n: number, g: any) => n + g.Позиции.length, 0);
      const next = /from: (\d+)/.exec(data.съкратено.останалото);
      if (!next) break;
      from = Number(next[1]);
    }
    expect(calls).toBeGreaterThan(1);
    expect(consumers).toBe(bomConsumers(P).length);
    expect(positions).toBe(bom(P, 'room').reduce((n, g) => n + g.lines.length, 0));
  });
});
