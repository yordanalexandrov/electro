// A Project as the tools take and name it. The Изтрити are not there for them, and reading is not an
// opening, so when the user last opened the Project stays as the app left it.
import type { Project } from '@electro/shared';
import { z } from 'zod';
import type { ClaudeProjects, LiveProject, Refusal, Result } from '../projects.ts';
import { resolve } from './resolve.ts';
import { ToolRefusal } from './tool.ts';

/** The state a tool that writes was asked from: `STATE` of the last answer about the Project. */
export const revInput = z.int().describe('„знак за състоянието (rev)“ от последния отговор за този Проект');
/** The input every tool about one Project takes, for `openProject`. */
export const projectRef = z.string().describe('Проект или Вариант: id или единствено име от list_projects');

export type OpenProject = LiveProject & { data: Project };

/** The Project `ref` names, by id or by a name only it has, without its document; refuses otherwise. */
export function findProject(projects: ClaudeProjects, ref: string): LiveProject {
  return resolve(projects.live(), ref, {
    one: 'Проект', describe: describeProject, hint: 'list_projects показва всички. Изтритите не се отварят тук, а се възстановяват в приложението.',
  });
}

/** The same with its document. */
export function openProject(projects: ClaudeProjects, ref: string): OpenProject {
  const live = findProject(projects, ref);
  const read = projects.read(live.id);
  if (!read.ok) throw new ToolRefusal(`Записът на Проект „${live.name}“ не може да се прочете.`);
  return { ...live, ...read.value };
}

/** How a Project stands in an answer. */
export function describeProject(p: LiveProject) {
  return { id: p.id, име: p.name, променен: p.updatedAt, ...(p.origin ? { 'Вариант на': p.origin.name } : {}), ...(p.working ? { 'Работен Вариант': true } : {}) };
}

/** The value of an operation on `p`, or its refusal in the words Claude reads. */
export function done<T, K extends Refusal['refused']>(result: Result<T, K>, p: LiveProject): T {
  if (result.ok) return result.value;
  throw new ToolRefusal(refusalText(result, p));
}

function refusalText(r: Refusal, p: LiveProject): string {
  switch (r.refused) {
    case 'not-working': return `Нищо не е записано: „${p.name}“ не е Работен Вариант и Claude не може да го променя. Направи негово копие с create_variant и работи там`
      + (p.origin ? ', или потребителят да разреши писането в свойствата на Варианта в приложението.' : '.');
    case 'conflict': return `Нищо не е записано: „${p.name}“ е променен, след като го прочете, и вече е на rev ${r.rev}. Прочети го отново и реши дали промяната още е нужна.`;
    case 'not-found': return `Проект „${p.name}“ вече го няма.`;
    case 'deleted': return `Проект „${p.name}“ е изтрит. Възстановява се в приложението.`;
    case 'no-version': return `В „${p.name}“ няма такава Версия.`;
    case 'stored-invalid': return `Записът на „${p.name}“ или на Версията му не може да се прочете.`;
    case 'invalid': return `Нищо не е записано: промяната би развалила „${p.name}“: ${r.errors.map((e) => e.message).join(' ')}`;
    default: return `Промяната на „${p.name}“ е отказана.`;
  }
}

/**
 * The state an answer was read from: the rev of the Project. A tool that writes asks for it back and refuses
 * when the Project has changed since, so every answer about what is in a Project carries it.
 */
export const STATE = 'знак за състоянието (rev)';
export const stateOf = (p: Pick<LiveProject, 'rev'>) => ({ [STATE]: p.rev });

/** The start of an answer about a part of a Project: which one and in which state. */
export const answerHeader = (p: Pick<LiveProject, 'id' | 'name' | 'rev'>) => ({ Проект: { id: p.id, име: p.name }, ...stateOf(p) });
