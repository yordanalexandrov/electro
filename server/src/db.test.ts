import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDb } from './db.ts';

let dir: string | undefined;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = undefined; });

describe('openDb', () => {
  it('adds write_id to a database made before it, and keeps the Projects in it (#82)', () => {
    dir = mkdtempSync(join(tmpdir(), 'electro-db-'));
    const path = join(dir, 'electro.db');
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, last_opened_at TEXT)`);
    old.prepare("INSERT INTO projects VALUES ('a', 'Баня', '{}', 3, 't', 't', NULL, NULL)").run();
    old.close();

    const db = openDb(path);
    expect({ ...(db.prepare('SELECT rev, write_id FROM projects WHERE id = ?').get('a') as object) }).toEqual({ rev: 3, write_id: null });
    db.close();
    // opening again does not add it twice
    openDb(path).close();
  });

  it('allows Claude to write in no Project of a database made before Работен Вариант (#145)', () => {
    dir = mkdtempSync(join(tmpdir(), 'electro-db-'));
    const path = join(dir, 'electro.db');
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, last_opened_at TEXT, write_id TEXT)`);
    old.prepare("INSERT INTO projects VALUES ('a', 'Баня', '{\"origin\":{}}', 3, 't', 't', NULL, NULL, 'w')").run();
    old.close();

    const db = openDb(path);
    expect({ ...(db.prepare('SELECT rev, write_id, working FROM projects').get() as object) }).toEqual({ rev: 3, write_id: 'w', working: 0 });
    // the server from before the change still writes in it, after a deploy taken back
    db.prepare("INSERT INTO projects (id, name, data, rev, created_at, updated_at) VALUES ('b', 'Вила', '{}', 1, 't', 't')").run();
    db.close();
    openDb(path).close();
  });
});
