// The HTTP API for Projects (spec #27, §4.2). The rules for writes, Версии and
// Изтрити Проекти are in `projects.ts`; here a request is read and a result is
// turned into a status code.
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import fastifyStatic from '@fastify/static';
import { emptyProject, readProject, sampleProject, SCHEMA_VERSION, type Project } from '@electro/shared';
import { registerAccess, type Access } from './access.ts';
import type { Db } from './db.ts';
import { registerMcp } from './mcp/index.ts';
import { createProjects, type Refusal } from './projects.ts';
import { reviewOf } from './review.ts';

export interface AppOptions {
  db: Db;
  /** The built frontend (`web/dist`); served next to the API when given. */
  webDist?: string;
  /** the clock; tests set it to step over the 10 minutes between Автоматични Версии */
  now?: () => Date;
  /** Cloudflare Access; without it nothing gets in through Cloudflare */
  access?: Access;
}

type IdParams = { Params: { id: string } };
type VersionParams = { Params: { id: string; vid: string } };

/** A whole Project is a few MB at most; Fastify's default of 1 MB is too tight. */
const BODY_LIMIT = 32 * 1024 * 1024;

export function buildApp({ db, webDist, now = () => new Date(), access }: AppOptions): FastifyInstance {
  const app = Fastify({ bodyLimit: BODY_LIMIT });
  const projects = createProjects(db, now);
  registerAccess(app, access);

  app.get('/api/health', async () => ({ ok: true, schema: SCHEMA_VERSION }));

  app.get('/api/projects', async () => projects.list());

  app.post<{ Body: { name?: string; from?: string; data?: unknown; versionId?: unknown } }>('/api/projects', async (req, reply) => {
    const { from } = req.body ?? {};
    const name = cleanText(req.body?.name);
    if (from === 'version') {
      const { versionId } = req.body;
      if (typeof versionId !== 'string') return badRequest(reply, 'versionId', 'Липсва versionId.');
      return send(reply, projects.createFromVersion(versionId, name), 201);
    }
    let data: Project;
    if (from === 'empty') data = emptyProject();
    else if (from === 'sample') data = sampleProject();
    else if (from === 'json') {
      const read = readProject(req.body.data);
      if (!read.ok) return refuse(reply, { refused: 'invalid', errors: read.errors });
      data = read.project;
    } else return badRequest(reply, 'from', `Непознат източник „${from}“: очаква се empty, sample, json или version.`);
    if (name) data.name = name;
    return reply.code(201).send(projects.create(data));
  });

  // writeId: a client that wrote and did not hear back (a reload) sees that its write was taken (#82)
  app.get<IdParams>('/api/projects/:id', async (req, reply) => send(reply, projects.open(req.params.id)));

  // what the open Project polls every 30 s and on focus (§4.3 т. 3): its rev and whether it is deleted, not
  // the document nor the whole list; not an opening, so it does not hold off the 90-day cleanup of an Изтрит Проект
  app.get<IdParams>('/api/projects/:id/rev', async (req, reply) => send(reply, projects.rev(req.params.id)));

  app.put<IdParams & { Body: { data?: unknown; baseRev?: unknown; writeId?: unknown; device?: unknown; keep?: unknown } }>('/api/projects/:id', async (req, reply) => {
    const { data, baseRev, writeId = null, device, keep } = req.body ?? {};
    if (typeof baseRev !== 'number' || !Number.isInteger(baseRev)) return badRequest(reply, 'baseRev', 'Липсва baseRev.');
    if (writeId !== null && (typeof writeId !== 'string' || !writeId || writeId.length > 100)) {
      return badRequest(reply, 'writeId', 'writeId трябва да е непразен низ до 100 знака.');
    }
    return send(reply, projects.save(req.params.id, { data, baseRev, writeId, device: cleanText(device), keep: cleanText(keep) }));
  });

  app.patch<IdParams & { Body: { name?: unknown } }>('/api/projects/:id', async (req, reply) => {
    const name = cleanText(req.body?.name);
    if (!name) return badRequest(reply, 'name', 'Името не може да е празно.');
    return send(reply, projects.rename(req.params.id, name));
  });

  // the switch „Claude може да пише“ in the properties of a Вариант (ADR 0005); only the app has it, MCP does not
  app.put<IdParams & { Body: { working?: unknown } }>('/api/projects/:id/working', async (req, reply) => {
    const working = req.body?.working;
    if (typeof working !== 'boolean') return badRequest(reply, 'working', 'working трябва да е true или false.');
    return send(reply, projects.setWorking(req.params.id, working));
  });

  app.post<IdParams & { Body: { name?: unknown } }>('/api/projects/:id/duplicate', async (req, reply) =>
    send(reply, projects.duplicate(req.params.id, cleanText(req.body?.name)), 201));

  app.delete<IdParams & { Querystring: { forever?: string } }>('/api/projects/:id', async (req, reply) => {
    const { id } = req.params;
    return send(reply, req.query.forever === '1' ? projects.removeForever(id) : projects.remove(id), 204);
  });

  app.post<IdParams>('/api/projects/:id/restore', async (req, reply) => send(reply, projects.undelete(req.params.id)));

  // --- Версии (§4.2, §4.3 т. 5–8)

  app.get<IdParams>('/api/projects/:id/versions', async (req, reply) => send(reply, projects.versions(req.params.id)));

  app.get<VersionParams>('/api/projects/:id/versions/:vid', async (req, reply) =>
    send(reply, projects.version(req.params.id, req.params.vid)));

  app.post<IdParams & { Body: { label?: unknown } }>('/api/projects/:id/versions', async (req, reply) => {
    const label = cleanText(req.body?.label);
    if (!label) return noLabel(reply);
    return send(reply, projects.saveVersion(req.params.id, label), 201);
  });

  app.patch<VersionParams & { Body: { label?: unknown } }>('/api/projects/:id/versions/:vid', async (req, reply) => {
    const label = cleanText(req.body?.label);
    if (!label) return noLabel(reply);
    return send(reply, projects.renameVersion(req.params.id, req.params.vid, label));
  });

  app.delete<VersionParams>('/api/projects/:id/versions/:vid', async (req, reply) =>
    send(reply, projects.removeVersion(req.params.id, req.params.vid), 204));

  app.post<VersionParams>('/api/projects/:id/versions/:vid/restore', async (req, reply) =>
    send(reply, projects.restoreVersion(req.params.id, req.params.vid)));

  app.post<IdParams & { Body: { what?: unknown } }>('/api/projects/:id/print', async (req, reply) => {
    const what = req.body?.what;
    return send(reply, projects.print(req.params.id, what === 'bom' || what === 'import' ? what : 'print'));
  });

  // --- the Предложена промяна of Claude (ADR 0005): only the app applies or rejects it, MCP does not

  app.get<IdParams>('/api/projects/:id/proposal', async (req, reply) => {
    const found = projects.proposal(req.params.id);
    if (!found.ok) return refuse(reply, found);
    const { base, ...proposal } = found.value;
    return { ...proposal, ...reviewOf(base, proposal.data) };
  });

  for (const [what, run] of [['apply', projects.applyProposal], ['reject', projects.rejectProposal]] as const) {
    app.post<IdParams & { Body: { state?: unknown } }>(`/api/projects/:id/proposal/${what}`, async (req, reply) => {
      const state = req.body?.state;
      if (typeof state !== 'string') return badRequest(reply, 'state', 'Липсва state.');
      return send(reply, run(req.params.id, state), what === 'reject' ? 204 : 200);
    });
  }

  registerMcp(app, projects.claude);

  app.all('/api/*', async (_req, reply) => refuse(reply, { refused: 'not-found' }));

  if (webDist) app.register(fastifyStatic, { root: webDist });

  return app;
}

/** Answers with the value of a result under `code`, or with its refusal. */
function send(reply: FastifyReply, result: { ok: true; value: unknown } | ({ ok: false } & Refusal), code = 200) {
  if (!result.ok) return refuse(reply, result);
  return code === 204 ? reply.code(204).send() : reply.code(code).send(result.value);
}

function refuse(reply: FastifyReply, r: Refusal) {
  switch (r.refused) {
    case 'not-found': return reply.code(404).send({ error: 'not-found', message: 'Няма такъв Проект.' });
    case 'no-version': return reply.code(404).send({ error: 'not-found', message: 'Няма такава Версия.' });
    case 'deleted': return reply.code(410).send({ error: 'deleted', message: 'Проектът е изтрит.' });
    case 'invalid': return reply.code(400).send({ error: 'invalid', errors: r.errors });
    case 'stored-invalid': return reply.code(500).send({ error: 'stored-invalid', errors: r.errors });
    case 'conflict': return reply.code(409).send({ error: 'conflict', rev: r.rev, data: r.data });
    case 'not-variant': return reply.code(409).send({ error: 'not-variant', message: 'Само във Вариант може да се разреши на Claude да пише. Дублирайте Проекта.' });
    case 'no-proposal': return reply.code(404).send({ error: 'no-proposal', message: 'Предложената промяна вече я няма: приложена е или е отхвърлена.' });
    case 'proposal-changed': return reply.code(409).send({ error: 'proposal-changed', message: 'Claude е променил Предложената промяна, след като я отворихте. Прегледайте я отново.' });
    case 'proposal-stale': return reply.code(409).send({
      error: 'proposal-stale',
      message: 'Предложената промяна не може да се приложи: Проектът е променен, след като Claude я подготви, и тези промени щяха да изчезнат. Кажете на Claude да я направи наново.',
    });
    // only a write of Claude is refused so, and those come through MCP
    case 'proposal-waits': return reply.code(409).send({ error: 'proposal-waits', message: 'Проектът има Предложена промяна.' });
    // the client reloads, migrates its buffer and sends again
    case 'reload': return reply.code(409).send({
      error: 'reload', schema: SCHEMA_VERSION,
      message: `Нужно презареждане: сървърът пише схема v${SCHEMA_VERSION}. Презаредете страницата.`,
    });
  }
}

const badRequest = (reply: FastifyReply, error: string, message: string) => reply.code(400).send({ error, message });
const noLabel = (reply: FastifyReply) => badRequest(reply, 'label', 'Версията трябва да има име.');

/** A name or label as given, trimmed; null when it is missing or blank. */
function cleanText(name: unknown): string | null {
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}
