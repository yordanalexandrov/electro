// The Предложени промени (ADR 0005): what Claude has prepared for a Project it may not write in, at most one for
// each. Next to the Project, never in its document. The rules for making, applying and rejecting are in `projects.ts`.
import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';

export interface Proposal {
  /** the rev of the Project it was made from; at any other rev it is stale */
  baseRev: number;
  /** the document of the Project at that rev, as JSON */
  base: string;
  /** the document as it would be after „Приложи“, as JSON */
  data: string;
  /** names this content of it: every write gives a new one, never used again, and a rev is never one */
  state: string;
  /** the last change of it */
  updatedAt: string;
}

export interface Proposals {
  get(projectId: string): Proposal | undefined;
  /** makes `p` the one of the Project, in place of the one there */
  put(projectId: string, p: Pick<Proposal, 'baseRev' | 'base' | 'data'>): Proposal;
  remove(projectId: string): void;
}

export function createProposals(db: Db, now: () => Date): Proposals {
  const sql = {
    get: db.prepare('SELECT base_rev AS baseRev, base, data, state, updated_at AS updatedAt FROM proposals WHERE project_id = ?'),
    put: db.prepare('INSERT OR REPLACE INTO proposals (project_id, base_rev, base, data, state, updated_at) VALUES (?, ?, ?, ?, ?, ?)'),
    remove: db.prepare('DELETE FROM proposals WHERE project_id = ?'),
  };
  const get = (projectId: string) => sql.get.get(projectId) as Proposal | undefined;
  return {
    get,
    put(projectId, { baseRev, base, data }) {
      sql.put.run(projectId, baseRev, base, data, `proposal-${randomUUID().slice(0, 13)}`, now().toISOString());
      return get(projectId)!;
    },
    remove: (projectId) => { sql.remove.run(projectId); },
  };
}
