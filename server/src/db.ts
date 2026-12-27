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
      last_opened_at TEXT,
      write_id       TEXT,
      working        INTEGER NOT NULL DEFAULT 0,
      by_claude      INTEGER NOT NULL DEFAULT 0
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
    CREATE TABLE IF NOT EXISTS proposals (
      project_id TEXT PRIMARY KEY,
      base_rev   INTEGER NOT NULL,
      base       TEXT NOT NULL,
      data       TEXT NOT NULL,
      state      TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  // write_id (#82): the writeId of the last PUT the server took, null when the last write was not one
  addColumn(db, 'projects', 'write_id', 'TEXT');
  // working (#145): 1 in a Работен Вариант, where the user lets Claude write; no Project from before it is one
  addColumn(db, 'projects', 'working', 'INTEGER NOT NULL DEFAULT 0');
  // by_claude (#146): 1 when Claude made the last write of the document; its next one then goes on with the same series
  addColumn(db, 'projects', 'by_claude', 'INTEGER NOT NULL DEFAULT 0');
  return db;
}

/** Adds a column that a database made before it was in `CREATE TABLE` lacks. */
function addColumn(db: Db, table: string, column: string, type: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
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
