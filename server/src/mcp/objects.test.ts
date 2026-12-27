import type { Project } from '@electro/shared';
import { cableExplained, circuitExplained } from '@electro/shared/explained.ts';
import { checkReport } from '@electro/shared/validate.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, id: string, P: Project;
beforeEach(async () => {
  t = await startMcp();
  id = (await t.api('POST', '/api/projects', { name: 'Пример', from: 'sample' })).id;
});
afterEach(() => t.close());

/** Changes the Project as the browser does; `P` is then what is stored. */
async function edit(change: (doc: any) => void): Promise<void> {
  const { data, rev } = await t.api('GET', `/api/projects/${id}`);
  change(data);
  await t.api('PUT', `/api/projects/${id}`, { data, baseRev: rev });
  P = (await t.api('GET', `/api/projects/${id}`)).data;
}
const get = (objects: string[], more: object = {}) => t.call('get_objects', { project: id, objects, ...more });

/** An object of every kind, on the sample flat. */
const everything = (doc: any) => {
  doc.layout.rooms = [
    { id: 'r1', name: 'Кухня', kind: 'kitchen', pts: [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]] },
    { id: 'r2', name: 'Баня', kind: 'bathroom', pts: [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]] },
  ];
  doc.layout.walls.find((w: any) => w.id === 'w6').material = 'concrete';
  doc.layout.doors = [{ id: 'o1', wallId: 'w5', t: 0.5, w: 0.8, h: 2 }];
  doc.appliances = [{ id: 'a1', name: 'Фурна', template: 'oven', power: 3000 }];
  doc.devices.push({ id: 'i1', type: 'outlet', name: 'И фурна', wallId: 'w1', t: 0.9, side: 1, z: 0.6, appliance: 'a1' });
  doc.beams = [{ id: 'b1', name: 'Г1', x1: 0, y1: 3, x2: 4, y2: 3 }];
  doc.columns = [{ id: 'k1', name: 'Кол1', x: 1, y: 1 }];
  doc.holes = [{ id: 'h1', name: 'От1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4, status: 'permitted', reason: 'съгласуван с конструктора' }];
  doc.ceilings = [{ id: 't1', name: 'ОТ1', pts: [[4.6, 3.6], [6.2, 3.6], [6.2, 5.9], [4.6, 5.9]], h: 2.4 }];
  doc.linings = [{ id: 'l1', name: 'Об1', wallId: 'w1', side: 1, t1: 0, t2: 0.25 }];
  doc.zones = [{ id: 'z1', name: 'З1', reason: 'тръби на съседа', on: 'wall', wallId: 'w4', side: 1, t1: 0, t2: 0.5, z1: 0, z2: 1 }];
};

describe('get_objects', () => {
  it('tells about an object of every kind', async () => {
    await edit(everything);
    const ids = ['r1', 'd1', 'd2', 'd20', 'd8', 'i1', 'Q2', 'V2', 'c3', 'G5', 'a1', 'w1', 'o1', 'b1', 'k1', 'h1', 't1', 'l1', 'z1'];
    const { data } = await get(ids);
    expect(data.обекти.map((o: any) => o.id)).toEqual(ids);
    expect(data.обекти.map((o: any) => o.обект)).toEqual(['Стая', 'Табло', 'Разклонителна кутия', 'Рамка', 'Лампа', 'Извод за кабел', 'Апарат', 'Верига', 'Кабел',
      'Осветителна група', 'Уред', 'Стена', 'Врата', 'Греда', 'Колона', 'Отвор', 'Окачен таван', 'Предстенна обшивка', 'Забранена зона']);
    const by = Object.fromEntries(data.обекти.map((o: any) => [o.id, o]));
    expect(by.d20).toMatchObject({ Стая: 'Кухня', стена: { id: 'w1', име: 'С1' }, 'по стената, m': 5.2, 'височина, m': 1.1, IP: 'IP20', Кабели: [{ id: 'c15', име: 'Каб 13' }], Вериги: [{ id: 'V2', име: 'Контакти' }] });
    expect(by.i1).toMatchObject({ Уред: { id: 'a1', име: 'Фурна' } });
    expect(by.a1).toMatchObject({ мощност: '3\u00a0000 W', 'свързан с': { id: 'i1', име: 'И фурна' } });
    expect(by.Q2).toMatchObject({ вид: 'автомат', I_n: '16 A', характеристика: 'B', под: { id: 'F1', име: 'F1' }, Верига: { id: 'V2', име: 'Контакти' } });
    expect(by.V2).toMatchObject({ Апарат: { id: 'Q2', име: 'Q2' }, ДТЗ: 'F1 · ДТЗ 40 A / 30 mA A' });
    expect(by.G5).toMatchObject({ членове: [{ id: 'd10', име: 'Л баня' }], Клавиши: [{ id: 'd14', име: 'Кл антре', Клавиш: 2 }] });
    expect(by.w1).toMatchObject({ 'дължина, m': 8, материал: 'тухла' });
    expect(by.h1).toMatchObject({ в: { id: 'b1', име: 'Г1' }, състояние: 'разрешен', причина: 'съгласуван с конструктора', 'диаметър, mm': 50 });
    expect(by.z1).toMatchObject({ причина: 'тръби на съседа', стена: { id: 'w4', име: 'С4' } });
    expect(by.r1.устройства).toContainEqual({ id: 'd20', име: 'К кухня 1' });
  });

  it('gives the Трасе of a Кабел point by point, with its Участъци', async () => {
    await edit((doc) => { doc.cables.find((c: any) => c.id === 'c13').segments = [{ place: 'surface', conduit: false }]; });
    const { data } = await get(['c13', 'c15']);
    // РК2 (2.2, 1.4) → Л дневна (2.2, 1.9), both on the ceiling
    expect(data.обекти[0].Трасе).toEqual([
      { устройство: { id: 'd3', име: 'РК2' }, x: 2.2, y: 1.4, 'височина, m': 2.6 },
      { устройство: { id: 'd7', име: 'Л дневна' }, x: 2.2, y: 1.9, 'височина, m': 2.6 },
    ]);
    expect(data.обекти[0].Участъци).toEqual([{ между: '1–2', положен: 'открито по стена или таван', 'в тръба': false, 'дължина, m': 0.5 }]);
    // С1 is 8 m, the point at 0.65 of it
    expect(data.обекти[1].Трасе).toContainEqual(expect.objectContaining({ стена: { id: 'w1', име: 'С1' }, 'по стената, m': 5.2 }));
  });

  it('adds the Обяснение when asked: the formula, the numbers and their sources, as the app shows them', async () => {
    await edit(() => {});
    expect((await get(['V3'])).text).not.toContain('формула');
    const { data } = await get(['V3', 'c3', 'w1'], { explain: true });
    const [circuit, cable, wall] = data.обекти;
    const ib = circuit.Обяснения.find((x: any) => x.стойност === 'I_B');
    // one гнездо of 300 W, Kс 0,6: 300 × 0,6 / 230 = 0,78 A
    expect(ib).toMatchObject({ резултат: '0,78 A', формула: 'I_B = ΣP × Kс / 230 V', сметка: 'I_B = 300 W × 0,6 / 230 V = 0,78 A' });
    expect(ib.числа).toContainEqual({ име: 'Kс', стойност: '0,6', източник: 'настройка: Kс за контактна Верига' });
    expect(wall.Обяснения).toEqual([]);

    const x = circuitExplained(P, checkReport(P), P.circuits.find((c) => c.id === 'V3')!), y = cableExplained(P, P.cables.find((c) => c.id === 'c3')!);
    const shown = (list: any[]) => list.map((e) => [e.стойност, e.резултат, e.сметка]);
    expect(shown(circuit.Обяснения)).toEqual([x.kind, x.ib, x.iz!, x.protection].map((e) => [e.label, e.text, e.derivation.calc]));
    expect(shown(cable.Обяснения)).toEqual([y.iz, y.minSection, y.length, y.withReserve].map((e) => [e.label, e.text, e.derivation.calc]));
  });

  it('shows a Нерешена стойност with its possibilities, never as decided', async () => {
    await edit((doc) => { doc.breakers.find((b: any) => b.id === 'Q4').unresolved = { In: { options: [16, 20], note: 'според бойлера' } }; });
    const { data } = await get(['Q4', 'V4'], { explain: true });
    expect(data.обекти[0].I_n).toBe('16 A | 20 A');
    expect(data.обекти[0]['Нерешени стойности']).toContain('според бойлера');
    expect(data.обекти[1].Обяснения.at(-1).резултат).toContain('16 A | 20 A');
  });

  it('finds by a name only one object has, a Верига also as the app labels it, and refuses the rest', async () => {
    await edit((doc) => { doc.breakers.find((b: any) => b.id === 'F1').name = 'Печка'; });
    expect((await get(['каб печка', 'Q3 Печка'])).data.обекти.map((o: any) => o.id)).toEqual(['c3', 'V3']);
    const several = await get(['Печка']);
    expect(several.refused).toBe(true);
    for (const x of ['V3', 'F1', 'Верига', 'Апарат']) expect(several.text).toContain(x);
    expect((await get(['c3', 'няма такъв'])).refused).toBe(true);
  });

  it('says when the answer is cut, and the rest comes from where it says', async () => {
    await edit(() => {});
    const all = P.cables.map((c) => c.id), seen: string[] = [];
    let from = 0, calls = 0;
    for (;;) {
      const { data } = await get(all, { explain: true, from });
      seen.push(...data.обекти.map((o: any) => o.id)); calls++;
      expect(data.съкратено).toBeDefined();
      const next = /from: (\d+)/.exec(data.съкратено.останалото);
      if (!next) break;
      from = Number(next[1]);
    }
    expect(calls).toBeGreaterThan(1);
    expect(seen).toEqual(all);
    expect((await get(['c3'])).data).not.toHaveProperty('съкратено');
  });

  it('names the state it read, the same as get_project, and another after a change', async () => {
    const state = async () => [(await get(['c3'])).data['знак за състоянието (rev)'], (await t.call('get_project', { project: id })).data['знак за състоянието (rev)']];
    const [a, b] = await state();
    expect(a).toBe((await t.api('GET', `/api/projects/${id}`)).rev);
    expect(b).toBe(a);
    await edit((doc) => { doc.cables[0].name = 'Нов'; });
    const [c, d] = await state();
    expect(c).not.toBe(a);
    expect(d).toBe(c);
  });
});
