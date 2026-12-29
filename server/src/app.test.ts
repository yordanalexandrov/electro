import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import { openDb, type Db } from './db.ts';
import { createVersions } from './versions.ts';

let app: FastifyInstance;
let db: Db;

beforeEach(async () => {
  db = openDb(':memory:');
  app = buildApp({ db });
  await app.ready();
});
afterEach(() => app.close());

describe('/api/health', () => {
  it('reports the schema version the server writes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, schema: 23 });
  });
});

async function create(body: object) {
  const res = await app.inject({ method: 'POST', url: '/api/projects', payload: body });
  return { status: res.statusCode, body: res.json() };
}

describe('POST /api/projects', () => {
  it('creates an empty Project that reads back at rev 1 in the current schema', async () => {
    const { status, body } = await create({ name: 'Баня', from: 'empty' });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: 'Баня', rev: 1 });

    const res = await app.inject({ method: 'GET', url: `/api/projects/${body.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: body.id, name: 'Баня', rev: 1,
      data: { v: 23, name: 'Баня', layout: { walls: [] }, devices: [], cables: [] },
    });
  });

  it('imports JSON from an older schema, migrated to the current one', async () => {
    const v3 = { v: 3, name: 'Стар', H: 2.7, walls: [wall], devices: [], cables: [], seq: {} };
    const { status, body } = await create({ from: 'json', data: v3 });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: 'Стар', rev: 1 });
    expect(await get(body.id)).toMatchObject({ data: { v: 23, layout: { H: 2.7, walls: [wall] } } });
  });

  it('imports the Project the POC kept in localStorage, which has no `v`, as a new Project (#35)', async () => {
    const poc = { name: 'Рила', H: 2.6, walls: [wall], doors: [], rooms: [], furniture: [], devices: [], cables: [], seq: {} };
    const { status, body } = await create({ from: 'json', name: poc.name, data: poc });
    expect(status).toBe(201);
    expect(await get(body.id)).toMatchObject({ name: 'Рила', rev: 1, data: { v: 23, layout: { H: 2.6, walls: [wall] } } });
  });

  it('refuses invalid JSON with 400 and the list of errors, and creates nothing', async () => {
    const { status, body } = await create({ from: 'json', data: { v: 4, layout: { walls: [{ id: 'W1' }] } } });
    expect(status).toBe(400);
    expect(body.error).toBe('invalid');
    expect(body.errors).toContainEqual({ path: 'layout.walls[0].x1', message: 'Липсва задължително поле.' });
    expect((await app.inject({ method: 'GET', url: '/api/projects' })).json()).toEqual([]);
  });

  it('refuses an unknown source with 400', async () => {
    expect((await create({ from: 'nope' })).status).toBe(400);
    expect((await create({ from: 'version' })).status).toBe(400); // without versionId
  });

  it('creates the sample flat', async () => {
    const { status, body } = await create({ from: 'sample' });
    expect(status).toBe(201);
    const { data } = await get(body.id);
    expect(data.layout.walls).toHaveLength(8);
    expect(data.cables).toHaveLength(26);
  });

  it('names the Project from the request over the one in the JSON', async () => {
    const { body } = await create({ name: 'Вариант Б', from: 'json', data: { v: 4, name: 'Вариант А', layout: { walls: [] } } });
    expect(body.name).toBe('Вариант Б');
    expect((await get(body.id)).data.name).toBe('Вариант Б');
  });
});

const wall = { id: 'W1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1, material: 'brick' };

async function put(id: string, payload: object) {
  const res = await app.inject({ method: 'PUT', url: `/api/projects/${id}`, payload });
  return { status: res.statusCode, body: res.json() };
}

async function list() {
  return (await app.inject({ method: 'GET', url: '/api/projects' })).json();
}

/** the Версии of a Project through the API, newest first */
async function versionsOf(id: string) {
  const res = await app.inject({ method: 'GET', url: `/api/projects/${id}/versions` });
  expect(res.statusCode).toBe(200);
  return res.json();
}

async function get(id: string) {
  return (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json();
}

describe('PUT /api/projects/:id', () => {
  it('saves the document and raises rev on every write', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = { ...(await get(p.id)).data, layout: { H: 2.5, walls: [wall] } };

    expect(await put(p.id, { data, baseRev: 1 })).toEqual({ status: 200, body: { rev: 2 } });
    expect(await put(p.id, { data, baseRev: 2 })).toEqual({ status: 200, body: { rev: 3 } });
    expect(await get(p.id)).toMatchObject({ rev: 3, data: { layout: { H: 2.5, walls: [wall] } } });
  });

  it('answers a stale baseRev with 409 and the current state, and keeps it', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const theirs = { ...(await get(p.id)).data, layout: { walls: [wall] } };
    await put(p.id, { data: theirs, baseRev: 1 });

    const mine = { ...theirs, name: 'Моята баня' };
    const { status, body } = await put(p.id, { data: mine, baseRev: 1 });
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: 'conflict', rev: 2, data: { name: 'Баня', layout: { walls: [wall] } } });
    expect(await get(p.id)).toMatchObject({ rev: 2, name: 'Баня' });
  });

  it('keeps the writeId of the last write it took with the rev, so a client that did not hear back can tell (#82)', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    expect(await get(p.id)).toMatchObject({ rev: 1, writeId: null });

    expect((await put(p.id, { data, baseRev: 1, writeId: 'w-1' })).body).toEqual({ rev: 2 });
    expect(await get(p.id)).toMatchObject({ rev: 2, writeId: 'w-1' });

    // a refused write leaves the last one taken
    expect((await put(p.id, { data, baseRev: 1, writeId: 'w-2' })).status).toBe(409);
    expect(await get(p.id)).toMatchObject({ rev: 2, writeId: 'w-1' });

    // a write without one, a rename or a restored Версия is not that client's write
    await put(p.id, { data, baseRev: 2 });
    expect(await get(p.id)).toMatchObject({ rev: 3, writeId: null });
    await put(p.id, { data, baseRev: 3, writeId: 'w-3' });
    await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { name: 'Голяма баня' } });
    expect(await get(p.id)).toMatchObject({ rev: 5, writeId: null });
  });

  it('takes a retry of the write it already took on top of it, not as a Конфликт (#82)', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    await put(p.id, { data, baseRev: 1, writeId: 'w-1' });
    // the answer was lost; the retry carries what changed since, with the same baseRev and writeId
    const more = { ...data, name: 'Моята баня' };
    expect(await put(p.id, { data: more, baseRev: 1, writeId: 'w-1' })).toEqual({ status: 200, body: { rev: 3 } });
    expect(await get(p.id)).toMatchObject({ rev: 3, name: 'Моята баня', writeId: 'w-1' });
    expect(await versionsOf(p.id)).not.toContainEqual(expect.objectContaining({ label: expect.stringContaining('Конфликт') }));
  });

  it('refuses a writeId that is not a short string with 400', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    expect((await put(p.id, { data, baseRev: 1, writeId: 7 })).status).toBe(400);
    expect((await put(p.id, { data, baseRev: 1, writeId: '' })).status).toBe(400);
    expect((await put(p.id, { data, baseRev: 1, writeId: 'x'.repeat(101) })).status).toBe(400);
    expect(await get(p.id)).toMatchObject({ rev: 1 });
  });

  it('answers a write from an older schema with 409 „нужно презареждане“, even with the right baseRev', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const v3 = { v: 3, name: 'Баня', H: 2.6, walls: [wall], devices: [], cables: [], seq: {} };

    const { status, body } = await put(p.id, { data: v3, baseRev: 1 });
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: 'reload', schema: 23 });
    expect(await get(p.id)).toMatchObject({ rev: 1, data: { layout: { walls: [] } } });
  });

  it('answers 404 for a missing Project and 400 for a write without baseRev', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    expect((await app.inject({ method: 'GET', url: '/api/projects/nope' })).statusCode).toBe(404);
    expect((await put('nope', { data, baseRev: 1 })).status).toBe(404);
    expect((await put(p.id, { data })).status).toBe(400);
  });

  it('refuses a document without `v` with 400, not as an old client', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const { status, body } = await put(p.id, { data: {}, baseRev: 1 });
    expect(status).toBe(400);
    expect(body.error).toBe('invalid');
  });

  it('refuses an invalid document with 400 and the list of errors', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = { ...(await get(p.id)).data, devices: [{ id: 'D1', type: 'box', name: 'РК1', wallId: 'W9', t: 0.5, z: 2.4 }] };

    const { status, body } = await put(p.id, { data, baseRev: 1 });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'invalid', errors: [{ path: 'devices[0].wallId', message: 'Няма стена „W9“.' }] });
    expect(await get(p.id)).toMatchObject({ rev: 1 });
  });
});

describe('PATCH /api/projects/:id', () => {
  it('renames the Project in the list and in the document, as a new rev', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const res = await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { name: 'Голяма баня' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: 'Голяма баня', rev: 2 });
    expect(await get(p.id)).toMatchObject({ name: 'Голяма баня', rev: 2, data: { name: 'Голяма баня' } });
  });

  it('refuses an empty name', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const res = await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { name: '  ' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('DELETE /api/projects/:id', () => {
  it('deletes softly: the Project stays in the list as Изтрит and refuses writes with 410', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    const res = await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });
    expect(res.statusCode).toBe(204);

    const [listed] = await list();
    expect(listed).toMatchObject({ id: p.id, name: 'Баня' });
    expect(listed.deletedAt).toEqual(expect.any(String));
    expect(listed).not.toHaveProperty('data');
    expect((await put(p.id, { data, baseRev: 1 })).status).toBe(410);
    expect((await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { name: 'Друга' } })).statusCode).toBe(410);
  });

  it('keeps a write into an Изтрит Проект as an Автоматична Версия and answers 410, without bringing it back', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = { ...(await get(p.id)).data, layout: { H: 2.5, walls: [wall] } };
    await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });

    const res = await put(p.id, { data, baseRev: 1 });
    expect(res.status).toBe(410);
    expect(res.body).toMatchObject({ error: 'deleted' });

    const versions = await versionsOf(p.id);
    expect(versions).toMatchObject([{ kind: 'auto', rev: 1, label: 'запис в Изтрит Проект' }]);
    const kept = (await app.inject({ method: 'GET', url: `/api/projects/${p.id}/versions/${versions[0].id}` })).json();
    expect(kept.data).toMatchObject({ layout: { H: 2.5, walls: [wall] } });
    const [listed] = await list();
    expect(listed.deletedAt).toEqual(expect.any(String));
    expect(await get(p.id)).toMatchObject({ rev: 1, data: { layout: { walls: [] } } });
  });

  it('marks that Версия with the rev the changes were made on', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    await put(p.id, { data, baseRev: 1 });
    await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });
    const mine = { ...data, layout: { H: 2.5, walls: [wall] } };
    expect((await put(p.id, { data: mine, baseRev: 1 })).status).toBe(410);
    expect((await versionsOf(p.id))[0]).toMatchObject({ rev: 1, label: 'запис в Изтрит Проект' });
  });

  it('keeps nothing from an invalid write into an Изтрит Проект', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });
    const res = await put(p.id, { data: { v: 23, name: 'Баня', layout: 'нищо' }, baseRev: 1 });
    expect(res.status).toBe(400);
    expect(await versionsOf(p.id)).toEqual([]);
  });

  it('restores an Изтрит Проект together with its Версии, and it takes writes again', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = { ...(await get(p.id)).data, layout: { H: 2.5, walls: [wall] } };
    await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });
    await put(p.id, { data, baseRev: 1 });

    const res = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/restore` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: p.id, name: 'Баня', rev: 1, deletedAt: null });
    expect((await list())[0].deletedAt).toBeNull();
    expect(await versionsOf(p.id)).toMatchObject([{ kind: 'auto', label: 'запис в Изтрит Проект' }]);
    expect(await put(p.id, { data, baseRev: 1 })).toEqual({ status: 200, body: { rev: 2 } });
  });

  it('answers a restore of an unknown Project with 404, and of a live one with the Project as it is', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/projects/няма/restore' })).statusCode).toBe(404);
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const res = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/restore` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: p.id, deletedAt: null });
  });

  it('deletes forever together with the Версии', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const { body: other } = await create({ name: 'Кухня', from: 'empty' });
    for (const id of [p.id, other.id]) {
      const data = { ...(await get(id)).data, layout: { H: 2.5, walls: [wall] } };
      await app.inject({ method: 'DELETE', url: `/api/projects/${id}` });
      await put(id, { data, baseRev: 1 });
    }
    await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}?forever=1` });
    // the Проект is gone, so its Версии can only be looked for in the store
    const store = createVersions(db, () => new Date());
    expect(store.list(p.id)).toEqual([]);
    expect(store.list(other.id)).toHaveLength(1);
  });

  it('deletes forever with ?forever=1', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const res = await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}?forever=1` });
    expect(res.statusCode).toBe(204);
    expect(await list()).toEqual([]);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${p.id}` })).statusCode).toBe(404);
  });
});

describe('GET /api/projects/:id', () => {
  it('records when the Project was last opened, for the 90-day cleanup of Изтрити', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const listed = async () => (await list())[0];
    expect((await listed()).lastOpenedAt).toBeNull();

    const before = new Date().toISOString();
    await get(p.id);
    const first = (await listed()).lastOpenedAt;
    expect(first >= before).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    await get(p.id);
    expect((await listed()).lastOpenedAt > first).toBe(true);
  });

  it('migrates a Project stored in an older schema on read and leaves the stored row as it was', async () => {
    // a Project written before the v4 deploy is still v3 in the database
    const { body: p } = await create({ name: 'Рила', from: 'empty' });
    const v3 = JSON.stringify({ v: 3, name: 'Рила', H: 2.7, walls: [wall], devices: [], cables: [], seq: {} });
    db.prepare('UPDATE projects SET data = ? WHERE id = ?').run(v3, p.id);

    expect(await get(p.id)).toMatchObject({ rev: 1, data: { v: 23, name: 'Рила', layout: { H: 2.7, walls: [wall] } } });
    expect((db.prepare('SELECT data FROM projects WHERE id = ?').get(p.id) as { data: string }).data).toBe(v3);
  });

  it('answers 500 with the list of errors when the stored document is not valid', async () => {
    const { body: p } = await create({ name: 'Рила', from: 'empty' });
    db.prepare('UPDATE projects SET data = ? WHERE id = ?').run('{"v":21}', p.id);
    const res = await app.inject({ method: 'GET', url: `/api/projects/${p.id}` });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ error: 'stored-invalid', errors: expect.any(Array) });
    expect(res.json().errors).not.toEqual([]);
  });
});

describe('GET /api/projects/:id/rev', () => {
  it('answers with the rev and whether the Project is deleted, without the document (§4.3 т. 3)', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    await put(p.id, { data: { ...(await get(p.id)).data, name: 'Баня 2' }, baseRev: 1 });

    const res = await app.inject({ method: 'GET', url: `/api/projects/${p.id}/rev` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ rev: 2, deletedAt: null, proposal: null });

    await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });
    const gone = (await app.inject({ method: 'GET', url: `/api/projects/${p.id}/rev` })).json();
    expect(gone.rev).toBe(2);
    expect(typeof gone.deletedAt).toBe('string');
  });

  it('answers an unknown Project with 404', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/projects/няма/rev' })).statusCode).toBe(404);
  });

  it('is not an opening: the 90-day clock of an Изтрит Проект keeps running', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    await app.inject({ method: 'GET', url: `/api/projects/${p.id}/rev` });
    expect((await list())[0].lastOpenedAt).toBeNull();
  });
});

describe('POST /api/projects/:id/duplicate', () => {
  const duplicate = async (id: string, payload: object = {}) => {
    const res = await app.inject({ method: 'POST', url: `/api/projects/${id}/duplicate`, payload });
    return { status: res.statusCode, body: res.json() };
  };

  it('makes a Variant from the current state that remembers the Project it came from', async () => {
    const { body: src } = await create({ name: 'Рила', from: 'empty' });
    const data = { ...(await get(src.id)).data, layout: { H: 2.7, walls: [wall] } };
    await put(src.id, { data, baseRev: 1 });

    const { status, body: v } = await duplicate(src.id);
    expect(status).toBe(201);
    expect(v).toMatchObject({ name: 'Рила (вариант)', rev: 1 });
    expect(v.id).not.toBe(src.id);
    const read = await get(v.id);
    expect(read.data).toMatchObject({ name: 'Рила (вариант)', layout: { H: 2.7, walls: [wall] } });
    expect(read.data.origin).toEqual({ projectId: src.id, name: 'Рила', at: expect.any(String) });
    // the source is left as it was
    expect(await get(src.id)).toMatchObject({ rev: 2, data: { name: 'Рила' } });
    expect((await get(src.id)).data.origin).toBeUndefined();
  });

  it('takes the name it is given', async () => {
    const { body: src } = await create({ name: 'Рила', from: 'empty' });
    expect((await duplicate(src.id, { name: 'Рила без баня' })).body.name).toBe('Рила без баня');
  });

  it('answers 404 for an unknown Project and 410 for an Изтрит Проект', async () => {
    expect((await duplicate('nope')).status).toBe(404);
    const { body: src } = await create({ name: 'Рила', from: 'empty' });
    await app.inject({ method: 'DELETE', url: `/api/projects/${src.id}` });
    expect((await duplicate(src.id)).status).toBe(410);
  });
});

describe('the built frontend', () => {
  it('is served next to the API, and unknown /api paths stay 404', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'electro-dist-'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Ремонт</title>');
    const web = buildApp({ db: openDb(':memory:'), webDist: dist });
    try {
      const page = await web.inject({ method: 'GET', url: '/' });
      expect(page.statusCode).toBe(200);
      expect(page.headers['content-type']).toMatch(/text\/html/);
      expect(page.body).toContain('Ремонт');
      expect((await web.inject({ method: 'GET', url: '/api/nope' })).statusCode).toBe(404);
    } finally {
      await web.close();
      rmSync(dist, { recursive: true, force: true });
    }
  });
});
