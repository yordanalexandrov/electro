import { bom, bomConsumers, type BomGroup, type BomLine } from '@electro/shared/bom.ts';
import { z } from 'zod';
import { derivationAnswer } from '../explain.ts';
import { fromInput, jsonSize, page } from '../page.ts';
import { answerHeader, openProject, projectRef, showInput } from '../projects.ts';
import { defineTool } from '../tool.ts';

export const getBom = defineTool({
  name: 'get_bom',
  title: 'Количествена сметка',
  description: 'Количествената сметка на Проекта, същата като в панела „Сметка“: Кабели и гофре в метри, с резервите и запаса, ЛЕД ленти и Профили в метри без запас, кутии, Рамки, Модули, Драйвери, Апарати и Табла в бройки, а накрая Консуматорите (лампи и Уреди): от тях Позиции са само ЛЕД лентите. '
    + 'Метрите се закръглят нагоре до цял метър във всяка група, затова за общо количество вземи by: total, а не сбор на групите. „за уточняване“ значи, че Позицията зависи от Нерешена стойност.',
  input: z.object({
    project: projectRef,
    show: showInput,
    by: z.enum(['room', 'circuit', 'total']).default('room').describe('Разбивка: room по Стаи, circuit по Вериги, total обща'),
    explain: z.boolean().default(false).describe('Да има ли Обяснение откъде идва всяко количество'),
    from: fromInput,
  }),
  readOnly: true,
  run({ project, show, by, explain, from }, { projects }) {
    const opened = openProject(projects, project, show), P = opened.data;
    const line = (l: BomLine) => ({
      позиция: l.name, количество: l.qty.value, мярка: l.unit,
      ...(l.unresolved ? { 'за уточняване': l.unresolvedWords } : {}),
      ...(explain ? { Обяснение: derivationAnswer(l.qty.derivation) } : {}),
    });
    const all = [
      ...bom(P, by).flatMap((group) => group.lines.map((l) => ({ group, row: line(l) }))),
      ...bomConsumers(P).map((c) => ({ group: null, row: { име: c.name, Стая: c.room, мощност: c.power, Верига: c.circuit } })),
    ];
    const { rows, note } = page(all, from, (x) => jsonSize(x.row));
    const groups = new Map<BomGroup, object[]>();
    for (const x of rows) if (x.group) groups.set(x.group, [...(groups.get(x.group) ?? []), x.row]);
    return {
      ...answerHeader(opened),
      групи: [...groups].map(([g, lines]) => ({ група: g.title, Позиции: lines })),
      Консуматори: rows.flatMap((x) => (x.group ? [] : [x.row])),
      ...note,
    };
  },
});
