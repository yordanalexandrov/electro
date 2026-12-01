// What is unsaved in the open Project, kept in localStorage (spec #27, §4.3
// т. 4, §4.1 т. 5). Editing goes on without a connection; the buffer survives
// a reload and goes up from there with the usual check for a Конфликт. It is
// read through the migration chain, so a buffer written before a deploy is
// in the current schema when it is sent.
import { readProject, type Project } from '@electro/shared';
import type { ProjectWithData } from './api.ts';

const key = (id: string) => `electro.unsaved.${id}`;

export interface Unsaved {
  data: Project;
  /** the rev the unsaved state was based on: a write of it goes with this baseRev */
  baseRev: number;
  /**
   * the writeId of the write last sent from this buffer against `baseRev`
   * (#82); when the server's last write is this one, the write was taken
   * even if the page did not hear back
   */
  writeId?: string;
}

/** Keeps `data` as unsaved; false when the browser would not take it (full, private mode). */
export function saveUnsaved(store: Storage, id: string, data: Project, baseRev: number, writeId?: string): boolean {
  try { store.setItem(key(id), JSON.stringify({ baseRev, writeId, data })); return true; } catch { return false; }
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
    const raw = JSON.parse(text) as { baseRev?: unknown; writeId?: unknown; data?: unknown };
    const read = readProject(raw?.data);
    if (read.ok && Number.isInteger(raw.baseRev)) {
      const unsaved: Unsaved = { data: read.project, baseRev: raw.baseRev as number };
      if (typeof raw.writeId === 'string') unsaved.writeId = raw.writeId;
      return unsaved;
    }
  } catch { /* set aside below */ }
  try { store.setItem(`electro.unreadable.${id}`, text); store.removeItem(key(id)); } catch { /* stays where it is */ }
  return 'unreadable';
}

/** Everything in Project `id` is on the server. */
export function dropUnsaved(store: Storage, id: string): void {
  try { store.removeItem(key(id)); } catch { /* nothing to drop */ }
}

/**
 * What goes up when the Project is opened with `unsaved` left from last time;
 * null when nothing does. When the server's last write is the one sent from
 * the buffer, it was taken although the page went before it heard back (a
 * reload, §4.3 т. 2–4): the buffer is on the server's rev, and only what
 * changed after it goes up, with no Конфликт against its own write (#82).
 */
export function toSend(unsaved: Unsaved | null, server: Pick<ProjectWithData, 'data' | 'rev' | 'writeId'>): Unsaved | null {
  if (!unsaved) return null;
  const taken = unsaved.writeId !== undefined && unsaved.writeId === server.writeId;
  const pending: Unsaved = taken ? { data: unsaved.data, baseRev: server.rev } : unsaved;
  return JSON.stringify(pending.data) === JSON.stringify(server.data) ? null : pending;
}
