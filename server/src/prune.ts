// The nightly cleanup, run with the backup (spec #27, §4.3 т. 7, §4.4 т. 3, §4.6):
// - an Именувана Версия stays until the user deletes it;
// - an Автоматична Версия stays for 7 days, then only the newest of its (UTC) day
//   stays, up to 90 days, and older ones go;
// - an Изтрит Проект not opened for 90 days goes with its Версии. Deleting it counts
//   like an opening, so there are always 90 days to bring it back.
import type { Db } from './db.ts';

export interface Pruned {
  /** Версии removed, not counting those that went with an Изтрит Проект */
  versions: number;
  projects: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function prune(db: Db, now: Date): Pruned {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  db.exec('BEGIN');
  try {
    const versions = db.prepare(`
      DELETE FROM versions WHERE kind = 'auto' AND (created_at < :quarter OR created_at < :week AND rowid IN (
        SELECT rowid FROM (
          SELECT rowid, ROW_NUMBER() OVER (
            PARTITION BY project_id, substr(created_at, 1, 10) ORDER BY created_at DESC, rowid DESC
          ) AS nth FROM versions WHERE kind = 'auto'
        ) WHERE nth > 1
      ))`).run({ week: ago(7), quarter: ago(90) }).changes;

    // ISO times compare as text; MAX over a missing last_opened_at falls back to deleted_at
    const stale = `SELECT id FROM projects WHERE deleted_at IS NOT NULL AND MAX(COALESCE(last_opened_at, ''), deleted_at) < ?`;
    db.prepare(`DELETE FROM versions WHERE project_id IN (${stale})`).run(ago(90));
    const projects = db.prepare(`DELETE FROM projects WHERE id IN (${stale})`).run(ago(90)).changes;
    db.exec('COMMIT');
    return { versions: Number(versions), projects: Number(projects) };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
