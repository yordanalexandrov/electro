// The HTTP API for Projects (spec #27, §4.2). Every document is read through
// the migration chain and validated by the zod schema in `shared/`; what is
// stored is always in the current schema.
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import { emptyProject, readProject, sampleProject, SCHEMA_VERSION, type Project, type ProjectError } from '@electro/shared';
import { transaction, type Db } from './db.ts';
import { registerMcp } from './mcp/index.ts';
import { createVersions, type VersionMeta } from './versions.ts';

export interface AppOptions {
  db: Db;
  /** The built frontend (`web/dist`); served next to the API when given. */
  webDist?: string;
  /** the clock; tests set it to step over the 10 minutes between Автоматични Версии */
  now?: () => Date;
}

interface Row {
  id: string;
  name: string;
  data: string;
  rev: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  last_opened_at: string | null;
  /** the writeId of the last write taken (#82); null when the last write did not bring one */
  write_id: string | null;
}

type IdParams = { Params: { id: string } };
type VersionParams = { Params: { id: string; vid: string } };

/** A whole Project is a few MB at most; Fastify's default of 1 MB is too tight. */
const BODY_LIMIT = 32 * 1024 * 1024;

export function buildApp({ db, webDist, now: clock = () => new Date() }: AppOptions): FastifyInstance {
  const app = Fastify({ bodyLimit: BODY_LIMIT });
  const now = () => clock().toISOString();
  const versions = createVersions(db, clock);

  const sql = {
    get: db.prepare('SELECT * FROM projects WHERE id = ?'),
    rev: db.prepare('SELECT rev, deleted_at FROM projects WHERE id = ?'),
    list: db.prepare('SELECT id, name, rev, created_at, updated_at, deleted_at, last_opened_at FROM projects ORDER BY updated_at DESC'),
    insert: db.prepare('INSERT INTO projects (id, name, data, rev, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'),
    write: db.prepare('UPDATE projects SET name = ?, data = ?, rev = rev + 1, updated_at = ?, write_id = ? WHERE id = ? AND rev = ?'),
    opened: db.prepare('UPDATE projects SET last_opened_at = ? WHERE id = ?'),
    softDelete: db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL'),
    restore: db.prepare('UPDATE projects SET deleted_at = NULL WHERE id = ?'),
    hardDelete: db.prepare('DELETE FROM projects WHERE id = ?'),
  };

  const find = (id: string) => sql.get.get(id) as Row | undefined;

  /**
   * Writes a whole document as the next rev, only if `rev` is still `baseRev`.
   * `rev` counts writes of the current state; it is not a Версия.
   * `writeId` is the client's name for this write, kept until the next one
   * (#82). Returns the new rev, or null when another write got there first.
   */
  const write = (id: string, data: Project, baseRev: number, writeId: string | null = null): number | null => {
    const { changes } = sql.write.run(data.name, JSON.stringify(data), now(), writeId, id, baseRev);
    return changes ? baseRev + 1 : null;
  };

  const invalid = (reply: FastifyReply, errors: ProjectError[]) => reply.code(400).send({ error: 'invalid', errors });
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not-found', message: 'Няма такъв Проект.' });
  const deleted = (reply: FastifyReply) => reply.code(410).send({ error: 'deleted', message: 'Проектът е изтрит.' });
  const noLabel = (reply: FastifyReply) => reply.code(400).send({ error: 'label', message: 'Версията трябва да има име.' });
  const noVersion = (reply: FastifyReply) => reply.code(404).send({ error: 'not-found', message: 'Няма такава Версия.' });
  const storedInvalid = (reply: FastifyReply, errors: ProjectError[]) => reply.code(500).send({ error: 'stored-invalid', errors });

  app.get('/api/health', async () => ({ ok: true, schema: SCHEMA_VERSION }));

  app.get('/api/projects', async () => (sql.list.all() as unknown as Row[]).map(meta));

  app.post<{ Body: { name?: string; from?: string; data?: unknown; versionId?: unknown } }>('/api/projects', async (req, reply) => {
    const { name, from } = req.body ?? {};
    const t = now();
    let data: Project;
    if (from === 'empty') data = emptyProject();
    else if (from === 'sample') data = sampleProject();
    else if (from === 'json') {
      const read = readProject(req.body.data);
      if (!read.ok) return invalid(reply, read.errors);
      data = read.project;
    } else if (from === 'version') {
      // „Нов Вариант от тази Версия“: a separate Project; the one the Версия belongs to is not touched
      const { versionId } = req.body;
      if (typeof versionId !== 'string') return reply.code(400).send({ error: 'versionId', message: 'Липсва versionId.' });
      const v = versions.byId(versionId);
      const src = v && find(v.projectId);
      if (!v || !src) return noVersion(reply);
      if (src.deleted_at) return deleted(reply);
      const read = readVersion(v);
      if (!read.ok) return storedInvalid(reply, read.errors);
      const origin = { projectId: src.id, name: src.name, at: t, versionId: v.id, versionName: versionName(v) };
      data = { ...read.project, name: `${src.name} (вариант)`, origin };
    } else return reply.code(400).send({ error: 'from', message: `Непознат източник „${from}“: очаква се empty, sample, json или version.` });
    const given = cleanText(name);
    if (given) data.name = given;

    const id = randomUUID();
    sql.insert.run(id, data.name, JSON.stringify(data), t, t);
    return reply.code(201).send(meta(find(id)!));
  });

  app.get<IdParams>('/api/projects/:id', async (req, reply) => {
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    const read = readStored(row);
    if (!read.ok) return storedInvalid(reply, read.errors);
    sql.opened.run(now(), row.id);
    // writeId: a client that wrote and did not hear back (a reload) sees that its write was taken (#82)
    return { ...meta(row), writeId: row.write_id, data: read.project };
  });

  // what the open Project polls every 30 s and on focus (§4.3 т. 3): its rev and whether it is deleted, not
  // the document nor the whole list; not an opening, so it does not hold off the 90-day cleanup of an Изтрит Проект
  app.get<IdParams>('/api/projects/:id/rev', async (req, reply) => {
    const row = sql.rev.get(req.params.id) as Pick<Row, 'rev' | 'deleted_at'> | undefined;
    if (!row) return notFound(reply);
    return { rev: row.rev, deletedAt: row.deleted_at };
  });

  app.put<IdParams & { Body: { data?: unknown; baseRev?: unknown; writeId?: unknown; device?: unknown; keep?: unknown } }>('/api/projects/:id', async (req, reply) => {
    const { data, baseRev, writeId = null } = req.body ?? {};
    if (typeof baseRev !== 'number' || !Number.isInteger(baseRev)) return reply.code(400).send({ error: 'baseRev', message: 'Липсва baseRev.' });
    if (writeId !== null && (typeof writeId !== 'string' || !writeId || writeId.length > 100)) {
      return reply.code(400).send({ error: 'writeId', message: 'writeId трябва да е непразен низ до 100 знака.' });
    }
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (isOlderSchema(data)) {
      // a client from before a deploy: it reloads, migrates its buffer and sends again
      return reply.code(409).send({ error: 'reload', schema: SCHEMA_VERSION, message: `Нужно презареждане: сървърът пише схема v${SCHEMA_VERSION}. Презаредете страницата.` });
    }
    const read = readProject(data);
    if (!read.ok) return invalid(reply, read.errors);
    if (row.deleted_at) {
      // a write into an Изтрит Проект does not bring it back: what was sent is kept as an Автоматична Версия
      // of the rev it was edited from (§4.4 т. 4)
      versions.auto(row.id, baseRev, JSON.stringify(read.project), 'запис в Изтрит Проект');
      return deleted(reply);
    }
    // a retry of the write taken last, whose answer was lost: the same client, so it goes on top, not as a Конфликт (#82)
    const retry = writeId !== null && writeId === row.write_id;
    if (baseRev !== row.rev && !retry) {
      // a Конфликт: the document turned away is kept, whichever state the user then picks
      const device = cleanText(req.body.device);
      versions.auto(row.id, baseRev, JSON.stringify(read.project), `преди Конфликт${device ? `, от ${device}` : ''}`);
      return conflict(reply, row);
    }
    // the state before this write: always when the client asks (`keep`, „Презапиши с моето“), else at most every 10 minutes
    const keep = cleanText(req.body.keep);
    if (keep) versions.auto(row.id, row.rev, row.data, keep);
    else versions.autoIfDue(row.id, row.rev, row.data);
    const rev = write(row.id, read.project, row.rev, writeId);
    if (rev === null) return conflict(reply, find(row.id)!);
    return { rev };
  });

  app.patch<IdParams & { Body: { name?: unknown } }>('/api/projects/:id', async (req, reply) => {
    const name = cleanText(req.body?.name);
    if (!name) return reply.code(400).send({ error: 'name', message: 'Името не може да е празно.' });
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (row.deleted_at) return deleted(reply);
    const read = readStored(row);
    if (!read.ok) return storedInvalid(reply, read.errors);
    const rev = write(row.id, { ...read.project, name }, row.rev);
    if (rev === null) return conflict(reply, find(row.id)!);
    return meta(find(row.id)!);
  });

  app.post<IdParams & { Body: { name?: unknown } }>('/api/projects/:id/duplicate', async (req, reply) => {
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (row.deleted_at) return deleted(reply);
    const read = readStored(row);
    if (!read.ok) return storedInvalid(reply, read.errors);
    const name = cleanText(req.body?.name) ?? `${row.name} (вариант)`;
    const t = now();
    const data: Project = { ...read.project, name, origin: { projectId: row.id, name: row.name, at: t } };
    const id = randomUUID();
    sql.insert.run(id, name, JSON.stringify(data), t, t);
    return reply.code(201).send(meta(find(id)!));
  });

  app.delete<IdParams & { Querystring: { forever?: string } }>('/api/projects/:id', async (req, reply) => {
    const { id } = req.params;
    if (!find(id)) return notFound(reply);
    if (req.query.forever === '1') {
      // „Изтрий завинаги“ takes the Версии with it
      transaction(db, () => {
        versions.removeAll(id);
        sql.hardDelete.run(id);
      });
    } else sql.softDelete.run(now(), id);
    return reply.code(204).send();
  });

  // brings an Изтрит Проект back as it was; its Версии were never touched by the soft delete
  app.post<IdParams>('/api/projects/:id/restore', async (req, reply) => {
    if (!find(req.params.id)) return notFound(reply);
    sql.restore.run(req.params.id);
    return meta(find(req.params.id)!);
  });

  // --- Версии (§4.2, §4.3 т. 5–8)

  app.get<IdParams>('/api/projects/:id/versions', async (req, reply) => {
    if (!find(req.params.id)) return notFound(reply);
    return versions.list(req.params.id);
  });

  app.get<VersionParams>('/api/projects/:id/versions/:vid', async (req, reply) => {
    if (!find(req.params.id)) return notFound(reply);
    const v = versions.get(req.params.id, req.params.vid);
    if (!v) return noVersion(reply);
    const read = readVersion(v);
    if (!read.ok) return storedInvalid(reply, read.errors);
    return { ...v, data: read.project };
  });

  app.post<IdParams & { Body: { label?: unknown } }>('/api/projects/:id/versions', async (req, reply) => {
    const label = cleanText(req.body?.label);
    if (!label) return noLabel(reply);
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (row.deleted_at) return deleted(reply);
    return reply.code(201).send(versions.named(row.id, row.rev, row.data, label));
  });

  app.patch<VersionParams & { Body: { label?: unknown } }>('/api/projects/:id/versions/:vid', async (req, reply) => {
    const label = cleanText(req.body?.label);
    if (!label) return noLabel(reply);
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (row.deleted_at) return deleted(reply);
    return versions.rename(row.id, req.params.vid, label) ?? noVersion(reply);
  });

  app.delete<VersionParams>('/api/projects/:id/versions/:vid', async (req, reply) => {
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (row.deleted_at) return deleted(reply);
    if (!versions.remove(row.id, req.params.vid)) return noVersion(reply);
    return reply.code(204).send();
  });

  app.post<VersionParams>('/api/projects/:id/versions/:vid/restore', async (req, reply) => {
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (row.deleted_at) return deleted(reply);
    const v = versions.get(row.id, req.params.vid);
    if (!v) return noVersion(reply);
    const read = readVersion(v);
    if (!read.ok) return storedInvalid(reply, read.errors);
    versions.auto(row.id, row.rev, row.data, `преди възстановяване на „${versionName(v)}“`);
    // the Project keeps its current name: a rename is not undone by a restore
    const restored = { ...read.project, name: row.name };
    if (write(row.id, restored, row.rev) === null) return conflict(reply, find(row.id)!);
    const after = find(row.id)!;
    return { ...meta(after), writeId: after.write_id, data: restored };
  });

  /**
   * The Версия a printed Пакет за изпълнение names (§13 т. 6), the CSV of the
   * сметка with `what: 'bom'` (§12 т. 10), or the one a Повторен внос goes back to
   * with `what: 'import'` (§14 т. 9): the state on the server, kept as an
   * Автоматична Версия when it changed since the newest Версия, or else that
   * newest Версия.
   */
  app.post<IdParams & { Body: { what?: unknown } }>('/api/projects/:id/print', async (req, reply) => {
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    if (row.deleted_at) return deleted(reply);
    const what = req.body?.what;
    const why = what === 'bom' ? 'изтегляне на Количествена сметка' : what === 'import' ? 'преди Повторен внос' : 'печат на Пакет за изпълнение';
    return versions.auto(row.id, row.rev, row.data, why) ?? versions.list(row.id)[0]!;
  });

  registerMcp(app, { db });

  app.all('/api/*', async (_req, reply) => notFound(reply));

  if (webDist) app.register(fastifyStatic, { root: webDist });

  return app;
}

/** A Project as the list shows it: everything but `data`. */
function meta(r: Row) {
  return {
    id: r.id, name: r.name, rev: r.rev,
    createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, lastOpenedAt: r.last_opened_at,
  };
}

/** A Версия kept in an older schema is migrated on read; the Версия itself stays as it was. */
function readVersion(v: { data: string }) {
  return readProject(JSON.parse(v.data));
}

/** Stored documents may be from an older schema; they are migrated on read, never rewritten in place. */
function readStored(row: Row) {
  return readProject(JSON.parse(row.data));
}

function conflict(reply: FastifyReply, row: Row) {
  const current = readStored(row);
  return reply.code(409).send({ error: 'conflict', rev: row.rev, data: current.ok ? current.project : null });
}

/** How a Версия is named in a stored label: its own name, or the time it was made, as the user reads clocks (Sofia). */
function versionName(v: VersionMeta): string {
  if (v.label) return v.label;
  const at = new Date(v.createdAt).toLocaleString('bg-BG', {
    timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  return `Версия от ${at.replace(/\s*г\.,?/, '')}`;
}

/** A name or label as given, trimmed; null when it is missing or blank. */
function cleanText(name: unknown): string | null {
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

/**
 * A document written by a client from before a deploy: `v` below the current
 * schema. One without `v` is not from a client of this server (only the POC
 * left `v` out), so it goes to validation and gets a 400.
 */
function isOlderSchema(data: unknown): boolean {
  const v = (data as { v?: unknown } | null)?.v;
  return typeof v === 'number' && v < SCHEMA_VERSION;
}
