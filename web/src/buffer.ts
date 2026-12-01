// What is unsaved in the open Project, kept in localStorage (spec #27, §4.3
// т. 4, §4.1 т. 5). Editing goes on without a connection; the buffer survives
// a reload and goes up from there with the usual check for a Конфликт. It is
// read through the migration chain, so a buffer written before a deploy is
// in the current schema when it is sent.
import { readProject, type Project } from '@electro/shared';

const key = (id: string) => `electro.unsaved.${id}`;

export interface Unsaved {
  data: Project;
  /** the rev the unsaved state was based on: a write of it goes with this baseRev */
  baseRev: number;
}

/** Keeps `data` as unsaved; false when the browser would not take it (full, private mode). */
export function saveUnsaved(store: Storage, id: string, data: Project, baseRev: number): boolean {
  try { store.setItem(key(id), JSON.stringify({ baseRev, data })); return true; } catch { return false; }
}

/**
 * What is unsaved in Project `id`, migrated to the current schema; null when
 * there is nothing. An entry that does not read (broken, or no migration
 * reaches it) is set aside under its own key, so the next change does not
 * overwrite it, and `unreadable` says so.
 */
export function loadUnsaved(store: Storage, id: string): Unsaved | 'unreadable' | null {
  let text: string | null;
  try { text = store.getItem(key(id)); } catch { return null; }
  if (text === null) return null;
  try {
    const raw = JSON.parse(text) as { baseRev?: unknown; data?: unknown };
    const read = readProject(raw?.data);
    if (read.ok && Number.isInteger(raw.baseRev)) return { data: read.project, baseRev: raw.baseRev as number };
  } catch { /* set aside below */ }
  try { store.setItem(`electro.unreadable.${id}`, text); store.removeItem(key(id)); } catch { /* stays where it is */ }
  return 'unreadable';
}

/** Everything in Project `id` is on the server. */
export function dropUnsaved(store: Storage, id: string): void {
  try { store.removeItem(key(id)); } catch { /* nothing to drop */ }
}
