// SEAM for Версии until #33 lands (spec #27, §4.1 `versions`).
//
// #34 (Изтрити Проекти) needs only three things from Версии: an Автоматична
// Версия for a write into an Изтрит Проект, deleting every Версия of a
// Проект „завинаги“, and reading them back in tests. #33 owns the `versions`
// table, the Version API and the real „create Автоматична Версия“; when it is
// merged, this file goes away and its callers in `app.ts` and `db.ts` point at
// #33's functions instead. The table here is exactly the one in §4.1, so the
// two `CREATE TABLE IF NOT EXISTS` agree whichever runs first.
import { randomUUID } from 'node:crypto';
import type { Project } from '@electro/shared';
import type { Db } from './db.ts';

export interface VersionRow {
  id: string;
  project_id: string;
  rev: number;
  kind: 'auto' | 'named';
  label: string | null;
  data: string;
  created_at: string;
}

export function createVersionsTable(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS versions (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      rev        INTEGER NOT NULL,
      kind       TEXT NOT NULL CHECK (kind IN ('auto', 'named')),
      label      TEXT,
      data       TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS versions_project ON versions (project_id, created_at);
  `);
}

/** Saves `data` as an Автоматична Версия of the Project, made from its `rev`. */
export function saveAutoVersion(db: Db, projectId: string, rev: number, data: Project, label: string): void {
  db.prepare('INSERT INTO versions (id, project_id, rev, kind, label, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), projectId, rev, 'auto', label, JSON.stringify(data), new Date().toISOString());
}

/** Deletes every Версия of the Project; for „Изтрий завинаги“. */
export function deleteVersions(db: Db, projectId: string): void {
  db.prepare('DELETE FROM versions WHERE project_id = ?').run(projectId);
}

/** The Версии of the Project, oldest first. */
export function listVersions(db: Db, projectId: string): VersionRow[] {
  return db.prepare('SELECT * FROM versions WHERE project_id = ? ORDER BY created_at, rowid').all(projectId) as unknown as VersionRow[];
}
