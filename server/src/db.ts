// The server's SQLite database (spec #27, §4.1). One row per Project; `data`
// is the whole document as JSON and `rev` goes up on every write. A Версия is
// a full copy of the document, kept as it was written (never migrated in place).
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS projects (
      id             TEXT PRIMARY KEY,
      name           TEXT NOT NULL,
      data           TEXT NOT NULL,
      rev            INTEGER NOT NULL,
      created_at     TEXT NOT NULL,
      updated_at     TEXT NOT NULL,
      deleted_at     TEXT,
      last_opened_at TEXT
    );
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
  return db;
}

/** runs `fn` in one transaction: all of its writes, or none when it throws */
export function transaction<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
