// The transfer of the POC's Project to the server (spec #27, §4.5 т. 1). The
// POC kept its Project in localStorage under LS_KEY. When the browser still
// has it, the list of Projects offers to upload it as a new Project; the
// server migrates and validates it like any imported JSON. Once it is up, the
// document moves to LS_MOVED, so the offer does not come again and a copy stays.
import type { NewProject } from './api.ts';
import { LS_KEY } from './constants.ts';

export const LS_MOVED = LS_KEY + '.uploaded';

export interface PocProject {
  /** the name the POC gave it, for the offer and the new Project */
  name: string;
  /** the document as the POC stored it, before any migration */
  data: unknown;
  /** the text as stored, for saving it as a JSON file */
  json: string;
}

/** The POC's Project, when this browser still has one that was not uploaded. */
export function pocProject(storage: Storage): PocProject | null {
  let raw: string | null;
  try { raw = storage.getItem(LS_KEY); } catch { return null; }
  if (!raw) return null;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  if (!data || typeof data !== 'object') return null;
  const n = (data as { name?: unknown }).name;
  return { name: typeof n === 'string' && n.trim() ? n.trim() : 'Проект от POC-а', data, json: raw };
}

/**
 * Uploads the POC's Project as a new Project with `create` (POST from JSON, so
 * the server runs the migration and the validation). On success the document
 * moves aside and is not offered again; on failure it stays and the error is thrown.
 */
export async function uploadPoc<T>(storage: Storage, create: (p: Extract<NewProject, { from: 'json' }>) => Promise<T>): Promise<T> {
  const poc = pocProject(storage);
  if (!poc) throw new Error('Няма Проект от POC-а в този браузър.');
  const created = await create({ from: 'json', name: poc.name, data: poc.data });
  try {
    storage.setItem(LS_MOVED, poc.json);
    storage.removeItem(LS_KEY);
  } catch { /* storage blocked: the offer may come again, but the Project is up */ }
  return created;
}
