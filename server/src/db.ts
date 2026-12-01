// The server's SQLite database (spec #27, §4.1). One row per Project; `data`
// is the whole document as JSON and `rev` goes up on every write. Версии
// live in `versions`, made by `versions-seam.ts` until #33 lands.
import { DatabaseSync } from 'node:sqlite';
import { createVersionsTable } from './versions-seam.ts';

export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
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
  `);
  createVersionsTable(db); // SEAM (#33 owns `versions`)
  return db;
}
