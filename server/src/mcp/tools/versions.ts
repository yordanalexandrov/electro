import { z } from 'zod';
import { answerHeader, done, findProject, projectRef, revInput } from '../projects.ts';
import { defineTool, ToolRefusal } from '../tool.ts';
import { describeVersion, findVersion, versionsOf } from '../versions.ts';

/** how many Версии one answer lists */
const PAGE = 50;

export const versions = defineTool({
  name: 'versions',
  title: 'Версии на Проект',
  description: 'Изброява Версиите на Проект или Вариант, първо най-новите. С restore връща една от тях, но само в Работен Вариант: '
    + 'състоянието преди това се пази като Автоматична Версия, а името на Варианта остава.',
  input: z.object({
    project: projectRef,
    skip: z.number().int().min(0).default(0).describe('колко от най-новите да се прескочат в списъка'),
    restore: z.string().optional().describe('Версията, която да се върне: id или единствено име от списъка'),
    rev: revInput.optional().describe('Само с restore, задължително: „знак за състоянието (rev)“ от последния отговор за Варианта'),
  }),
  readOnly: false,
  run({ project, skip, restore, rev }, { projects }) {
    const p = findProject(projects, project);
    if (restore !== undefined) {
      if (rev === undefined) throw new ToolRefusal('За връщане на Версия подай и rev: „знак за състоянието (rev)“ от последния отговор за Варианта.');
      const version = findVersion(projects, p, restore);
      const restored = done(projects.restoreVersion(p.id, version.id, rev), p);
      return { ...answerHeader(restored), 'върната Версия': version.name };
    }
    const all = versionsOf(projects, p), shown = all.slice(skip, skip + PAGE), next = skip + shown.length;
    return {
      ...answerHeader(p),
      Версии: shown.map(describeVersion),
      ...(next < all.length ? { съкратено: `Показани са ${skip + 1}–${next} от ${all.length} Версии. За следващите: skip: ${next}.` } : {}),
    };
  },
});
