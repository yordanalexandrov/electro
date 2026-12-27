// The store of Projects: every rule for writing one, in one place and without
// HTTP. It alone decides when an Автоматична Версия is made, what an Изтрит
// Проект refuses and what is a Конфликт (spec #27, §4.2–§4.4). An operation
// answers with a result; the caller turns a refusal into its own terms.
// It also keeps the border of ADR 0005: Claude gets only `claude`, whose writes
// all pass through `writeAsClaude`, and outside a Работен Вариант that writes a
// Предложена промяна, which only the user applies.
// What is stored is always validated and in the current schema; a document
// stored in an older one is migrated on read, never rewritten in place.
import { randomUUID } from 'node:crypto';
import { readProject, SCHEMA_VERSION, type Origin, type Project, type ProjectError } from '@electro/shared';
import { transaction, type Db } from './db.ts';
import { createProposals } from './proposals.ts';
import { createVersions, type VersionMeta } from './versions.ts';

/** A Project as the list shows it: everything but the document. */
export interface ProjectMeta {
  id: string;
  name: string;
  /** counts writes of the current state; it is not a Версия */
  rev: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  lastOpenedAt: string | null;
  /** a Работен Вариант: the user lets Claude write in it. Kept next to the document, never in it, so no copy has it */
  working: boolean;
  /** the Предложена промяна of Claude that waits for the user; null when there is none */
  proposal: ProposalMeta | null;
}

export interface ProposalMeta {
  /** which content of it: what the user has seen is what „Приложи“ and „Отхвърли“ name */
  state: string;
  /** the Project was changed after it was made, so it cannot be applied */
  stale: boolean;
}

export interface OpenedProject extends ProjectMeta {
  /** the writeId of the last write taken (#82); null when that write did not bring one */
  writeId: string | null;
  data: Project;
}

/** A Project that is not Изтрит, with where it came from when it is a Вариант. */
export interface LiveProject extends ProjectMeta {
  origin: Origin | null;
  /** the state the next change of Claude starts from */
  state: State;
}

/**
 * The state of a Project as Claude reads it and gives it back with a change: the rev of the Project, or the `state`
 * of its Предложена промяна. A number is always the one and a text the other.
 */
export type State = number | string;

/** Which of the two Claude reads: the Project, or the Project as it would be with the Предложена промяна. */
export type Shown = 'project' | 'proposal';

export interface ReadByClaude extends ProjectMeta {
  data: Project;
  shown: Shown;
  /** of what is shown */
  state: State;
}

/** Why an operation did not happen. */
export type Refusal =
  | { refused: 'not-found' }
  /** no such Версия (in this Project) */
  | { refused: 'no-version' }
  /** the Project is Изтрит */
  | { refused: 'deleted' }
  /** the document is from an older schema: the client is from before a deploy and has to reload */
  | { refused: 'reload' }
  /** the document given does not pass validation */
  | { refused: 'invalid'; errors: ProjectError[] }
  /** the document in the database does not pass validation */
  | { refused: 'stored-invalid'; errors: ProjectError[] }
  /** a Конфликт: the Project is at `rev` with `data` (null when that cannot be read) */
  | { refused: 'conflict'; rev: number; data: Project | null }
  /** the Project is not a Вариант, so it cannot be a Работен Вариант */
  | { refused: 'not-variant' }
  /** the Project has no Предложена промяна */
  | { refused: 'no-proposal' }
  /** the Предложена промяна is not the one named: Claude has changed it since */
  | { refused: 'proposal-changed' }
  /** the Project was changed after the Предложена промяна was made */
  | { refused: 'proposal-stale' }
  /** Claude changes the Project as it is, but a Предложена промяна waits and changes gather in it */
  | { refused: 'proposal-waits' };

type Refused<K extends Refusal['refused']> = { ok: false } & Extract<Refusal, { refused: K }>;
export type Result<T, K extends Refusal['refused']> = { ok: true; value: T } | Refused<K>;

export interface Write {
  /** the whole document, not yet validated */
  data: unknown;
  /** the rev it was edited from */
  baseRev: number;
  /** the client's name for this write, so that a retry whose answer was lost is not a Конфликт (#82) */
  writeId?: string | null;
  /** where it comes from, for the label of the Версия a Конфликт keeps */
  device?: string | null;
  /** always keep the state this write replaces, under this label („Презапиши с моето“); else at most every 10 minutes */
  keep?: string | null;
}

/** What a printed or exported state is for; it names the Автоматична Версия. */
export type PrintReason = 'print' | 'bom' | 'import';

const PRINT_LABEL: Record<PrintReason, string> = {
  print: 'печат на Пакет за изпълнение',
  bom: 'изтегляне на Количествена сметка',
  import: 'преди Повторен внос',
};

export interface Projects {
  /** last written first, the Изтрити too */
  list(): ProjectMeta[];
  /** the same without the Изтрити, with the origin of each Вариант */
  live(): LiveProject[];
  /** the Project with its document; counts as an opening, which holds off the 90-day cleanup of an Изтрит Проект */
  open(id: string): Result<OpenedProject, 'not-found' | 'stored-invalid'>;
  /** the rev alone, not an opening */
  rev(id: string): Result<Pick<ProjectMeta, 'rev' | 'deletedAt' | 'proposal'>, 'not-found'>;

  /** a new Project with a document that is already valid */
  create(data: Project): ProjectMeta;
  /** a Вариант of the current state; `name` defaults to „… (вариант)“ */
  duplicate(id: string, name?: string | null): Result<ProjectMeta, 'not-found' | 'deleted' | 'stored-invalid'>;
  /** „Нов Вариант от тази Версия“; the Project the Версия belongs to is not touched */
  createFromVersion(versionId: string, name?: string | null): Result<ProjectMeta, 'no-version' | 'deleted' | 'stored-invalid'>;

  /**
   * Writes the whole document as the next rev. What a Конфликт or an Изтрит
   * Проект turns away is kept as an Автоматична Версия of `baseRev`.
   */
  save(id: string, write: Write): Result<{ rev: number }, 'not-found' | 'reload' | 'invalid' | 'deleted' | 'conflict'>;
  /**
   * The user allows or stops Claude in a Вариант that is there; not a write of the document. The permission goes
   * by itself when a write leaves the document without an origin: what is not a Вариант is not a Работен one.
   */
  setWorking(id: string, working: boolean): Result<ProjectMeta, 'not-found' | 'deleted' | 'not-variant'>;
  rename(id: string, name: string): Result<ProjectMeta, 'not-found' | 'deleted' | 'stored-invalid' | 'conflict'>;

  /** makes the Project Изтрит; it keeps its Версии */
  remove(id: string): Result<null, 'not-found'>;
  /** „Изтрий завинаги“, with its Версии and its Предложена промяна */
  removeForever(id: string): Result<null, 'not-found'>;
  /** brings an Изтрит Проект back as it was */
  undelete(id: string): Result<ProjectMeta, 'not-found'>;

  /** the history, newest first; readable for an Изтрит Проект too */
  versions(id: string): Result<VersionMeta[], 'not-found'>;
  version(id: string, versionId: string): Result<VersionMeta & { data: Project }, 'not-found' | 'no-version' | 'stored-invalid'>;
  /** keeps the current state as an Именувана Версия */
  saveVersion(id: string, label: string): Result<VersionMeta, 'not-found' | 'deleted'>;
  /** naming an Автоматична Версия makes it Именувана */
  renameVersion(id: string, versionId: string, label: string): Result<VersionMeta, 'not-found' | 'deleted' | 'no-version'>;
  removeVersion(id: string, versionId: string): Result<null, 'not-found' | 'deleted' | 'no-version'>;
  /** makes the Версия the next rev, under the Project's current name; the state it replaces is kept first */
  restoreVersion(id: string, versionId: string): Result<OpenedProject, 'not-found' | 'deleted' | 'no-version' | 'stored-invalid' | 'conflict'>;
  /**
   * The Версия a printed Пакет за изпълнение names (§13 т. 6), the CSV of the
   * сметка (§12 т. 10), or the one a Повторен внос goes back to (§14 т. 9): the
   * current state, kept as an Автоматична Версия when it changed since the
   * newest Версия, or else that newest Версия.
   */
  print(id: string, reason: PrintReason): Result<VersionMeta, 'not-found' | 'deleted'>;

  /** the Предложена промяна with its document, and `base`, the document it was made from */
  proposal(id: string): Result<ProposalMeta & { updatedAt: string; base: Project; data: Project }, 'not-found' | 'no-proposal' | 'stored-invalid'>;
  /** „Приложи“: makes the Предложена промяна `state` the next rev; the state it replaces is kept first */
  applyProposal(id: string, state: string): Result<OpenedProject, ProposalRefusal | 'proposal-stale' | 'stored-invalid' | 'conflict'>;
  /** „Отхвърли“: the Предложена промяна `state` goes, the Project is not touched */
  rejectProposal(id: string, state: string): Result<null, ProposalRefusal>;

  /** the store as Claude has it */
  readonly claude: ClaudeProjects;
}

type ProposalRefusal = 'not-found' | 'deleted' | 'no-proposal' | 'proposal-changed';

/**
 * All that the MCP tools get of the store (ADR 0005): reading, a new Работен Вариант, and writes. A write goes into
 * the Project only in a Работен Вариант; in any other it goes into its Предложена промяна, with the same answer, so a
 * tool need not know which. A new write for Claude is added here through `asClaude` and `writeAsClaude`; nothing here
 * applies or rejects a Предложена промяна or allows writing in a Project already there.
 */
export interface ClaudeProjects extends Pick<Projects, 'live' | 'versions'> {
  /**
   * The Project with its document, not an opening. Without `shown` it is what the next change of Claude starts from:
   * the Предложена промяна when one waits and is not stale, else the Project; in a Работен Вариант always the Project.
   */
  read(id: string, shown?: Shown): Result<ReadByClaude, 'not-found' | 'no-proposal' | 'stored-invalid'>;
  /** a new Работен Вариант of the current state of `id`, or of its Версия `versionId` */
  createWorking(id: string, from?: { name?: string | null; versionId?: string | null }): Result<ProjectMeta, 'not-found' | 'no-version' | 'deleted' | 'stored-invalid'>;
  /** like `Projects.restoreVersion`, only over the state Claude has read (`from`) */
  restoreVersion(id: string, versionId: string, from: State): Result<ReadByClaude, ClaudeRefusal | 'no-version' | 'stored-invalid'>;
  /** what to work out a change of, when it is still at `from`; `save` asks again */
  openForChange(id: string, from: State): Result<ReadByClaude, ClaudeRefusal | 'stored-invalid'>;
  /**
   * Writes the changed document. In a Работен Вариант it is the next rev. The state before a series of changes of Claude is kept as an
   * Автоматична Версия: before the first one after a write of anybody else, and then at most every 10 minutes.
   * Elsewhere it is the Предложена промяна, in place of the one before it: the changes gather in one that waits, and
   * one that is stale is left behind. What is refused is not kept: Claude reads again and repeats it.
   */
  save(id: string, data: Project, from: State): Result<ReadByClaude, ClaudeRefusal | 'invalid'>;
}

/** Why a write of Claude is not taken. */
export type ClaudeRefusal = 'not-found' | 'deleted' | 'proposal-waits' | 'conflict';

interface Row {
  id: string;
  name: string;
  data: string;
  rev: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  last_opened_at: string | null;
  write_id: string | null;
  /** 0 or 1 */
  working: number;
  /** 0 or 1: the last write of the document was one of Claude */
  by_claude: number;
  /** of its Предложена промяна; null when there is none */
  proposal_state: string | null;
  proposal_rev: number | null;
}

const ok = <T>(value: T): { ok: true; value: T } => ({ ok: true, value });
const NOT_FOUND = { ok: false, refused: 'not-found' } as const;
const NO_VERSION = { ok: false, refused: 'no-version' } as const;
const DELETED = { ok: false, refused: 'deleted' } as const;
const NOT_VARIANT = { ok: false, refused: 'not-variant' } as const;
const NO_PROPOSAL = { ok: false, refused: 'no-proposal' } as const;

export function createProjects(db: Db, clock: () => Date): Projects {
  const now = () => clock().toISOString();
  const versions = createVersions(db, clock);
  const proposals = createProposals(db, clock);

  // every Project is read with what `meta` tells of its Предложена промяна
  const WITH_PROPOSAL = 'p.state AS proposal_state, p.base_rev AS proposal_rev FROM projects LEFT JOIN proposals p ON p.project_id = projects.id';
  const LISTED = 'id, name, rev, created_at, projects.updated_at, deleted_at, last_opened_at, working';
  const sql = {
    get: db.prepare(`SELECT projects.*, ${WITH_PROPOSAL} WHERE id = ?`),
    rev: db.prepare(`SELECT rev, deleted_at, ${WITH_PROPOSAL} WHERE id = ?`),
    list: db.prepare(`SELECT ${LISTED}, ${WITH_PROPOSAL} ORDER BY projects.updated_at DESC`),
    live: db.prepare(`SELECT ${LISTED}, json_extract(projects.data, '$.origin') AS origin, ${WITH_PROPOSAL}
      WHERE deleted_at IS NULL ORDER BY projects.updated_at DESC`),
    insert: db.prepare('INSERT INTO projects (id, name, data, rev, created_at, updated_at, working) VALUES (?, ?, ?, 1, ?, ?, ?)'),
    write: db.prepare('UPDATE projects SET name = ?, data = ?, rev = rev + 1, updated_at = ?, write_id = ?, by_claude = ?, working = working AND ? WHERE id = ? AND rev = ?'),
    working: db.prepare('UPDATE projects SET working = ? WHERE id = ?'),
    opened: db.prepare('UPDATE projects SET last_opened_at = ? WHERE id = ?'),
    softDelete: db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL'),
    undelete: db.prepare('UPDATE projects SET deleted_at = NULL WHERE id = ?'),
    hardDelete: db.prepare('DELETE FROM projects WHERE id = ?'),
  };

  const find = (id: string) => sql.get.get(id) as Row | undefined;

  /** the Project, when it is there to be changed */
  const live = (id: string): Result<Row, 'not-found' | 'deleted'> => {
    const row = find(id);
    if (!row) return NOT_FOUND;
    return row.deleted_at ? DELETED : ok(row);
  };

  const insert = (data: Project, at: string, working = false): ProjectMeta => {
    const id = randomUUID();
    sql.insert.run(id, data.name, JSON.stringify(data), at, at, Number(working));
    return meta(find(id)!);
  };

  /** Writes the document as the next rev, only if the Project is still at `row.rev`; else another write got there first. */
  const write = (row: Row, data: Project, { writeId = null, byClaude = false }: { writeId?: string | null; byClaude?: boolean } = {}): Result<Row, 'conflict'> => {
    const { changes } = sql.write.run(data.name, JSON.stringify(data), now(), writeId, Number(byClaude), Number(!!data.origin), row.id, row.rev);
    const after = find(row.id)!;
    return changes ? ok(after) : conflict(after);
  };

  const readById = (id: string): Result<OpenedProject, 'not-found' | 'stored-invalid'> => {
    const row = find(id);
    if (!row) return NOT_FOUND;
    const read = readStored(row);
    return read.ok ? ok({ ...meta(row), writeId: row.write_id, data: read.value }) : read;
  };

  const duplicate = (id: string, name: string | null | undefined, working: boolean): ReturnType<Projects['duplicate']> => {
    const found = live(id);
    if (!found.ok) return found;
    const row = found.value;
    const read = readStored(row);
    if (!read.ok) return read;
    const at = now();
    return ok(insert({ ...read.value, name: name ?? variantName(row), origin: { projectId: row.id, name: row.name, at } }, at, working));
  };

  const createFromVersion = (versionId: string, name: string | null | undefined, working: boolean): ReturnType<Projects['createFromVersion']> => {
    const v = versions.byId(versionId);
    if (!v) return NO_VERSION;
    const found = live(v.projectId);
    if (!found.ok) return found.refused === 'deleted' ? found : NO_VERSION;
    const src = found.value;
    const read = readStored(v);
    if (!read.ok) return read;
    const at = now();
    const origin = { projectId: src.id, name: src.name, at, versionId: v.id, versionName: versionName(v) };
    return ok(insert({ ...read.value, name: name ?? variantName(src), origin }, at, working));
  };

  /** The Project with the document of its Версия, and the label of the state a restore replaces. */
  const toRestore = (row: Row, versionId: string): Result<{ data: Project; keep: string }, 'no-version' | 'stored-invalid'> => {
    const v = versions.get(row.id, versionId);
    if (!v) return NO_VERSION;
    const read = readStored(v);
    // a rename is not undone by a restore
    return read.ok ? ok({ data: { ...read.value, name: row.name }, keep: `преди възстановяване на „${versionName(v)}“` }) : read;
  };

  const versionsOf: Projects['versions'] = (id) => (find(id) ? ok(versions.list(id)) : NOT_FOUND);

  const listLive = () => (sql.live.all() as unknown as (Row & { origin: string | null })[])
    .map((r) => ({ ...meta(r), state: stateForClaude(r), origin: r.origin === null ? null : JSON.parse(r.origin) as Origin }));

  /**
   * The one way for Claude to change a Project already there: `change` runs only when what Claude has read (`from`) is
   * still what its change starts from, and writes with `writeAsClaude`. The permission is read here, at the moment of the write.
   */
  const asClaude = <T, K extends Refusal['refused']>(id: string, from: State, change: (row: Row) => Result<T, K>): Result<T, K> | Refused<ClaudeRefusal> => {
    const found = live(id);
    if (!found.ok) return found;
    const row = found.value;
    if (from === stateForClaude(row)) return change(row);
    return from === row.rev ? { ok: false, refused: 'proposal-waits' } : conflict(row);
  };

  /** The one write of Claude in a Project already there; `keep` keeps the state before it, when it goes into the Project. */
  const writeAsClaude = (row: Row, data: Project, keep: () => void): Result<ReadByClaude, 'conflict'> => {
    if (row.working) {
      keep();
      const written = write(row, data, { byClaude: true });
      return written.ok ? ok({ ...meta(written.value), shown: 'project', state: written.value.rev, data }) : written;
    }
    const waiting = proposalWaits(row) ? proposals.get(row.id)! : { baseRev: row.rev, base: row.data };
    const { state } = proposals.put(row.id, { ...waiting, data: JSON.stringify(data) });
    return ok({ ...meta(find(row.id)!), shown: 'proposal', state, data });
  };

  const readAsClaude: ClaudeProjects['read'] = (id, asked) => {
    const row = find(id);
    if (!row) return NOT_FOUND;
    const shown = asked ?? (proposalWaits(row) ? 'proposal' : 'project'), p = shown === 'proposal' ? proposals.get(id) : null;
    if (p === undefined) return NO_PROPOSAL;
    const read = readStored(p ?? row);
    return read.ok ? ok({ ...meta(row), shown, state: p ? p.state : row.rev, data: read.value }) : read;
  };

  /** The Предложена промяна the user has seen as `state`, to be applied or rejected. */
  const seenProposal = (id: string, state: string) => {
    const found = live(id);
    if (!found.ok) return found;
    const p = proposals.get(id);
    if (!p) return NO_PROPOSAL;
    return p.state === state ? ok({ row: found.value, p }) : { ok: false, refused: 'proposal-changed' } as const;
  };

  const claude: ClaudeProjects = {
    live: listLive,
    read: readAsClaude,
    versions: versionsOf,
    createWorking(id, { name, versionId } = {}) {
      if (!versionId) return duplicate(id, name, true);
      return versions.get(id, versionId) ? createFromVersion(versionId, name, true) : NO_VERSION;
    },
    restoreVersion: (id, versionId, from) => asClaude(id, from, (row): Result<ReadByClaude, 'no-version' | 'stored-invalid' | 'conflict'> => {
      const v = toRestore(row, versionId);
      return v.ok ? writeAsClaude(row, v.value.data, () => versions.auto(id, row.rev, row.data, v.value.keep)) : v;
    }),
    openForChange: (id, from) => asClaude(id, from, () => readAsClaude(id) as Result<ReadByClaude, 'stored-invalid'>),
    save: (id, data, from) => asClaude(id, from, (row): Result<ReadByClaude, 'invalid' | 'conflict'> => {
      const read = readProject(data);
      if (!read.ok) return { ok: false, refused: 'invalid', errors: read.errors };
      return writeAsClaude(row, read.project, () => {
        if (row.by_claude) versions.autoIfDue(id, row.rev, row.data);
        else versions.auto(id, row.rev, row.data, 'преди промени на Claude');
      });
    }),
  };

  return {
    claude,

    list: () => (sql.list.all() as unknown as Row[]).map(meta),

    live: listLive,

    open(id) {
      const opened = readById(id);
      if (opened.ok) sql.opened.run(now(), id);
      return opened;
    },

    rev(id) {
      const row = sql.rev.get(id) as Pick<Row, 'rev' | 'deleted_at' | 'proposal_state' | 'proposal_rev'> | undefined;
      return row ? ok({ rev: row.rev, deletedAt: row.deleted_at, proposal: proposalMeta(row) }) : NOT_FOUND;
    },

    create: (data) => insert(data, now()),

    duplicate: (id, name) => duplicate(id, name, false),
    createFromVersion: (versionId, name) => createFromVersion(versionId, name, false),

    save(id, { data, baseRev, writeId = null, device, keep }) {
      const row = find(id);
      if (!row) return NOT_FOUND;
      if (isOlderSchema(data)) return { ok: false, refused: 'reload' };
      const read = readProject(data);
      if (!read.ok) return { ok: false, refused: 'invalid', errors: read.errors };
      const turnedAway = (label: string) => versions.auto(id, baseRev, JSON.stringify(read.project), label);
      if (row.deleted_at) {
        // the write does not bring the Project back, but it is not lost (§4.4 т. 4)
        turnedAway('запис в Изтрит Проект');
        return DELETED;
      }
      // a retry of the write taken last, whose answer was lost: the same client, so it goes on top (#82)
      const retry = writeId !== null && writeId === row.write_id;
      if (baseRev !== row.rev && !retry) {
        turnedAway(`преди Конфликт${device ? `, от ${device}` : ''}`);
        return conflict(row);
      }
      if (keep) versions.auto(id, row.rev, row.data, keep);
      else versions.autoIfDue(id, row.rev, row.data);
      const written = write(row, read.project, { writeId });
      return written.ok ? ok({ rev: written.value.rev }) : written;
    },

    setWorking(id, working) {
      const found = live(id);
      if (!found.ok) return found;
      if (!(JSON.parse(found.value.data) as Partial<Project>).origin) return NOT_VARIANT;
      sql.working.run(Number(working), id);
      return ok(meta(find(id)!));
    },

    rename(id, name) {
      const found = live(id);
      if (!found.ok) return found;
      const read = readStored(found.value);
      if (!read.ok) return read;
      const written = write(found.value, { ...read.value, name });
      return written.ok ? ok(meta(written.value)) : written;
    },

    remove(id) {
      if (!find(id)) return NOT_FOUND;
      sql.softDelete.run(now(), id);
      return ok(null);
    },

    removeForever(id) {
      if (!find(id)) return NOT_FOUND;
      transaction(db, () => {
        versions.removeAll(id);
        proposals.remove(id);
        sql.hardDelete.run(id);
      });
      return ok(null);
    },

    undelete(id) {
      sql.undelete.run(id);
      const row = find(id);
      return row ? ok(meta(row)) : NOT_FOUND;
    },

    versions: versionsOf,

    version(id, versionId) {
      if (!find(id)) return NOT_FOUND;
      const v = versions.get(id, versionId);
      if (!v) return NO_VERSION;
      const read = readStored(v);
      return read.ok ? ok({ ...v, data: read.value }) : read;
    },

    saveVersion(id, label) {
      const found = live(id);
      return found.ok ? ok(versions.named(id, found.value.rev, found.value.data, label)) : found;
    },

    renameVersion(id, versionId, label) {
      const found = live(id);
      if (!found.ok) return found;
      const v = versions.rename(id, versionId, label);
      return v ? ok(v) : NO_VERSION;
    },

    removeVersion(id, versionId) {
      const found = live(id);
      if (!found.ok) return found;
      return versions.remove(id, versionId) ? ok(null) : NO_VERSION;
    },

    restoreVersion(id, versionId) {
      const found = live(id);
      if (!found.ok) return found;
      const row = found.value, v = toRestore(row, versionId);
      if (!v.ok) return v;
      versions.auto(id, row.rev, row.data, v.value.keep);
      const written = write(row, v.value.data);
      return written.ok ? ok({ ...meta(written.value), writeId: null, data: v.value.data }) : written;
    },

    proposal(id) {
      const row = find(id);
      if (!row) return NOT_FOUND;
      const p = proposals.get(id);
      if (!p) return NO_PROPOSAL;
      const base = readStored({ data: p.base }), data = readStored(p);
      if (!base.ok) return base;
      return data.ok ? ok({ ...proposalMeta(row)!, updatedAt: p.updatedAt, base: base.value, data: data.value }) : data;
    },

    applyProposal(id, state) {
      const seen = seenProposal(id, state);
      if (!seen.ok) return seen;
      const { row, p } = seen.value;
      if (p.baseRev !== row.rev) return { ok: false, refused: 'proposal-stale' };
      const read = readStored(p);
      if (!read.ok) return read;
      return transaction(db, () => {
        versions.auto(id, row.rev, row.data, 'преди прилагане на Предложена промяна');
        const written = write(row, read.value);
        if (!written.ok) return written;
        proposals.remove(id);
        return ok({ ...meta(find(id)!), writeId: null, data: read.value });
      });
    },

    rejectProposal(id, state) {
      const seen = seenProposal(id, state);
      if (!seen.ok) return seen;
      proposals.remove(id);
      return ok(null);
    },

    print(id, reason) {
      const found = live(id);
      if (!found.ok) return found;
      const row = found.value;
      return ok(versions.auto(id, row.rev, row.data, PRINT_LABEL[reason]) ?? versions.list(id)[0]!);
    },
  };
}

function meta(r: Row): ProjectMeta {
  return {
    id: r.id, name: r.name, rev: r.rev,
    createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, lastOpenedAt: r.last_opened_at, working: !!r.working,
    proposal: proposalMeta(r),
  };
}

function proposalMeta(r: Pick<Row, 'rev' | 'proposal_state' | 'proposal_rev'>): ProposalMeta | null {
  return r.proposal_state === null ? null : { state: r.proposal_state, stale: r.proposal_rev !== r.rev };
}

/** Changes of Claude gather in the Предложена промяна of this Project. */
const proposalWaits = (r: Row): boolean => !r.working && r.proposal_rev === r.rev;
/** The state the next change of Claude starts from. */
const stateForClaude = (r: Row): State => (proposalWaits(r) ? r.proposal_state! : r.rev);

/** The document of a Project or of a Версия, migrated to the current schema. */
function readStored({ data }: { data: string }): Result<Project, 'stored-invalid'> {
  const read = readProject(JSON.parse(data));
  return read.ok ? ok(read.project) : { ok: false, refused: 'stored-invalid', errors: read.errors };
}

function conflict(row: Row): Refused<'conflict'> {
  const current = readStored(row);
  return { ok: false, refused: 'conflict', rev: row.rev, data: current.ok ? current.value : null };
}

const variantName = (src: Row) => `${src.name} (вариант)`;

/** How a Версия is named in a stored label: its own name, or the time it was made, as the user reads clocks (Sofia). */
export function versionName(v: Pick<VersionMeta, 'label' | 'createdAt'>): string {
  if (v.label) return v.label;
  const at = new Date(v.createdAt).toLocaleString('bg-BG', {
    timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  return `Версия от ${at.replace(/\s*г\.,?/, '')}`;
}

/**
 * A document written by a client from before a deploy: `v` below the current
 * schema. One without `v` is not from a client of this server (only the POC
 * left `v` out), so it goes to validation.
 */
function isOlderSchema(data: unknown): boolean {
  const v = (data as { v?: unknown } | null)?.v;
  return typeof v === 'number' && v < SCHEMA_VERSION;
}
