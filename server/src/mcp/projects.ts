// The Projects as MCP reads them: without the Изтрити, and never as an opening, so `last_opened_at` stays
// as the app left it.
import { readProject, type Origin, type Project } from '@electro/shared';
import { z } from 'zod';
import type { Db } from '../db.ts';
import { resolve } from './resolve.ts';
import { Refusal } from './tool.ts';

/** A Project as the list shows it. */
export interface ListedProject {
  id: string;
  name: string;
  updatedAt: string;
  /** where a Вариант came from; null for a Project that is not one */
  origin: Origin | null;
}

/** A Project with its document, in the current schema. */
export interface OpenProject extends ListedProject {
  /** counts the writes of the current state: which state was read */
  rev: number;
  project: Project;
}

export interface ProjectReader {
  /** the last changed first */
  list(): ListedProject[];
  /** the Project `ref` names, by id or by a name only it has; refuses otherwise */
  open(ref: string): OpenProject;
}

/** The input every tool about one Project takes, for `ProjectReader.open`. */
export const projectRef = z.string().describe('Проект или Вариант: id или единствено име от list_projects');

export function createProjectReader(db: Db): ProjectReader {
  const list = db.prepare(`SELECT id, name, updated_at, json_extract(data, '$.origin') AS origin
    FROM projects WHERE deleted_at IS NULL ORDER BY updated_at DESC`);
  const get = db.prepare('SELECT rev, data FROM projects WHERE id = ? AND deleted_at IS NULL');

  const reader: ProjectReader = {
    list: () => (list.all() as unknown as { id: string; name: string; updated_at: string; origin: string | null }[])
      .map((r) => ({ id: r.id, name: r.name, updatedAt: r.updated_at, origin: r.origin ? JSON.parse(r.origin) as Origin : null })),
    open(ref) {
      const listed = resolve(reader.list(), ref, {
        one: 'Проект', describe: describeProject, hint: 'list_projects показва всички; Изтритите не се отварят тук, а се възстановяват в приложението.',
      });
      const row = get.get(listed.id) as { rev: number; data: string };
      const read = readProject(JSON.parse(row.data));
      if (!read.ok) throw new Refusal(`Записът на Проект „${listed.name}“ е повреден и не може да се прочете.`);
      return { ...listed, rev: row.rev, project: read.project };
    },
  };
  return reader;
}

/** How a Project stands in an answer. */
export function describeProject(p: ListedProject) {
  return {
    id: p.id, име: p.name, променен: p.updatedAt,
    ...(p.origin ? { 'Вариант на': p.origin.name } : {}),
  };
}
