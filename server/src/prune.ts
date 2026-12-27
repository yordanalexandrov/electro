// The nightly cleanup, run with the backup (spec #27, §4.3 т. 7, §4.4 т. 3, §4.6):
// - an Именувана Версия stays until the user deletes it;
// - an Автоматична Версия stays for 7 days, then only the newest of its (UTC) day
//   stays, up to 90 days, and older ones go;
// - an Изтрит Проект not opened for 90 days goes with its Версии and its Предложена промяна. Deleting it counts
//   like an opening, so there are always 90 days to bring it back.
import { transaction, type Db } from './db.ts';

export interface Pruned {
  /** Версии removed, not counting those that went with an Изтрит Проект */
  versions: number;
  projects: number;
}

/** every Автоматична Версия younger than this stays */
export const KEEP_ALL_DAYS = 7;
/** an Автоматична Версия older than this goes, and so does an Изтрит Проект not opened for as long */
export const KEEP_DAYS = 90;

const DAY_MS = 24 * 60 * 60 * 1000;

export function prune(db: Db, now: Date): Pruned {
  const ago = (days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();
  return transaction(db, () => {
    const versions = db.prepare(`
      DELETE FROM versions WHERE kind = 'auto' AND (
        created_at < :expired
        OR (created_at < :keepAll AND rowid IN (
          SELECT rowid FROM (
            SELECT rowid, ROW_NUMBER() OVER (
              PARTITION BY project_id, substr(created_at, 1, 10) ORDER BY created_at DESC, rowid DESC
            ) AS nth FROM versions WHERE kind = 'auto'
          ) WHERE nth > 1
        ))
      )`).run({ keepAll: ago(KEEP_ALL_DAYS), expired: ago(KEEP_DAYS) }).changes;

    // ISO times compare as text; MAX over a missing last_opened_at falls back to deleted_at
    const stale = `SELECT id FROM projects WHERE deleted_at IS NOT NULL AND MAX(COALESCE(last_opened_at, ''), deleted_at) < ?`;
    for (const table of ['versions', 'proposals']) db.prepare(`DELETE FROM ${table} WHERE project_id IN (${stale})`).run(ago(KEEP_DAYS));
    const projects = db.prepare(`DELETE FROM projects WHERE id IN (${stale})`).run(ago(KEEP_DAYS)).changes;
    return { versions: Number(versions), projects: Number(projects) };
  });
}
