// A Project as the tools take and name it. The Изтрити are not there for them, and reading is not an
// opening, so when the user last opened the Project stays as the app left it.
import type { Project } from '@electro/shared';
import { z } from 'zod';
import type { LiveProject, Projects } from '../projects.ts';
import { resolve } from './resolve.ts';
import { ToolRefusal } from './tool.ts';

/** The input every tool about one Project takes, for `openProject`. */
export const projectRef = z.string().describe('Проект или Вариант: id или единствено име от list_projects');

export type OpenProject = LiveProject & { data: Project };

/** The Project `ref` names, by id or by a name only it has, with its document; refuses otherwise. */
export function openProject(projects: Projects, ref: string): OpenProject {
  const live = resolve(projects.live(), ref, {
    one: 'Проект', describe: describeProject, hint: 'list_projects показва всички. Изтритите не се отварят тук, а се възстановяват в приложението.',
  });
  const read = projects.read(live.id);
  if (!read.ok) throw new ToolRefusal(`Записът на Проект „${live.name}“ не може да се прочете.`);
  return { ...live, ...read.value };
}

/** How a Project stands in an answer. */
export function describeProject(p: LiveProject) {
  return { id: p.id, име: p.name, променен: p.updatedAt, ...(p.origin ? { 'Вариант на': p.origin.name } : {}) };
}

/**
 * The state an answer was read from: the rev of the Project. A tool that writes asks for it back and refuses
 * when the Project has changed since, so every answer about what is in a Project carries it.
 */
export const STATE = 'знак за състоянието';
export const stateOf = (p: LiveProject) => ({ [STATE]: p.rev });

/** The start of an answer about a part of a Project: which one and in which state. */
export const answerHeader = (p: LiveProject) => ({ Проект: { id: p.id, име: p.name }, ...stateOf(p) });
