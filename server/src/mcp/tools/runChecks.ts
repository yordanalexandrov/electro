import { cableById, roomById } from '@electro/shared/geometry.ts';
import { circuitById } from '@electro/shared/circuits.ts';
import { checkReport } from '@electro/shared/validate.ts';
import type { Project } from '@electro/shared';
import { z } from 'zod';
import { checkLines, checksOf, countLines, groupLines } from '../checks.ts';
import { findObject, objectsOf, type ObjectRef } from '../objects.ts';
import { fromInput, jsonSize, page } from '../page.ts';
import { answerHeader, openProject, projectRef, showInput } from '../projects.ts';
import { cableScope, circuitScope, roomScope } from '../scope.ts';
import { defineTool, ToolRefusal } from '../tool.ts';

export const runChecks = defineTool({
  name: 'run_checks',
  title: 'Проверки',
  description: 'Пуска Проверките на Проекта и връща Грешките, Предупрежденията, Приетите отклонения и Нерешените стойности, същите като в панела „Проверки“, и за всяка Проверка защо я има, как се поправя и източника. '
    + 'По желание само за една Стая (с устройствата ѝ, Кабелите, които минават през нея, и Веригите на устройствата), за една Верига (с Апарата, Кабелите и устройствата ѝ) или за един Кабел. '
    + '„ключ“ е един и същ за същата Проверка и обект и след промяна на Проекта.',
  input: z.object({
    project: projectRef,
    show: showInput,
    room: z.string().optional().describe('Само за тази Стая: id или име'),
    circuit: z.string().optional().describe('Само за тази Верига: id или име'),
    cable: z.string().optional().describe('Само за този Кабел: id или име'),
    from: fromInput,
  }),
  readOnly: true,
  run({ project, show, from, ...parts }, { projects }) {
    const opened = openProject(projects, project, show), P = opened.data, part = partOf(P, parts);
    const whole = checkLines(P, checkReport(P)), lines = part ? whole.filter((l) => l.about(part.ids)) : whole;
    // a Проверка is explained once in an answer, with its first row
    const told = new Set<string>();
    const { rows, note } = page(lines, from, (l) => {
      const first = l.check !== null && !told.has(l.check);
      if (first) told.add(l.check!);
      return jsonSize(l.row) + (first ? jsonSize(checksOf([l])) : 0);
    });
    const off = P.settings.disabledWarnings;
    return {
      ...answerHeader(opened),
      ...(part ? { 'само за': { id: part.object.id, вид: part.object.kind, име: part.object.name } } : {}),
      брой: countLines(lines), ...(part ? { 'брой в целия Проект': countLines(whole) } : {}),
      ...groupLines(rows), Проверки: checksOf(rows),
      ...(off.length ? { 'изключени Предупреждения': off } : {}), ...note,
    };
  },
});

/** The part of the Project asked for, with the ids of all in it; null for the whole. */
function partOf(P: Project, { room, circuit, cable }: { room?: string; circuit?: string; cable?: string }): { object: ObjectRef; ids: Set<string> } | null {
  const given = [room, circuit, cable].filter((x) => x !== undefined);
  if (given.length > 1) throw new ToolRefusal('Посочи само едно: room, circuit или cable. За повече от едно извикай инструмента поотделно.');
  if (!given.length) return null;
  const find = (kind: string) => findObject(objectsOf(P), given[0]!, kind);
  if (room !== undefined) { const object = find('Стая'); return { object, ids: roomScope(P, roomById(P, object.id)!) }; }
  if (circuit !== undefined) { const object = find('Верига'); return { object, ids: circuitScope(P, circuitById(P, object.id)!) }; }
  const object = find('Кабел');
  return { object, ids: cableScope(P, cableById(P, object.id)!) };
}
