// The one way a tool changes a Project (spec #140, „Инструменти“ and „Запис“). The tool takes `changeInput` and
// says only what the change is, as a function of the Project; here are the rules all of them share: the permission,
// the state Claude has read, all or nothing, a dry run, the Автоматична Версия before a series (in the store) and
// the new and dropped rows of the Проверки in the answer. Whether it is written in the Project or in its Предложена
// промяна (ADR 0005) is up to the store: what is worked out and answered is the same, and the answer says which it was.
import type { Project } from '@electro/shared';
import { pruneGoneWalls } from '@electro/shared/detached.ts';
import { checkReport } from '@electro/shared/validate.ts';
import { z } from 'zod';
import { CHECK_GROUPS, checkLines, checksOf, countLines, linesNotIn, type CheckLine } from './checks.ts';
import { answerHeader, done, findProject, projectRef, revInput, writtenText } from './projects.ts';
import type { State } from '../projects.ts';
import type { ToolContext } from './tool.ts';

export const dryRunInput = z.boolean().default(false).describe('Само проба: същият отговор, но нищо не се записва');
/** The input every tool that changes a Project takes, next to what to change. */
export const changeInput = {
  project: projectRef.describe('Проект или Вариант: id или единствено име от list_projects. В Работен Вариант се записва веднага, в друг Проект се подготвя Предложена промяна'),
  rev: revInput,
  dry_run: dryRunInput,
};

export interface Change {
  /** the Project after the change; the one given may have been changed in place */
  project: Project;
  /** what was done, in Bulgarian keys; it goes into the answer as it is */
  summary: object;
  /** keeps the state before it as an Автоматична Версия under this label, however recent the newest one is */
  keep?: string;
}

/**
 * Works out `change` on the Project and writes it, or only tells what it would do. `change` throws a `ToolRefusal`
 * when any part of it cannot be done, and then nothing is written. An id it gives comes from the Project (`freshId`),
 * so a dry run answers with the same ones.
 */
export async function changeProject(
  { projects }: ToolContext, input: { project: string; rev: State; dry_run: boolean }, change: (P: Project) => Change | Promise<Change>,
): Promise<object> {
  const p = findProject(projects, input.project), opened = done(projects.openForChange(p.id, input.rev), p);
  const before = linesOf(opened.data);
  const { project, summary, keep } = await change(opened.data);
  // what the app does by itself after a change; left to the open browser it would be a write of its own
  pruneGoneWalls(project);
  const report = checkReport(project);
  project.accepted = report.keep;
  const after = checkLines(project, report);
  const saved = input.dry_run ? opened : done(projects.save(p.id, project, input.rev, keep), p);
  return {
    ...answerHeader(saved),
    записано: input.dry_run ? 'не, само проба' : writtenText(opened, saved),
    ...summary,
    ...difference(before, after),
  };
}

const linesOf = (P: Project) => checkLines(P, checkReport(P));

/** The rows that are new and those that are gone, by group; one that moved to another group is both. */
function difference(before: readonly CheckLine[], after: readonly CheckLine[]) {
  const byGroup = (lines: readonly CheckLine[], row: (l: CheckLine) => unknown) =>
    Object.fromEntries(CHECK_GROUPS.flatMap((g) => { const own = lines.filter((l) => l.group === g); return own.length ? [[g, own.map(row)]] : []; }));
  const fresh = linesNotIn(before, after);
  return {
    'нови от Проверките': byGroup(fresh, (l) => l.row), 'отпаднали от Проверките': byGroup(linesNotIn(after, before), (l) => l.row),
    ...(fresh.length ? { Проверки: checksOf(fresh) } : {}),
    'общо сега': countLines(after),
  };
}
