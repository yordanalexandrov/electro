// How a Вариант names the Project it came from (spec #27, §4.4 т. 5).
import type { Origin } from '@electro/shared';
import type { ProjectMeta } from './api.ts';

/** 30.11.2026, in the browser's time zone. */
export function fmtDate(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/**
 * The link to the source as the properties of the Project show it. A live
 * source is named by its current name; a deleted one (in „Изтрити“ or gone
 * for good) by the name it had when the Вариант was made. Until the list is
 * read (`null`), the stored name stands in. A Вариант made from a Версия
 * names it too.
 */
export function originText(origin: Origin, projects: Pick<ProjectMeta, 'id' | 'name' | 'deletedAt'>[] | null): string {
  const tail = `${origin.versionName ? ` (Версия „${origin.versionName}“)` : ''}, ${fmtDate(origin.at)}`;
  if (!projects) return `Вариант на „${origin.name}“${tail}`;
  const src = projects.find((p) => p.id === origin.projectId);
  return src && !src.deletedAt ? `Вариант на „${src.name}“${tail}` : `от изтрит Проект „${origin.name}“${tail}`;
}
