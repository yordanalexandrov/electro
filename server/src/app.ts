// The HTTP API for Projects (spec #27, §4.2). Every document is read through
// the migration chain and validated by the zod schema in `shared/`; what is
// stored is always in the current schema.
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import { emptyProject, readProject, sampleProject, SCHEMA_VERSION, type Project, type ProjectError } from '@electro/shared';
import type { Db } from './db.ts';
// SEAM: Версии are #33's; see versions-seam.ts
import { deleteVersions, saveAutoVersion } from './versions-seam.ts';

export interface AppOptions {
  db: Db;
  /** The built frontend (`web/dist`); served next to the API when given. */
  webDist?: string;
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
}

type IdParams = { Params: { id: string } };

/** A whole Project is a few MB at most; Fastify's default of 1 MB is too tight. */
const BODY_LIMIT = 32 * 1024 * 1024;

export function buildApp({ db, webDist }: AppOptions): FastifyInstance {
  const app = Fastify({ bodyLimit: BODY_LIMIT });
  const now = () => new Date().toISOString();

  const sql = {
    get: db.prepare('SELECT * FROM projects WHERE id = ?'),
    list: db.prepare('SELECT id, name, rev, created_at, updated_at, deleted_at, last_opened_at FROM projects ORDER BY updated_at DESC'),
    insert: db.prepare('INSERT INTO projects (id, name, data, rev, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)'),
    write: db.prepare('UPDATE projects SET name = ?, data = ?, rev = rev + 1, updated_at = ? WHERE id = ? AND rev = ?'),
    opened: db.prepare('UPDATE projects SET last_opened_at = ? WHERE id = ?'),
    softDelete: db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL'),
    restore: db.prepare('UPDATE projects SET deleted_at = NULL WHERE id = ?'),
    hardDelete: db.prepare('DELETE FROM projects WHERE id = ?'),
  };

  const find = (id: string) => sql.get.get(id) as Row | undefined;

  /**
   * Writes a whole document as the next rev, only if `rev` is still `baseRev`.
   * `rev` counts writes of the current state; it is not a Версия.
   * Returns the new rev, or null when another write got there first.
   */
  const write = (id: string, data: Project, baseRev: number): number | null => {
    const { changes } = sql.write.run(data.name, JSON.stringify(data), now(), id, baseRev);
    return changes ? baseRev + 1 : null;
  };

  const invalid = (reply: FastifyReply, errors: ProjectError[]) => reply.code(400).send({ error: 'invalid', errors });
  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'not-found', message: 'Няма такъв Проект.' });
  const deleted = (reply: FastifyReply) => reply.code(410).send({ error: 'deleted', message: 'Проектът е изтрит.' });
  const storedInvalid = (reply: FastifyReply, errors: ProjectError[]) => reply.code(500).send({ error: 'stored-invalid', errors });

  app.get('/api/health', async () => ({ ok: true, schema: SCHEMA_VERSION }));

  app.get('/api/projects', async () => (sql.list.all() as unknown as Row[]).map(meta));

  app.post<{ Body: { name?: string; from?: string; data?: unknown } }>('/api/projects', async (req, reply) => {
    const { name, from } = req.body ?? {};
    let data: Project;
    if (from === 'empty') data = emptyProject();
    else if (from === 'sample') data = sampleProject();
    else if (from === 'json') {
      const read = readProject(req.body.data);
      if (!read.ok) return invalid(reply, read.errors);
      data = read.project;
    } else return reply.code(400).send({ error: 'from', message: `Непознат източник „${from}“: очаква се empty, sample или json.` });
    const given = cleanName(name);
    if (given) data.name = given;

    const id = randomUUID();
    const t = now();
    sql.insert.run(id, data.name, JSON.stringify(data), t, t);
    return reply.code(201).send(meta(find(id)!));
  });

  app.get<IdParams>('/api/projects/:id', async (req, reply) => {
    const row = find(req.params.id);
    if (!row) return notFound(reply);
    const read = readStored(row);
    if (!read.ok) return storedInvalid(reply, read.errors);
    sql.opened.run(now(), row.id);
    return { ...meta(row), data: read.project };
  });

  app.put<IdParams & { Body: { data?: unknown; baseRev?: unknown } }>('/api/projects/:id', async (req, reply) => {
    const { data, baseRev } = req.body ?? {};
    if (!Number.isInteger(baseRev)) return reply.code(400).send({ error: 'baseRev', message: 'Липсва baseRev.' });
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
      saveAutoVersion(db, row.id, baseRev as number, read.project, 'запис в Изтрит Проект'); // SEAM (#33)
      return deleted(reply);
    }
    const rev = baseRev === row.rev ? write(row.id, read.project, row.rev) : null;
    if (rev === null) return conflict(reply, find(row.id)!);
    return { rev };
  });

  app.patch<IdParams & { Body: { name?: unknown } }>('/api/projects/:id', async (req, reply) => {
    const name = cleanName(req.body?.name);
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
    const name = cleanName(req.body?.name) ?? `${row.name} (вариант)`;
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
      db.exec('BEGIN');
      try {
        deleteVersions(db, id); // SEAM (#33)
        sql.hardDelete.run(id);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    } else sql.softDelete.run(now(), id);
    return reply.code(204).send();
  });

  // brings an Изтрит Проект back as it was; its Версии were never touched by the soft delete
  app.post<IdParams>('/api/projects/:id/restore', async (req, reply) => {
    if (!find(req.params.id)) return notFound(reply);
    sql.restore.run(req.params.id);
    return meta(find(req.params.id)!);
  });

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

/** Stored documents may be from an older schema; they are migrated on read, never rewritten in place. */
function readStored(row: Row) {
  return readProject(JSON.parse(row.data));
}

function conflict(reply: FastifyReply, row: Row) {
  const current = readStored(row);
  return reply.code(409).send({ error: 'conflict', rev: row.rev, data: current.ok ? current.project : null });
}

/** A Project name as given, trimmed; null when it is missing or blank. */
function cleanName(name: unknown): string | null {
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
