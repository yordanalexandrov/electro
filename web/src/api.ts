// The client side of /api/projects (spec #27, §4.2). Thin: every call is one
// request, and a failed one throws ApiError with the status and the body.
import type { Project, ProjectError } from '@electro/shared';
import type { Remote } from './sync.ts';

/** A Project as the list shows it: everything but `data`. */
export interface ProjectMeta {
  id: string;
  name: string;
  rev: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  lastOpenedAt: string | null;
  /** a Работен Вариант: Claude may write in it */
  working: boolean;
  /** the Предложена промяна of Claude that waits here; null when there is none */
  proposal: ProposalMeta | null;
}

export interface ProposalMeta {
  /** which content of it: „Приложи“ and „Отхвърли“ name what the user has seen */
  state: string;
  /** the Project was changed after it was made, so it cannot be applied */
  stale: boolean;
}

export interface ChangedObject { id: string; kind: string; name: string }

/** A row that is new in the Проверки, or gone from them. */
export interface ReviewRow {
  key: string;
  group: 'Грешки' | 'Предупреждения' | 'Приети отклонения' | 'Нерешени стойности';
  title: string | null;
  name: string | null;
  detail: string | null;
}

/** A Предложена промяна with its document and what it changes from the Project it was made of. */
export interface Proposal extends ProposalMeta {
  updatedAt: string;
  data: Project;
  changes: { added: ChangedObject[]; changed: ChangedObject[]; removed: ChangedObject[]; other: string[] };
  checks: { fresh: ReviewRow[]; gone: ReviewRow[] };
}

export type ProjectWithData = ProjectMeta & {
  data: Project;
  /** the writeId of the last write the server took; null when that write did not bring one (#82) */
  writeId: string | null;
};

/** A Версия as the history lists it (spec #27, §4.3 т. 5–8). */
export interface VersionMeta {
  id: string;
  kind: 'auto' | 'named';
  /** the user's name, or why an Автоматична Версия was made; null for the plain one every 10 minutes */
  label: string | null;
  rev: number;
  createdAt: string;
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly body: { error?: string; message?: string; errors?: ProjectError[]; [k: string]: unknown }) {
    super(body.message || `HTTP ${status}`);
  }
}

async function call<T>(method: string, url: string, body?: unknown, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    ...init,
  });
  const json = res.status === 204 ? undefined : await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json ?? {});
  return json as T;
}

/** What to tell the user about a failed request: the server's message, or that it could not be reached. */
export const errText = (err: unknown) => err instanceof ApiError ? err.message : 'Няма връзка със сървъра.';

export type NewProject = { name?: string } & ({ from: 'empty' | 'sample' } | { from: 'json'; data: unknown } | { from: 'version'; versionId: string });

/**
 * How a write is told apart in the history (#33): `device` names where it came
 * from, for the Автоматична Версия of a rejected state „преди Конфликт, от <device>“;
 * `keep` keeps the state being overwritten as an Автоматична Версия with that label.
 * `writeId` names the write, so a client that did not hear back can see it was taken (#82).
 */
export interface PutMeta { device?: string; keep?: string; writeId?: string }

export const api = {
  /** `schema` is the schema version the server writes; a client that knows an older one must reload */
  health: () => call<{ ok: boolean; schema: number }>('GET', '/api/health'),
  list: () => call<ProjectMeta[]>('GET', '/api/projects'),
  get: (id: string) => call<ProjectWithData>('GET', `/api/projects/${id}`),
  /** the rev of a Project, whether it is deleted and its Предложена промяна: what the open Project polls (§4.3 т. 3) */
  rev: (id: string) => call<Remote & { proposal: ProposalMeta | null }>('GET', `/api/projects/${id}/rev`),
  create: (p: NewProject) => call<ProjectMeta>('POST', '/api/projects', p),
  rename: (id: string, name: string) => call<ProjectMeta>('PATCH', `/api/projects/${id}`, { name }),
  /** soft: the Project goes to Изтрити; `forever` deletes it with its Версии */
  remove: (id: string, forever = false) => call<void>('DELETE', `/api/projects/${id}${forever ? '?forever=1' : ''}`),
  restore: (id: string) => call<ProjectMeta>('POST', `/api/projects/${id}/restore`),
  /** allows or stops Claude in a Вариант (ADR 0005) */
  setWorking: (id: string, working: boolean) => call<ProjectMeta>('PUT', `/api/projects/${id}/working`, { working }),
  proposal: (id: string) => call<Proposal>('GET', `/api/projects/${id}/proposal`),
  /** `state` is what the user has seen; refused (409) when Claude has changed it since, or the Project has */
  applyProposal: (id: string, state: string) => call<ProjectWithData>('POST', `/api/projects/${id}/proposal/apply`, { state }),
  rejectProposal: (id: string, state: string) => call<void>('POST', `/api/projects/${id}/proposal/reject`, { state }),
  versions: (id: string) => call<VersionMeta[]>('GET', `/api/projects/${id}/versions`),
  /** „Запази версия“: an Именувана Версия of the state on the server */
  saveVersion: (id: string, label: string) => call<VersionMeta>('POST', `/api/projects/${id}/versions`, { label }),
  renameVersion: (id: string, vid: string, label: string) => call<VersionMeta>('PATCH', `/api/projects/${id}/versions/${vid}`, { label }),
  deleteVersion: (id: string, vid: string) => call<void>('DELETE', `/api/projects/${id}/versions/${vid}`),
  /** the Версия becomes the next rev; the state it replaces is kept as an Автоматична Версия */
  restoreVersion: (id: string, vid: string) => call<ProjectWithData>('POST', `/api/projects/${id}/versions/${vid}/restore`),
  /**
   * the Версия the Пакет (or, with 'bom', the CSV of the сметка) names, or, with 'import', the one „Отмени вноса“
   * goes back to: the state now, kept as an Автоматична Версия if it changed
   */
  printVersion: (id: string, what?: 'bom' | 'import') => call<VersionMeta>('POST', `/api/projects/${id}/print`, what ? { what } : undefined),
  duplicate: (id: string, name?: string) => call<ProjectMeta>('POST', `/api/projects/${id}/duplicate`, name ? { name } : {}),
  /**
   * Writes the whole document. `keepalive` lets the request outlive the page
   * (pagehide), but browsers cap such a body at 64 KB, so it is used only
   * for documents that fit.
   */
  put: (id: string, data: Project, baseRev: number, keepalive = false, meta: PutMeta = {}) => {
    const body = JSON.stringify({ data, baseRev, ...meta });
    return call<{ rev: number }>('PUT', `/api/projects/${id}`, undefined, {
      headers: { 'content-type': 'application/json' }, body, keepalive: keepalive && new TextEncoder().encode(body).length < 60_000,
    });
  },
};
