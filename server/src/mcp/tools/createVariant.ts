import { z } from 'zod';
import { describeProject, done, findProject, projectRef, stateOf } from '../projects.ts';
import { defineTool, ToolRefusal } from '../tool.ts';
import { findVersion } from '../versions.ts';

export const createVariant = defineTool({
  name: 'create_variant',
  title: 'Нов Работен Вариант',
  description: 'Прави Работен Вариант: копие на Проект, на Вариант или на негова Версия, в което Claude може да пише. Изходният Проект не се променя. '
    + 'Потребителят го вижда в списъка с Проекти и може да спре писането. Всяко извикване прави ново копие.',
  input: z.object({
    project: projectRef,
    version: z.string().optional().describe('Версия на Проекта: id или единствено име от versions. Без нея копието е на текущото състояние'),
    name: z.string().trim().min(1).max(200).optional().describe('име на новия Вариант; без него е „<Проект> (вариант)“'),
  }),
  readOnly: false,
  run({ project, version, name }, { projects }) {
    const source = findProject(projects, project);
    const versionId = version === undefined ? null : findVersion(projects, source, version).id;
    const made = done(projects.createWorking(source.id, { name, versionId }), source);
    const variant = projects.live().find((p) => p.id === made.id);
    if (!variant) throw new ToolRefusal('Направеният Вариант вече го няма.');
    return {
      ...describeProject(variant), ...stateOf(variant),
      ...(source.proposal && !versionId ? { бележка: `Копието е на „${source.name}“ без Предложената промяна.` } : {}),
    };
  },
});
