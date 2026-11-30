import { emptyProject, type Project } from './project.ts';

/**
 * Reads a stored or imported Project (localStorage, JSON file). This is where
 * the vN→vN+1 migrations will run. For now it is the POC's lenient read: any
 * object with a `walls` array is accepted, missing fields get the empty
 * defaults, and the elements themselves are not checked (zod comes in stage 2).
 */
export function readProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { walls?: unknown }).walls)) return null;
  return Object.assign(emptyProject(), raw) as Project;
}
