import { z } from 'zod';
import { beforeRestore } from '../../projects.ts';
import { changeProject, dryRunInput } from '../change.ts';
import { answerHeader, done, findProject, projectRef, revInput } from '../projects.ts';
import { defineTool, ToolRefusal } from '../tool.ts';
import { describeVersion, findVersion, versionsOf } from '../versions.ts';

/** how many Версии one answer lists */
const PAGE = 50;

export const versions = defineTool({
  name: 'versions',
  title: 'Версии на Проект',
  description: 'Изброява Версиите на Проект или Вариант, първо най-новите. С restore връща една от тях, а името на Проекта остава, и казва какво е ново и отпаднало от Проверките. '
    + 'В Работен Вариант се записва веднага и състоянието преди това се пази като Автоматична Версия. В друг Проект става Предложена промяна и заменя подготвеното в нея дотук.',
  input: z.object({
    project: projectRef,
    skip: z.number().int().min(0).default(0).describe('колко от най-новите да се прескочат в списъка'),
    restore: z.string().optional().describe('Версията, която да се върне: id или единствено име от списъка'),
    rev: revInput.optional().describe('Само с restore, задължително: „знак за състоянието (rev)“ от последния отговор за този Проект'),
    dry_run: dryRunInput,
  }),
  readOnly: false,
  run({ project, skip, restore, rev, dry_run }, ctx) {
    const { projects } = ctx, p = findProject(projects, project);
    if (restore !== undefined) {
      if (rev === undefined) throw new ToolRefusal('За връщане на Версия подай и rev: „знак за състоянието (rev)“ от последния отговор за този Проект.');
      const version = findVersion(projects, p, restore);
      return changeProject(ctx, { project: p.id, rev, dry_run }, (P) => ({
        // a rename is not undone by a restore
        project: { ...done(projects.version(p.id, version.id), p).data, name: P.name },
        summary: { 'върната Версия': version.name }, keep: beforeRestore(version),
      }));
    }
    const all = versionsOf(projects, p), shown = all.slice(skip, skip + PAGE), next = skip + shown.length;
    return {
      ...answerHeader(p), ...(p.proposal ? { 'Предложена промяна': p.proposal.stale ? 'остаряла' : 'чака потребителя' } : {}),
      Версии: shown.map(describeVersion),
      ...(next < all.length ? { съкратено: `Показани са ${skip + 1}–${next} от ${all.length} Версии. За следващите: skip: ${next}.` } : {}),
    };
  },
});
