// The history of a Project (spec #27, §4.1, §4.3 т. 5–8). A Версия is a full
// copy of the document at some `rev`. The server makes an Автоматична Версия
// on its own (see `auto`); the user makes an Именувана Версия, and naming an
// Автоматична one makes it Именувана.
import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';

export type VersionKind = 'auto' | 'named';

/** A Версия as the history lists it: everything but `data`. */
export interface VersionMeta {
  id: string;
  kind: VersionKind;
  /** the user's name for an Именувана Версия, or why an Автоматична one was made; null for the plain one every 10 minutes */
  label: string | null;
  /** the Project's rev whose state this is */
  rev: number;
  createdAt: string;
}

interface Row {
  id: string;
  project_id: string;
  rev: number;
  kind: VersionKind;
  label: string | null;
  data: string;
  created_at: string;
}

/** An Автоматична Версия is made on a write when the newest Версия is older than this. */
export const AUTO_EVERY_MS = 10 * 60 * 1000;

export interface Versions {
  /** newest first */
  list(projectId: string): VersionMeta[];
  /** the Версия with its document as stored (JSON, possibly in an older schema) */
  get(projectId: string, id: string): (VersionMeta & { data: string }) | undefined;
  /** a Версия by its id alone, whichever Project it belongs to (named in `projectId`) */
  byId(id: string): (VersionMeta & { projectId: string; data: string }) | undefined;
  /**
   * Keeps `data` (the document as JSON) as an Автоматична Версия at `rev`.
   * Nothing is made when the newest Версия already holds the same document;
   * returns the Версия made, or null. For every moment a state must not be
   * lost: before a restore, for the state a Конфликт turned away, and so on.
   */
  auto(projectId: string, rev: number, data: string, label?: string | null): VersionMeta | null;
  /** like `auto`, but only when the newest Версия is older than 10 minutes (or there is none) */
  autoIfDue(projectId: string, rev: number, data: string): VersionMeta | null;
  /** an Именувана Версия of `data` */
  named(projectId: string, rev: number, data: string, label: string): VersionMeta;
  /** gives the Версия a name, which makes it Именувана; undefined when there is no such Версия */
  rename(projectId: string, id: string, label: string): VersionMeta | undefined;
  /** false when there was no such Версия */
  remove(projectId: string, id: string): boolean;
  /** every Версия of the Project, for „Изтрий завинаги“ */
  removeAll(projectId: string): void;
}

export function createVersions(db: Db, now: () => Date): Versions {
  const sql = {
    list: db.prepare('SELECT id, kind, label, rev, created_at FROM versions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC'),
    get: db.prepare('SELECT * FROM versions WHERE project_id = ? AND id = ?'),
    find: db.prepare('SELECT * FROM versions WHERE id = ?'),
    newest: db.prepare('SELECT * FROM versions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1'),
    insert: db.prepare('INSERT INTO versions (id, project_id, rev, kind, label, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    rename: db.prepare("UPDATE versions SET label = ?, kind = 'named' WHERE project_id = ? AND id = ?"),
    remove: db.prepare('DELETE FROM versions WHERE project_id = ? AND id = ?'),
    removeAll: db.prepare('DELETE FROM versions WHERE project_id = ?'),
  };

  const newest = (projectId: string) => sql.newest.get(projectId) as Row | undefined;
  const get = (projectId: string, id: string) => sql.get.get(projectId, id) as Row | undefined;

  const insert = (projectId: string, rev: number, kind: VersionKind, label: string | null, data: string): VersionMeta => {
    const id = randomUUID();
    sql.insert.run(id, projectId, rev, kind, label, data, now().toISOString());
    return meta(get(projectId, id)!);
  };

  const auto: Versions['auto'] = (projectId, rev, data, label = null) =>
    newest(projectId)?.data === data ? null : insert(projectId, rev, 'auto', label, data);

  return {
    list: (projectId) => (sql.list.all(projectId) as unknown as Row[]).map(meta),
    get(projectId, id) {
      const row = get(projectId, id);
      return row && { ...meta(row), data: row.data };
    },
    byId(id) {
      const row = sql.find.get(id) as Row | undefined;
      return row && { ...meta(row), projectId: row.project_id, data: row.data };
    },
    auto,
    autoIfDue(projectId, rev, data) {
      const last = newest(projectId);
      if (last && now().getTime() - Date.parse(last.created_at) < AUTO_EVERY_MS) return null;
      return auto(projectId, rev, data);
    },
    named: (projectId, rev, data, label) => insert(projectId, rev, 'named', label, data),
    rename(projectId, id, label) {
      sql.rename.run(label, projectId, id);
      const row = get(projectId, id);
      return row && meta(row);
    },
    remove: (projectId, id) => sql.remove.run(projectId, id).changes > 0,
    removeAll: (projectId) => { sql.removeAll.run(projectId); },
  };
}

function meta(r: Pick<Row, 'id' | 'kind' | 'label' | 'rev' | 'created_at'>): VersionMeta {
  return { id: r.id, kind: r.kind, label: r.label, rev: r.rev, createdAt: r.created_at };
}
